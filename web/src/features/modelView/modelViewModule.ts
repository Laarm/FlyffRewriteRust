// The model viewer feature (Plan/45 §27.7, WP-CFEAT-49 model-viewer part; task ui-help-gm): the ports of `ui.modelView` (the own look, the item rows, the preview renderer of the core windows) and the probe
// `features.modelView()` = `{ open, subjectKind, equip: [[part, itemId] ...], view }`. The trigger is a right double click on an item grid slot (`wm.modelViewItem`, installed by the service); the feature switch
// `features.model_view` and the open smelt-safety window are checked there.

import { type FeatureModule, fullUi } from '../common/module';
import { addProbeMember } from '../common/probe';
import { corePreviewPortOf } from '../character/window/previews';
import { ownSubject, tryPropOf } from './subject';

export const modelViewModule: FeatureModule = {
  id: 'modelView',
  milestone: 8,
  register(fc) {
    const ctx = fc.app;
    const installed = new WeakSet<object>();

    /** Installs the ports once the UI exists (it is built at boot step B5, possibly after this module registered). */
    const ensureUi = (): void => {
      const ui = fullUi(ctx);
      if (!ui || installed.has(ui)) return;
      installed.add(ui);
      ui.modelView.setPorts({
        own: () => ownSubject(ctx),
        prop: (id) => tryPropOf(ctx, id),
        previews: () => corePreviewPortOf(ctx),
      });
    };
    ctx.tickSystems.register('modelView.ports', ensureUi);
    ctx.machine.subscribe(() => {
      ensureUi();
    });

    addProbeMember(ctx, 'modelView', () => fullUi(ctx)?.modelView.state() ?? null);
  },
};
