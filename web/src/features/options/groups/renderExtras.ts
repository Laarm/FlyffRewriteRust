// The render rows that need the renderer (task render-tiers, WP-REND-35; Plan/41 section 23.3, ruling R1 of the B10 README): the
// recommendation of the device and the button that takes it. They plug into the shipped group `advanced.render` of ui-options:
//
//   * `advanced.render.recommendation` (the `text` row ui-options reserved, empty until this fills it): "Recommended for this device:
//     Medium" from the device heuristic, "Your device is struggling: try Low" once the frame-time / VRAM / overload advice fired;
//   * `advanced.render.useRecommended` (a button added through `registry.extend`): takes the recommended tier in ONE write of the whole
//     `render` section; hidden when there is no recommendation or it is the tier that runs.
//
// The tier rule itself (`selectTier` / `settleTier`) lives in `render/quality.ts` and is reached through `tierRule.ts`; the shadow-map
// radios are enabled by `shadowMapsEnabled` of `video.ts`. The rows are re-read when the window opens and on every registry change: a
// recommendation that arrives while the window is open shows at the next re-read (no live refresh API).

import { renderQualityOf, type RenderQuality } from '../../../app/renderQuality';
import type { ClientContext } from '../../../app/context';
import { type OptionControl, optionsRegistryOf, type TextControl } from '../registry';
import { T } from '../texts';

const TIER_NAME: Record<'low' | 'medium' | 'high', string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

/** The text of the recommendation row; empty while there is no recommendation (before the renderer exists). */
export function recommendationText(quality: RenderQuality): string {
  const live = quality.liveRecommendation();
  if (live !== null) return `Your device is struggling: try ${TIER_NAME[live.suggested]}`;
  const device = quality.deviceRecommendation();
  return device !== null ? `Recommended for this device: ${TIER_NAME[device.tier]}` : '';
}

/** The button "Use the recommended tier" (control id `advanced.render.useRecommended`). */
export function recommendedButton(): OptionControl {
  return {
    kind: 'button',
    id: 'advanced.render.useRecommended',
    label: T('Use the recommended tier'),
    run: (env) => {
      renderQualityOf(env.ctx).applyRecommended();
    },
    visible: (env) => {
      const quality = renderQualityOf(env.ctx);
      const tier = quality.recommendedTier();
      return tier !== null && tier !== quality.options().tier;
    },
    persist: 'none',
    apply: 'live',
  };
}

/**
 * Fills the reserved text row and adds the button. Call it AFTER the line that registers the shipped groups (`extend` of an unknown
 * group throws). Returns the function that takes both back.
 */
export function registerRenderExtras(ctx: ClientContext): () => void {
  const registry = optionsRegistryOf(ctx);
  const removeButton = registry.extend('advanced.render', [recommendedButton()]);
  // the reserved row: ui-options declares it with an empty text; the recommendation is what this task puts in it
  const row = registry.control('advanced.render.recommendation');
  let restore: (() => void) | null = null;
  if (row?.kind === 'text') {
    const text: TextControl = row;
    // the original text function is put back by the unregister function (a method read, called through `text` again, so `this` is right)
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const before = text.text;
    text.text = (env) => recommendationText(renderQualityOf(env.ctx));
    restore = () => {
      text.text = before;
    };
  }
  return () => {
    removeButton();
    restore?.();
  };
}
