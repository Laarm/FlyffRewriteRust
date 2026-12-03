// The game groups of the options window (task ui-options, `APP_OPTEX_GAME12`, `WndOptionGame.cpp:53-470`; Plan/45 §27.1): `game.privacy`
// (five radio pairs, server-held), `game.pvp` (accept PvP, allow inspection, server-held), `game.combat`, `game.sound`, `game.help` and
// `game.interface` (the UI scale combo placed by code).

import type { OptionGroup, OptionSource } from '../registry';
import { boolPath, inspectionSource, numPath, privacySource, pvpSource } from '../sources';
import { setOptionByPath } from '../store';
import { OPT, T } from '../texts';
import { APP, bind, linearSlider, pathCheck, serverPair } from './build';

/** "Translucency": the window alpha is two-valued (128 / 255); a stored value below 255 shows checked and is replaced only by a click. */
function translucencySource(): OptionSource<boolean> {
  return {
    path: 'ui.windowAlpha',
    get: (env) => env.store.getState().ui.windowAlpha < 255,
    set: (env, v) => {
      setOptionByPath(env.store, 'ui.windowAlpha', v ? 128 : 255);
    },
    fromRaw: (raw) => typeof raw === 'number' && raw < 255,
  };
}

/** The UI scale choices: automatic, then 0.6 .. 2.0. */
export const UI_SCALE_CHOICES: readonly number[] = [0, 0.6, 0.75, 0.9, 1.0, 1.25, 1.5, 1.75, 2.0];

export function gameGroups(): OptionGroup[] {
  const g = (...w: string[]) => [bind(APP.GAME12, ...w)];
  return [
    {
      id: 'game.privacy',
      tab: 'game',
      order: 10,
      title: T(OPT.privacy),
      controls: [
        serverPair({
          id: 'game.privacy.trade',
          label: T(OPT.trade),
          source: privacySource('trade'),
          binds: g('WIDC_RADIO1', 'WIDC_RADIO2'),
        }),
        serverPair({
          id: 'game.privacy.whisper',
          label: T(OPT.whisper),
          source: privacySource('whisper'),
          binds: g('WIDC_RADIO3', 'WIDC_RADIO4'),
        }),
        serverPair({
          id: 'game.privacy.party',
          label: T(OPT.party),
          source: privacySource('party'),
          binds: g('WIDC_RADIO5', 'WIDC_RADIO6'),
        }),
        serverPair({
          id: 'game.privacy.messenger',
          label: T(OPT.messenger),
          source: privacySource('messenger'),
          binds: g('WIDC_MESSENGER_ON', 'WIDC_MESSENGER_OFF'),
          on: 'Approve',
          off: 'Disapprove',
        }),
        serverPair({
          id: 'game.privacy.login',
          label: T(OPT.login),
          source: privacySource('messengerJoin'),
          binds: g('WIDC_RADIO7', 'WIDC_RADIO8'),
          on: OPT.on,
          off: OPT.off,
        }),
      ],
    },
    {
      id: 'game.pvp',
      tab: 'game',
      order: 20,
      title: T(OPT.pvp),
      controls: [
        serverPair({
          id: 'game.pvp.accept',
          label: T(OPT.pvpAccept),
          source: pvpSource(),
          binds: g('WIDC_ACCEPTPVP_ON', 'WIDC_ACCEPTPVP_OFF'),
          on: OPT.on,
          off: OPT.off,
        }),
        serverPair({
          id: 'game.pvp.inspection',
          label: T(OPT.inspection),
          source: inspectionSource(),
          binds: g('WIDC_RADIO12', 'WIDC_RADIO13'),
          on: 'Approve',
          off: OPT.refuse,
        }),
      ],
    },
    {
      id: 'game.combat',
      tab: 'game',
      order: 30,
      title: T(OPT.combat),
      controls: [
        {
          kind: 'choice',
          id: 'input.autoAttack',
          label: T(OPT.autoAttack),
          source: boolPath('input.autoAttack', true),
          choices: [
            { value: true, label: T(OPT.on) },
            { value: false, label: T(OPT.off) },
          ],
          style: 'radios',
          binds: g('WIDC_RADIO14', 'WIDC_RADIO15'),
          default: true,
          persist: 'options',
          apply: 'live',
        },
      ],
    },
    {
      id: 'game.sound',
      tab: 'game',
      order: 40,
      title: T(OPT.sound),
      controls: [
        // the V15 sound sliders live on the GAME page; the standalone sound page (694) swaps their order
        linearSlider({
          id: 'audio.bgmStep',
          path: 'audio.bgmStep',
          fallback: 5,
          label: OPT.bgm,
          steps: 10,
          from: 0,
          by: 1,
          binds: [bind(APP.GAME12, 'WIDC_CUSTOM1'), bind(APP.SOUND, 'WIDC_CUSTOM2')],
        }),
        linearSlider({
          id: 'audio.sfxStep',
          path: 'audio.sfxStep',
          fallback: 10,
          label: OPT.sfx,
          steps: 10,
          from: 0,
          by: 1,
          binds: [bind(APP.GAME12, 'WIDC_CUSTOM2'), bind(APP.SOUND, 'WIDC_CUSTOM1')],
        }),
        pathCheck({
          path: 'audio.battleBgm',
          fallback: false,
          label: OPT.battleBgm,
          binds: g('WIDC_CHECK_BATTLE_BGM'),
        }),
      ],
    },
    {
      id: 'game.help',
      tab: 'game',
      order: 50,
      title: T(OPT.help),
      controls: [
        pathCheck({
          path: 'ui.instantHelp',
          fallback: true,
          label: OPT.instantHelp,
          binds: [bind(APP.GAME12, 'WIDC_CHECK1'), bind(APP.ETC, 'WIDC_CHECK2')],
        }),
        {
          kind: 'check',
          id: 'ui.windowAlpha',
          label: T(OPT.translucency),
          source: translucencySource(),
          binds: [
            bind(APP.GAME12, 'WIDC_CHECK3'),
            bind(APP.ETC, 'WIDC_CHECK1'),
            bind(APP.WINDOW, 'WIDC_CHECK'),
          ],
          default: 255,
          persist: 'options',
          apply: 'live',
        },
      ],
    },
    {
      id: 'game.interface',
      tab: 'game',
      order: 60,
      title: T(OPT.interface),
      controls: [
        {
          kind: 'choice',
          id: 'ui.uiScale',
          label: T(OPT.uiScale),
          source: numPath('ui.uiScale', 0),
          choices: UI_SCALE_CHOICES.map((v) => ({
            value: v,
            label: T(v === 0 ? OPT.auto : `${String(Math.round(v * 100))} %`),
          })),
          style: 'combo',
          // the label sits at (240, 310) of the game page, the combo at (340, 308), 130 px wide
          slot: { tab: 'game', x: 340, y: 308, w: 130 },
          default: 0,
          persist: 'options',
          apply: 'live',
        },
      ],
    },
  ];
}
