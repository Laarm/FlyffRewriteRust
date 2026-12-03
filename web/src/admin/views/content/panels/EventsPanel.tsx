// Content -> Event.lua & scheduler (Plan/25 section 7.3; WP-ADMIN-31): the state of the five script families (a faulted reload is visible, with its
// error), the Event.lua event list, the running events, the rate modifiers and the wall jobs of the event documents with their next fire. The
// only verb is the reload of a family; the event FLAGS stay on Rates & events (no second flag editor).
import { runConfirmed } from '../../../app/mutate';
import { Badge, Button, Table, type Column } from '../../../components';
import type {
  EventFamilyDto,
  ModifierRow,
  PanelJobDto,
  PanelLuaEventDto,
  PanelViewDto,
} from '../../../gen/dto';
import { useCan } from '../../../stores/session';
import { T } from '../strings';
import { contentAction } from './api';
import { When } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const E = P.events;

/** One "Reload" button per script family (`events/reload {family}`): optional reason, a simple confirmation. */
function FamilyReloads({
  families,
  onDone,
}: {
  readonly families: readonly EventFamilyDto[];
  readonly onDone: (view: PanelViewDto) => void;
}) {
  const can = useCan('act.world');
  return (
    <>
      {families.map((f) => (
        <Button
          key={f.family}
          variant="secondary"
          disabled={!can}
          title={can ? E.reloadTitle(f.family) : P.frame.needsCap}
          data-action="reload"
          data-family={f.family}
          onClick={() => {
            void runConfirmed({
              title: E.reloadTitle(f.family),
              message: E.reloadBody,
              confirmLabel: E.reload,
              reason: 'optional',
              facts: {},
              run: async (given) => {
                const r = await contentAction('events', 'reload', { family: f.family }, given);
                onDone(r.view);
                return r;
              },
              success: E.reloaded(f.family),
            });
          }}
        >
          {`${E.reload} ${f.family}`}
        </Button>
      ))}
    </>
  );
}

const tone = (s: string): 'ok' | 'neutral' | 'danger' =>
  s === 'ready' ? 'ok' : s === 'faulted' ? 'danger' : 'neutral';

export function EventsPanel() {
  return (
    <PanelFrame
      id="events"
      specs={() => []}
      extra={(body, reload) => <FamilyReloads families={body.families} onDone={reload} />}
    >
      {(b) => {
        const familyCols: Column<EventFamilyDto>[] = [
          {
            id: 'family',
            header: E.family,
            cell: (f) => <code>{f.family}</code>,
            text: (f) => f.family,
          },
          {
            id: 'status',
            header: E.status,
            cell: (f) => <Badge tone={tone(f.status)}>{f.status}</Badge>,
            text: (f) => f.status,
            width: '110px',
          },
          {
            id: 'error',
            header: E.error,
            cell: (f) =>
              f.error === null ? P.common.none : <span className="panel-error">{f.error}</span>,
            text: (f) => f.error ?? '',
          },
        ];
        const eventCols: Column<PanelLuaEventDto>[] = [
          {
            id: 'id',
            header: E.id,
            cell: (e) => e.id,
            text: (e) => e.id,
            align: 'right',
            width: '70px',
            sortable: true,
            sortValue: (e) => e.id,
          },
          {
            id: 'title',
            header: E.titleCol,
            cell: (e) => e.title,
            text: (e) => e.title,
            filterable: true,
          },
          {
            id: 'state',
            header: P.common.state,
            cell: (e) => e.state,
            text: (e) => e.state,
            align: 'right',
            width: '80px',
          },
        ];
        const modCols: Column<ModifierRow>[] = [
          {
            id: 'label',
            header: T.modifiers.label,
            cell: (m) => (m.active ? <strong>{m.label}</strong> : m.label),
            text: (m) => m.label,
          },
          {
            id: 'value',
            header: T.modifiers.value,
            cell: (m) => T.modifiers.format(m.value, m.unit),
            text: (m) => m.value,
            align: 'right',
            width: '140px',
          },
          {
            id: 'source',
            header: T.modifiers.source,
            cell: (m) => <code className="adm-muted">{m.source}</code>,
            text: (m) => m.source,
          },
        ];
        const jobCols: Column<PanelJobDto>[] = [
          {
            id: 'name',
            header: E.job,
            cell: (j) => <code>{j.name}</code>,
            text: (j) => j.name,
            filterable: true,
          },
          { id: 'kind', header: E.kind, cell: (j) => j.kind, text: (j) => j.kind, width: '90px' },
          { id: 'schedule', header: E.schedule, cell: (j) => j.schedule, text: (j) => j.schedule },
          {
            id: 'gate',
            header: E.gate,
            cell: (j) => (
              <Badge tone={j.gate_open ? 'ok' : 'neutral'}>
                {j.gate_open ? E.gateOpen : E.gateClosed}
              </Badge>
            ),
            text: (j) => (j.gate_open ? E.gateOpen : E.gateClosed),
            width: '90px',
          },
          {
            id: 'runs',
            header: E.runs,
            cell: (j) => j.runs,
            text: (j) => j.runs,
            align: 'right',
            width: '70px',
          },
          {
            id: 'next',
            header: E.next,
            cell: (j) => <When at={j.next} />,
            text: (j) => j.next?.local ?? '',
          },
        ];
        return (
          <>
            <section aria-label={E.families} className="panel-section">
              <h4 className="content-h4">{E.families}</h4>
              <Table
                label={E.families}
                columns={familyCols}
                rows={b.families}
                rowKey={(f) => f.family}
              />
            </section>
            <section aria-label={E.events} className="panel-section">
              <h4 className="content-h4">{E.events}</h4>
              {b.events_ready ? (
                <Table
                  label={E.events}
                  columns={eventCols}
                  rows={b.events}
                  rowKey={(e) => String(e.id)}
                />
              ) : (
                <p className="adm-muted">{E.eventsEmpty}</p>
              )}
              <p className="adm-muted">
                <a href="#/content/rates">{E.flagsLink}</a>
              </p>
            </section>
            <section aria-label={E.running} className="panel-section">
              <h4 className="content-h4">{E.running}</h4>
              {b.running.length === 0 ? (
                <p className="adm-muted">{E.noneRunning}</p>
              ) : (
                <ul>
                  {b.running.map((r) => (
                    <li key={r.id}>
                      <code>{r.id}</code> {r.desc}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-label={E.modifiers} className="panel-section">
              <h4 className="content-h4">{E.modifiers}</h4>
              <Table
                label={E.modifiers}
                columns={modCols}
                rows={b.modifiers}
                rowKey={(m) => m.key}
              />
            </section>
            <section aria-label={E.jobs} className="panel-section">
              <h4 className="content-h4">{E.jobs}</h4>
              <Table label={E.jobs} columns={jobCols} rows={b.jobs} rowKey={(j) => j.name} />
            </section>
          </>
        );
      }}
    </PanelFrame>
  );
}
