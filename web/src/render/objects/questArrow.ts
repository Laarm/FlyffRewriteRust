// The 3-D destination arrow (`CWndWorld::RenderArrow` / `RenderArrow_Text`, WndWorld.cpp:2408-2560; Plan/41 section 19, WP-REND-34; the quest
// destination of Plan/45 WP-CFEAT-42): a small arrow model above the player that points at the destination the quest window, the quest helper or the
// minimap popup gave (`navigatorOf( ctx ).destination`).
//
//   model     `model/etc_arrow.o3d` (texture `etc_arrow.dds`) as ONE `ModelInstance`: unlit, double-sided, opaque, no fog (`createInstance(model, { fog: 'off',
//             elementEffect: XE.SELF_ILLUMINATE | XE.TWO_SIDE })`); the depth test and write stay on, so the terrain and the objects hide it
//   shown     while a destination is set AND the world is Madrigal (`WI_WORLD_MADRIGAL`, `nBlend = 0` otherwise)
//   matrix    `vDest = (dest.x, player.y, dest.z)`, `vSrc = player`, `world = inverse(lookAtLH(vDest, vSrc, up))` with the translation replaced by
//             `player + (0, 2, 0)`. FIX: a destination on the player's own (x, z) has no direction (the original builds a NaN matrix): the previous
//             matrix stays
//   label     for a destination that came from the quest helper (`fromNpc`): `"%dm"` with `n = trunc(|vDest - vSrc|)` below 1000, else `"%dKm"` with
//             `trunc(n / 1000)`, drawn by the overlay above the arrow's head (the projection of `(0, bounds.max.y, 0)` through the matrix); the
//             `__BS_PUTNAME_QUESTARROW` prefix is not compiled in. The wanted arrow (`arrow.o3d`) is DROPPED (PL-142, the wanted board is gone)
//
// This module is importable from `src/render/**` only (R15).

import { Matrix4, type Object3D } from 'three';
import { WI_WORLD_MADRIGAL } from '../../gen/defs/world';
import { Prio } from '../../workers/priority';
import { inverse, lookAtLH, transformCoord, type Mat4 } from '../d3dx';
import { XE } from '../gl/materials/key';
import { mirrorMatrix } from '../space';
import type { Vec3LH } from '../types';
import type { ModelGeometry } from './ModelCache';
import type { ModelInstanceOptions } from './ModelInstance';

/** The model of the arrow (`Neuz.cpp:1650`-ish `m_meshArrow.LoadModel`; WndWorld.cpp:3706 `etc_arrow.o3d`). */
export const QUEST_ARROW_MODEL = 'model/etc_arrow.o3d';
/** The arrow floats 2 above the player's feet (`_42 = pos.y + 2`). */
export const QUEST_ARROW_LIFT = 2;

/** What the host says about the destination in a frame (`navigatorOf( ctx ).destination.get()` and the world id), `null` = none. */
export interface QuestArrowState {
  readonly x: number;
  readonly z: number;
  /** The point is the answer of the quest helper (`m_bSetQuestNPCDest`): the label is drawn. */
  readonly fromNpc: boolean;
  readonly worldId: number;
}

/** The label of the last frame and the model-head point it hangs on (LH world space). */
export interface QuestArrowLabel {
  readonly text: string;
  readonly head: Vec3LH;
}

/** What the arrow needs of a model instance (`ModelInstance` implements it). */
export interface QuestArrowInstanceLike {
  readonly root: Object3D;
  setTransform(m: Matrix4): void;
}

export interface QuestArrowDeps {
  readonly models: { model(path: string, prio?: Prio): Promise<ModelGeometry | null> };
  readonly host: {
    createInstance(
      model: ModelGeometry,
      options: ModelInstanceOptions,
      parent?: Object3D,
    ): QuestArrowInstanceLike;
    removeInstance(inst: QuestArrowInstanceLike): void;
  };
  readonly log?: (message: string) => void;
}

/**
 * The LH world matrix of the arrow (D3D row-major): the inverse of `lookAtLH(vDest, vSrc, up)` with the translation put at the player + (0, 2, 0).
 * `previous` stays (or the bare translation when there is none) for a destination on the player's own (x, z) - the direction is undefined there.
 */
export function arrowMatrixLH(
  dest: { readonly x: number; readonly z: number },
  player: Vec3LH,
  previous: Mat4 | null,
): Mat4 {
  const keep = (): Mat4 => {
    const m = previous ? previous.slice() : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    // the translation always follows the player
    m[12] = player[0];
    m[13] = player[1] + QUEST_ARROW_LIFT;
    m[14] = player[2];
    return m;
  };
  const dx = dest.x - player[0];
  const dz = dest.z - player[2];
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || (dx === 0 && dz === 0)) return keep();
  const view = lookAtLH([dest.x, player[1], dest.z], player, [0, 1, 0]);
  const m = inverse(view);
  m[12] = player[0];
  m[13] = player[1] + QUEST_ARROW_LIFT;
  m[14] = player[2];
  return m.every(Number.isFinite) ? m : keep();
}

/** The distance label of a helper destination: `"%dm"` below 1000 m, else `"%dKm"` (whole kilometres); `n = trunc(|vDest - vSrc|)`. */
export function arrowLabelText(
  dest: { readonly x: number; readonly z: number },
  player: Vec3LH,
): string {
  const n = Math.trunc(Math.hypot(dest.x - player[0], dest.z - player[2]));
  return n < 1000 ? `${String(n)}m` : `${String(Math.trunc(n / 1000))}Km`;
}

export class QuestArrow {
  private inst: QuestArrowInstanceLike | null = null;
  private model: ModelGeometry | null = null;
  private loading = false;
  private failed = false;
  private disposed = false;
  private matrix: Mat4 | null = null;
  private labelNow: QuestArrowLabel | null = null;
  private readonly three = new Matrix4();
  /** Frames the arrow was drawn (probe, tests). */
  drawn = 0;

  constructor(private readonly d: QuestArrowDeps) {}

  /** The arrow is on the screen this frame. */
  get visible(): boolean {
    return this.inst?.root.visible === true;
  }

  /** The LH world matrix of the last drawn frame (D3D row-major), `null` before the first. */
  get matrixLH(): readonly number[] | null {
    return this.matrix;
  }

  /** `true` once the model failed to load (it is never retried). */
  get isFailed(): boolean {
    return this.failed;
  }

  /** The label of the last frame, `null` when the arrow is hidden or the destination did not come from the helper. */
  label(): QuestArrowLabel | null {
    return this.labelNow;
  }

  /**
   * One drawn frame. `state` is the destination (`null` = none), `player` the feet of the active mover (LH, `null` = no active mover). The arrow is
   * shown only in Madrigal with a destination and a player; the model loads on the first need.
   */
  update(state: QuestArrowState | null, player: Vec3LH | null): void {
    if (this.disposed) return;
    this.labelNow = null;
    const show = state !== null && player !== null && state.worldId === WI_WORLD_MADRIGAL;
    if (!show) {
      if (this.inst) this.inst.root.visible = false;
      return;
    }
    if (this.inst === null) {
      this.load();
      return;
    }
    this.matrix = arrowMatrixLH(state, player, this.matrix);
    this.three.fromArray(mirrorMatrix(this.matrix));
    this.inst.setTransform(this.three);
    this.inst.root.visible = true;
    this.drawn++;
    if (state.fromNpc && this.model) {
      const text = arrowLabelText(state, player);
      this.labelNow = { text, head: transformCoord([0, this.model.bbox.max.y, 0], this.matrix) };
    }
  }

  private load(): void {
    if (this.loading || this.failed || this.model) return;
    this.loading = true;
    this.d.models.model(QUEST_ARROW_MODEL, Prio.Visible).then(
      (geometry) => {
        this.loading = false;
        if (this.disposed) return;
        if (!geometry) {
          this.failed = true;
          this.d.log?.(`${QUEST_ARROW_MODEL} does not exist`);
          return;
        }
        this.model = geometry;
        this.inst = this.d.host.createInstance(geometry, {
          fog: 'off',
          elementEffect: XE.SELF_ILLUMINATE | XE.TWO_SIDE,
        });
        this.inst.root.visible = false;
      },
      (e: unknown) => {
        this.loading = false;
        this.failed = true;
        this.d.log?.(`${QUEST_ARROW_MODEL}: ${e instanceof Error ? e.message : String(e)}`);
      },
    );
  }

  dispose(): void {
    this.disposed = true;
    if (this.inst) this.d.host.removeInstance(this.inst);
    this.inst = null;
    this.model = null;
    this.labelNow = null;
  }
}
