// The GM windows of the window catalog (`BUILT_CONTROLLERS` of `catalog.ts`, WP-UI-67): the create-item window and the indirect-talk window become `built`. V15 builds both with `new` (they are not applets); the
// constructors default to the null ports, so the loaders hand the classes over as they are.
import type { WndCtor } from '../../catalog';
import { WndAdminCreateItem } from './WndAdminCreateItem';
import { WndIndirectTalk } from './WndIndirectTalk';

export const GM_CONTROLLERS: Readonly<Record<string, () => Promise<WndCtor>>> = {
  APP_ADMIN_CREATEITEM: () => Promise.resolve(WndAdminCreateItem),
  APP_ADMIN_INDIRECT_TALK: () => Promise.resolve(WndIndirectTalk),
};
