// The feature groups of the ui-options task (WP-UI-64/65, WP-CFEAT-47, WP-INPUT-18, WP-CLIENT-35) as handler modules of `app/features.ts`
// (`FEATURE_MODULES`): `options` (the registry, the shipped groups, the projection to the option windows, the probe) and `options.layoutsync`
// (the `flyff.ui.v1.reginfo` mirror on the server). Both on `createFeatureContext(ctx, 'options')`; no `FeatureId` is added.
// Registered after the M7 groups: the privacy, PvP, inspection and mask sources read the chat, messenger, pvp, inspect and inventory features
// of earlier groups at the moment of use.

import type { HandlerModule } from '../app/features';
import { createFeatureContext } from './common/module';
import { layoutSyncModule } from './layoutsync/layoutSyncModule';
import { registerOptions } from './options/optionsModule';

export const optionsHandlerModule: HandlerModule = {
  id: 'options',
  register(ctx) {
    registerOptions(createFeatureContext(ctx, 'options'));
  },
};

export const OPTIONS_M8_FEATURE_MODULES: readonly HandlerModule[] = [
  optionsHandlerModule,
  layoutSyncModule,
];
