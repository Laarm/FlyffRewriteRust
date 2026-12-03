// Sword trails (Plan/41 section 18.3, WP-REND-31; `CModelObject::MakeSWDForce` ModelObject.cpp:1774-1846, `CSwordForce::Add / MakeSpline / Process / Draw`
// ModelObject.cpp:2476-2660, the per-tick reveal :1718-1760, the trigger and the colour table `Mover.cpp:5040-5093`).
//
//   trigger   the sim event `SwordTrail{hit_slow}` of a PLAYER mover that starts a motion with `MOP_SWDFORCE` (`game/fx/trails.ts`); `SwordTrailClear` ends it
//   build     per hand (`PARTS_RWEAPON`, then `PARTS_LWEAPON`) once per event: the weapon's two force points go to `SimWorld.sample_force_path`, which walks the
//             whole swing on a copy of the clock and answers one pair of edge points per clock step (model space, three.js convention); `buildSpline` turns
//             the `n` pairs into `(n - 1) * 4` interpolated pairs = `(n - 1) * 8` strip vertices (vertex `2k` on the force1 line, `2k + 1` on the force2 line)
//   reveal    per cosmetic tick `maxDraw += 8` (one sample interval, NOT scaled by the animation speed); beyond the end the trail stays whole, a LOOPING motion
//             (the hold of a magic cast, `ANILOOP_LOOP | MOP_SWDFORCE`) restarts at 0; nothing advances during the hit pause
//   colour    computed per draw: walking from vertex `maxDraw - 1` down to 0 every step takes 3 off every channel (clamped at 0); the EVEN vertices (the force1
//             line) start at the trail colour, the ODD ones stay black. Plan/41 section 18.3 and ref/20 section 9.3 name the edges the other way round;
//             `ModelObject.cpp:2574-2587` (`i % 2` odd = black) wins
//   draw      `PartsFx.ts`, pass `partsFx`: a triangle strip of `maxDraw - 2` triangles, vertex colour, ONE / ONE, depth test on / write off, cull none, under the
//             mover's world matrix of the frame
//
// All points are the mover's MODEL space in the three.js convention (the sim has mapped them).

import { PARTS_LWEAPON, PARTS_RWEAPON } from '../../gen/defs/neuz';
import type { AttachPoint } from '../movers/attachments';
import type { PartElement } from '../movers/partRules';
import { splineSlerp, type V3 } from './yoyo';

/** `MAX_SF_SLERP`: sub-steps per sample interval. */
export const SWORD_SLERP = 3;
/** `MAX_SF_SLERP * 2 + 2`: the vertices one tick reveals (four pairs = one sample interval). */
export const SWORD_REVEAL = SWORD_SLERP * 2 + 2;
/** `MAX_SF_SWDFORCE`: samples per trail. */
export const SWORD_MAX_SAMPLES = 512;
/** `m_nPause = 5` after a player's melee hit: the ticks the reveal stands still (the same count as the sparks). */
export const SWORD_HIT_PAUSE_TICKS = 5;

type Rgb = [number, number, number];

/** The trail colour of a weapon with upgrade `option` (`nOption & 0xFF`; `Mover.cpp:5063-5077`). */
export function swordColor(option: number): Rgb {
  const o = option & 0xff;
  if (o === 10) return [255, 0, 0];
  if (o === 9) return [255, 150, 0];
  if (o >= 7) return [198, 0, 255];
  if (o >= 5) return [123, 82, 255];
  if (o >= 3) return [129, 221, 251];
  if (o >= 1) return [201, 251, 190];
  return [255, 255, 255];
}

/**
 * The `SetMotion(..., grip)` code of the sim for the attachment a weapon is mounted on: right hand 0, left hand 1, shield (left arm) 2, knuckle
 * (right arm) 3. A wing or an unmounted element has none (the original would read an unset matrix pointer): `null` skips the hand.
 */
export function gripCode(mount: AttachPoint | null): 0 | 1 | 2 | 3 | null {
  switch (mount) {
    case 'rh':
      return 0;
    case 'lh':
      return 1;
    case 'shield':
      return 2;
    case 'knuckle':
      return 3;
    case 'wing':
    case null:
      return null;
  }
}

/**
 * `CSwordForce::MakeSpline`: `pairs` are `n` samples of 6 floats (`e1 x y z, e2 x y z`); for each interval `i = 0 .. n - 2` with `a = max(i - 1, 0)`, `b = i`,
 * `c = i + 1`, `d = min(i + 2, n - 1)` and `j = 0 .. 3` the force1 point `splineSlerp(P1[a..d], j / 3)` is followed by the force2 point. Returns `x y z` per vertex
 * (`(n - 1) * 8` vertices; none below two samples). The C++ cap `MAX_SF_SPLINE` (4696) cannot be reached with 512 samples (4088).
 */
export function buildSpline(pairs: ArrayLike<number>): Float32Array {
  const n = Math.min(SWORD_MAX_SAMPLES, Math.floor(pairs.length / 6));
  if (n < 2) return new Float32Array(0);
  const out = new Float32Array((n - 1) * (SWORD_SLERP + 1) * 2 * 3);
  const point = (k: number, edge: 0 | 1): V3 => [
    pairs[k * 6 + edge * 3] ?? 0,
    pairs[k * 6 + edge * 3 + 1] ?? 0,
    pairs[k * 6 + edge * 3 + 2] ?? 0,
  ];
  let w = 0;
  for (let i = 0; i < n - 1; i++) {
    const a = Math.max(i - 1, 0);
    const b = i;
    const c = i + 1;
    const d = Math.min(i + 2, n - 1);
    for (let j = 0; j <= SWORD_SLERP; j++) {
      const t = j / SWORD_SLERP;
      for (const edge of [0, 1] as const) {
        const p = splineSlerp(point(a, edge), point(b, edge), point(c, edge), point(d, edge), t);
        out[w++] = p[0];
        out[w++] = p[1];
        out[w++] = p[2];
      }
    }
  }
  return out;
}

/** One blade trail (`CSwordForce` of one hand). */
export class SwordForce {
  /** The strip vertices, `x y z` each (even = the force1 line). */
  readonly spline: Float32Array;
  /** `m_nMaxSpline`: the vertices of the whole trail. */
  readonly maxSpline: number;
  /** `m_nMaxDraw`: the vertices revealed so far. */
  maxDraw = 0;

  /**
   * @param pairs     the samples (`e1 x y z, e2 x y z` per clock step; may be empty: an empty trail draws nothing)
   * @param color     the trail colour (`swordColor`)
   * @param loop      the motion loops (`ANILOOP_LOOP`): the reveal restarts at 0 instead of stopping at the end
   */
  constructor(
    pairs: ArrayLike<number>,
    readonly color: Readonly<Rgb>,
    readonly loop: boolean,
  ) {
    this.spline = buildSpline(pairs);
    this.maxSpline = this.spline.length / 3;
  }

  /** The samples (clock steps) of the swing. */
  get pairs(): number {
    return this.maxSpline === 0 ? 0 : this.maxSpline / (2 * (SWORD_SLERP + 1)) + 1;
  }

  /** One cosmetic tick of `CModelObject::FrameMove` (the caller skips the ticks of the hit pause). */
  reveal(): void {
    if (this.maxSpline === 0) return;
    this.maxDraw += SWORD_REVEAL;
    if (this.maxDraw > this.maxSpline) this.maxDraw = this.loop ? 0 : this.maxSpline;
  }

  /**
   * `CSwordForce::Process` for vertex `i` (`0 <= i < maxDraw`): the even vertices carry the trail colour reduced by 3 per step counted from the newest
   * revealed vertex (`maxDraw - 1`), clamped at 0 per channel; the odd ones are black. Channels are 0..255.
   */
  colourAt(i: number, out: Rgb): Rgb {
    if ((i & 1) === 1) {
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
      return out;
    }
    const drop = 3 * (this.maxDraw - 1 - i);
    out[0] = Math.max(0, this.color[0] - drop);
    out[1] = Math.max(0, this.color[1] - drop);
    out[2] = Math.max(0, this.color[2] - drop);
    return out;
  }

  /** The colours (0..1 floats, 3 per vertex) of the revealed vertices into `out` at `at`; returns the vertices written. */
  writeColours(out: Float32Array, at: number): number {
    const c: Rgb = [0, 0, 0];
    for (let i = 0; i < this.maxDraw; i++) {
      this.colourAt(i, c);
      out[at + i * 3] = c[0] / 255;
      out[at + i * 3 + 1] = c[1] / 255;
      out[at + i * 3 + 2] = c[2] / 255;
    }
    return this.maxDraw;
  }

  /** Triangles of the strip (`maxDraw - 2`; none below three vertices). */
  get triangles(): number {
    return this.maxDraw >= 3 ? this.maxDraw - 2 : 0;
  }
}

/** The trails of one mover. */
export interface MoverTrails {
  right: SwordForce | null;
  left: SwordForce | null;
  /** Ticks of the hit pause left (the reveal stands still). */
  pause: number;
}

/** What `start` needs of the world: the weapon part of a hand and the sim query. */
export interface SwordForceDeps {
  /** The element of a weapon slot with its model's force points (`MoverVisual.weaponPart`); `null` while it is absent or not resident. */
  weaponPart(
    id: number,
    slot: number,
  ): { element: PartElement; force: readonly (readonly [number, number, number])[] } | null;
  /** `SimBridge.forcePath`: the raw `[n, e1 x y z, e2 x y z, ...]` answer, `undefined` without the export. */
  forcePath?(
    id: number,
    grip: number,
    hitSlow: boolean,
    force: readonly [number, number, number, number, number, number],
  ): Float32Array | undefined;
}

export interface SwordTrailStart {
  readonly hitSlow: boolean;
  /** The right weapon's `GetAttrOption` word (the original colours both hands by it). */
  readonly option: number;
  readonly loop: boolean;
}

/** The trails of the movers in view (`CModelObject::m_pForce` / `m_pForce2` of every player). */
export class SwordForceMng {
  private readonly movers = new Map<number, MoverTrails>();

  constructor(private readonly deps: SwordForceDeps) {}

  /** `SetMotion(..., MOP_SWDFORCE)`: `MakeSWDForce(PARTS_RWEAPON)` then `(PARTS_LWEAPON)`. */
  start(id: number, o: SwordTrailStart): void {
    const color = swordColor(o.option);
    for (const slot of [PARTS_RWEAPON, PARTS_LWEAPON]) {
      const part = this.deps.weaponPart(id, slot);
      // the C++ returns silently (and keeps that hand's old trail) without a part, a model or force points
      if (!part) continue;
      const f = part.force;
      const f1 = f[0];
      const f2 = f[1];
      if (!f1 || !f2 || f1[0] === 0 || f2[0] === 0) continue;
      const grip = gripCode(part.element.mount);
      if (grip === null) continue;
      // the cache holds the points three.js-mapped; the sim wants the left-handed object space
      const out = this.deps.forcePath?.(id, grip, o.hitSlow, [
        f1[0],
        f1[1],
        -f1[2],
        f2[0],
        f2[1],
        -f2[2],
      ]);
      // `Clear()` ran before the (possibly empty) spline: no skeleton or clip, or no sim export, leaves an empty trail
      const n =
        out === undefined ? 0 : Math.max(0, Math.min(SWORD_MAX_SAMPLES, Math.trunc(out[0] ?? 0)));
      const trail = new SwordForce(
        out === undefined ? [] : out.subarray(1, 1 + n * 6),
        color,
        o.loop,
      );
      const entry = this.entry(id);
      if (slot === PARTS_RWEAPON) entry.right = trail;
      else entry.left = trail;
    }
  }

  private entry(id: number): MoverTrails {
    let e = this.movers.get(id);
    if (!e) {
      e = { right: null, left: null, pause: 0 };
      this.movers.set(id, e);
    }
    return e;
  }

  /** `SetMotion` without `MOP_SWDFORCE`: both hands' trails are cleared. */
  clear(id: number): void {
    this.movers.delete(id);
  }

  /** A melee hit of `id`: the reveal stands still for `ticks` ticks (`m_nPause`). */
  hitPause(id: number, ticks: number): void {
    const e = this.movers.get(id);
    if (e) e.pause = Math.max(e.pause, ticks);
  }

  /** The trails of a mover. */
  get(id: number): MoverTrails | undefined {
    return this.movers.get(id);
  }

  /** One cosmetic tick: every trail reveals eight vertices unless its mover is in the hit pause. */
  tick(): void {
    for (const e of this.movers.values()) {
      if (e.pause > 0) {
        e.pause--;
        continue;
      }
      e.right?.reveal();
      e.left?.reveal();
    }
  }

  /** Drops the trails of the movers that left the entity table. */
  prune(exists: (id: number) => boolean): void {
    for (const id of [...this.movers.keys()]) if (!exists(id)) this.movers.delete(id);
  }

  forEach(fn: (id: number, trails: MoverTrails) => void): void {
    for (const [id, e] of this.movers) fn(id, e);
  }

  get count(): number {
    return this.movers.size;
  }

  clearAll(): void {
    this.movers.clear();
  }
}
