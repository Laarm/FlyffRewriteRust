// The ports of the GM window shells (Plan/42 §19.4 S, 45 §27.6; WP-UI-67). The windows only show and report: the items of the `items` bundle, the focused mover and the chat command path come through this
// object (`features/gm/createItemPorts.ts`). The windows send nothing themselves: the `/ci` and `/id` lines go through `submit`, which is the chat input pipeline (`ChatApi.submit`, marker `SendChat`). The send table of CA3:
//
//   WndAdminCreateItem   (APP_ADMIN_CREATEITEM 141)      OK or a double click on a list row    `ports.submit( '/ci "<name>" <n>' )` (or `/ci <id> <n>` for a typed number); the window stays open
//   WndIndirectTalk      (APP_ADMIN_INDIRECT_TALK 182)   Send or Enter in WIDC_EDIT2           `ports.submit( '/id <focusObjId> <text>' )` while a mover is focused

/** One row of the `items` bundle as the create-item window needs it (NULL_ID `0xffffffff` = "any"). */
export interface GmItemRow {
  readonly id: number;
  readonly name: string;
  /** `item_kind2`. */
  readonly kind2: number;
  /** `item_sex`: `SEX_MALE` 0, `SEX_FEMALE` 1 or NULL_ID. */
  readonly sex: number;
  /** `item_job`. */
  readonly job: number;
  /** `limit_level1` (NULL_ID for an item without a level limit). */
  readonly limitLevel1: number;
  /** `charged` (a cash-shop item). */
  readonly charged: boolean;
  /** `ver`. */
  readonly ver: number;
}

export interface GmPorts {
  /** The stored authority letter of the own character (`gmAuthority`): a GM window exists only from the `minAuth` of its command row (the server stays the judge, VR-073). */
  authority(): number;
  /** The rows of the `items` bundle (empty while it is not in). */
  items(): readonly GmItemRow[];
  /** The chat input pipeline: what typing the line does. */
  submit(line: string): void;
  /** The object id of the focused target (`GetObjFocus()`), 0 without one. */
  focusObjId(): number;
  /** The focused target is a MOVER (a player, an NPC or a monster): the only thing `/id` can make talk. */
  focusIsMover(): boolean;
}

/** The ports of a UI without the feature: nothing to list, nothing focused. */
export const NULL_GM_PORTS: GmPorts = {
  authority: () => 0,
  items: () => [],
  submit: () => undefined,
  focusObjId: () => 0,
  focusIsMover: () => false,
};
