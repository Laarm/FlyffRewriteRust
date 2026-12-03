//! GM inspection (Plan/23 §4.3, §4.4, §4.7, §9.1; WP-GM-29, F-279): `/count` (`/cnt`), `/ip`, `/userlist` (`/ul`) and
//! the `MoverFocusReq` answer.
//!
//! * `/cnt` (row 32, authority L) queues `GetPlayerCount{n}` (the client prints `TID_ADMIN_WORLDCOUNT`) and
//!   `Text("Players online: n")`: `n` is the number of characters with an avatar in this process (a lingering avatar
//!   counts, like the legacy `g_UserMng.GetCount()`; the issuer counts too).
//! * `/ul` (row 134, authority P) queues ONE `GetCorePlayer{names}` with the stored spelling of every online
//!   character, in `CharacterId` order.
//! * `/ip [name]` (row 36, authority M) queues `GetPlayerAddr{name, addr}` with the peer address the gateway saw
//!   when the socket was accepted ([`flyff_common::rt::SessionSink::peer_ip`], kept across a re-attach). A character
//!   without a socket (offline, or lingering) answers the legacy "not connected" text; an unknown or empty name
//!   answers `ReturnSay{3}`.
//! * [`on_mover_focus_req`]: the GM client asks for the gold and EXP of the player it focused. Answered only to a
//!   requester whose STORED authority is at least L (VR-073); anybody else gets no reply at all, so a modified client
//!   learns nothing (the legacy `OnMoverFocus` had no check, the browser only sends it for a GM).

use crate::chat::send_to;
use crate::ctx::{GameCtx, PlayerRef, Services};
use crate::gm::target::{self, Target};
use crate::gm::{CmdArgs, CmdCtx, CmdDone, CmdError, CmdResult, OutLine};
use flyff_common::CharacterId;
use flyff_common::gm::Authority;
use flyff_proto::pb;
use std::net::IpAddr;

/// `/count` (row 32): `GetPlayerCount{n}` and `Text("Players online: n")`, `n` = the characters with an avatar.
pub fn count(cx: &mut CmdCtx<'_, '_>, _args: &mut CmdArgs<'_>) -> CmdResult {
    let n = u32::try_from(cx.svc.presence.online_count()).unwrap_or(u32::MAX);
    cx.out.lines.push(OutLine::PlayerCount(n));
    cx.out.text(format!("Players online: {n}"));
    Ok(CmdDone::default())
}

/// `/userlist` (row 134): one `GetCorePlayer{names}` with the name of every online character, in `CharacterId`
/// order, the stored spelling (an avatar that lingers is still listed, like `/cnt` counts it).
pub fn userlist(cx: &mut CmdCtx<'_, '_>, _args: &mut CmdArgs<'_>) -> CmdResult {
    let names: Vec<String> = cx
        .svc
        .presence
        .iter()
        .filter(|e| e.online.is_some())
        .map(|e| e.name.clone())
        .collect();
    cx.out.lines.push(OutLine::CorePlayers(names));
    Ok(CmdDone::default())
}

/// The text of a peer address: an IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) prints as IPv4. The gateway already
/// canonicalises (`http::client_ip`); this is the second belt. At most 45 characters, the field allows 63.
pub fn addr_text(ip: IpAddr) -> String {
    ip.to_canonical().to_string()
}

/// `/ip <name>` (row 36): `GetPlayerAddr{name, addr}` of an online character with a socket.
///
/// * an empty token or an unknown name: `NotFound` (`ReturnSay{3}`; the legacy replied with an empty name for an
///   empty token and so do we);
/// * a known character without a socket (offline, or lingering: no peer): `Offline` (`TID_GAME_NOTLOGIN`);
/// * a sink that knows no address: `Refused("<name>: address unknown")`, never an empty `addr`.
pub fn ip(cx: &mut CmdCtx<'_, '_>, args: &mut CmdArgs<'_>) -> CmdResult {
    let token = args.token().to_owned();
    if token.is_empty() {
        return Err(CmdError::NotFound(token));
    }
    let (name, player) = match target::find(cx.svc, &token) {
        Target::Unknown => return Err(CmdError::NotFound(token)),
        Target::Offline { name, .. } => return Err(CmdError::Offline(name)),
        Target::Online { name, player, .. } => (name, player),
    };
    // `Target::Online.session` is copied from the directory even for a lingering avatar: the entry of the avatar
    // knows whether a socket is bound now
    let Some(session) = cx.ctx.session_of(player) else {
        return Err(CmdError::Offline(name));
    };
    let Some(peer) = cx.ctx.outbox.peer_ip(session) else {
        return Err(CmdError::Refused(format!("{name}: address unknown")));
    };
    cx.out.lines.push(OutLine::PlayerAddr {
        addr: addr_text(peer),
        name: name.clone(),
    });
    Ok(CmdDone::on(name))
}

/// `MoverFocusReq{id_player}` (Plan/23 §9.1, VR-073): the focused character's gold and EXP for a GM client.
///
/// * the requester's stored authority (`PlayerIdent.authority`, the value the command gate and the chat read, never
///   a client value) must be at least `GAMEMASTER`; below it the request is dropped without any reply, error, kick
///   or audit;
/// * `id_player` is a `CharacterId`: an online character (a lingering one too, the GM himself too) answers
///   `MoverFocusNtf{id_player, gold, exp}` (obj_id 0); an offline or unknown id gets no reply (legacy);
/// * no range, world or layer condition (the legacy had none); stateless, the server never pushes the message.
pub fn on_mover_focus_req(
    svc: &mut Services,
    ctx: &mut GameCtx<'_>,
    who: PlayerRef,
    m: pb::MoverFocusReq,
) {
    let allowed = ctx
        .player(who)
        .and_then(|mv| mv.player())
        .is_some_and(|p| p.ident.authority.at_least(Authority::GAMEMASTER));
    if !allowed {
        tracing::debug!(
            id_player = m.id_player,
            "MoverFocusReq below GAMEMASTER dropped"
        );
        return;
    }
    let Some(online) = svc
        .presence
        .get(CharacterId(m.id_player))
        .and_then(|e| e.online)
    else {
        return;
    };
    let Some((gold, exp)) = ctx
        .player(PlayerRef(online.obj))
        .and_then(|mv| mv.player())
        .map(|p| (p.items.gold, p.progression.exp))
    else {
        return;
    };
    send_to(
        ctx,
        who,
        pb::MoverFocusNtf {
            id_player: m.id_player,
            gold,
            exp,
        },
    );
}
