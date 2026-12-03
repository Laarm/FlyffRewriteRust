// Option sources (task ui-options, section A): where the value of a control lives.
//
//   pathSource(path, normalize)   an options path: reads the store, writes `setOptionByPath` (so every write passes `forceOptions` and the debounced persistence)
//   memorySource(v)               a session value (the window-effect radios of 163: V15 stored them and nothing ever read them, KEEP)
//   forcedSource(v)               read-only: a forced option of the original (the ETC page shows it disabled)
//   server-held sources           `messengerSource`, `modeFlagSource`, ... : no local copy, `subscribe` for the server's answer

import { fullscreenOf } from '../../input/fullscreen';
import { chatOf } from '../chat/chatModule';
import { inspectOf } from '../inspect/module';
import { MODE_OPTION_DONT_RENDER_MASK } from '../inventory/view';
import { inventoryOf } from '../inventory/window/inventoryModule';
import { messengerOf } from '../messenger/api';
import { pvpOptionOf } from '../pvp/option/pvpOption';
import type { OptionSource, OptionsEnv } from './registry';
import { valueAtPath } from './registry';
import { setOptionByPath } from './store';

/** A source over an options path; `normalize` turns the stored value into the control's type (a bad value takes the fallback). */
export function pathSource<T>(path: string, normalize: (v: unknown) => T): OptionSource<T> {
  return {
    path,
    get: (env) => normalize(valueAtPath(env.store.getState(), path)),
    set: (env, v) => {
      setOptionByPath(env.store, path, v);
    },
  };
}

/** A boolean path with a default for a missing or foreign value. */
export const boolPath = (path: string, fallback: boolean): OptionSource<boolean> =>
  pathSource(path, (v) => (typeof v === 'boolean' ? v : fallback));

/** A finite-number path. */
export const numPath = (path: string, fallback: number): OptionSource<number> =>
  pathSource(path, (v) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback));

/** A session value that lives in memory only; `subscribe` fires on every `set`. */
export function memorySource<T>(initial: T): OptionSource<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (_env, v) => {
      value = v;
      for (const fn of [...listeners]) fn();
    },
    subscribe: (_env, fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/** A value the web cannot change (the forced options of `HwOption.cpp:1109-1121`). */
export function forcedSource<T>(value: T): OptionSource<T> {
  return {
    get: () => value,
    set: () => undefined,
  };
}

// ---- server-held values: no local copy, the owning feature is resolved at call time ----------------------------------------------

/** `EQUIP_DENIAL_MODE` of the mode word: the player refuses the inspection of the equipment. */
export const EQUIP_DENIAL_MODE = 0x0002_0000;

const NO_OFF = (): void => undefined;

/** Subscribes to the own record (the mode word); the server's `ModifyMode` arrives there. */
const selfSubscribe = (env: OptionsEnv, fn: () => void): (() => void) =>
  env.ctx.stores.selfStore.subscribe(fn);

/** The privacy keys of `ChatSettingsNtf` with the command pair the toggle sends (GM table rows 13-22). */
export type PrivacyKey = 'trade' | 'whisper' | 'party' | 'messenger' | 'messengerJoin';
export const PRIVACY_LINES: Readonly<Record<PrivacyKey, readonly [string, string]>> = {
  trade: ['/tradeagree', '/traderefuse'],
  whisper: ['/whisperagree', '/whisperrefuse'],
  party: ['/stageagree', '/stagerefuse'],
  messenger: ['/messengeragree', '/messengerrefuse'],
  messengerJoin: ['/connectagree', '/connectrefuse'],
};

/** A privacy toggle: the server owns it (PL-095); a click sends the command line, `ChatSettingsNtf` brings the state. */
export function privacySource(key: PrivacyKey): OptionSource<boolean> {
  return {
    // before the first notification the radios show the defaults (accept)
    get: (env) => messengerOf(env.ctx)?.store.getState().settings?.[key] ?? true,
    set: (env, v) => {
      const [agree, refuse] = PRIVACY_LINES[key];
      chatOf(env.ctx)?.submit(v ? agree : refuse);
    },
    subscribe: (env, fn) => messengerOf(env.ctx)?.store.subscribe(fn) ?? NO_OFF,
  };
}

/** "Accept PvP" = `PVPCONFIRM_MODE` of the own mode word; a click sends `ChangeMode`. */
export function pvpSource(): OptionSource<boolean> {
  return {
    get: (env) => pvpOptionOf(env.ctx)?.accepts() ?? true,
    set: (env, v) => {
      pvpOptionOf(env.ctx)?.set(v);
    },
    subscribe: selfSubscribe,
  };
}

/** "Allow inspection" = no `EQUIP_DENIAL_MODE`; a click sends `QueryEquipSetting`. */
export function inspectionSource(): OptionSource<boolean> {
  return {
    get: (env) => (env.ctx.stores.selfStore.getState().modeFlags & EQUIP_DENIAL_MODE) === 0,
    set: (env, v) => {
      inspectOf(env.ctx)?.setAllow(v);
    },
    subscribe: selfSubscribe,
  };
}

/** "View mask" = the server's mask flag (`MODE_OPTION_DONT_RENDER_MASK` clear); a click sends `OptionEnableRenderMask`. */
export function maskSource(): OptionSource<boolean> {
  return {
    get: (env) =>
      (env.ctx.stores.selfStore.getState().modeFlags & MODE_OPTION_DONT_RENDER_MASK) === 0,
    set: (env, v) => {
      inventoryOf(env.ctx)?.actions.viewMask(v);
    },
    subscribe: selfSubscribe,
  };
}

/** The browser's fullscreen state (`fullscreenchange` brings the change); a click toggles inside the gesture. */
export function fullscreenSource(): OptionSource<boolean> {
  return {
    get: (env) => fullscreenOf(env.ctx)?.active() ?? false,
    set: (env, v) => {
      const f = fullscreenOf(env.ctx);
      if (f && f.active() !== v) f.toggle();
    },
    subscribe: (env, fn) => fullscreenOf(env.ctx)?.onChange(fn) ?? NO_OFF,
  };
}
