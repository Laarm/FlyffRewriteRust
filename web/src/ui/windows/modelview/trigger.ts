// The trigger of the model viewer (`CWndItemCtrl::OnRButtonDblClk`, `src:_Interface/WndItemCtrl.cpp:1459-1488`, Plan/45 §27.7; WP-UI-67): a right DOUBLE click on an occupied slot of an item grid shows the item in the viewer
// unless `features.model_view` is off or the smelting-safety window is open. Every `new ItemGrid(` delegate adds `rightDblClick: modelViewTrigger( this.env, ( slot ) => itemIdAt( slot ) )`.

import { APP_MODEL_VIEW, APP_SMELT_SAFETY } from '../../../gen/defs/resdata';
import type { WndEnv } from '../../wnd/env';

/** The `ItemGridDelegate.rightDblClick` of an item grid whose slots hold items of `itemIdAt( slot )`. */
export function modelViewTrigger(
  env: WndEnv,
  itemIdAt: (slot: number) => number | null | undefined,
): (slot: number) => void {
  return (slot) => {
    if (!env.wm.applets.featureOn(APP_MODEL_VIEW)) return;
    if (env.wm.isOpen(APP_SMELT_SAFETY)) return;
    const itemId = itemIdAt(slot);
    if (itemId === null || itemId === undefined) return;
    env.wm.modelViewItem?.(itemId);
  };
}
