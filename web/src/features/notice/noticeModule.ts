// The help and notice feature (Plan/45 §27.4-§27.5, WP-CFEAT-49 notice part; task ui-help-gm): the ports of the help windows (`ui.help.setPorts`: the lazy `help` bundle, `ui.tips`, `ui.notice`, the stored hash,
// the web-only tree node), the login notice at world entry and the probe (`features.help()`, `features.helpPoints()`).
//
// The notice opens in `OpenField` of V15 (`WndManager.cpp:2236-2258`); here at the SAME entry test as the HUD module (`screen.s === 'InGame'`, `previous.s !== 'InGame'`, neither side `Reconnecting`):
//   * `ui.notice` off and no stored hash: nothing could open and nothing is fetched (the e2e and rig seeds);
//   * else the `help` bundle is ensured, then, still in the world, the text is `HelpBundle.notice` and its hash `noticeHash( text )`; the window opens when `ui.notice` is on or when a stored hash differs
//     from this one (the text changed since the player last saw it: `ui.notice` is set first); an empty or whitespace-only text never opens it; a rejected load leaves it closed (logged once).
// The window stores `ui.noticeSeenHash` itself, at every opening (`ports.noticeSeen`, the V15 `m_tNoticeTime`).

import type { ClientContext } from '../../app/context';
import { nonCapturableKeysText } from '../../input/helpText';
import type { HelpData, HelpPorts } from '../../ui/windows/help/ports';
import { type FeatureModule, fullUi } from '../common/module';
import { addProbeMember } from '../common/probe';
import { setOptionByPath } from '../options/store';
import { helpSourceOf } from './helpData';
import { noticeHash } from './hash';

/** The web-only tree node of the help (not in V15): "Keys the browser keeps" (`input/helpText.ts`). */
export const BROWSER_KEYS_NODE = 'Keys the browser keeps';

export const noticeModule: FeatureModule = {
  id: 'notice',
  milestone: 8,
  register(fc) {
    const ctx = fc.app;
    const options = fc.options;
    const source = helpSourceOf(ctx);
    const installed = new WeakSet<object>();

    const ports: HelpPorts = {
      data: (): HelpData | null => source.data(),
      load: () => source.load(),
      extraTopics: () => [{ key: BROWSER_KEYS_NODE, text: nonCapturableKeysText() }],
      tips: () => options.getState().ui.tips,
      setTips: (on) => {
        setOptionByPath(options, 'ui.tips', on);
      },
      notice: () => options.getState().ui.notice,
      setNotice: (on) => {
        setOptionByPath(options, 'ui.notice', on);
      },
      noticeSeen: (text) => {
        if (text.trim() === '') return;
        const hash = noticeHash(text);
        if (options.getState().ui.noticeSeenHash !== hash) {
          setOptionByPath(options, 'ui.noticeSeenHash', hash);
        }
      },
    };

    /** Installs the ports once the UI exists (it is built at boot step B5, possibly after this module registered). */
    const ensureUi = (): void => {
      const ui = fullUi(ctx);
      if (!ui || installed.has(ui)) return;
      installed.add(ui);
      ui.help.setPorts(ports);
    };
    ctx.tickSystems.register('notice.ports', ensureUi);

    /** The world is entered (not a reattach): the login notice, when it is wanted. */
    const onWorldEntry = (): void => {
      ensureUi();
      const o = options.getState().ui;
      if (!o.notice && o.noticeSeenHash === '') return;
      void source.load().then((bundle) => {
        if (!bundle || ctx.machine.screen.s !== 'InGame') return;
        const text = bundle.notice;
        if (text.trim() === '') return; // an empty text never opens the window by itself
        const now = options.getState().ui;
        const changed = now.noticeSeenHash !== '' && now.noticeSeenHash !== noticeHash(text);
        if (!now.notice && !changed) return;
        if (!now.notice) setOptionByPath(options, 'ui.notice', true);
        fullUi(ctx)?.help.openNotice();
      });
    };

    ctx.machine.subscribe((screen, previous) => {
      ensureUi();
      const reattach = previous.s === 'Reconnecting' || screen.s === 'Reconnecting';
      if (screen.s === 'InGame' && previous.s !== 'InGame' && !reattach) onWorldEntry();
    });

    registerHelpProbe(ctx);
  },
};

/** The CSS-pixel centre of a point of the UI root (the UI is scaled and may sit in the middle of the page). */
function cssPoint(ctx: ClientContext): (p: { x: number; y: number }) => { x: number; y: number } {
  const ui = fullUi(ctx);
  const scale = ui?.scaler.get().scale ?? 1;
  const root =
    typeof document === 'undefined'
      ? null
      : document.querySelector('[data-testid="ui-root"]')?.getBoundingClientRect();
  return (p) => ({
    x: Math.round((root?.left ?? 0) + p.x * scale),
    y: Math.round((root?.top ?? 0) + p.y * scale),
  });
}

function registerHelpProbe(ctx: ClientContext): void {
  addProbeMember(ctx, 'help', () => fullUi(ctx)?.help.state() ?? null);
  addProbeMember(ctx, 'helpPoints', () => {
    const ui = fullUi(ctx);
    if (!ui) return [];
    const css = cssPoint(ctx);
    return ui.help.points().map((p) => ({ ...p, icon: css(p.icon), text: css(p.text) }));
  });
}
