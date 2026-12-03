// The base of the standalone option shells that `applyLayoutBinds` drives (task ui-options, WP-UI-65): `WndOptEtc` (416), `WndOptExSound`
// (694) and `WndOptWindow` (163). A plain `WndNeuz` with its own `appId` (`CodePage.appId` is 0) that forwards the notifications and the
// slider mouse to the binder.

import type { Point } from '../../layout/geometry';
import type { Shortcut } from '../../dnd/shortcut';
import type { WidcKey } from '../../layout/registry';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import { applyLayoutBinds, type LayoutBinder } from './OptionsBound';
import type { OptionsPorts } from './ports';

export abstract class OptionsBoundWindow extends WndNeuz {
  /** The `APP_` name the rows' binds use. */
  protected abstract readonly layoutName: string;
  readonly #ports: () => OptionsPorts;
  #binder: LayoutBinder | null = null;

  constructor(ports: () => OptionsPorts) {
    super();
    this.#ports = ports;
  }

  get binder(): LayoutBinder | null {
    return this.#binder;
  }

  /** Called after the layout controls exist and before the binds are applied (the layout facts of the shell). */
  protected beforeBind(): void {
    // nothing by default
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.beforeBind();
    this.#binder = applyLayoutBinds(this, this.layoutName, this.#ports());
    this.moveParentCenter();
  }

  override onDestroy(): void {
    this.#binder?.dispose();
    super.onDestroy();
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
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
