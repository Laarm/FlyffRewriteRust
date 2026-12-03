// Small constructors of the shipped option controls (task ui-options): they keep the group files readable and put the repeated shape
// (a boolean path, a 0|1|2 radio set, a slider over a path) in one place.

import type {
  CheckControl,
  ChoiceControl,
  ChoiceOption,
  LayoutBind,
  OptionSource,
  OptionsEnv,
  SliderControl,
  TextRef,
} from '../registry';
import { boolPath, numPath } from '../sources';
import { OPT, T } from '../texts';

/** The `APP_` names of the layouts that carry bound controls. */
export const APP = {
  AV12: 'APP_OPTEX_AV12',
  GAME12: 'APP_OPTEX_GAME12',
  ETC: 'APP_OPTEX_ETC',
  SOUND: 'APP_OPTEX_SOUND',
  WINDOW: 'APP_OPTION_WINDOW',
  OPT_SOUND: 'APP_OPTION_SOUND',
} as const;

export const bind = (app: string, ...widc: string[]): LayoutBind => ({ app, widc });

/** High / Middle / Low as the values 0 / 1 / 2 (the original's texture, view, detail and shadow rows). */
export function triChoices(
  enabled?: (env: OptionsEnv) => boolean,
  only?: readonly number[],
): ChoiceOption<number>[] {
  const labels = [OPT.high, OPT.middle, OPT.low];
  return labels.map((l, i) => ({
    value: i,
    label: T(l),
    ...(enabled && (only === undefined || only.includes(i)) ? { enabled } : {}),
  }));
}

/** A radio set over a 0|1|2 path (id = the path unless `id` names it). */
export function triRadios(o: {
  id: string;
  path: string;
  fallback: 0 | 1 | 2;
  label: string;
  binds: LayoutBind[];
  enabledFor?: (env: OptionsEnv) => boolean;
  enabledOnly?: readonly number[];
  style?: 'radios' | 'combo';
}): ChoiceControl<number> {
  return {
    kind: 'choice',
    id: o.id,
    label: T(o.label),
    source: numPath(o.path, o.fallback),
    choices: triChoices(o.enabledFor, o.enabledOnly),
    style: o.style ?? 'radios',
    binds: o.binds,
    default: o.fallback,
    persist: 'options',
    apply: 'live',
  };
}

/** A check over a boolean path; `bindList` names the layout controls. */
export function pathCheck(o: {
  path: string;
  fallback: boolean;
  label: string;
  tooltip?: string;
  binds?: LayoutBind[];
  invert?: boolean;
  visible?: (env: OptionsEnv) => boolean;
  id?: string;
}): CheckControl {
  return {
    kind: 'check',
    id: o.id ?? o.path,
    label: T(o.label),
    ...(o.tooltip === undefined ? {} : { tooltip: T(o.tooltip) }),
    source: boolPath(o.path, o.fallback),
    ...(o.invert === true ? { invert: true } : {}),
    ...(o.binds ? { binds: o.binds } : {}),
    ...(o.visible ? { visible: o.visible } : {}),
    default: o.fallback,
    persist: 'options',
    apply: 'live',
  };
}

/** A two-choice radio pair over a server-held boolean (the first choice is the "agree" value `true`). */
export function serverPair(o: {
  id: string;
  label: TextRef;
  source: OptionSource<boolean>;
  binds: LayoutBind[];
  on?: string;
  off?: string;
}): ChoiceControl<boolean> {
  return {
    kind: 'choice',
    id: o.id,
    label: o.label,
    source: o.source,
    choices: [
      { value: true, label: T(o.on ?? OPT.allow) },
      { value: false, label: T(o.off ?? OPT.refuse) },
    ],
    style: 'radios',
    binds: o.binds,
    persist: 'server',
    apply: 'live',
  };
}

/** A slider over a number path whose steps map linearly: `value = from + step * by`. */
export function linearSlider(o: {
  id: string;
  path: string;
  fallback: number;
  label: string;
  steps: number;
  from: number;
  by: number;
  /** The value is `step / divisor` instead of `from + step * by` (no float drift: `7 / 5` is 1.4, `7 * 0.2` is not). */
  divisor?: number;
  binds?: LayoutBind[];
  source?: OptionSource<number>;
  floorValue?: number;
}): SliderControl {
  const lo = o.floorValue;
  const div = o.divisor;
  return {
    kind: 'slider',
    id: o.id,
    label: T(o.label),
    source: o.source ?? numPath(o.path, o.fallback),
    steps: o.steps,
    toValue: (step) => {
      const v = div === undefined ? o.from + step * o.by : step / div;
      return lo === undefined ? v : Math.max(lo, v);
    },
    toStep: (v) => (div === undefined ? Math.round((v - o.from) / o.by) : Math.round(v * div)),
    ...(o.binds ? { binds: o.binds } : {}),
    default: o.fallback,
    persist: 'options',
    apply: 'live',
  };
}
