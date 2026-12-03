//! `flyff grant <character> (--item <id> [--count <n>] | --gold <n>) [--note <text>]` (Plan/23 §8.7, 10 §9.2;
//! **WP-GM-27**): queues a `pending_grants` row for one character from the command line. The row is delivered at the
//! next enter-world and, while the character is online, by the grant poll (P12, PL-055); the command does not wait
//! for the delivery and prints the id of the row.
//!
//! **Execution modes** (the rule of `flyff account`, see `cli::account`): the single-instance lock decides.
//!
//! * *offline* (lock acquired, the CLI keeps it for the length of the command, a concurrent `serve` exits 75): the
//!   character is looked up (`admin_recipient_by_name`: unknown is exit 2, deleted or sealed is exit 1), an item is
//!   validated against the game data (`data_load::load` of `--resource` / `FLYFF_RESOURCE`, several seconds; penya
//!   needs no data), the row is written by [`grants::insert`] with `source = "cli"` and the audit event `admin.grant`
//!   (data like the route's, `route: "cli"`, `actor: "cli"`, `state: "done"`) goes to the CLI's own appender.
//! * *online* (a running server holds the lock): `POST /admin/api/grants` with `via: "cli"` on loopback; the server
//!   validates (no Resource is needed here) and audits.
//!
//! Both modes validate with [`grants::simple`], the builder of the route and of the console word, and write with
//! [`grants::insert`]: one validation, one write. The CLI has no rank protection (the operator is on the machine).
//!
//! **Exit codes** (12 §5.5): 0 queued; 1 an invalid value or a refusal (`--count` or `--gold` out of range, a note
//! over [`grants::NOTE_MAX`] characters, an unknown item, a deleted or sealed character); 2 no such character; 3
//! database, lock, Resource or the server is unreachable; 4 the admin API refused the request (401/403); 64 usage.

use super::account::{CliFailure, Setup, admin_client, http_failure, setup};
use super::admin_client::ClientError;
use super::prepare::init_cli_logging;
use super::{Cli, GrantArgs};
use crate::admin::error::ApiError;
use crate::admin::grants::{self, NOTE_MAX, Simple, ValidateCx};
use crate::audit::{Actor, AuditFile};
use crate::data_load::{self, DataLoadError, DataMode};
use crate::exit::{self, ExitStatusCode};
use flyff_common::UnixTime;
use flyff_data::GameData;
use flyff_db::{CharacterState, DbError, DbErrorKind, PersistHandle, ShutdownMode};
use serde_json::{Value, json};
use std::io::Write;
use std::sync::Arc;
use std::time::Duration;

/// The most pieces of one item the command line takes: the `u16` of an item record (the stack size of the item
/// itself is checked with the item).
pub const COUNT_MAX: u32 = 65_535;

/// A validated command: everything that needs no database is checked before one is opened.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Op {
    /// The character, as typed (trimmed).
    pub character: String,
    /// An item stack or penya.
    pub what: Simple,
    /// The note stored with the grant (empty without `--note`).
    pub note: String,
}

fn invalid(message: impl Into<String>) -> CliFailure {
    CliFailure {
        code: exit::FAILURE,
        message: message.into(),
    }
}

/// Validates the arguments (no database, no network; exit 1 on a bad value).
pub fn prepare(args: &GrantArgs) -> Result<Op, CliFailure> {
    let character = args.character.trim();
    if character.is_empty() {
        return Err(invalid("the character name is empty"));
    }
    let what = match (args.item, args.gold) {
        (Some(item_id), None) => {
            let count = args.count.unwrap_or(1);
            if !(1..=COUNT_MAX).contains(&count) {
                return Err(invalid(format!("--count is 1..={COUNT_MAX}")));
            }
            Simple::Item { item_id, count }
        }
        (None, Some(gold)) => {
            if args.count.is_some() {
                return Err(invalid("--count goes with --item"));
            }
            match i64::try_from(gold) {
                Ok(g) if (1..=2_147_483_647).contains(&g) => Simple::Gold(g),
                _ => return Err(invalid("--gold is 1..=2147483647")),
            }
        }
        _ => return Err(invalid("give exactly one of --item and --gold")),
    };
    let note = args.note.clone().unwrap_or_default();
    if note.chars().count() > NOTE_MAX {
        return Err(invalid(format!("--note is at most {NOTE_MAX} characters")));
    }
    Ok(Op {
        character: character.to_owned(),
        what,
        note,
    })
}

/// The line the command prints on success: the same in both modes (the online answer is only the id, so the
/// character is the name as typed).
pub fn render(op: &Op, id: i64) -> String {
    match op.what {
        Simple::Item { item_id, count } => format!(
            "grant {id} queued: {count} x item {item_id} for {}\n",
            op.character
        ),
        Simple::Gold(g) => format!("grant {id} queued: {g} penya for {}\n", op.character),
    }
}

// ---- execution ----------------------------------------------------------------------------------------------------

fn db_failure(e: &DbError) -> CliFailure {
    CliFailure {
        code: 3,
        message: format!("database error: {e}"),
    }
}

/// The exit code of a refusal of the shared grant code: 400 is 1, 404 is 2, anything else is 3.
fn api_failure(e: &ApiError) -> CliFailure {
    let code = match e.status().as_u16() {
        400 => 1,
        404 => 2,
        _ => 3,
    };
    CliFailure {
        code,
        message: e.message.clone(),
    }
}

/// The game data for an item grant without a running server.
fn load_game_data(st: &Setup) -> Result<Arc<GameData>, CliFailure> {
    let paths = st.cfg.resolve_paths(&st.home);
    match data_load::load(&st.cfg, &paths, DataMode::Load, None) {
        Ok(d) => Ok(d.game),
        Err(e @ DataLoadError::ResourceMissing(_)) => Err(CliFailure {
            code: 3,
            message: format!(
                "{e}; the item cannot be checked without the Resource folder (use --resource, or run the command while the server is up: it validates there)"
            ),
        }),
        Err(DataLoadError::Data(m)) => Err(CliFailure {
            code: 3,
            message: format!(
                "the game data could not be loaded: {m} (run the command while the server is up: it validates there)"
            ),
        }),
    }
}

/// The offline write: look the character up, validate, insert, audit. Returns the id of the row.
async fn insert_offline(
    st: &Setup,
    op: &Op,
    persist: &PersistHandle,
    audit: &AuditFile,
) -> Result<i64, CliFailure> {
    let fact = persist
        .admin_recipient_by_name(op.character.clone())
        .await
        .map_err(|e| db_failure(&e))?;
    let Some(fact) = fact else {
        return Err(CliFailure {
            code: 2,
            message: format!("no character called {}", op.character),
        });
    };
    if fact.state != CharacterState::Active {
        return Err(invalid(format!(
            "{} is not a playable character",
            fact.name
        )));
    }
    let now = UnixTime(st.env.now);
    // penya needs no data: only an item is checked against the Resource folder
    let game = match op.what {
        Simple::Item { .. } => load_game_data(st)?,
        Simple::Gold(_) => Arc::new(GameData::default()),
    };
    let cx = ValidateCx::with(game, &st.cfg.rules(), now);
    let row = grants::simple(&cx, fact.character_id, op.what, "cli", &op.note)
        .map_err(|e| api_failure(&e))?;
    let (item_id, count, gold) = (
        row.item.as_ref().map(|i| i.item_id),
        row.item.as_ref().map(|i| i.count),
        row.gold,
    );
    let id = grants::insert(persist, now, row)
        .await
        .map_err(|e| api_failure(&e))?;
    // the same record as the route's, with the actor the CLI has instead of an HTTP identity (10 §9.2 CLI audit rule)
    audit.emit(
        "admin.grant",
        &Actor::none(),
        json!({
            "mode": "pending",
            "route": "cli",
            "recipients": 1,
            "character": {"id": fact.character_id.0, "name": fact.name},
            "item_id": item_id,
            "count": count,
            "gold": gold,
            "note": op.note,
            "grant_id": id,
            "actor": "cli",
            "state": "done",
        }),
    );
    Ok(id)
}

/// The online write: `POST /admin/api/grants` with `via: "cli"` on the running server.
fn insert_online(st: &Setup, op: &Op) -> Result<i64, CliFailure> {
    let client = admin_client(st)?;
    let mut body = json!({"character": op.character, "note": op.note, "via": "cli"});
    if let Some(obj) = body.as_object_mut() {
        match op.what {
            Simple::Item { item_id, count } => {
                obj.insert("item_id".to_owned(), json!(item_id));
                obj.insert("count".to_owned(), json!(count));
            }
            Simple::Gold(g) => {
                obj.insert("gold".to_owned(), json!(g));
            }
        }
    }
    let reply = client
        .request("POST", "/admin/api/grants", Some(&body))
        .map_err(|e| match e {
            ClientError::Unreachable { .. } | ClientError::BadResponse => CliFailure {
                code: 3,
                message: e.to_string(),
            },
        })?;
    if !(200..300).contains(&reply.status) {
        return Err(http_failure(&reply));
    }
    reply
        .body
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| CliFailure {
            code: 3,
            message: format!("the server answered no grant id: {}", reply.text.trim()),
        })
}

fn execute(st: &Setup, op: &Op) -> Result<i64, CliFailure> {
    let persist_cfg = st.cfg.persistence();
    match flyff_db::open(&persist_cfg, &st.home) {
        Ok(db) => {
            // offline: this process holds the instance lock for the length of the command
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| CliFailure {
                    code: 3,
                    message: format!("cannot start the runtime: {e}"),
                })?;
            let audit = AuditFile::open(&st.home, &persist_cfg.audit, st.env.now);
            let result = rt.block_on(insert_offline(st, op, &db.handle, &audit));
            if !audit.flush() {
                tracing::warn!("the audit line of the grant was not confirmed on disk");
            }
            drop(audit);
            if let Err(e) = db
                .persistence
                .shutdown(ShutdownMode::Graceful, Duration::from_secs(30))
            {
                tracing::error!("persistence did not shut down cleanly: {e}");
                if result.is_ok() {
                    return Err(CliFailure {
                        code: 3,
                        message: format!("the database did not close cleanly: {e}"),
                    });
                }
            }
            result
        }
        // a running server holds the lock: its admin API validates and writes
        Err(e) if e.kind == DbErrorKind::Locked => insert_online(st, op),
        Err(e) => Err(CliFailure {
            code: 3,
            message: format!("cannot open the database: {e}"),
        }),
    }
}

/// `flyff grant ...`: parse-time validation, mode detection, execution, output, exit code.
pub fn run(cli: &Cli, args: &GrantArgs) -> ExitStatusCode {
    run_with(cli, args, &mut std::io::stdout(), &mut std::io::stderr())
}

/// [`run`] with the output streams injected (tests).
pub fn run_with(
    cli: &Cli,
    args: &GrantArgs,
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> ExitStatusCode {
    init_cli_logging();
    let st = match setup(cli) {
        Ok(s) => s,
        Err(code) => return code,
    };
    let op = match prepare(args) {
        Ok(op) => op,
        Err(f) => {
            let _ = writeln!(err, "error: {}", f.message);
            return f.code;
        }
    };
    match execute(&st, &op) {
        Ok(id) => {
            let _ = write!(out, "{}", render(&op, id));
            exit::OK
        }
        Err(f) => {
            let _ = writeln!(err, "error: {}", f.message);
            f.code
        }
    }
}
