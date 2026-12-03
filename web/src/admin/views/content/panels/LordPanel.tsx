// Content -> Lord & election (Plan/25 section 7.3, 22 section 9; WP-ADMIN-31): the lord, the election with its phase and candidates, the running
// lord events and the cool-downs of the lord skills. Read only: the plan lists no action.
import { Table, type Column } from '../../../components';
import type { LordCandidateDto, LordEventDto, LordSkillDto } from '../../../gen/dto';
import { CharacterLink, Fact, When } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const L = P.lord;
const money = (v: number): string => v.toLocaleString('en-US');

export function LordPanel() {
  return (
    <PanelFrame id="lord" specs={() => []}>
      {(b) => {
        const candidateCols: Column<LordCandidateDto>[] = [
          {
            id: 'name',
            header: P.common.character,
            cell: (c) => <CharacterLink who={c.character} />,
            text: (c) => c.character.name,
          },
          {
            id: 'deposit',
            header: L.deposit,
            cell: (c) => money(c.deposit),
            text: (c) => c.deposit,
            align: 'right',
          },
          {
            id: 'votes',
            header: L.votes,
            cell: (c) => c.votes,
            text: (c) => c.votes,
            align: 'right',
            width: '80px',
          },
          {
            id: 'pledge',
            header: L.pledge,
            cell: (c) => (c.pledge === '' ? P.common.none : c.pledge),
            text: (c) => c.pledge,
          },
          {
            id: 'since',
            header: L.since,
            cell: (c) => <When at={c.created_at} />,
            text: (c) => c.created_at.local,
          },
        ];
        const eventCols: Column<LordEventDto>[] = [
          {
            id: 'creator',
            header: L.creator,
            cell: (e) => <CharacterLink who={e.creator} />,
            text: (e) => e.creator.name,
          },
          {
            id: 'left',
            header: L.minutesLeft,
            cell: (e) => e.minutes_left,
            text: (e) => e.minutes_left,
            align: 'right',
            width: '120px',
          },
          {
            id: 'exp',
            header: L.exp,
            cell: (e) => `+${String(e.exp_factor)}`,
            text: (e) => e.exp_factor,
            align: 'right',
            width: '90px',
          },
          {
            id: 'drop',
            header: L.drop,
            cell: (e) => `+${String(e.item_factor)}`,
            text: (e) => e.item_factor,
            align: 'right',
            width: '90px',
          },
        ];
        const skillCols: Column<LordSkillDto>[] = [
          { id: 'name', header: L.skill, cell: (s) => s.name, text: (s) => s.name },
          {
            id: 'cool',
            header: L.cooldown,
            cell: (s) =>
              s.minutes_left > 0 ? (
                L.minutes(s.minutes_left)
              ) : (
                <span className="adm-muted">{L.ready}</span>
              ),
            text: (s) => s.minutes_left,
            align: 'right',
            width: '120px',
          },
          {
            id: 'full',
            header: L.minutesLeft,
            cell: (s) => L.minutes(s.cooltime),
            text: (s) => s.cooltime,
            align: 'right',
            width: '120px',
          },
        ];
        const e = b.election;
        return (
          <>
            <dl className="panel-facts">
              <Fact label={L.lord}>
                {b.lord === null ? L.noLord : <CharacterLink who={b.lord} />}
              </Fact>
              <Fact label={L.process}>{b.process ? L.running : L.stopped}</Fact>
              <Fact label={L.scheduled}>{b.scheduled ? L.running : L.notScheduled}</Fact>
              <Fact label={L.election}>{`#${String(e.id)} ${e.state}`}</Fact>
              <Fact label={L.begins}>
                <When at={e.begin_at} />
              </Fact>
              <Fact label={L.requirement}>{e.requirement}</Fact>
              <Fact label={L.voters}>{e.voters}</Fact>
              <Fact label={L.events}>{L.factors(b.exp_factor, b.item_factor)}</Fact>
            </dl>
            <section aria-label={L.candidates} className="panel-section">
              <h4 className="content-h4">{L.candidates}</h4>
              {e.candidates.length === 0 ? (
                <p className="adm-muted">{L.noCandidates}</p>
              ) : (
                <Table
                  label={L.candidates}
                  columns={candidateCols}
                  rows={e.candidates}
                  rowKey={(c) => String(c.character.id)}
                />
              )}
            </section>
            <section aria-label={L.events} className="panel-section">
              <h4 className="content-h4">{L.events}</h4>
              {b.events.length === 0 ? (
                <p className="adm-muted">{L.noEvents}</p>
              ) : (
                <Table
                  label={L.events}
                  columns={eventCols}
                  rows={b.events}
                  rowKey={(x) =>
                    `${String(x.creator.id)}-${String(x.minutes_left)}-${String(x.exp_factor)}-${String(x.item_factor)}`
                  }
                />
              )}
            </section>
            <section aria-label={L.skills} className="panel-section">
              <h4 className="content-h4">{L.skills}</h4>
              <Table
                label={L.skills}
                columns={skillCols}
                rows={b.skills}
                rowKey={(s) => String(s.skill)}
              />
            </section>
          </>
        );
      }}
    </PanelFrame>
  );
}
