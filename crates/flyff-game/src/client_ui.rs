//! The UI layout sync, server half (Plan/40 §11.4, 42 §17; WP-CLIENT-35): the web client keeps the positions of its
//! windows per character (`flyff.ui.v1.reginfo.<idPlayer>`, 42 §17) and mirrors that record on the server so that a
//! second browser (or a cleared one) opens the windows where the first one left them.
//!
//! The server only stores. The record is an opaque string (the client's `JSON.stringify` text): it is kept VERBATIM as a
//! JSON string under the key [`SETTING_CLIENT_UI`] (`client.ui`) of the character's `SettingsDoc`
//! (`PlayerExt.misc.settings`, 13 §6.12), never parsed, trimmed or normalised.
//!
//! | part | rule |
//! |---|---|
//! | `ClientUiSave{layout_json}` | more than [`MAX_CLIENT_UI_BYTES`] is refused (the generated message limit stops it earlier; this is defence in depth) with a debug log; the EMPTY string removes the key (how a client resets the stored layout; no `ClientUiLoad` follows); anything else is stored as it came, equal content is a no-op; then [`flyff_db::SettingsDoc::check_limits`] (the 32 KiB document limit) and a rollback of the key when it fails, as `chat::privacy::edit` does |
//! | `ClientUiLoad{layout_json}` | [`ClientUiStep`]: one message in the join batch AND the re-attach replay (both go through `JoinRegistry::write`) for a character whose `client.ui` is set and not empty; the world-change sequence does not use the registry and sends none; a character without the key gets none |
//!
//! No audit event and no urgent save (the next snapshot carries the key, as the taskbar); the abuse bound is the
//! gateway's token bucket. A player that is not a live avatar is ignored.

use crate::ctx::{GameCtx, PlayerRef};
use crate::outbox::Outbox;
use crate::world::join::{JoinContributor, JoinCtx, JoinStep};
use flyff_db::model::docs::{MAX_CLIENT_UI_BYTES, SETTING_CLIENT_UI};
use flyff_proto::pb;
use serde_json::Value;

/// What a `ClientUiSave` did (the handler ignores it, the tests read it).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SaveOutcome {
    /// The text is now the stored layout.
    Stored,
    /// The text equals the stored one: nothing changed.
    Unchanged,
    /// The empty string removed the key (or there was none).
    Removed,
    /// More than [`MAX_CLIENT_UI_BYTES`] bytes: refused.
    TooLarge,
    /// The settings document would pass its limits: the key was rolled back.
    RolledBack,
    /// The avatar is not a live player: ignored.
    NoPlayer,
}

/// `ClientUiSave` of `who` (see the module doc for the rules). Returns what happened.
pub fn save(ctx: &mut GameCtx<'_>, who: PlayerRef, layout_json: String) -> SaveOutcome {
    if layout_json.len() > MAX_CLIENT_UI_BYTES {
        tracing::debug!(
            bytes = layout_json.len(),
            "ClientUiSave refused: over the {MAX_CLIENT_UI_BYTES} byte limit"
        );
        return SaveOutcome::TooLarge;
    }
    let Some(p) = ctx.player_mut(who).and_then(|m| m.player_mut()) else {
        return SaveOutcome::NoPlayer;
    };
    let doc = &mut p.misc.settings;
    if layout_json.is_empty() {
        return if doc.values.remove(SETTING_CLIENT_UI).is_some() {
            SaveOutcome::Removed
        } else {
            SaveOutcome::Unchanged
        };
    }
    if doc.client_ui() == Some(layout_json.as_str()) {
        return SaveOutcome::Unchanged;
    }
    let before = doc
        .values
        .insert(SETTING_CLIENT_UI.to_owned(), Value::String(layout_json));
    if let Err(e) = doc.check_limits() {
        match before {
            Some(v) => {
                doc.values.insert(SETTING_CLIENT_UI.to_owned(), v);
            }
            None => {
                doc.values.remove(SETTING_CLIENT_UI);
            }
        }
        tracing::warn!(error = %e, "a client.ui change was rolled back");
        return SaveOutcome::RolledBack;
    }
    SaveOutcome::Stored
}

/// The `ClientCall::on_client_ui_save` body (42 §17, WP-CLIENT-35).
pub fn on_client_ui_save(ctx: &mut GameCtx<'_>, who: PlayerRef, m: pb::ClientUiSave) {
    save(ctx, who, m.layout_json);
}

// ---- the join batch -------------------------------------------------------------------------------------------------

/// The `ClientUiLoad` step of the join sequence and of the re-attach replay: the stored layout of the character, only
/// when it has one (so no exact join assertion of the idle character moves). It precedes `ChatSettingsNtf`, which stays
/// the last step.
#[derive(Debug, Default)]
pub struct ClientUiStep;

impl JoinContributor for ClientUiStep {
    fn step(&self) -> JoinStep {
        JoinStep::ClientUi
    }

    fn write(&self, cx: &JoinCtx<'_>, out: &mut Outbox) {
        let layout = cx
            .worlds
            .player(cx.player)
            .and_then(|m| m.player())
            .and_then(|p| p.misc.settings.client_ui())
            .filter(|s| !s.is_empty());
        if let Some(layout_json) = layout {
            out.to_session(
                cx.session,
                0,
                pb::ClientUiLoad {
                    layout_json: layout_json.to_owned(),
                },
            );
        }
    }
}
