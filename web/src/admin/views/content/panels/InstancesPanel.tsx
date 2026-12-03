// Content -> Instance dungeons (Plan/25 section 7.3, 22 section 8; WP-ADMIN-31): one row per running dungeon with its party leader, state, kills and
// the players and monsters on its layer, "Open on map" and Close (typed). The same layers are on the map and in the Instances & layers tab.
import { runConfirmed } from '../../../app/mutate';
import { Badge, Button, Table, type Column } from '../../../components';
import type { InstanceDto, PanelViewDto } from '../../../gen/dto';
import { useCan } from '../../../stores/session';
import { openOnMap } from '../../world/jump';
import { contentAction } from './api';
import { CharacterLink, Fact } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const I = P.instances;

function age(s: number): string {
  if (s < 60) return `${String(s)} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${String(m)} min` : `${String(Math.floor(m / 60))} h ${String(m % 60)} min`;
}

function CloseButton({
  row,
  onDone,
}: {
  readonly row: InstanceDto;
  readonly onDone: (view: PanelViewDto) => void;
}) {
  const can = useCan('act.world');
  return (
    <Button
      size="sm"
      variant="danger"
      disabled={!can}
      title={can ? I.closeTitle(row.dungeon) : P.frame.needsCap}
      aria-label={`${I.close} ${row.dungeon} ${String(row.layer)}`}
      data-action="close"
      onClick={() => {
        void runConfirmed({
          title: I.closeTitle(row.dungeon),
          message: I.closeBody,
          confirmLabel: I.close,
          danger: true,
          reason: 'required',
          facts: { irreversible: true },
          run: async (given) => {
            const r = await contentAction(
              'instances',
              'close',
              { world: row.world, layer: row.layer },
              given,
            );
            onDone(r.view);
            return r;
          },
          success: I.closed(row.dungeon),
        });
      }}
    >
      {I.close}
    </Button>
  );
}

export function InstancesPanel() {
  return (
    <PanelFrame id="instances" specs={() => []}>
      {(b, _view, reload) => {
        const cols: Column<InstanceDto>[] = [
          {
            id: 'dungeon',
            header: I.dungeon,
            cell: (r) => <code>{r.dungeon}</code>,
            text: (r) => r.dungeon,
          },
          {
            id: 'layer',
            header: I.layer,
            cell: (r) => `${String(r.world)} / ${String(r.layer)}`,
            text: (r) => r.layer,
            align: 'right',
          },
          {
            id: 'leader',
            header: I.party,
            cell: (r) => <CharacterLink who={r.leader} />,
            text: (r) => r.leader?.name ?? '',
          },
          {
            id: 'members',
            header: I.members,
            cell: (r) => r.members,
            text: (r) => r.members,
            align: 'right',
            width: '80px',
          },
          {
            id: 'state',
            header: I.state,
            cell: (r) => <Badge>{I.states[r.state] ?? r.state}</Badge>,
            text: (r) => r.state,
          },
          {
            id: 'kills',
            header: I.kills,
            cell: (r) => r.kill_count,
            text: (r) => r.kill_count,
            align: 'right',
            width: '70px',
          },
          {
            id: 'players',
            header: I.players,
            cell: (r) => r.players,
            text: (r) => r.players,
            align: 'right',
            width: '70px',
          },
          {
            id: 'monsters',
            header: I.monsters,
            cell: (r) => r.monsters,
            text: (r) => r.monsters,
            align: 'right',
            width: '80px',
          },
          {
            id: 'age',
            header: I.age,
            cell: (r) => age(r.age_s),
            text: (r) => r.age_s,
            align: 'right',
            width: '90px',
          },
          {
            id: 'act',
            header: '',
            cell: (r) => (
              <span className="panel-rowact">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${I.onMap}: ${r.dungeon} ${String(r.layer)}`}
                  onClick={() => {
                    openOnMap({ world: r.world, layer: r.layer });
                  }}
                >
                  {I.onMap}
                </Button>
                <CloseButton row={r} onDone={reload} />
              </span>
            ),
            text: () => '',
            width: '210px',
          },
        ];
        return (
          <>
            <dl className="panel-facts">
              <Fact label={I.limit}>{I.max(b.max_instance_dungeon)}</Fact>
              <Fact label={I.cooldown}>{I.cooldowns(b.cooldown_characters)}</Fact>
              <Fact label={I.kick}>{I.kicks(b.kick_timers)}</Fact>
            </dl>
            {b.rows.length === 0 ? (
              <p className="adm-muted">{I.empty}</p>
            ) : (
              <Table
                label={I.title}
                columns={cols}
                rows={b.rows}
                rowKey={(r) => `${String(r.world)}/${String(r.layer)}`}
              />
            )}
          </>
        );
      }}
    </PanelFrame>
  );
}
