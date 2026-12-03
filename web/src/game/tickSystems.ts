// Per-60-Hz-step systems (Plan/40 section 10.2 step 6): UI window fades, countdowns, camera smoothing,
// damage numbers. A system is called once per loop iteration with `due`, the number of 60 Hz frames that
// iteration stepped (all of them advance `due` steps, never per rendered frame); it loops internally.
// Exceptions are caught per system (rule L3): the other systems and the rest of the iteration still run.

import type { Unsubscribe } from '../platform/visibility';

/** `due` = frames stepped by this iteration (>= 1; the registry is not run for 0). */
export type TickSystemFn = (due: number) => void;

export interface TickSystems {
  /** Registers a system; systems run in registration order. Names are unique. */
  register(name: string, fn: TickSystemFn): Unsubscribe;
  /** Runs every system with `due`; `onError(name, error)` is called for each throwing system. */
  run(due: number, onError?: (name: string, error: unknown) => void): void;
  readonly names: readonly string[];
}

// ---- measure-client (task measure-client, WP-CLIENT-32): `run` walks a dense array of entries by index. It used to iterate a `Map` with
// `for (const [name, fn] of systems)`, which allocates an entry array per system per iteration (the allocation test of `loop.alloc.test.ts`
// measured ~64 B per system and frame). The order, the "added during a pass runs in the same pass" and the "removed before its turn is
// skipped" rules of the Map iteration are kept.
interface Entry {
  readonly name: string;
  readonly fn: TickSystemFn;
  live: boolean;
}

export function createTickSystems(): TickSystems {
  const byName = new Map<string, Entry>();
  let order: Entry[] = [];
  let running = 0;
  let dirty = false;
  return {
    register(name, fn) {
      if (byName.has(name)) throw new Error(`tick system "${name}" is already registered`);
      const entry: Entry = { name, fn, live: true };
      byName.set(name, entry);
      order.push(entry);
      return () => {
        if (byName.get(name) !== entry) return;
        byName.delete(name);
        entry.live = false;
        // a pass may be walking `order` right now: compact after it
        if (running === 0) order = order.filter((e) => e.live);
        else dirty = true;
      };
    },
    run(due, onError) {
      running += 1;
      try {
        // `for...of` over an array re-reads the length: a system added during the pass runs in it, like the old Map walk
        for (const entry of order) {
          if (!entry.live) continue;
          try {
            entry.fn(due);
          } catch (error) {
            onError?.(entry.name, error);
          }
        }
      } finally {
        running -= 1;
        if (running === 0 && dirty) {
          order = order.filter((e) => e.live);
          dirty = false;
        }
      }
    },
    get names() {
      return order.filter((e) => e.live).map((e) => e.name);
    },
  };
}
