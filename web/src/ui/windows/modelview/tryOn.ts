// The try-on rules of the model viewer (`CWndModelView::SetPart`, `src:_Interface/WndModelView.cpp:370-435`, Plan/45 §27.7; WP-UI-67). Pure: the subject is a COPY of the own `MoverVisualState` (the `equip` map is
// copied, nothing is written back); an item of the bag changes that copy.
//
//   (a) a wearable (`parts >= 2 && parts < MAX_HUMAN_PARTS`; HEAD and HAIR are excluded): when the viewer shows a pet the own character is rebuilt FIRST; an item for the own sex or for both sexes swaps the
//       part (wearing a base part clears its fashion twin and vice versa) and the new state is shown; an item of the other sex changes nothing (`false`);
//   (b) `item_kind3 == IK3_PET`: the viewer shows that pet (`moverIndex = link_kind`, kind `pet`);
//   (c) anything else: `false`.

import {
  MAX_HUMAN_PARTS,
  PARTS_BOOTS,
  PARTS_CAP,
  PARTS_CLOAK,
  PARTS_CLOAK2,
  PARTS_CLOTH,
  PARTS_FOOT,
  PARTS_GLOVE,
  PARTS_HAND,
  PARTS_HAT,
  PARTS_UPPER_BODY,
} from '../../../gen/defs/neuz';
import { IK3_PET } from '../../../gen/defs/itemkind';

export const NULL_ID = 0xffff_ffff;

/** One worn part. */
export interface EquipEntry {
  readonly itemId: number;
  readonly flag: number;
  readonly option: number;
}

/** The part of `MoverVisualState` the rules read and write (the rest is copied as it is). */
export interface TrySubject {
  kind: string;
  moverIndex: number;
  sex: 0 | 1;
  equip: Map<number, EquipEntry>;
  hideCoat: boolean[] | [boolean, boolean, boolean, boolean, boolean];
}

/** What the rules need of an `ItemProp`. */
export interface TryProp {
  readonly itemId: number;
  /** `dwParts` (NULL_ID for an item that is not worn). */
  readonly parts: number;
  /** `dwItemSex`: `0` male, `1` female, NULL_ID either. */
  readonly sex: number;
  /** `dwItemKind3`. */
  readonly kind3: number;
  /** `dwLinkKind` (the pet's mover index for a pet item). */
  readonly linkKind: number;
}

/** The base part and its fashion twin (`nArryEquip1` / `nArryEquip2`, `WndModelView.cpp:383-420`). */
export const FASHION_TWINS: readonly (readonly [base: number, fashion: number])[] = [
  [PARTS_CAP, PARTS_HAT],
  [PARTS_UPPER_BODY, PARTS_CLOTH],
  [PARTS_HAND, PARTS_GLOVE],
  [PARTS_FOOT, PARTS_BOOTS],
  [PARTS_CLOAK, PARTS_CLOAK2],
];

/** The slice of a copied subject that belongs to the viewer: a state of the own character or of a pet. */
export interface TryState<S extends TrySubject> {
  readonly subject: S;
  /** The viewer shows a pet (`m_dwIndex != g_pPlayer->GetIndex()`). */
  readonly pet: boolean;
}

/** A copy of a subject: its `equip` map and `hideCoat` array are new (nothing written to the copy reaches the original). */
export function copySubject<S extends TrySubject>(s: S): S {
  return { ...s, equip: new Map(s.equip), hideCoat: [...s.hideCoat] as S['hideCoat'] };
}

/** `InitMoverModel`: the own character as equipped. */
export function ownState<S extends TrySubject>(own: S): TryState<S> {
  return { subject: copySubject(own), pet: false };
}

/** `InitModel( dwLinkKind )` of a pet item: the own look is the template, the model is the pet mover and nothing is worn. */
export function petState<S extends TrySubject>(own: S, moverIndex: number): TryState<S> {
  const subject = copySubject(own);
  subject.kind = 'pet';
  subject.moverIndex = moverIndex;
  subject.equip = new Map();
  return { subject, pet: true };
}

export function isWearable(prop: TryProp): boolean {
  return prop.parts >= 2 && prop.parts < MAX_HUMAN_PARTS;
}

export interface TryResult<S extends TrySubject> {
  /** What the viewer shows after the call: it can differ from the input even when `ok` is `false` (a pet is replaced by the own character before the sex check). */
  readonly state: TryState<S>;
  /** `SetPart` answered `true`: the new look is shown. */
  readonly ok: boolean;
}

/** `CWndModelView::SetPart( pProp )`. */
export function setPart<S extends TrySubject>(
  state: TryState<S>,
  own: S,
  prop: TryProp | null,
): TryResult<S> {
  if (!prop) return { state, ok: false };
  if (isWearable(prop)) {
    // a pet on show goes first: `InitMoverModel()`
    const current = state.pet ? ownState(own) : state;
    if (prop.sex !== NULL_ID && prop.sex !== own.sex) return { state: current, ok: false };
    const subject = copySubject(current.subject);
    for (const [base, fashion] of FASHION_TWINS) {
      if (prop.parts === base) {
        subject.equip.delete(fashion);
        break;
      }
      if (prop.parts === fashion) {
        subject.equip.delete(base);
        break;
      }
    }
    subject.equip.set(prop.parts, { itemId: prop.itemId, flag: 0, option: 0 });
    return { state: { subject, pet: false }, ok: true };
  }
  if (prop.kind3 === IK3_PET) return { state: petState(own, prop.linkKind), ok: true };
  return { state, ok: false };
}
