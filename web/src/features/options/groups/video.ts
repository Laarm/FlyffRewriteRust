// The video groups of the options window (task ui-options, `APP_OPTEX_AV12`, `WndOption.cpp:751-931`, `1139-1395`; Plan/45 §27.1):
// `video.detail` (the four detail radios), `video.display` (the checks), `video.ramp` (gamma, brightness, shade) and `video.effects`.

import { renderQualityOf } from '../../../app/renderQuality';
import { fullscreenOf } from '../../../input/fullscreen';
import type { OptionGroup, OptionSource, OptionsEnv } from '../registry';
import { fullscreenSource, maskSource } from '../sources';
import { setOptionByPath } from '../store';
import { OPT, T } from '../texts';
import { APP, bind, linearSlider, pathCheck, triRadios } from './build';

/**
 * The shadow-map radios (High, Middle) are enabled when the device can draw shadow maps (`renderQualityOf(ctx).shadowMapAvailable()`:
 * the renderer could create the map and the device has the texture size for it); choice 2 (blob) is always enabled. V15 disabled all
 * three radios on a device with two or fewer texture stages (`WndOption.cpp:780-791`); the web keeps the blob radio selectable.
 */
export function shadowMapsEnabled(env: OptionsEnv): boolean {
  return renderQualityOf(env.ctx).shadowMapAvailable();
}

/** `render.sfxRenderOff` as the BG-effect slider reads it: step 1 = the effects are on (`sfxRenderOff` false). */
function sfxRenderOffSource(): OptionSource<number> {
  return {
    path: 'render.sfxRenderOff',
    get: (env) => (env.store.getState().render.sfxRenderOff ? 0 : 1),
    // a number is the slider value (0 = off), a boolean is the path value (reset writes the schema default)
    set: (env, v: number | boolean) => {
      setOptionByPath(env.store, 'render.sfxRenderOff', typeof v === 'boolean' ? v : v === 0);
    },
    fromRaw: (raw) => (raw === true ? 0 : 1),
  };
}

export function videoGroups(): OptionGroup[] {
  const av = (...w: string[]) => [bind(APP.AV12, ...w)];
  return [
    {
      id: 'video.detail',
      tab: 'video',
      order: 10,
      title: T(OPT.detail),
      controls: [
        triRadios({
          id: 'video.terrain',
          path: 'render.terrainView',
          fallback: 1,
          label: OPT.terrain,
          binds: av('WIDC_TERRAIN_LOD_HIGH', 'WIDC_TERRAIN_LOD_MID', 'WIDC_TERRAIN_LOD_LOW'),
        }),
        triRadios({
          id: 'video.objectDistant',
          path: 'render.objectDistant',
          fallback: 1,
          label: OPT.objectDistant,
          binds: av(
            'WIDC_OBJECT_DISTANT_HIGH',
            'WIDC_OBJECT_DISTANT_MID',
            'WIDC_OBJECT_DISTANT_LOW',
          ),
        }),
        triRadios({
          id: 'video.objectDetail',
          path: 'render.objectDetail',
          fallback: 1,
          label: OPT.objectDetail,
          binds: av('WIDC_OBJECT_LOD_HIGH', 'WIDC_OBJECT_LOD_MID', 'WIDC_OBJECT_LOD_LOW'),
        }),
        triRadios({
          id: 'video.shadow',
          path: 'render.shadow',
          fallback: 2,
          label: OPT.shadow,
          binds: av('WIDC_SHADOW_HIGH', 'WIDC_SHADOW_MID', 'WIDC_SHADOW_LOW'),
          enabledFor: shadowMapsEnabled,
          enabledOnly: [0, 1],
        }),
      ],
    },
    {
      id: 'video.display',
      tab: 'video',
      order: 20,
      title: T(OPT.display),
      controls: [
        pathCheck({
          path: 'game.damageRender',
          fallback: false,
          label: OPT.damage,
          binds: av('WIDC_CHECK2'),
        }),
        pathCheck({
          path: 'render.nameSelf',
          fallback: true,
          label: OPT.nameSelf,
          binds: av('WIDC_CHECK6'),
        }),
        pathCheck({
          path: 'render.nameOthers',
          fallback: true,
          label: OPT.nameOthers,
          binds: av('WIDC_CHECK7'),
        }),
        pathCheck({
          path: 'render.nameMonsters',
          fallback: true,
          label: OPT.nameMonsters,
          binds: av('WIDC_CHECK8'),
        }),
        pathCheck({
          path: 'render.weatherEffect',
          fallback: false,
          label: OPT.weather,
          binds: av('WIDC_CHECK3'),
        }),
        {
          kind: 'check',
          id: 'video.display.windowMode',
          label: T(OPT.windowMode),
          // checked = NOT fullscreen; a click toggles fullscreen inside the click handler
          source: fullscreenSource(),
          invert: true,
          binds: av('WIDC_CHECK4'),
          enabled: (env) => fullscreenOf(env.ctx)?.supported() ?? false,
          default: false,
          persist: 'none',
          apply: 'live',
        },
        pathCheck({
          path: 'input.zoomLimit',
          fallback: true,
          label: OPT.expandCamera,
          binds: [bind(APP.AV12, 'WIDC_CHECK1'), bind(APP.ETC, 'WIDC_CHECK5')],
          invert: true,
        }),
        {
          kind: 'check',
          id: 'video.display.viewMask',
          label: T(OPT.viewMask),
          source: maskSource(),
          binds: av('WIDC_VIEWMASK'),
          persist: 'server',
          apply: 'live',
        },
        pathCheck({
          path: 'input.cameraLock',
          fallback: true,
          label: OPT.cameraFix,
          binds: [bind(APP.AV12, 'WIDC_CHECK5'), bind(APP.ETC, 'WIDC_CHECK4')],
        }),
        pathCheck({
          path: 'render.hidePets',
          fallback: false,
          label: OPT.hidePets,
          tooltip: OPT.hidePetsTip,
          binds: av('WIDC_CHECK24'),
          visible: (env) => env.features.features.hide_pets,
        }),
        pathCheck({
          path: 'input.offTarget',
          fallback: false,
          label: OPT.offTarget,
          tooltip: OPT.offTargetTip,
          binds: av('WIDC_CHECK25'),
          visible: (env) => env.features.features.hide_pets,
        }),
        pathCheck({
          path: 'game.ignoreNpcDialogue',
          fallback: false,
          label: OPT.ignoreNpc,
          tooltip: OPT.ignoreNpcTip,
          binds: av('WIDC_CHECK_IDIALOG'),
          // `__IGNORE_NPC_DIALOGUE`: without the key the option does not exist (D-024; the gate is `effectiveIgnoreNpcDialogue`)
          visible: (env) => env.features.features.ignore_npc_dialogue,
        }),
      ],
    },
    {
      id: 'video.ramp',
      tab: 'video',
      order: 30,
      title: T(OPT.ramp),
      controls: [
        // `step / 5`; FIX: step 0 stores 0.2 (the C++ stored 0.0 and divided by zero)
        linearSlider({
          id: 'render.gamma',
          path: 'render.gamma',
          fallback: 1,
          label: OPT.gamma,
          steps: 10,
          from: 0,
          by: 0.2,
          divisor: 5,
          floorValue: 0.2,
          binds: av('WIDC_CUSTOM1'),
        }),
        // the table -40, -30, ..., +60 (eleven entries, `WndOption.cpp:907-917`; the plan's "+50" is an off-by-one)
        linearSlider({
          id: 'render.bright',
          path: 'render.bright',
          fallback: 10,
          label: OPT.brightness,
          steps: 10,
          from: -40,
          by: 10,
          binds: av('WIDC_CUSTOM4'),
        }),
        linearSlider({
          id: 'render.contrast',
          path: 'render.contrast',
          fallback: 1,
          label: OPT.shade,
          steps: 10,
          from: 0,
          by: 0.2,
          divisor: 5,
          binds: av('WIDC_CUSTOM5'),
        }),
      ],
    },
    {
      id: 'video.effects',
      tab: 'video',
      order: 40,
      title: T(OPT.effects),
      controls: [
        linearSlider({
          id: 'render.sfxLevel',
          path: 'render.sfxLevel',
          fallback: 5,
          label: OPT.itemEffect,
          steps: 5,
          from: 0,
          by: 1,
          binds: av('WIDC_CUSTOM2'),
        }),
        {
          kind: 'slider',
          id: 'render.sfxRenderOff',
          label: T(OPT.bgEffect),
          source: sfxRenderOffSource(),
          steps: 1,
          toValue: (step) => step,
          toStep: (v) => v,
          binds: av('WIDC_CUSTOM3'),
          default: false,
          persist: 'options',
          apply: 'live',
        },
      ],
    },
  ];
}
