// The standard dialogs of the window catalog (`BUILT_CONTROLLERS` of `catalog.ts`, task ui-closure, WP-UI-68): the three framework layouts
// `APP_MESSAGEBOX` (500), `APP_TRADE_GOLD` (116) and `APP_COMMITEM_DIALOG` (490) exist as the classes below and are shown only by
// `MessageBoxService` (the service stays the one creator of these boxes); this row just records that the shells exist, so that the
// catalog does not call them pending.
import type { WndCtor } from '../catalog';
import { ConfirmBoxWnd } from './ConfirmBox';
import { MessageBoxWnd } from './MessageBoxWnd';
import { QuantityBoxWnd } from './QuantityBox';

export const FRAMEWORK_CONTROLLERS: Readonly<Record<string, () => Promise<WndCtor>>> = {
  APP_MESSAGEBOX: () => Promise.resolve(MessageBoxWnd),
  APP_TRADE_GOLD: () => Promise.resolve(QuantityBoxWnd),
  APP_COMMITEM_DIALOG: () => Promise.resolve(ConfirmBoxWnd),
};
