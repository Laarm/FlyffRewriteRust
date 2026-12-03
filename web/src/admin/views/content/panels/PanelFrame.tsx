// The shell of a content panel (Plan/25 section 7.3; WP-ADMIN-31): the title, the state pill, "as of HH:MM:SS", the banner of a switched-off
// feature, the retry banner (the last good view stays on screen), the body and the action bar. The read view is polled every 3 s by `usePanel`.
import type { ReactNode } from 'react';
import { ErrorState, NeedsFeature, Skeleton } from '../../../components';
import type { PanelBodyDto, PanelViewDto } from '../../../gen/dto';
import { panelById, type PanelId } from '../../../content/registry';
import { ActionBar, type ActionSpec } from './ActionBar';
import { StateBadge } from './format';
import { P } from './strings';
import { usePanel } from './usePanel';
import type { BodyOf } from './api';

/** The word of the state pill of a view. */
export function pillOf(body: PanelBodyDto): string | null {
  switch (body.panel) {
    case 'lord':
      return body.election.state;
    case 'tax':
      return body.voting ? 'Voting' : 'Waiting';
    case 'secret-room':
    case 'guild-siege':
    case 'gc1to1':
    case 'rainbow-race':
      return body.state;
    case 'quiz':
      return body.loading ? 'Loading' : body.phase;
    case 'instances':
      return String(body.rows.length);
    case 'events':
    case 'housing':
      return null;
  }
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', { hour12: false });
}

export interface PanelFrameProps<K extends PanelId> {
  readonly id: K;
  /** The verbs, from the body (the arguments of a verb can depend on it). */
  readonly specs: (body: BodyOf<K>) => readonly ActionSpec[];
  /** Extra controls next to the verbs (the quiz import). */
  readonly extra?: (body: BodyOf<K>, reload: (view: PanelViewDto) => void) => ReactNode;
  /** Draws the body; `reload` shows a fresh view at once (the answer of an action) and polls every second for five seconds. */
  readonly children: (
    body: BodyOf<K>,
    view: PanelViewDto,
    reload: (view: PanelViewDto) => void,
  ) => ReactNode;
}

export function PanelFrame<K extends PanelId>({ id, specs, extra, children }: PanelFrameProps<K>) {
  const st = usePanel(id);
  const spec = panelById(id);
  if (st.needsFeature !== null)
    return <NeedsFeature wp={st.needsFeature} title={spec?.title ?? id} />;
  if (st.view === null) {
    if (st.error !== null) return <ErrorState error={st.error} onRetry={st.refresh} />;
    return <Skeleton lines={6} />;
  }
  const view = st.view;
  const body = view.body as unknown as BodyOf<K>;
  const flagOff = view.flag !== null && !view.flag.on;
  const pill = pillOf(view.body);
  return (
    <div className="panel" data-panel={id}>
      <header className="panel-head">
        {pill !== null && <StateBadge state={pill} />}
        <time
          className="adm-muted"
          title={P.frame.zone(view.zone)}
          dateTime={new Date(view.as_of_ms).toISOString()}
        >
          {P.frame.asOf(clock(view.as_of_ms))}
        </time>
      </header>
      {flagOff && view.flag && (
        <p className="panel-banner panel-banner--off" role="status">
          {P.frame.off(view.flag.key)}
        </p>
      )}
      {st.error !== null && (
        <p className="panel-banner panel-banner--error" role="alert">
          {P.frame.stale}{' '}
          <button type="button" className="adm-linkbtn" onClick={st.refresh}>
            {P.frame.retry}
          </button>
        </p>
      )}
      <ActionBar
        panel={id}
        body={view.body}
        flagOff={flagOff}
        specs={specs(body)}
        onDone={(r) => {
          st.burst(r.view);
        }}
        extra={extra?.(body, st.burst)}
      />
      {children(body, view, st.burst)}
    </div>
  );
}
