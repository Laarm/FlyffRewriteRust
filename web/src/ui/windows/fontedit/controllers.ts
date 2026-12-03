// The font editor of the window catalog (`BUILT_CONTROLLERS` of `catalog.ts`, WP-UI-67): `APP_FONTEDIT` becomes `built`. V15 builds it with `new` (it is not an applet) and binds it to a text control; the
// constructor takes the target, so the catalog's fixture opener (which builds a shell without arguments) gets a stand-in edit through the loader.
import type { WndCtor } from '../../catalog';
import { WndFontEdit } from './WndFontEdit';

export const FONTEDIT_CONTROLLERS: Readonly<Record<string, () => Promise<WndCtor>>> = {
  APP_FONTEDIT: () => Promise.resolve(WndFontEdit),
};
