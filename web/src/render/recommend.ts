// The tier recommendations (Plan/41 section 23.3, WP-REND-35; owner 2026-10-29: the tier NEVER changes by itself, a recommendation is
// advice for the options window and one chat line). Pure, no three.js (the boot path imports it through `app/capabilities.ts`).
//
//   * the DEVICE heuristic: `classifyGpu` over the WebGL renderer strings, `readPlatform` over what exists on plain HTTP (the LAN
//     case, D3: `navigator.deviceMemory` and `navigator.userAgentData` are secure-context only and usually undefined there, so every
//     input is optional and the heuristic never needs one), `recommendTier` (first match wins);
//   * the FRAME-TIME event: `TierRecommender` watches the frame time of a world that has been entered for 15 s and fires ONCE when the
//     p95 of the last 300 samples exceeds 25 ms, when the referenced resources alone exceed the VRAM budget, or when the game loop's
//     overload latch first turned true after the warm-up. One step below the current tier; a renderer on `low` stays silent.

import type { QualityTier } from './quality';
import { percentile } from './stats';

// ---- the GPU class --------------------------------------------------------------------------------------------------------------

export type GpuClass = 'software' | 'mobile' | 'integrated' | 'apple' | 'discrete' | 'unknown';

const SOFTWARE = /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render|microsoft basic/i;
const MOBILE =
  /mali[- ]?[gt]?\d|\bmali\b|adreno|powervr|xclipse|immortalis|videocore|vivante|tegra|snapdragon|\bpixel\b.*\bgpu\b/i;
const APPLE = /\bapple\b/i;
/** Arc A-series and B-series cards are discrete; `Arc(TM) Graphics` (Core Ultra) is the iGPU. */
const INTEL_ARC_DISCRETE = /\barc\b.*\b[ab]\d{3}[a-z]?\b/i;
const INTEL = /\bintel\b|\biris\b|\buhd graphics\b|\bhd graphics\b/i;
const NVIDIA = /nvidia|geforce|quadro|\brtx\b|\bgtx\b|titan|tesla/i;
/** GeForce MX is the low end that shares the iGPU's fill rate class. */
const NVIDIA_MX = /\bmx\s?\d{2,3}\b/i;
const AMD = /\bamd\b|\bati\b|radeon/i;

/**
 * The class of a GPU from the (unmasked) renderer and vendor strings. Golden table in `recommend.test.ts`: software renderers first,
 * then phone and tablet GPUs, Apple silicon, Intel (Arc A/B discrete), NVIDIA (the MX line is integrated class), AMD (an APU such as
 * `Radeon(TM) Graphics`, `Radeon Vega 8` or `Radeon 780M` is integrated); anything unrecognised, empty or masked is `unknown`.
 */
export function classifyGpu(rendererString: string, vendorString: string): GpuClass {
  const text = `${rendererString} ${vendorString}`.trim();
  if (text === '') return 'unknown';
  if (SOFTWARE.test(text)) return 'software';
  if (MOBILE.test(text)) return 'mobile';
  if (APPLE.test(text)) return 'apple';
  if (INTEL_ARC_DISCRETE.test(text)) return 'discrete';
  if (INTEL.test(text)) return 'integrated';
  if (NVIDIA.test(text)) return NVIDIA_MX.test(text) ? 'integrated' : 'discrete';
  if (AMD.test(text)) return amdClass(text);
  return 'unknown';
}

function amdClass(text: string): GpuClass {
  // a discrete card: RX / R9 / R7 series, Radeon VII, Pro, Vega 56 / 64 / Frontier, Fury, W / WX workstation cards
  const vega = /vega\s*(\d+)/i.exec(text);
  if (vega) return Number(vega[1]) <= 12 ? 'integrated' : 'discrete';
  if (
    /\brx\b|\brx\s?\d|radeon\s+vii\b|radeon\s+pro|\bfury\b|\br9\b|\bw[x]?\d{4}|\bhd\s?[5-7]\d{3}\b/i.test(
      text,
    )
  ) {
    return 'discrete';
  }
  // an APU: `Radeon(TM) Graphics`, `Radeon 780M`, `Radeon R5 Graphics`, `Radeon Vega Graphics`
  if (
    /radeon(\(tm\))?\s+graphics|radeon(\(tm\))?\s+\d{3,4}m\b|radeon(\(tm\))?\s+r[2-7]\s+graphics|vega/i.test(
      text,
    )
  ) {
    return 'integrated';
  }
  return 'unknown';
}

// ---- the platform ---------------------------------------------------------------------------------------------------------------

/** The slice of `navigator` the heuristic reads (every member optional: `deviceMemory` and `userAgentData` need a secure context). */
export interface NavigatorLike {
  readonly hardwareConcurrency?: number;
  readonly deviceMemory?: number;
  readonly userAgent?: string;
  readonly maxTouchPoints?: number;
  readonly userAgentData?: { readonly mobile?: boolean };
}

/** A pixel size in CSS pixels (`window.screen`, or the canvas). */
export interface SizeLike {
  readonly width: number;
  readonly height: number;
}

/** What `readPlatform` found; absent members are unknown. */
export interface PlatformInfo {
  readonly cores?: number;
  /** GiB, only where `navigator.deviceMemory` exists. */
  readonly memoryGb?: number;
  readonly mobile: boolean;
  readonly screen?: SizeLike;
  readonly dpr?: number;
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Reads the platform facts that exist on plain HTTP; nothing here needs a secure context. */
export function readPlatform(
  nav: NavigatorLike | undefined,
  screen?: SizeLike,
  devicePixelRatio?: number,
): PlatformInfo {
  const ua = nav?.userAgent ?? '';
  const touch = nav?.maxTouchPoints ?? 0;
  // an iPad that reports a Macintosh agent is told by its touch points
  const ipadAsMac = /Macintosh/i.test(ua) && touch > 1;
  const mobile =
    nav?.userAgentData?.mobile === true || /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || ipadAsMac;
  return {
    mobile,
    ...(positive(nav?.hardwareConcurrency) ? { cores: nav.hardwareConcurrency } : {}),
    ...(positive(nav?.deviceMemory) ? { memoryGb: nav.deviceMemory } : {}),
    ...(screen && positive(screen.width) && positive(screen.height) ? { screen } : {}),
    ...(positive(devicePixelRatio) ? { dpr: devicePixelRatio } : {}),
  };
}

// ---- the device heuristic ------------------------------------------------------------------------------------------------------

export interface RecommendInput {
  /** WebGL renderer / vendor strings (`DeviceCaps`); empty when masked. */
  readonly renderer?: string;
  readonly vendor?: string;
  /** `DeviceCaps.software` (SwiftShader, llvmpipe, Basic Render Driver). */
  readonly software?: boolean;
  readonly maxTextureSize?: number;
  readonly platform?: PlatformInfo;
}

export interface TierAdvice {
  readonly tier: 'low' | 'medium' | 'high';
  /** What decided it (English, for the log and the options window). */
  readonly reasons: string[];
}

/** The physical pixel count above which an integrated GPU is advised the Low tier (a 1920x1080 buffer is 2.07 million). */
export const INTEGRATED_PIXEL_LIMIT = 2_600_000;

/** The physical pixels of a canvas of `screen` CSS pixels at `dpr` under the Medium cap of 2. */
export function physicalPixels(screen: SizeLike, dpr: number): number {
  const ratio = Math.min(dpr, 2);
  return screen.width * screen.height * ratio * ratio;
}

/**
 * The tier a device could manage. First match wins; advisory only (never applied):
 * software GL -> low; a mobile platform or GPU -> low; known memory <= 2 GB or <= 2 cores -> low; an integrated GPU -> low above
 * 2.6 million physical pixels (when the size is known), else medium; Apple silicon -> high with 8+ cores, else medium; a discrete
 * GPU -> high with 6+ cores, memory unknown or >= 8 GB and a texture size >= 16384, else medium; an unknown GPU -> medium (never high).
 */
export function recommendTier(input: RecommendInput): TierAdvice {
  const cls = classifyGpu(input.renderer ?? '', input.vendor ?? '');
  const p = input.platform;
  const gpu = input.renderer && input.renderer !== '' ? input.renderer : 'unknown GPU';
  if (input.software === true || cls === 'software') {
    return { tier: 'low', reasons: [`the browser renders without a GPU (${gpu})`] };
  }
  if (p?.mobile === true || cls === 'mobile') {
    return { tier: 'low', reasons: [`a phone or tablet class device (${gpu})`] };
  }
  const memory = p?.memoryGb;
  const cores = p?.cores ?? 4;
  if ((memory !== undefined && memory <= 2) || cores <= 2) {
    return {
      tier: 'low',
      reasons: [
        `a small machine (${String(p?.cores ?? '?')} cores, ${String(memory ?? '?')} GB memory)`,
      ],
    };
  }
  switch (cls) {
    case 'integrated': {
      if (p?.screen !== undefined && p.dpr !== undefined) {
        const pixels = physicalPixels(p.screen, p.dpr);
        if (pixels > INTEGRATED_PIXEL_LIMIT) {
          return {
            tier: 'low',
            reasons: [
              `an integrated GPU (${gpu}) on a large screen (${(pixels / 1e6).toFixed(1)} million pixels)`,
            ],
          };
        }
      }
      return { tier: 'medium', reasons: [`an integrated GPU (${gpu})`] };
    }
    case 'apple':
      return p?.cores !== undefined && p.cores >= 8
        ? { tier: 'high', reasons: [`Apple silicon with ${String(p.cores)} cores (${gpu})`] }
        : { tier: 'medium', reasons: [`Apple silicon (${gpu})`] };
    case 'discrete': {
      const big =
        cores >= 6 && (memory === undefined || memory >= 8) && (input.maxTextureSize ?? 0) >= 16384;
      return big
        ? { tier: 'high', reasons: [`a discrete GPU (${gpu}) with ${String(cores)} cores`] }
        : { tier: 'medium', reasons: [`a discrete GPU (${gpu}) on a modest machine`] };
    }
    case 'unknown':
      return { tier: 'medium', reasons: [`a GPU the heuristic does not know (${gpu})`] };
  }
}

// ---- the frame-time event --------------------------------------------------------------------------------------------------

/** Plan/41 section 23.3 `RenderEvent.TierRecommendation`: advice to lower the tier by one step. */
export interface TierRecommendation {
  readonly kind: 'TierRecommendation';
  readonly suggested: 'medium' | 'low';
  readonly from: QualityTier;
  readonly reason: 'frame-time' | 'vram' | 'overload';
  /** The p95 of the samples when it fired (0 when no sample was needed). */
  readonly p95Ms: number;
  readonly samples: number;
  /** The `nowMs` of the evaluation that fired. */
  readonly atMs: number;
}

export interface TierRecommenderOptions {
  /** Test seam: the clock for calls without a `nowMs` (default `performance.now`). */
  readonly now?: () => number;
  /** The p95 above which it fires (strictly). */
  readonly thresholdMs?: number;
  /** A world must have been entered this long before the frame times count. */
  readonly warmupMs?: number;
  /** The ring size. */
  readonly window?: number;
  /** The least samples in the ring before the p95 counts. */
  readonly minSamples?: number;
  /** A sample longer than this is a hitch (tab switch, loading), not a frame time: dropped. */
  readonly gapMs?: number;
}

/** The step below `tier`; `null` for a tier that has none (`low`). */
function stepBelow(tier: QualityTier): 'medium' | 'low' | null {
  if (tier === 'low') return null;
  return tier === 'high' ? 'medium' : 'low';
}

/**
 * Watches the frame time and fires ONCE (Plan/41 section 23.3, Plan/40 section 10.4). The caller: `enterWorld` at `setWorld`,
 * `observeFrame` / `sample` after every drawn frame, `setVramOver` after every trim, `reportOverload` when the loop's latch first
 * turns true after the warm-up, `setTier` when the options change. Computes the percentile at most once per second.
 */
export class TierRecommender {
  private readonly now: () => number;
  private readonly thresholdMs: number;
  private readonly warmupMs: number;
  private readonly window: number;
  private readonly minSamples: number;
  private readonly gapMs: number;
  private ring: number[] = [];
  private enteredAt: number | null = null;
  private skipNext = true;
  private lastDrawMs: number | null = null;
  private lastP95 = Number.NEGATIVE_INFINITY;
  private vramOver = false;
  private overloaded = false;
  private tier: QualityTier = 'medium';
  private fired: TierRecommendation | null = null;

  constructor(options: TierRecommenderOptions = {}) {
    this.now = options.now ?? (() => performance.now());
    this.thresholdMs = options.thresholdMs ?? 25;
    this.warmupMs = options.warmupMs ?? 15_000;
    this.window = options.window ?? 300;
    this.minSamples = options.minSamples ?? 120;
    this.gapMs = options.gapMs ?? 250;
  }

  /** The tier the renderer runs in now (the advice is one step below it). */
  setTier(tier: QualityTier): void {
    this.tier = tier;
  }

  /**
   * A world was entered (`nowMs`) or left (`null` pauses). Entering restarts the warm-up and the ring; the first frame after it is
   * dropped. The recommendation that already fired stays (it fires once per renderer).
   */
  enterWorld(nowMs: number | null): void {
    this.enteredAt = nowMs;
    this.ring = [];
    this.skipNext = true;
    this.lastDrawMs = null;
    this.lastP95 = Number.NEGATIVE_INFINITY;
    this.vramOver = false;
  }

  /** The world has been entered for the warm-up time (a loading hitch before it never counts). */
  warm(nowMs: number = this.now()): boolean {
    return this.enteredAt !== null && nowMs - this.enteredAt >= this.warmupMs;
  }

  /** One frame time in ms (`cpuDrawMs + gpuMs`, or the interval between two draws). Hitches longer than `gapMs` are dropped. */
  sample(frameMs: number, nowMs: number = this.now()): void {
    if (this.enteredAt === null) return;
    if (this.skipNext) {
      this.skipNext = false;
      return;
    }
    if (!Number.isFinite(frameMs) || frameMs < 0 || frameMs > this.gapMs) return;
    this.ring.push(frameMs);
    if (this.ring.length > this.window) this.ring.shift();
    this.evaluate(nowMs);
  }

  /**
   * A drawn frame at `nowMs`: `workMs` (`cpuDrawMs + gpuMs`) when the GPU timer answered, else the interval since the previous draw.
   * `contextLost` frames are not drawn at all; call `skipFrame` for them.
   */
  observeFrame(nowMs: number, workMs: number | null): void {
    const previous = this.lastDrawMs;
    this.lastDrawMs = nowMs;
    if (workMs !== null) {
      this.sample(workMs, nowMs);
    } else if (previous === null) {
      // the first draw of the interval path only sets the reference (and uses up the skip of `enterWorld`)
      if (this.skipNext) this.skipNext = false;
    } else {
      this.sample(nowMs - previous, nowMs);
    }
  }

  /** A frame that must not count (the context is lost): the next interval starts over. */
  skipFrame(): void {
    this.lastDrawMs = null;
    this.skipNext = true;
  }

  /** Whether the resident bytes still exceed the VRAM budget after a trim (`RenderStats.vramOver`). */
  setVramOver(over: boolean, nowMs: number = this.now()): void {
    this.vramOver = over;
    if (over) this.evaluate(nowMs);
  }

  /** The game loop's overload latch turned true; counts only after the warm-up (a latch from the loading phase is ignored). */
  reportOverload(nowMs: number = this.now()): void {
    if (!this.warm(nowMs)) return;
    this.overloaded = true;
    this.evaluate(nowMs, true);
  }

  /** The recommendation that fired, or `null`. */
  result(): TierRecommendation | null {
    return this.fired;
  }

  /** The samples now in the ring (probe, tests). */
  get samples(): number {
    return this.ring.length;
  }

  /** The p95 of the ring (probe, tests). */
  p95(): number {
    return percentile(this.ring, 0.95);
  }

  private evaluate(nowMs: number, force = false): void {
    if (this.fired !== null || this.enteredAt === null) return;
    const suggested = stepBelow(this.tier);
    if (suggested === null) return; // already on the lowest tier: nothing to suggest
    let reason: TierRecommendation['reason'] | null = null;
    // the percentile is the only costly check: at most once per second, and only once the warm-up and the sample count allow it
    if (
      this.warm(nowMs) &&
      this.ring.length >= this.minSamples &&
      (force || nowMs - this.lastP95 >= 1000)
    ) {
      this.lastP95 = nowMs;
      if (this.p95() > this.thresholdMs) reason = 'frame-time';
    }
    if (reason === null && this.vramOver) reason = 'vram';
    if (reason === null && this.overloaded) reason = 'overload';
    if (reason === null) return;
    this.fired = {
      kind: 'TierRecommendation',
      suggested,
      from: this.tier,
      reason,
      p95Ms: this.p95(),
      samples: this.ring.length,
      atMs: nowMs,
    };
  }
}
