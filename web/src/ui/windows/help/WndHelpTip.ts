// `WndHelpTip` (`CWndHelpTip`, `src:_Interface/WndHelp.cpp:507-580`, Plan/42 §19.4 R, 45 §27.5; WP-UI-66): `APP_HELPER_TIP` (352 x 240, "Todays Tips"). `WIDC_TEXT` shows `tips[ 0 ]` in black (no frame), `WIDC_NEXT`
// steps to the next tip and wraps, `WIDC_CLOSE` closes, `WIDC_CHECK1` ("Do Not Open Again") starts UNCHECKED (the C++ never sets it) and a click toggles `ui.tips` and closes the window.
// KEEP: nothing opens the window by itself (V15 only stores the option). FIX: an empty tip list shows an empty text (the C++ indexed element 0 of an empty array).

import {
  APP_HELPER_TIP,
  WIDC_CHECK1,
  WIDC_CLOSE,
  WIDC_NEXT,
  WIDC_TEXT,
} from '../../../gen/defs/resdata';
import type { Button } from '../../controls/Button';
import type { TextCtrl } from '../../controls/TextCtrl';
import type { Shortcut } from '../../dnd/shortcut';
import { WBS_NODRAWFRAME, WBS_NOFRAME, Wnm } from '../../layout/styles';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import { type HelpPorts, NULL_HELP_PORTS } from './ports';

export const TIP_COLOR = 0xff000000;

export class WndHelpTip extends WndNeuz {
  readonly appId = APP_HELPER_TIP;
  readonly #ports: () => HelpPorts;
  #index = 0;

  constructor(ports: () => HelpPorts = () => NULL_HELP_PORTS) {
    super();
    this.#ports = ports;
  }

  get text(): TextCtrl | null {
    return this.getDlgItem<TextCtrl>(WIDC_TEXT);
  }
  get check(): Button | null {
    return this.getDlgItem<Button>(WIDC_CHECK1);
  }
  /** The index of the tip shown. */
  get index(): number {
    return this.#index;
  }
  /** The raw tip shown (`''` for an empty list). */
  get tip(): string {
    return this.#ports().data()?.tips[this.#index] ?? '';
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.text?.addWndStyle(WBS_NOFRAME | WBS_NODRAWFRAME);
    this.#show();
    if (this.#ports().data() === null) {
      void this.#ports()
        .load()
        .then(() => {
          if (!this.destroyed) this.#show();
        });
    }
    this.moveParentCenter();
  }

  #show(): void {
    this.text?.setString(this.tip, TIP_COLOR);
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    if (msg === Wnm.CLICKED) {
      if (id === WIDC_NEXT) {
        const n = this.#ports().data()?.tips.length ?? 0;
        this.#index = n > 0 ? (this.#index + 1) % n : 0;
        this.#show();
        return true;
      }
      if (id === WIDC_CHECK1) {
        this.#ports().setTips(!this.#ports().tips());
        this.destroy();
        return true;
      }
      if (id === WIDC_CLOSE) {
        this.destroy();
        return true;
      }
    }
    return super.onChildNotify(msg, id, src);
  }
}
