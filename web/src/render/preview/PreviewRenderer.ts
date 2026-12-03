// 3D previews rendered into DOM canvases (Plan/41 section 21, R12, WP-REND-06; F-317/F-342 render parts): the
// character-select slots, the character creation window, the paper doll and portrait, and the model viewer.
//
//  * every preview owns a `Scene` with ONE `MoverVisual` (or an item `ModelInstance`) and a `WebGLRenderTarget` of the
//    canvas size in the MAIN context (no second WebGL context, no `preserveDrawingBuffer`),
//  * it is rendered at most `previewFps(preset)` times per second when `animate` is set (the character select a fixed 30, every other preset
//    15; the simulation's steps are the clock: every `stepsPerDraw(fps)`-th step), once (and again on `invalidate`) otherwise, with the preview environment: lighting
//    off, white diffuse/ambient, no fog, hair ambient = hair colour (`presets.ts`),
//  * the picture gets into the DOM canvas of the window in one of two ways. THE DIRECT PATH (the hidden canvas of the preview runtime has an
//    alpha channel, `DeviceOptions.transparentCanvas`): the preview is drawn into the default framebuffer and `drawImage`d into the 2D
//    canvas, no read-back at all (task charselect-perf). THE READ-BACK PATH (every other canvas, and when the direct path does not work
//    here): the preview is drawn into a `WebGLRenderTarget` and the pixels come back through an ASYNCHRONOUS read-back
//    (`readRenderTargetPixelsAsync`: PBO + fence, one frame of latency; never a synchronous `readPixels`) and are put into the DOM canvas
//    with `putImageData`; at most one read-back per preview is in flight, so a slow GPU lowers the rate instead of queueing work. The
//    read-back path reuses its buffers: nothing is allocated per frame once it is warm,
//  * animation: the pose of a preview comes from a preview mover of the `SimWorld` (`ADD_MOVER` kind 4, motions by id
//    through the command buffer, Plan/31 section 15.1) when a `PreviewMotionSink` is given; without one (M1) the preview
//    is drawn in the BIND pose (identity palette, attachments from the `FSK1` bind matrices) and the requested motion
//    ids are still tracked for the probe.
//
// The character select opens with its motions LOADED (the selected one runs, the others sit: `previewArrivalMotions`) and plays the
// get-up and the sit-down only when the selection CHANGES (`previewMotions`, blended). The preview mover is added with the clips of the
// whole repertoire (`previewRepertoire`) so that a switch finds them in the simulation, and nothing is drawn until the mover has its first
// motion (no frame of the bind pose).
//
// The caller steps the simulation and updates the pose source (`SimPreviewHost.step/update`, or the game loop) before
// calling `render(nowMs)`; previews only read poses.

import {
  Box3,
  Matrix4,
  NearestFilter,
  NoColorSpace,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  Vector3,
  WebGLRenderTarget,
  type Object3D,
  type PerspectiveCamera,
} from 'three';
import type { MoverVisualState } from '../../game/entities';
import { MI_FEMALE, MI_MALE } from '../../gen/defs/obj';
import { RenderCamera } from '../camera';
import type { EnvLight } from '../gl/materials/env';
import type { ModelGeometry } from '../objects/ModelCache';
import type { ModelInstance } from '../objects/ModelInstance';
import type { WorldRenderer } from '../WorldRenderer';
import { mirrorVec3 } from '../space';
import type { CameraState, Vec3LH } from '../types';
import { visualHash } from '../movers/MoverBatcher';
import { ANILOOP } from '../movers/simCommands';
import {
  MoverVisual,
  resolveVisualPlan,
  type ModelProvider,
  type VisualHost,
  type VisualRegistryLike,
} from '../movers/MoverVisual';
import type { PreviewMotionSink } from '../movers/SimPreviewHost';
import type { BindPoseSource, PoseSource } from '../movers/poseSource';
import {
  DISPLAY_PREVIEW_FPS,
  PREVIEW_ENV,
  presetCameraTurned,
  presetModelMatrixThree,
  resolvePreset,
  previewArrivalMotions,
  previewFps,
  previewMotions,
  previewRepertoire,
  stepsPerDraw,
  type PreviewMotion,
  type PreviewPreset,
  type PreviewPresetName,
} from './presets';
import { type PreviewView, viewCamera } from './viewCamera';

/** The most simulation steps a handle keeps owing: one screen frame of the service catches up with at most 100 ms, 6 steps. */
const MAX_STEPS_OWED = 6;

// ---- the backend (GL part) --------------------------------------------------------------------------------

export interface PreviewTarget {
  readonly width: number;
  readonly height: number;
  dispose(): void;
}

/** The GL operations of a preview (`WebGlPreviewBackend` for the renderer; a fake in the unit tests). */
export interface PreviewBackend {
  createTarget(width: number, height: number): PreviewTarget;
  /** Renders `scene` with `camera` into `target` (transparent clear) using the preview environment. */
  render(target: PreviewTarget, scene: Object3D, camera: PerspectiveCamera, env: EnvLight): void;
  /**
   * Asynchronous read-back of the whole target: RGBA bytes, rows bottom-up (the GL order). `into` is a buffer of an earlier read of the same
   * size: it is filled and returned (no allocation); another size gets a new buffer.
   */
  readAsync(target: PreviewTarget, into?: Uint8Array): Promise<Uint8Array>;
  /**
   * The DIRECT path: renders `scene` and copies the picture (transparent background included) into `ctx`, the 2D context of a window canvas of
   * `width` x `height` pixels, without a read-back. `false` = this backend has no such path here (or it stopped working): the caller takes
   * `createTarget` + `render` + `readAsync`.
   */
  renderInto?(
    ctx: Preview2d,
    width: number,
    height: number,
    scene: Object3D,
    camera: PerspectiveCamera,
    env: EnvLight,
  ): boolean;
}

/** The pixel (0, 0) of a one-pixel clear must come out of the 2D canvas as this colour for the direct path to be used (`selfTest`). */
const SELF_TEST_RGBA = [255, 0, 0, 128] as const;

/**
 * The direct path over the main renderer: needs the drawing buffer of the hidden canvas to have an alpha channel and to be straight, not
 * premultiplied (`DeviceOptions.transparentCanvas`), draws every preview into the lower left corner of it and copies that rectangle with
 * `drawImage`. The canvas only ever GROWS (a new drawing buffer is a reallocation). One clear pixel is copied once to see that the browser
 * does what the specification says; if it does not (the colour comes out wrong), the backend answers `false` for good.
 */
function createDirectPath(renderer: WorldRenderer): NonNullable<PreviewBackend['renderInto']> {
  const gl = renderer.device.renderer;
  const canvas = renderer.device.canvas;
  let state: 'unknown' | 'ok' | 'no' = 'unknown';

  const grow = (w: number, h: number): void => {
    if (w <= canvas.width && h <= canvas.height) return;
    gl.setPixelRatio(1);
    gl.setSize(Math.max(w, canvas.width), Math.max(h, canvas.height), false);
  };
  const clearRegion = (w: number, h: number): void => {
    gl.setRenderTarget(null);
    gl.setViewport(0, 0, w, h);
    gl.setScissor(0, 0, w, h);
    gl.setScissorTest(true);
    gl.setClearColor(0x000000, 0);
    gl.clear(true, true, false);
  };
  const selfTest = (): boolean => {
    try {
      const attrs = gl.getContext().getContextAttributes();
      if (attrs?.alpha !== true || attrs.premultipliedAlpha !== false) return false;
      const probe = document.createElement('canvas');
      probe.width = 1;
      probe.height = 1;
      const ctx = probe.getContext('2d', { willReadFrequently: true });
      if (!ctx) return false;
      grow(1, 1);
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(null);
      gl.setViewport(0, 0, 1, 1);
      gl.setScissor(0, 0, 1, 1);
      gl.setScissorTest(true);
      gl.setClearColor(0xff0000, SELF_TEST_RGBA[3] / 255);
      gl.clear(true, true, false);
      ctx.drawImage(canvas, 0, canvas.height - 1, 1, 1, 0, 0, 1, 1);
      gl.setScissorTest(false);
      gl.setRenderTarget(previous);
      const px = ctx.getImageData(0, 0, 1, 1).data;
      return (
        Math.abs((px[0] ?? 0) - SELF_TEST_RGBA[0]) <= 8 &&
        (px[1] ?? 255) <= 8 &&
        (px[2] ?? 255) <= 8 &&
        Math.abs((px[3] ?? 0) - SELF_TEST_RGBA[3]) <= 4
      );
    } catch {
      return false;
    }
  };

  return (ctx, width, height, scene, camera, env) => {
    if (state === 'no' || !ctx.drawImage || !ctx.clearRect) return false;
    if (gl.getContext().isContextLost()) return false;
    if (state === 'unknown') {
      state = selfTest() ? 'ok' : 'no';
      if (state === 'no') return false;
    }
    grow(width, height);
    renderer.materials.setEnvironment(env);
    const previous = gl.getRenderTarget();
    clearRegion(width, height);
    camera.layers.enableAll();
    gl.sortObjects = true;
    gl.render(scene, camera);
    gl.setScissorTest(false);
    gl.setRenderTarget(previous);
    // the drawing buffer is valid until this task ends: its lower left `width` x `height` pixels are the picture (GL rows are bottom-up)
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height);
    return true;
  };
}

/** The backend over the main renderer: render targets of the main context, `readRenderTargetPixelsAsync`, and the direct path when it works. */
export function createWebGlPreviewBackend(renderer: WorldRenderer): PreviewBackend {
  interface GlTarget extends PreviewTarget {
    readonly rt: WebGLRenderTarget;
  }
  const gl = renderer.device.renderer;
  return {
    createTarget(width, height): GlTarget {
      const rt = new WebGLRenderTarget(width, height, {
        format: RGBAFormat,
        type: UnsignedByteType,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        depthBuffer: true,
        stencilBuffer: false,
        generateMipmaps: false,
      });
      rt.texture.colorSpace = NoColorSpace;
      return {
        width,
        height,
        rt,
        dispose: () => {
          rt.dispose();
        },
      };
    },
    render(target, scene, camera, env) {
      const rt = (target as GlTarget).rt;
      renderer.materials.setEnvironment(env);
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(rt);
      gl.setClearColor(0x000000, 0);
      gl.clear(true, true, false);
      camera.layers.enableAll();
      gl.sortObjects = true;
      gl.render(scene, camera);
      gl.setRenderTarget(previous);
    },
    async readAsync(target, into) {
      const rt = (target as GlTarget).rt;
      const size = rt.width * rt.height * 4;
      const buffer = into?.length === size ? into : new Uint8Array(size);
      await gl.readRenderTargetPixelsAsync(rt, 0, 0, rt.width, rt.height, buffer);
      return buffer;
    },
    renderInto: createDirectPath(renderer),
  };
}

/** The 2D context of a window canvas as the preview renderer uses it (`CanvasRenderingContext2D`; the unit tests give fakes). */
export interface Preview2d {
  putImageData(image: ImageData, x: number, y: number): void;
  /** With `drawImage`: the direct path. */
  clearRect?(x: number, y: number, w: number, h: number): void;
  drawImage?(
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  /** The pixels of the canvas for the probe's `nonEmptyPixels` of the direct path. */
  getImageData?(x: number, y: number, w: number, h: number): ImageData;
}

export interface PreviewCanvasLike {
  width: number;
  height: number;
  getContext(kind: '2d'): Preview2d | null;
}

/** What a window gives `open`. */
export interface PreviewSlot {
  /** The DOM canvas inside a window (42/45). */
  readonly canvas: PreviewCanvasLike;
  readonly preset: PreviewPresetName;
  /** The character (or NPC) to show, or an item model for the model viewer. */
  readonly subject: MoverVisualState | { readonly itemModel: number };
  /** Redraw continuously (animated); else once and on `invalidate`. */
  readonly animate: boolean;
  /**
   * Requested rate in frames per second, clamped to the renderer's ceiling (`DISPLAY_PREVIEW_FPS`, 60). Absent: the rate of the preset
   * (`previewFps`: the character select 30 times a second, every other preview 15 times a second).
   */
  readonly fps?: number;
  /** Character-select: this slot is the selected one (gets up and runs; the others sit). */
  readonly selected?: boolean;
}

export interface PreviewHandle {
  readonly id: number;
  /** Index of the slot in open order (the probe's `slot`). */
  readonly index: number;
  readonly preset: PreviewPresetName;
  /** The motion ids requested of the simulation, in order (probe). */
  readonly motions: readonly number[];
  /** Non-transparent pixels of the last frame put into the canvas. */
  readonly nonEmptyPixels: number;
  /** Frames put into the canvas. */
  readonly framesPresented: number;
  /** Settles when the models and textures of the preview are resident. */
  readonly ready: Promise<void>;
  /** World positions (three.js space) of the loaded parts by `PARTS_*` slot (weapon placement checks, probes). */
  partPositions(): { slot: number; position: [number, number, number] }[];
  setSelected(selected: boolean): void;
  setSubject(subject: MoverVisualState): void;
  /** Orbit of the `modelView` preset: yaw/pitch in degrees, zoom factor. */
  setOrbit(yawDeg: number, pitchDeg: number, zoom: number): void;
  /** The extra `RotY` of the model in degrees (`m_fRot` of the paper doll, dragged with the pointer); `0` at the start. */
  setRotation(degrees: number): void;
  /**
   * The viewer's view (task ui-help-gm; the `tryOn` preset of the model view window): turn, pitch, pan and zoom as V15's `Scale . RotY . RotX . Translate` world matrix, applied to the CAMERA so the model's
   * own pose is untouched. `null` returns to the preset's camera.
   */
  setView(view: PreviewView | null): void;
  invalidate(): void;
}

export interface PreviewProbeRow {
  readonly slot: number;
  readonly preset: PreviewPresetName;
  readonly motion: number;
  readonly motions: readonly number[];
  readonly nonEmptyPixels: number;
  /** Frames put into the canvas so far. */
  readonly framesPresented: number;
  /** How the frames get into the canvas: `direct` (`drawImage` of the GL canvas), `readback` (`putImageData`), `null` before the first one. */
  readonly path: 'direct' | 'readback' | null;
  /**
   * The `PARTS_*` slots whose models are resident (merged ones included; ascending): a worn weapon is in the list once its model is loaded.
   * Empty for an item model preview (D-034: a picture of the viewer must wait for the weapon of the try-on item).
   */
  readonly parts: readonly number[];
  /**
   * Everything the look needs (skeleton, models, textures) is resident (`MoverVisual.complete`; an item model: the model is). A preview
   * that was opened or re-dressed a moment ago is `false` until then and draws a half-dressed character (the weapon of a try-on item
   * loads after the body), so the specs wait for it before they take a picture.
   */
  readonly complete: boolean;
}

export interface PreviewRendererDeps {
  readonly backend: PreviewBackend;
  readonly host: VisualHost;
  readonly models: ModelProvider;
  readonly registry: VisualRegistryLike;
  /** The pose source previews follow (the sink's sim, or the bind-pose source). */
  readonly pose: PoseSource;
  /** Animation through the simulation; without it previews are drawn in the bind pose. */
  readonly sink?: PreviewMotionSink;
  /** The bind-pose source (the `pose` itself) when there is no sink. */
  readonly bind?: BindPoseSource;
  /** The ceiling of every preview's rate (default `DISPLAY_PREVIEW_FPS`, 60): tests lower it. */
  readonly maxFps?: number;
  /** `features.run_on_charselect`. */
  readonly runOnCharSelect?: boolean;
  /** `new ImageData(data, w, h)` (injected for tests). */
  readonly imageData?: (
    data: Uint8ClampedArray<ArrayBuffer>,
    width: number,
    height: number,
  ) => ImageData;
}

/** The ids of preview movers in the pose source: far above any `ObjId` of a session. */
export const PREVIEW_ID_BASE = 0x7ff0_0000;

interface Entry {
  readonly h: HandleImpl;
  closed: boolean;
}

class HandleImpl implements PreviewHandle {
  readonly scene = new Scene();
  readonly cam = new RenderCamera();
  target: PreviewTarget | null = null;
  visual: MoverVisual | null = null;
  item: ModelInstance | null = null;
  itemModel: ModelGeometry | null = null;
  motions: number[] = [];
  framesPresented = 0;
  lastRenderMs = Number.NEGATIVE_INFINITY;
  /** The simulation steps since this handle was last drawn, less the whole draws they paid for (capped: `MAX_STEPS_OWED`). */
  stepsOwed = 0;
  pending = false;
  /** The 2D context of the canvas, asked for once (`undefined` = not asked yet). */
  ctx: Preview2d | null | undefined = undefined;
  /** `false` once the backend said it has no direct path: the handle goes on with the read-back. */
  direct = true;
  path: 'direct' | 'readback' | null = null;
  // ---- the read-back path reuses these: nothing is allocated per frame once a handle is warm
  /** The buffer the GL pixels are read into (bottom-up rows). */
  readBuf: Uint8Array | null = null;
  /** `readBuf` as 32-bit words (the row flip moves words, not bytes), and the buffer the view was made for. */
  readWords: Uint32Array | null = null;
  readWordsOf: Uint8Array | null = null;
  /** The top-down copy that is put into the canvas, its word view and its `ImageData`. */
  out: Uint8ClampedArray<ArrayBuffer> | null = null;
  outWords: Uint32Array | null = null;
  image: ImageData | null = null;
  /** `framesPresented` at the last count of `nonEmptyPixels`, and the count. */
  private countedAt = -1;
  private counted = 0;
  dirty = true;
  bound = false;
  orbit = { yaw: 0, pitch: 10, zoom: 1 };
  rotation = 0;
  /** The viewer's view (`setView`); `null` = the preset's camera (and `rotation`). */
  view: PreviewView | null = null;
  /** `visualHash` of the subject the visual was last assembled for: a state edited in place (an equip) re-assembles it. */
  hash = 0;
  /**
   * The camera is computed again only when what it depends on changed (the turn, the view, the orbit, the subject's sex, the canvas shape): a
   * still camera costs nothing per frame. `camAspect` is the aspect the camera was last computed for.
   */
  camStale = true;
  camAspect = 0;
  /**
   * The preview mover exists in the simulation (its skeleton and clips are in) or there is no simulation: motions can be sent. Until then
   * a change of the selection only updates `motions`, and the mover starts in the state of the selection it has by then.
   */
  moverReady = true;
  /**
   * The character select shows a character when all of it is there (the original loads the models before the screen appears): a slot
   * that has not drawn yet waits for its models and textures instead of showing a weapon, then a body, part by part.
   */
  waitsForLook = false;
  ready: Promise<void> = Promise.resolve();
  subject: PreviewSlot['subject'];
  selected: boolean;

  constructor(
    readonly id: number,
    readonly index: number,
    readonly slot: PreviewSlot,
    private readonly owner: PreviewRenderer,
  ) {
    this.subject = slot.subject;
    this.selected = slot.selected === true;
    this.scene.matrixWorldAutoUpdate = false;
  }

  get preset(): PreviewPresetName {
    return this.slot.preset;
  }

  /**
   * Non-transparent pixels of the last frame put into the canvas. Counted when it is asked for, once per frame (only a probe asks: the
   * frames themselves are never walked pixel by pixel).
   */
  get nonEmptyPixels(): number {
    if (this.countedAt === this.framesPresented) return this.counted;
    this.countedAt = this.framesPresented;
    this.counted = this.countOpaque();
    return this.counted;
  }

  private countOpaque(): number {
    let data: ArrayLike<number> | null = null;
    if (this.path === 'readback') {
      data = this.out;
    } else if (this.path === 'direct') {
      const canvas = this.slot.canvas;
      const w = Math.max(1, Math.trunc(canvas.width));
      const h = Math.max(1, Math.trunc(canvas.height));
      data = this.ctx?.getImageData?.(0, 0, w, h).data ?? null;
    }
    if (data === null) return 0;
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 0) n++;
    return n;
  }

  partPositions(): { slot: number; position: [number, number, number] }[] {
    const v = this.visual;
    if (!v) return [];
    const out: { slot: number; position: [number, number, number] }[] = [];
    for (const slot of v.loadedSlots()) {
      const position = v.partPosition(slot);
      if (position) out.push({ slot, position });
    }
    return out;
  }

  setSelected(selected: boolean): void {
    if (this.selected === selected) return;
    this.selected = selected;
    this.owner.requestMotions(this);
    this.dirty = true;
  }

  setSubject(subject: MoverVisualState): void {
    this.subject = subject;
    this.camStale = true; // the preset of a female differs from the male's
    this.hash = visualHash(subject);
    this.visual?.setState(subject);
    this.dirty = true;
    this.redrawWhenLoaded();
  }

  /**
   * A new look needs models and textures that may not be resident: a still preview (`animate: false`) is drawn once when the state changes, so it
   * must be drawn again when those loads settle (the beauty shops' head cards page through heads that were never fetched).
   */
  redrawWhenLoaded(): void {
    const v = this.visual;
    if (!v) return;
    void v.ready.then(() => {
      this.dirty = true;
    });
  }

  setOrbit(yawDeg: number, pitchDeg: number, zoom: number): void {
    this.orbit = { yaw: yawDeg, pitch: pitchDeg, zoom };
    this.camStale = true;
    this.dirty = true;
  }

  setRotation(degrees: number): void {
    if (this.rotation === degrees) return;
    this.rotation = degrees;
    this.camStale = true;
    this.dirty = true;
  }

  setView(view: PreviewView | null): void {
    this.view = view;
    this.camStale = true;
    this.dirty = true;
  }

  invalidate(): void {
    this.dirty = true;
  }
}

/** A mover state is a character (humanoid), not an item model. */
function isMover(s: PreviewSlot['subject']): s is MoverVisualState {
  return 'kind' in s;
}

const IDENTITY_FRAME_INPUT = { objectDetail: 0 as const, distCamera: 3.5 };

export class PreviewRenderer {
  private readonly entries: Entry[] = [];
  private nextId = PREVIEW_ID_BASE;
  private nextIndex = 0;
  /** The ceiling of every preview's rate. */
  private readonly maxFps: number;

  constructor(private readonly d: PreviewRendererDeps) {
    this.maxFps = Math.min(DISPLAY_PREVIEW_FPS, Math.max(1, d.maxFps ?? DISPLAY_PREVIEW_FPS));
  }

  /** The number of open previews. */
  get count(): number {
    return this.entries.length;
  }

  // ---- open / close ---------------------------------------------------------------------------------------

  open(slot: PreviewSlot): PreviewHandle {
    const h = new HandleImpl(this.nextId++, this.nextIndex++, slot, this);
    this.entries.push({ h, closed: false });
    const loading: Promise<unknown>[] = [];
    if (isMover(slot.subject)) {
      const state = slot.subject;
      const visual = new MoverVisual(h.id, state, {
        pose: this.d.pose,
        parent: h.scene,
        host: this.d.host,
        models: this.d.models,
        registry: this.d.registry,
        lighting: false,
      });
      h.visual = visual;
      h.hash = visualHash(state);
      h.waitsForLook = slot.preset === 'charSelect';
      loading.push(visual.ready);
      const plan = resolveVisualPlan(state, this.d.registry, { activeMover: false });
      const preset = resolvePreset(slot.preset, state.sex);
      const runOn = this.d.runOnCharSelect !== false;
      // what the preview shows when it opens (the character select loads the motions: no get-up, no sit-down)
      const arrival = (): PreviewMotion[] =>
        previewArrivalMotions(slot.preset, h.selected, runOn, state.sex);
      h.motions = arrival().map((m) => m.mti);
      if (this.d.sink && plan.skeleton !== null) {
        h.moverReady = false;
        const index = plan.ifParts ? (state.sex === 0 ? MI_MALE : MI_FEMALE) : state.moverIndex;
        loading.push(
          this.d.sink
            .addPreview({
              id: h.id,
              moverIndex: index,
              skeleton: plan.skeleton,
              pos: [preset.translateX ?? 0, preset.translateY, preset.translateZ ?? 0],
              // the sim turns a mover by `RotY(-angle)` (`CObj::UpdateMatrix`), the preset states the D3DX `RotY` itself
              angle: -(preset.rotYDeg ?? 0),
              scale: preset.scale,
              // the clips of EVERY motion the slot can be asked for: a switch later must find them in the simulation
              motions: previewRepertoire(slot.preset, runOn, state.sex),
            })
            .then(
              () => {
                // closed while its clips were loading: the mover that was just added has nobody to show it to
                if (!this.entries.some((e) => e.h === h)) {
                  this.d.sink?.removePreview(h.id);
                  return;
                }
                // the motion of the selection the slot has NOW (it may have changed while the clips were loading)
                const seq = arrival();
                h.motions = seq.map((m) => m.mti);
                h.moverReady = true;
                this.sendMotions(h, seq);
              },
              (e: unknown) => {
                h.moverReady = true; // draw what there is (the bind pose) rather than nothing
                throw e;
              },
            ),
        );
      }
    } else {
      loading.push(this.openItem(h, slot.subject.itemModel));
    }
    h.ready = Promise.all(loading).then(() => {
      h.dirty = true;
    });
    return h;
  }

  /** The item model viewer: the model of an item, centred on its bounds. */
  private async openItem(h: HandleImpl, itemId: number): Promise<void> {
    const entry = this.d.registry.itemModel?.(itemId);
    const file = entry?.file ?? null;
    if (file === null) return;
    const model = await this.d.models.model(file);
    if (model === null) return;
    h.itemModel = model;
    h.item = this.d.host.createInstance(model, { rules: {} }, h.scene);
    await h.item.ready;
  }

  close(handle: PreviewHandle): void {
    const e = this.entries.find((x) => x.h === handle);
    if (!e || e.closed) return;
    e.closed = true;
    this.entries.splice(this.entries.indexOf(e), 1);
    const h = e.h;
    h.visual?.dispose();
    if (h.item) this.d.host.removeInstance(h.item);
    h.target?.dispose();
    if (this.d.sink) this.d.sink.removePreview(h.id);
    this.d.bind?.remove(h.id);
  }

  // ---- motions ---------------------------------------------------------------------------------------------

  /**
   * The selection of a handle changed: the chain of the change (`MTI_GETUP` then `MTI_RUN` for the slot that is selected now,
   * `MTI_SIT` then `MTI_SITSTAND` for the one that is not), blended from the pose it has. Only the handles whose selection changed get
   * here. A handle whose mover is still being added keeps the selection and starts in it (`open`): nobody has seen the old state.
   */
  requestMotions(h: HandleImpl): void {
    const sex = isMover(h.subject) ? h.subject.sex : 0;
    const runOn = this.d.runOnCharSelect !== false;
    if (!h.moverReady) {
      h.motions = previewArrivalMotions(h.preset, h.selected, runOn, sex).map((m) => m.mti);
      return;
    }
    const seq = previewMotions(h.preset, h.selected, runOn, sex);
    h.motions = seq.map((m) => m.mti);
    this.sendMotions(h, seq);
  }

  private sendMotions(h: HandleImpl, seq: readonly PreviewMotion[]): void {
    const sink = this.d.sink;
    if (!sink) return;
    seq.forEach((m, i) => {
      sink.setMotion(
        h.id,
        m.mti,
        m.loop === 1 ? ANILOOP.PLAY1 : ANILOOP.LOOP,
        i > 0,
        m.option ?? 0,
      );
    });
  }

  // ---- per frame ---------------------------------------------------------------------------------------------

  /**
   * Renders every preview that is due. Call once per frame (or per timer tick), after the pose source was updated for this frame.
   * `poseChanged` = the simulation moved (or was edited) since the previous call: an animated preview is drawn only then, or when it was
   * invalidated (a display faster than the simulation does not redraw an unchanged pose). A preview that finished a one-play motion was
   * drawn in the frame that moved it to its last pose, because that frame was a simulation step. On the read-back path the pixels reach the
   * canvas a frame later.
   *
   * `simSteps` = how many simulation steps that frame ran (the preview service passes it). The steps are then the clock of the rate: an
   * animated preview is drawn when `stepsPerDraw(fps)` steps have passed since its last draw (30 fps = every second step, 15 fps = every
   * fourth), whatever the display's rate and the jitter of its clock; the remainder of a catch-up frame is kept so that a slow page still
   * averages the rate. Without `simSteps` (tests, pages without a simulation) the rate is measured on `nowMs`.
   */
  render(nowMs: number, poseChanged = true, simSteps?: number): void {
    for (const { h } of this.entries) {
      const fps = Math.min(this.maxFps, h.slot.fps ?? previewFps(h.preset));
      let due: boolean;
      let every = 1;
      if (!h.slot.animate) {
        due = h.dirty;
      } else if (simSteps === undefined) {
        // the display rate is "every frame there is a new pose": a 60 Hz display with a jittery clock must not lose every other frame
        const interval = fps >= DISPLAY_PREVIEW_FPS ? 0 : 1000 / fps;
        due = (poseChanged || h.dirty) && nowMs - h.lastRenderMs >= interval;
      } else {
        every = stepsPerDraw(fps);
        h.stepsOwed = Math.min(h.stepsOwed + Math.max(0, simSteps), MAX_STEPS_OWED);
        due = h.dirty || (poseChanged && h.stepsOwed >= every);
      }
      // a character whose mover has no motion yet would be drawn in the bind pose (arms out): wait for the first motion
      if (!due || h.pending || !h.moverReady) continue;
      if (h.waitsForLook) {
        if (h.visual && !h.visual.complete) continue;
        h.waitsForLook = false; // from now on the look follows the state like every other preview
      }
      this.renderOne(h, nowMs);
      if (h.stepsOwed >= every) h.stepsOwed %= every;
    }
  }

  /** Brings the scene of `h` to this frame: the look, the camera and the world matrices. */
  private prepare(h: HandleImpl, nowMs: number, w: number, hgt: number): void {
    const presetOf = (): PreviewPreset =>
      resolvePreset(h.preset, isMover(h.subject) ? h.subject.sex : 0);

    if (h.visual) {
      // the M1 bind pose: register the skeleton once it is resident and place the model
      if (!this.d.sink && this.d.bind && !h.bound && h.visual.skeleton) {
        this.d.bind.add(h.id, h.visual.skeleton);
        this.d.bind.setWorld(h.id, new Matrix4().fromArray(presetModelMatrixThree(presetOf())));
        h.bound = true;
      }
      // the own character's state is edited in place by the equip messages: the paper doll follows it
      if (isMover(h.subject)) {
        const hash = visualHash(h.subject);
        if (hash !== h.hash) {
          h.hash = hash;
          h.visual.setState(h.subject);
          h.redrawWhenLoaded();
        }
      }
      h.visual.update({ nowMs, ...IDENTITY_FRAME_INPUT });
      if (h.camStale || h.camAspect !== w / hgt) {
        const preset = presetOf();
        h.cam.update(
          h.view ? viewCamera(preset, h.view) : presetCameraTurned(preset, h.rotation),
          w / hgt,
        );
        h.camAspect = w / hgt;
        h.camStale = false;
      }
    } else if (h.item && h.itemModel) {
      if (h.camStale || h.camAspect !== w / hgt) {
        h.cam.update(this.itemCamera(h, h.itemModel), w / hgt);
        h.camAspect = w / hgt;
        h.camStale = false;
      }
    }
    h.scene.updateMatrixWorld(true);
  }

  private renderOne(h: HandleImpl, nowMs: number): void {
    const canvas = h.slot.canvas;
    const w = Math.max(1, Math.trunc(canvas.width));
    const hgt = Math.max(1, Math.trunc(canvas.height));
    this.prepare(h, nowMs, w, hgt);

    // ---- the direct path: no render target, no read-back
    h.ctx ??= canvas.getContext('2d');
    const backend = this.d.backend;
    if (h.direct && h.ctx && backend.renderInto) {
      if (backend.renderInto(h.ctx, w, hgt, h.scene, h.cam.camera, PREVIEW_ENV)) {
        h.lastRenderMs = nowMs;
        h.dirty = false;
        h.framesPresented++;
        h.path = 'direct';
        return;
      }
      h.direct = false;
    }

    // ---- the read-back path
    if (h.target?.width !== w || h.target.height !== hgt) {
      h.target?.dispose();
      h.target = backend.createTarget(w, hgt);
    }
    backend.render(h.target, h.scene, h.cam.camera, PREVIEW_ENV);
    h.lastRenderMs = nowMs;
    h.dirty = false;
    h.pending = true;
    const target = h.target;
    void backend.readAsync(target, h.readBuf ?? undefined).then(
      (px) => {
        h.pending = false;
        h.readBuf = px;
        if (this.entries.some((e) => e.h === h)) this.present(h, px, target);
      },
      () => {
        h.pending = false;
      },
    );
  }

  /** The camera of the item viewer: the model's bounds centred, the orbit of the window. */
  private itemCamera(h: HandleImpl, model: ModelGeometry): CameraState {
    const box = new Box3().copy(model.bbox);
    const centre = box.getCenter(new Vector3());
    const radius = Math.max(0.05, box.getSize(new Vector3()).length() / 2);
    const dist = (radius / Math.tan(Math.PI / 8)) * 1.15 * h.orbit.zoom;
    const yaw = (h.orbit.yaw * Math.PI) / 180;
    const pitch = (h.orbit.pitch * Math.PI) / 180;
    const c: Vec3LH = mirrorVec3([centre.x, centre.y, centre.z]);
    return {
      pos: [
        c[0] + dist * Math.cos(pitch) * Math.sin(yaw),
        c[1] + dist * Math.sin(pitch),
        c[2] - dist * Math.cos(pitch) * Math.cos(yaw),
      ],
      lookAt: c,
      up: [0, 1, 0],
      fovDiv: 4,
      telescope: 0,
      yawDeg: 0,
      mode: 'normal',
    };
  }

  /**
   * Puts the read-back pixels (rows bottom-up) into the DOM canvas, top-down. The copy, its `ImageData` and the word views are made once per
   * size and refilled; the pixels are NOT walked to count them (`HandleImpl.nonEmptyPixels` does it when a probe asks).
   */
  private present(h: HandleImpl, px: Uint8Array, target: PreviewTarget): void {
    const { width, height } = target;
    const words = width * height;
    if (px.length < words * 4) return;
    let out = h.out;
    if (out?.length !== words * 4) {
      out = new Uint8ClampedArray(new ArrayBuffer(words * 4));
      h.out = out;
      h.outWords = new Uint32Array(out.buffer);
      h.image = (this.d.imageData ?? ((d, w, hh) => new ImageData(d, w, hh)))(out, width, height);
    }
    if (h.readWordsOf !== px || h.readWords?.length !== words) {
      h.readWords =
        px.byteOffset % 4 === 0 ? new Uint32Array(px.buffer, px.byteOffset, words) : null;
      h.readWordsOf = px;
    }
    const dst = h.outWords;
    const src = h.readWords;
    if (dst && src) {
      for (let y = 0; y < height; y++) {
        let from = (height - 1 - y) * width; // GL rows are bottom-up
        let to = y * width;
        for (let x = 0; x < width; x++) dst[to++] = src[from++] ?? 0;
      }
    } else {
      const row = width * 4;
      for (let y = 0; y < height; y++) {
        const at = (height - 1 - y) * row;
        out.set(px.subarray(at, at + row), y * row);
      }
    }
    h.framesPresented++;
    h.path = 'readback';
    h.ctx ??= h.slot.canvas.getContext('2d');
    if (h.ctx && h.image) h.ctx.putImageData(h.image, 0, 0);
  }

  /**
   * Test hook (the spec of task charselect-perf, `__flyffDebug.previewPaths.compare`): draws the preview in slot `index` from its present pose by
   * BOTH paths into two scratch canvases and compares what the canvases hold (`getImageData` of both, so the premultiplication of the 2D canvas
   * is in the comparison). `null` when the preview cannot be drawn yet or the backend has no direct path. Nothing is put into the window.
   */
  async comparePaths(
    index: number,
    nowMs = 0,
  ): Promise<{
    width: number;
    height: number;
    opaque: number;
    differing: number;
    maxDelta: number;
  } | null> {
    const h = this.entries.find((e) => e.h.index === index)?.h;
    const backend = this.d.backend;
    if (!h || !backend.renderInto || !h.moverReady || typeof document === 'undefined') return null;
    const w = Math.max(1, Math.trunc(h.slot.canvas.width));
    const hgt = Math.max(1, Math.trunc(h.slot.canvas.height));
    this.prepare(h, nowMs, w, hgt);
    const scratch = (): HTMLCanvasElement => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = hgt;
      return c;
    };
    const direct = scratch();
    const dctx = direct.getContext('2d', { willReadFrequently: true });
    if (!dctx || !backend.renderInto(dctx, w, hgt, h.scene, h.cam.camera, PREVIEW_ENV)) return null;
    const a = dctx.getImageData(0, 0, w, hgt).data;
    const target = backend.createTarget(w, hgt);
    backend.render(target, h.scene, h.cam.camera, PREVIEW_ENV);
    const px = await backend.readAsync(target);
    target.dispose();
    const flipped = new Uint8ClampedArray(new ArrayBuffer(w * hgt * 4));
    for (let y = 0; y < hgt; y++) {
      const at = (hgt - 1 - y) * w * 4;
      flipped.set(px.subarray(at, at + w * 4), y * w * 4);
    }
    const read = scratch();
    const rctx = read.getContext('2d', { willReadFrequently: true });
    if (!rctx) return null;
    rctx.putImageData(new ImageData(flipped, w, hgt), 0, 0);
    const b = rctx.getImageData(0, 0, w, hgt).data;
    let differing = 0;
    let maxDelta = 0;
    let opaque = 0;
    for (let i = 0; i < a.length; i += 4) {
      if ((b[i + 3] ?? 0) > 0) opaque++;
      let d = 0;
      for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs((a[i + k] ?? 0) - (b[i + k] ?? 0)));
      if (d > 0) differing++;
      maxDelta = Math.max(maxDelta, d);
    }
    return { width: w, height: hgt, opaque, differing, maxDelta };
  }

  // ---- probe -------------------------------------------------------------------------------------------------

  /** `window.__flyffDebug.render.previews`: `{ slot, preset, motion, nonEmptyPixels }[]` (Plan/41 section 21.3). */
  probe(): PreviewProbeRow[] {
    return this.entries.map(({ h }) => ({
      slot: h.index,
      preset: h.preset,
      motion: h.motions[0] ?? -1,
      motions: [...h.motions],
      nonEmptyPixels: h.nonEmptyPixels,
      framesPresented: h.framesPresented,
      path: h.path,
      parts: h.visual?.loadedSlots() ?? [],
      complete: h.visual ? h.visual.complete : h.item !== null,
    }));
  }

  /** Draw calls of the visible previews (the per-mover cost of a preview). */
  drawCalls(): number {
    let n = 0;
    for (const { h } of this.entries) n += h.visual?.drawCalls() ?? 0;
    return n;
  }

  dispose(): void {
    for (const { h } of [...this.entries]) this.close(h);
  }
}
