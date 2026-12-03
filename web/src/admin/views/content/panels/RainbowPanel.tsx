// Content -> Rainbow race (Plan/25 section 7.3, 22 section 14; WP-ADMIN-31): the manager state with its countdown, the applicants and racers with
// the mask of their seven games, the finishing order and the previous ranking. Verbs: open the applications, open the race, next step (simple) and
// finish (typed). Off by default (PD-14): the banner says so and every verb is disabled.
import { Badge, Table, type Column } from '../../../components';
import type { RainbowRacerDto } from '../../../gen/dto';
import type { ActionSpec } from './ActionBar';
import { CharacterLink, Fact, NameList, When } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const R = P.rainbow;
const GAMES = 7;

const specs = (): readonly ActionSpec[] => [
  {
    id: 'application',
    label: R.application,
    title: R.applicationTitle,
    message: R.applicationBody,
    reason: 'optional',
    irreversible: false,
    success: 'The applications are open.',
  },
  {
    id: 'open',
    label: R.open,
    title: R.openTitle,
    message: R.openBody,
    reason: 'optional',
    irreversible: false,
    success: 'The race was opened.',
  },
  {
    id: 'next',
    label: R.next,
    title: R.nextTitle,
    message: R.nextBody,
    reason: 'optional',
    irreversible: false,
    success: 'The next step was requested.',
  },
  {
    id: 'finish',
    label: R.finish,
    title: R.finishTitle,
    message: R.finishBody,
    reason: 'required',
    irreversible: true,
    danger: true,
    success: 'The race will end at the next second.',
  },
];

/** A racer who finished shows the finished mark and the place, not "0/7" (the service zeroes the mask at the finish). */
export function GamesCell({ r }: { readonly r: RainbowRacerDto }) {
  if (r.finished) return <Badge tone="ok">{`${R.finished} #${String(r.ranking)}`}</Badge>;
  const bits = Array.from({ length: GAMES }, (_, i) => (r.completed_mask & (1 << i)) !== 0);
  return (
    <span className="panel-mask" aria-label={R.mask(r.completed, GAMES)}>
      {bits.map((on, i) => (
        <span
          key={i}
          className={on ? 'panel-mask__bit is-on' : 'panel-mask__bit'}
          aria-hidden="true"
        >
          {on ? '#' : '.'}
        </span>
      ))}{' '}
      <span className="adm-muted">{R.mask(r.completed, GAMES)}</span>
    </span>
  );
}

export function RainbowPanel() {
  return (
    <PanelFrame id="rainbow-race" specs={specs}>
      {(b) => {
        const cols: Column<RainbowRacerDto>[] = [
          {
            id: 'name',
            header: P.common.character,
            cell: (r) => <CharacterLink who={r.character} />,
            text: (r) => r.character.name,
          },
          {
            id: 'games',
            header: R.games,
            cell: (r) => <GamesCell r={r} />,
            text: (r) => (r.finished ? GAMES : r.completed),
          },
          {
            id: 'now',
            header: 'Game',
            cell: (r) => (r.now_game === 0 ? P.common.none : Math.round(Math.log2(r.now_game)) + 1),
            text: (r) => r.now_game,
            align: 'right',
            width: '70px',
          },
          {
            id: 'place',
            header: R.finishedAt,
            cell: (r) => (r.ranking > 0 ? r.ranking : P.common.none),
            text: (r) => r.ranking,
            align: 'right',
            width: '70px',
          },
          {
            id: 'applied',
            header: R.applied,
            cell: (r) => <When at={r.applied_at} />,
            text: (r) => r.applied_at.local,
          },
        ];
        return (
          <>
            <dl className="panel-facts">
              <Fact label={R.timer}>
                {b.remain_ms > 0 ? P.common.msLeft(b.remain_ms) : P.common.none}
              </Fact>
              <Fact label={R.round}>{b.round}</Fact>
              <Fact label={R.applicants}>{b.applicants}</Fact>
              <Fact label={R.failed}>{b.failed}</Fact>
              <Fact label={R.nextOpen}>
                <When at={b.next_open} />
              </Fact>
            </dl>
            {b.gm_hold && <p className="panel-banner">{R.hold}</p>}
            <section aria-label={R.racers} className="panel-section">
              <h4 className="content-h4">{R.racers}</h4>
              {b.racers.length === 0 ? (
                <p className="adm-muted">{R.noRacers}</p>
              ) : (
                <Table
                  label={R.racers}
                  columns={cols}
                  rows={b.racers}
                  rowKey={(r) => String(r.character.id)}
                />
              )}
            </section>
            <section aria-label={R.ranking} className="panel-section">
              <h4 className="content-h4">{R.ranking}</h4>
              {b.ranking.length === 0 ? (
                <p className="adm-muted">{R.noRanking}</p>
              ) : (
                <ol>
                  {b.ranking.map((w) => (
                    <li key={w.id}>
                      <CharacterLink who={w} />
                    </li>
                  ))}
                </ol>
              )}
              <h4 className="content-h4">{R.previous}</h4>
              <p>
                <NameList people={b.prev_ranking} />
              </p>
            </section>
          </>
        );
      }}
    </PanelFrame>
  );
}
