// The keymap STORE (Plan/43 §12.3, task ui-options, WP-INPUT-18): `localStorage['flyff.keymap.v1']` through `persistedStore` / `safeStorage`
// (a throwing storage leaves the defaults and the page working). `get()` is the effective `Keymap` the input layer reads, `set` refuses a
// conflicting rebind (the UI that comes later flags it), `reset` refuses while another override holds a default code of the entry.
// Unknown entries of the file survive every save (a newer build wrote them).

import { persistedStore, type PersistedStore } from '../platform/persistedStore';
import type { SafeStorage } from '../platform/storage';
import {
  buildKeymap,
  defaultCodesOf,
  emptyKeymapFile,
  entryKind,
  isBindableCode,
  KEYMAP_KEY,
  KEYMAP_VERSION,
  type Keymap,
  type KeymapConflict,
  type KeymapFile,
  type KeymapProblem,
  LOCKED_ACTIONS,
  MAX_CODES,
  otherSlots,
  slotsConflict,
  slotsOfEntry,
} from './keymapModel';

export type KeymapEdit =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: 'locked' | 'invalid' | 'conflict';
      /** The entries that hold the codes (`conflict`). */
      readonly with: readonly string[];
    };

export interface KeymapStore {
  /** The effective map; the same object until the file changes. */
  get(): Keymap;
  /** The file as stored (unknown entries included). */
  file(): KeymapFile;
  /** Replaces the codes of an action (`forward`) or an applet (`APP_INVENTORY`). */
  set(key: string, codes: readonly string[]): KeymapEdit;
  /** An empty list: the action / applet has no key. */
  unbind(key: string): KeymapEdit;
  /** Back to the default codes; refused with the holder while another override holds one of them. */
  reset(key: string): KeymapEdit;
  resetAll(): void;
  subscribe(fn: () => void): () => void;
  problems(): readonly KeymapProblem[];
  conflicts(): readonly KeymapConflict[];
  /** Writes a pending change now. */
  flush(): void;
  dispose(): void;
}

export interface KeymapStoreOptions {
  readonly storage?: SafeStorage;
  readonly debounceMs?: number;
}

const isRec = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function createKeymapStore(options: KeymapStoreOptions = {}): KeymapStore {
  const store: PersistedStore<KeymapFile> = persistedStore<KeymapFile>({
    key: KEYMAP_KEY,
    version: KEYMAP_VERSION,
    defaults: emptyKeymapFile,
    // a damaged object under the key still has `v: 1`: the sections that are not objects are replaced
    forced: (s) => ({
      ...s,
      actions: isRec(s.actions) ? s.actions : {},
      applets: isRec(s.applets) ? s.applets : {},
    }),
    ...(options.storage ? { storage: options.storage } : {}),
    ...(options.debounceMs === undefined ? {} : { debounceMs: options.debounceMs }),
  });

  let cachedFor: KeymapFile | null = null;
  let built = buildKeymap(null);
  const current = () => {
    const f = store.getState();
    if (cachedFor !== f) {
      cachedFor = f;
      built = buildKeymap(f);
    }
    return built;
  };

  const sectionOf = (key: string): 'actions' | 'applets' | null => {
    const k = entryKind(key);
    return k === 'action' ? 'actions' : k === 'applet' ? 'applets' : null;
  };

  const write = (key: string, codes: string[] | null): void => {
    const section = sectionOf(key);
    if (section === null) return;
    const f = store.getState();
    const rest = Object.entries(f[section]).filter(([k]) => k !== key);
    const next: Record<string, string[]> = Object.fromEntries(rest);
    if (codes !== null) next[key] = codes;
    store.setState({ ...f, [section]: next });
  };

  /** The entries other than `key` that hold a code of `codes` (the conflict rule of the model). */
  const holders = (key: string, codes: readonly string[]): string[] => {
    const mine = slotsOfEntry(key, codes);
    const theirs = otherSlots(current().keymap, key);
    const out = new Set<string>();
    for (const m of mine) for (const t of theirs) if (slotsConflict(m, t)) out.add(t.name);
    return [...out];
  };

  const set = (key: string, raw: readonly string[]): KeymapEdit => {
    if (sectionOf(key) === null) return { ok: false, reason: 'invalid', with: [] };
    if (LOCKED_ACTIONS.has(key)) return { ok: false, reason: 'locked', with: [] };
    const codes = [...new Set(raw)];
    if (codes.length > (key === 'itemPage' ? 8 : MAX_CODES) || !codes.every(isBindableCode)) {
      return { ok: false, reason: 'invalid', with: [] };
    }
    if (key === 'itemPage' && codes.length !== 8) return { ok: false, reason: 'invalid', with: [] };
    const taken = holders(key, codes);
    if (taken.length > 0) return { ok: false, reason: 'conflict', with: taken };
    write(key, codes);
    return { ok: true };
  };

  return {
    get: () => current().keymap,
    file: () => store.getState(),
    set,
    unbind(key) {
      if (sectionOf(key) === null) return { ok: false, reason: 'invalid', with: [] };
      if (LOCKED_ACTIONS.has(key)) return { ok: false, reason: 'locked', with: [] };
      if (key === 'itemPage') return { ok: false, reason: 'invalid', with: [] };
      write(key, []);
      return { ok: true };
    },
    reset(key) {
      if (sectionOf(key) === null) return { ok: false, reason: 'invalid', with: [] };
      if (LOCKED_ACTIONS.has(key)) return { ok: false, reason: 'locked', with: [] };
      const taken = holders(key, defaultCodesOf(key));
      if (taken.length > 0) return { ok: false, reason: 'conflict', with: taken };
      write(key, null);
      return { ok: true };
    },
    resetAll() {
      const f = store.getState();
      // unknown entries survive: only the entries the model knows are dropped
      const keep = (section: Record<string, string[]>): Record<string, string[]> => {
        const out: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(section)) if (entryKind(k) === null) out[k] = v;
        return out;
      };
      store.setState({ ...f, actions: keep(f.actions), applets: keep(f.applets) });
    },
    subscribe: (fn) => store.subscribe(fn),
    problems: () => current().problems,
    conflicts: () => current().conflicts,
    flush: () => {
      store.flush();
    },
    dispose: () => {
      store.dispose();
    },
  };
}
