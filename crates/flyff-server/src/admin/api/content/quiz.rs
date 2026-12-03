//! The quiz panel's database half (Plan/25 §7.3, 22 §15; **WP-ADMIN-31**): the question SETS under the round state and
//! `POST /admin/api/content/quiz/import`.
//!
//! * The sets are read from the database (`flyff_db::repo::houses::load_quiz_questions` for both types on a read
//!   connection): per type the enabled questions, the ones never asked and when one was last asked. No question text
//!   and no answer is ever sent. A read error is `sets: null` plus the message, never a failing GET.
//! * The import is server-only: body `{text, type, replace}` (the envelope is limited to 256 KiB, so the text is a
//!   little shorter), parsed with `flyff_game::event::quiz::import::parse` (errors → `400 invalid`, the lines
//!   `line N: message` joined, at most 20 shown) and written with `flyff_db::quiz_import::import_into` on its own short
//!   connection (the same two calls as `flyff quiz import`, idempotent, works while the server runs; a missing or old
//!   database is `400 invalid` with the error text). `replace` needs `type`, a reason and the typed confirmation.
//!   Besides the `admin.content` pair it appends the CLI's `quiz.import` record (file name `console`).

use super::actions::args_of;
use super::panels_dto::{QuizImportBody, QuizImportResult, QuizSetDto, QuizSetsDto};
use crate::admin::api::ApiState;
use crate::admin::dto::Mutation;
use crate::admin::error::{ApiError, ApiResult};
use crate::admin::guard::{AuditTrail, ConfirmFacts};
use crate::admin::identity::Identity;
use crate::audit::Actor;
use flyff_db::repo::houses::load_quiz_questions;
use flyff_db::{DbError, DbErrorKind, QuizQuestionRecord, QuizType};
use flyff_game::event::quiz::import::{QuizParseError, parse};
use serde_json::{Value, json};

/// At most this many parse errors are listed in the answer.
const MAX_ERRORS_SHOWN: usize = 20;

fn type_name(t: QuizType) -> &'static str {
    match t {
        QuizType::Ox => "ox",
        QuizType::FourChoice => "4c",
    }
}

/// The set of one type from its enabled questions.
fn set_of(t: QuizType, rows: &[QuizQuestionRecord]) -> QuizSetDto {
    QuizSetDto {
        quiz_type: type_name(t).to_owned(),
        enabled: u32::try_from(rows.iter().filter(|q| q.enabled).count()).unwrap_or(u32::MAX),
        never_asked: u32::try_from(
            rows.iter()
                .filter(|q| q.enabled && q.used_at.is_none())
                .count(),
        )
        .unwrap_or(u32::MAX),
        last_asked: rows.iter().filter_map(|q| q.used_at).map(|t| t.0).max(),
    }
}

/// The question sets: `(Some(sets), None)`, or `(None, Some(message))` when the database cannot be read.
pub(crate) async fn sets(st: &ApiState) -> (Option<QuizSetsDto>, Option<String>) {
    let read = st
        .ops
        .persist
        .read(|c| {
            let ox = load_quiz_questions(c, QuizType::Ox)?;
            let four = load_quiz_questions(c, QuizType::FourChoice)?;
            Ok((ox, four))
        })
        .await;
    match read {
        Ok((ox, four)) => (
            Some(QuizSetsDto {
                sets: vec![
                    set_of(QuizType::Ox, &ox),
                    set_of(QuizType::FourChoice, &four),
                ],
            }),
            None,
        ),
        Err(e) => (None, Some(e.to_string())),
    }
}

/// The type a request names: `ox`, `4c` or nothing.
fn only_of(name: Option<&str>) -> ApiResult<Option<QuizType>> {
    match name.map(str::trim).filter(|n| !n.is_empty()) {
        None => Ok(None),
        Some(n) if n.eq_ignore_ascii_case("ox") => Ok(Some(QuizType::Ox)),
        Some(n) if n.eq_ignore_ascii_case("4c") => Ok(Some(QuizType::FourChoice)),
        Some(n) => Err(ApiError::invalid(
            "type",
            format!("'{n}' is no quiz type (ox or 4c)"),
        )),
    }
}

/// The message of a file that does not parse: the lines `line N: message`, at most [`MAX_ERRORS_SHOWN`].
fn parse_failure(errors: &[QuizParseError]) -> ApiError {
    let mut lines: Vec<String> = errors
        .iter()
        .take(MAX_ERRORS_SHOWN)
        .map(|e| format!("line {}: {}", e.line, e.message))
        .collect();
    if errors.len() > MAX_ERRORS_SHOWN {
        lines.push(format!("... and {} more", errors.len() - MAX_ERRORS_SHOWN));
    }
    ApiError::invalid("text", lines.join("; "))
}

/// The refusal of the database half: nothing was imported.
fn db_failure(e: &DbError) -> ApiError {
    let why = match e.kind {
        DbErrorKind::NotFound => "no database to import into (start the server once)".to_owned(),
        DbErrorKind::Unsupported => "the database schema is too old for an import".to_owned(),
        DbErrorKind::Transient => "the database is busy: try again in a moment".to_owned(),
        _ => e.to_string(),
    };
    ApiError::invalid("text", format!("nothing was imported: {why}"))
}

/// `POST /admin/api/content/quiz/import`.
pub(crate) async fn import(
    st: &ApiState,
    who: &Identity,
    m: Mutation<Value>,
) -> ApiResult<QuizImportResult> {
    let policy = st.policy();
    let body: QuizImportBody = args_of(m.body)?;
    let only = only_of(body.quiz_type.as_deref())?;
    if body.replace && only.is_none() {
        return Err(ApiError::invalid(
            "replace",
            "replace needs a type: name ox or 4c",
        ));
    }
    let reason = if body.replace {
        Some(policy.reason_required(m.reason.as_ref())?)
    } else {
        policy.reason_optional(m.reason.as_ref())?
    };
    policy.confirm(
        &ConfirmFacts {
            targets: 1,
            irreversible: body.replace,
            ..ConfirmFacts::default()
        },
        m.confirm.as_deref(),
    )?;
    let parsed = parse(&body.text, only).map_err(|e| parse_failure(&e))?;
    let records: Vec<QuizQuestionRecord> =
        parsed.questions.iter().map(|q| q.record.clone()).collect();
    let skipped = u32::try_from(parsed.skipped_other_type).unwrap_or(u32::MAX);
    let replace_type = if body.replace { only } else { None };
    let trail = AuditTrail::begin(
        &st.ops.audit,
        who,
        "admin.content",
        reason,
        json!({
            "panel": "quiz",
            "action": "import",
            "args": {
                "type": only.map(type_name),
                "replace": body.replace,
                "questions": records.len(),
                "bytes": body.text.len(),
            },
            "expect": null,
        }),
    )?;
    let persistence = st.ops.current.lock().persistence();
    let db_path = st.ops.reload_source.home.join(&persistence.database.path);
    let database = persistence.database.clone();
    let write = {
        let records = records.clone();
        tokio::task::spawn_blocking(move || {
            flyff_db::quiz_import::import_into(&db_path, &database, &records, replace_type)
        })
        .await
    };
    let report = match write {
        Ok(Ok(r)) => r,
        Ok(Err(e)) => {
            trail.failed(&e.to_string());
            return Err(db_failure(&e));
        }
        Err(e) => {
            trail.failed(&e.to_string());
            return Err(ApiError::internal(&format!("the import task failed: {e}")));
        }
    };
    // the CLI's `quiz.import` record (the file is named `console`: there is none)
    let event = flyff_db::audit::content::quiz_import("console", &report, replace_type);
    let mut data = event.data;
    if let Some(o) = data.as_object_mut() {
        o.insert("actor".to_owned(), json!(who.label()));
    }
    st.ops.audit.emit(
        event.ev,
        &Actor {
            ip: Some(who.ip.to_string()),
            account: who.account.as_ref().map(|a| a.id),
            ..Actor::none()
        },
        data,
    );
    trail.done(json!({
        "inserted": report.inserted,
        "updated": report.updated,
        "unchanged": report.unchanged,
        "pruned": report.pruned,
        "skipped_other_type": skipped,
    }));
    let (sets, sets_error) = sets(st).await;
    Ok(QuizImportResult {
        inserted: report.inserted,
        updated: report.updated,
        unchanged: report.unchanged,
        pruned: report.pruned,
        skipped_other_type: skipped,
        sets,
        sets_error,
    })
}
