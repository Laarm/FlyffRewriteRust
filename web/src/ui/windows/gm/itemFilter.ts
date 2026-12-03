// The pure part of the create-item window (`CWndAdminCreateItem`, `src:_Interface/WndAdminCreateItem.cpp:15-203`, Plan/45 §27.6; WP-UI-67): the choices of the three combo boxes, the filter of the list, the label of a row and the
// line OK sends. Decisions (task spec D6, D15):
//   * KEEP the typed level is a LOWER bound of the item's `limit_level1` (`dwLimitLevel1 >= dwLevel`); an empty field or 0 passes everything; an item without a level limit has NULL_ID and passes every level;
//   * KEEP the label prints the level as a SIGNED 32-bit integer (`%d`): 3372 of the 5282 real items read `(Lv-1)`;
//   * KEEP (ENG) rows with `ver >= 7 && charged` are not listed (they can still be typed);
//   * FIX rows whose sex or job is NULL_ID ("any") stay listed for a chosen sex or job (V15 hid them); rows with an empty name are skipped;
//   * FIX the quantity: empty or 0 -> 1, a negative or non-numeric number -> 1 too (V15 passed a negative as a huge DWORD); the typed name is quoted.

import * as ITEMKIND from '../../../gen/defs/itemkind';
import * as JOBS from '../../../gen/defs/job';
import { SEX_FEMALE, SEX_MALE, SEX_SEXLESS } from '../../../gen/defs/define';
import type { GmItemRow } from './ports';

export const NULL_ID = 0xffff_ffff;

/** The choice of a combo box: its text and its `GetItemData`. */
export interface ComboChoice {
  readonly label: string;
  readonly value: number;
}

/** What the three combo boxes and the level edit select. */
export interface ItemQuery {
  /** `IK2_*` or NULL_ID (`ALL`). */
  readonly kind: number;
  /** `SEX_MALE`, `SEX_FEMALE` or `SEX_SEXLESS` (which means "all"). */
  readonly sex: number;
  /** `JOB_*` or NULL_ID (`ALL`). */
  readonly job: number;
  /** The typed level (0 = no bound). */
  readonly level: number;
}

export const ALL_ITEMS: ItemQuery = { kind: NULL_ID, sex: SEX_SEXLESS, job: NULL_ID, level: 0 };

function definesWith(module: Record<string, unknown>, prefix: string): ComboChoice[] {
  const out: ComboChoice[] = [];
  for (const [name, value] of Object.entries(module)) {
    if (name.startsWith(prefix) && typeof value === 'number') out.push({ label: name, value });
  }
  return out;
}

const bySortKey = (a: ComboChoice, b: ComboChoice): number =>
  a.label < b.label ? -1 : a.label > b.label ? 1 : 0;

/** `ALL` plus the `IK2_*` defines, sorted like `SortListBox` (`ALL` sorts first). */
export function kindChoices(): ComboChoice[] {
  return [{ label: 'ALL', value: NULL_ID }, ...definesWith(ITEMKIND, 'IK2_')].sort(bySortKey);
}

/** `ALL` plus the `JOB_*` defines, sorted. */
export function jobChoices(): ComboChoice[] {
  return [{ label: 'ALL', value: NULL_ID }, ...definesWith(JOBS, 'JOB_')].sort(bySortKey);
}

/** The three `SEX_*` defines in define order, NO `ALL`; the selected one at open is `SEX_SEXLESS` (index 2: "all"). */
export function sexChoices(): ComboChoice[] {
  return [
    { label: 'SEX_MALE', value: SEX_MALE },
    { label: 'SEX_FEMALE', value: SEX_FEMALE },
    { label: 'SEX_SEXLESS', value: SEX_SEXLESS },
  ];
}

/** `atoi` of the level edit: the leading digits, 0 for an empty or non-numeric field, never negative. */
export function parseLevel(text: string): number {
  const n = Number.parseInt(text.trim(), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 0x7fff_ffff) : 0;
}

/** `_ttoi` of the quantity edit with the fixes above: always at least 1. */
export function parseQuantity(text: string): number {
  const n = Number.parseInt(text.trim(), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 0x7fff_ffff) : 1;
}

/** Is the row listed at all (the ENG rule for cash-shop items and the FIX for an empty name). */
export function isListed(row: GmItemRow): boolean {
  if (row.name === '') return false;
  return !(row.ver >= 7 && row.charged);
}

/** One row against the three choices and the level. */
export function itemMatches(row: GmItemRow, q: ItemQuery): boolean {
  if (!isListed(row)) return false;
  if (q.kind !== NULL_ID && row.kind2 !== q.kind) return false;
  if (q.sex !== SEX_SEXLESS && row.sex !== q.sex && row.sex !== NULL_ID) return false;
  if (row.limitLevel1 < q.level) return false;
  if (q.job !== NULL_ID && row.job !== q.job && row.job !== NULL_ID) return false;
  return true;
}

export function filterItems(rows: readonly GmItemRow[], q: ItemQuery): GmItemRow[] {
  return rows.filter((r) => itemMatches(r, q));
}

/** `MakeName`: `"<name> (Lv<limit_level1 as a signed 32-bit integer>)"`. */
export function itemLabel(row: GmItemRow): string {
  return `${row.name} (Lv${String(row.limitLevel1 | 0)})`;
}

/**
 * The line OK sends: a typed name wins over the selected row; all digits is an item id (`/ci <id> <n>`), anything else is a name in quotes (`/ci "<name>" <n>`); `null` when neither a name nor a selection exists.
 */
export function createItemLine(
  typed: string,
  selected: GmItemRow | null,
  quantityText: string,
): string | null {
  const n = parseQuantity(quantityText);
  const name = typed.trim();
  if (name !== '') {
    return /^\d+$/.test(name) ? `/ci ${name} ${String(n)}` : `/ci "${name}" ${String(n)}`;
  }
  return selected ? `/ci "${selected.name}" ${String(n)}` : null;
}
