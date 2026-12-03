// The three colour sliders of the font editor (`CWndFontEdit`, `src:_Interface/WndField.cpp:18745-18975`, Plan/45 §27.7; WP-UI-67). Pure. V15 keeps three float channels `m_fColor[3]` and the knob positions `m_ColorScrollBar[3]`:
//
//   * the three tracks are fixed rects `(38, 46)-(156, 63)`, `(38, 68)-(156, 83)`, `(38, 89)-(156, 103)` in WINDOW coordinates (they include the 22 px caption); the hit point of `OnMouseWndSurface` is a CLIENT point,
//     so the hit zone of track `i` is the rect shifted UP by 22 (`(38, 24)-(156, 41)`, `(38, 46)-(156, 61)`, `(38, 67)-(156, 81)`, right and bottom edges exclusive);
//   * a channel is `lerp( 0, 1, ( x - left ) / width )` with `x` clamped to the right edge, while the left button is down over its track; the pressed flag is dropped as soon as the pointer is outside `(17, 17)-(186, 148)`;
//   * the knob sprite is drawn with its top-left at `( x - width / 2, rect.top - 20 )` (`ReSetBar`: `x = left + ( right - left ) * value`, `y = rect.top - 20`) and `x` follows the pointer;
//   * the byte of a channel is `floor( value * 255 )` (`(DWORD)( f * 255 )`, a truncation, not a rounding); the swatch is `D3DCOLOR_XRGB( r, g, b )`.

export interface TrackRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** `m_ColorRect[0..2]` in window coordinates. */
export const COLOR_TRACKS: readonly TrackRect[] = [
  { left: 38, top: 46, right: 156, bottom: 63 },
  { left: 38, top: 68, right: 156, bottom: 83 },
  { left: 38, top: 89, right: 156, bottom: 103 },
];

/** The caption of a window (`DrawRect.top -= 22`): the tracks are in window coordinates, the pointer in client coordinates. */
export const CAPTION_HEIGHT = 22;
/** `CRect( 17, 17, 186, 148 )`: leaving it ends a press. */
export const PRESS_AREA: TrackRect = { left: 17, top: 17, right: 186, bottom: 148 };
/** `ReSetBar`: the knob sprite sits 20 px above the top of its track. */
export const KNOB_LIFT = 20;

/** `CRect::PtInRect`: right and bottom edges exclusive. */
export function inRect(r: TrackRect, x: number, y: number): boolean {
  return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
}

/** The hit zone of a track in client coordinates. */
export function trackHitRect(i: number): TrackRect {
  const t = COLOR_TRACKS[i];
  if (!t) throw new RangeError(`no colour track ${String(i)}`);
  return {
    left: t.left,
    top: t.top - CAPTION_HEIGHT,
    right: t.right,
    bottom: t.bottom - CAPTION_HEIGHT,
  };
}

/** Which track the client point `(x, y)` is over, or `-1`. */
export function trackAt(x: number, y: number): number {
  for (let i = 0; i < COLOR_TRACKS.length; i += 1) {
    if (inRect(trackHitRect(i), x, y)) return i;
  }
  return -1;
}

/** The channel value of a pointer at client `x` over track `i`: `x` is clamped to the right edge, the result is `0..1`. */
export function valueAt(i: number, x: number): number {
  const r = trackHitRect(i);
  const clamped = Math.min(x, r.right);
  return (clamped - r.left) / (r.right - r.left);
}

/** The knob's `x` after a press at `x` (clamped to the right edge like the value). */
export function knobXAt(i: number, x: number): number {
  return Math.min(x, trackHitRect(i).right);
}

/** `ReSetBar( r, g, b )`: the knob positions of channel values (`(LONG)( ( ( right - left ) * value ) + left )`, a truncation). */
export function knobFor(i: number, value: number): { x: number; y: number } {
  const t = COLOR_TRACKS[i];
  if (!t) throw new RangeError(`no colour track ${String(i)}`);
  return { x: Math.trunc((t.right - t.left) * value + t.left), y: t.top - KNOB_LIFT };
}

/** `(DWORD)( f * 255 )`: truncation. A value that is the product of a division by the track width (`93 / 118`) can land a hair under an integer: the double arithmetic of C++ `float` does the same, so no epsilon. */
export function channelByte(value: number): number {
  return Math.max(0, Math.min(255, Math.trunc(value * 255)));
}

/** `D3DCOLOR_XRGB( r, g, b )` as `0xAARRGGBB` with alpha `ff`. */
export function xrgb(values: readonly [number, number, number]): number {
  const [r, g, b] = values.map(channelByte) as [number, number, number];
  return (0xff000000 | (r << 16) | (g << 8) | b) >>> 0;
}

/** The colour code of the text markup: `"#c"` + `%x` of the XRGB colour (`ffRRGGBB`, lower-case, 8 digits). */
export function colorCode(values: readonly [number, number, number]): string {
  return `#c${xrgb(values).toString(16).padStart(8, '0')}`;
}

/** The state of the three sliders. */
export interface SliderState {
  readonly values: readonly [number, number, number];
  readonly knobs: readonly [number, number, number];
  /** `m_bLButtonClick`. */
  readonly pressed: boolean;
}

/** `m_fColor = 0, 0, 0` and the knobs at the left end of their tracks. */
export function initialSliders(): SliderState {
  return {
    values: [0, 0, 0],
    knobs: [knobFor(0, 0).x, knobFor(1, 0).x, knobFor(2, 0).x],
    pressed: false,
  };
}

/**
 * `OnMouseWndSurface( point )` for a client point: the press is dropped outside the press area; over a track with the left button down the channel and the knob follow the pointer.
 */
export function onSurface(s: SliderState, x: number, y: number): SliderState {
  let pressed = s.pressed;
  if (!inRect(PRESS_AREA, x, y)) pressed = false;
  const i = trackAt(x, y);
  if (i < 0 || !pressed) return pressed === s.pressed ? s : { ...s, pressed };
  const values = [...s.values] as [number, number, number];
  const knobs = [...s.knobs] as [number, number, number];
  values[i] = valueAt(i, x);
  knobs[i] = knobXAt(i, x);
  return { values, knobs, pressed };
}

/** `OnLButtonDown` / `OnLButtonUp`. */
export const withPressed = (s: SliderState, pressed: boolean): SliderState =>
  s.pressed === pressed ? s : { ...s, pressed };
