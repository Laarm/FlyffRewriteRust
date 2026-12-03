// `usePanel`: the read view of one content panel, polled every 3 s through `usePolling` (which already pauses while the browser tab is hidden and
// after 5 minutes without input, so a forgotten console does not keep its session alive). An error keeps the last good view; a `501 needs_feature`
// answer stops the poll. After an action the panel polls every second for five seconds (an advance verb shows the old state first).
import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError } from '../../../api/rest';
import type { PanelViewDto } from '../../../gen/dto';
import { usePolling } from '../../../app/polling';
import { contentView } from './api';

export const POLL_MS = 3000;
/** After an action: how many one-second polls follow. */
export const BURST_POLLS = 5;

export interface PanelState {
  readonly view: PanelViewDto | null;
  readonly error: unknown;
  /** The work package of a `501 needs_feature` answer, else `null`. */
  readonly needsFeature: string | null;
  readonly refresh: () => void;
  /** Shows a fresh view at once (the answer of an action) and polls every second for five seconds. */
  readonly burst: (view: PanelViewDto) => void;
}

export function usePanel(id: string): PanelState {
  const [view, setView] = useState<PanelViewDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [needs, setNeeds] = useState<string | null>(null);
  const alive = useRef(true);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const t of timers.current) clearTimeout(t);
      timers.current = [];
    };
  }, []);

  const load = useCallback(async (): Promise<void> => {
    try {
      const next = await contentView(id);
      if (!alive.current) return;
      setView(next);
      setError(null);
    } catch (e) {
      if (!alive.current) return;
      if (isApiError(e, 'needs_feature')) setNeeds(e.details?.wp ?? 'a later work package');
      else setError(e);
    }
  }, [id]);

  usePolling(load, POLL_MS, needs === null);

  const burst = useCallback(
    (next: PanelViewDto): void => {
      setView(next);
      setError(null);
      for (const t of timers.current) clearTimeout(t);
      timers.current = [];
      for (let i = 1; i <= BURST_POLLS; i += 1) {
        timers.current.push(setTimeout(() => void load(), i * 1000));
      }
    },
    [load],
  );

  return { view, error, needsFeature: needs, refresh: () => void load(), burst };
}
