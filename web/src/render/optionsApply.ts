// The diff-driven live application of the render options (Plan/41 section 23, WP-REND-35). `WorldRenderer.setOptions` hands the keys
// that changed to `applyRenderOptions`, which runs ONLY the targets those keys need, each at most once per call and each in its own
// try/catch (a failing cosmetic step never stops the others). Most options are read by their consumers every frame
// (`terrainView`, `objectDetail`, `objectDistant`, `shadow`, `sfxLevel`, `sfxRenderOff`, `weatherEffect`, the names, `vramBudgetMb`,
// `renderInterpolation`, `poseLod`, `textureQuality` for the sky and the weather count): those have no target here. What needs an
// ACTION when it changes is listed below. Pure: the targets are closures over the real objects, so tests pass fakes.

import type { RenderOptions } from './quality';

export type ApplyTargetName = 'tier' | 'particles' | 'device' | 'anisotropy' | 'fullMips';

/** The device target (`RenderDevice.setOptions`: the ramp LUT, the canvas size under `dprCap`, the MSAA frame target). */
export const DEVICE_KEYS = ['gamma', 'bright', 'contrast', 'dprCap', 'msaa'] as const;

/** The targets that touch GL objects: they wait for the restore while the context is lost. */
const GL_TARGETS: readonly ApplyTargetName[] = ['device', 'anisotropy', 'fullMips'];

export interface RenderApplyTargets {
  /** `tier` changed: the stats, the recommender. */
  tier?: (next: RenderOptions) => void;
  /** `textureQuality` changed: the point sprites switch (off at 2); the weather count and the sky variants follow by themselves. */
  particles?: (next: RenderOptions) => void;
  /** `gamma`, `bright`, `contrast`, `dprCap` or `msaa` changed. */
  device?: (next: RenderOptions) => void;
  /** `anisotropy` changed: resident textures and terrain buckets are re-parameterised in place. */
  anisotropy?: (next: RenderOptions) => void;
  /** `fullMips` changed: resident textures that the old plan truncated are re-loaded (the old one keeps drawing meanwhile). */
  fullMips?: (next: RenderOptions) => void;
  /** A target threw (logged by the renderer through `onWorldLog`). */
  failed?: (target: ApplyTargetName, error: unknown) => void;
}

export interface ApplyResult {
  /** Targets that were called, in call order (also the ones that threw). */
  readonly ran: ApplyTargetName[];
  /** GL targets postponed because the context is lost; `applyTargets` runs them after the restore. */
  readonly deferred: ApplyTargetName[];
  /** Targets that threw. */
  readonly failed: ApplyTargetName[];
}

/** The targets `changed` needs, in the order they run. */
export function targetsFor(changed: readonly (keyof RenderOptions)[]): ApplyTargetName[] {
  const has = (key: keyof RenderOptions): boolean => changed.includes(key);
  const out: ApplyTargetName[] = [];
  if (has('tier')) out.push('tier');
  if (has('textureQuality')) out.push('particles');
  if (DEVICE_KEYS.some(has)) out.push('device');
  if (has('anisotropy')) out.push('anisotropy');
  if (has('fullMips')) out.push('fullMips');
  return out;
}

/** Runs `names` over `targets` with `next`; a throwing target is reported through `targets.failed` and does not stop the rest. */
export function applyTargets(
  names: readonly ApplyTargetName[],
  next: RenderOptions,
  targets: RenderApplyTargets,
): ApplyResult {
  const result: ApplyResult = { ran: [], deferred: [], failed: [] };
  for (const name of names) {
    const target = targets[name];
    if (!target) continue;
    result.ran.push(name);
    try {
      target(next);
    } catch (error) {
      result.failed.push(name);
      try {
        targets.failed?.(name, error);
      } catch {
        // a failing report must not stop the remaining targets either
      }
    }
  }
  return result;
}

/**
 * Applies a change: `changed` is `diffRenderOptions(old, next)`. Nothing changed, nothing runs. With `glLost` the GL targets are
 * returned in `deferred` instead of running (the options are stored; the restore applies them with `applyTargets`).
 */
export function applyRenderOptions(
  changed: readonly (keyof RenderOptions)[],
  next: RenderOptions,
  targets: RenderApplyTargets,
  options: { readonly glLost?: boolean } = {},
): ApplyResult {
  const names = targetsFor(changed);
  if (options.glLost !== true) return applyTargets(names, next, targets);
  const now = names.filter((n) => !GL_TARGETS.includes(n));
  const later = names.filter((n) => GL_TARGETS.includes(n));
  const result = applyTargets(now, next, targets);
  result.deferred.push(...later);
  return result;
}
