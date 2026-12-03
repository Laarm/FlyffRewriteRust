// `WndModelView` (`CWndModelView`, `src:_Interface/WndModelView.cpp:29-435`, Plan/42 §19.4 S, 45 §27.7; WP-UI-67): `APP_MODEL_VIEW` (layout 208 x 288, "Model Viewer", `WBS_THICKFRAME`, feature `features.model_view`), the TRY-ON window:
// the own character (or a pet) wearing an item of the bag. A right double click on an item grid slot calls `ui.modelView.showItem( itemId )`; `setPart` swaps the part (`tryOn.ts`) and the preview shows the new look. The drawing
// area is the client rect inset by 16 px on every side (the `WIDC_CUSTOM1` variant is commented out in V15), so the canvas follows a resize. A left drag turns and pitches the model, a right drag pans it, the wheel zooms
// (`viewMath.ts`; the camera composes V15's `Scale . RotY . RotX . Translate`). The window closes its preview handle in `onDestroy`.
// V15's `SetWndRect( AdjustMinRect( 288, 208 ), AdjustMaxRect( 640, 640 ) )` runs once at `Create` with the layout rect, so the window opens 288 wide: `onInitialUpdate` applies the same bounds to its own rect.

import { APP_MODEL_VIEW } from '../../../gen/defs/resdata';
import { type Point, type Rect, rectEq, rectHeight, rectWidth } from '../../layout/geometry';
import { WBS_THICKFRAME } from '../../layout/styles';
import { adjustMaxRect, adjustMinRect } from '../../wm/dragMath';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import type { CorePreviewHandle } from '../char/ports';
import { type ModelViewPorts, NULL_MODEL_VIEW_PORTS } from './ports';
import { copySubject, ownState, setPart, type TryState, type TrySubject } from './tryOn';
import {
  DEFAULT_VIEW,
  dragPan,
  dragRotate,
  MAX_SIZE,
  MIN_SIZE,
  viewRect,
  type ViewState,
  wheelScale,
} from './viewMath';

const CANVAS = 'modelview';

/** What the probe `features.modelView()` reads. */
export interface ModelViewState {
  readonly subjectKind: string;
  readonly equip: [number, number][];
  readonly view: ViewState;
}

export class WndModelView extends WndNeuz {
  readonly appId = APP_MODEL_VIEW;
  readonly #ports: () => ModelViewPorts;
  #state: TryState<TrySubject> | null = null;
  #view: ViewState = DEFAULT_VIEW;
  #preview: CorePreviewHandle | null = null;
  /** The client size the canvas was made for. */
  #canvasFor = { w: 0, h: 0 };
  #drag: 'rotate' | 'pan' | null = null;
  #old: Point = { x: 0, y: 0 };

  constructor(ports: () => ModelViewPorts = () => NULL_MODEL_VIEW_PORTS) {
    super();
    this.#ports = ports;
  }

  /** `InitDialog( APP_MODEL_VIEW, WBS_THICKFRAME, ... )`. */
  override initialize(parent: WndBase, extraStyle = 0): boolean {
    return super.initialize(parent, WBS_THICKFRAME | extraStyle);
  }

  /** `SetWndRect`: the minimum size 288 x 208, the maximum 640 x 640 (a drag-resize and a stored rect obey it). */
  override constrainResize(next: Rect, current: Rect): Rect {
    return adjustMaxRect(
      adjustMinRect(next, current, MIN_SIZE.w, MIN_SIZE.h),
      current,
      MAX_SIZE.w,
      MAX_SIZE.h,
    );
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    // `CWndBase::Create` calls the overridden `SetWndRect` with the layout rect: the 208 px layout opens 288 wide
    const r = this.rectWindow;
    const adjusted = this.constrainResize(r, r);
    if (!rectEq(r, adjusted)) this.setWndRect(adjusted, false);
    this.moveParentCenter();
    this.#initMover();
  }

  /** `InitMoverModel`: the own character as equipped. */
  #initMover(): void {
    const own = this.#ports().own();
    this.#state = own ? ownState(own) : null;
  }

  /** The viewer shows a pet. */
  get showsPet(): boolean {
    return this.#state?.pet ?? false;
  }
  get viewState(): ViewState {
    return this.#view;
  }
  get subject(): TrySubject | null {
    return this.#state?.subject ?? null;
  }

  state(): ModelViewState {
    const s = this.#state?.subject;
    return {
      subjectKind: s?.kind ?? 'none',
      equip: s ? [...s.equip].map(([part, e]): [number, number] => [part, e.itemId]) : [],
      view: this.#view,
    };
  }

  /** `SetPart( pProp )`: `true` when the item (or pet) is shown now. */
  trySetPart(itemId: number): boolean {
    const ports = this.#ports();
    const own = ports.own();
    if (!own) return false;
    this.#state ??= ownState(own);
    const result = setPart(this.#state, own, ports.prop(itemId));
    const changed = result.state !== this.#state;
    this.#state = result.state;
    if (changed) this.#preview?.setSubject?.(result.state.subject);
    return result.ok;
  }

  // ---- the canvas ---------------------------------------------------------------------------------------------------------------------

  override onSize(type: number, cx: number, cy: number): void {
    super.onSize(type, cx, cy);
    this.#placeCanvas();
  }

  /** The canvas is the client rect inset by 16 px: it follows a resize (the preview is opened again on the new canvas). */
  #placeCanvas(): void {
    if (!this.isCreated) return;
    const w = rectWidth(this.rectClient);
    const h = rectHeight(this.rectClient);
    if (w === this.#canvasFor.w && h === this.#canvasFor.h && this.#preview !== null) return;
    this.#closePreview();
    this.removeCustomCanvas(CANVAS);
    this.#canvasFor = { w, h };
    const canvas = this.addCustomCanvas(CANVAS, viewRect(w, h));
    const previews = this.#ports().previews();
    const subject = this.#state?.subject;
    if (!canvas || !previews || !subject) return;
    this.#preview = previews.open({ canvas, preset: 'tryOn', subject: copySubject(subject) });
    this.#preview?.setSubject?.(subject);
    this.#preview?.setView?.(this.#view);
  }

  #closePreview(): void {
    this.#preview?.close();
    this.#preview = null;
  }

  override onDestroy(): void {
    this.#closePreview();
    super.onDestroy();
  }

  // ---- the pointer ---------------------------------------------------------------------------------------------------------------------

  override onLButtonDown(pt: Point): void {
    this.setCapture();
    this.#old = pt;
    this.#drag = 'rotate';
  }
  override onLButtonUp(): void {
    this.releaseCapture();
    this.#drag = null;
  }
  override onRButtonDown(pt: Point): void {
    this.setCapture();
    this.#old = pt;
    this.#drag = 'pan';
  }
  override onRButtonUp(): void {
    this.releaseCapture();
    this.#drag = null;
  }

  override onMouseMove(pt: Point): void {
    if (this.#drag === null) return;
    this.#view =
      this.#drag === 'rotate'
        ? dragRotate(this.#view, this.#old, pt)
        : dragPan(this.#view, this.#old, pt);
    this.#old = pt;
    this.#preview?.setView?.(this.#view);
  }

  override onMouseWheel(notches: number): void {
    this.#view = wheelScale(this.#view, notches);
    this.#preview?.setView?.(this.#view);
  }
}
