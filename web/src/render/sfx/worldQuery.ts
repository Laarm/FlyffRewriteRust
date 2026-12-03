// The SFX system's view of the world for one frame (`WorldQuery`): object positions and yaw from the sim render view (movers),
// the entity table for everything the sim does not simulate (ground items, ctrls), and the player test from the entity records.
// One object is reused for every frame (`set`).

import type { Matrix4 } from 'three';
import type { EntityViewSource, FrameInput } from '../types';
import type { AttachPoint } from '../movers/attachments';
import { RENDER_VIEW } from '../../gen/sim/wire';
import {
  asAttachView,
  attachMatrixRows,
  eventWorldPos,
  handWorldPos,
  moverFlagsOf,
  moverRadius,
  moverScale,
  moverWorldMatrix,
  moverWorldRows,
  type AttachView,
} from './attachPos';
import type { BoneSource } from './bonePos';
import type { V3, WorldQuery } from './SfxSystem';

/** The part of `RenderViewReader` the SFX reads. */
interface PosView {
  readonly valid?: boolean;
  posOf(objId: number, out: V3): boolean;
  angleOf(objId: number): number;
  stateOf?(objId: number): number;
}

interface SpawnLike {
  readonly obj?: { readonly pos?: { readonly x: number; readonly y: number; readonly z: number } };
}

interface EntityLike {
  readonly isSelf?: boolean;
  readonly visual?: {
    readonly kind?: string;
    // ---- render-trails: what the parts effects read of a player
    readonly mode?: number;
    readonly sex?: number;
    readonly rideItem?: number | null;
    readonly equip?: ReadonlyMap<number, { itemId: number; flag: number; option: number }>;
  };
  readonly spawn?: SpawnLike;
}

// ---- render-trails (task render-trails, WP-REND-31/-32/-33)
/**
 * What the parts effects (sword trails, enchant fire and beams, the set-item auras, the colourful trails) ask of the frame. {@link FrameWorld} implements it;
 * the tests fake it.
 */
export interface PartsWorld {
  /** The entity is in the entity table. */
  exists(id: number): boolean;
  /** `m_dwMode` bits of a mover (`TRANSPARENT_MODE` = 0x2). */
  modeOf(id: number): number;
  /** The equip table of a player (`PARTS_*` -> item id, flag, `GetAttrOption` word). */
  equipOf(
    id: number,
  ): ReadonlyMap<number, { itemId: number; flag: number; option: number }> | undefined;
  /** `SEX_FEMALE` = 1. */
  sexOf(id: number): number;
  /** The ridden item (`m_dwRideItemIdx`), `null` on foot. */
  rideItemOf(id: number): number | null;
  /** The sim flags the mover as flying (`MOVER_FLAGS.FLY`). */
  isFlying(id: number): boolean;
  /** The mover's world matrix of the frame as 12 row-major floats (three.js space); `false` for an unknown mover. */
  worldRows(id: number, out: number[]): boolean;
  /** The mover's world matrix of the frame as a three.js matrix. */
  worldMatrix(id: number, out: Matrix4): boolean;
  /** `local . bone[parent]` of a mount from the attachment record (model space of the mover); `false` without a record. */
  attachMatrix(id: number, mount: AttachPoint, out: Matrix4): boolean;
  /** The batcher drew the mover in this frame. */
  isDrawn(id: number): boolean;
  /** The players the batcher drew in this frame. */
  forEachPlayer(fn: (id: number) => void): void;
  /** `CWorld::m_nZoomLevel`: 0 = the normal view. */
  readonly telescope: number;
}

export class FrameWorld implements WorldQuery, PartsWorld {
  private view: PosView | null = null;
  private attach: AttachView | null = null;
  /** The terrain height `(x, z) -> y` (`CWorld::GetLandHeight_Fast`); the renderer sets it. */
  height: ((x: number, z: number) => number | undefined) | null = null;
  /** The bone lookups over the movers' poses (render-audio-m7; the renderer sets it once it has movers). */
  bones: BoneSource | null = null;
  /** `MoverProp.dwClass` of a mover (the renderer reads the mover batcher's entry). */
  rank: ((id: number) => number | undefined) | null = null;
  // ---- render-trails: the movers the batcher drew in the last frame (the renderer sets both once it has movers)
  drawn: ((id: number) => boolean) | null = null;
  drawnPlayers: ((fn: (id: number) => void) => void) | null = null;
  private entities: EntityViewSource | null = null;
  private active: readonly [number, number, number] | null = null;
  /** `CWorld::m_nZoomLevel` of the frame (0 = no telescope; render-trails). */
  telescope = 0;

  set(
    frame: Pick<FrameInput, 'view' | 'entities' | 'activePos'> & { camera?: { telescope: number } },
  ): this {
    this.active = frame.activePos ?? null;
    this.telescope = frame.camera?.telescope ?? 0;
    const v = frame.view as unknown as PosView | null;
    this.view = v && typeof v.posOf === 'function' && v.valid !== false ? v : null;
    this.attach = asAttachView(frame.view);
    this.entities = frame.entities;
    return this;
  }

  posOf(id: number, out: V3): boolean {
    if (this.view?.posOf(id, out) === true) return true;
    // ground items and ctrls are not simulated: the position of their spawn message
    const rec = this.entities?.get(id) as EntityLike | undefined;
    const p = rec?.spawn?.obj?.pos;
    if (!p) return false;
    out[0] = p.x;
    out[1] = p.y;
    out[2] = p.z;
    return true;
  }

  angleOf(id: number): number {
    return this.view ? this.view.angleOf(id) : Number.NaN;
  }

  stateOf(id: number): number {
    return this.view?.stateOf?.(id) ?? 0;
  }

  handPos(id: number, hand: 0 | 1, out: V3): boolean {
    return this.attach !== null && handWorldPos(this.attach, id, hand, out);
  }

  eventPos(id: number, index: number, out: V3): boolean {
    return this.attach !== null && eventWorldPos(this.attach, id, index, out);
  }

  radiusOf(id: number): number | undefined {
    return this.attach ? moverRadius(this.attach, id) : undefined;
  }

  bonePos(id: number, bone: number, local: readonly [number, number, number], out: V3): boolean {
    return this.bones?.pos(id, bone, local, out) === true;
  }

  bonePose(id: number, bone: number, world: number[], bone16: number[]): boolean {
    return this.bones?.pose(id, bone, world, bone16) === true;
  }

  rankOf(id: number): number | undefined {
    return this.rank?.(id);
  }

  scaleOf(id: number): number | undefined {
    return this.attach ? moverScale(this.attach, id) : undefined;
  }

  // ---- render-trails
  handBone(id: number, hand: 0 | 1): number {
    return this.bones?.handBone(id, hand) ?? -1;
  }

  heightAt(x: number, z: number): number | undefined {
    return this.height?.(x, z);
  }

  /** The own (active) mover's position of the frame; `false` where the frame names none (dev pages). */
  activePos(out: V3): boolean {
    const a = this.active;
    if (!a) return false;
    out[0] = a[0];
    out[1] = a[1];
    out[2] = a[2];
    return true;
  }

  /** The object is the own character. */
  isActive(id: number): boolean {
    const rec = this.entities?.get(id) as EntityLike | undefined;
    return rec?.isSelf === true;
  }

  isPlayer(id: number): boolean {
    const rec = this.entities?.get(id) as EntityLike | undefined;
    return rec?.visual?.kind === 'player';
  }

  // ---- render-trails (PartsWorld)
  exists(id: number): boolean {
    // a frame without an entity table (dev pages) cannot tell: nothing is dropped for it
    return this.entities === null ? true : this.entities.get(id) !== undefined;
  }

  modeOf(id: number): number {
    return (this.entities?.get(id) as EntityLike | undefined)?.visual?.mode ?? 0;
  }

  equipOf(
    id: number,
  ): ReadonlyMap<number, { itemId: number; flag: number; option: number }> | undefined {
    return (this.entities?.get(id) as EntityLike | undefined)?.visual?.equip;
  }

  sexOf(id: number): number {
    return (this.entities?.get(id) as EntityLike | undefined)?.visual?.sex ?? 0;
  }

  rideItemOf(id: number): number | null {
    return (this.entities?.get(id) as EntityLike | undefined)?.visual?.rideItem ?? null;
  }

  isFlying(id: number): boolean {
    return (
      this.attach !== null && (moverFlagsOf(this.attach, id) & RENDER_VIEW.moverFlags.FLY) !== 0
    );
  }

  worldRows(id: number, out: number[]): boolean {
    return this.attach !== null && moverWorldRows(this.attach, id, out);
  }

  worldMatrix(id: number, out: Matrix4): boolean {
    return this.attach !== null && moverWorldMatrix(this.attach, id, out);
  }

  attachMatrix(id: number, mount: AttachPoint, out: Matrix4): boolean {
    return this.attach !== null && attachMatrixRows(this.attach, id, mount, out);
  }

  isDrawn(id: number): boolean {
    return this.drawn?.(id) === true;
  }

  forEachPlayer(fn: (id: number) => void): void {
    this.drawnPlayers?.(fn);
  }
}
