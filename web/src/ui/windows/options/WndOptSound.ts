// `WndOptSound` (`APP_OPTION_SOUND`, 1061, 284 x 205; `CWndOptSound`, `WndOption.cpp:399-657`; task ui-options, WP-UI-65): an applet
// (`/open WndOptSound`, authority 80). V15 never builds THIS layout (`CWndOptSound::Initialize` loads 694) and the layout has no sliders; the
// web window shows the two labels `BGM` and `SFX` with a V15 slider each placed by code in the free row to the right of the label (x 85..263,
// y 12..28 and 36..52), the 3D-sound radios and the speaker combo disabled (no Web Audio equivalent). OK keeps the volumes; Cancel restores the
// two values the window opened with and closes. The volumes change live (the options store applies them at once).
//
// D-014 (task sound-applet), two things the register named:
//  * SKIN. The layout row has NO texture (`real.test.tsx`: `texture === ''`), so the frame was the untextured theme fallback of Plan/42 §7.5
//    (four outlines, a transparent inside) and the controls floated over the world. `CWndNeuz::AdjustWndBase` (`WndNeuz.cpp:241-253`) paints
//    nothing for an empty texture, so the original drew its applet the same way (it loads 694, which has no texture either: the old applet
//    window was an outline). The web gives the window the skin of its two sibling rows of the same options family, `APP_OPTION_WINDOW` (163)
//    and `APP_OPTION_MYINFO` (1065), which share its style `0x2410000` and name `WndTile04.tga` with `tile`; the same two fields of the
//    `WndNeuz` skin path the `/help` window sets (`CommandHelpWnd`), no new theme mechanism. `SOUND_SKIN` below is that choice.
//  * PLACE. The original moves the window to `(root.right - w, 110)` and then `MoveParentCenter()` (`WndOption.cpp:421-428`), i.e. the centre
//    of the root, and so did the first port: the same centre as the options window, so BGM / SFX / Speaker / 3D Sound lay over the text of
//    the Video page. The web opens it BESIDE the options window when that is open (`soundAppletRect`: right, else left, else the side with
//    more room, always inside the layout rect); without an options window it is centred as in the original. A rect the player saved
//    (`WindowRectStore.restore`, after `initialize`) still wins.

import { APP_OPTIONEX, APP_OPTION_SOUND } from '../../../gen/defs/resdata';
import type { Button } from '../../controls/Button';
import type { ComboBox } from '../../controls/ComboBox';
import {
  type Point,
  type Rect,
  centerIn,
  rectHeight,
  rectWidth,
  tiledSize,
} from '../../layout/geometry';
import { Wnm } from '../../layout/styles';
import type { Shortcut } from '../../dnd/shortcut';
import type { WidcKey } from '../../layout/registry';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import { SliderBank } from './OptionsBound';
import type { OptionRowView, OptionsPorts } from './ports';

/** The ids of the two rows the sliders show. */
export const SOUND_ROWS = { bgm: 'audio.bgmStep', sfx: 'audio.sfxStep' } as const;
/** The free row to the right of each label: `x 85..263`, `y 12..28` (BGM) and `36..52` (SFX). */
export const SOUND_SLIDERS = {
  bgm: { l: 85, t: 12, r: 263, b: 28 },
  sfx: { l: 85, t: 36, r: 263, b: 52 },
} as const;

/**
 * The skin of the Sound applet (the layout row has none): the 12-tile frame set of `WndTile04.tga`, the texture of the sibling rows
 * `APP_OPTION_WINDOW` (163) and `APP_OPTION_MYINFO` (1065). Two digits of the name pick nothing (`WndTile04` is set 0, `WndTile00..11`).
 */
export const SOUND_SKIN = { texture: 'WndTile04.tga', tile: true } as const;
/** The free strip between the options window and the applet beside it (virtual UI pixels). */
export const SOUND_GAP = 8;

/**
 * Where the Sound applet opens (D-014): the rect of a `width x height` window.
 *  * no options window (`anchor` is `null`): centred in `centre`, `MoveParentCenter` of the original (`WndOption.cpp:427`);
 *  * the options window is open: beside it, top edges aligned, `SOUND_GAP` away: to the RIGHT when the applet fits there inside `area`,
 *    else to the LEFT when it fits there; when neither side has room (a narrow root, a UI scale above 1) the side with more room, pushed
 *    inside `area` (it then covers the least possible of the options window: only what no side can free).
 * The result always lies inside `area` (the layout rect: the viewport minus the taskbar) unless the window is larger than it.
 */
export function soundAppletRect(
  anchor: Rect | null,
  width: number,
  height: number,
  area: Rect,
  centre: Rect,
): Rect {
  if (!anchor) return centerIn(centre, width, height);
  const top = Math.max(area.t, Math.min(anchor.t, area.b - height));
  const right = anchor.r + SOUND_GAP;
  const left = anchor.l - SOUND_GAP - width;
  let l: number;
  if (right + width <= area.r) l = right;
  else if (left >= area.l) l = left;
  else {
    // no side is free: the side with more room (the right one on a tie), clamped into the area
    const roomRight = area.r - anchor.r;
    const roomLeft = anchor.l - area.l;
    l = roomRight >= roomLeft ? area.r - width : area.l;
  }
  l = Math.max(area.l, Math.min(l, area.r - width));
  return { l, t: top, r: l + width, b: top + height };
}

export class WndOptSound extends WndNeuz {
  readonly appId = APP_OPTION_SOUND;
  readonly #ports: () => OptionsPorts;
  #bank: SliderBank | null = null;
  #off: (() => void) | null = null;
  #opened: { bgm: number; sfx: number } = { bgm: 0, sfx: 0 };

  constructor(ports: () => OptionsPorts) {
    super();
    this.#ports = ports;
  }

  get bank(): SliderBank | null {
    return this.#bank;
  }
  /** The two values the window opened with (what Cancel restores). */
  get opened(): Readonly<{ bgm: number; sfx: number }> {
    return this.#opened;
  }
  get okButton(): Button | null {
    return this.getDlgItemByName<Button>('WIDC_CONTROL8');
  }
  get cancelButton(): Button | null {
    return this.getDlgItemByName<Button>('WIDC_CONTROL9');
  }

  #row(id: string): OptionRowView | undefined {
    return this.#ports()
      .rows()
      .find((r) => r.id === id);
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    const ports = this.#ports();
    this.#bank = new SliderBank(this, (id, step) => {
      ports.set(id, step);
    });
    this.#opened = {
      bgm: Number(this.#row(SOUND_ROWS.bgm)?.value ?? 0),
      sfx: Number(this.#row(SOUND_ROWS.sfx)?.value ?? 0),
    };
    // the 3D sound and the speaker have no Web Audio equivalent
    for (const n of ['WIDC_CONTROL5', 'WIDC_CONTROL6'])
      this.getDlgItemByName<Button>(n)?.enableWindow(false);
    this.getDlgItemByName<Button>('WIDC_CONTROL6')?.setCheck(true);
    this.getDlgItemByName<ComboBox>('WIDC_CONTROL7')?.enableWindow(false);
    for (const key of ['bgm', 'sfx'] as const) this.addCustomCanvas(key, SOUND_SLIDERS[key], true);
    this.#sync();
    this.#off = ports.subscribe(() => {
      this.#sync();
    });
    this.#place();
  }

  /** The skin and the first position of the window (D-014, see the header). */
  #place(): void {
    // the skin is read by the `onSize` that `create` runs next (a tiled frame rounds up to 16, 284 x 205 -> 288 x 208) and by its bake
    this.texture = SOUND_SKIN.texture;
    this.tile = SOUND_SKIN.tile;
    const wm = this.env.wm;
    const r = this.rectWindowValue;
    const options = wm.get(APP_OPTIONEX);
    // the tiled size is not applied yet: the width and the height the frame will have
    const { w, h } = tiledSize(rectWidth(r), rectHeight(r));
    this.setWndRect(
      soundAppletRect(
        options ? options.getWindowRect() : null,
        w,
        h,
        wm.layoutRect,
        wm.root.rectWindow,
      ),
    );
  }

  override onDestroy(): void {
    this.#off?.();
    this.#bank?.dispose();
    super.onDestroy();
  }

  #sync(): void {
    const bank = this.#bank;
    if (!bank) return;
    for (const key of ['bgm', 'sfx'] as const) {
      const row = this.#row(SOUND_ROWS[key]);
      if (row) bank.upsert(key, SOUND_SLIDERS[key], row);
    }
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean;
  override onChildNotify(msg: number, id: number): boolean {
    if (msg !== Wnm.CLICKED) return false;
    const name = (this.getChildWnd(id) as { name?: string } | null)?.name;
    if (name === 'WIDC_CONTROL8') {
      // OK keeps the volumes
      this.destroy();
      return true;
    }
    if (name === 'WIDC_CONTROL9') {
      // Cancel restores the two values the window opened with
      const ports = this.#ports();
      ports.set(SOUND_ROWS.bgm, this.#opened.bgm);
      ports.set(SOUND_ROWS.sfx, this.#opened.sfx);
      this.destroy();
      return true;
    }
    return false;
  }

  override onLButtonDown(pt: Point): void {
    this.#bank?.press(pt);
  }
  override onMouseMove(pt: Point): void {
    this.#bank?.move(pt);
  }
  override onLButtonUp(): void {
    if (this.#bank?.release()) this.#sync();
  }
  override onPointerRelease(): void {
    if (this.#bank?.release()) this.#sync();
  }
  override onDraw(id: WidcKey, g: CanvasRenderingContext2D): void {
    this.#bank?.draw(String(id), g);
  }
}
