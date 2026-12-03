// The option windows of the window catalog (`BUILT_CONTROLLERS` of `catalog.ts`, WP-UI-64, WP-UI-65): the options window `APP_OPTIONEX` with its two tab
// pages, and the five secondary layouts. Shells take their ports as arguments (the catalog's fixture opener passes none: the constructors default to
// the null ports), so the loaders hand the classes over as they are.
import type { WndCtor } from '../../catalog';
import { OptionsBoundPage } from './OptionsBoundPage';
import { WndOptEtc } from './WndOptEtc';
import { WndOptExSound } from './WndOptExSound';
import { WndOptMyInfo } from './WndOptMyInfo';
import { WndOptSound } from './WndOptSound';
import { WndOptWindow } from './WndOptWindow';
import { WndTotalOption } from './WndTotalOption';

export const OPTIONS_CONTROLLERS: Readonly<Record<string, () => Promise<WndCtor>>> = {
  APP_OPTIONEX: () => Promise.resolve(WndTotalOption),
  APP_OPTEX_AV12: () => Promise.resolve(OptionsBoundPage),
  APP_OPTEX_GAME12: () => Promise.resolve(OptionsBoundPage),
  APP_OPTEX_ETC: () => Promise.resolve(WndOptEtc),
  APP_OPTEX_SOUND: () => Promise.resolve(WndOptExSound),
  APP_OPTION_SOUND: () => Promise.resolve(WndOptSound),
  APP_OPTION_WINDOW: () => Promise.resolve(WndOptWindow),
  APP_OPTION_MYINFO: () => Promise.resolve(WndOptMyInfo),
};
