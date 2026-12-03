// The feature groups of the ui-help-gm task (WP-UI-66, WP-UI-67, WP-CFEAT-49) as handler modules of `app/features.ts` (`FEATURE_MODULES`): `help.notice` (the help windows' ports, the login notice, the
// "?" hook's windows and the probe; on `createFeatureContext( ctx, 'notice' )`: the handler-module id `notice` is the texts module's, so this one is `help.notice`). The model viewer (`modelView`) and the
// GM conveniences (`gm`) follow in the same list. No `FeatureId` is added. Registered after the options group.

import type { HandlerModule } from '../app/features';
import { createFeatureContext } from './common/module';
import { gmModule } from './gm/gmModule';
import { modelViewModule } from './modelView/modelViewModule';
import { noticeModule } from './notice/noticeModule';

export const helpNoticeHandlerModule: HandlerModule = {
  id: 'help.notice',
  register(ctx) {
    noticeModule.register(createFeatureContext(ctx, 'notice'));
  },
};

export const gmHandlerModule: HandlerModule = {
  id: 'gm',
  register(ctx) {
    gmModule.register(createFeatureContext(ctx, 'gm'));
  },
};

export const modelViewHandlerModule: HandlerModule = {
  id: 'modelView',
  register(ctx) {
    modelViewModule.register(createFeatureContext(ctx, 'modelView'));
  },
};

export const HELP_GM_M8_FEATURE_MODULES: readonly HandlerModule[] = [
  helpNoticeHandlerModule,
  modelViewHandlerModule,
  gmHandlerModule,
];
