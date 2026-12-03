// `WndHelpInstant` (`CWndHelpInstant`, `src:_Interface/WndHelp.cpp:586-640`, Plan/42 §19.4 R, 45 §27.5; WP-UI-66): `APP_HELP_INSTANT` (304 x 304, "Fast Help"), the window the "?" title-bar button of every frame with a help key opens.
// `WIDC_TEXT1` shows the topic of the key (`GetHelp( key )`, exact match), `WIDC_CLOSE` closes. KEEP: a key without a topic shows an EMPTY text (20 of the 24 real keys), no fallback is invented.
// The bundle is lazy: the window opens at once and fills when `ports.load()` resolves. The V15 moves it to the right edge and then `MoveParentCenter()`: centred wins.

import { APP_HELP_INSTANT, WIDC_CLOSE, WIDC_TEXT1 } from '../../../gen/defs/resdata';
import type { TextCtrl } from '../../controls/TextCtrl';
import type { Shortcut } from '../../dnd/shortcut';
import { Wnm } from '../../layout/styles';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import { type HelpPorts, NULL_HELP_PORTS, topicOf } from './ports';

export class WndHelpInstant extends WndNeuz {
  readonly appId = APP_HELP_INSTANT;
  readonly #ports: () => HelpPorts;
  /** The help key this window shows (`m_strKeyword`). */
  readonly key: string;
  /** How many instant-help windows the service opened before this one (the probe's `serial`, so a replacement is visible). */
  readonly serial: number;
  #raw = '';

  constructor(ports: () => HelpPorts = () => NULL_HELP_PORTS, key = '', serial = 0) {
    super();
    this.#ports = ports;
    this.key = key;
    this.serial = serial;
    this.putRegInfo = false;
  }

  get text(): TextCtrl | null {
    return this.getDlgItem<TextCtrl>(WIDC_TEXT1);
  }
  /** The raw bundle string shown now (`''` while the bundle loads and for a key without a topic). */
  get rawText(): string {
    return this.#raw;
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.#fill();
    if (this.#ports().data() === null) {
      void this.#ports()
        .load()
        .then(() => {
          if (!this.destroyed) this.#fill();
        });
    }
    this.moveParentCenter();
  }

  #fill(): void {
    this.#raw = topicOf(this.#ports(), this.key) ?? '';
    this.text?.setString(this.#raw);
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    if (msg === Wnm.CLICKED && id === WIDC_CLOSE) {
      this.destroy();
      return true;
    }
    return super.onChildNotify(msg, id, src);
  }
}
