// `ModelViewService` (`ui.modelView`, Plan/42 §19.4 S, 45 §27.7; WP-UI-67): the try-on model viewer.
//
//   ui.modelView.setPorts(ports)     45 (`features/modelView`): the own look, the item rows and the preview renderer
//   (applet)   APP_MODEL_VIEW (`/open WndModelView`, feature `features.model_view`): opens showing the own character as equipped
//   ui.modelView.showItem(itemId)    the right double click of an item grid slot (`wm.modelViewItem`): creates the viewer when none is open and calls `setPart`, DESTROYING the new window when that
//                                    answers `false`; an open viewer only gets `setPart` (a `false` changes nothing)
//   ui.modelView.window() / state() / closeAll()

import { APP_MODEL_VIEW } from '../../../gen/defs/resdata';
import type { WindowManager } from '../../wm/WindowManager';
import { type ModelViewPorts, NULL_MODEL_VIEW_PORTS } from './ports';
import { WndModelView } from './WndModelView';

export * from './ports';
export * from './tryOn';
export * from './viewMath';
export { modelViewTrigger } from './trigger';
export { WndModelView } from './WndModelView';

export interface ModelViewDeps {
  readonly wm: WindowManager;
}

export class ModelViewService {
  readonly #wm: WindowManager;
  #ports: ModelViewPorts = NULL_MODEL_VIEW_PORTS;
  /** The stable ports the window reads: delegates to the installed ones. */
  readonly ports: ModelViewPorts;

  constructor(deps: ModelViewDeps) {
    this.#wm = deps.wm;
    this.ports = {
      own: () => this.#ports.own(),
      prop: (id) => this.#ports.prop(id),
      previews: () => this.#ports.previews(),
    };
    deps.wm.applets.register({
      app: APP_MODEL_VIEW,
      factory: () => new WndModelView(() => this.ports),
    });
    deps.wm.modelViewItem = (itemId) => {
      this.showItem(itemId);
    };
  }

  setPorts(ports: ModelViewPorts): void {
    this.#ports = ports;
  }

  /** The applet: the viewer with the own character (an open one is focused). */
  open(): WndModelView | null {
    return this.#wm.open<WndModelView>(APP_MODEL_VIEW);
  }

  window(): WndModelView | null {
    const w = this.#wm.get(APP_MODEL_VIEW);
    return w instanceof WndModelView ? w : null;
  }

  /** `CWndItemCtrl::OnRButtonDblClk`'s body: returns whether the item is shown now. */
  showItem(itemId: number): boolean {
    const open = this.window();
    if (open) return open.trySetPart(itemId);
    const w = this.open();
    if (!w) return false;
    if (w.trySetPart(itemId)) return true;
    w.destroy();
    return false;
  }

  closeAll(): void {
    this.#wm.close(APP_MODEL_VIEW);
  }

  state(): { open: boolean; subjectKind: string; equip: [number, number][]; view: unknown } {
    const w = this.window();
    if (!w) return { open: false, subjectKind: 'none', equip: [], view: null };
    return { open: true, ...w.state() };
  }
}
