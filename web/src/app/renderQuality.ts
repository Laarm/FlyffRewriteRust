// The host side of the render options (task render-tiers, WP-REND-35; Plan/41 section 23, Plan/45 section 27.1): the options store
// (`flyff.options.v1`, section `render`) reaches the renderer here, and the recommendations of the renderer reach the player here.
//
//   * START: `startOptions(search)` is what `WorldRenderer.init` gets: the stored section (a `?tier=low|medium|high` page parameter is
//     written into the store first, as the player's own choice: the options window then shows what runs), settled (a hand-edited
//     `tier: 'high'` with Medium keys becomes `custom`), sanitised, with `hidePets` through the `features.hide_pets` gate;
//   * LIVE: `attach(renderer)` subscribes the store; every change runs `settleTier`, goes through the gate and reaches
//     `renderer.setOptions` only when `diffRenderOptions` says something changed;
//   * ADVICE: the tier NEVER changes by itself (owner 2026-10-29). A `TierRecommendation` of the renderer prints ONE chat line per page
//     session and is kept for the options window (`liveRecommendation`, the button "Use the recommended tier" -> `applyRecommended`);
//   * `shadowMapAvailable()` tells the options window whether the shadow radios 0 and 1 can work (V15 stepped the option up when the
//     map could not be created; the web falls back to blob shadows and keeps the stored value).
//
// The module value-imports no three.js: only the pure `render/quality` and `render/recommend`; the renderer is a structural type.

import { defineOptionsStore, type OptionsStore } from '../features/options/store';
import { forceOptions } from '../features/options/schema';
import { effectiveHidePets } from '../features/options/gate';
import {
  diffRenderOptions,
  type QualityTier,
  type RenderOptions,
  sanitizeRenderOptions,
  selectTier,
  settleTier,
} from '../render/quality';
import type { TierAdvice, TierRecommendation } from '../render/recommend';
import { CHATSTY } from '../ui/chat/styles';
import { urlTier } from './capabilities';
import type { ClientContext } from './context';

/** The slice of `WorldRenderer` the service uses (a structural type: tests pass a fake, this module imports no three.js). */
export interface QualityRenderer {
  /** The options in force. */
  readonly options: RenderOptions;
  setOptions(options: RenderOptions): void;
  /** The world has been entered long enough for the frame-time event to count (the loop's clock). */
  recommendWarm(nowMs: number): boolean;
  reportOverload(nowMs?: number): void;
  readonly deviceRecommendation: TierAdvice | null;
  readonly lastRecommendation: TierRecommendation | null;
  shadowMapAvailable(): boolean;
  onShadowMapUnavailable(fn: () => void): () => void;
  /** Present on the real renderer once `init` ran (the device limits). */
  readonly device?: { readonly caps: { readonly maxTextureSize: number } };
}

/** The service of one context. */
export interface RenderQuality {
  /** The `render` section of the options store. */
  options(): RenderOptions;
  /** What `WorldRenderer.init` starts with (see the header). */
  startOptions(search: string): RenderOptions;
  /** Wires the store to the renderer; call after `init`. */
  attach(renderer: QualityRenderer): void;
  /** The player chose a named tier: ONE write of the whole section (`selectTier`). */
  choose(tier: 'low' | 'medium' | 'high'): void;
  /** What this device could manage; `null` before the renderer exists. */
  deviceRecommendation(): TierAdvice | null;
  /** The frame-time / VRAM / overload event, once it fired. */
  liveRecommendation(): TierRecommendation | null;
  /** The tier the options window offers: the live suggestion, else the device one; `null` when none. */
  recommendedTier(): 'low' | 'medium' | 'high' | null;
  /** `choose(recommendedTier())`; `false` when there is nothing to apply. */
  applyRecommended(): boolean;
  /** The shadow-map radios can work: the renderer can create the map and the device has the texture size for it (>= 2048). */
  shadowMapAvailable(): boolean;
  /** Fires when a recommendation arrives or the shadow-map flag changes. */
  subscribe(fn: () => void): () => void;
  /** `WorldRendererOptions.onTierRecommendation`. */
  onRecommendation(recommendation: TierRecommendation): void;
  /** The 1 Hz poll of the loop's overload latch (Plan/40 section 10.4); call it from the draw port with the frame clock. */
  pollOverload(nowMs: number): void;
  dispose(): void;
}

const services = new WeakMap<ClientContext, RenderQuality>();

/** The service of `ctx`, get-or-create: before the render host exists it is inert (no renderer, no recommendation). */
export function renderQualityOf(ctx: ClientContext): RenderQuality {
  return installRenderQuality(ctx, defineOptionsStore(ctx.stores.registry));
}

/** Creates (or returns) the service over `store`; `installRenderHost` calls it once with the options store of the context. */
export function installRenderQuality(ctx: ClientContext, store: OptionsStore): RenderQuality {
  const known = services.get(ctx);
  if (known) return known;
  const service = createRenderQuality(ctx, store);
  services.set(ctx, service);
  return service;
}

/** The device pixel ratio of this page, 1 where there is none. */
function devicePixelRatioNow(): number {
  const v = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1;
}

/** Prints a client-only SYSTEM line (ruling R32): the lenient accessor of the audio notice, `ctx.ui.chat` may not exist yet. */
function adviseLine(ctx: ClientContext, text: string): void {
  const chat = (ctx.ui as { chat?: { putString?: (...a: unknown[]) => void } } | null)?.chat;
  if (typeof chat?.putString === 'function') chat.putString(text, null, 0xffffff00, CHATSTY.SYSTEM);
  else ctx.log.info('render', text);
}

const TIER_NAME: Record<'low' | 'medium', string> = { low: 'Low', medium: 'Medium' };

function createRenderQuality(ctx: ClientContext, store: OptionsStore): RenderQuality {
  const listeners = new Set<() => void>();
  let renderer: QualityRenderer | null = null;
  let live: TierRecommendation | null = null;
  let noticed = false;
  let shadowNoticed = false;
  let shadowFailed = false;
  let writing = false;
  let lastPoll = Number.NEGATIVE_INFINITY;
  let latchedEarly = false;
  let overloadReported = false;
  const offs: (() => void)[] = [];

  const notify = (): void => {
    for (const fn of [...listeners]) {
      try {
        fn();
      } catch (error) {
        ctx.log.warn('render', `a render quality listener failed: ${String(error)}`);
      }
    }
  };

  const write = (render: RenderOptions): void => {
    const state = store.getState();
    store.setState(forceOptions({ ...state, render }));
  };

  const options = (): RenderOptions => store.getState().render;

  /** The stored section as the renderer runs with it: settled by the tier rule, sanitised, the pets through the gate. */
  const effective = (render: RenderOptions): RenderOptions => ({
    ...sanitizeRenderOptions(render),
    hidePets: effectiveHidePets(ctx),
  });

  /** `settleTier` of the stored section, written back when it changed (ONE write, re-entrancy guarded). */
  const settleStored = (): RenderOptions => {
    const render = options();
    const settled = settleTier(render, devicePixelRatioNow());
    if (settled === render) return render;
    if (writing) return settled; // a nested call: the outer write is already settling this
    writing = true;
    try {
      write(settled);
    } finally {
      writing = false;
    }
    return options();
  };

  const service: RenderQuality = {
    options,

    startOptions(search) {
      const wanted = urlTier(search);
      if (wanted !== null) {
        // the page parameter is the player's own choice: written like one, so the options window shows what runs
        const render = options();
        const chosen = selectTier(render, wanted, devicePixelRatioNow());
        if (diffRenderOptions(render, chosen).length > 0) write(chosen);
      }
      return effective(settleStored());
    },

    attach(r) {
      renderer = r;
      let running = r.options;
      const apply = (): void => {
        if (writing || renderer !== r) return;
        const next = effective(settleStored());
        const changed = diffRenderOptions(running, next);
        if (changed.length === 0) return;
        running = next;
        ctx.log.debug('render', `render options changed: ${changed.join(', ')}`);
        r.setOptions(next);
      };
      offs.push(store.subscribe(apply));
      offs.push(
        r.onShadowMapUnavailable(() => {
          shadowFailed = true;
          if (!shadowNoticed) {
            shadowNoticed = true;
            adviseLine(
              ctx,
              'Shadow maps are not available on this device: the simple shadows are used instead.',
            );
          }
          notify();
        }),
      );
      // a recommendation that fired before the host attached (cannot happen today: the subscription is made right after `init`) and
      // a store change made while the renderer started
      const early = r.lastRecommendation;
      if (early !== null && live === null) service.onRecommendation(early);
      apply();
    },

    choose(tier) {
      write(selectTier(options(), tier, devicePixelRatioNow()));
    },

    deviceRecommendation() {
      return renderer?.deviceRecommendation ?? null;
    },

    liveRecommendation() {
      return live;
    },

    recommendedTier() {
      return live?.suggested ?? renderer?.deviceRecommendation?.tier ?? null;
    },

    applyRecommended() {
      const tier = service.recommendedTier();
      if (tier === null) return false;
      service.choose(tier);
      return true;
    },

    shadowMapAvailable() {
      const r = renderer;
      if (!r) return true;
      if (shadowFailed) return false;
      try {
        if ((r.device?.caps.maxTextureSize ?? 2048) < 2048) return false;
      } catch {
        // the device is not there yet: the map counts as possible
      }
      return r.shadowMapAvailable();
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    onRecommendation(recommendation) {
      live = recommendation;
      if (!noticed) {
        noticed = true;
        const suggested = TIER_NAME[recommendation.suggested];
        adviseLine(
          ctx,
          `Your device has trouble keeping up. You can lower the graphics quality in Options > Advanced (suggested: ${suggested}).`,
        );
        ctx.log.info(
          'render',
          `tier recommendation (${recommendation.reason}): the ${recommendation.from} tier is too heavy for this device, ${suggested} is advised` +
            (recommendation.samples > 0
              ? ` (frame time p95 ${recommendation.p95Ms.toFixed(1)} ms over ${String(recommendation.samples)} frames)`
              : ''),
        );
      }
      notify();
    },

    pollOverload(nowMs) {
      const r = renderer;
      if (!r || nowMs - lastPoll < 1000) return;
      lastPoll = nowMs;
      if (latchedEarly || overloadReported) return;
      // the getter builds an object: once per second, never per frame
      if (!ctx.loop.stats.overloaded) return;
      if (!r.recommendWarm(nowMs)) {
        // the loop latches once and never resets: a latch from the loading phase (a hitch while loading, a tab restore) is not news
        latchedEarly = true;
        return;
      }
      overloadReported = true;
      r.reportOverload(nowMs);
    },

    dispose() {
      for (const off of offs.splice(0)) off();
      listeners.clear();
      renderer = null;
      services.delete(ctx);
    },
  };
  return service;
}

export type { QualityTier };
