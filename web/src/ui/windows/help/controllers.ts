// The help and notice windows of the window catalog (`BUILT_CONTROLLERS` of `catalog.ts`, WP-UI-66): five layouts become `built`. The applets are created by registry factories and cannot be chunks
// (`ui/NOTES.md` "Lazy window chunks"), `APP_HELP_INSTANT` is built with `new` in V15 and takes its key through the service: the loaders hand the plain classes over (the constructors default to the null ports).
import type { WndCtor } from '../../catalog';
import { WndHelpFAQ } from './WndHelpFAQ';
import { WndHelpHelp } from './WndHelpHelp';
import { WndHelpInstant } from './WndHelpInstant';
import { WndHelpTip } from './WndHelpTip';
import { WndInfoNotice } from './WndInfoNotice';

export const HELP_CONTROLLERS: Readonly<Record<string, () => Promise<WndCtor>>> = {
  APP_INFO_NOTICE: () => Promise.resolve(WndInfoNotice),
  APP_HELPER_HELP: () => Promise.resolve(WndHelpHelp),
  APP_HELPER_TIP: () => Promise.resolve(WndHelpTip),
  APP_HELPER_FAQ: () => Promise.resolve(WndHelpFAQ),
  APP_HELP_INSTANT: () => Promise.resolve(WndHelpInstant),
};
