//! The broadcast and cosmetic GM commands (Plan/23 §4.2, §4.6, §4.7; WP-GM-30; `FuncTextCmd.cpp:5203-5252, 3702-3731,
//! 3344-3376, 2130-2148`): `/arb` (row 1), `/fs` (39), `/ss` (40), `/frain` (41), `/sr` (42), `/id` (73), `/mu`
//! (116) and `/so` (117). Row 89 `/ctd` is NOT here: it stays `Deferred("PL-147")` (F-101, 23 §13 Q4).
//!
//! * the weather is ONE global state (the Core's `CEnvironment`), so rows 39-42 need no character and ignore the
//!   GM's world; `/frain` and `/sr` call exactly `event::weather::{fall_rain, stop_rain}` (22 §17.5);
//! * `/mu` and `/so` reach every in-world session of the GM's world on any layer (the Core relay of
//!   `PlayMusic`/`PlaySound` to the users of the world), the GM included;
//! * a legacy row keeps its silent behaviour on bad input (23 §3.4): `/id` and `/mu` with a bad argument say nothing.

use crate::chat::route::npc_say;
use crate::ctx::PlayerRef;
use crate::event::weather;
use crate::gm::{CmdArgs, CmdCtx, CmdDone, CmdError, CmdResult};
use crate::skill::apply::do_active_skill;
use crate::skill::area::in_range_obj;
use crate::world::fx::{Sound, music_world, sound_world};
use crate::world::grid::LinkSet;
use flyff_common::ObjId;
use flyff_common::defs::skill::{
    SI_ASS_CHEER_ACCURACY, SI_ASS_CHEER_BEEFUP, SI_ASS_CHEER_CANNONBALL, SI_ASS_CHEER_CATSREFLEX,
    SI_ASS_CHEER_HASTE, SI_ASS_CHEER_HEAPUP, SI_ASS_CHEER_MENTALSIGN, SI_ASS_CHEER_QUICKSTEP,
    SI_ASS_HEAL_PATIENCE, SI_RIN_SQU_GEBURAHTIPHRETH, SI_RIN_SUP_HOLYGUARD, SI_RIN_SUP_PROTECT,
    SI_RIN_SUP_SPIRITUREFORTUNE,
};

/// The issuer's character.
fn me(cx: &CmdCtx<'_, '_>) -> Result<PlayerRef, CmdError> {
    cx.self_player.ok_or(CmdError::NeedsSelf)
}

/// The 13 `(skill, level)` pairs `/arb` casts on every target, in the order of the original: nine assist skills at
/// level 20, then four ringmaster skills at level 10.
pub const ARB_SKILLS: [(u32, u32); 13] = [
    (SI_ASS_CHEER_HASTE, 20),
    (SI_ASS_HEAL_PATIENCE, 20),
    (SI_ASS_CHEER_HEAPUP, 20),
    (SI_ASS_CHEER_CANNONBALL, 20),
    (SI_ASS_CHEER_MENTALSIGN, 20),
    (SI_ASS_CHEER_BEEFUP, 20),
    (SI_ASS_CHEER_QUICKSTEP, 20),
    (SI_ASS_CHEER_CATSREFLEX, 20),
    (SI_ASS_CHEER_ACCURACY, 20),
    (SI_RIN_SUP_PROTECT, 10),
    (SI_RIN_SUP_HOLYGUARD, 10),
    (SI_RIN_SUP_SPIRITUREFORTUNE, 10),
    (SI_RIN_SQU_GEBURAHTIPHRETH, 10),
];

/// `IsRangeObj` distance of `/arb` in metres (added to the two body radii, `skill::area::in_range_obj`).
pub const ARB_RANGE: f32 = 7.0;

/// The link-map range of the `/arb` sweep (`FOR_LINKMAP(.., 1, ..)`).
const ARB_LINK_RANGE: i32 = 1;

/// The text the original printed once per buffed target.
const ARB_DONE: &str = "Successfully buffed!";

/// The longest `/id` text (the original's `strlen(token) > 260`).
const MAX_INDIRECT_BYTES: usize = 260;

/// Row 1 `/arb (AroundBuff)`: every live player within [`ARB_RANGE`] of the GM on the GM's layer (the GM
/// included) gets the 13 buffs of [`ARB_SKILLS`], cast by itself on itself, whatever its party, guild or PvP state
/// (KEEP: enemies are buffed too). One `Successfully buffed!` per target goes to the GM's chat box (FIX: the
/// original used the centre notice, which a per-target list would flood, BFIX1 #006), whether or not a skill took
/// (KEEP). With `features.around_buff` off (the build without `__AROUND_BUFF` had no such command) an
/// administrator gets a reason text instead of the unknown-command reply (FIX, R24 a).
pub fn around_buff(cx: &mut CmdCtx<'_, '_>, _args: &mut CmdArgs<'_>) -> CmdResult {
    if !cx.ctx.cfg.rules.features.around_buff {
        return Err(CmdError::Refused(
            "AroundBuff: not available (features.around_buff is off)".to_owned(),
        ));
    }
    let gm = me(cx)?.0;
    let Some((world, layer, pos)) = cx.ctx.worlds.core(gm).map(|c| (c.world, c.layer, c.pos))
    else {
        return Ok(CmdDone::default());
    };
    // the candidates first, in link-map order; the buffs below move nobody
    let mut candidates = Vec::new();
    if let Some(l) = cx.ctx.worlds.layer(world, layer) {
        l.grid
            .for_each_legacy(pos, ARB_LINK_RANGE, LinkSet::Players, |id| {
                candidates.push(id);
            });
    }
    let targets: Vec<ObjId> = candidates
        .into_iter()
        .filter(|&id| {
            cx.ctx
                .worlds
                .mover(id)
                .is_some_and(|m| !m.core.deleted && crate::combat::state::is_live(m))
                && in_range_obj(cx.ctx, id, gm, ARB_RANGE)
        })
        .collect();
    for t in targets {
        for (skill, level) in ARB_SKILLS {
            do_active_skill(cx.svc, cx.ctx, t, skill, level, t, false);
        }
        cx.out.chat_text(ARB_DONE);
    }
    Ok(CmdDone::default())
}

/// Row 39 `/fs (FallSnow)`: accepted, nothing happens (the shipped build defines `__ENVIRONMENT_EFFECT`, so the
/// Core does not register the snow packets, `DPCoreSrvr.cpp:74-82`). No reply, no message, no state. The dispatcher
/// still writes the `gm.command` record.
pub fn fall_snow(_cx: &mut CmdCtx<'_, '_>, _args: &mut CmdArgs<'_>) -> CmdResult {
    Ok(CmdDone::default())
}

/// Row 40 `/ss (StopSnow)`: as [`fall_snow`].
pub fn stop_snow(_cx: &mut CmdCtx<'_, '_>, _args: &mut CmdArgs<'_>) -> CmdResult {
    Ok(CmdDone::default())
}

/// Row 41 `/frain (FallRain)`: the weather service sets its authority flag and the effect, with NO message; the
/// next `weather_minute` run (at most 60 s later) broadcasts `Environment{effect: true}` once. A player who joins
/// before it reads the stored state in its join batch. `/frain` while the rain is on makes the next minute
/// broadcast again (KEEP).
pub fn fall_rain(cx: &mut CmdCtx<'_, '_>, _args: &mut CmdArgs<'_>) -> CmdResult {
    weather::fall_rain(cx.svc, cx.ctx);
    Ok(CmdDone::default())
}

/// Row 42 `/sr (StopRain)`: the authority and the effect off, and `Environment{effect: false}` to every in-world
/// session in the same tick, also when no rain was on (KEEP).
pub fn stop_rain(cx: &mut CmdCtx<'_, '_>, _args: &mut CmdArgs<'_>) -> CmdResult {
    weather::stop_rain(cx.svc, cx.ctx);
    Ok(CmdDone::default())
}

/// Row 73 `/id (indirect) <objId> <text>`: the mover `objId` says `text` (`ChatNtf` with its id to everybody who
/// has it in view, itself included when it is a player), with no filter and no word change. Any mover counts
/// (NPC, monster, pet, player) and the issuer is not used, so the console and the admin API run it without `as`.
/// Silent (legacy rows are silent on bad input, 23 §3.4) for a missing or unknown object, an empty text and a text
/// of more than 260 bytes. NOT ported: for a PLAYER speaker in the quiz world the original limited the hearers to
/// a squared distance of 10, and it forwarded the line to the GMs that snoop the speaker.
pub fn indirect(cx: &mut CmdCtx<'_, '_>, args: &mut CmdArgs<'_>) -> CmdResult {
    let id = args.number() as u32;
    let text = args.last_full();
    if text.len() > MAX_INDIRECT_BYTES {
        return Ok(CmdDone::default());
    }
    let text = text.trim_end();
    if text.is_empty() {
        return Ok(CmdDone::default());
    }
    let obj = ObjId(id);
    if !cx.ctx.worlds.mover(obj).is_some_and(|m| !m.core.deleted) {
        return Ok(CmdDone::default());
    }
    npc_say(&*cx.svc, cx.ctx, obj, text);
    Ok(CmdDone::on(format!("obj {id}")))
}

/// The world of the GM's character.
fn world_of(cx: &CmdCtx<'_, '_>, who: PlayerRef) -> Option<flyff_common::WorldId> {
    cx.ctx.worlds.core(who.0).map(|c| c.world)
}

/// Row 116 `/mu (music) <musicId>`: `PlayMusic{id}` to every in-world session of the GM's world, any layer, the GM
/// included. A missing argument or an id of 0 or less sends nothing (FIX: the original broadcast id 0, which every
/// client ignores). The id is not validated (the client ignores unknown ids).
pub fn music(cx: &mut CmdCtx<'_, '_>, args: &mut CmdArgs<'_>) -> CmdResult {
    let who = me(cx)?;
    let n = args.number();
    if n <= 0 {
        return Ok(CmdDone::default());
    }
    if let Some(world) = world_of(cx, who) {
        music_world(cx.ctx, world, n as u32);
    }
    Ok(CmdDone::default())
}

/// Row 117 `/so (sound) <soundId>`: `PlaySound{id}` to every in-world session of the GM's world; the rules of
/// [`music`].
pub fn sound(cx: &mut CmdCtx<'_, '_>, args: &mut CmdArgs<'_>) -> CmdResult {
    let who = me(cx)?;
    let n = args.number();
    if n <= 0 {
        return Ok(CmdDone::default());
    }
    if let Some(world) = world_of(cx, who) {
        sound_world(cx.ctx, world, &Sound::Id(n as u32));
    }
    Ok(CmdDone::default())
}
