// The projection of the registry to the rows of the option windows (task ui-options, section A rule 3): `ui.optionWindows` shows plain
// `OptionRowView`s and sends back a value per row (check: boolean, choice: the index, slider: the step, button: true). The projection is
// computed again whenever a window opens and on every registry change, and may be stale in between for values read outside the options
// (accepted, no live refresh API).

import type { OptionRowView, OptionsPorts } from '../../ui/windows/options/ports';
import {
  type OptionControl,
  type OptionGroup,
  type OptionsRegistry,
  textOf,
  type OptionTab,
} from './registry';

const TABS: readonly OptionTab[] = ['video', 'game', 'advanced'];

/** `fn()`, or `fallback` when a callback of a control throws (a control never breaks the projection). */
function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

const jsonEq = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** The index of the choice that holds `raw`: the exact one, else (numbers only) the nearest; `-1` for none. */
export function choiceIndex(values: readonly unknown[], raw: unknown): number {
  const exact = values.findIndex((v) => jsonEq(v, raw));
  if (exact >= 0) return exact;
  if (
    typeof raw !== 'number' ||
    !Number.isFinite(raw) ||
    !values.every((v) => typeof v === 'number')
  )
    return -1;
  let best = -1;
  let bestDistance = Infinity;
  values.forEach((v, i) => {
    const d = Math.abs(v - raw);
    if (d < bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}

/** The step a slider shows for the stored value: the nearest, clamped (a value off the table stays stored until the player drags). */
export function sliderStep(steps: number, toStep: (v: number) => number, raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(steps, Math.max(0, Math.round(toStep(raw))));
}

function rowOf(
  registry: OptionsRegistry,
  g: OptionGroup,
  groupVisible: boolean,
  c: OptionControl,
): OptionRowView {
  const env = registry.env;
  const raw = registry.get(c.id);
  let value: OptionRowView['value'] = null;
  let choices: OptionRowView['choices'] = [];
  let steps = 0;
  let style: OptionRowView['style'] = 'radios';
  switch (c.kind) {
    case 'check':
      value = raw === true;
      break;
    case 'choice': {
      value = choiceIndex(
        c.choices.map((o) => o.value),
        raw,
      );
      style = c.style;
      choices = c.choices.map((o) => ({
        label: textOf(env, o.label),
        enabled: attempt(() => (o.enabled ? o.enabled(env) : true), false),
      }));
      break;
    }
    case 'slider':
      steps = c.steps;
      value = sliderStep(c.steps, (v) => c.toStep(v), raw);
      break;
    case 'text':
      value = typeof raw === 'string' ? raw : '';
      break;
    case 'button':
      value = null;
      break;
  }
  return {
    id: c.id,
    kind: c.kind,
    tab: g.tab,
    group: g.id,
    groupTitle: textOf(env, g.title),
    standalone: g.standalone === true,
    label: textOf(env, c.label),
    tooltip: c.tooltip ? textOf(env, c.tooltip) : '',
    binds: c.binds ?? [],
    slot: c.slot ?? null,
    value,
    enabled: registry.isControlEnabled(c),
    visible: groupVisible && registry.isControlVisible(c),
    choices,
    steps,
    style,
    apply: c.apply,
  };
}

/** Every row of the registry: the tabs in order, the groups by (order, registration), the controls as registered. */
export function projectRows(registry: OptionsRegistry): OptionRowView[] {
  const out: OptionRowView[] = [];
  for (const tab of TABS) {
    for (const g of registry.groups(tab)) {
      const groupVisible = attempt(() => (g.visible ? g.visible(registry.env) : true), false);
      for (const c of g.controls) out.push(rowOf(registry, g, groupVisible, c));
    }
  }
  return out;
}

/** The value `registry.set` takes for what a window sends (`null` for a value that names nothing). */
export function windowValue(
  c: OptionControl,
  value: boolean | number | string,
): { ok: true; value: unknown } | { ok: false } {
  switch (c.kind) {
    case 'check':
      return typeof value === 'boolean' ? { ok: true, value } : { ok: false };
    case 'choice': {
      const choice = typeof value === 'number' ? c.choices[value] : undefined;
      return choice ? { ok: true, value: choice.value } : { ok: false };
    }
    case 'slider':
      return typeof value === 'number' ? { ok: true, value: c.toValue(value) } : { ok: false };
    case 'button':
      return { ok: true, value: true };
    case 'text':
      return { ok: false };
  }
}

/** The ports of `ui.optionWindows` over a registry. `after(c)` runs after a successful change (the restart notice). */
export function registryPorts(
  registry: OptionsRegistry,
  text: (tid: number) => string,
  characterName: () => string,
  after: (c: OptionControl) => void,
): OptionsPorts {
  return {
    rows: () => projectRows(registry),
    subscribe: (fn) => {
      const a = registry.onChange(fn);
      const b = registry.onVersion(fn);
      return () => {
        a();
        b();
      };
    },
    set: (id, value) => {
      const c = registry.control(id);
      if (!c) return;
      const v = windowValue(c, value);
      if (!v.ok) return;
      if (registry.set(id, v.value)) after(c);
    },
    text,
    characterName,
  };
}
