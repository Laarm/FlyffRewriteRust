// The NPC menu entries the UI-closure audit found without an action (task ui-closure, WP-CFEAT-50; Plan/45 §11.2, §29):
//
//  * `MMI_MARKING` (8): the Lodelight NPCs (Flari Pang and the three others of `character.inc`) have a one-entry menu, so a click acts
//    at once: `CWndWorld::OnCommand(MMI_MARKING)` is `g_DPlay.SendHdr(PACKETTYPE_SETLODELIGHT)` (`WndWorld.cpp:5348-5350`), no check
//    on the client. The server checks the range (`gameplay.npc_menu_range`), stores the place as the Return-scroll point and answers
//    `DefinedText TID_GAME_LODELIGHT`.
//  * `MMI_SUMMON_ANGEL` (43): `WndWorld.cpp:4971-5060`. Ten windows forbid it (`TID_GAME_TRADENOTSUMMONANGEL`), an open angel window
//    says `TID_GAME_SUMMONANGELUSING`, else the inventory is made sure to be open (`CreateApplet(APP_INVENTORY)`) and the angel
//    window opens over it. The NPC (`MaMa_PKNPC01`) is placed only while `events.pk` is on at world load.
//
// `MMI_BUFFPET_RELEASE` (142) lives in `features/pets/petsModule.ts` next to `MMI_BUFFPET_STATUS`, where the vis pet item is known.

import { create } from '@bufbuild/protobuf';
import { MMI_MARKING, MMI_SUMMON_ANGEL } from '../../gen/defs/neuz';
import {
  APP_BANK_PASSWORD,
  APP_BEAUTY_SHOP_EX,
  APP_BEAUTY_SHOP_SKIN,
  APP_COMMON_BANK,
  APP_CONFIRM_BANK,
  APP_GUILD_BANK,
  APP_INVENTORY,
  APP_POST,
  APP_REPAIR,
  APP_SHOPEX,
  APP_SUMMON_ANGEL,
  APP_TRADE,
} from '../../gen/defs/resdata';
import { TID_GAME_SUMMONANGELUSING, TID_GAME_TRADENOTSUMMONANGEL } from '../../gen/defs/text';
import { SetLodelightSchema } from '../../gen/proto/flyff/v1/combat_pb';
import { fullUi, type FeatureContext } from '../common/module';
import { sysChat } from '../common/text';
import { inventoryOf } from '../inventory';
import type { MenuFeature } from './menuModule';

/**
 * Registers the `MMI_MARKING` action; returns the unregister function. One `SetLodelight` (no payload) per click, no busy check and
 * no throttle, as in the original.
 */
export function registerMarkingMenu(fc: FeatureContext, menu: MenuFeature): () => void {
  return menu.registerAction(MMI_MARKING, () => {
    // legacy-send: SendHdr
    fc.app.net.sender.send({ case: 'setLodelight', value: create(SetLodelightSchema, {}) });
  });
}

/**
 * The windows that forbid the angel summoning, in the order of the C++ chain (`APP_SHOP_` is `APP_SHOPEX`; `APP_REPAIR` never exists in
 * this client but keeps its place). The texts of `features/npc/busy.ts` differ, so that list is not reused.
 */
export const SUMMON_ANGEL_BUSY: readonly number[] = [
  APP_TRADE,
  APP_REPAIR,
  APP_SHOPEX,
  APP_BEAUTY_SHOP_EX,
  APP_BEAUTY_SHOP_SKIN,
  APP_COMMON_BANK,
  APP_POST,
  APP_CONFIRM_BANK,
  APP_GUILD_BANK,
  APP_BANK_PASSWORD,
];

/** What the angel entry asks of the client (so that the busy table is tested without ten windows). */
export interface SummonAngelEnv {
  /** `g_WndMng.GetWndBase(app) != NULL`. */
  isOpen(app: number): boolean;
  /** `g_WndMng.PutString(prj.GetText(tid), NULL, prj.GetTextColor(tid))`. */
  say(tid: number): void;
  /** Makes sure the inventory is open (`CreateApplet(APP_INVENTORY)` opens it only when it is not). */
  openInventory(): void;
  /** Opens the angel summoning window (`new CWndSummonAngel` + `Initialize`). */
  openAngel(): void;
}

/** `case MMI_SUMMON_ANGEL` of `CWndWorld::OnCommand`. */
export function summonAngelAction(env: SummonAngelEnv): void {
  if (SUMMON_ANGEL_BUSY.some((app) => env.isOpen(app))) {
    env.say(TID_GAME_TRADENOTSUMMONANGEL);
    return;
  }
  if (env.isOpen(APP_SUMMON_ANGEL)) {
    env.say(TID_GAME_SUMMONANGELUSING);
    return;
  }
  env.openInventory();
  env.openAngel();
}

/** Registers the `MMI_SUMMON_ANGEL` action; returns the unregister function. */
export function registerSummonAngelMenu(fc: FeatureContext, menu: MenuFeature): () => void {
  const ctx = fc.app;
  return menu.registerAction(MMI_SUMMON_ANGEL, () => {
    summonAngelAction({
      isOpen: (app) => fullUi(ctx)?.wm.isOpen(app) ?? false,
      say: (tid) => {
        sysChat(fc.texts, fullUi(ctx)?.chat ?? null, tid);
      },
      openInventory: () => {
        const ui = fullUi(ctx);
        if (ui && !ui.wm.isOpen(APP_INVENTORY)) ui.wm.openApplet(APP_INVENTORY);
      },
      // looked up at the click, as the shop does: the inventory feature may register after this one
      openAngel: () => {
        inventoryOf(ctx)?.openSummonAngel();
      },
    });
  });
}
