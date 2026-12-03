// The lazy `help` bundle for the help windows, the login notice and the instant-help lines (Plan/14 §10.5, 45 §27.4; task ui-help-gm): `ctx.data?.bundle( 'help' )` when it is in, `ctx.bundles.ensure( 'help' )` otherwise
// (the same two calls as `features/events/helpPanels.ts`). ONE source per context: the load is started once, a failure is logged once and resolves with `null` (the windows stay empty), the bundle is fetched AFTER
// login, so it is unaffected by the login-gated asset cookies.

import type { ClientContext } from '../../app/context';
import type { HelpBundle } from '../../gen/bundles';

export interface HelpSource {
  /** The bundle when it is in. */
  data(): HelpBundle | null;
  /** Starts the load (once) and resolves with the bundle; `null` after a failure. */
  load(): Promise<HelpBundle | null>;
  /** `true` once a load failed. */
  failed(): boolean;
}

const sources = new WeakMap<ClientContext, HelpSource>();

export function helpSourceOf(ctx: ClientContext): HelpSource {
  const known = sources.get(ctx);
  if (known) return known;
  let pending: Promise<HelpBundle | null> | null = null;
  let failed = false;
  const source: HelpSource = {
    // some test contexts carry a data stub without `bundle`; the chat window must open anyway
    data: () => {
      const index = ctx.data as { bundle?: (name: 'help') => HelpBundle | undefined } | null;
      return typeof index?.bundle === 'function' ? (index.bundle('help') ?? null) : null;
    },
    failed: () => failed,
    load: () => {
      const have = source.data();
      if (have) return Promise.resolve(have);
      if (failed) return Promise.resolve(null);
      const fail = (e: unknown): null => {
        failed = true;
        ctx.log.warn('notice', `the help bundle could not be loaded: ${String(e)}`);
        return null;
      };
      try {
        pending ??= ctx.bundles.ensure('help').then(() => source.data(), fail);
      } catch (e) {
        // a loader that is not ready throws instead of rejecting (a window must never fail to open because of it)
        pending = Promise.resolve(fail(e));
      }
      return pending;
    },
  };
  sources.set(ctx, source);
  return source;
}
