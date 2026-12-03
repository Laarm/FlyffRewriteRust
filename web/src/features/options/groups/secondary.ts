// The controls of the secondary option windows (task ui-options, WP-UI-65): the session-only window-effect radios of `APP_OPTION_WINDOW`
// (163; V15 stored `m_nWindowEffect` and nothing ever read it, KEEP, not persisted) and the forced-value rows of the unreachable tab pages
// `APP_OPTEX_ETC` (416) and `APP_OPTEX_SOUND` (694): every forced option is shown disabled in its forced state (`HwOption.cpp:1109-1121`:
// slang 0, chat command 0, interface 1, roll effect off, mouse speed 1). The group is `standalone`: its rows never flow on the Advanced page.

import type { OptionGroup } from '../registry';
import { forcedSource, memorySource, pathSource } from '../sources';
import { OPT, T } from '../texts';
import { APP, bind } from './build';

const never = (): boolean => false;

const forcedRadios = (id: string, label: string, widc: string[], index: number, texts: string[]) =>
  ({
    kind: 'choice',
    id,
    label: T(label),
    source: forcedSource(index),
    choices: texts.map((t, i) => ({ value: i, label: T(t) })),
    style: 'radios',
    binds: [bind(APP.ETC, ...widc)],
    enabled: never,
    default: index,
    persist: 'none',
    apply: 'live',
  }) as const;

export function secondaryGroups(): OptionGroup[] {
  return [
    {
      id: 'secondary.window',
      tab: 'advanced',
      order: 90,
      standalone: true,
      title: T(OPT.secondary),
      controls: [
        {
          kind: 'choice',
          id: 'secondary.window.effect',
          label: T(OPT.windowEffect),
          source: memorySource(0),
          choices: [
            { value: 0, label: T(OPT.windowEffectNormal) },
            { value: 1, label: T(OPT.windowEffectTransparent) },
            { value: 2, label: T(OPT.windowEffectRect) },
          ],
          style: 'radios',
          binds: [bind(APP.WINDOW, 'WIDC_RADIO1', 'WIDC_RADIO2', 'WIDC_RADIO3')],
          default: 0,
          persist: 'none',
          apply: 'live',
        },
        forcedRadios('secondary.etc.slang', 'Dealing Slang', ['WIDC_RADIO1', 'WIDC_RADIO2'], 0, [
          'Change Slang',
          'Hide Slang',
        ]),
        forcedRadios(
          'secondary.etc.command',
          'Command',
          ['WIDC_RADIO3', 'WIDC_RADIO4', 'WIDC_RADIO5', 'WIDC_RADIO6'],
          0,
          ['Korean Command', 'Short Korean Command', 'English Command', 'Short English Command'],
        ),
        forcedRadios('secondary.etc.interface', 'Interface', ['WIDC_RADIO7', 'WIDC_RADIO8'], 1, [
          'Ver. 1.o(Old)',
          'Ver. 2.0(New)',
        ]),
        {
          kind: 'check',
          id: 'secondary.etc.roll',
          label: T('Flying Effect'),
          source: forcedSource(false),
          binds: [bind(APP.ETC, 'WIDC_CHECK3')],
          enabled: never,
          default: false,
          persist: 'none',
          apply: 'live',
        },
        {
          // mouse speed is forced to 1 at load ("Middle"): the radios of the sound tab page show it disabled
          kind: 'choice',
          id: 'input.mouseSpeed',
          label: T(OPT.mouseSpeed),
          source: pathSource<number>('input.mouseSpeed', (v) =>
            v === 0 || v === 1 || v === 2 ? v : 1,
          ),
          choices: [
            { value: 0, label: T(OPT.high) },
            { value: 1, label: T(OPT.middle) },
            { value: 2, label: T(OPT.low) },
          ],
          style: 'radios',
          binds: [bind(APP.SOUND, 'WIDC_MSHIGH', 'WIDC_MSMID', 'WIDC_MSLOW')],
          enabled: never,
          default: 1,
          persist: 'options',
          apply: 'live',
        },
      ],
    },
  ];
}
