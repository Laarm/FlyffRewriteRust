// `WndHelpFAQ` (`CWndHelpFAQ`, `src:_Interface/WndHelp.cpp:231-261, 325-392`, Plan/42 §19.4 R, 45 §27.5; WP-UI-66): `APP_HELPER_FAQ` (560 x 368). `WIDC_LIST1` lists `"Q." + question` of every FAQ entry; selecting a row writes the
// question in bold `0xff8080ff`, a blank line and the answer into `WIDC_TEXT1`. The map is by the question text (V15 `m_mapFAQ`), so two equal questions show the later answer.

import { APP_HELPER_FAQ, WIDC_LIST1, WIDC_TEXT1 } from '../../../gen/defs/resdata';
import type { ListBox } from '../../controls/ListBox';
import type { TextCtrl } from '../../controls/TextCtrl';
import type { Shortcut } from '../../dnd/shortcut';
import { Wnm } from '../../layout/styles';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import { type HelpPorts, NULL_HELP_PORTS } from './ports';

/** `AddString( key, 0xff8080ff, ESSTY_BOLD )`. */
export const FAQ_QUESTION_COLOR = 0xff8080ff;

export class WndHelpFAQ extends WndNeuz {
  readonly appId = APP_HELPER_FAQ;
  readonly #ports: () => HelpPorts;
  #selected: string | null = null;
  #answer = '';

  constructor(ports: () => HelpPorts = () => NULL_HELP_PORTS) {
    super();
    this.#ports = ports;
  }

  get list(): ListBox | null {
    return this.getDlgItem<ListBox>(WIDC_LIST1);
  }
  get text(): TextCtrl | null {
    return this.getDlgItem<TextCtrl>(WIDC_TEXT1);
  }
  /** The selected question (`null` before a selection) and the raw answer shown (the probe's `faq`). */
  get selected(): string | null {
    return this.#selected;
  }
  get answer(): string {
    return this.#answer;
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.#fillList();
    if (this.#ports().data() === null) {
      void this.#ports()
        .load()
        .then(() => {
          if (!this.destroyed) this.#fillList();
        });
    }
    this.moveParentCenter();
  }

  #fillList(): void {
    const list = this.list;
    if (!list) return;
    list.resetContent();
    for (const q of this.#ports().data()?.faq ?? []) list.addString(`Q.${q.key}`);
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    if (id === WIDC_LIST1 && msg === Wnm.SELCHANGE) {
      this.#show();
      return true;
    }
    return super.onChildNotify(msg, id, src);
  }

  /** `OnChildNotify( WNM_SELCHANGE )`: the first two characters (`Q.`) are stripped to get the key. */
  #show(): void {
    const list = this.list;
    const text = this.text;
    if (!list || !text) return;
    const row = list.getCurSel();
    if (row < 0) return;
    const key = list.getText(row).slice(2);
    let answer = '';
    for (const q of this.#ports().data()?.faq ?? []) if (q.key === key) answer = q.text;
    this.#selected = key;
    this.#answer = answer;
    text.resetString();
    text.addString(`#b${key}#nb`, FAQ_QUESTION_COLOR);
    text.addString('\n\n');
    text.addString(answer);
  }
}
