// The `features.hide_pets` gate (Plan/45 §27.2, task ui-options): with the feature off both pet options ("hide pets" and "pets not
// targetable") are hidden AND treated as off. The `features.ignore_npc_dialogue` gate (D-024, `__IGNORE_NPC_DIALOGUE`) is the same rule for the one
// option of that key. ONE helper per option, used by the input host (`optionsOf`), the fx hook and the
// nameplate options of the renderer hosts; `render-tiers` uses the same helper for the renderer options. This file imports only
// `schema.ts` and `store.ts`, never a group file, so `app/` code may import it without a cycle.

import type { ClientContext } from '../../app/context';
import { defineOptionsStore } from './store';

/** `render.hidePets` as the game sees it: false while `features.hide_pets` is off. */
export function effectiveHidePets(ctx: ClientContext): boolean {
  return (
    ctx.features.features.hide_pets &&
    defineOptionsStore(ctx.stores.registry).getState().render.hidePets
  );
}

/** `input.offTarget` as the game sees it: false while `features.hide_pets` is off. */
export function effectiveOffTarget(ctx: ClientContext): boolean {
  return (
    ctx.features.features.hide_pets &&
    defineOptionsStore(ctx.stores.registry).getState().input.offTarget
  );
}

/**
 * `game.ignoreNpcDialogue` as the game sees it: false while `features.ignore_npc_dialogue` is off (D-024). In the original the define adds the option
 * `g_Option.ignoreNpcDialogue`, its check box (`WndOption.cpp:200-206, 261-312, 866-872`) and the two tests in `CDPClient::OnChat` that drop the
 * speech of an NPC (`DPClient.cpp:1514-1530`); without the define none of them exists, so an NPC always speaks.
 */
export function effectiveIgnoreNpcDialogue(ctx: ClientContext): boolean {
  return (
    ctx.features.features.ignore_npc_dialogue &&
    defineOptionsStore(ctx.stores.registry).getState().game.ignoreNpcDialogue
  );
}
