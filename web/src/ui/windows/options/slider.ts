// The V15 option slider (task ui-options, WP-UI-64): a port of `GetStepPos` / `GetSliderStep` / `GetRangeSlider` (`WndOption.cpp:1571-1661`,
// `WndOptionGame.cpp:421-470`) and of the draw of `CWndOptVideo::OnDraw` (`WndVolumeBar.tga` stretched over the control rect, the 16 x 16 knob
// `ButtSpin.tga` at `rect.left + stepPos`). The math is pure and tested against a table computed from the C++; `SliderCanvas` paints.
//
//   * `stepPos(step, width, division) = step * floor(width / (division + 1))`: the left edge of the knob.
//   * A press ON the knob starts a drag; a press on the bar outside the knob moves ONE step toward the press and returns; a drag moves one
//     step per mouse move toward the pointer with the C++ hysteresis (`if x > knob then +1; if x < knob(new) then -1`).
//   * FIX: the C++ click path does not clamp (the last pixel right of the knob of the 6-step bar stored step 6); every path clamps to 0..division.
//   * For the two-step BG-effect slider the knob of step 1 is DRAWN at `width - 16` (the plan's picture); the math keeps `stepPos`.

import type { PixelImage } from '../../skin/pixels';
import { blitScaled, createBuffer, fillRect } from '../../skin/pixels';

/** The knob is 16 x 16. */
export const KNOB = 16;

/** `GetStepPos`. */
export function stepPos(step: number, width: number, division: number): number {
  return step * Math.floor(width / (division + 1));
}

/** The left edge of the DRAWN knob: `stepPos`, except the second step of the two-step slider (`width - 16`). */
export function knobX(step: number, width: number, division: number): number {
  return division === 1 && step === 1 ? width - KNOB : stepPos(step, width, division);
}

export function clampStep(step: number, division: number): number {
  return Math.min(division, Math.max(0, step));
}

export type SliderPress =
  | { readonly kind: 'drag' }
  | { readonly kind: 'step'; readonly step: number }
  | { readonly kind: 'none' };

/**
 * `GetSliderStep`: a press at `(x, y)` relative to the control's top-left on a slider of `width x height` at `step`.
 * On the knob: a drag begins. Elsewhere inside the control: one step toward the press (`x > knob left` is +1, else -1), clamped.
 */
export function pressSlider(
  step: number,
  division: number,
  width: number,
  height: number,
  x: number,
  y: number,
): SliderPress {
  if (y < 0 || y >= height) return { kind: 'none' };
  const knob = knobX(step, width, division);
  if (x >= knob && x < knob + KNOB) return { kind: 'drag' };
  if (x < 0 || x >= width) return { kind: 'none' };
  const next = x > stepPos(step, width, division) ? step + 1 : step - 1;
  return { kind: 'step', step: clampStep(next, division) };
}

/** `GetRangeSlider`: one mouse move of a drag at `x` (relative to the control's left edge). */
export function dragSlider(step: number, division: number, width: number, x: number): number {
  let s = step;
  if (x > stepPos(s, width, division)) s += 1;
  if (x < stepPos(s, width, division)) s -= 1;
  return clampStep(s, division);
}

// ---- the painter ---------------------------------------------------------------------------------------------------------

export interface SliderImages {
  readonly bar: PixelImage | null;
  readonly knob: PixelImage | null;
}

/**
 * Paints the slider through `g` (the 2D context of the placeholder canvas, already scaled for the device pixel ratio): the bar stretched over
 * the `width x height` rect, the knob at its position. Missing images fall back to a flat bar and a square knob. A DOM without canvas
 * support (a test environment) leaves everything alone.
 */
export function paintSlider(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  step: number,
  division: number,
  images: SliderImages,
): void {
  if (typeof document === 'undefined') return;
  const buf = createBuffer(width, height);
  if (images.bar) blitScaled(buf, images.bar, 0, 0, width, height);
  else {
    fillRect(
      buf,
      0,
      Math.floor(height / 2) - 1,
      width,
      Math.floor(height / 2) + 1,
      [0x40, 0x40, 0x40, 0xff],
    );
  }
  const kx = knobX(step, width, division);
  if (images.knob) blitScaled(buf, images.knob, kx, 0, KNOB, KNOB);
  else fillRect(buf, kx, 0, kx + KNOB, KNOB, [0xff, 0xff, 0xff, 0xff]);
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const octx = off.getContext('2d');
  if (!octx) return;
  octx.putImageData(new ImageData(new Uint8ClampedArray(buf.data), width, height), 0, 0);
  g.clearRect(0, 0, width, height);
  g.imageSmoothingEnabled = false;
  g.drawImage(off, 0, 0, width, height);
}
