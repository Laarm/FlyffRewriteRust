// The camera of the model viewer's try-on view (task ui-help-gm, WP-UI-67; `CWndModelView::OnDraw`, `src:_Interface/WndModelView.cpp:78-200`). V15 draws the model through an orthographic view (eye `(0, 0.7, -3.5)`,
// look-at `(0, 0, 3)`, height `cot(pi / 8)`) and composes the world matrix `Scale . RotY(rotYDeg) . RotX(rotXDeg) . Translate(panX, panY, 0)` (D3DX row vectors: the pan comes AFTER the rotation and is not scaled).
// The preview renderer keeps the model transform of its preset (`Scale . RotY . Translate`, the sim-owned pose is not touched), so the same image is made by moving the CAMERA: with the preset matrix `M0`, the
// base view `V` and the viewer matrix `W`, the model point `p` lands where `p . W . V` puts it, and `p . M0 . V'` with `V' = M0^-1 . W . V` is the same point. `V'` is a uniform scale `k` times a rigid view
// (the preset scale `s0` is uniform, `W` has the uniform `s`): the rigid part is the camera pose, `k` divides the height of the orthographic view. The renderer has perspective cameras only, so the pose is placed
// 500 units away (the `orthoCamera` approximation of `presets.ts`).

import { inverse, lookAtLH, multiply, rotationX, rotationY, scaling, translation } from '../d3dx';
import type { Vec3LH } from '../types';
import type { CameraState } from '../types';
import { ORTHO_HEIGHT, presetCamera, presetModelMatrixLH, type PreviewPreset } from './presets';

/** The interactive state of the viewer. */
export interface PreviewView {
  /** `m_fRotX` of V15: the model's turn about the vertical axis (degrees). */
  readonly rotYDeg: number;
  /** `m_fRotY` of V15: the pitch (degrees). */
  readonly rotXDeg: number;
  readonly panX: number;
  readonly panY: number;
  readonly scale: number;
}

/** `m_fRotX = m_fRotY = 0, m_fTransX = 0, m_fTransY = -0.6, m_fScale = 1.2`. */
export const DEFAULT_PREVIEW_VIEW: PreviewView = {
  rotYDeg: 0,
  rotXDeg: 0,
  panX: 0,
  panY: -0.6,
  scale: 1.2,
};

const RAD = Math.PI / 180;
const EYE_DISTANCE = 500;

/** V15's world matrix of the viewer: `Scale . RotY . RotX . Translate` (D3DX row vectors; `matWorld = I * matScale * matRotX * matRotY * matTrans`). */
export function viewerWorldMatrix(v: PreviewView): number[] {
  return multiply(
    multiply(
      multiply(scaling(v.scale, v.scale, v.scale), rotationY(v.rotYDeg * RAD)),
      rotationX(v.rotXDeg * RAD),
    ),
    translation(v.panX, v.panY, 0),
  );
}

/** The camera that shows the preset's model as the viewer matrix would: the rigid pose and the factor `k` that divides the view height. */
export interface EquivalentView {
  readonly eye: Vec3LH;
  readonly lookAt: Vec3LH;
  readonly up: Vec3LH;
  /** The uniform scale of the combined view: the orthographic height is `ORTHO_HEIGHT / k`. */
  readonly k: number;
  /** The distance of the preset's model origin from the eye along the view axis. */
  readonly originDepth: number;
}

export function equivalentView(preset: PreviewPreset, v: PreviewView): EquivalentView {
  const base = presetCamera(preset);
  const view = lookAtLH(base.pos, base.lookAt, base.up);
  const m0 = presetModelMatrixLH(preset);
  // V' = M0^-1 . W . V
  const m = multiply(multiply(inverse(m0), viewerWorldMatrix(v)), view);
  const row = (r: number): [number, number, number] => [
    m[r * 4] ?? 0,
    m[r * 4 + 1] ?? 0,
    m[r * 4 + 2] ?? 0,
  ];
  const k = Math.hypot(...row(0)) || 1;
  // the columns of the rotation part are the view axes (x, y, z) in model space
  const axis = (c: number): Vec3LH => [(m[c] ?? 0) / k, (m[4 + c] ?? 0) / k, (m[8 + c] ?? 0) / k];
  const ax = axis(0);
  const ay = axis(1);
  const az = axis(2);
  const t: Vec3LH = [(m[12] ?? 0) / k, (m[13] ?? 0) / k, (m[14] ?? 0) / k];
  // the eye is where the three plane distances are zero: t = -(x.eye, y.eye, z.eye)
  const eye: Vec3LH = [
    -(t[0] * ax[0] + t[1] * ay[0] + t[2] * az[0]),
    -(t[0] * ax[1] + t[1] * ay[1] + t[2] * az[1]),
    -(t[0] * ax[2] + t[1] * ay[2] + t[2] * az[2]),
  ];
  return {
    eye,
    lookAt: [eye[0] + az[0], eye[1] + az[1], eye[2] + az[2]],
    up: ay,
    k,
    originDepth: t[2],
  };
}

/**
 * The `CameraState` of a preset seen with the viewer's view: the pose of {@link equivalentView} moved back along its axis until the model origin is 500 units from the eye, the field of view that gives
 * the view height `ORTHO_HEIGHT / k` at that plane.
 */
export function viewCamera(preset: PreviewPreset, v: PreviewView): CameraState {
  const e = equivalentView(preset, v);
  const dir: Vec3LH = [e.lookAt[0] - e.eye[0], e.lookAt[1] - e.eye[1], e.lookAt[2] - e.eye[2]];
  const back = EYE_DISTANCE - e.originDepth;
  const pos: Vec3LH = [
    e.eye[0] - dir[0] * back,
    e.eye[1] - dir[1] * back,
    e.eye[2] - dir[2] * back,
  ];
  const lookAt: Vec3LH = [
    pos[0] + dir[0] * EYE_DISTANCE,
    pos[1] + dir[1] * EYE_DISTANCE,
    pos[2] + dir[2] * EYE_DISTANCE,
  ];
  const height = ORTHO_HEIGHT / e.k;
  return {
    pos,
    lookAt,
    up: e.up,
    fovDiv: Math.PI / (2 * Math.atan(height / 2 / EYE_DISTANCE)),
    yawDeg: 0,
    telescope: 0,
    mode: 'normal',
  };
}
