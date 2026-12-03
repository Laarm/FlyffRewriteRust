// The subject and the item rows of the model viewer (Plan/45 §27.7, task ui-help-gm; WP-CFEAT-49 model-viewer part): the own character's CURRENT `MoverVisualState` (the record the world draws, copied by the
// window) and the `ItemProp` fields `SetPart` reads, from the `items` bundle.

import type { ClientContext } from '../../app/context';
import { EntityKind } from '../../game/entities';
import type { TryProp, TrySubject } from '../../ui/windows/modelview/tryOn';

/** The visual state of the own character; `null` before the own object exists or while it is not a player. */
export function ownSubject(ctx: ClientContext): TrySubject | null {
  const id = ctx.stores.selfStore.getState().objId;
  const rec = id === 0 ? undefined : ctx.entities.get(id);
  if (!rec || rec.removed || rec.kind !== EntityKind.Player) return null;
  return (rec.visual as TrySubject | undefined) ?? null;
}

/** `SetPart`'s view of an `ItemProp`; `null` for an unknown item. */
export function tryPropOf(ctx: ClientContext, itemId: number): TryProp | null {
  const row = ctx.data?.item(itemId);
  if (!row) return null;
  return {
    itemId,
    parts: row.parts,
    sex: row.item_sex,
    kind3: row.item_kind3,
    linkKind: row.link_kind,
  };
}
