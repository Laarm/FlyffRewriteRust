// Render options and quality tiers (Plan/41 section 23, R13, WP-REND-35). `Medium` is the original default options (the parity
// tier, the default on every device) and renders at the native device pixel ratio up to 2 (owner 2026-10-29); `Low` is the
// player's explicit choice. This file holds the data (`RenderOptions`, the presets) and the PURE rules every layer shares:
// `selectTier` / `settleTier` (the tier rule of the options window, the probe hook and `?tier=`), `diffRenderOptions` (what
// `WorldRenderer.setOptions` applies), `sanitizeRenderOptions` (the renderer's own guard) and `effectiveMsaa`. No three.js.

import { DEFAULT_BRIGHT, DEFAULT_CONTRAST, DEFAULT_GAMMA } from './rampLut';

export type QualityTier = 'low' | 'medium' | 'high' | 'custom';

/** `RenderOptions` of Plan/41 section 23.1 (persisted by doc 45; the web-only fields need keys there). */
export interface RenderOptions {
  tier: QualityTier;
  // original options (neuz.ini semantics; defaults = original Init values)
  /** `texture` (1): sky texture variants, weather particle count, point sprites off at 2. */
  textureQuality: 0 | 1 | 2;
  /** `view` (1): terrain LOD ranges. */
  terrainView: 0 | 1 | 2;
  /** `detail` (1): mover/object LOD distances. */
  objectDetail: 0 | 1 | 2;
  /** `distant` (1): the `fDistant` row. */
  objectDistant: 0 | 1 | 2;
  /** `shadow` (2 = blob). */
  shadow: 0 | 1 | 2;
  /** `SFXLEVEL` (5). */
  sfxLevel: 0 | 1 | 2 | 3 | 4 | 5;
  sfxRenderOff: boolean;
  weatherEffect: boolean;
  nameSelf: boolean;
  nameOthers: boolean;
  nameMonsters: boolean;
  hidePets: boolean;
  gamma: number;
  bright: number;
  contrast: number;
  // web-only (needs a ledger row where visible, Plan/41 section 28)
  /** Device pixel ratio cap (`device.ts`: the canvas renders at `min(devicePixelRatio, dprCap)`). */
  dprCap: number;
  msaa: 0 | 4;
  anisotropy: 1 | 4;
  /** `false` keeps the 4 mip levels of the original (KEEP-QUIRK, KQ-43). */
  fullMips: boolean;
  renderInterpolation: boolean;
  poseLod: boolean;
  vramBudgetMb: number;
}

/** The Medium tier = the original defaults (Plan/41 section 23.2). */
export const DEFAULT_RENDER_OPTIONS: Readonly<RenderOptions> = {
  tier: 'medium',
  textureQuality: 1,
  terrainView: 1,
  objectDetail: 1,
  objectDistant: 1,
  shadow: 2,
  sfxLevel: 5,
  sfxRenderOff: false,
  weatherEffect: false,
  nameSelf: true,
  nameOthers: true,
  nameMonsters: true,
  hidePets: false,
  gamma: DEFAULT_GAMMA,
  bright: DEFAULT_BRIGHT,
  contrast: DEFAULT_CONTRAST,
  /** Native device pixel ratio up to 2 (owner 2026-10-29; was 1.5, a DPR-2 screen drew the world at 75 %). */
  dprCap: 2,
  msaa: 0,
  anisotropy: 1,
  fullMips: false,
  renderInterpolation: true,
  poseLod: false,
  vramBudgetMb: 1024,
};

/** The tier presets of Plan/41 section 23.2 (fields not listed keep the Medium value). */
export function tierPreset(tier: 'low' | 'medium' | 'high', devicePixelRatio = 1): RenderOptions {
  const base: RenderOptions = { ...DEFAULT_RENDER_OPTIONS, tier };
  switch (tier) {
    case 'low':
      return {
        ...base,
        textureQuality: 2,
        terrainView: 2,
        objectDetail: 2,
        objectDistant: 2,
        sfxLevel: 3,
        dprCap: 1.0,
        poseLod: true,
        vramBudgetMb: 768,
      };
    case 'medium':
      return base;
    case 'high':
      return {
        ...base,
        textureQuality: 0,
        terrainView: 0,
        objectDetail: 0,
        objectDistant: 0,
        shadow: 1,
        dprCap: Math.min(2, Math.max(1, devicePixelRatio)),
        msaa: 4,
        anisotropy: 4,
        vramBudgetMb: 1536,
      };
  }
}

/** Draw-call budget per tier (Plan/01 section 12.2, Plan/41 section 23.2). */
export const DRAW_CALL_BUDGET: Readonly<Record<'low' | 'medium' | 'high', number>> = {
  low: 800,
  medium: 1200,
  high: 1500,
};

// ---- WP-REND-35 (task render-tiers): the pure rules ---------------------------------------------------------------------------

/** The eleven tier-owned keys (Plan/41 section 23.2 table): a tier choice writes these, every other field is the player's. */
export const TIER_KEYS = [
  'textureQuality',
  'terrainView',
  'objectDetail',
  'objectDistant',
  'shadow',
  'sfxLevel',
  'dprCap',
  'msaa',
  'anisotropy',
  'poseLod',
  'vramBudgetMb',
] as const satisfies readonly (keyof RenderOptions)[];

/** Movers farther than this (camera distance, metres) update their pose every second frame with `poseLod` (Plan/41 section 23.2). */
export const POSE_LOD_DISTANCE_M = 40;

/** Every field of `RenderOptions`, in declaration order (the walk of `diffRenderOptions` and `sanitizeRenderOptions`). */
export const RENDER_OPTION_KEYS = Object.keys(DEFAULT_RENDER_OPTIONS) as (keyof RenderOptions)[];

/**
 * `current` after the player chose `tier`: the tier-owned keys of `tierPreset(tier, devicePixelRatio)` and the tier, every other
 * field untouched (gamma, names, weather, interpolation, ...). `custom` only marks the section.
 */
export function selectTier(
  current: RenderOptions,
  tier: QualityTier,
  devicePixelRatio: number,
): RenderOptions {
  if (tier === 'custom') return { ...current, tier };
  const preset = tierPreset(tier, devicePixelRatio) as unknown as Record<string, unknown>;
  const next = { ...current, tier } as unknown as Record<string, unknown>;
  for (const key of TIER_KEYS) next[key] = preset[key];
  return next as unknown as RenderOptions;
}

/**
 * `options` with `tier = 'custom'` when a named tier no longer matches its preset in a tier-owned key; the same object otherwise.
 * `custom` stays `custom` (no inverse: putting the Medium values back by hand does not rename it). The preset of `high` is "the native
 * ratio up to 2", so its `dprCap` counts as equal anywhere in [1, 2] (a profile that moved between a DPR 1 and a DPR 2 screen stays High).
 */
export function settleTier(options: RenderOptions, devicePixelRatio: number): RenderOptions {
  if (options.tier === 'custom') return options;
  const preset = tierPreset(options.tier, devicePixelRatio) as unknown as Record<string, unknown>;
  const have = options as unknown as Record<string, unknown>;
  for (const key of TIER_KEYS) {
    if (Object.is(have[key], preset[key])) continue;
    if (key === 'dprCap' && options.tier === 'high' && options.dprCap >= 1 && options.dprCap <= 2) {
      continue;
    }
    return { ...options, tier: 'custom' };
  }
  return options;
}

/** The fields whose value differs between two option sets, in declaration order (`Object.is` per field). */
export function diffRenderOptions(
  prev: RenderOptions,
  next: RenderOptions,
): (keyof RenderOptions)[] {
  const out: (keyof RenderOptions)[] = [];
  for (const key of RENDER_OPTION_KEYS) {
    if (!Object.is(prev[key], next[key])) out.push(key);
  }
  return out;
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInteger = (v: unknown): v is number => isFiniteNumber(v) && Number.isInteger(v);

/**
 * The renderer's own guard (defence in depth: the options store already normalises its section): every field of `raw` that has the
 * wrong type or lies outside its enum or range takes the Medium default of that field, except `dprCap`, which is clamped to [1, 3].
 * The ranges are those of the options normaliser (`features/options/schema.ts`). Never throws; a non-object gives the defaults.
 */
export function sanitizeRenderOptions(raw: unknown): RenderOptions {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_RENDER_OPTIONS as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const oneOf = (key: string, list: readonly unknown[]): void => {
    out[key] = list.includes(src[key]) ? src[key] : d[key];
  };
  const bool = (key: string): void => {
    out[key] = typeof src[key] === 'boolean' ? src[key] : d[key];
  };
  oneOf('tier', ['low', 'medium', 'high', 'custom']);
  for (const key of ['textureQuality', 'terrainView', 'objectDetail', 'objectDistant', 'shadow']) {
    oneOf(key, [0, 1, 2]);
  }
  out['sfxLevel'] =
    isInteger(src['sfxLevel']) && src['sfxLevel'] >= 0 && src['sfxLevel'] <= 5
      ? src['sfxLevel']
      : d['sfxLevel'];
  for (const key of [
    'sfxRenderOff',
    'weatherEffect',
    'nameSelf',
    'nameOthers',
    'nameMonsters',
    'hidePets',
    'fullMips',
    'renderInterpolation',
    'poseLod',
  ]) {
    bool(key);
  }
  out['gamma'] = isFiniteNumber(src['gamma']) && src['gamma'] > 0 ? src['gamma'] : d['gamma'];
  out['bright'] = isInteger(src['bright']) ? src['bright'] : d['bright'];
  out['contrast'] =
    isFiniteNumber(src['contrast']) && src['contrast'] >= 0 ? src['contrast'] : d['contrast'];
  out['dprCap'] = isFiniteNumber(src['dprCap'])
    ? Math.min(3, Math.max(1, src['dprCap']))
    : d['dprCap'];
  oneOf('msaa', [0, 4]);
  oneOf('anisotropy', [1, 4]);
  out['vramBudgetMb'] =
    isFiniteNumber(src['vramBudgetMb']) && src['vramBudgetMb'] > 0
      ? src['vramBudgetMb']
      : d['vramBudgetMb'];
  return out as unknown as RenderOptions;
}

/** The sample count the multisampled frame target gets: `min(requested, maxSamples)`, 0 when the device has fewer than 2. */
export function effectiveMsaa(requested: number, maxSamples: number): number {
  return maxSamples >= 2 ? Math.min(requested, Math.floor(maxSamples)) : 0;
}
