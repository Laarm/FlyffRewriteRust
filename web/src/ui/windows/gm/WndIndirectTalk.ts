// `WndIndirectTalk` (`CWndIndirectTalk`, `src:_Interface/WndIndirectTalk.cpp:19-95`, Plan/42 §19.4 S, 45 §27.6; WP-UI-67): `APP_ADMIN_INDIRECT_TALK` (304 x 176, "Indirect Conversation"). `WIDC_EDIT1` mirrors the ObjId of the focused
// target every frame (0 without one; read-only in effect, V15 overwrites it in `OnDraw`), `WIDC_EDIT2` holds the text, `WIDC_BUTTON1` (Send) or Enter in the text sends `/id <focusObjId> <text>` through the chat command path and
// empties the text. Send works only while a MOVER (a player, an NPC or a monster) is focused; FIX: nothing is sent for an empty text (V15 sent `/id <n> `). The server makes the mover say it (`/id`, row 73).

import {
  APP_ADMIN_INDIRECT_TALK,
  WIDC_BUTTON1,
  WIDC_EDIT1,
  WIDC_EDIT2,
} from '../../../gen/defs/resdata';
import type { EditCtrl } from '../../controls/EditCtrl';
import type { Shortcut } from '../../dnd/shortcut';
import { EBS_AUTOVSCROLL, EBS_MULTILINE, EBS_READONLY, Wnm } from '../../layout/styles';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import { type GmPorts, NULL_GM_PORTS } from './ports';

export class WndIndirectTalk extends WndNeuz {
  readonly appId = APP_ADMIN_INDIRECT_TALK;
  readonly #ports: () => GmPorts;

  constructor(ports: () => GmPorts = () => NULL_GM_PORTS) {
    super();
    this.#ports = ports;
  }

  get objEdit(): EditCtrl | null {
    return this.getDlgItem<EditCtrl>(WIDC_EDIT1);
  }
  get textEdit(): EditCtrl | null {
    return this.getDlgItem<EditCtrl>(WIDC_EDIT2);
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.objEdit?.addWndStyle(EBS_READONLY);
    // V15 adds `EBS_AUTOVSCROLL`; the multi-line style makes the native field a `<textarea>` (Enter still reports `EN_RETURN` and inserts no newline)
    this.textEdit?.addWndStyle(EBS_AUTOVSCROLL | EBS_MULTILINE);
    this.#mirror();
    this.moveParentCenter();
  }

  /** `OnDraw`: the field shows the focused ObjId every frame. */
  override process(now: number): void {
    super.process(now);
    this.#mirror();
  }

  #mirror(): void {
    const edit = this.objEdit;
    if (!edit) return;
    const text = String(this.#ports().focusObjId());
    if (edit.getString() !== text) edit.setString(text);
  }

  /** Send: only with a focused mover and a non-empty text; the text is emptied. */
  send(): boolean {
    const ports = this.#ports();
    const edit = this.textEdit;
    if (!edit || !ports.focusIsMover()) return false;
    const text = edit
      .getString()
      .replace(/[\r\n]+/g, ' ')
      .trim();
    if (text === '') return false;
    ports.submit(`/id ${String(ports.focusObjId())} ${text}`);
    edit.setString('');
    return true;
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    if (
      (id === WIDC_BUTTON1 && msg === Wnm.CLICKED) ||
      (id === WIDC_EDIT2 && msg === Wnm.EN_RETURN)
    ) {
      this.send();
      return true;
    }
    return super.onChildNotify(msg, id, src);
  }
}
