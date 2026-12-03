// The browser rewrites of four `both` GM commands (Plan/23 §3.10, 45 §8.6, WP-CFEAT-49; `FuncTextCmd.cpp:2527-2545, 3344-3376, 3480-3512, 3607-3640`): the server half still runs, the browser makes the command
// handier. Registered by ROW with `localCommandsOf( ctx ).setConvenience`, so the case of the typed token is irrelevant (the chat router consults them for a `both` row whose `minAuth` the stored authority reaches):
//
//   row 84  /ci          no argument: the create-item window opens (one window, an open one is kept) and nothing is sent; with arguments: sent as typed
//   row 73  /id          the same for the indirect-talk window (the row arrives with the server task gm-broadcast; the registration is by row and harmless without it)
//   row 36  /ip          no argument and the focused target is a PLAYER: `/ip <name>`; a typed name always wins (FIX of V15, which replaced it by the selected player's name)
//   row 133 /EscapeReset no argument and a focused player: `/EscapeReset <idPlayer>` (skipped when the character id is unknown), else as typed (the server then resets the issuer)

import type { ClientContext } from '../../app/context';
import { EntityKind, type EntityRecord } from '../../game/entities';
import { localCommandsOf } from '../chat/commands';
import { fullUi } from '../common/module';

/** The rows the conveniences are keyed on. */
export const ROW_CREATEITEM = 84;
export const ROW_INDIRECT = 73;
export const ROW_IP = 36;
export const ROW_ESCAPERESET = 133;

/** The focused PLAYER of the target view (`null` for no focus, a monster, an NPC, an item or a ctrl). */
export function focusedPlayer(ctx: ClientContext): EntityRecord | null {
  const id = ctx.input.targetView?.().focus ?? null;
  if (id === null) return null;
  const rec = ctx.entities.get(id);
  return rec && !rec.removed && rec.kind === EntityKind.Player ? rec : null;
}

export function registerConveniences(ctx: ClientContext): void {
  const commands = localCommandsOf(ctx);
  commands.setConvenience(ROW_CREATEITEM, ({ args }) => {
    if (args.length > 0) return undefined;
    fullUi(ctx)?.gm.openCreateItem();
    return { kind: 'handled' };
  });
  commands.setConvenience(ROW_INDIRECT, ({ args }) => {
    if (args.length > 0) return undefined;
    fullUi(ctx)?.gm.openIndirectTalk();
    return { kind: 'handled' };
  });
  commands.setConvenience(ROW_IP, ({ args }) => {
    if (args.length > 0) return undefined;
    const name = focusedPlayer(ctx)?.visual?.name ?? '';
    return name === '' ? undefined : { kind: 'send', text: `/ip ${name}` };
  });
  commands.setConvenience(ROW_ESCAPERESET, ({ args }) => {
    if (args.length > 0) return undefined;
    const id = focusedPlayer(ctx)?.idPlayer;
    return id === undefined || id === 0
      ? undefined
      : { kind: 'send', text: `/EscapeReset ${String(id)}` };
  });
}
