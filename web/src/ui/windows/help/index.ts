// `HelpWindowsService` (`ui.help`, Plan/42 §19.4 R, 45 §27.4-§27.5; WP-UI-66): the help family and the login notice window.
//
//   ui.help.setPorts(ports)           45 (`features/notice`): the lazy `help` bundle, the options `ui.tips` / `ui.notice` and the stored notice hash
//   (applets)   APP_INFO_NOTICE (start menu "Information > Notice", `/open WndInfoNotice`), APP_HELPER_HELP (`/open WndHelpHelp`), APP_HELPER_TIP, APP_HELPER_FAQ open through the registry
//   ui.help.openInstant(key)          APP_HELP_INSTANT: ONE window at a time, replaced by every call (the compiled `__HELP_BUG_FIX` branch); the "?" title-bar button calls it through `wm.helpInstant`
//   ui.help.openHelp / openFaq / openTip / openNotice   the four applets (an open one is focused)
//   ui.help.state() / points()        the probe: the open windows and the CSS-independent centres of the visible tree rows
//
// The ports are a stable object: the windows read it at the moment of use, so ports installed later reach the windows that are open.

import {
  APP_HELP_INSTANT,
  APP_HELPER_FAQ,
  APP_HELPER_HELP,
  APP_HELPER_TIP,
  APP_INFO_NOTICE,
} from '../../../gen/defs/resdata';
import type { WindowManager } from '../../wm/WindowManager';
import { type HelpData, type HelpPorts, NULL_HELP_PORTS } from './ports';
import { WndHelpFAQ } from './WndHelpFAQ';
import { WndHelpHelp } from './WndHelpHelp';
import { WndHelpInstant } from './WndHelpInstant';
import { WndHelpTip } from './WndHelpTip';
import { WndInfoNotice } from './WndInfoNotice';

export * from './ports';
export { WndHelpFAQ, FAQ_QUESTION_COLOR } from './WndHelpFAQ';
export { WndHelpHelp, HELP_HEADING_COLOR } from './WndHelpHelp';
export { WndHelpInstant } from './WndHelpInstant';
export { WndHelpTip, TIP_COLOR } from './WndHelpTip';
export { WndInfoNotice, NOTICE_BANNER } from './WndInfoNotice';

export interface HelpWindowDeps {
  readonly wm: WindowManager;
}

/** The `APP_` ids of the family. */
export const HELP_APPS: readonly number[] = [
  APP_HELP_INSTANT,
  APP_HELPER_FAQ,
  APP_HELPER_HELP,
  APP_HELPER_TIP,
  APP_INFO_NOTICE,
];

/** What the probe `features.help()` reads (`null` per closed window). */
export interface HelpWindowState {
  instant: { key: string; text: string; serial: number } | null;
  help: { selected: string | null; text: string } | null;
  faq: { selected: string | null; text: string } | null;
  tip: { index: number; text: string; checked: boolean } | null;
  notice: { text: string; checked: boolean } | null;
}

/** A row of the visible help tree in client-free root coordinates (virtual UI pixels). */
export interface HelpTreePoint {
  key: string;
  depth: number;
  open: boolean;
  icon: { x: number; y: number };
  text: { x: number; y: number };
}

export class HelpWindowsService {
  readonly #wm: WindowManager;
  #ports: HelpPorts = NULL_HELP_PORTS;
  #serial = 0;
  /** The stable ports the windows read: delegates to the installed ones. */
  readonly ports: HelpPorts;

  constructor(deps: HelpWindowDeps) {
    this.#wm = deps.wm;
    this.ports = {
      data: () => this.#ports.data(),
      load: () => this.#ports.load(),
      extraTopics: () => this.#ports.extraTopics(),
      tips: () => this.#ports.tips(),
      setTips: (on) => {
        this.#ports.setTips(on);
      },
      notice: () => this.#ports.notice(),
      setNotice: (on) => {
        this.#ports.setNotice(on);
      },
      noticeSeen: (text) => {
        this.#ports.noticeSeen(text);
      },
    };
    const applets = deps.wm.applets;
    applets.register({ app: APP_INFO_NOTICE, factory: () => new WndInfoNotice(() => this.ports) });
    applets.register({ app: APP_HELPER_HELP, factory: () => new WndHelpHelp(() => this.ports) });
    applets.register({ app: APP_HELPER_TIP, factory: () => new WndHelpTip(() => this.ports) });
    applets.register({ app: APP_HELPER_FAQ, factory: () => new WndHelpFAQ(() => this.ports) });
    // the "?" button of every frame with a help key (`WTBID_HELP`)
    deps.wm.helpInstant = (key) => {
      this.openInstant(key);
    };
  }

  /** Installs the ports of 45 (`features/notice`). */
  setPorts(ports: HelpPorts): void {
    this.#ports = ports;
  }

  /** The bundle as the windows see it (`null` while it is not in). */
  data(): HelpData | null {
    return this.#ports.data();
  }

  // ---- opening ---------------------------------------------------------------------------------------------------------------

  /**
   * `CWndNeuz::OnChildNotify( WIDC_HELP )`: with `__HELP_BUG_FIX` the old window is deleted first (`SAFE_DELETE( m_pWndHelpInstant )`), so every click shows a
   * new window, even for the same key. A key without a topic opens an empty window (KEEP).
   */
  openInstant(key: string): WndHelpInstant | null {
    const old = this.#wm.get(APP_HELP_INSTANT);
    if (old) {
      old.destroy();
      this.#wm.flushDestroyed();
    }
    this.#serial += 1;
    const serial = this.#serial;
    return this.#wm.open(APP_HELP_INSTANT, () => new WndHelpInstant(() => this.ports, key, serial));
  }

  openHelp(): WndHelpHelp | null {
    return this.#wm.open<WndHelpHelp>(APP_HELPER_HELP);
  }
  openFaq(): WndHelpFAQ | null {
    return this.#wm.open<WndHelpFAQ>(APP_HELPER_FAQ);
  }
  openTip(): WndHelpTip | null {
    return this.#wm.open<WndHelpTip>(APP_HELPER_TIP);
  }
  openNotice(): WndInfoNotice | null {
    return this.#wm.open<WndInfoNotice>(APP_INFO_NOTICE);
  }

  isOpen(app: number): boolean {
    return this.#wm.isOpen(app);
  }
  closeAll(): void {
    for (const app of HELP_APPS) this.#wm.close(app);
  }

  // ---- the windows ------------------------------------------------------------------------------------------------------------

  instant(): WndHelpInstant | null {
    const w = this.#wm.get(APP_HELP_INSTANT);
    return w instanceof WndHelpInstant ? w : null;
  }
  help(): WndHelpHelp | null {
    const w = this.#wm.get(APP_HELPER_HELP);
    return w instanceof WndHelpHelp ? w : null;
  }
  faq(): WndHelpFAQ | null {
    const w = this.#wm.get(APP_HELPER_FAQ);
    return w instanceof WndHelpFAQ ? w : null;
  }
  tip(): WndHelpTip | null {
    const w = this.#wm.get(APP_HELPER_TIP);
    return w instanceof WndHelpTip ? w : null;
  }
  notice(): WndInfoNotice | null {
    const w = this.#wm.get(APP_INFO_NOTICE);
    return w instanceof WndInfoNotice ? w : null;
  }

  // ---- the probe -------------------------------------------------------------------------------------------------------------

  state(): HelpWindowState {
    const instant = this.instant();
    const help = this.help();
    const faq = this.faq();
    const tip = this.tip();
    const notice = this.notice();
    return {
      instant: instant ? { key: instant.key, text: instant.rawText, serial: instant.serial } : null,
      help: help ? { selected: help.selected, text: help.rawText } : null,
      faq: faq ? { selected: faq.selected, text: faq.answer } : null,
      tip: tip
        ? { index: tip.index, text: tip.tip, checked: (tip.check?.getCheck() ?? 0) !== 0 }
        : null,
      notice: notice ? { text: notice.rawText, checked: notice.checked } : null,
    };
  }

  /** The centres (virtual UI pixels of the root) of the visible rows of the open tree help: tree nodes are not controls, so `controlPoint` cannot find them. */
  points(): HelpTreePoint[] {
    const tree = this.help()?.tree;
    if (!tree) return [];
    const origin = tree.getScreenClientRect();
    const out: HelpTreePoint[] = [];
    for (const row of tree.rows()) {
      const clientH = origin.b - origin.t;
      if (row.text.b > clientH || row.text.t < 0) continue; // scrolled out of the control
      out.push({
        key: row.node.keyword,
        depth: row.depth,
        open: row.node.open,
        icon: {
          x: Math.round(origin.l + (row.icon.l + row.icon.r) / 2),
          y: Math.round(origin.t + (row.icon.t + row.icon.b) / 2),
        },
        text: {
          x: Math.round(origin.l + (row.text.l + row.text.r) / 2),
          y: Math.round(origin.t + (row.text.t + row.text.b) / 2),
        },
      });
    }
    return out;
  }
}
