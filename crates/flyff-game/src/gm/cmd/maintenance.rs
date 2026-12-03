//! N16 `/maintenance [on|off]` (Plan/23 §4.9; WP-AUTH-18): switches the maintenance mode of the lobby, or tells
//! its state (Plan/12 §5.8).
//!
//! The state is ONE shared flag, `Telemetry.health.maintenance`: the lobby's login and registration gates and the
//! bootstrap status read it per request on the tokio side, this handler writes it on the game thread, so the
//! effect is immediate ("for the next request") and the reply carries the state synchronously (the console and
//! `POST /admin/api/console` print the reply; the asynchronous `ServerRequest` channel of `/reload config` answers
//! only in the log). Nothing is persisted: after a restart the file value of `auth.maintenance` applies, and a
//! `reload` takes the file key only when its value changed (`LobbyCore::reload`).
//!
//! The authority gate (`P`) and the audit record `gm.command` (23 §3.9) are the dispatcher's; the handler writes no
//! event of its own: `GmService::record("gm.maintenance")` is the test tap only, and a `warn!` is logged when the
//! value changed.

use crate::gm::audit::issuer_label;
use crate::gm::{CmdArgs, CmdCtx, CmdDone, CmdError, CmdResult};
use serde_json::json;
use std::sync::atomic::Ordering;

/// N16 `/maintenance [on|off]`: no argument tells the state; `on` / `off` (any case) sets it. The reply is
/// `maintenance on` or `maintenance off` in both cases. Anything else is the usage line.
pub fn maintenance(cx: &mut CmdCtx<'_, '_>, args: &mut CmdArgs<'_>) -> CmdResult {
    let word = args.token().to_ascii_lowercase();
    let more = !args.token().is_empty();
    let on = match word.as_str() {
        "" => {
            let state = cx.ctx.telemetry.health.maintenance.load(Ordering::Relaxed);
            return reply(cx, state);
        }
        "on" if !more => true,
        "off" if !more => false,
        _ => return Err(CmdError::Usage),
    };
    let was = cx
        .ctx
        .telemetry
        .health
        .maintenance
        .swap(on, Ordering::Relaxed);
    let by = issuer_label(cx);
    if was != on {
        tracing::warn!(on, was, by = %by, "maintenance mode switched by a GM command");
    }
    cx.svc
        .gm
        .record("gm.maintenance", json!({"on": on, "was": was, "by": by}));
    reply(cx, on)
}

/// The one reply line, to the issuer (a `Text` line for a player, a line of the reply for the console).
fn reply(cx: &mut CmdCtx<'_, '_>, on: bool) -> CmdResult {
    cx.out.text(if on {
        "maintenance on"
    } else {
        "maintenance off"
    });
    Ok(CmdDone::default())
}
