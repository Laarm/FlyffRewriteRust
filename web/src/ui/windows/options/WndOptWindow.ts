// `WndOptWindow` (`APP_OPTION_WINDOW`, 163, 192 x 192; `CWndOptWindow`, `WndOption.cpp:1397-1478`; task ui-options, WP-UI-65): `WIDC_CHECK`
// "Transparent Window" is `ui.windowAlpha` (128 / 255); the three window-effect radios keep a session-only value (V15 stored `m_nWindowEffect`
// and nothing ever read it: KEEP, not persisted); the unlabeled `WIDC_CONTROL1` button is hidden. An applet (`/open WndOptWindow`).

import { APP_OPTION_WINDOW } from '../../../gen/defs/resdata';
import { OptionsBoundWindow } from './OptionsBoundWindow';

export class WndOptWindow extends OptionsBoundWindow {
  readonly appId = APP_OPTION_WINDOW;
  protected readonly layoutName = 'APP_OPTION_WINDOW';

  protected override beforeBind(): void {
    const c = this.getDlgItemByName('WIDC_CONTROL1');
    c?.enableWindow(false);
    c?.setVisible(false);
  }
}
