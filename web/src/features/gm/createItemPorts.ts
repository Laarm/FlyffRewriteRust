// The ports of the GM windows (`ui.gm.setPorts`, Plan/45 §27.6; WP-UI-67): the rows of the `items` bundle, the chat command path, the focused mover and the stored authority.

import type { ClientContext } from '../../app/context';
import { EntityKind } from '../../game/entities';
import type { GmItemRow, GmPorts } from '../../ui/windows/gm/ports';
import { chatOf } from '../chat/chatModule';
import { gmAuthority } from './authority';

const NULL_ID = 0xffff_ffff;

interface RowTableLike {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
}

const cache = new WeakMap<object, readonly GmItemRow[]>();

/** The rows of an `items` table as the create-item window reads them (a missing column reads as "any" / 0). */
export function itemRowsOf(table: RowTableLike | undefined): readonly GmItemRow[] {
  if (!table) return [];
  const known = cache.get(table);
  if (known) return known;
  const at = (name: string): number => table.columns.indexOf(name);
  const [id, name, kind2, sex, job, level, charged, ver] = [
    'id',
    'name',
    'item_kind2',
    'item_sex',
    'item_job',
    'limit_level1',
    'charged',
    'ver',
  ].map(at) as [number, number, number, number, number, number, number, number];
  const num = (row: readonly unknown[], i: number, fallback: number): number => {
    const v = i >= 0 ? row[i] : undefined;
    return typeof v === 'number' ? v : fallback;
  };
  const str = (row: readonly unknown[], i: number): string => {
    const v = i >= 0 ? row[i] : undefined;
    return typeof v === 'string' ? v : '';
  };
  const rows = table.rows.map((row): GmItemRow => ({
    id: num(row, id, 0),
    name: str(row, name),
    kind2: num(row, kind2, NULL_ID),
    sex: num(row, sex, NULL_ID),
    job: num(row, job, NULL_ID),
    limitLevel1: num(row, level, NULL_ID),
    charged: num(row, charged, 0) !== 0 || row[charged] === true,
    ver: num(row, ver, 0),
  }));
  cache.set(table, rows);
  return rows;
}

export function createGmPorts(ctx: ClientContext): GmPorts {
  const focus = (): number => ctx.input.targetView?.().focus ?? 0;
  return {
    authority: () => gmAuthority(ctx),
    items: () => itemRowsOf(ctx.data?.bundle('items')?.items),
    // the same path as typing it: the 120-scalar cut, the word filter and `ChatReq` (marker `SendChat` lives in the chat feature)
    submit: (line) => {
      chatOf(ctx)?.submit(line);
    },
    focusObjId: focus,
    // a mover is a player or an NPC record (monsters are NPC records); an item, a ctrl or a local pet is not
    focusIsMover: () => {
      const id = focus();
      if (id === 0) return false;
      const rec = ctx.entities.get(id);
      return (
        rec !== undefined &&
        !rec.removed &&
        (rec.kind === EntityKind.Player || rec.kind === EntityKind.Npc)
      );
    },
  };
}
