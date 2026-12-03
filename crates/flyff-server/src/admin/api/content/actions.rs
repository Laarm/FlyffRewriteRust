//! `POST /admin/api/content/{panel}/{action}` (Plan/25 §7.3, §10.1, §12; **WP-ADMIN-31**): the verbs of the content
//! panels, over any [`GameLink`].
//!
//! | panel | action | what | reason | typed |
//! |---|---|---|---|---|
//! | `events` | `reload {family}` | `AdminCmd::ReloadScripts{Family}` | optional | no |
//! | `tax` | `apply-now`, `pay` | the weekly change, the payout | required | yes |
//! | `secret-room` | `open`, `next` / `close` | `/sropen`, `/srnext` / `/srclose` | optional / required | no / yes |
//! | `guild-siege` | `open`, `next` / `stop`, `cancel` | `/gcopen`, `/gcnext` / `/gcclose 0`, `/gcclose 1` | optional / required | no / yes |
//! | `gc1to1` | `open {server_down}`, `next`, `close` | the 1:1 rows | optional | no |
//! | `rainbow-race` | `application`, `open`, `next` / `finish` | `/content rr ...` | optional / required | no / yes |
//! | `quiz` | `open`, `next`, `close` (`import` is `quiz.rs`) | `/qeo`, `/qsn`, `/qec` | optional | no |
//! | `instances` | `close {world, layer}` | the dungeon is destroyed | required | yes |
//!
//! **Order:** the panel and the action exist (`404`), the arguments parse (`400 invalid`, the field named), the reason,
//! the typed confirmation (`CONFIRM`: there is no single named target), the `admin.content` `requested` record
//! (`503 audit_unavailable` BEFORE anything is dispatched), the command on the game thread, then `done`
//! `{before, after, lines}` or `failed` with the error code. The answer carries the fresh view of the panel. A state
//! that moved is `409 stale_target`, a switched-off feature `400 invalid` naming the flag (the game decides both).

use super::super::actions::GameLink;
use super::panels;
use super::panels_dto::{ContentActionBody, ContentActionResult, ContentReloadBody};
use super::{PanelSpec, panel_of};
use crate::admin::dto::Mutation;
use crate::admin::error::{ApiError, ApiResult};
use crate::admin::guard::{AuditTrail, ConfirmFacts, Policy};
use crate::admin::identity::Identity;
use crate::audit::AuditFile;
use flyff_common::{LayerId, WorldId};
use flyff_game::admin::actions::content::{ContentAction, ContentVerb};
use flyff_game::input::{AdminCmd, AdminOutput};
use flyff_lua::{ReloadTarget, ScriptFamily};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

/// Whether an action asks for a reason.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reasoning {
    /// The reason may be left out.
    Optional,
    /// The reason is mandatory.
    Required,
}

/// One action of the table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ActionDef {
    /// The panel id.
    pub panel: &'static str,
    /// The action id.
    pub action: &'static str,
    /// Whether it asks for a reason.
    pub reason: Reasoning,
    /// It cannot be taken back: the operator types `CONFIRM`.
    pub irreversible: bool,
}

const fn def(
    panel: &'static str,
    action: &'static str,
    reason: Reasoning,
    irreversible: bool,
) -> ActionDef {
    ActionDef {
        panel,
        action,
        reason,
        irreversible,
    }
}

use Reasoning::{Optional, Required};

/// Every action of the content panels (`quiz/import` is in `quiz.rs` and listed here for the table only).
pub const ACTIONS: &[ActionDef] = &[
    def("events", "reload", Optional, false),
    def("tax", "apply-now", Required, true),
    def("tax", "pay", Required, true),
    def("secret-room", "open", Optional, false),
    def("secret-room", "next", Optional, false),
    def("secret-room", "close", Required, true),
    def("guild-siege", "open", Optional, false),
    def("guild-siege", "next", Optional, false),
    def("guild-siege", "stop", Required, true),
    def("guild-siege", "cancel", Required, true),
    def("gc1to1", "open", Optional, false),
    def("gc1to1", "next", Optional, false),
    def("gc1to1", "close", Optional, false),
    def("rainbow-race", "application", Optional, false),
    def("rainbow-race", "open", Optional, false),
    def("rainbow-race", "next", Optional, false),
    def("rainbow-race", "finish", Required, true),
    def("quiz", "open", Optional, false),
    def("quiz", "next", Optional, false),
    def("quiz", "close", Optional, false),
    def("instances", "close", Required, true),
];

/// The definition of `(panel, action)` (`quiz/import` has none: it is handled by `quiz.rs`).
pub fn find(panel: &str, action: &str) -> Option<&'static ActionDef> {
    ACTIONS
        .iter()
        .find(|d| d.panel == panel && d.action == action)
}

/// Reads the typed body of an action out of the envelope's JSON.
pub(crate) fn args_of<T: DeserializeOwned>(body: Value) -> ApiResult<T> {
    serde_json::from_value(body)
        .map_err(|e| ApiError::invalid("body", format!("the arguments are not valid: {e}")))
}

/// The family named by `events/reload` (`ScriptFamily::logical_name`).
fn family_of(name: &str) -> ApiResult<ScriptFamily> {
    ScriptFamily::ALL
        .into_iter()
        .find(|f| f.logical_name() == name)
        .ok_or_else(|| {
            ApiError::invalid(
                "family",
                format!(
                    "'{name}' is no script family (event, tax, secret_room, rainbow_race, guild_combat_1to1)"
                ),
            )
        })
}

/// The command of an action and the arguments that go into the audit record.
fn command(d: &ActionDef, body: Value) -> ApiResult<(AdminCmd, Value, Option<String>)> {
    if d.panel == "events" {
        let b: ContentReloadBody = args_of(body)?;
        let family = family_of(&b.family)?;
        return Ok((
            AdminCmd::ReloadScripts {
                target: ReloadTarget::Family(family),
                npc_sources: None,
            },
            json!({"family": family.logical_name()}),
            None,
        ));
    }
    let b: ContentActionBody = args_of(body)?;
    let verb = match (d.panel, d.action) {
        ("tax", "apply-now") => ContentVerb::TaxApplyNow,
        ("tax", "pay") => ContentVerb::TaxPay,
        ("secret-room", "open") => ContentVerb::SrOpen,
        ("secret-room", "next") => ContentVerb::SrNext,
        ("secret-room", "close") => ContentVerb::SrClose,
        ("guild-siege", "open") => ContentVerb::SiegeOpen,
        ("guild-siege", "next") => ContentVerb::SiegeNext,
        ("guild-siege", "stop") => ContentVerb::SiegeStop,
        ("guild-siege", "cancel") => ContentVerb::SiegeCancel,
        ("gc1to1", "open") => ContentVerb::Gc1to1Open {
            server_down: b.server_down.unwrap_or(false),
        },
        ("gc1to1", "next") => ContentVerb::Gc1to1Next,
        ("gc1to1", "close") => ContentVerb::Gc1to1Close,
        ("rainbow-race", "application") => ContentVerb::RrApplication,
        ("rainbow-race", "open") => ContentVerb::RrOpen,
        ("rainbow-race", "next") => ContentVerb::RrNext,
        ("rainbow-race", "finish") => ContentVerb::RrFinish,
        ("quiz", "open") => ContentVerb::QuizOpen,
        ("quiz", "next") => ContentVerb::QuizNext,
        ("quiz", "close") => ContentVerb::QuizClose,
        ("instances", "close") => {
            let world = b
                .world
                .filter(|&w| w != 0 && w != u32::MAX)
                .ok_or_else(|| {
                    ApiError::invalid("world", "name the dungeon world: {world, layer}")
                })?;
            let layer = b.layer.filter(|&l| l > 0).ok_or_else(|| {
                ApiError::invalid("layer", "name the dungeon layer: {world, layer}")
            })?;
            ContentVerb::InstanceClose {
                world: WorldId(world),
                layer: LayerId(layer),
            }
        }
        (p, a) => {
            return Err(ApiError::not_found(format!(
                "there is no action '{a}' on the {p} panel"
            )));
        }
    };
    let expect = b
        .expect
        .map(|e| e.trim().to_owned())
        .filter(|e| !e.is_empty());
    let mut args = serde_json::Map::new();
    if let ContentVerb::Gc1to1Open { server_down } = verb {
        args.insert("server_down".to_owned(), json!(server_down));
    }
    if let ContentVerb::InstanceClose { world, layer } = verb {
        args.insert("world".to_owned(), json!(world.0));
        args.insert("layer".to_owned(), json!(layer.0));
    }
    Ok((
        AdminCmd::ContentAction(ContentAction {
            verb,
            expect: expect.clone(),
        }),
        Value::Object(args),
        expect,
    ))
}

/// Runs the action `action` of `panel` (everything but `quiz/import`).
pub(crate) async fn run<G: GameLink>(
    game: &G,
    policy: &Policy,
    audit: &AuditFile,
    who: &Identity,
    panel: &str,
    action: &str,
    m: Mutation<Value>,
) -> ApiResult<ContentActionResult> {
    let spec: &PanelSpec = panel_of(panel)?;
    let d = find(spec.id, action).ok_or_else(|| {
        ApiError::not_found(format!(
            "there is no action '{action}' on the {panel} panel"
        ))
    })?;
    let (cmd, args, expect) = command(d, m.body)?;
    let reason = match d.reason {
        Required => Some(policy.reason_required(m.reason.as_ref())?),
        Optional => policy.reason_optional(m.reason.as_ref())?,
    };
    policy.confirm(
        &ConfirmFacts {
            targets: 1,
            irreversible: d.irreversible,
            ..ConfirmFacts::default()
        },
        m.confirm.as_deref(),
    )?;
    let trail = AuditTrail::begin(
        audit,
        who,
        "admin.content",
        reason,
        json!({"panel": d.panel, "action": d.action, "args": args, "expect": expect}),
    )?;
    let out = match game.command(cmd, who.actor()).await {
        Ok(out) => out,
        Err(e) => {
            trail.failed(&e.to_string());
            return Err(ApiError::from(e));
        }
    };
    let lines = match out {
        AdminOutput::Lines(l) => l,
        AdminOutput::Failed(f) => {
            trail.failed(f.code.name());
            return Err(ApiError::from(&f));
        }
        AdminOutput::Error(text) => {
            // a family that did not load (`events/reload`): the previous version stays in force
            trail.failed(&text);
            return Err(ApiError::invalid("family", text));
        }
        other => {
            trail.failed("unexpected answer");
            return Err(ApiError::internal(&format!(
                "the game answered {panel}/{action} with {other:?}"
            )));
        }
    };
    let (before, after) = match lines.as_slice() {
        [b, a, ..] => (b.clone(), a.clone()),
        [one] => (String::new(), one.clone()),
        [] => (String::new(), String::new()),
    };
    trail.done(json!({"before": before, "after": after, "lines": lines}));
    let view = panels::read(game, spec).await?;
    Ok(ContentActionResult {
        panel: d.panel.to_owned(),
        action: d.action.to_owned(),
        before,
        after,
        view,
    })
}
