// `WndInfoNotice` (`CWndInfoNotice`, `src:_Interface/WndNotice.cpp:25-250`, Plan/42 §19.4 R, 45 §27.4; WP-UI-66): `APP_INFO_NOTICE` (416 x 432, "Notice"), the login notice. `WIDC_TEXT1` shows `HelpBundle.notice` as rich text,
// `WIDC_CHECK1` ("Do Not Open Again") starts as `!notice` and a click TOGGLES `ui.notice` and closes the window (KEEP), `WIDC_CLOSE` only closes, `WIDC_COMMER_BANNER1` (a 380 x 40 strip at (12, 348)) shows
// `Theme/WndForeignBanner.tga` (the only banner of the ENG `TexBannerList.inc`; the 10 s rotation of `Process` is moot with one image; a missing image draws nothing, KQ-30).
// Every opening stores the hash of the text as soon as it is known (`ports.noticeSeen`, never for an empty text). The window is centred (V15: right edge, then `MoveParentCenter()`).
// The check label is wider than its 100 px rect in the fallback font (D-033): the check box takes the room to its right (`Button.setFitRoom`, `text/textRoom.ts`), so the whole label shows and stays a click target.

import {
  APP_INFO_NOTICE,
  WIDC_CHECK1,
  WIDC_CLOSE,
  WIDC_COMMER_BANNER1,
  WIDC_TEXT1,
} from '../../../gen/defs/resdata';
import type { Button } from '../../controls/Button';
import type { TextCtrl } from '../../controls/TextCtrl';
import type { Shortcut } from '../../dnd/shortcut';
import { Wnm } from '../../layout/styles';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import { type HelpPorts, NULL_HELP_PORTS } from './ports';

/** The banner image of the ENG language (`TexBannerList.inc`). */
export const NOTICE_BANNER = 'WndForeignBanner.tga';

export class WndInfoNotice extends WndNeuz {
  readonly appId = APP_INFO_NOTICE;
  readonly #ports: () => HelpPorts;
  #raw = '';

  constructor(ports: () => HelpPorts = () => NULL_HELP_PORTS) {
    super();
    this.#ports = ports;
  }

  get text(): TextCtrl | null {
    return this.getDlgItem<TextCtrl>(WIDC_TEXT1);
  }
  get check(): Button | null {
    return this.getDlgItem<Button>(WIDC_CHECK1);
  }
  /** The raw notice text shown now (`''` while the bundle loads). */
  get rawText(): string {
    return this.#raw;
  }
  /** The state of the check box (the probe's `checked`). */
  get checked(): boolean {
    return (this.check?.getCheck() ?? 0) !== 0;
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.check?.setFitRoom(true);
    this.check?.setCheck(!this.#ports().notice());
    this.#fill();
    if (this.#ports().data() === null) {
      void this.#ports()
        .load()
        .then(() => {
          if (!this.destroyed) this.#fill();
        });
    }
    this.#installBanner();
    this.moveParentCenter();
  }

  /** The text and the stored hash: as soon as the bundle is in (never for an empty text). */
  #fill(): void {
    const data = this.#ports().data();
    this.#raw = data?.notice ?? '';
    this.text?.setString(this.#raw);
    if (this.#raw !== '') this.#ports().noticeSeen(this.#raw);
  }

  /** `AfterSkinTexture`: the banner image painted into the skin at the strip of `WIDC_COMMER_BANNER1`. */
  #installBanner(): void {
    const at = this.getWndCtrl(WIDC_COMMER_BANNER1)?.rect;
    if (!at) return;
    const path = `theme/${NOTICE_BANNER.toLowerCase()}`;
    this.afterSkinImages = [{ path, mode: 'exact' }];
    this.afterSkin = (ctx) => {
      ctx.blit(
        path,
        at.l + this.rectClient.l - this.rectWindow.l,
        at.t + this.rectClient.t - this.rectWindow.t,
        'exact',
      );
    };
    this.requestBake();
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    if (msg === Wnm.CLICKED) {
      if (id === WIDC_CHECK1) {
        this.#ports().setNotice(!this.#ports().notice());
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
