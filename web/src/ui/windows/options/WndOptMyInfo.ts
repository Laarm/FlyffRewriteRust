// `WndOptMyInfo` (`APP_OPTION_MYINFO`, 1065, 304 x 304; `CWndOptMyInfo`, `WndOption.cpp:1480-1566`; task ui-options, WP-UI-65): V15's window is
// an empty shell that shows design captions ("Mr. Travis", "34", "Game development", "Thanks Everyone!") and sends nothing. The web shows
// the own character name in `WIDC_CHAR_NAME`, blanks the placeholder statics, disables the "Closed" checks and the two buttons, and sends nothing.
// An applet (`/open WndOptMyInfo`).

import { APP_OPTION_MYINFO } from '../../../gen/defs/resdata';
import type { Button } from '../../controls/Button';
import type { EditCtrl } from '../../controls/EditCtrl';
import type { Static } from '../../controls/Static';
import { WndNeuz } from '../../wnd/WndNeuz';
import type { OptionsPorts } from './ports';

const BLANK_STATICS = ['WIDC_REAL_NAME', 'WIDC_REAL_AGE', 'WIDC_REAL_GENDER', 'WIDC_REAL_JOB'];
const DISABLED = [
  'WIDC_CHECK_CHAR_NAME',
  'WIDC_CHECK_REAL_NAME',
  'WIDC_CHECK_REAL_AGE',
  'WIDC_CHECK_REAL_GENDER',
  'WIDC_CHECK_REAL_JOB',
  'WIDC_OK',
  'WIDC_CANCEL',
];

export class WndOptMyInfo extends WndNeuz {
  readonly appId = APP_OPTION_MYINFO;
  readonly #ports: () => OptionsPorts;

  constructor(ports: () => OptionsPorts) {
    super();
    this.#ports = ports;
  }

  get nameStatic(): Static | null {
    return this.getDlgItemByName<Static>('WIDC_CHAR_NAME');
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.nameStatic?.setTitle(this.#ports().characterName?.() ?? '');
    for (const n of BLANK_STATICS) this.getDlgItemByName<Static>(n)?.setTitle('');
    this.getDlgItemByName<EditCtrl>('WIDC_INTRODUCTION')?.setString('');
    for (const n of DISABLED) this.getDlgItemByName<Button>(n)?.enableWindow(false);
    this.moveParentCenter();
  }
}
