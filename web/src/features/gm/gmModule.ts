// The GM feature (Plan/45 §27.6, §29 row `gm`; WP-CFEAT-49, task ui-help-gm): the ports of the two GM windows, the browser conveniences of `/ci /id /ip /EscapeReset`, the GM inspection messages and `MoverFocusReq`,
// and the probe `features.gm()` = `{ authority, createItem, indirectTalk, fontEdit, inspect }` (a window entry is `null` while the window is closed). The GM gate is the STORED authority (`gmAuthority`): the server stays the judge.

import type { FeatureModule } from '../common/module';
import { addProbeMember } from '../common/probe';
import { fullUi } from '../common/module';
import { gmAuthority } from './authority';
import { registerConveniences } from './conveniences';
import { createGmPorts } from './createItemPorts';
import { gmInspectOf, registerInspect } from './inspect';
import { hasFontEditBuff } from './optionsTools';
import { TID_GAME_FONT_EDIT } from '../../gen/defs/text';

export const gmModule: FeatureModule = {
  id: 'gm',
  milestone: 8,
  register(fc) {
    const ctx = fc.app;
    const installed = new WeakSet<object>();
    const ports = createGmPorts(ctx);

    /** Installs the ports once the UI exists (it is built at boot step B5, possibly after this module registered). */
    const ensureUi = (): void => {
      const ui = fullUi(ctx);
      if (!ui || installed.has(ui)) return;
      installed.add(ui);
      ui.gm.setPorts(ports);
      // the "Letter Edit" menu of a writable edit appears only while the player has the Font Edit buff; its text is `TID_GAME_FONT_EDIT`
      ui.fontEdit.setPorts({
        available: () => hasFontEditBuff(ctx),
        menuText: () => fc.texts.text(TID_GAME_FONT_EDIT) || 'Letter Edit',
      });
    };
    ctx.tickSystems.register('gm.ports', ensureUi);
    ctx.machine.subscribe(() => {
      ensureUi();
    });

    registerConveniences(ctx);
    registerInspect(fc);

    addProbeMember(ctx, 'gm', () => {
      const w = fullUi(ctx)?.gm.state();
      return {
        authority: gmAuthority(ctx),
        createItem: w?.createItem ?? null,
        indirectTalk: w?.indirectTalk ?? null,
        fontEdit: fullUi(ctx)?.fontEdit.state() ?? null,
        inspect: gmInspectOf(ctx).entries(),
      };
    });
  },
};
