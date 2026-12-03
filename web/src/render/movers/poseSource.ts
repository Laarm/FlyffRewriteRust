// Pose sources of the mover visuals (Plan/41 section 12.1, 12.6; WP-REND-04): where a mover's world matrix, bone
// palette and attachment record come from. A `PoseSource` owns ONE palette texture and answers `read(id)` with the
// per-frame data of a mover; the visuals never evaluate a pose in TS (rule B1).
//
//   BindPoseSource   M1: the identity palette (`bone = bindTM`) and the attachment record of the bind pose, built
//                    from the `FSK1` bind matrices; the world matrix is whatever the caller sets.
//   SimPoseSource    M2: `SimWorld.render_view`: world matrices, the palette area and the attachment records written
//                    by the pose evaluation of `flyff-sim` (WP-SIM-14); also drives the palette texture upload.

import { Matrix4, type Texture } from 'three';
import { RENDER_VIEW } from '../../gen/sim/wire';
import { acquireRenderView, type RenderViewViews, type SimWorldHandle } from '../../wasm/simTypes';
import { rows3ToMatrix4 } from '../space';
import { ATTACH_FLOATS, attachRecordFromSkeleton } from './attachments';
import {
  FLOATS_PER_MATRIX,
  FLOATS_PER_ROW,
  MATRICES_PER_ROW,
  PaletteTexture,
  rowsForFloats,
  rowsForMatrices,
  type PaletteHost,
} from './PaletteTexture';
import type { SkeletonRender } from './skeleton';

/** `render view` mover flags (`wire.ts`). */
export const MOVER_FLAGS = RENDER_VIEW.moverFlags;
/** `palette_index` of a mover without a palette. */
export const NO_PALETTE = RENDER_VIEW.NO_INDEX;

/** The per-frame data of one mover (a reusable scratch object: `read` overwrites it). */
export interface MoverPoseFrame {
  id: number;
  /** `MOVER_FLAGS` bits. */
  flags: number;
  /** First palette matrix (`NO_PALETTE` when the mover has none). */
  paletteBase: number;
  boneCount: number;
  /** The mover world matrix in three.js space (scale and heel included, interpolated). */
  readonly world: Matrix4;
  /** The attachment record (88 floats at `attachOffset`), valid until the next `update`; `null` when absent. */
  attach: ArrayLike<number> | null;
  attachOffset: number;
  /** The palette area (12 floats per matrix, first matrix of the mover at `paletteOffset`); `null` when absent. */
  palette: ArrayLike<number> | null;
  paletteOffset: number;
  /** Logical position (LH) and angle, for distance and LOD decisions. */
  readonly pos: [number, number, number];
  angle: number;
  radius: number;
  /** Un-offset motion id and the clip frame (probes). */
  motion: number;
  /** The stance-offset (resolved) motion id the clip was looked up with (probes: +200 = sword stand in combat stance). */
  motionResolved: number;
  /** `OBJSTAF_*` state flags (probes: `COMBAT` 0x01 selects the weapon motion set). */
  stateFlags: number;
  /** The `OBJSTA_*` state word (the wing clip of a flyer follows `STAND` / `LTURN` / `RTURN`); absent in hand-built frames. */
  state?: number;
  frameCur: number;
  /** `m_fCurrentHeight` (LH y of the ground under the mover, object collision included; blob shadows, Plan/41 13.1). */
  currentHeight: number;
}

/** A fresh scratch frame. */
export function newPoseFrame(): MoverPoseFrame {
  return {
    id: 0,
    flags: 0,
    paletteBase: NO_PALETTE,
    boneCount: 0,
    world: new Matrix4(),
    attach: null,
    attachOffset: 0,
    palette: null,
    paletteOffset: 0,
    pos: [0, 0, 0],
    angle: 0,
    radius: 0,
    motion: 0,
    motionResolved: 0,
    stateFlags: 0,
    state: 0,
    frameCur: 0,
    currentHeight: 0,
  };
}

/** What skinned materials bind: the palette texture uniform of the source. */
export interface PaletteUniform {
  readonly value: Texture | null;
}

export interface PoseSource {
  /** The palette texture uniform (`uPalette`) shared by the skinned materials that follow this source. */
  readonly palette: { value: Texture | null };
  /** Reads the record of mover `id` into `out`; `false` when the source does not know the mover. */
  read(id: number, out: MoverPoseFrame): boolean;
  /** Matrices in the palette texture (probe, `stats.paletteMatrices`). */
  readonly paletteMatrices: number;
  /** Bytes uploaded by the last frame (`stats.paletteBytes`). */
  readonly paletteBytes: number;
  // ---- render-tiers (task render-tiers, WP-REND-35): the held pose of the pose LOD (sources without one omit these)
  /** Keeps (`true`) or drops (`false`) the last pose of mover `id`, so that it can be drawn on a frame the sim does not pose it. */
  setHold?(id: number, on: boolean): void;
  /** `true` while mover `id` is held AND a held copy is fresh enough to be drawn on the next unposed frame. */
  holds?(id: number): boolean;
  /** Drops every hold (a world change). */
  clearHolds?(): void;
}

// ---- M1: the bind pose ------------------------------------------------------------------------------------

interface BindEntry {
  readonly skeleton: SkeletonRender;
  readonly base: number;
  readonly attachOffset: number;
}

/**
 * The identity palette and the bind-pose attachment records of the skeletons that are registered with it. Movers
 * (previews, the viewer) are registered by id with their skeleton; `setWorld` sets the world matrix of an id.
 * `commit()` uploads the palette after skeletons were added (growth of the table re-uploads everything).
 */
export class BindPoseSource implements PoseSource {
  readonly palette: { value: Texture | null };
  private readonly texture: PaletteTexture;
  private readonly bySkeleton = new Map<string, BindEntry>();
  private readonly movers = new Map<number, { entry: BindEntry; world: Matrix4; flags: number }>();
  private matrices = 0;
  private data = new Float32Array(0);
  private attach = new Float32Array(0);
  private dirty = false;

  constructor(host: PaletteHost) {
    this.texture = new PaletteTexture(host);
    this.palette = { value: this.texture.texture };
  }

  get paletteMatrices(): number {
    return this.matrices;
  }

  get paletteBytes(): number {
    return this.texture.last.bytes;
  }

  get paletteTexture(): PaletteTexture {
    return this.texture;
  }

  /** Registers (once per skeleton) the identity palette block and the attachment record of `skeleton`. */
  private entryOf(skeleton: SkeletonRender): BindEntry {
    const known = this.bySkeleton.get(skeleton.key);
    if (known) return known;
    const base = this.matrices;
    const n = skeleton.boneCount;
    const grown = new Float32Array((base + n) * FLOATS_PER_MATRIX);
    grown.set(this.data);
    for (let b = 0; b < n; b++) {
      const at = (base + b) * FLOATS_PER_MATRIX;
      grown[at] = 1; // rows of the identity: (1,0,0,0) (0,1,0,0) (0,0,1,0)
      grown[at + 5] = 1;
      grown[at + 10] = 1;
    }
    this.data = grown;
    this.matrices = base + n;
    const attachOffset = this.attach.length;
    const attach = new Float32Array(attachOffset + ATTACH_FLOATS);
    attach.set(this.attach);
    attachRecordFromSkeleton(skeleton, attach, attachOffset);
    this.attach = attach;
    const entry: BindEntry = { skeleton, base, attachOffset };
    this.bySkeleton.set(skeleton.key, entry);
    this.dirty = true;
    return entry;
  }

  /** Adds mover `id` with `skeleton` (bind pose); a second call replaces the skeleton. */
  add(
    id: number,
    skeleton: SkeletonRender,
    flags: number = MOVER_FLAGS.VISIBLE | MOVER_FLAGS.HAS_POSE,
  ): void {
    const entry = this.entryOf(skeleton);
    const prev = this.movers.get(id);
    this.movers.set(id, { entry, world: prev?.world ?? new Matrix4(), flags });
  }

  remove(id: number): void {
    this.movers.delete(id);
  }

  /** Sets the three.js world matrix of mover `id`. */
  setWorld(id: number, m: Matrix4): void {
    this.movers.get(id)?.world.copy(m);
  }

  /** Uploads the identity palette when skeletons were added since the last upload. */
  commit(): void {
    if (!this.dirty) return;
    this.texture.uploadMatrices(this.data, this.matrices);
    this.dirty = false;
  }

  read(id: number, out: MoverPoseFrame): boolean {
    const m = this.movers.get(id);
    if (!m) return false;
    this.commit();
    out.id = id;
    out.flags = m.flags;
    out.paletteBase = m.entry.base;
    out.boneCount = m.entry.skeleton.boneCount;
    out.world.copy(m.world);
    out.attach = this.attach;
    out.attachOffset = m.entry.attachOffset;
    out.palette = this.data;
    out.paletteOffset = m.entry.base * FLOATS_PER_MATRIX;
    const e = m.world.elements;
    out.pos[0] = e[12];
    out.pos[1] = e[13];
    out.pos[2] = -e[14]; // LH
    out.angle = 0;
    out.radius = 0;
    out.motion = 0;
    out.motionResolved = 0;
    out.stateFlags = 0;
    out.state = 0;
    out.frameCur = 0;
    out.currentHeight = e[13];
    return true;
  }

  onContextLost(): void {
    this.texture.onContextLost();
  }

  onContextRestored(): void {
    this.texture.onContextRestored();
    this.dirty = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.movers.clear();
    this.bySkeleton.clear();
  }
}

// ---- M2: SimWorld.render_view -----------------------------------------------------------------------------

/** The layout slots of a mover record (`wire.ts`). */
const MV = RENDER_VIEW.mover;

/**
 * The pose source over `SimWorld.render_view` (Plan/31 section 17.7). `update(alpha)` calls `render_view`, re-acquires
 * the typed views from `memory.buffer` (rule B4: any call into the module can grow the memory), indexes the mover
 * records by id and uploads the palette rows to the palette texture.
 */
export class SimPoseSource implements PoseSource {
  readonly palette: { value: Texture | null };
  private readonly texture: PaletteTexture;
  private views: RenderViewViews | null = null;
  private readonly index = new Map<number, number>();
  private matrices = 0;
  // ---- render-tiers (WP-REND-35): the held pose
  /** Movers whose last pose is kept; the value is the newest copy (`null` until a posed frame was seen). */
  private readonly held = new Map<number, HoldCopy | null>();
  /** Views taken so far (the age of a copy is counted in views). */
  private viewSeq = 0;
  /** Held movers appended to the palette area of the current view: id -> the matrix index of the appended copy. */
  private readonly appended = new Map<number, number>();
  private extraMatrices = 0;
  private staging = new Float32Array(0);

  constructor(
    private readonly sim: Pick<SimWorldHandle, 'render_view'>,
    private readonly memory: () => WebAssembly.Memory,
    host: PaletteHost,
  ) {
    this.texture = new PaletteTexture(host);
    this.palette = { value: this.texture.texture };
  }

  /**
   * A source that is only ever FED views (`useView`): the game's `SimBridge` owns the `render_view` call, the renderer
   * reads the reader it hands to `draw` (rule B4: every wasm call is the bridge's). `update()` throws.
   */
  static followingView(host: PaletteHost): SimPoseSource {
    const never = (): never => {
      throw new Error(
        'this pose source follows the views of the SimBridge: it never calls the sim itself',
      );
    };
    return new SimPoseSource({ render_view: never }, never, host);
  }

  get paletteTexture(): PaletteTexture {
    return this.texture;
  }

  get paletteMatrices(): number {
    return this.matrices;
  }

  get paletteBytes(): number {
    return this.texture.last.bytes;
  }

  /** The current views (valid until the next call into the wasm module). */
  get current(): RenderViewViews | null {
    return this.views;
  }

  /** Number of movers in the current view. */
  get moverCount(): number {
    return this.views?.header.moverCount ?? 0;
  }

  /** Calls `render_view(alpha)` and uploads the palette. Returns the views. */
  update(alpha: number): RenderViewViews {
    const ptr = this.sim.render_view(alpha);
    return this.useView(acquireRenderView(this.memory(), ptr));
  }

  /** Takes an already acquired view (tests, a caller that owns the `render_view` call). */
  useView(v: RenderViewViews): RenderViewViews {
    this.views = v;
    this.viewSeq++;
    const h = v.header;
    this.index.clear();
    for (let i = 0; i < h.moverCount; i++) {
      this.index.set(v.u32[h.moversOff + i * RENDER_VIEW.MOVER_STRIDE + MV.id] ?? 0, i);
    }
    this.matrices = Math.floor(h.paletteFloats / FLOATS_PER_MATRIX);
    const rows = Math.max(h.paletteRows, rowsForFloats(h.paletteFloats));
    // ---- render-tiers: held movers that are not posed in this view get their copy behind the view's rows
    this.appended.clear();
    this.extraMatrices = 0;
    if (this.held.size > 0) this.holdFrame(v, rows);
    const extraRows = rowsForMatrices(this.extraMatrices);
    if (extraRows > 0 && !this.texture.ensureRows(rows + extraRows)) {
      // the texture cannot hold the copies (context lost, maximum height): those movers are not drawn this frame
      this.appended.clear();
      this.extraMatrices = 0;
    }
    if (rows > 0) this.texture.upload(v.f32, h.paletteOff, rows);
    if (this.extraMatrices > 0) {
      this.texture.uploadAt(rows, this.staging, 0, rowsForMatrices(this.extraMatrices), rows > 0);
      this.matrices += this.extraMatrices;
    }
    return v;
  }

  // ---- render-tiers (task render-tiers, WP-REND-35): the held pose of the pose LOD ----------------------------------------------

  /**
   * Keeps (`on`) or drops the last pose of mover `id`. The sim poses only the movers that are flagged visible and the render view gives
   * the others no palette (`client/view.rs`), so a mover that the pose LOD leaves unposed for a frame would not be drawn. A held mover's
   * palette, attachment record and flags are copied on every view that poses it and appended behind the view's palette rows on a view
   * that does not; `read` then answers with the live world matrix and motion fields but the held palette.
   */
  setHold(id: number, on: boolean): void {
    if (on) {
      if (!this.held.has(id)) this.held.set(id, null);
    } else {
      this.held.delete(id);
    }
  }

  /** `true` while `id` is held and its copy is young enough to be drawn on the next view that does not pose it. */
  holds(id: number): boolean {
    const copy = this.held.get(id);
    return copy !== undefined && copy !== null && this.viewSeq - copy.seq < MAX_HOLD_AGE_VIEWS;
  }

  /** Drops every hold (a world change, `dispose`). */
  clearHolds(): void {
    this.held.clear();
    this.appended.clear();
    this.extraMatrices = 0;
  }

  /** Movers held now (probe, tests). */
  get heldCount(): number {
    return this.held.size;
  }

  /** Held movers drawn from their copy in the current view (probe, tests). */
  get heldDrawn(): number {
    return this.appended.size;
  }

  /** Captures the copies of the held movers that are posed in `v` and appends those that are not (see {@link setHold}). */
  private holdFrame(v: RenderViewViews, viewRows: number): void {
    const h = v.header;
    for (const [id, copy] of [...this.held]) {
      const i = this.index.get(id);
      if (i === undefined) {
        this.held.delete(id); // left the view: a stale palette is never drawn
        continue;
      }
      const at = h.moversOff + i * RENDER_VIEW.MOVER_STRIDE;
      const flags = v.u32[at + MV.flags] ?? 0;
      const base = v.u32[at + MV.paletteIndex] ?? NO_PALETTE;
      const bones = v.u32[at + MV.boneCount] ?? 0;
      const from = h.paletteOff + base * FLOATS_PER_MATRIX;
      const floats = bones * FLOATS_PER_MATRIX;
      if (base !== NO_PALETTE && bones > 0 && from + floats <= v.f32.length) {
        // posed in this view: refresh the copy
        const c: HoldCopy = copy ?? {
          palette: new Float32Array(0),
          boneCount: 0,
          attach: null,
          flags: 0,
          seq: 0,
        };
        if (c.palette.length !== floats) c.palette = new Float32Array(floats);
        c.palette.set(v.f32.subarray(from, from + floats));
        c.boneCount = bones;
        c.flags = flags;
        c.seq = this.viewSeq;
        const attachIndex = v.u32[at + MV.attachIndex] ?? NO_PALETTE;
        const attachAt = h.attachOff + attachIndex * RENDER_VIEW.ATTACH_STRIDE;
        if (
          attachIndex !== NO_PALETTE &&
          (flags & MOVER_FLAGS.HAS_ATTACH) !== 0 &&
          attachAt + RENDER_VIEW.ATTACH_STRIDE <= v.f32.length
        ) {
          c.attach ??= new Float32Array(RENDER_VIEW.ATTACH_STRIDE);
          c.attach.set(v.f32.subarray(attachAt, attachAt + RENDER_VIEW.ATTACH_STRIDE));
        } else {
          c.attach = null;
        }
        this.held.set(id, c);
      } else if (copy !== null && this.viewSeq - copy.seq <= MAX_HOLD_AGE_VIEWS) {
        // not posed in this view: its copy goes behind the view's rows
        const used = (this.extraMatrices + copy.boneCount) * FLOATS_PER_MATRIX;
        this.ensureStaging(used);
        this.staging.set(copy.palette, this.extraMatrices * FLOATS_PER_MATRIX);
        this.appended.set(id, viewRows * MATRICES_PER_ROW + this.extraMatrices);
        this.extraMatrices += copy.boneCount;
      }
    }
  }

  /** Makes the staging buffer hold `floats` (whole palette rows, grown only). */
  private ensureStaging(floats: number): void {
    const need = Math.ceil(floats / FLOATS_PER_ROW) * FLOATS_PER_ROW;
    if (this.staging.length >= need) return;
    const grown = new Float32Array(Math.max(need, this.staging.length * 2));
    grown.set(this.staging);
    this.staging = grown;
  }

  read(id: number, out: MoverPoseFrame): boolean {
    const v = this.views;
    if (!v) return false;
    const i = this.index.get(id);
    if (i === undefined) return false;
    const h = v.header;
    const at = h.moversOff + i * RENDER_VIEW.MOVER_STRIDE;
    out.id = id;
    out.flags = v.u32[at + MV.flags] ?? 0;
    out.paletteBase = v.u32[at + MV.paletteIndex] ?? NO_PALETTE;
    out.boneCount = v.u32[at + MV.boneCount] ?? 0;
    rows3ToMatrix4(v.f32, at + MV.world, out.world);
    const attachIndex = v.u32[at + MV.attachIndex] ?? NO_PALETTE;
    if (attachIndex === NO_PALETTE || (out.flags & MOVER_FLAGS.HAS_ATTACH) === 0) {
      out.attach = null;
      out.attachOffset = 0;
    } else {
      out.attach = v.f32;
      out.attachOffset = h.attachOff + attachIndex * RENDER_VIEW.ATTACH_STRIDE;
    }
    if (out.paletteBase === NO_PALETTE) {
      out.palette = null;
      out.paletteOffset = 0;
    } else {
      out.palette = v.f32;
      out.paletteOffset = h.paletteOff + out.paletteBase * FLOATS_PER_MATRIX;
    }
    out.pos[0] = v.f32[at + MV.pos] ?? 0;
    out.pos[1] = v.f32[at + MV.pos + 1] ?? 0;
    out.pos[2] = v.f32[at + MV.pos + 2] ?? 0;
    out.angle = v.f32[at + MV.angle] ?? 0;
    out.radius = v.f32[at + MV.radius] ?? 0;
    out.motion = v.u32[at + MV.motion] ?? 0;
    out.motionResolved = v.u32[at + MV.motionResolved] ?? 0;
    out.stateFlags = v.u32[at + MV.stateFlags] ?? 0;
    out.state = v.u32[at + MV.state] ?? 0;
    out.frameCur = v.f32[at + MV.frameCur] ?? 0;
    out.currentHeight = v.f32[at + MV.currentHeight] ?? 0;
    // ---- render-tiers: a held mover that the view does not pose is drawn with its held pose (live world matrix, position, motion)
    const heldBase = this.appended.size > 0 ? this.appended.get(id) : undefined;
    const copy = heldBase === undefined ? undefined : this.held.get(id);
    if (heldBase !== undefined && copy) {
      out.flags =
        (out.flags & ~POSE_FLAGS) |
        (copy.flags & (MOVER_FLAGS.HAS_POSE | MOVER_FLAGS.HAS_ATTACH)) |
        MOVER_FLAGS.VISIBLE;
      out.paletteBase = heldBase;
      out.boneCount = copy.boneCount;
      out.palette = copy.palette;
      out.paletteOffset = 0;
      if (copy.attach !== null && (copy.flags & MOVER_FLAGS.HAS_ATTACH) !== 0) {
        out.attach = copy.attach;
        out.attachOffset = 0;
      } else {
        out.attach = null;
        out.attachOffset = 0;
      }
    }
    return true;
  }

  onContextLost(): void {
    this.texture.onContextLost();
  }

  onContextRestored(): void {
    this.texture.onContextRestored();
  }

  dispose(): void {
    this.texture.dispose();
    this.index.clear();
    this.clearHolds();
    this.views = null;
  }
}

/** A held copy is drawn for at most this many views after the view that posed the mover. */
export const MAX_HOLD_AGE_VIEWS = 4;

/** The flag bits a held copy answers for (the rest are live: fly, dead, active, lagging, pending land, preview). */
const POSE_FLAGS = MOVER_FLAGS.VISIBLE | MOVER_FLAGS.HAS_POSE | MOVER_FLAGS.HAS_ATTACH;

/** The last posed state of a held mover (see {@link SimPoseSource.setHold}). */
interface HoldCopy {
  palette: Float32Array;
  boneCount: number;
  /** The attachment record (`ATTACH_STRIDE` floats), `null` when the mover had none. */
  attach: Float32Array | null;
  flags: number;
  /** The view counter of the view that posed it. */
  seq: number;
}
