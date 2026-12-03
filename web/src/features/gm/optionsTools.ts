// The font-editor button of the Advanced options page (Plan/45 §27.7, task ui-help-gm; WP-UI-67, owner decision R27 (a)): `registerGmTools( ctx )` extends the group `advanced.tools` that ui-options ships empty. The
// control is visible for a game master OR while the player has the Font Edit buff (V15's own gate for the right-click menu); `run` opens the editor on the chat line (`ui.chat.chatWindow()?.edit`, an `EditCtrl`). A web
// convenience: V15 reaches the editor only through the right-click menu of a text control. Called from ONE line of `options/optionsModule.ts`, after the line that registers the shipped groups.

import type { ClientContext } from '../../app/context';
import { AUTH_GAMEMASTER } from '../../app/hosts';
import { II_SYS_SYS_SCR_FONTEDIT } from '../../gen/defs/item';
import { TID_GAME_FONT_EDIT } from '../../gen/defs/text';
import { buffsOf } from '../buffs/buffsModule';
import { BUFF_ITEM } from '../buffs/types';
import { fullUi } from '../common/module';
import { optionsRegistryOf } from '../options';

/** `IsBuffedItem( II_SYS_SYS_SCR_FONTEDIT )`: the player has the "Font Edit" scroll buff. */
export function hasFontEditBuff(ctx: ClientContext): boolean {
  return buffsOf(ctx)?.has(BUFF_ITEM, II_SYS_SYS_SCR_FONTEDIT) === true;
}

export function registerGmTools(ctx: ClientContext): void {
  optionsRegistryOf(ctx).extend('advanced.tools', [
    {
      kind: 'button',
      id: 'advanced.tools.fontEdit',
      label: { tid: TID_GAME_FONT_EDIT },
      persist: 'none',
      apply: 'live',
      visible: (env) => env.authority() >= AUTH_GAMEMASTER || hasFontEditBuff(env.ctx),
      run: () => {
        const ui = fullUi(ctx);
        const edit = ui?.chat.chatWindow()?.edit;
        // a missing chat window makes the button do nothing
        if (edit) ui.fontEdit.open(edit);
      },
    },
  ]);
}
