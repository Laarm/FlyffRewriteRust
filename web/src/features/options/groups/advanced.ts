// The Advanced page groups (task ui-options): the web-only options of PL-125 / PL-138 / PL-166 that V15's two tabs have no room for.
// `advanced.render` (the tier rule lives in `tierRule.ts`), `advanced.audio`, `advanced.input` (fullscreen, keyboard lock, FPS, the keys the
// browser keeps) and the empty `advanced.tools` (`ui-help-gm` adds the font-editor button). `render-tiers`, `audio-options` and `ui-help-gm`
// extend these groups through `registry.extend`.

import { fullscreenOf } from '../../../input/fullscreen';
import { nonCapturableKeysText } from '../../../input/helpText';
import type { OptionGroup, OptionSource } from '../registry';
import { chooseTier } from '../tierRule';
import { forceOptions } from '../schema';
import { fullscreenSource, numPath, pathSource } from '../sources';
import { OPT, T } from '../texts';
import { APP, bind, linearSlider, pathCheck, triRadios } from './build';
import type { QualityTier } from '../../../render/quality';

const devicePixelRatioNow = (): number => {
  const v = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1;
};

const TIERS: readonly QualityTier[] = ['low', 'medium', 'high', 'custom'];

/** `render.tier`: choosing a named tier writes the preset's quality keys with the tier in ONE store write. */
function tierSource(): OptionSource<string> {
  const base = pathSource<string>('render.tier', (v) =>
    typeof v === 'string' && TIERS.includes(v as QualityTier) ? v : 'medium',
  );
  return {
    ...base,
    set: (env, v) => {
      const state = env.store.getState();
      env.store.setState(
        forceOptions({
          ...state,
          render: chooseTier(state.render, v as QualityTier, devicePixelRatioNow()),
        }),
      );
    },
  };
}

export function advancedGroups(): OptionGroup[] {
  return [
    {
      id: 'advanced.render',
      tab: 'advanced',
      order: 10,
      title: T(OPT.render),
      controls: [
        {
          kind: 'choice',
          id: 'render.tier',
          label: T(OPT.tier),
          source: tierSource(),
          choices: [
            { value: 'low', label: T('Low') },
            { value: 'medium', label: T('Medium') },
            { value: 'high', label: T('High') },
            { value: 'custom', label: T(OPT.custom) },
          ],
          style: 'radios',
          default: 'medium',
          persist: 'options',
          apply: 'live',
        },
        triRadios({
          id: 'render.textureQuality',
          path: 'render.textureQuality',
          fallback: 1,
          label: OPT.textureQuality,
          binds: [],
        }),
        {
          kind: 'choice',
          id: 'render.dprCap',
          label: T(OPT.dprCap),
          source: numPath('render.dprCap', 2),
          choices: [1, 1.5, 2, 3].map((v) => ({ value: v, label: T(`${String(v)}x`) })),
          style: 'radios',
          default: 2,
          persist: 'options',
          apply: 'live',
        },
        {
          kind: 'choice',
          id: 'render.msaa',
          label: T(OPT.msaa),
          source: numPath('render.msaa', 0),
          choices: [
            { value: 0, label: T(OPT.off) },
            { value: 4, label: T(OPT.msaa4) },
          ],
          style: 'radios',
          default: 0,
          persist: 'options',
          apply: 'live',
        },
        {
          kind: 'choice',
          id: 'render.anisotropy',
          label: T(OPT.anisotropy),
          source: numPath('render.anisotropy', 1),
          choices: [
            { value: 1, label: T(OPT.off) },
            { value: 4, label: T(OPT.msaa4) },
          ],
          style: 'radios',
          default: 1,
          persist: 'options',
          apply: 'live',
        },
        // ---- render-tiers (WP-REND-35): the two tooltips (the rows are the shipped ones)
        pathCheck({
          path: 'render.fullMips',
          fallback: false,
          label: OPT.fullMips,
          tooltip: 'Applies to textures loaded from now on.',
        }),
        pathCheck({
          path: 'render.poseLod',
          fallback: false,
          label: OPT.poseLod,
          tooltip: 'Distant characters animate every second frame.',
        }),
        pathCheck({
          path: 'render.renderInterpolation',
          fallback: true,
          label: OPT.interpolation,
        }),
        // reserved for `render-tiers` (the recommendation of the device); empty until it fills the row
        {
          kind: 'text',
          id: 'advanced.render.recommendation',
          label: T(OPT.recommendation),
          text: () => '',
          persist: 'none',
          apply: 'live',
        },
      ],
    },
    {
      id: 'advanced.audio',
      tab: 'advanced',
      order: 20,
      title: T(OPT.audio),
      controls: [
        linearSlider({
          id: 'audio.masterStep',
          path: 'audio.masterStep',
          fallback: 10,
          label: OPT.master,
          steps: 10,
          from: 0,
          by: 1,
        }),
        // 0..2000 ms in 250 ms steps (the range of `normalizeAudioOptions`)
        linearSlider({
          id: 'audio.bgmCrossfadeMs',
          path: 'audio.bgmCrossfadeMs',
          fallback: 0,
          label: OPT.crossfade,
          steps: 8,
          from: 0,
          by: 250,
        }),
        {
          // an on / off radio pair in the sound tab page of the original (694), a check here
          ...pathCheck({
            path: 'audio.voice',
            fallback: true,
            label: OPT.voice,
            binds: [bind(APP.SOUND, 'WIDC_VOICEON', 'WIDC_VOICEOFF')],
          }),
        },
        pathCheck({
          path: 'audio.sfxInBackground',
          fallback: false,
          label: OPT.sfxBackground,
        }),
        pathCheck({
          path: 'audio.bgmInBackground',
          fallback: true,
          label: OPT.bgmBackground,
        }),
        pathCheck({ path: 'audio.bgmAliasFix', fallback: false, label: OPT.aliasFix }),
      ],
    },
    {
      id: 'advanced.input',
      tab: 'advanced',
      order: 30,
      title: T(OPT.input),
      controls: [
        {
          kind: 'check',
          id: 'advanced.input.fullscreen',
          label: T(OPT.fullscreen),
          source: fullscreenSource(),
          enabled: (env) => fullscreenOf(env.ctx)?.supported() ?? false,
          default: false,
          persist: 'none',
          apply: 'live',
        },
        {
          ...pathCheck({
            path: 'input.keyboardLock',
            fallback: false,
            label: OPT.keyboardLock,
          }),
          // the Keyboard Lock API exists in Chromium on a secure origin only
          visible: (env) => fullscreenOf(env.ctx)?.lockSupported() ?? false,
        },
        pathCheck({ path: 'input.showFps', fallback: false, label: OPT.showFps }),
        {
          kind: 'text',
          id: 'advanced.input.keys',
          label: T(OPT.keys),
          text: () => nonCapturableKeysText(),
          persist: 'none',
          apply: 'live',
        },
      ],
    },
    // `ui-help-gm` adds the font-editor button (visible for a game master or while the Font Edit buff runs)
    { id: 'advanced.tools', tab: 'advanced', order: 40, title: T(OPT.tools), controls: [] },
  ];
}
