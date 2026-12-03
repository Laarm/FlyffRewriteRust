// `WndOptEtc` (`APP_OPTEX_ETC`, 416, 456 x 310; task ui-options, WP-UI-64/65): the standalone shell of the "Etc." tab-page layout. V15 never
// opens it on its own (`__VER >= 12` builds only two tabs, `CWndOption` is the `__VER < 12` logic); it is built because WP-UI-64 lists it and
// the completeness audit must close. `CHECK1` window alpha, `CHECK2` instant help, `CHECK4` camera lock and `CHECK5` expand camera are
// live; every forced option (slang 0, chat command 0, interface 1, roll effect off: `HwOption.cpp:1109-1121`) is shown disabled in its
// forced state; the guide option (radios 9-11 and its heading) is hidden. Opened by `ui.optionWindows.open(APP_OPTEX_ETC)` only.

import { APP_OPTEX_ETC } from '../../../gen/defs/resdata';
import { OptionsBoundWindow } from './OptionsBoundWindow';

export class WndOptEtc extends OptionsBoundWindow {
  readonly appId = APP_OPTEX_ETC;
  protected readonly layoutName = 'APP_OPTEX_ETC';

  protected override beforeBind(): void {
    for (const n of ['WIDC_STATIC7', 'WIDC_RADIO9', 'WIDC_RADIO10', 'WIDC_RADIO11']) {
      const c = this.getDlgItemByName(n);
      c?.enableWindow(false);
      c?.setVisible(false);
    }
  }
}
