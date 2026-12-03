//! Snoop copies (Plan/23 §6.12, F-279, PL-146; M8, WP-GM-31): the hook the delivery routes call after each delivery,
//! and the runtime state behind it.
//!
//! * [`SnoopState`] (`Services.chat.snoop`) holds the spy table of `/snoop` (target -> the GMs watching him) and the
//!   guilds a GM switched logging on for (`/sg`); runtime only, never persisted, never in a snapshot or digest.
//! * [`snoop_copy`] is called by `route::{whisper, say, party, guild}` once per listener the line reached. It sends the
//!   `Snoop{text}` copies of the snoopers of the line and, for a flagged guild, writes ONE `gm.snoop {guild, from,
//!   text}` audit record, on the call whose listener is the speaker (the speaker is always among the members the line
//!   is delivered to). The copies follow the legacy strings: see [`copy_line`].
//! * The call recorder ([`SnoopState::start_recording`]) is what the tests of the routes assert: every call as
//!   `(kind, speaker, listener)`.
//! * [`on_leave`] (from `social::hooks::on_player_leaving`, the final removal of an avatar) removes the leaver as
//!   snooper and as target: the legacy `CPlayer` died with the logout, so a re-login is not watched again.
//!
//! **Fix of the legacy single slot:** the original kept ONE `m_idSnoop` per target, so a second GM silently replaced
//! the first and any GM's release cleared it. Here the table is `target -> {GMs}`; one GM's release never touches
//! another's entry, and `/snoop <name> 1` stops all four channels (the legacy world ignored the release flag).

use crate::chat::ingress::audit;
use crate::chat::{actor, send_to};
use crate::ctx::{GameCtx, PlayerRef, Services};
use flyff_common::{CharacterId, GuildId};
use flyff_proto::pb;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

/// `Snoop.text` is `str<=2047` (Plan/11a `gm.proto`): a longer copy is cut on a character boundary.
pub const MAX_COPY_BYTES: usize = 2047;

/// What a snooper receives a copy of (`[w]`, `[c]`, `[p]`, `[g]`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SnoopKind {
    /// `[w][from->to] text`. The route calls the hook for `/w` AND for the messenger `/say` instant message (Plan/23
    /// §6.0 lists both; the legacy snooped only `/w`): both appear as `[w]`.
    Whisper,
    /// `[c][speaker->listener] text`: normal chat the target hears.
    Say,
    /// `[p][speaker->member] text`.
    Party,
    /// `[g][speaker-member] text`.
    Guild,
}

/// One recorded call of [`snoop_copy`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SnoopCall {
    /// The channel.
    pub kind: SnoopKind,
    /// The speaker (the sender of a whisper).
    pub speaker: CharacterId,
    /// The listener the line reached (the target of a whisper).
    pub listener: CharacterId,
}

/// The runtime state of the snoop hooks (`Services.chat.snoop`, 23 §6.12): the spy table, the snooped guilds and
/// the call recorder.
#[derive(Clone, Debug, Default)]
pub struct SnoopState {
    /// Guilds whose chat lines are audited (`/sg <guild>`).
    guilds: BTreeSet<GuildId>,
    /// `/snoop`: target -> the GMs who watch him (several GMs may watch one target, a GM several targets).
    spies: BTreeMap<CharacterId, BTreeSet<CharacterId>>,
    /// The recorded calls while recording is on.
    recorded: Option<Vec<SnoopCall>>,
}

impl SnoopState {
    /// Switches snooping of `guild` on or off (`/sg <guild> [1]`, WP-GM-31).
    pub fn set_guild(&mut self, guild: GuildId, on: bool) {
        if on {
            self.guilds.insert(guild);
        } else {
            self.guilds.remove(&guild);
        }
    }

    /// Whether the chat of `guild` is snooped.
    pub fn guild_snooped(&self, guild: GuildId) -> bool {
        self.guilds.contains(&guild)
    }

    /// The snooped guilds in id order.
    pub fn guilds(&self) -> impl Iterator<Item = GuildId> + '_ {
        self.guilds.iter().copied()
    }

    /// `gm` starts watching `target` (`/snoop <name>`); `false` when he already did.
    pub fn watch(&mut self, target: CharacterId, gm: CharacterId) -> bool {
        self.spies.entry(target).or_default().insert(gm)
    }

    /// `gm` stops watching `target` (`/snoop <name> 1`): removes only `gm` and drops the key when no spy is left;
    /// `false` when he did not watch him.
    pub fn release(&mut self, target: CharacterId, gm: CharacterId) -> bool {
        let Some(set) = self.spies.get_mut(&target) else {
            return false;
        };
        let removed = set.remove(&gm);
        if set.is_empty() {
            self.spies.remove(&target);
        }
        removed
    }

    /// The GMs watching `target`, in `CharacterId` order.
    pub fn snoopers_of(&self, target: CharacterId) -> impl Iterator<Item = CharacterId> + '_ {
        self.spies.get(&target).into_iter().flatten().copied()
    }

    /// The targets `gm` watches, in `CharacterId` order.
    pub fn targets_of(&self, gm: CharacterId) -> Vec<CharacterId> {
        self.spies
            .iter()
            .filter(|(_, set)| set.contains(&gm))
            .map(|(t, _)| *t)
            .collect()
    }

    /// Removes `gm` from every target (he left, or lost the authority to snoop).
    pub fn forget_snooper(&mut self, gm: CharacterId) {
        self.spies.retain(|_, set| {
            set.remove(&gm);
            !set.is_empty()
        });
    }

    /// Forgets `target` and everybody who watched him (he left).
    pub fn forget_target(&mut self, target: CharacterId) {
        self.spies.remove(&target);
    }

    /// `true` while any `/snoop` is active: the routes that gather their hearers only for the hook (`route::say`)
    /// ask it first.
    pub fn has_spies(&self) -> bool {
        !self.spies.is_empty()
    }

    /// `true` while the call recorder is on (tests).
    pub fn is_recording(&self) -> bool {
        self.recorded.is_some()
    }

    /// Starts recording the calls of [`snoop_copy`] (tests; the list starts empty).
    pub fn start_recording(&mut self) {
        self.recorded = Some(Vec::new());
    }

    /// The calls recorded so far, drained (empty when recording is off).
    pub fn take_calls(&mut self) -> Vec<SnoopCall> {
        self.recorded
            .as_mut()
            .map(std::mem::take)
            .unwrap_or_default()
    }

    /// The calls recorded so far (empty when recording is off).
    pub fn calls(&self) -> &[SnoopCall] {
        self.recorded.as_deref().unwrap_or_default()
    }
}

/// The text of one copy, as the legacy core wrote it: `[w][from->to] text`, `[c][speaker->listener] text` (a target's
/// own line is `[c][Bob->Bob]`), `[p][speaker->member] text` and `[g][speaker-member] text` (a dash, no `>`), cut to
/// [`MAX_COPY_BYTES`] on a character boundary. `text` is the line as delivered (filtered, markup stripped).
pub fn copy_line(kind: SnoopKind, from: &str, to: &str, text: &str) -> String {
    let mut line = match kind {
        SnoopKind::Whisper => format!("[w][{from}->{to}] {text}"),
        SnoopKind::Say => format!("[c][{from}->{to}] {text}"),
        SnoopKind::Party => format!("[p][{from}->{to}] {text}"),
        SnoopKind::Guild => format!("[g][{from}-{to}] {text}"),
    };
    if line.len() > MAX_COPY_BYTES {
        let mut end = MAX_COPY_BYTES;
        while end > 0 && !line.is_char_boundary(end) {
            end -= 1;
        }
        line.truncate(end);
    }
    line
}

/// `snoop_copy` (23 §6.12): `speaker`'s line `text` of channel `kind` reached `listener`.
///
/// * Returns at once when no spy is registered, no guild is flagged and the recorder is off (`say` calls this per
///   hearer).
/// * Records the call when the recorder is on.
/// * `Guild`: when the speaker's guild is flagged ([`SnoopState::guild_snooped`]) and `listener` is the speaker
///   himself, audits `gm.snoop {guild, from, text}` (legacy `LOG_GAMEMASTER_STR`): exactly one record per line,
///   because the route makes one call per delivered member and the speaker is always one.
/// * Sends `Snoop{text}` ([`copy_line`]) to the GMs watching the line: `Whisper` the snoopers of the speaker and of the
///   listener as ONE set (a GM watching both ends gets one copy), the other kinds the snoopers of the listener. Per GM,
///   in `CharacterId` order: no avatar in the directory -> his entries go; no socket (lingering) -> skipped, the entry
///   stays; a stored authority below the `min_auth` of row 136 (`/setauth` demoted him) -> his entries go; else the
///   copy is queued.
pub fn snoop_copy(
    svc: &mut Services,
    ctx: &mut GameCtx<'_>,
    kind: SnoopKind,
    speaker: PlayerRef,
    listener: CharacterId,
    text: &str,
) {
    let st = &svc.chat.snoop;
    if st.spies.is_empty() && st.guilds.is_empty() && st.recorded.is_none() {
        return;
    }
    let Some(a) = actor(ctx, speaker) else {
        return;
    };
    if let Some(calls) = svc.chat.snoop.recorded.as_mut() {
        calls.push(SnoopCall {
            kind,
            speaker: a.character,
            listener,
        });
    }
    if kind == SnoopKind::Guild && listener == a.character {
        let guild = ctx
            .player(speaker)
            .and_then(|m| m.player())
            .and_then(|p| p.social.guild);
        if let Some(g) = guild
            && svc.chat.snoop.guild_snooped(g)
        {
            let mut rec = audit::head(ctx, &a);
            rec.insert(
                "data".to_owned(),
                json!({ "guild": g.0, "from": a.name, "text": text }),
            );
            audit::emit(svc, ctx, "gm.snoop", Value::Object(rec));
        }
    }
    if svc.chat.snoop.spies.is_empty() {
        return;
    }
    // the GMs to serve, as one set
    let mut gms: BTreeSet<CharacterId> = svc.chat.snoop.snoopers_of(listener).collect();
    if kind == SnoopKind::Whisper {
        gms.extend(svc.chat.snoop.snoopers_of(a.character));
    }
    if gms.is_empty() {
        return;
    }
    let Some(to_name) = svc.presence.get(listener).map(|e| e.name.clone()) else {
        return;
    };
    let min_auth = svc.gm.registry.lookup("snoop").map(|s| s.min_auth);
    let line = copy_line(kind, &a.name, &to_name, text);
    for gm in gms {
        // (a) not in the world any more: the entry is stale
        let Some(online) = svc.presence.get(gm).and_then(|e| e.online) else {
            svc.chat.snoop.forget_snooper(gm);
            continue;
        };
        let gm_ref = PlayerRef(online.obj);
        // (b) lingering: no socket, nothing to send; a re-attach resumes
        if ctx.session_of(gm_ref).is_none() {
            continue;
        }
        // (c) the stored authority, re-checked at delivery against the row of `/snoop`
        let allowed = min_auth.is_some_and(|min| {
            ctx.player(gm_ref)
                .and_then(|m| m.player())
                .is_some_and(|p| p.ident.authority.at_least(min))
        });
        if !allowed {
            svc.chat.snoop.forget_snooper(gm);
            continue;
        }
        // (d) the copy
        send_to(ctx, gm_ref, pb::Snoop { text: line.clone() });
    }
}

/// The final removal of an avatar (`social::hooks::on_player_leaving`, after the linger): `character` stops being a
/// snooper everywhere and a target (the legacy `CPlayer` died with the logout). While an avatar lingers its entries
/// stay.
pub fn on_leave(svc: &mut Services, character: CharacterId) {
    svc.chat.snoop.forget_snooper(character);
    svc.chat.snoop.forget_target(character);
}
