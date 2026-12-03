// The options REGISTRY (task ui-options, Plan/45 §27.1, WP-UI-64/65, WP-CFEAT-47): the one place that says which option exists,
// where its value lives, how a window shows it and what happens when it changes. It is the seam of the M8 option tasks:
// `audio-options`, `render-tiers` and `ui-help-gm` plug their controls into it (`registerOptionGroup`, `extend`).
//
// One registry per context, get-or-create (`optionsRegistryOf(ctx)`): no module order is required, any module may register a group
// whether or not `optionsModule` ran. Windows never import `features/`: `optionsModule` projects the registry into plain rows for
// `ui.optionWindows`.
//
// Values: `registry.get(id)` / `set(id, v)` speak the CONTROL's domain (a check: the checked state, after `invert`; a choice: the
// value of a choice; a slider: the value of the option, which `toStep` maps to a step); `default` and `OptionSource` speak the
// SOURCE's domain (what the options path holds). `persist: 'options'` controls read and write the options store through
// `pathSource` (every write passes `forceOptions` and the debounced `persistedStore`); `'server'` controls hold no local copy;
// `'none'` controls keep a session value (`memorySource`) or show a forced value (`forcedSource`).

import type { ClientContext } from '../../app/context';
import type { ClientFeatureConfig } from '../../gen/config/clientFeatures';
import { forceOptions, type OptionsV1 } from './schema';
import { defineOptionsStore, type OptionsStore } from './store';
import { settleTierKeys } from './tierRule';

/** A V15 text id, or a web-only English literal (`texts.ts`). */
export type TextRef = { readonly tid: number } | { readonly text: string };
/** The three tab pages of `APP_OPTIONEX`: video / audio, game and the web-only advanced page. */
export type OptionTab = 'video' | 'game' | 'advanced';

/** What a control's callbacks may read. */
export interface OptionsEnv {
  readonly ctx: ClientContext;
  readonly store: OptionsStore;
  readonly features: ClientFeatureConfig;
  text(tid: number): string;
  /** `selfStore.authority`, or `sessionStore.authority` while the self record is empty (the rule of `gmAuthority`). */
  authority(): number;
}

/** Where a value lives. `path` is set by `pathSource` (the options path a test compares with the schema defaults). */
export interface OptionSource<T> {
  readonly path?: string;
  /** Turns the raw value of `default` (what the options path holds) into the control's type; absent = the same. */
  fromRaw?(raw: unknown): T;
  get(env: OptionsEnv): T;
  set(env: OptionsEnv, v: T): void;
  /** For values that change without the options store (the server flags): the registry emits `onChange` with origin `server`. */
  subscribe?(env: OptionsEnv, fn: () => void): () => void;
}

/** A control of a window layout: `app` is the `APP_` name of the page, `widc` the `WIDC_` names (one per choice for radios). */
export interface LayoutBind {
  readonly app: string;
  readonly widc: readonly string[];
}

export interface OptionBase {
  /** Unique in the registry; a control bound to ONE options path is named by that path (rule 7). */
  readonly id: string;
  readonly label: TextRef;
  readonly tooltip?: TextRef;
  readonly binds?: readonly LayoutBind[];
  /** Placed by code at this rect of the V15 page of `tab` (only `ui.uiScale` uses one). */
  readonly slot?: {
    readonly tab: 'video' | 'game';
    readonly x: number;
    readonly y: number;
    readonly w: number;
  };
  visible?(env: OptionsEnv): boolean;
  enabled?(env: OptionsEnv): boolean;
  /** What `reset()` writes and `registry_defaults_equal_schema` compares (source domain); absent for button, text and server-held controls. */
  readonly default?: unknown;
  readonly persist: 'options' | 'server' | 'none';
  /** `'restart'` prints `TID_GAME_GAME_RESETTING` after a change (no shipped control needs it). */
  readonly apply: 'live' | 'restart';
}

export interface CheckControl extends OptionBase {
  readonly kind: 'check';
  readonly source: OptionSource<boolean>;
  /** The control shows the opposite of the source ("Window Mode" = not fullscreen). */
  readonly invert?: boolean;
}

export interface ChoiceOption<T = unknown> {
  readonly value: T;
  readonly label: TextRef;
  /** One choice can be disabled on its own (the shadow radios). */
  enabled?(env: OptionsEnv): boolean;
}

export interface ChoiceControl<T = unknown> extends OptionBase {
  readonly kind: 'choice';
  readonly source: OptionSource<T>;
  readonly choices: readonly ChoiceOption<T>[];
  /** Radios up to four choices, else a combo box (the Advanced page picks by this and the count). */
  readonly style: 'radios' | 'combo';
}

export interface SliderControl extends OptionBase {
  readonly kind: 'slider';
  readonly source: OptionSource<number>;
  /** The maximum step index (11 steps = 10). */
  readonly steps: number;
  toValue(step: number): number;
  toStep(value: number): number;
}

export interface ButtonControl extends OptionBase {
  readonly kind: 'button';
  run(env: OptionsEnv): void;
}

export interface TextControl extends OptionBase {
  readonly kind: 'text';
  text(env: OptionsEnv): string;
}

export type OptionControl =
  CheckControl | ChoiceControl | SliderControl | ButtonControl | TextControl;

export interface OptionGroup {
  readonly id: string;
  /** The controls live in a standalone window only (163, 416, 694): never flowed on the Advanced page. */
  readonly standalone?: boolean;
  readonly tab: OptionTab;
  readonly order: number;
  readonly title: TextRef;
  readonly controls: readonly OptionControl[];
  visible?(env: OptionsEnv): boolean;
}

export interface OptionChange {
  /** The options path (`render.shadow`) of a store write, the control id of a session or server value. */
  readonly path: string;
  readonly value: unknown;
  readonly prev: unknown;
  /** `window`: written through `registry.set`; `store`: any other write to the options store; `server`: a server-held value changed. */
  readonly origin: 'window' | 'store' | 'server';
}

export interface OptionsRegistry {
  readonly env: OptionsEnv;
  /** Registers a group; a duplicate group id or control id throws. The returned function unregisters it. */
  register(g: OptionGroup): () => void;
  /** Adds controls to a registered group (an unknown group id throws, control ids are unique). The returned function removes them. */
  extend(groupId: string, controls: readonly OptionControl[]): () => void;
  /** The groups of a tab (all without `tab`), by (order, registration). */
  groups(tab?: OptionTab): readonly OptionGroup[];
  group(id: string): OptionGroup | undefined;
  control(id: string): OptionControl | undefined;
  /** The control-domain value (`undefined` for an unknown id or a button). */
  get(id: string): unknown;
  /** Normalises and writes; `false` for an unknown, invisible or disabled control and for a `text` row; a `button` runs. */
  set(id: string, v: unknown): boolean;
  /** Writes the control defaults of a control or of every control of a group. */
  reset(idOrGroup: string): void;
  resetAll(): void;
  /** Every value change (store diff, `registry.set` of a session value, server-held sources). */
  onChange(fn: (e: OptionChange) => void): () => void;
  /** Fires when the set of groups or controls changed. */
  onVersion(fn: () => void): () => void;
  /** Bumps on register / extend / unregister. */
  readonly version: number;
  /** Whether a group / control is shown now (a group is hidden when `visible` says so or when it has no visible control). */
  isGroupVisible(g: OptionGroup): boolean;
  isControlVisible(c: OptionControl): boolean;
  isControlEnabled(c: OptionControl): boolean;
  /** Stops the store subscription (tests). */
  dispose(): void;
}

// ---- helpers --------------------------------------------------------------------------------------------------------

type Rec = Record<string, unknown>;

/** The value at `a.b.c` of an object, `undefined` when a part is missing. */
export function valueAtPath(root: unknown, path: string): unknown {
  let node: unknown = root;
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Rec)[part];
  }
  return node;
}

/** The text of a `TextRef`. */
export function textOf(env: OptionsEnv, ref: TextRef): string {
  return 'tid' in ref ? env.text(ref.tid) : ref.text;
}

const jsonEq = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

/** The sections of the options state whose keys are diffed (the `v` member is not an option). */
const SECTIONS = ['render', 'ui', 'input', 'audio', 'game'] as const;

/** Every key whose value differs between two states, as `section.key` with the values (objects and arrays by JSON compare). */
export function diffOptions(
  prev: OptionsV1,
  next: OptionsV1,
): { path: string; value: unknown; prev: unknown }[] {
  const out: { path: string; value: unknown; prev: unknown }[] = [];
  for (const section of SECTIONS) {
    const a = (prev[section] as unknown as Rec | undefined) ?? {};
    const b = (next[section] as unknown as Rec | undefined) ?? {};
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!jsonEq(a[key], b[key]))
        out.push({ path: `${section}.${key}`, value: b[key], prev: a[key] });
    }
  }
  return out;
}

const devicePixelRatioNow = (): number => {
  const v = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1;
};

// ---- the registry -----------------------------------------------------------------------------------------------------

interface Entry {
  group: OptionGroup;
  /** The controls added by `extend`, in order. */
  extras: OptionControl[];
  seq: number;
}

/** Creates a registry over `env` (tests use their own env; the context one is `optionsRegistryOf`). */
export function createOptionsRegistry(env: OptionsEnv): OptionsRegistry {
  const entries = new Map<string, Entry>();
  const controls = new Map<string, OptionControl>();
  const changeListeners = new Set<(e: OptionChange) => void>();
  const versionListeners = new Set<() => void>();
  let version = 0;
  let seq = 0;
  /** Depth of the registry's own writes: the store diff reports them as `window`. */
  let ownWrites = 0;
  /** A batch (reset, tier choice) settles the tier once at its end. */
  let batching = 0;
  const serverOffs = new Map<string, () => void>();

  const emit = (e: OptionChange): void => {
    for (const fn of [...changeListeners]) {
      try {
        fn(e);
      } catch (err) {
        env.ctx.log.warn('options', `an options listener failed: ${String(err)}`);
      }
    }
  };
  const bump = (): void => {
    version += 1;
    for (const fn of [...versionListeners]) {
      try {
        fn();
      } catch (err) {
        env.ctx.log.warn('options', `an options version listener failed: ${String(err)}`);
      }
    }
  };

  const allControlsOf = (e: Entry): OptionControl[] => [...e.group.controls, ...e.extras];

  const isControlVisible = (c: OptionControl): boolean => {
    try {
      return c.visible ? c.visible(env) : true;
    } catch {
      return false;
    }
  };
  const isControlEnabled = (c: OptionControl): boolean => {
    try {
      return c.enabled ? c.enabled(env) : true;
    } catch {
      return false;
    }
  };
  const groupOk = (g: OptionGroup): boolean => {
    try {
      return g.visible ? g.visible(env) : true;
    } catch {
      return false;
    }
  };

  const isGroupVisible = (g: OptionGroup): boolean => {
    if (!groupOk(g)) return false;
    const e = entries.get(g.id);
    const list = e ? allControlsOf(e) : [...g.controls];
    return list.some(isControlVisible);
  };

  // ---- the store subscription: ONE diff feeds onChange and settles the tier ---------------------------------------------

  const settle = (): void => {
    const state = env.store.getState();
    const settled = settleTierKeys(state.render, devicePixelRatioNow());
    if (jsonEq(settled, state.render)) return;
    ownWrites += 1;
    try {
      env.store.setState(forceOptions({ ...state, render: settled }));
    } finally {
      ownWrites -= 1;
    }
  };

  let last = env.store.getState();
  const offStore = env.store.subscribe((next) => {
    const prev = last;
    last = next;
    const changes = diffOptions(prev, next);
    const origin = ownWrites > 0 ? 'window' : 'store';
    for (const c of changes) emit({ ...c, origin });
    // "any field change -> custom" (45 §27.1): a quality key changed without the tier key; a tier choice writes both at once
    const tierMoved = changes.some((c) => c.path === 'render.tier');
    const renderMoved = changes.some((c) => c.path.startsWith('render.'));
    if (renderMoved && !tierMoved && batching === 0) settle();
  });

  // ---- values --------------------------------------------------------------------------------------------------------------

  const sourceOf = (c: OptionControl): OptionSource<unknown> | null =>
    'source' in c ? c.source : null;

  const get = (id: string): unknown => {
    const c = controls.get(id);
    if (!c) return undefined;
    try {
      switch (c.kind) {
        case 'check': {
          const v = c.source.get(env);
          return c.invert === true ? !v : v;
        }
        case 'choice':
        case 'slider':
          return c.source.get(env);
        case 'text':
          return c.text(env);
        case 'button':
          return undefined;
      }
    } catch (err) {
      env.ctx.log.warn('options', `reading ${id} failed: ${String(err)}`);
      return undefined;
    }
  };

  /** The value a slider control stores for a requested value: the nearest step, clamped. */
  const sliderValue = (c: SliderControl, v: number): number => {
    const step = Math.min(c.steps, Math.max(0, Math.round(c.toStep(v))));
    return c.toValue(step);
  };

  const writeSource = (c: OptionControl, v: unknown): void => {
    const src = sourceOf(c);
    if (!src) return;
    // a session value without a subscription is reported here; one with a subscription reports itself (`watch`)
    const reportHere = c.persist === 'none' && !src.subscribe;
    const before = reportHere ? src.get(env) : null;
    ownWrites += 1;
    try {
      src.set(env, v);
    } finally {
      ownWrites -= 1;
    }
    if (reportHere) {
      const after = src.get(env);
      if (!jsonEq(before, after))
        emit({ path: c.id, value: after, prev: before, origin: 'window' });
    }
  };

  const set = (id: string, v: unknown): boolean => {
    const c = controls.get(id);
    if (!c) return false;
    const entry = [...entries.values()].find((e) => allControlsOf(e).includes(c));
    if (!entry || !groupOk(entry.group) || !isControlVisible(c) || !isControlEnabled(c))
      return false;
    try {
      switch (c.kind) {
        case 'text':
          return false;
        case 'button':
          c.run(env);
          return true;
        case 'check': {
          if (typeof v !== 'boolean') return false;
          writeSource(c, c.invert === true ? !v : v);
          return true;
        }
        case 'choice': {
          const choice = c.choices.find((o) => jsonEq(o.value, v));
          if (!choice) return false;
          if (choice.enabled && !choice.enabled(env)) return false;
          writeSource(c, choice.value);
          return true;
        }
        case 'slider': {
          if (typeof v !== 'number' || !Number.isFinite(v)) return false;
          writeSource(c, sliderValue(c, v));
          return true;
        }
      }
    } catch (err) {
      env.ctx.log.warn('options', `writing ${id} failed: ${String(err)}`);
      return false;
    }
  };

  const resetControls = (list: readonly OptionControl[]): void => {
    batching += 1;
    try {
      for (const c of list) {
        if (c.persist === 'server' || c.default === undefined) continue;
        if (c.kind === 'button' || c.kind === 'text') continue;
        const src = sourceOf(c);
        writeSource(c, src?.fromRaw ? src.fromRaw(c.default) : c.default);
      }
    } finally {
      batching -= 1;
    }
    settle();
  };

  const reset = (idOrGroup: string): void => {
    const c = controls.get(idOrGroup);
    if (c) {
      resetControls([c]);
      return;
    }
    const e = entries.get(idOrGroup);
    if (e) resetControls(allControlsOf(e));
  };

  // ---- server-held sources -----------------------------------------------------------------------------------------------

  const watch = (c: OptionControl): void => {
    const src = sourceOf(c);
    if (!src?.subscribe || c.persist === 'options') return;
    let prev = get(c.id);
    try {
      const off = src.subscribe(env, () => {
        const value = get(c.id);
        if (jsonEq(value, prev)) return;
        const before = prev;
        prev = value;
        // a change the registry made itself (`set`, `reset`) is the window's; the rest was reported by the source (the server)
        emit({ path: c.id, value, prev: before, origin: ownWrites > 0 ? 'window' : 'server' });
      });
      serverOffs.set(c.id, off);
    } catch (err) {
      env.ctx.log.warn('options', `watching ${c.id} failed: ${String(err)}`);
    }
  };
  const unwatch = (c: OptionControl): void => {
    serverOffs.get(c.id)?.();
    serverOffs.delete(c.id);
  };

  const addControls = (list: readonly OptionControl[]): void => {
    const seen = new Set<string>();
    for (const c of list) {
      if (controls.has(c.id) || seen.has(c.id))
        throw new Error(`duplicate option control id "${c.id}"`);
      seen.add(c.id);
    }
    for (const c of list) {
      controls.set(c.id, c);
      watch(c);
    }
  };
  const dropControls = (list: readonly OptionControl[]): void => {
    for (const c of list) {
      unwatch(c);
      controls.delete(c.id);
    }
  };

  return {
    env,
    register(g) {
      if (entries.has(g.id)) throw new Error(`duplicate option group id "${g.id}"`);
      addControls(g.controls);
      const entry: Entry = { group: g, extras: [], seq: seq++ };
      entries.set(g.id, entry);
      bump();
      return () => {
        if (entries.get(g.id) !== entry) return;
        dropControls(allControlsOf(entry));
        entries.delete(g.id);
        bump();
      };
    },
    extend(groupId, list) {
      const entry = entries.get(groupId);
      if (!entry) throw new Error(`unknown option group "${groupId}"`);
      addControls(list);
      entry.extras.push(...list);
      bump();
      return () => {
        const own = list.filter((c) => entry.extras.includes(c));
        if (own.length === 0) return;
        entry.extras = entry.extras.filter((c) => !own.includes(c));
        dropControls(own);
        bump();
      };
    },
    groups(tab) {
      return [...entries.values()]
        .filter((e) => tab === undefined || e.group.tab === tab)
        .sort((a, b) => a.group.order - b.group.order || a.seq - b.seq)
        .map((e) =>
          e.extras.length === 0
            ? e.group
            : { ...e.group, controls: [...e.group.controls, ...e.extras] },
        );
    },
    group(id) {
      const e = entries.get(id);
      if (!e) return undefined;
      return e.extras.length === 0 ? e.group : { ...e.group, controls: allControlsOf(e) };
    },
    control: (id) => controls.get(id),
    get,
    set,
    reset,
    resetAll() {
      for (const e of [...entries.values()]) resetControls(allControlsOf(e));
    },
    onChange(fn) {
      changeListeners.add(fn);
      return () => {
        changeListeners.delete(fn);
      };
    },
    onVersion(fn) {
      versionListeners.add(fn);
      return () => {
        versionListeners.delete(fn);
      };
    },
    get version() {
      return version;
    },
    isGroupVisible,
    isControlVisible,
    isControlEnabled,
    dispose() {
      offStore();
      for (const off of serverOffs.values()) off();
      serverOffs.clear();
      changeListeners.clear();
      versionListeners.clear();
    },
  };
}

// ---- per context ------------------------------------------------------------------------------------------------------------

const registries = new WeakMap<ClientContext, OptionsRegistry>();

/** The registry of a context (created on first use; the environment reads the context lazily). */
export function optionsRegistryOf(ctx: ClientContext): OptionsRegistry {
  const known = registries.get(ctx);
  if (known) return known;
  const env: OptionsEnv = {
    ctx,
    store: defineOptionsStore(ctx.stores.registry),
    get features() {
      return ctx.features;
    },
    text: (tid) => ctx.data?.text(tid) ?? '',
    authority: () => {
      const self = ctx.stores.selfStore.getState().authority;
      return self > 0 ? self : ctx.stores.sessionStore.getState().authority;
    },
  };
  const registry = createOptionsRegistry(env);
  registries.set(ctx, registry);
  return registry;
}

/** Registers a group in the registry of the context (any module, in any order). */
export function registerOptionGroup(ctx: ClientContext, group: OptionGroup): () => void {
  return optionsRegistryOf(ctx).register(group);
}
