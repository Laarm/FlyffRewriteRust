// The model viewer of the window catalog (`BUILT_CONTROLLERS` of `catalog.ts`, WP-UI-67): `APP_MODEL_VIEW` becomes `built`. An applet is created by a registry factory and cannot be a chunk
// (`ui/NOTES.md` "Lazy window chunks"): the loader hands the class over (the constructor defaults to the null ports).
import type { WndCtor } from '../../catalog';
import { WndModelView } from './WndModelView';

export const MODELVIEW_CONTROLLERS: Readonly<Record<string, () => Promise<WndCtor>>> = {
  APP_MODEL_VIEW: () => Promise.resolve(WndModelView),
};
