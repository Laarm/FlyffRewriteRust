// `InputHooks.closeOnMove` (Plan/43 §6.8, §17; task m7-client-fixes): the V15 block of `CWndWorld::Process`
// (`WndWorld.cpp:8263-8711`, `__VER` 15) that closes windows while the avatar is not standing still. The input layer calls the
// hook on EVERY 60 Hz tick of a moving avatar (`input/worldTick.ts` `worldStep`, the original too: no throttle), so everything here
// is idempotent and silent while nothing is open.
//
// Two parts that touch disjoint windows (the C++ is one flat sequence, the split is not observable):
//   - Part B: the transactional windows (NPC dialog and shop, trade, vendor, bank, guild bank, mail, beauty, mini-games) close
//     through `closeTransactional('Moved')` with their cancel messages (`SendTradeCancel`, `SendCloseShopWnd`, `SendCloseBankWnd`,
//     `SendCloseGuildBankWnd`, ...), after the popup of the mover menu is hidden (`m_wndMenuMover.SetVisible( FALSE )`, `:8285`).
//   - Part A: the plain windows of `MOVE_CLOSE_APPS` close like the close button does (`Destroy()`).

import {
  APP_DIALOG_EVENT,
  APP_GUILDCOMBAT_1TO1_OFFER,
  APP_GUILDCOMBAT_1TO1_OFFERSTATE,
  APP_GUILDCOMBAT_1TO1_SELECTION,
  APP_GUILDCOMBAT_RANKING,
  APP_GUILDCOMBAT_RANK_P,
  APP_GUILDCOMBAT_SELECTION,
  APP_GUILD_WAR_STATE,
  APP_CLOSE_EXISTING_CONNECTION,
  APP_HEAVEN_TOWER,
  APP_RAINBOWRACE_INFO,
  APP_RAINBOWRACE_OFFER,
  APP_RAINBOWRACE_PRIZE,
  APP_RAINBOWRACE_RANKING,
  APP_RAINBOWRACE_RULE,
  APP_RR_MINIGAME_ARITHMETIC,
  APP_RR_MINIGAME_CARD,
  APP_RR_MINIGAME_DICE,
  APP_RR_MINIGAME_KAWIBAWIBO,
  APP_RR_MINIGAME_LADDER,
  APP_RR_MINIGAME_STOPWATCH,
  APP_RR_MINIGAME_TYPING,
  APP_SECRETROOM_BOARD,
  APP_SECRETROOM_OFFER,
  APP_SECRETROOM_OFFERSTATE,
  APP_SECRETROOM_SELECTION,
  APP_SECRETROOM_TAXRATE_CHECK,
} from '../gen/defs/resdata';
import { fullUi } from '../features/common/module';
import { sharedOf } from '../features/common/shared';
import type { ClientContext } from './context';

/**
 * The plain windows that close when the avatar moves, in the order of the C++ (`WndWorld.cpp`, the line of each `GetWndBase`
 * in a comment). Exactly the V15 list: no lord window (the V15 block has none), no secret-room quick window 754, info box 710,
 * cancel confirm 760, rate change 715 or guild-member windows 751/752, no `APP_GUILDCOMBAT_OFFER/OFFERSTATE` 545/547 (they sit
 * in `#if __VER < 11`), not the race button 803 or the progress list 792, no quiz or quest window.
 *
 * FIX: the C++ closes `APP_SECRETROOM_TEXRATE_CHECK` 708 (`:8655`), a legacy name that no window uses (`WndSecretRoom.cpp:809`
 * builds the tax-check window on `APP_SECRETROOM_TAXRATE_CHECK` 716), so the original never closed that window; the port does,
 * which is what the line meant.
 */
export const MOVE_CLOSE_APPS: readonly number[] = [
  APP_DIALOG_EVENT, // 644, :8497 (__TRADESYS: the item-exchange list of an NPC)
  APP_HEAVEN_TOWER, // 734, :8504
  APP_GUILDCOMBAT_RANK_P, // 575, :8609
  APP_GUILDCOMBAT_RANKING, // 521, :8612
  APP_GUILD_WAR_STATE, // 519, :8615
  APP_CLOSE_EXISTING_CONNECTION, // 266, :8618 (the in-game join confirm of the siege sits on this layout)
  APP_GUILDCOMBAT_SELECTION, // 551, :8626
  APP_GUILDCOMBAT_1TO1_SELECTION, // 672, :8635
  APP_GUILDCOMBAT_1TO1_OFFERSTATE, // 676, :8638
  APP_GUILDCOMBAT_1TO1_OFFER, // 675, :8641
  APP_SECRETROOM_SELECTION, // 702, :8646
  APP_SECRETROOM_OFFER, // 700, :8649
  APP_SECRETROOM_OFFERSTATE, // 704, :8652
  APP_SECRETROOM_TAXRATE_CHECK, // 716 (the C++ line :8655 names the dead 708)
  APP_SECRETROOM_BOARD, // 747, :8658
  APP_RAINBOWRACE_OFFER, // 766, :8663
  APP_RAINBOWRACE_INFO, // 768, :8666
  APP_RAINBOWRACE_RULE, // 770, :8669
  APP_RAINBOWRACE_RANKING, // 772, :8672
  APP_RAINBOWRACE_PRIZE, // 774, :8675
  APP_RR_MINIGAME_KAWIBAWIBO, // 795, :8678
  APP_RR_MINIGAME_DICE, // 796, :8681
  APP_RR_MINIGAME_ARITHMETIC, // 797, :8684
  APP_RR_MINIGAME_STOPWATCH, // 798, :8687
  APP_RR_MINIGAME_TYPING, // 799, :8690
  APP_RR_MINIGAME_CARD, // 800, :8693
  APP_RR_MINIGAME_LADDER, // 801, :8696
];

/** What the move rule needs from the client: narrow so that the core is unit-testable with fakes. */
export interface MoveCloseEnv {
  /** `m_wndMenuMover.SetVisible( FALSE )`: silent while the popup is hidden. */
  moverMenuHide(): void;
  /** The transactional windows with their cancel messages; silent while nothing is open. */
  closeTransactional(reason: 'Moved'): unknown;
  /** `CWndBase::Destroy` of the window of an app (the same close as the close button); nothing while it is absent. */
  closeApp(app: number): void;
}

/** One pass of the move rule over `env`: Part B first, then Part A. */
export function closeMoveWindows(env: MoveCloseEnv): void {
  env.moverMenuHide();
  env.closeTransactional('Moved');
  for (const app of MOVE_CLOSE_APPS) env.closeApp(app);
}

/** The `InputHooks.closeOnMove` provider: inert while the UI does not exist yet. */
export function closeOnMove(ctx: ClientContext): void {
  const ui = fullUi(ctx);
  if (!ui) return;
  const transactional = sharedOf(ctx).transactional;
  closeMoveWindows({
    moverMenuHide: () => {
      const menu = ui.npc.moverMenu;
      if (menu.shown) menu.hide();
    },
    closeTransactional: (reason) => transactional.closeTransactional(reason),
    closeApp: (app) => {
      ui.wm.close(app);
    },
  });
}
