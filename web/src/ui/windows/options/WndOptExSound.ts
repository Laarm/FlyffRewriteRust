// `WndOptExSound` (`APP_OPTEX_SOUND`, 694, 304 x 304; task ui-options, WP-UI-65): the standalone shell of the "Sound / Control" tab-page layout
// (style `WBS_MOVE | WBS_SOUND`: no caption and no texture, so on its own it gets the untextured fallback frame without a title bar). V15 never
// builds it (`CWndOptSound::Initialize` loads 694 through the old window); it is opened by `ui.optionWindows.open(APP_OPTEX_SOUND)` only (the
// probe, the gallery), it has no applet row. Voice on / off = `audio.voice` (V15 hides the voice radios unless `LANG_JAP`,
// `WndOption.cpp:434-445`; the web shows them because `audio.voice` is a web option), `CUSTOM1` the effect and `CUSTOM2` the BGM slider; the
// three mouse-speed radios are disabled and show the forced value (mouse speed 1 = "Middle").

import { APP_OPTEX_SOUND } from '../../../gen/defs/resdata';
import { OptionsBoundWindow } from './OptionsBoundWindow';

export class WndOptExSound extends OptionsBoundWindow {
  readonly appId = APP_OPTEX_SOUND;
  protected readonly layoutName = 'APP_OPTEX_SOUND';
}
