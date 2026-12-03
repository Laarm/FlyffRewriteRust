// The "room" rule for text that is wider or taller than the rect of its control (BFIX2, D-013 / D-033 / D-035; PL-126).
//
// The layouts of the original are drawn for Verdana; the browser draws the bundled DejaVu Sans, which is wider, so a caption
// that fits its rect in the original can be longer than the rect here and the control clips it (`.ctrl` is `overflow: hidden`
// like the clip rect of `PaintRoot`). A control that opts in (`setFitRoom(true)` of `Static`, `Button`, `TextCtrl`) takes the
// room its window has instead of clipping, in this order:
//   1. the caption fits its rect: nothing changes (the pixels are the ones of the plain control);
//   2. the control grows to the RIGHT up to the next control of its row or the inner border of the window;
//   3. a text control or static wraps into the free band BELOW (a text control also tightens its line space down to 0);
//   4. the text steps down to the next smaller font of the UI (`FONT.status`, 11 px; nothing below the smallest slot);
//   5. nothing fits: the best effort stays clipped at the border (a text control that must show more has `WBS_VSCROLL`).
// Other controls never move and the layout rows of the original data are never edited: only the runtime rect of the opted-in
// control changes, and it goes back to its own rect when the text shrinks again.
//
// This module is the pure part (room around a rect, the three plans); the controls apply the plan to their rect and view.

import {
  rectCopy,
  rectEq,
  rectIsEmpty,
  rectWidth,
  rectHeight,
  type Rect,
} from '../layout/geometry';
import { WBS_DOCKING } from '../layout/styles';
import type { WndBase } from '../wnd/WndBase';
import { FONT, type FontSpec, lineHeight, textWidth } from './fonts';
import { layoutRich, lineText } from './layout';
import { plainRuns } from './markup';

/** The fonts a text may use, largest first: `FONT.text` (12 px), then `FONT.status` (11 px) = the smallest slot of the UI. */
export const FIT_FONTS: readonly FontSpec[] = [FONT.text, FONT.status];

/** Pixels kept free between a grown control and the next control. */
export const ROOM_GAP = 2;

/** Pixels of the client rect kept free at its right edge (the panel of a frame ends a few px inside the client rect). */
export const ROOM_EDGE = 4;

/** The faux bold of a static is the glyph drawn again 1 px to the right (`FAUX_BOLD_SHADOW`). */
export const BOLD_EXTRA = 1;

/** Pixels a check or radio label keeps free behind its last glyph. */
export const LABEL_PAD = 2;

/** How far a control can grow (px beyond its rect) before it touches a sibling or the inner border of its parent. */
export interface Room {
  right: number;
  below: number;
}

/**
 * The room around `rect` inside `area` (all in the same coordinates): `right` is limited by the left edge of the next
 * obstacle in the rows of `rect` (else by the right edge of `area`), `below` by the top edge of the next obstacle in the
 * columns of `rect` as it would be after growing right (else by the bottom of `area`); `gap` px stay free in front of an
 * obstacle. An obstacle that already overlaps the rect is ignored.
 */
export function roomAround(
  rect: Rect,
  area: Rect,
  obstacles: readonly Rect[],
  gap: number = ROOM_GAP,
): Room {
  let right = area.r;
  for (const o of obstacles) {
    if (rectIsEmpty(o)) continue;
    if (o.t < rect.b && o.b > rect.t && o.l >= rect.r) right = Math.min(right, o.l - gap);
  }
  const reach = Math.max(rect.r, right);
  let below = area.b;
  for (const o of obstacles) {
    if (rectIsEmpty(o)) continue;
    if (o.l < reach && o.r > rect.l && o.t >= rect.b) below = Math.min(below, o.t - gap);
  }
  return { right: Math.max(0, right - rect.r), below: Math.max(0, below - rect.b) };
}

/**
 * The room of a control inside its parent: the parent's client rect (`ROOM_EDGE` px short of its right edge) and its other
 * visible children (docked ones excepted). `rect` is the rect to measure from (default: the control's own; a control that has already grown passes the
 * rect it had before).
 */
export function roomOf(
  control: WndBase,
  rect: Rect = control.rectWindow,
  gap: number = ROOM_GAP,
): Room {
  const parent = control.parent;
  if (!parent) return { right: 0, below: 0 };
  const client = parent.rectClient;
  const area: Rect = { l: 0, t: 0, r: rectWidth(client) - ROOM_EDGE, b: rectHeight(client) };
  const obstacles = parent.childWnds
    .filter((w) => w !== control && w.isVisible() && !w.isWndStyle(WBS_DOCKING))
    .map((w) => w.rectWindow);
  return roomAround(rect, area, obstacles, gap);
}

/** `text` broken into lines of at most `width` px by the line breaker of the UI (`layoutLines`: `\n` kept, word breaks). */
export function wrapLines(text: string, width: number, font: FontSpec): string[] {
  return layoutRich(plainRuns(text), Math.max(0, width), font, true).map(lineText);
}

/**
 * Remembers the rect a control had before the room rule resized it. `base(current)` is that rect; when somebody else moved
 * or resized the control since the rule last did (`applied`), the current rect becomes the new base.
 */
export class RoomBase {
  #base: Rect | null = null;
  #own: Rect | null = null;

  base(current: Rect): Rect {
    if (this.#base === null || this.#own === null || !rectEq(current, this.#own)) {
      this.#base = rectCopy(current);
    }
    return this.#base;
  }

  /** The rect the rule has just set (or kept). */
  applied(rect: Rect): void {
    this.#own = rectCopy(rect);
  }

  reset(): void {
    this.#base = null;
    this.#own = null;
  }
}

// ---- a static (caption of one or several lines) ---------------------------------------------------------------------------

/** What a static draws and how big its rect becomes. */
export interface CaptionPlan {
  font: FontSpec;
  /** The lines to draw (the caption's own `\n` lines, or the wrapped ones). */
  lines: readonly string[];
  /** The rect size the control takes (never smaller than its own). */
  w: number;
  h: number;
  /** The height the first font would take with unlimited room below (the owner may grow its window for it). */
  wantH: number;
  /** The caption fits its own rect in the first font: the plain control already draws it. */
  fits: boolean;
}

/**
 * Plans the caption of a static whose text starts at `origin` inside a rect of `box`: as is, extended to the right, wrapped
 * into the band below, then the same in the next smaller font. A caption of one line never needs height (the layout rect was
 * drawn for one line); several lines take `origin.y + lines * cell`.
 */
export function planCaption(
  text: string,
  box: { w: number; h: number },
  origin: { x: number; y: number },
  room: Room,
  fonts: readonly FontSpec[] = FIT_FONTS,
): CaptionPlan {
  const natural = text.split('\n');
  const reach = box.w + room.right;
  const extra = origin.x + BOLD_EXTRA;
  const widest = (lines: readonly string[], font: FontSpec): number =>
    lines.reduce((m, l) => Math.max(m, textWidth(font, l)), 0);
  let fallback: CaptionPlan | null = null;
  for (const [i, font] of fonts.entries()) {
    let lines = natural;
    if (extra + widest(lines, font) > reach) lines = wrapLines(text, reach - extra, font);
    const w = Math.max(box.w, extra + widest(lines, font));
    const wantH = Math.max(
      box.h,
      lines.length > 1 ? origin.y + lines.length * lineHeight(font) : box.h,
    );
    const plan: CaptionPlan = {
      font,
      lines,
      w,
      h: wantH,
      wantH,
      fits: i === 0 && lines === natural && w === box.w && wantH === box.h,
    };
    if (wantH - box.h <= room.below) return plan;
    fallback ??= plan;
  }
  const first = fallback ?? {
    font: FONT.text,
    lines: natural,
    w: box.w,
    h: box.h,
    wantH: box.h,
    fits: true,
  };
  return { ...first, h: box.h + room.below, fits: false };
}

// ---- a check or radio label ------------------------------------------------------------------------------------------------

/** How wide a check or radio button becomes and in which font its label is drawn. */
export interface LabelPlan {
  font: FontSpec;
  w: number;
  fits: boolean;
}

/**
 * Plans the one-line label of a check or radio button: it starts `captionX` px inside the rect (behind the box sprite); the
 * rect grows to the right for it, then the next smaller font tries again. A label is never wrapped.
 */
export function planLabel(
  text: string,
  boxW: number,
  captionX: number,
  roomRight: number,
  fonts: readonly FontSpec[] = FIT_FONTS,
): LabelPlan {
  for (const [i, font] of fonts.entries()) {
    const need = captionX + textWidth(font, text) + LABEL_PAD;
    if (need <= boxW) return { font, w: boxW, fits: i === 0 };
    if (need <= boxW + roomRight) return { font, w: need, fits: false };
  }
  return { font: fonts[0] ?? FONT.text, w: boxW + roomRight, fits: false };
}

// ---- a wrapped text control ------------------------------------------------------------------------------------------------

/** The font, the line space and the extra height a wrapped text control takes. */
export interface BlockPlan {
  font: FontSpec;
  lineSpace: number;
  /** Extra client height in px (0 when the text fits). */
  grow: number;
  /** The text fits as it is: first font, own line space, no growth. */
  fits: boolean;
}

/**
 * Plans a wrapped text of `lineCount(font)` lines in a client rect `clientH` px high with `roomBelow` px free under it: the
 * first font with its own line space (`baseSpace`), growing down; then the line space tightened step by step down to 0; then
 * the next smaller font the same way. `null` when even the tightest plan needs more than the room.
 */
export function planBlock(
  lineCount: (font: FontSpec) => number,
  clientH: number,
  roomBelow: number,
  baseSpace: number,
  fonts: readonly FontSpec[] = FIT_FONTS,
): BlockPlan | null {
  for (const [i, font] of fonts.entries()) {
    const n = lineCount(font);
    const cell = lineHeight(font);
    for (let space = baseSpace; space >= 0; space -= 1) {
      const need = n === 0 ? 0 : n * cell + (n - 1) * space;
      const grow = Math.max(0, need - clientH);
      if (grow <= roomBelow) {
        return { font, lineSpace: space, grow, fits: i === 0 && space === baseSpace && grow === 0 };
      }
    }
  }
  return null;
}
