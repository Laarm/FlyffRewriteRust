// The colourful character trails (`__TRAILS`, Plan/41 section 18.2, WP-REND-31; `CMover::ProcessTrails` Mover.cpp:3268-3285, `CActionMover::ProcessFlyParticle`
// ActionMoverState2.cpp:230-250, `CreateFlyParticle` :149-215): a player who runs forward or flies leaves two particles per 60 Hz tick behind him.
//
//   ground    the move word has a bit of `OBJSTA_FMOVE` (4: forward, backward, left and right all qualify, KEEP), the player is not flying
//   flight    the displacement per tick is above 0.1 m (`fLenSq > 0.01`), the type is 1 (the cloud) while the ridden item is `II_RID_RID_BOR_RIDINGCLOUD`
//   emit      `emitTrail`: the position is the player's `+ (0, 0.8, 0)` plus one draw per axis `floor(rnd * 100) / 100 - 0.5`, shared by both particles; each particle gets
//             `yaw = angle + 180 - 45 + U(0, 90)`, `elevation = pitch + U(0, 10)` (degrees), `speed = U(0, 0.02)` and the velocity
//             `(sin yaw cos el, sin el, -cos yaw cos el) * speed`; type 1 for the cloud, 26 for a woman, 3 for a man; the ground height is the ACTIVE mover's y + 0.5 (KEEP)
//
// Not made for a mover in `TRANSPARENT_MODE` or one the batcher did not draw (FIX: the original ran for every player in the world), nor while `features.trails` is off
// (the stock-build `#else` branch needs the camera zoom the renderer does not have), nor under `sfxRenderOff` (DECISION: the sparks obey it in the original, the trails did not;
// the option means "no effects"). `ParticleMng.create` answers `null` for a full type and, since render-tiers, while the point sprites are switched off.

import { II_RID_RID_BOR_RIDINGCLOUD } from '../../gen/defs/item';
import type { ParticleMng } from './ParticleMng';

export type V3 = [number, number, number];

/** `OBJSTA_FMOVE`. */
export const OBJSTA_FMOVE = 4;
/** `fLenSq > 0.01f` of `ProcessFlyParticle`. */
export const FLY_MIN_LEN_SQ = 0.01;
/** Particles per tick (`for( int i = 0; i < 2; i ++ )`). */
export const TRAIL_PARTICLES = 2;
/** Added to the player's y before the random offset. */
export const TRAIL_LIFT = 0.8;
/** `GetActiveMover()->GetPos().y + 0.5f`. */
export const TRAIL_GROUND_LIFT = 0.5;
const MODE_TRANSPARENT = 0x2;

/** The particle type of a trail: the cloud rider's `1`, else a woman's `26`, a man's `3`. */
export function trailParticleType(nType: number, female: boolean): number {
  if (nType === 1) return 1;
  return female ? 26 : 3;
}

/**
 * `GetAngleX()` of a flier in degrees from its world matrix (three.js rows, 12 floats row-major at `at`): the matrix is `Scale * RotYawPitchRoll(-yaw, -pitch, 0)`
 * mapped to three.js, so `A[1][2] = -scale * sin(pitch)` (`client/view.rs world_matrix_lh`).
 */
export function pitchOfWorldRows(rows: ArrayLike<number>, at = 0): number {
  const scale = Math.hypot(rows[at] ?? 0, rows[at + 4] ?? 0, rows[at + 8] ?? 0);
  if (scale === 0) return 0;
  const s = Math.max(-1, Math.min(1, -(rows[at + 6] ?? 0) / scale));
  return (Math.asin(s) * 180) / Math.PI;
}

/**
 * `CreateFlyParticle`: two particles at `pos` of a player facing `angleDeg` (the sim's yaw) with the pitch `pitchDeg`. `rnd` yields `[0, 1)`; the draw order is the
 * three position axes, then per particle the yaw, the elevation and the speed. Returns the number of particles created.
 */
export function emitTrail(
  mng: ParticleMng,
  pos: Readonly<V3>,
  angleDeg: number,
  pitchDeg: number,
  nType: number,
  female: boolean,
  groundY: number,
  rnd: () => number,
): number {
  const at: V3 = [
    pos[0] + Math.floor(rnd() * 100) / 100 - 0.5,
    pos[1] + TRAIL_LIFT + Math.floor(rnd() * 100) / 100 - 0.5,
    pos[2] + Math.floor(rnd() * 100) / 100 - 0.5,
  ];
  const type = trailParticleType(nType, female);
  let made = 0;
  for (let i = 0; i < TRAIL_PARTICLES; i++) {
    const yaw = ((-45 + rnd() * 90 + angleDeg + 180) * Math.PI) / 180;
    const elev = ((pitchDeg + rnd() * 10) * Math.PI) / 180;
    const speed = rnd() * 0.02;
    const dist = Math.cos(elev) * speed;
    const vel: V3 = [Math.sin(yaw) * dist, Math.sin(elev) * speed, -Math.cos(yaw) * dist];
    if (mng.create(type, [at[0], at[1], at[2]], vel, groundY)) made++;
  }
  return made;
}

/** What the trails ask of the frame. */
export interface TrailWorld {
  /** The players the batcher drew. */
  forEachPlayer(fn: (id: number) => void): void;
  modeOf(id: number): number;
  isFlying(id: number): boolean;
  rideItemOf(id: number): number | null;
  sexOf(id: number): number;
  /** The logical position (LH). */
  posOf(id: number, out: V3): boolean;
  angleOf(id: number): number;
  stateOf(id: number): number;
  worldRows(id: number, out: number[]): boolean;
  /** The active mover's position; `false` before the own player exists. */
  activePos(out: V3): boolean;
}

export interface ColorTrailsDeps {
  readonly particles: ParticleMng;
  readonly world: () => TrailWorld;
  /** `features.trails`. */
  readonly enabled: () => boolean;
  /** `SFXRenderOff`. */
  readonly sfxRenderOff: () => boolean;
  readonly rnd?: () => number;
}

/** `__TRAILS`: the trails of the players in view. */
export class ColorTrails {
  /** Particles really created (a full type or a disabled point sprite answers `null`). */
  emitted = 0;
  /** Trail emissions (two particles each) decided so far. */
  readonly bursts = { ground: 0, flight: 0 };
  private readonly last = new Map<number, V3>();
  private readonly rows: number[] = new Array<number>(12).fill(0);
  private readonly pos: V3 = [0, 0, 0];
  private readonly active: V3 = [0, 0, 0];
  private readonly rnd: () => number;

  constructor(private readonly deps: ColorTrailsDeps) {
    this.rnd = deps.rnd ?? Math.random;
  }

  /** `steps` 60 Hz ticks since the last call (the positions are those of the last drawn frame). */
  tick(steps: number): void {
    if (steps <= 0) return;
    if (!this.deps.enabled() || this.deps.sfxRenderOff()) {
      this.last.clear();
      return;
    }
    const world = this.deps.world();
    const seen = new Set<number>();
    const haveActive = world.activePos(this.active);
    world.forEachPlayer((id) => {
      seen.add(id);
      const here = this.pos;
      if (!world.posOf(id, here)) return;
      // the position of the previous call, then this one is remembered
      const prev = this.last.get(id);
      const px = prev?.[0] ?? here[0];
      const py = prev?.[1] ?? here[1];
      const pz = prev?.[2] ?? here[2];
      if (prev) {
        prev[0] = here[0];
        prev[1] = here[1];
        prev[2] = here[2];
      } else {
        this.last.set(id, [here[0], here[1], here[2]]);
      }
      if (!haveActive || (world.modeOf(id) & MODE_TRANSPARENT) !== 0) return;
      let pitch = 0;
      let nType = 0;
      if (world.isFlying(id)) {
        if (!prev) return;
        // `fLenSq = |m_vDelta|^2`: the displacement of ONE tick
        const dx = (here[0] - px) / steps;
        const dy = (here[1] - py) / steps;
        const dz = (here[2] - pz) / steps;
        if (!(dx * dx + dy * dy + dz * dz > FLY_MIN_LEN_SQ)) return;
        nType = world.rideItemOf(id) === II_RID_RID_BOR_RIDINGCLOUD ? 1 : 0;
        pitch = world.worldRows(id, this.rows) ? pitchOfWorldRows(this.rows) : 0;
        this.bursts.flight += steps;
      } else {
        if ((world.stateOf(id) & 0xff & OBJSTA_FMOVE) === 0) return;
        this.bursts.ground += steps;
      }
      const angle = world.angleOf(id);
      if (Number.isNaN(angle)) return;
      const female = world.sexOf(id) === 1;
      for (let k = 0; k < steps; k++) {
        this.emitted += emitTrail(
          this.deps.particles,
          here,
          angle,
          pitch,
          nType,
          female,
          this.active[1] + TRAIL_GROUND_LIFT,
          this.rnd,
        );
      }
    });
    // a mover that is not drawn any more forgets its last position
    for (const id of [...this.last.keys()]) if (!seen.has(id)) this.last.delete(id);
  }

  clear(): void {
    this.last.clear();
  }
}
