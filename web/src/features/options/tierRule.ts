// The quality-tier rule of the options window (Plan/41 §23.2, 45 §27.1 "any field change -> custom"; task ui-options, section A).
// The ONE place the rule lives: choosing `low | medium | high` writes the quality keys of `tierPreset(tier, devicePixelRatio)`; a
// later change of one of those keys that makes the section differ from the preset of the current tier sets `tier = 'custom'`.
// The two bodies are `selectTier` / `settleTier` of `render/quality.ts` since render-tiers (WP-REND-35); this file keeps the names.

import {
  type QualityTier,
  type RenderOptions,
  selectTier,
  settleTier,
  TIER_KEYS,
} from '../../render/quality';

/** The keys a tier preset writes (never gamma, names, hidePets, weather or interpolation): `TIER_KEYS` of `render/quality.ts`. */
export const TIER_QUALITY_KEYS = TIER_KEYS;

/**
 * The `render` section after the player chose `tier`: the preset's quality keys and the tier, everything else untouched.
 * `custom` only marks the section (no key changes). The caller writes the returned section in ONE store write.
 * (render-tiers, WP-REND-35: this is `selectTier` of `render/quality.ts`, the one rule of the window, the probe hook and `?tier=`.)
 */
export function chooseTier(
  render: RenderOptions,
  tier: QualityTier,
  devicePixelRatio: number,
): RenderOptions {
  return selectTier(render, tier, devicePixelRatio);
}

/**
 * `render` with `tier = 'custom'` when a named tier no longer matches its preset; the same object otherwise. The `dprCap` of High
 * counts as equal anywhere in [1, 2] (it is "the native ratio up to 2").
 */
export function settleTierKeys(render: RenderOptions, devicePixelRatio: number): RenderOptions {
  return settleTier(render, devicePixelRatio);
}
