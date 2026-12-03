// The rebinding DATA MODEL (Plan/43 §12.3, task ui-options, WP-INPUT-18; no rebinding UI, that is P2): the keymap file
// `localStorage['flyff.keymap.v1']` = `{ "v": 1, "actions": { "<KeyAction>": ["KeyW", "ArrowUp"] }, "applets": { "APP_INVENTORY": ["KeyI"] } }`,
// its loader (`buildKeymap`) and the effective `Keymap` the input layer reads.
//
//   * an entry REPLACES the code list of that action / applet, an absent one keeps the default; `itemPage` takes exactly eight codes in index
//     order;
//   * `buildKeymap(file | null)` returns the effective `Keymap` plus `problems` and never throws on garbage: an unknown action or applet is
//     ignored (but kept on save by the store), a code that is not a plain `KeyboardEvent.code` word of at most 32 characters or is a modifier
//     is dropped, more than four codes are cut, a locked action is ignored, a conflict: the later entry in `KEYMAP` order loses;
//   * LOCKED (never rebindable, 43 §12.3 and §3.5 R2): `Escape`, `Enter`, `NumpadEnter`, the item slots `F1`-`F9`, the title-state rows
//     `CharLeft` / `CharRight`;
//   * two bindings CONFLICT when they share a code AND the same modifier requirement AND overlapping contexts (`W` overlaps `G`, `F` and `W`;
//     `G` and `F` are exclusive; `T` is separate). Ctrl+F `ToggleFps` has the `ctrl` requirement and therefore does not conflict with the
//     applet letter `KeyF`. The two reserved applet rows (`KeyT` F-Tool, `KeyR` Refresher, PL-140 / PL-141) are left out of the check.
//
// The defaults ARE `KEYMAP` / `APPLET_HOTKEYS` (`keymap.ts`); the test `pl_127_keymap_defaults_equal_v15` compares them with the V15 table.

import {
  APP_BAG_EX,
  APP_CHARACTER3,
  APP_COMM_ITEM,
  APP_COUPLE_MAIN,
  APP_FTOOL,
  APP_GUILD,
  APP_INVENTORY,
  APP_LORD_SKILL,
  APP_MAP,
  APP_MESSENGER_EX,
  APP_MOTION,
  APP_NAVIGATOR,
  APP_PARTY,
  APP_PARTY_FIND,
  APP_PETFILTER,
  APP_QUEST_EX_LIST,
  APP_REFRESHER,
  APP_SKILL3,
  APP_TELE16,
} from '../gen/defs/resdata';
import {
  APPLET_HOTKEYS,
  type AppletHotkey,
  KEYMAP,
  KeyAction,
  type KeyBinding,
  type KeyContext,
} from './keymap';
import type { KeyCode } from './keys';

export const KEYMAP_KEY = 'flyff.keymap.v1';
export const KEYMAP_VERSION = 1;
/** At most this many codes per action / applet. */
export const MAX_CODES = 4;
const MAX_CODE_LENGTH = 32;

/** The file as stored. */
export interface KeymapFile {
  v: 1;
  actions: Record<string, string[]>;
  applets: Record<string, string[]>;
}

export type ProblemKind =
  | 'unknownAction'
  | 'unknownApplet'
  | 'badEntry'
  | 'badCode'
  | 'tooManyCodes'
  | 'locked'
  | 'itemPage'
  | 'conflict';

export interface KeymapProblem {
  readonly kind: ProblemKind;
  /** The action name or `APP_` name of the entry. */
  readonly key: string;
  readonly detail: string;
}

/** One conflict: `loser` lost `code` to `holder`. */
export interface KeymapConflict {
  readonly code: KeyCode;
  readonly loser: string;
  readonly holder: string;
}

/** The effective map the input layer reads. */
export interface Keymap {
  /** Changes whenever the effective map changes. */
  readonly version: number;
  /** Every code bound to `action` in the context `ctx` (`W` rows count for every in-world context). */
  codes(action: KeyAction, ctx?: KeyContext): readonly KeyCode[];
  /** The effective rows in `KEYMAP` order. */
  bindings(): readonly KeyBinding[];
  /** The effective applet hotkeys. */
  appletHotkeys(): readonly AppletHotkey[];
  /** The codes whose edge actions obey the modifier gate (§3.2): the gated rows and every applet letter. */
  gated(): ReadonlySet<KeyCode>;
}

/** `APP_` names of the applets that have a hotkey (the names of the file's `applets` object). */
export const APPLET_NAMES: Readonly<Record<string, number>> = {
  APP_NAVIGATOR,
  APP_MAP,
  APP_CHARACTER3,
  APP_INVENTORY,
  APP_SKILL3,
  APP_MOTION,
  APP_PARTY,
  APP_GUILD,
  APP_BAG_EX,
  APP_COMM_ITEM,
  APP_MESSENGER_EX,
  APP_COUPLE_MAIN,
  APP_LORD_SKILL,
  APP_PETFILTER,
  APP_PARTY_FIND,
  APP_TELE16,
  APP_FTOOL,
  APP_REFRESHER,
  APP_QUEST_EX_LIST,
};
const APPLET_NAME_OF: ReadonlyMap<number, string> = new Map(
  Object.entries(APPLET_NAMES).map(([name, id]) => [id, name]),
);
/** The two reserved applet rows (PL-140, PL-141): never built, left out of the conflict check. */
const RESERVED_APPS: ReadonlySet<number> = new Set([APP_FTOOL, APP_REFRESHER]);

/** Actions that can never be rebound (43 §12.3, §3.5 R2). */
export const LOCKED_ACTIONS: ReadonlySet<string> = new Set([
  KeyAction.Escape,
  KeyAction.Chat,
  KeyAction.ItemSlot,
  KeyAction.CharLeft,
  KeyAction.CharRight,
]);

const ACTION_NAMES: ReadonlySet<string> = new Set(Object.values(KeyAction));

/** The modifier a binding needs (everything but Ctrl+F `ToggleFps` needs none). */
export type ModifierNeed = 'none' | 'ctrl';
const MODIFIER_NEED: Readonly<Partial<Record<KeyAction, ModifierNeed>>> = {
  [KeyAction.ToggleFps]: 'ctrl',
};
export const modifierNeedOf = (action: KeyAction): ModifierNeed => MODIFIER_NEED[action] ?? 'none';

/** Whether two contexts can both be active at once (`W` is any in-world state, `T` the title screens). */
export function contextsOverlap(a: KeyContext, b: KeyContext): boolean {
  if (a === b) return true;
  if (a === 'T' || b === 'T') return false;
  if (a === 'W' || b === 'W') return true;
  return false; // G and F are exclusive
}

/** A modifier key can never be a binding. */
const MODIFIER_CODE = /^(Control|Shift|Alt|Meta|OS)(Left|Right)$/;
const PLAIN_CODE = /^[A-Za-z][A-Za-z0-9]*$/;

/** A code that may be bound: a plain `KeyboardEvent.code` word of at most 32 characters that is not a modifier. */
export function isBindableCode(code: unknown): code is string {
  return (
    typeof code === 'string' &&
    code.length > 0 &&
    code.length <= MAX_CODE_LENGTH &&
    PLAIN_CODE.test(code) &&
    !MODIFIER_CODE.test(code)
  );
}

// ---- the rows ----------------------------------------------------------------------------------------------------------------

/** One candidate binding of the build: an action row or an applet hotkey with the name of its entry. */
interface Slot {
  readonly name: string;
  readonly code: KeyCode;
  readonly ctx: KeyContext;
  readonly need: ModifierNeed;
  readonly reserved: boolean;
}

const slotOfRow = (r: KeyBinding): Slot => ({
  name: r.action,
  code: r.code,
  ctx: r.ctx,
  need: modifierNeedOf(r.action),
  reserved: false,
});
const slotOfApplet = (h: AppletHotkey, name: string): Slot => ({
  name,
  code: h.code,
  // applet hotkeys work in every in-world state, without a modifier
  ctx: 'W',
  need: 'none',
  reserved: RESERVED_APPS.has(h.app),
});

/** Whether two slots of different entries conflict. */
export function slotsConflict(a: Slot, b: Slot): boolean {
  if (a.reserved || b.reserved) return false;
  return a.code === b.code && a.need === b.need && contextsOverlap(a.ctx, b.ctx);
}

const isRec = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The cleaned code list of an entry: bindable codes only, deduplicated, at most {@link MAX_CODES}. */
function cleanCodes(
  key: string,
  raw: unknown,
  problems: KeymapProblem[],
  max = MAX_CODES,
): string[] | null {
  if (!Array.isArray(raw)) {
    problems.push({ kind: 'badEntry', key, detail: 'not a list of codes' });
    return null;
  }
  const out: string[] = [];
  for (const c of raw as unknown[]) {
    if (!isBindableCode(c)) {
      problems.push({ kind: 'badCode', key, detail: `"${String(c)}" is not a bindable key code` });
      continue;
    }
    if (!out.includes(c)) out.push(c);
  }
  if (out.length > max) {
    problems.push({
      kind: 'tooManyCodes',
      key,
      detail: `${String(out.length)} codes, the first ${String(max)} are kept`,
    });
    out.length = max;
  }
  return out;
}

interface Built {
  keymap: Keymap;
  problems: KeymapProblem[];
  conflicts: KeymapConflict[];
}

let versionCounter = 0;

/** The `KEYMAP` rows of one action in order (the template of a replacement). */
const ROWS_BY_ACTION: ReadonlyMap<string, readonly KeyBinding[]> = (() => {
  const m = new Map<string, KeyBinding[]>();
  for (const r of KEYMAP) {
    const list = m.get(r.action) ?? [];
    list.push(r);
    m.set(r.action, list);
  }
  return m;
})();

/** The rows an entry stands for after the override (`codes` null = the default rows). */
function rowsOfAction(action: string, codes: readonly string[] | null): KeyBinding[] {
  const defaults = ROWS_BY_ACTION.get(action) ?? [];
  if (codes === null) return [...defaults];
  const first = defaults[0];
  if (!first) return [];
  return codes.map((code, i) => {
    const row: KeyBinding = {
      code,
      action: first.action,
      ctx: first.ctx,
      trigger: first.trigger,
      gated: first.gated,
    };
    return action === KeyAction.ItemPage ? { ...row, index: i } : row;
  });
}

/**
 * Builds the effective keymap of a file (`null` or anything else = the defaults). Never throws: a garbage file gives the defaults and problems.
 */
export function buildKeymap(file: unknown): Built {
  const problems: KeymapProblem[] = [];
  const f = isRec(file) ? file : null;
  const actionsRaw = isRec(f?.['actions']) ? f['actions'] : {};
  const appletsRaw = isRec(f?.['applets']) ? f['applets'] : {};

  // 1. the overrides that survive the checks
  const actionCodes = new Map<string, string[]>();
  for (const [key, raw] of Object.entries(actionsRaw)) {
    if (!ACTION_NAMES.has(key)) {
      problems.push({ kind: 'unknownAction', key, detail: 'no such action' });
      continue;
    }
    if (LOCKED_ACTIONS.has(key)) {
      problems.push({ kind: 'locked', key, detail: 'this key can not be rebound' });
      continue;
    }
    const codes = cleanCodes(key, raw, problems, key === KeyAction.ItemPage ? 8 : MAX_CODES);
    if (codes === null) continue;
    if (key === KeyAction.ItemPage && codes.length !== 8) {
      problems.push({ kind: 'itemPage', key, detail: 'the item pages take exactly eight codes' });
      continue;
    }
    actionCodes.set(key, codes);
  }
  const appletCodes = new Map<number, string[]>();
  for (const [key, raw] of Object.entries(appletsRaw)) {
    const app = APPLET_NAMES[key];
    if (app === undefined) {
      problems.push({ kind: 'unknownApplet', key, detail: 'no such applet' });
      continue;
    }
    const codes = cleanCodes(key, raw, problems);
    if (codes !== null) appletCodes.set(app, codes);
  }

  // 2. the candidate rows in KEYMAP order (an action's rows stay where its first default row was), then the applets
  const rows: KeyBinding[] = [];
  const emitted = new Set<string>();
  for (const r of KEYMAP) {
    if (emitted.has(r.action)) continue;
    emitted.add(r.action);
    rows.push(...rowsOfAction(r.action, actionCodes.get(r.action) ?? null));
  }
  const hotkeys: AppletHotkey[] = [];
  const appsSeen = new Set<number>();
  for (const h of APPLET_HOTKEYS) {
    if (appsSeen.has(h.app)) continue;
    appsSeen.add(h.app);
    const codes = appletCodes.get(h.app);
    if (codes === undefined) {
      hotkeys.push(...APPLET_HOTKEYS.filter((x) => x.app === h.app));
    } else {
      for (const code of codes)
        hotkeys.push(h.gate ? { code, app: h.app, gate: h.gate } : { code, app: h.app });
    }
  }

  // 3. conflicts: the later entry in order loses (the same entry never conflicts with itself)
  const conflicts: KeymapConflict[] = [];
  const kept: Slot[] = [];
  const effectiveRows: KeyBinding[] = [];
  for (const r of rows) {
    const slot = slotOfRow(r);
    const holder = kept.find((k) => k.name !== slot.name && slotsConflict(k, slot));
    if (holder) {
      conflicts.push({ code: r.code, loser: r.action, holder: holder.name });
      problems.push({
        kind: 'conflict',
        key: r.action,
        detail: `${r.code} is held by ${holder.name}`,
      });
      continue;
    }
    kept.push(slot);
    effectiveRows.push(r);
  }
  const effectiveHotkeys: AppletHotkey[] = [];
  for (const h of hotkeys) {
    const name = APPLET_NAME_OF.get(h.app) ?? String(h.app);
    const slot = slotOfApplet(h, name);
    const holder = kept.find((k) => k.name !== slot.name && slotsConflict(k, slot));
    if (holder) {
      conflicts.push({ code: h.code, loser: name, holder: holder.name });
      problems.push({ kind: 'conflict', key: name, detail: `${h.code} is held by ${holder.name}` });
      continue;
    }
    kept.push(slot);
    effectiveHotkeys.push(h);
  }

  const gated = new Set<KeyCode>([
    ...effectiveRows.filter((r) => r.gated).map((r) => r.code),
    ...effectiveHotkeys.map((h) => h.code),
  ]);
  versionCounter += 1;
  const keymap: Keymap = {
    version: versionCounter,
    codes(action, ctx) {
      const out: KeyCode[] = [];
      for (const k of effectiveRows) {
        if (k.action !== action) continue;
        if (ctx !== undefined && k.ctx !== ctx && k.ctx !== 'W') continue;
        out.push(k.code);
      }
      return out;
    },
    bindings: () => effectiveRows,
    appletHotkeys: () => effectiveHotkeys,
    gated: () => gated,
  };
  return { keymap, problems, conflicts };
}

/** The compiled defaults (`KEYMAP` / `APPLET_HOTKEYS`). */
export const DEFAULT_KEYMAP: Keymap = buildKeymap(null).keymap;

/** An empty file (every default). */
export function emptyKeymapFile(): KeymapFile {
  return { v: KEYMAP_VERSION, actions: {}, applets: {} };
}

/** Whether `key` names an action or an applet of the model: `'action'`, `'applet'` or `null`. */
export function entryKind(key: string): 'action' | 'applet' | null {
  if (ACTION_NAMES.has(key)) return 'action';
  if (key in APPLET_NAMES) return 'applet';
  return null;
}

/** The slots an entry would have with `codes` (action rows or applet hotkeys), for the conflict check of the store. */
export function slotsOfEntry(key: string, codes: readonly string[]): Slot[] {
  const kind = entryKind(key);
  if (kind === 'action') return rowsOfAction(key, codes).map(slotOfRow);
  if (kind === 'applet') {
    const app = APPLET_NAMES[key];
    const gate = APPLET_HOTKEYS.find((h) => h.app === app)?.gate;
    if (app === undefined) return [];
    return codes.map((code) => slotOfApplet(gate ? { code, app, gate } : { code, app }, key));
  }
  return [];
}

/** The default codes of an entry. */
export function defaultCodesOf(key: string): string[] {
  const kind = entryKind(key);
  if (kind === 'action') return (ROWS_BY_ACTION.get(key) ?? []).map((r) => r.code);
  if (kind === 'applet') {
    const app = APPLET_NAMES[key];
    return APPLET_HOTKEYS.filter((h) => h.app === app).map((h) => h.code);
  }
  return [];
}

/** The slots of every OTHER entry in an effective map (what a rebind of `key` is checked against). */
export function otherSlots(keymap: Keymap, key: string): Slot[] {
  const out: Slot[] = [];
  for (const r of keymap.bindings()) if (r.action !== key) out.push(slotOfRow(r));
  for (const h of keymap.appletHotkeys()) {
    const name = APPLET_NAME_OF.get(h.app) ?? String(h.app);
    if (name !== key) out.push(slotOfApplet(h, name));
  }
  return out;
}
