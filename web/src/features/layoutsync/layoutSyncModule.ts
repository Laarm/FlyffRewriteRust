// The `options.layoutsync` handler module (task ui-options, WP-CLIENT-35): wires the pure machine (`layoutSync.ts`) to the network
// (`ClientUiLoad` in, `ClientUiSave` out), the screen state, the window-rect store and the page lifecycle.

import { create } from '@bufbuild/protobuf';
import type { HandlerModule } from '../../app/features';
import type { ClientContext } from '../../app/context';
import { ClientUiSaveSchema } from '../../gen/proto/flyff/v1/session_pb';
import { onVisibility } from '../../platform/visibility';
import { safeStorage } from '../../platform/storage';
import { REGINFO_KEY_PREFIX } from '../../ui/wm/regInfo';
import { createFeatureContext, fullUi } from '../common/module';
import { addProbeMember } from '../common/probe';
import { LayoutSync, SYNC_KEY_PREFIX } from './layoutSync';

const syncs = new WeakMap<ClientContext, LayoutSync>();

/** The sync machine of a context; `undefined` before the module registered (tests). */
export function layoutSyncOf(ctx: ClientContext): LayoutSync | undefined {
  return syncs.get(ctx);
}

export function registerLayoutSync(ctx: ClientContext): LayoutSync {
  const fc = createFeatureContext(ctx, 'options');
  const regInfo = () => fullUi(ctx)?.regInfo ?? null;
  const sync = new LayoutSync({
    syncKey: () => {
      const key = regInfo()?.key ?? null;
      return key === null ? null : `${SYNC_KEY_PREFIX}${key.slice(REGINFO_KEY_PREFIX.length)}`;
    },
    readStore: (k) => safeStorage.local.get(k),
    writeStore: (k, v) => {
      safeStorage.local.set(k, v);
    },
    removeStore: (k) => {
      safeStorage.local.remove(k);
    },
    readRaw: () => regInfo()?.readRaw() ?? null,
    replace: (text) => regInfo()?.replace(text) ?? false,
    applyToOpen: () => {
      regInfo()?.applyToOpen();
    },
    saveAll: () => {
      regInfo()?.saveAll();
    },
    send: (layoutJson) => {
      ctx.net.sender.send({
        case: 'clientUiSave',
        value: create(ClientUiSaveSchema, { layoutJson }),
      });
    },
    inGame: () => ctx.machine.screen.s === 'InGame',
    warn: (message) => {
      ctx.log.warn('layout', message);
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => {
      clearTimeout(h as ReturnType<typeof setTimeout>);
    },
  });
  syncs.set(ctx, sync);

  // the local record: every write of the store is heard once the UI exists
  const hooked = new WeakSet<object>();
  const hook = (): void => {
    const r = regInfo();
    if (!r || hooked.has(r)) return;
    hooked.add(r);
    r.onWrite((text) => {
      sync.onLocalWrite(text);
    });
  };
  ctx.tickSystems.register('options.layoutsync.hook', hook);
  hook();

  fc.net.on('clientUiLoad', (m) => {
    sync.onLoad(m.layoutJson, ctx.stores.sessionStore.getState().reattached);
  });
  fc.net.on('worldReadInfo', () => {
    sync.onWorldReadInfo();
  });
  fc.net.on('chatSettingsNtf', () => {
    sync.onChatSettings();
  });

  ctx.machine.subscribe((screen, previous) => {
    hook();
    sync.onScreen(screen.s === 'InGame', screen.s === 'Entering' && previous.s !== 'Entering');
  });
  onVisibility((e) => {
    if (e === 'pagehide' || e === 'hidden') sync.onHidden();
  });

  addProbeMember(ctx, 'layoutSync', () => ({ ...sync.snapshot(), state: sync.snapshot().state }));
  addProbeMember(ctx, 'flushLayoutSync', () => sync.flush());
  return sync;
}

export const layoutSyncModule: HandlerModule = {
  id: 'options.layoutsync',
  register(ctx) {
    registerLayoutSync(ctx);
  },
};
