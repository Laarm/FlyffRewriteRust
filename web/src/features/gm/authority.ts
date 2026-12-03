// The GM authority of the own character (Plan/45 §27.6, task ui-help-gm; VR-073): the stored authority from the join (`selfStore.authority`, the `PlayerData.authorization` of the own `SpawnSelf`) with
// `sessionStore.authority` (`HelloAck.authority`, "UI gating only") as the fallback while the self record is still empty (`selfStore.authority === 0`; real values are the letter codes 68-80).
// The same rule as `OptionsEnv.authority()` of the options feature. Every GM gate of the client (chat input, `/help`, the auto-complete list, the GM windows, `MoverFocusReq`) reads it; the server stays the judge.

import type { ClientContext } from '../../app/context';

export function gmAuthority(ctx: ClientContext): number {
  const self = ctx.stores.selfStore.getState().authority;
  return self > 0 ? self : ctx.stores.sessionStore.getState().authority;
}
