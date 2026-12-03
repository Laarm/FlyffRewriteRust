// The pointer math of the model viewer (`CWndModelView::OnMouseMove`, `OnMouseWheel`, `src:_Interface/WndModelView.cpp:249-300`; Plan/45 §27.7; WP-UI-67). Pure. The view is V15's: the model's turn about the vertical axis
// (`m_fRotX`), its pitch (`m_fRotY`), the pan and the scale; the world matrix `Scale . RotY . RotX . Translate` is composed by the preview renderer's camera (`render/preview/viewCamera.ts`), whose agreement with this
// state is pinned by `viewMath.test.ts`.

import type { Point } from '../../layout/geometry';

/** The interactive state: the fields are the ones of `PreviewView` of the preview renderer (the shell treats it as an opaque message). */
export interface ViewState {
  readonly rotYDeg: number;
  readonly rotXDeg: number;
  readonly panX: number;
  readonly panY: number;
  readonly scale: number;
}

/** `m_fRotX = 0, m_fRotY = 0, m_fTransX = 0, m_fTransY = -0.6, m_fScale = 1.2`. */
export const DEFAULT_VIEW: ViewState = { rotYDeg: 0, rotXDeg: 0, panX: 0, panY: -0.6, scale: 1.2 };

/** V15 does not clamp the scale (a negative scale mirrors the model); the port keeps it in a sane range (FIX). */
export const SCALE_MIN = 0.2;
export const SCALE_MAX = 4;
/** `m_fScale += 0.1` per wheel event. */
export const SCALE_STEP = 0.1;
/** `* 0.75` degrees per pixel of a left drag. */
export const ROTATE_PER_PX = 0.75;
/** `* 0.01` per pixel of a right drag. */
export const PAN_PER_PX = 0.01;

export const clampScale = (s: number): number => Math.min(SCALE_MAX, Math.max(SCALE_MIN, s));

/** Left drag: `m_fRotX += (old.x - x) * 0.75`, `m_fRotY += (old.y - y) * 0.75`. */
export function dragRotate(v: ViewState, old: Point, now: Point): ViewState {
  return {
    ...v,
    rotYDeg: v.rotYDeg + (old.x - now.x) * ROTATE_PER_PX,
    rotXDeg: v.rotXDeg + (old.y - now.y) * ROTATE_PER_PX,
  };
}

/** Right drag: `m_fTransX += (old.x - x) * 0.01`, `m_fTransY -= (old.y - y) * 0.01`. */
export function dragPan(v: ViewState, old: Point, now: Point): ViewState {
  return {
    ...v,
    panX: v.panX + (old.x - now.x) * PAN_PER_PX,
    panY: v.panY - (old.y - now.y) * PAN_PER_PX,
  };
}

/** The wheel: `m_fScale += 0.1` up, `-= 0.1` down (one step per event whatever the delta), clamped to `[0.2, 4]`; `notches > 0` is up. */
export function wheelScale(v: ViewState, notches: number): ViewState {
  if (notches === 0) return v;
  return { ...v, scale: clampScale(v.scale + (notches > 0 ? SCALE_STEP : -SCALE_STEP)) };
}

/** The canvas of the viewer inside the client rect: inset by 16 px on every side (`viewport = (16, 16, clientW - 32, clientH - 32)`, the `WIDC_CUSTOM1` variant is commented out in V15). */
export const VIEW_INSET = 16;
export function viewRect(
  clientW: number,
  clientH: number,
): { l: number; t: number; r: number; b: number } {
  return {
    l: VIEW_INSET,
    t: VIEW_INSET,
    r: Math.max(VIEW_INSET + 1, clientW - VIEW_INSET),
    b: Math.max(VIEW_INSET + 1, clientH - VIEW_INSET),
  };
}

/** `AdjustMinRect( 288, 208 )` and `AdjustMaxRect( 640, 640 )` of `SetWndRect`. */
export const MIN_SIZE = { w: 288, h: 208 } as const;
export const MAX_SIZE = { w: 640, h: 640 } as const;
