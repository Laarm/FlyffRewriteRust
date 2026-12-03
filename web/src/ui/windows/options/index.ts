// `OptionWindowsService` (`ui.optionWindows`, Plan/42 §19.4 Q; WP-UI-64, WP-UI-65): the options window and its secondary windows.
//
//   ui.optionWindows.setPorts(ports)      45 (`features/options`): the rows of the registry and the setter, installed once the feature exists
//   (applets)   APP_OPTIONEX (start menu "Options", `/open WndOption`), APP_OPTION_SOUND, APP_OPTION_WINDOW, APP_OPTION_MYINFO open through the applet registry
//   ui.optionWindows.open(app)            the same shell the start menu opens; `APP_OPTEX_ETC` / `APP_OPTEX_SOUND` (no applet row, V15 never opens them) are built directly
//   ui.optionWindows.points()             the centres of the bound controls, slider knobs and tab headers (the probe's `optionsPoints`)
//
// The ports are a stable object (`ports`): the windows read it at the moment of use, so ports installed later reach the windows that are open.
// (`ui.options` is the taken `UiOptionsStore`; this service is `optionWindows`.)

import {
  APP_OPTEX_AV12,
  APP_OPTEX_ETC,
  APP_OPTEX_GAME12,
  APP_OPTEX_SOUND,
  APP_OPTIONEX,
  APP_OPTION_MYINFO,
  APP_OPTION_SOUND,
  APP_OPTION_WINDOW,
} from '../../../gen/defs/resdata';
import { Button } from '../../controls/Button';
import type { Point } from '../../layout/geometry';
import type { WindowManager } from '../../wm/WindowManager';
import type { WndNeuz } from '../../wnd/WndNeuz';
import { knobX } from './slider';
import { type OptionsBoundPage } from './OptionsBoundPage';
import { flowsOnAdvanced } from './OptionsAdvancedPage';
import { WndOptEtc } from './WndOptEtc';
import { WndOptExSound } from './WndOptExSound';
import { WndOptMyInfo } from './WndOptMyInfo';
import { WndOptSound } from './WndOptSound';
import { WndOptWindow } from './WndOptWindow';
import { WndTotalOption } from './WndTotalOption';
import { NULL_OPTIONS_PORTS, type OptionsPorts } from './ports';

export * from './ports';
export { WndTotalOption } from './WndTotalOption';
export { OptionsBoundPage } from './OptionsBoundPage';
export { OptionsAdvancedPage } from './OptionsAdvancedPage';
export { WndOptEtc } from './WndOptEtc';
export { WndOptExSound } from './WndOptExSound';
export { WndOptSound } from './WndOptSound';
export { WndOptWindow } from './WndOptWindow';
export { WndOptMyInfo } from './WndOptMyInfo';
export { applyLayoutBinds } from './OptionsBound';
export * from './slider';

export interface OptionWindowDeps {
  readonly wm: WindowManager;
  readonly getText: (tid: number) => string;
}

/** The `APP_` ids the service opens, by name (`openByName`, the probe). */
export const OPTION_APPS: Readonly<Record<string, number>> = {
  APP_OPTIONEX,
  APP_OPTEX_AV12,
  APP_OPTEX_GAME12,
  APP_OPTEX_ETC,
  APP_OPTEX_SOUND,
  APP_OPTION_SOUND,
  APP_OPTION_WINDOW,
  APP_OPTION_MYINFO,
};

/** A point in the virtual UI pixels of the root. */
export type Pt = Point;

export interface OptionsPoints {
  /** The tab headers of the open options window (empty when it is closed). */
  tabs: Partial<Record<'video' | 'game' | 'advanced', Pt>>;
  /** The centre of every bound layout control of the open option windows, by `WIDC_` name. */
  controls: Record<string, Pt>;
  /** The slider knobs of the open option windows, by row id. */
  knobs: Record<string, Pt>;
  /** Every visible row of the Advanced page by control id (empty unless the Advanced tab is selected). */
  rows: Record<string, { x: number; y: number; choices?: Pt[] }>;
  /** The state of the check boxes and radios of the open option windows, by `WIDC_` name. */
  checked: Record<string, boolean>;
  /** The UI-scale combo of the game page and, while its list is open, the centre of every item of the list (in list order). */
  scaleCombo: Pt | null;
  scaleItems: Pt[];
}

export class OptionWindowsService {
  readonly #wm: WindowManager;
  readonly #getText: (tid: number) => string;
  #ports: OptionsPorts = NULL_OPTIONS_PORTS;
  #off: (() => void) | null = null;
  readonly #listeners = new Set<() => void>();
  /** The stable ports the windows read: delegates to the installed ones. */
  readonly ports: OptionsPorts;

  constructor(deps: OptionWindowDeps) {
    this.#wm = deps.wm;
    this.#getText = deps.getText;
    this.ports = {
      rows: () => this.#ports.rows(),
      subscribe: (fn) => {
        this.#listeners.add(fn);
        return () => {
          this.#listeners.delete(fn);
        };
      },
      set: (id, value) => {
        this.#ports.set(id, value);
      },
      text: (tid) => this.#ports.text(tid) || this.#getText(tid),
      characterName: () => this.#ports.characterName?.() ?? '',
    };
    const applets = deps.wm.applets;
    applets.register({ app: APP_OPTIONEX, factory: () => new WndTotalOption(() => this.ports) });
    applets.register({ app: APP_OPTION_SOUND, factory: () => new WndOptSound(() => this.ports) });
    applets.register({ app: APP_OPTION_WINDOW, factory: () => new WndOptWindow(() => this.ports) });
    applets.register({ app: APP_OPTION_MYINFO, factory: () => new WndOptMyInfo(() => this.ports) });
  }

  /** Installs the ports of 45 (the open windows follow: their rows are projected again). */
  setPorts(ports: OptionsPorts): void {
    this.#off?.();
    this.#ports = ports;
    this.#off = ports.subscribe(() => {
      this.#notify();
    });
    this.#notify();
  }

  #notify(): void {
    for (const fn of [...this.#listeners]) fn();
  }

  // ---- opening ---------------------------------------------------------------------------------------------------------------

  /** Opens an option window by id: the applets through the registry, the two layouts V15 never opens on their own directly. */
  open(app: number): WndNeuz | null {
    switch (app) {
      case APP_OPTEX_ETC:
        return this.#wm.open(APP_OPTEX_ETC, () => new WndOptEtc(() => this.ports));
      case APP_OPTEX_SOUND:
        return this.#wm.open(APP_OPTEX_SOUND, () => new WndOptExSound(() => this.ports));
      default:
        return this.#wm.open(app);
    }
  }

  /** `open` by `APP_` name; `false` for a name this service does not own. */
  openByName(name: string): boolean {
    const id = OPTION_APPS[name];
    if (id === undefined) return false;
    return this.open(id) !== null;
  }

  /** The `APP_` names of the option windows that are open now. */
  openFlags(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const [name, id] of Object.entries(OPTION_APPS)) out[name] = this.#wm.isOpen(id);
    return out;
  }

  options(): WndTotalOption | null {
    const w = this.#wm.get(APP_OPTIONEX);
    return w instanceof WndTotalOption ? w : null;
  }
  sound(): WndOptSound | null {
    const w = this.#wm.get(APP_OPTION_SOUND);
    return w instanceof WndOptSound ? w : null;
  }
  etc(): WndOptEtc | null {
    const w = this.#wm.get(APP_OPTEX_ETC);
    return w instanceof WndOptEtc ? w : null;
  }
  exSound(): WndOptExSound | null {
    const w = this.#wm.get(APP_OPTEX_SOUND);
    return w instanceof WndOptExSound ? w : null;
  }
  window(): WndOptWindow | null {
    const w = this.#wm.get(APP_OPTION_WINDOW);
    return w instanceof WndOptWindow ? w : null;
  }
  myInfo(): WndOptMyInfo | null {
    const w = this.#wm.get(APP_OPTION_MYINFO);
    return w instanceof WndOptMyInfo ? w : null;
  }

  // ---- the probe ---------------------------------------------------------------------------------------------------------------

  /** The centres (virtual UI pixels of the root) that a Playwright spec clicks: the controls are not reachable by `controlPoint` (pages, custom canvases, rows). */
  points(): OptionsPoints {
    const out: OptionsPoints = {
      tabs: {},
      controls: {},
      knobs: {},
      rows: {},
      checked: {},
      scaleCombo: null,
      scaleItems: [],
    };
    const win = this.options();
    if (win) {
      const tab = win.tab;
      if (tab) {
        const r = tab.getScreenRect();
        const n = Math.max(1, tab.getItemCount());
        const w = (r.r - r.l) / n;
        // the strip of a tab control is at the BOTTOM of its rect (18 px high)
        (['video', 'game', 'advanced'] as const).forEach((key, i) => {
          out.tabs[key] = { x: Math.round(r.l + w * i + w / 2), y: Math.round(r.b - 9) };
        });
      }
      const shown = tab?.getCurSel() ?? 0;
      if (win.videoPage && shown === 0) this.#pagePoints(win.videoPage, out);
      if (win.gamePage && shown === 1) {
        this.#pagePoints(win.gamePage, out);
        const combo = win.gamePage.scaleCombo;
        if (combo) {
          const r = combo.getScreenRect();
          out.scaleCombo = { x: Math.round((r.l + r.r) / 2), y: Math.round((r.t + r.b) / 2) };
          const popup = combo.popup;
          const list = popup?.list;
          if (popup?.isVisible() === true && list) {
            const origin = list.getScreenRect();
            for (let i = 0; i < list.getCount(); i += 1) {
              const ir = list.itemRect(i);
              if (ir) {
                out.scaleItems.push({
                  x: Math.round(origin.l + (ir.l + ir.r) / 2),
                  y: Math.round(origin.t + (ir.t + ir.b) / 2),
                });
              }
            }
          }
        }
      }
      const adv = win.advancedPage;
      if (adv && shown === 2) {
        const origin = adv.getScreenRect();
        for (const b of adv.built) {
          if (!flowsOnAdvanced(b.row)) continue;
          const abs = (p: Pt): Pt => ({
            x: Math.round(origin.l + p.x),
            y: Math.round(origin.t + p.y),
          });
          const entry: { x: number; y: number; choices?: Pt[] } = abs(b.point);
          if (b.choicePoints.length > 0) entry.choices = b.choicePoints.map(abs);
          out.rows[b.row.id] = entry;
          if (b.slot) {
            const s = adv.bank?.all().find((x) => x.slot === b.slot);
            if (s) {
              const kx = knobX(s.step, s.width, s.division);
              out.knobs[b.row.id] = {
                x: Math.round(origin.l + s.left + kx + 8),
                y: Math.round(origin.t + s.top + s.height / 2),
              };
            }
          }
        }
      }
    }
    for (const shell of [this.etc(), this.exSound(), this.window()]) {
      if (shell?.binder) this.#shellPoints(shell, out);
    }
    return out;
  }

  #pagePoints(page: OptionsBoundPage, out: OptionsPoints): void {
    const origin = page.getScreenRect();
    for (const c of page.controls) {
      if (c.name === '' || !c.isVisible()) continue;
      const r = c.getScreenRect();
      out.controls[c.name] = { x: Math.round((r.l + r.r) / 2), y: Math.round((r.t + r.b) / 2) };
      if (c instanceof Button) out.checked[c.name] = c.getCheck() === 1;
    }
    for (const s of page.binder?.sliders() ?? []) {
      const kx = knobX(s.step, s.width, s.division);
      out.knobs[s.rowId] = {
        x: Math.round(origin.l + s.left + kx + 8),
        y: Math.round(origin.t + s.top + s.height / 2),
      };
    }
  }

  #shellPoints(shell: WndNeuz, out: OptionsPoints): void {
    for (const c of shell.controls) {
      if (c.name === '' || !c.isVisible()) continue;
      const r = c.getScreenRect();
      out.controls[c.name] = { x: Math.round((r.l + r.r) / 2), y: Math.round((r.t + r.b) / 2) };
      if (c instanceof Button) out.checked[c.name] = c.getCheck() === 1;
    }
  }
}
