// `applyLayoutBinds(page, app, ports)` (task ui-options, WP-UI-64): pure application of data to a window built from one of the option
// layouts. For every row whose `binds` name this layout (`app`), it finds the layout controls by `WIDC_` name, sets the check / radio group
// (`setGroup(true)` on the first radio of a set, the C++ way) and the enabled / visible state, draws the sliders on their custom canvases,
// subscribes to the ports so that a change from elsewhere (the inventory mask box, the `F` toggle, a chat command, another tab) re-syncs
// the controls, and maps `Wnm.CLICKED` / the slider mouse to `ports.set(rowId, value)`; nothing else decides.
//
// Used by the two tab pages of `APP_OPTIONEX` (`OptionsBoundPage`) and by the standalone shells `WndOptEtc`, `WndOptExSound` and `WndOptWindow`.

import { rectHeight, rectWidth, type Point } from '../../layout/geometry';
import { Wnm } from '../../layout/styles';
import type { Button } from '../../controls/Button';
import type { Static } from '../../controls/Static';
import type { Shortcut } from '../../dnd/shortcut';
import type { PixelImage } from '../../skin/pixels';
import { MISSING } from '../../skin/images';
import { themePath } from '../../skin/images';
import type { WidcKey } from '../../layout/registry';
import type { WndBase } from '../../wnd/WndBase';
import type { WndNeuz } from '../../wnd/WndNeuz';
import { dragSlider, paintSlider, pressSlider } from './slider';
import { type OptionRowView, type OptionsPorts, rowsBoundTo } from './ports';

/** The theme files of the slider (`WndOption.cpp:887-888`). */
export const SLIDER_BAR_FILE = 'WndVolumeBar.tga';
export const SLIDER_KNOB_FILE = 'ButtSpin.tga';

export interface SliderState {
  readonly rowId: string;
  /** The custom-canvas slot name (a layout `WIDC_` name or a name chosen by the page). */
  readonly slot: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly division: number;
  step: number;
  enabled: boolean;
  visible: boolean;
}

/**
 * The sliders of one window: the state, the mouse (press on the knob = drag, press on the bar = one step), the capture and the paint on
 * the custom canvases. Shared by the layout-bound pages and the code-built Advanced page.
 */
export class SliderBank {
  readonly #host: WndNeuz;
  readonly #set: (rowId: string, step: number) => void;
  readonly #states = new Map<string, SliderState>();
  #images: { bar: PixelImage | null; knob: PixelImage | null } | null = null;
  #requested = false;
  #dragging: SliderState | null = null;
  #disposed = false;

  constructor(host: WndNeuz, set: (rowId: string, step: number) => void) {
    this.#host = host;
    this.#set = set;
  }

  /** Adds (or updates) a slider at a client rect; `dragging` sliders keep their local step until the release. */
  upsert(
    slot: string,
    rect: { l: number; t: number; r: number; b: number },
    row: OptionRowView,
  ): SliderState {
    let s = this.#states.get(slot);
    const step = typeof row.value === 'number' ? row.value : 0;
    if (s?.rowId !== row.id) {
      s = {
        rowId: row.id,
        slot,
        left: rect.l,
        top: rect.t,
        width: rectWidth(rect),
        height: rectHeight(rect),
        division: row.steps,
        step,
        enabled: row.enabled,
        visible: row.visible,
      };
      this.#states.set(slot, s);
      this.#ensureImages();
    } else if (this.#dragging !== s) {
      s.step = step;
    }
    s.enabled = row.enabled;
    s.visible = row.visible;
    this.#host.invalidate();
    return s;
  }

  remove(slot: string): void {
    const s = this.#states.get(slot);
    if (s && this.#dragging === s) this.#dragging = null;
    this.#states.delete(slot);
  }

  clear(): void {
    this.#states.clear();
    this.#dragging = null;
  }

  all(): readonly Readonly<SliderState>[] {
    return [...this.#states.values()];
  }

  #ensureImages(): void {
    if (this.#requested) return;
    this.#requested = true;
    const images = this.#host.env.images;
    void Promise.all([
      images.get(themePath(SLIDER_BAR_FILE), 'exact'),
      images.get(themePath(SLIDER_KNOB_FILE), 'exact'),
    ]).then(([bar, knob]) => {
      if (this.#disposed) return;
      this.#images = { bar: bar === MISSING ? null : bar, knob: knob === MISSING ? null : knob };
      this.#host.invalidate();
    });
  }

  press(pt: Point): boolean {
    for (const s of this.#states.values()) {
      if (!s.enabled || !s.visible) continue;
      const r = pressSlider(s.step, s.division, s.width, s.height, pt.x - s.left, pt.y - s.top);
      if (r.kind === 'none') continue;
      if (r.kind === 'drag') {
        this.#dragging = s;
        this.#host.setCapture();
      } else if (r.step !== s.step) {
        s.step = r.step;
        this.#set(s.rowId, s.step);
        this.#host.invalidate();
      }
      return true;
    }
    return false;
  }

  move(pt: Point): boolean {
    const s = this.#dragging;
    if (!s) return false;
    const next = dragSlider(s.step, s.division, s.width, pt.x - s.left);
    if (next !== s.step) {
      s.step = next;
      this.#set(s.rowId, s.step);
      this.#host.invalidate();
    }
    return true;
  }

  /** The press ended; `true` when a drag was running (the caller re-syncs from the ports). */
  release(): boolean {
    if (!this.#dragging) return false;
    this.#dragging = null;
    this.#host.releaseCapture();
    return true;
  }

  draw(slot: string, g: CanvasRenderingContext2D | null): boolean {
    const s = this.#states.get(slot);
    if (!s) return false;
    if (s.visible && g) {
      paintSlider(
        g,
        s.width,
        s.height,
        s.step,
        s.division,
        this.#images ?? { bar: null, knob: null },
      );
    }
    return true;
  }

  dispose(): void {
    this.#disposed = true;
    this.#dragging = null;
  }
}

export interface LayoutBinder {
  /** Re-reads the rows and applies them (also the ports' `subscribe` callback). */
  refresh(): void;
  /** The `OnChildNotify` of the host: `true` when the notification was a bound control's. */
  notify(msg: number, id: number, src: WndBase | Shortcut | null): boolean;
  /** The sliders' mouse (host `onLButtonDown` / `onMouseMove` / `onLButtonUp`); `true` when the point was a slider's. */
  press(pt: Point): boolean;
  move(pt: Point): boolean;
  release(): void;
  /** The host's `onDraw(id, ctx)`: paints the slider on that placeholder. */
  draw(id: string, g: CanvasRenderingContext2D | null): boolean;
  /** The sliders now (tests, probe points). */
  sliders(): readonly Readonly<SliderState>[];
  dispose(): void;
}

export function applyLayoutBinds(host: WndNeuz, app: string, ports: OptionsPorts): LayoutBinder {
  const bank = new SliderBank(host, (id, step) => {
    ports.set(id, step);
  });
  let disposed = false;

  const button = (name: string): Button | null => host.getDlgItemByName<Button>(name);

  const applyRow = (row: OptionRowView, widc: readonly string[]): void => {
    switch (row.kind) {
      case 'check': {
        if (widc.length === 2) {
          // an on / off radio pair
          const on = button(widc[0] ?? '');
          const off = button(widc[1] ?? '');
          on?.setGroup(true);
          const value = row.value === true;
          on?.setCheck(value);
          off?.setCheck(!value);
          for (const b of [on, off]) {
            b?.enableWindow(row.enabled);
            b?.setVisible(row.visible);
          }
        } else {
          const b = button(widc[0] ?? '');
          b?.setCheck(row.value === true);
          b?.enableWindow(row.enabled);
          b?.setVisible(row.visible);
        }
        break;
      }
      case 'choice': {
        widc.forEach((name, i) => {
          const b = button(name);
          if (!b) return;
          if (i === 0) b.setGroup(true);
          b.setCheck(row.value === i);
          b.enableWindow(row.enabled && (row.choices[i]?.enabled ?? true));
          b.setVisible(row.visible);
        });
        break;
      }
      case 'button': {
        const b = button(widc[0] ?? '');
        b?.enableWindow(row.enabled);
        b?.setVisible(row.visible);
        break;
      }
      case 'text': {
        const s = host.getDlgItemByName<Static>(widc[0] ?? '');
        s?.setTitle(typeof row.value === 'string' ? row.value : '');
        s?.setVisible(row.visible);
        break;
      }
      case 'slider': {
        const name = widc[0] ?? '';
        const c = host.getWndCtrl(name as WidcKey);
        if (!c) break;
        host.customCanvas(name as WidcKey);
        bank.upsert(name, c.rect, row);
        break;
      }
    }
  };

  const refresh = (): void => {
    if (disposed) return;
    for (const { row, widc } of rowsBoundTo(ports, app)) applyRow(row, widc);
  };

  const off = ports.subscribe(refresh);
  refresh();

  const rowFor = (id: number): { row: OptionRowView; index: number; pair: boolean } | null => {
    const c = host.getChildWnd(id);
    const name = (c as { name?: string } | null)?.name;
    if (!name) return null;
    for (const { row, widc } of rowsBoundTo(ports, app)) {
      const index = widc.indexOf(name);
      if (index >= 0) return { row, index, pair: widc.length === 2 };
    }
    return null;
  };

  return {
    refresh,
    notify(msg, id, src) {
      if (msg !== Wnm.CLICKED) return false;
      const hit = rowFor(id);
      if (!hit) return false;
      const { row, index, pair } = hit;
      switch (row.kind) {
        case 'check':
          // a pair of radios: the first is "on"; a single box reads its own state
          ports.set(row.id, pair ? index === 0 : (src as Button | null)?.getCheck() === 1);
          return true;
        case 'choice':
          ports.set(row.id, index);
          return true;
        case 'button':
          ports.set(row.id, true);
          return true;
        case 'slider':
        case 'text':
          return false;
      }
    },
    press: (pt) => bank.press(pt),
    move: (pt) => bank.move(pt),
    release() {
      if (bank.release()) refresh();
    },
    draw: (id, g) => bank.draw(id, g),
    sliders: () => bank.all(),
    dispose() {
      disposed = true;
      off();
      bank.dispose();
    },
  };
}
