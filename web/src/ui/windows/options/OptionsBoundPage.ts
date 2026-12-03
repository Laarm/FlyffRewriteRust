// `OptionsBoundPage` (task ui-options, WP-UI-64): the `CodePage` of the two tab pages of `APP_OPTIONEX`, `APP_OPTEX_AV12` (729, "Video") and
// `APP_OPTEX_GAME12` (730, "Game / Audio"). V15's `CWndOptVideo` / `CWndOptionGame` set every control from `g_Option` and wrote it back in
// `OnChildNotify`; here the data does it: `applyLayoutBinds` fills the controls from the rows of the ports and sends every click to
// `ports.set`. The layout facts of the original (`WndOption.cpp:751-931`, `WndOptionGame.cpp:53-200`) are applied first:
//   AV12   hides `WIDC_RADIO16` (y = -66, never used);
//   GAME12 hides `WIDC_CHECK2` ("Info Pang": the guide system is dropped, F-256) and the legacy PK radios `WIDC_AUTOPK_ON/OFF` + `WIDC_STATIC8`
//          (removed by V15, `WndOptionGame.cpp:132-167`) and moves `WIDC_STATIC9`, `WIDC_ACCEPTPVP_ON`, `WIDC_ACCEPTPVP_OFF` to the rects of
//          `WIDC_STATIC8`, `WIDC_AUTOPK_ON`, `WIDC_AUTOPK_OFF` exactly like the C++ `Move()` calls.
// The UI-scale combo of the game page (a web addition) is placed by code at the `slot` of its row.

import { APP_OPTEX_AV12, APP_OPTEX_GAME12 } from '../../../gen/defs/resdata';
import type { ComboBox } from '../../controls/ComboBox';
import type { Static } from '../../controls/Static';
import type { Point } from '../../layout/geometry';
import { Wnm, WTYPE_COMBOBOX, WTYPE_STATIC, WBS_CAPTION, WBS_NOFRAME } from '../../layout/styles';
import type { Shortcut } from '../../dnd/shortcut';
import type { WidcKey } from '../../layout/registry';
import type { WndBase } from '../../wnd/WndBase';
import { CodePage } from '../char/CodePage';
import { applyLayoutBinds, type LayoutBinder } from './OptionsBound';
import type { OptionRowView, OptionsPorts } from './ports';

export const APP_AV12 = 'APP_OPTEX_AV12';
export const APP_GAME12 = 'APP_OPTEX_GAME12';

/** The window ids of the code-made controls of the game page (the layout ids are all below 2100). */
const ID_SCALE_LABEL = 0x7e01;
const ID_SCALE_COMBO = 0x7e02;
/** The label of the UI-scale combo sits at (240, 310) of the game page. */
const SCALE_LABEL_POS = { x: 240, y: 310 };
const STATIC_STYLE = WBS_CAPTION | WBS_NOFRAME;

export class OptionsBoundPage extends CodePage {
  readonly app: string;
  readonly #ports: () => OptionsPorts;
  #binder: LayoutBinder | null = null;
  #combo: ComboBox | null = null;
  #comboRow: OptionRowView | null = null;
  #off: (() => void) | null = null;

  constructor(app: typeof APP_AV12 | typeof APP_GAME12, ports: () => OptionsPorts) {
    super();
    this.app = app;
    this.#ports = ports;
  }

  /** The `ResData.h` id of the layout this page is built from. */
  get layoutId(): number {
    return this.app === APP_AV12 ? APP_OPTEX_AV12 : APP_OPTEX_GAME12;
  }

  get binder(): LayoutBinder | null {
    return this.#binder;
  }
  get scaleCombo(): ComboBox | null {
    return this.#combo;
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    if (this.app === APP_AV12) this.#fixAv12();
    else this.#fixGame12();
    const ports = this.#ports();
    this.#binder = applyLayoutBinds(this, this.app, ports);
    if (this.app === APP_GAME12) {
      this.#placeSlots(ports);
      this.#off = ports.subscribe(() => {
        this.#syncSlots();
      });
    }
  }

  override onDestroy(): void {
    this.#binder?.dispose();
    this.#off?.();
    super.onDestroy();
  }

  // ---- the layout facts of the original --------------------------------------------------------------------------------

  #hide(...names: string[]): void {
    for (const n of names) {
      const c = this.getDlgItemByName(n);
      c?.enableWindow(false);
      c?.setVisible(false);
    }
  }

  #fixAv12(): void {
    this.#hide('WIDC_RADIO16');
  }

  #fixGame12(): void {
    this.#hide('WIDC_CHECK2', 'WIDC_AUTOPK_ON', 'WIDC_AUTOPK_OFF', 'WIDC_STATIC8');
    // "Duel Requests" takes the place of the removed "Automatic P.K Mode" (`Move( rect.TopLeft() )` of the original)
    const moves: [string, string][] = [
      ['WIDC_STATIC9', 'WIDC_STATIC8'],
      ['WIDC_ACCEPTPVP_ON', 'WIDC_AUTOPK_ON'],
      ['WIDC_ACCEPTPVP_OFF', 'WIDC_AUTOPK_OFF'],
    ];
    for (const [name, like] of moves) {
      const r = this.getWndCtrl(like as WidcKey)?.rect;
      if (r) this.getDlgItemByName(name)?.move({ x: r.l, y: r.t });
    }
  }

  // ---- the UI-scale combo (a `slot` row) ---------------------------------------------------------------------------------

  #slotRow(ports: OptionsPorts): OptionRowView | null {
    return ports.rows().find((r) => r.slot?.tab === 'game' && r.kind === 'choice') ?? null;
  }

  #placeSlots(ports: OptionsPorts): void {
    const row = this.#slotRow(ports);
    if (!row?.slot) return;
    this.#comboRow = row;
    const label = this.createControl<Static>(
      WTYPE_STATIC,
      ID_SCALE_LABEL,
      {
        l: SCALE_LABEL_POS.x,
        t: SCALE_LABEL_POS.y,
        r: SCALE_LABEL_POS.x + 96,
        b: SCALE_LABEL_POS.y + 18,
      },
      STATIC_STYLE,
    );
    label.setTitle(row.label);
    const { x, y, w } = row.slot;
    const combo = this.createControl<ComboBox>(
      WTYPE_COMBOBOX,
      ID_SCALE_COMBO,
      { l: x, t: y, r: x + w, b: y + 20 },
      0,
    );
    for (const c of row.choices) combo.addString(c.label);
    this.#combo = combo;
    this.#syncSlots();
  }

  #syncSlots(): void {
    const combo = this.#combo;
    const id = this.#comboRow?.id;
    if (!combo || id === undefined) return;
    const row = this.#ports()
      .rows()
      .find((r) => r.id === id);
    if (!row) return;
    this.#comboRow = row;
    const sel = typeof row.value === 'number' ? row.value : -1;
    if (combo.getCurSel() !== sel) combo.setCurSel(sel);
    combo.enableWindow(row.enabled);
    combo.setVisible(row.visible);
  }

  // ---- events --------------------------------------------------------------------------------------------------------------

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    if (msg === Wnm.SELCHANGE && id === ID_SCALE_COMBO && this.#combo && this.#comboRow) {
      const sel = this.#combo.getCurSel();
      if (sel >= 0) this.#ports().set(this.#comboRow.id, sel);
      return true;
    }
    return this.#binder?.notify(msg, id, src) ?? false;
  }

  override onLButtonDown(pt: Point): void {
    this.#binder?.press(pt);
  }
  override onMouseMove(pt: Point): void {
    this.#binder?.move(pt);
  }
  override onLButtonUp(): void {
    this.#binder?.release();
  }
  override onPointerRelease(): void {
    this.#binder?.release();
  }
  override onDraw(id: WidcKey, g: CanvasRenderingContext2D): void {
    this.#binder?.draw(String(id), g);
  }
}
