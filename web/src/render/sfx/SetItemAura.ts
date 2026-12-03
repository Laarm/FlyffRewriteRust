// Set-item auras (Plan/41 section 18.5, WP-REND-33; `CMover::ProcessETC` Mover.cpp:3326-3333, `CMover::CreateAbilityOption_SetItemSFX` :4416-4705,
// `GetSetItemClient` :8855-8911, `CSfxPartsLinkShoulder` Sfx.cpp:3887-4040). A player who wears the four armour parts (upper body, hands, feet, cap) with the
// same upgrade level n >= 3 gets a group of looping effects that hang on bones of the skeleton:
//
//   rows        `auraRowsFor(n)`: the effect id, the link (a bone, see below), the y offset and the absolute scale of every instance of n = 3..10 (2, 1, 4, 6, 8, 9,
//               11 and 14 instances). Plan/41 section 18.5 prints one column per level and loses the per-row offsets; the C++ listing wins
//   links       0 / 1 right / left shoulder (bones 15 / 11), 2 / 3 elbows (16 / 12), 4 / 5 the point 60 % from shoulder to elbow, 6 / 7 body (bones 2 / 3), 8 / 9 the
//               hands (`special.r_hand` / `l_hand`), 26 and 29 the feet (raw bones)
//   placement   every frame at `world * bone[b]`'s translation `- (0, 0.05, 0) - (0, offset, 0)`, then the lift 0.2 of `CSfx::Render`; yaw 0; loops forever
//   lifetime    `SetItemAuras.tick` (60 Hz) polls `hooks.setItemLevel(mover)` for every player in view (the `MVRF_SETITEMSFX` flag = a live group); each aura ends itself when
//               the level is below 3 or no longer the one it was made for, or its mover is gone
//   hidden      by `hooks.shoulderHidden(mover, telescope)`: TRANSPARENT_MODE, the quiz disguise, the own character in the telescope view
//
// A drawn mover that has no pose data on one frame (the Low tier skips the pose of far movers on alternate frames) keeps its last placement.

import {
  XI_GEN_ITEM_SETITEM03,
  XI_GEN_ITEM_SETITEM04,
  XI_GEN_ITEM_SETITEM05,
  XI_GEN_ITEM_SETITEM06,
  XI_GEN_ITEM_SETITEM07,
  XI_GEN_ITEM_SETITEM08,
  XI_GEN_ITEM_SETITEM09,
  XI_GEN_ITEM_SETITEM10,
  XI_SETIEM_EFFECTHAND,
} from '../../gen/defs/obj';
import type { SfxHandle } from '../fx';
import type { SfxBehavior } from './classSpec';
import type { V3, WorldQuery } from './SfxSystem';
import type { PartsWorld } from './worldQuery';

/** One effect of a set-item group. */
export interface AuraRow {
  /** The effect id (`XI_GEN_ITEM_SETITEM03..10` or `XI_SETIEM_EFFECTHAND`). */
  readonly xi: number;
  /** `m_nPartsLink`. */
  readonly link: number;
  /** `m_v3Offset.y`. */
  readonly offsetY: number;
  /** `SetScale`: an absolute scale that replaces the `sfx-table` one. */
  readonly scale?: readonly [number, number, number];
}

const row = (
  xi: number,
  link: number,
  offsetY = 0,
  scale?: readonly [number, number, number],
): AuraRow => (scale ? { xi, link, offsetY, scale } : { xi, link, offsetY });
const same = (k: number): readonly [number, number, number] => [k, k, k];

const S3 = XI_GEN_ITEM_SETITEM03;
const S4 = XI_GEN_ITEM_SETITEM04;
const S5 = XI_GEN_ITEM_SETITEM05;
const S6 = XI_GEN_ITEM_SETITEM06;
const S7 = XI_GEN_ITEM_SETITEM07;
const S8 = XI_GEN_ITEM_SETITEM08;
const S9 = XI_GEN_ITEM_SETITEM09;
const S10 = XI_GEN_ITEM_SETITEM10;
const HAND = XI_SETIEM_EFFECTHAND;

/** The groups of n = 3..10, in the order `CreateAbilityOption_SetItemSFX` makes them. */
export const AURA_ROWS: Readonly<Record<number, readonly AuraRow[]>> = {
  3: [row(S3, 0, 0.1), row(S3, 1, 0.1)],
  4: [row(S4, 6, 0, same(3))],
  5: [row(S5, 0, 0.1), row(S5, 1, 0.1), row(S5, 4), row(S5, 5)],
  6: [row(S6, 0), row(S6, 1), row(S6, 4), row(S6, 5), row(S6, 2, 0.1), row(S6, 3, 0.1)],
  7: [
    row(S7, 0),
    row(S7, 1),
    row(S7, 4),
    row(S7, 5),
    row(S7, 2, 0.1),
    row(S7, 3, 0.1),
    row(S7, 8, 0.1),
    row(S7, 9, 0.1),
  ],
  8: [
    row(S8, 0),
    row(S8, 1),
    row(S8, 4),
    row(S8, 5),
    row(S8, 2, 0.1),
    row(S8, 3, 0.1),
    row(S8, 8, 0.1),
    row(S8, 9, 0.1),
    row(HAND, 9, 0.2),
  ],
  9: [
    row(S9, 0),
    row(S9, 1),
    row(S9, 4),
    row(S9, 5),
    row(S9, 2, 0.1),
    row(S9, 3, 0.1),
    row(S9, 8, 0.1),
    row(S9, 9, 0.1),
    row(S9, 26, 0, same(1.5)),
    row(S9, 29, 0, same(1.5)),
    row(HAND, 9, 0.2),
  ],
  10: [
    row(S10, 0),
    row(S10, 1),
    row(S10, 4),
    row(S10, 5),
    row(S10, 6, 0, [3, 4.5, 3]),
    row(S10, 7, 0, same(3)),
    row(S10, 8, 0.1),
    row(S10, 9, 0.1),
    row(S10, 2),
    row(S10, 3),
    row(S10, 26),
    row(S10, 29),
    row(HAND, 8, 0.2),
    row(HAND, 9, 0.2),
  ],
};

/** The group of level `n` (none below 3; levels above 10 do not exist, `GetSetItemClient` starts at 10). */
export function auraRowsFor(n: number): readonly AuraRow[] {
  return AURA_ROWS[n] ?? [];
}

/** The raw bone of a link that is not a hand or a blend (`GetMatrixBone(n)`); `undefined` for a link the class does not know. */
const LINK_BONE: Readonly<Record<number, number>> = {
  0: 15,
  1: 11,
  2: 16,
  3: 12,
  6: 2,
  7: 3,
  26: 26,
  29: 29,
};
/** The blends: link 4 = shoulder (15) .. elbow (16), link 5 = shoulder (11) .. elbow (12), at 0.6. */
const LINK_BLEND: Readonly<Record<number, readonly [number, number]>> = {
  4: [15, 16],
  5: [11, 12],
};
/** `D3DXVec3Lerp(.., 0.6f)`. */
export const BLEND_AT = Math.fround(0.6);
/** `vPos.y = mPartMatrix._42 - 0.05f`. */
export const AURA_DROP_Y = Math.fround(0.05);

/** What a link position needs of the world (the bone lookups of the render view). */
export type AuraWorld = Pick<WorldQuery, 'bonePos' | 'handBone'>;

const _a: V3 = [0, 0, 0];
const _b: V3 = [0, 0, 0];
const ORIGIN: readonly [number, number, number] = [0, 0, 0];

/** The world position of the bone a link names (`false` without a pose or a bone). */
export function linkPosition(world: AuraWorld, id: number, link: number, out: V3): boolean {
  const blend = LINK_BLEND[link];
  if (blend) {
    if (!world.bonePos?.(id, blend[0], ORIGIN, _a) || !world.bonePos(id, blend[1], ORIGIN, _b))
      return false;
    // `D3DXVec3Lerp(&v, &p1, &p2, 0.6f)`
    for (let k = 0; k < 3; k++) out[k] = (_a[k] ?? 0) + ((_b[k] ?? 0) - (_a[k] ?? 0)) * BLEND_AT;
    return true;
  }
  let bone: number | undefined = LINK_BONE[link];
  if (link === 8 || link === 9) bone = world.handBone?.(id, link === 8 ? 0 : 1);
  if (bone === undefined || bone < 0) return false;
  return world.bonePos?.(id, bone, ORIGIN, out) === true;
}

/** The state an aura instance carries (`SfxInstance.aura`). */
export interface AuraState {
  readonly link: number;
  readonly offsetY: number;
  /** `m_nOldAbilityOption`: the set level the aura was made for. */
  readonly level: number;
  /** The aura was placed at least once (a later frame without data keeps that placement). */
  placed: boolean;
}

const telescopeOf = (world: unknown): number =>
  (world as Partial<PartsWorld> & { telescope?: number }).telescope ?? 0;
const drawnOf = (world: unknown, id: number): boolean =>
  (world as Partial<PartsWorld>).isDrawn?.(id) !== false;

const tmp: V3 = [0, 0, 0];

/** `CSfxPartsLinkShoulder`: follows a bone of the owner, ends with the set. */
export const shoulderLink: SfxBehavior = {
  tick(inst, host) {
    const aura = inst.aura;
    if (!aura) return undefined;
    // `IsInvalidObj(pMover)`: the owner is gone
    if (!host.world.posOf(inst.idSrc, tmp)) return 'end';
    const n = host.hooks.setItemLevel?.(inst.idSrc) ?? 0;
    // `nAbilityOption < 3 || nAbilityOption != m_nOldAbilityOption`
    if (n < 3 || n !== aura.level) return 'end';
    return undefined;
  },
  place(inst, host) {
    const aura = inst.aura;
    if (!aura) return true; // a plain id request (no group): stands where it was made
    const src = inst.idSrc;
    if (host.hooks.shoulderHidden?.(src, telescopeOf(host.world)) === true) return false;
    // the mover is not drawn this frame (culled, out of range): nothing is shown
    if (!drawnOf(host.world, src)) return false;
    const out = tmp;
    if (!linkPosition(host.world, src, aura.link, out)) {
      // a mover that has been placed once keeps its last placement (no blinking when the pose is skipped); one that never had a bone draws nothing
      return aura.placed;
    }
    inst.pos[0] = out[0];
    inst.pos[1] = out[1] - AURA_DROP_Y - aura.offsetY;
    inst.pos[2] = out[2];
    inst.angle = 0;
    aura.placed = true;
    return true;
  },
};

// ---- the manager ---------------------------------------------------------------------------------------------------------------------

/** What the manager needs of the effect system. */
export interface AuraHost {
  createAura(
    xi: number,
    o: {
      src: number;
      link: number;
      offsetY: number;
      level: number;
      scale?: readonly [number, number, number];
    },
  ): SfxHandle;
  /** The effect still exists. */
  alive(handle: SfxHandle): boolean;
  remove(handle: SfxHandle): void;
}

export interface SetItemAuraDeps {
  readonly sfx: AuraHost;
  readonly world: () => Pick<PartsWorld, 'forEachPlayer' | 'exists'>;
  /** `hooks.setItemLevel(mover)`: the set level (`GetSetItemClient`). */
  readonly level: (mover: number) => number;
}

interface Group {
  readonly level: number;
  readonly handles: SfxHandle[];
  /** No instance was accepted (a missing `.sfx` file): the group waits for a change of the level instead of being made again every tick. */
  readonly failed: boolean;
}

export interface SetItemAuraStats {
  /** Movers with a group, live instances of all groups, groups made so far. */
  movers: number;
  instances: number;
  made: number;
  /** The set level of every mover with a group. */
  levels: Record<number, number>;
}

/** `ProcessETC` of every player in view: makes the group of a mover whose set level is 3 or more. */
export class SetItemAuras {
  private readonly groups = new Map<number, Group>();
  private made = 0;

  constructor(private readonly deps: SetItemAuraDeps) {}

  /** One 60 Hz tick (after the system's own step: the auras that ended have been swept). */
  tick(): void {
    const world = this.deps.world();
    const sfx = this.deps.sfx;
    // the groups that are gone: every instance ended, or the owner left the table
    for (const [id, g] of this.groups) {
      if (!world.exists(id)) {
        for (const h of g.handles) sfx.remove(h);
        this.groups.delete(id);
        continue;
      }
      if (!g.failed && !g.handles.some((h) => sfx.alive(h))) this.groups.delete(id);
    }
    // the poll: a player in view without a live group gets one when the set level is 3 or more
    world.forEachPlayer((id) => {
      const known = this.groups.get(id);
      const n = this.deps.level(id);
      if (known) {
        // a failed group (nothing was accepted) is tried again once the level changed
        if (known.failed && known.level !== n) this.groups.delete(id);
        else return;
      }
      if (n < 3) return;
      const rows = auraRowsFor(n);
      const handles = rows.map((r) =>
        sfx.createAura(r.xi, {
          src: id,
          link: r.link,
          offsetY: r.offsetY,
          level: n,
          ...(r.scale ? { scale: r.scale } : {}),
        }),
      );
      this.made++;
      const live = handles.some((h) => sfx.alive(h));
      this.groups.set(id, { level: n, handles, failed: !live });
    });
  }

  /** The live instances of mover `id`'s group (tests, probes). */
  handlesOf(id: number): readonly SfxHandle[] {
    return this.groups.get(id)?.handles ?? [];
  }

  stats(): SetItemAuraStats {
    let instances = 0;
    const levels: Record<number, number> = {};
    for (const [id, g] of this.groups) {
      levels[id] = g.level;
      for (const h of g.handles) if (this.deps.sfx.alive(h)) instances++;
    }
    return { movers: this.groups.size, instances, made: this.made, levels };
  }

  clear(): void {
    for (const g of this.groups.values()) for (const h of g.handles) this.deps.sfx.remove(h);
    this.groups.clear();
  }
}
