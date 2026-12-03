// The sword-trail triggers of the client (Plan/41 section 18.3, Plan/31 section 17.3; WP-REND-31): the sim events `SwordTrail` and `SwordTrailClear` that the animation
// code raises when a PLAYER's motion starts with or without `MOP_SWDFORCE` (`flyff-sim` `anim/select.rs`), turned into the renderer requests
// `fx.swordTrail` / `fx.swordTrailClear`. The trails themselves are built by `render/sfx/SwordForce.ts`.
//
//   SwordTrail{hit_slow}   `fx.swordTrail(id, {hitSlow, option, loop})`: `option` is the RIGHT weapon's `GetAttrOption` word (the original colours both hands by it:
//                          the own character reads `GetWeaponItem()->GetAbilityOption()`, the others `m_aEquipInfo[PARTS_RWEAPON].nOption & 0xFF`), `loop` is true for the
//                          one motion of the original that loops a force swing - the hold of a magic cast (`ProcessStateMagicCasting` -> `SetMotion(m_dwMotion + 1,
//                          ANILOOP_LOOP, MOP_SWDFORCE | ...)`, state `OBJSTA_ATK_CASTING2`). The event has no loop word and the sim is not rebuilt, so it is read from
//                          the state word of the mover in the render view; an iteration with several steps may deliver the event after the state moved on, and the trail
//                          then plays once (cosmetic)
//   SwordTrailClear        `fx.swordTrailClear(id)`

import type { ClientContext } from '../../app/context';
import { PARTS_RWEAPON } from '../../gen/defs/neuz';
import { EntityKind } from '../entities';
import type { SimEventRecord } from '../simEvents';
import { OBJSTA_ATK_ALL } from './bossIds';
import type { FxRuntime } from './runtime';

/** `OBJSTA_ATK_CASTING2`: the state of the casting hold (flyff-sim `types.rs`). */
export const OBJSTA_ATK_CASTING2 = 0x000c_0000;

/** `loop` of a trail: the mover's state word is the casting hold. */
export function trailLoops(state: number): boolean {
  return (state & OBJSTA_ATK_ALL) === OBJSTA_ATK_CASTING2;
}

export function registerTrailHandlers(ctx: ClientContext, rt: FxRuntime): void {
  ctx.sim.events.on(['SwordTrail'], (e: SimEventRecord) => {
    const rec = ctx.entities.get(e.objId);
    if (rec?.kind !== EntityKind.Player) return;
    const fx = rt.fx();
    if (!fx?.swordTrail) return;
    const option = rec.visual?.equip.get(PARTS_RWEAPON)?.option ?? 0;
    const state = ctx.sim.view?.stateOf(e.objId) ?? 0;
    rt.stats.swordTrails += 1;
    fx.swordTrail(e.objId, { hitSlow: e.words[0] !== 0, option, loop: trailLoops(state) });
  });
  ctx.sim.events.on(['SwordTrailClear'], (e: SimEventRecord) => {
    const rec = ctx.entities.get(e.objId);
    if (rec?.kind !== EntityKind.Player) return;
    const fx = rt.fx();
    if (!fx?.swordTrailClear) return;
    rt.stats.swordTrailClears += 1;
    fx.swordTrailClear(e.objId);
  });
}
