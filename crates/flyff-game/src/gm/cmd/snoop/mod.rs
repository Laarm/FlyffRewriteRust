//! `/snoop` and `/sg` (Plan/23 rows 136 and 137, §6.12; WP-GM-31, F-279, PL-146): the GM receives copies of the whispers,
//! chat, party and guild chat of a player, and a guild's chat goes to the audit log.
//!
//! * `/snoop <name> [1]` (row 136, administrator, `needs_self`): the ISSUER becomes a snooper of the target; `1` (the
//!   legacy `bRelease = atoi(token)`, read from the NEXT TOKEN) removes him again. The state is
//!   [`SnoopState`](crate::chat::ingress::SnoopState); the copies are made by `snoop_copy`.
//! * `/sg <guildName> [1]` (row 137): `set_guild(guild, release == 0)`; every chat line of a flagged guild writes ONE
//!   `gm.snoop {guild, from, text}` record to the JSONL audit (no database, PL-146, D2).
//!
//! The confirmation lines and the `ReturnSay{3}` for an unknown guild are new (the legacy was silent); they exist so
//! that a console `as <name>` run and the GM see the state.

use crate::chat::actor;
use crate::gm::target::{self, Target};
use crate::gm::{CmdArgs, CmdCtx, CmdDone, CmdError, CmdResult};

/// The legacy `atoi(token) != 0` for the release flag: the leading ASCII digits of the token decide. `-1` arrives as
/// the token `-` (the scanner makes `-` a delimiter), `=` and words are 0, so they do NOT release (`GetNumber` would
/// read `-1` and `=` differently; the legacy used `atoi`).
pub fn release_flag(token: &str) -> bool {
    token
        .bytes()
        .take_while(u8::is_ascii_digit)
        .any(|b| b != b'0')
}

/// `/snoop <name> [1]` (row 136).
///
/// * an empty token does nothing and prints nothing (legacy); an unknown name is `NotFound` (`ReturnSay{3}`);
/// * a name that resolves to the issuer himself does nothing and prints nothing, whatever its spelling (the legacy
///   compared the typed name case-sensitively before any lookup);
/// * release (`1`, `2`, `07`): removes the issuer from that target whatever its state (an offline known target
///   included; releasing what is not watched is a silent no-op) and prints `Stopped snooping <name>.` only when it
///   removed something;
/// * watch (`0`, `-1`, `=`, a word, nothing): an offline known target is `Offline` (`TID_GAME_NOTLOGIN`); when the
///   issuer's STORED authority is below the tier of this row (a console `as <plain player> /snoop ..`: the copies
///   are gated by the receiving character, see `snoop_copy`) the line is `Refused` and nothing is stored; else the
///   issuer is added and `Snooping <name>.` is printed.
pub fn snoop(cx: &mut CmdCtx<'_, '_>, args: &mut CmdArgs<'_>) -> CmdResult {
    let token = args.token().to_owned();
    if token.is_empty() {
        return Ok(CmdDone::default());
    }
    let release = release_flag(args.token());
    let Some(me) = cx.self_player.and_then(|p| actor(cx.ctx, p)) else {
        return Err(CmdError::NeedsSelf);
    };
    let (target_id, name, online) = match target::find(cx.svc, &token) {
        Target::Unknown => return Err(CmdError::NotFound(token)),
        Target::Offline { id, name } => (id, name, false),
        Target::Online { id, name, .. } => (id, name, true),
    };
    if target_id == me.character {
        return Ok(CmdDone::default());
    }
    if release {
        if cx.svc.chat.snoop.release(target_id, me.character) {
            cx.out.text(format!("Stopped snooping {name}."));
        }
        return Ok(CmdDone::on(name));
    }
    if !online {
        return Err(CmdError::Offline(name));
    }
    let Some(min) = cx.svc.gm.registry.lookup("snoop").map(|s| s.min_auth) else {
        return Err(CmdError::Internal("the snoop row is not registered".into()));
    };
    if !me.authority.at_least(min) {
        return Err(CmdError::Refused(format!(
            "{}: not an administrator, no copies would be delivered",
            me.name
        )));
    }
    cx.svc.chat.snoop.watch(target_id, me.character);
    cx.out.text(format!("Snooping {name}."));
    Ok(CmdDone::on(name))
}

/// `/sg <guildName> [1]` (row 137): switches the audit logging of a guild's chat on (default) or off (`1`).
///
/// An empty token does nothing; an unknown guild (ASCII case-insensitive, PL-058; a name with spaces needs quotes) is
/// `NotFound` (`ReturnSay{3}`). The flag is runtime only (the legacy `m_bLog` lived in the core), it survives the GM
/// who set it, and the id of a dissolved guild left in the set is harmless (ids are not reused).
pub fn snoop_guild(cx: &mut CmdCtx<'_, '_>, args: &mut CmdArgs<'_>) -> CmdResult {
    let token = args.token().to_owned();
    if token.is_empty() {
        return Ok(CmdDone::default());
    }
    let release = release_flag(args.token());
    let Some(gid) = cx.svc.social.guild.by_name(&token) else {
        return Err(CmdError::NotFound(token));
    };
    let name = cx
        .svc
        .social
        .guild
        .get(gid)
        .map_or(token, |g| g.name.clone());
    cx.svc.chat.snoop.set_guild(gid, !release);
    if release {
        cx.out
            .text(format!("Chat of guild {name} is no longer logged."));
    } else {
        cx.out.text(format!("Chat of guild {name} is logged."));
    }
    Ok(CmdDone::on(name))
}
