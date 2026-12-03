// `WndFontEdit` (`CWndFontEdit`, `src:_Interface/WndField.cpp:18745-18975`, Plan/42 §19.4 S, 45 §27.7; WP-UI-67): `APP_FONTEDIT` (273 x 179, "Modify Letter Type", not tiled: skin `WndFontEdit.tga`). Four check boxes (Bold, Line, Cancel Line,
// Color), a colour swatch (`WIDC_CUSTOM1`) and three horizontal colour sliders drawn on the skin at the fixed rects of `sliders.ts` with the knob sprite `yellowbuttten.tga`. V15 sets the style of the SELECTED block of the text control
// it is bound to; a native input has no per-character style, so the web editor writes the markup codes the server keeps with the buff (`letterMarkup.ts`). It closes when its target goes away (V15 kept a dangling pointer).
// Opened by the one-item "Letter Edit" menu of a writable edit (`ui.fontEdit.open( target )`: ONE editor, a new one replaces the old) and by the options button of the Advanced page.

import {
  APP_FONTEDIT,
  WIDC_CHECK1,
  WIDC_CHECK2,
  WIDC_CHECK3,
  WIDC_CHECK4,
  WIDC_CUSTOM1,
} from '../../../gen/defs/resdata';
import type { Button } from '../../controls/Button';
import type { EditCtrl } from '../../controls/EditCtrl';
import type { Shortcut } from '../../dnd/shortcut';
import { type Point, rectHeight, rectWidth } from '../../layout/geometry';
import { Wnm } from '../../layout/styles';
import { MISSING, themePath } from '../../skin/images';
import { blit, createBuffer, fillRect, type PixelImage } from '../../skin/pixels';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import type { WidcKey } from '../../layout/registry';
import { applyStyle, type LetterStyle } from './letterMarkup';
import {
  colorCode,
  initialSliders,
  onSurface,
  type SliderState,
  withPressed,
  xrgb,
  COLOR_TRACKS,
  KNOB_LIFT,
} from './sliders';

/** The knob sprite (`MakePath( DIR_THEME, "yellowbuttten.tga" )`, key colour `0xffff00ff`). */
export const KNOB_FILE = 'yellowbuttten.tga';
const CANVAS = 'fontedit';

/** The four check boxes and what they set. */
const CHECKS: readonly (readonly [id: number, style: LetterStyle])[] = [
  [WIDC_CHECK1, 'bold'],
  [WIDC_CHECK2, 'underline'],
  [WIDC_CHECK3, 'strike'],
  [WIDC_CHECK4, 'color'],
];

export class WndFontEdit extends WndNeuz {
  readonly appId = APP_FONTEDIT;
  readonly #target: EditCtrl;
  #sliders: SliderState = initialSliders();
  #knob: PixelImage | null = null;
  #canvasMade = false;
  #disposed = false;

  constructor(target: EditCtrl) {
    super();
    this.#target = target;
    this.putRegInfo = false;
  }

  /** The control the editor writes to. */
  get target(): EditCtrl {
    return this.#target;
  }
  get sliders(): SliderState {
    return this.#sliders;
  }
  /** The swatch colour as `0xffRRGGBB` (`D3DCOLOR_XRGB`). */
  get swatch(): number {
    return xrgb(this.#sliders.values);
  }
  check(style: LetterStyle): Button | null {
    const id = CHECKS.find((c) => c[1] === style)?.[0];
    return id === undefined ? null : this.getDlgItem<Button>(id);
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.#installCanvas();
    this.moveParentCenter();
    void this.env.images.get(themePath(KNOB_FILE), 'exact').then((img) => {
      if (this.#disposed) return;
      this.#knob = img === MISSING ? null : img;
      this.invalidate();
    });
  }

  /** One canvas over the client rect: the swatch and the three knobs. */
  #installCanvas(): void {
    if (this.#canvasMade) return;
    const c = this.rectClient;
    const rect = { l: 0, t: 0, r: rectWidth(c), b: rectHeight(c) };
    this.#canvasMade = this.addCustomCanvas(CANVAS, rect) !== null;
    this.invalidate();
  }

  override onDraw(id: WidcKey, ctx: CanvasRenderingContext2D): void {
    if ((id as string | number) !== CANVAS || typeof document === 'undefined') return;
    const w = rectWidth(this.rectClient);
    const h = rectHeight(this.rectClient);
    const buf = createBuffer(w, h);
    // `RenderFillRect( lpFace->rect, D3DCOLOR_XRGB( r, g, b ) )`
    const face = this.getWndCtrl(WIDC_CUSTOM1)?.rect;
    if (face) {
      const argb = this.swatch;
      fillRect(buf, face.l, face.t, face.r, face.b, [
        (argb >> 16) & 255,
        (argb >> 8) & 255,
        argb & 255,
        255,
      ]);
    }
    // the knobs: top-left at `( x - width / 2, rect.top - 20 )`
    for (let i = 0; i < COLOR_TRACKS.length; i += 1) {
      const t = COLOR_TRACKS[i];
      const x = this.#sliders.knobs[i];
      if (!t || x === undefined) continue;
      if (this.#knob)
        blit(buf, this.#knob, x - Math.trunc(this.#knob.width / 2), t.top - KNOB_LIFT);
      else
        fillRect(buf, x - 4, t.top - KNOB_LIFT, x + 4, t.top - KNOB_LIFT + 16, [255, 255, 0, 255]);
    }
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (!octx) return;
    octx.putImageData(new ImageData(new Uint8ClampedArray(buf.data), w, h), 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, w, h);
  }

  /** The editor ends with its target (V15 kept a dangling pointer). */
  override process(now: number): void {
    super.process(now);
    if (this.#targetGone()) this.destroy();
  }

  #targetGone(): boolean {
    const t = this.#target;
    if (t.destroyed || !t.isCreated) return true;
    const frame = t.getFrameWnd();
    return frame !== null && (frame.destroyed || this.env.wm.isDestroying(frame));
  }

  // ---- the styles ----------------------------------------------------------------------------------------------------------------

  /** Writes the style into the selection of the target (`BlockSetStyle` / `BlockClearStyle` / `BlockSetColor`); a refused or empty edit changes nothing. */
  apply(style: LetterStyle, on: boolean): boolean {
    const t = this.#target;
    const { start, end } = t.selection();
    const edit = applyStyle(t.getString(), start, end, style, on, {
      colorCode: colorCode(this.#sliders.values),
      maxLength: t.state.get().maxLength,
    });
    if (!edit) return false;
    // the field takes the new text and tells its owner (`EN_CHANGE`); the selection follows the edit
    t.domInput(edit.text);
    t.setSelection(edit.start, edit.end);
    return true;
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    if (msg === Wnm.CLICKED) {
      const row = CHECKS.find((c) => c[0] === id);
      if (row) {
        const button = this.getDlgItem<Button>(id);
        this.apply(row[1], (button?.getCheck() ?? 0) !== 0);
        return true;
      }
    }
    return super.onChildNotify(msg, id, src);
  }

  // ---- the sliders ---------------------------------------------------------------------------------------------------------------

  override onLButtonDown(pt: Point): void {
    this.#sliders = withPressed(this.#sliders, true);
    this.#surface(pt);
  }
  override onLButtonUp(): void {
    this.#sliders = withPressed(this.#sliders, false);
  }
  override onMouseMove(pt: Point): void {
    this.#surface(pt);
  }

  /** `OnMouseWndSurface( point )`: a changed channel redraws and, with Color checked, rewrites the colour code of the selection. */
  #surface(pt: Point): void {
    const before = this.#sliders;
    this.#sliders = onSurface(before, pt.x, pt.y);
    if (this.#sliders.values !== before.values) {
      this.invalidate();
      if ((this.check('color')?.getCheck() ?? 0) !== 0) this.apply('color', true);
    }
  }

  override onDestroy(): void {
    this.#disposed = true;
    super.onDestroy();
  }
}
