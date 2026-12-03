// Content -> Guild siege (Plan/25 section 7.3, 21 section 7; WP-ADMIN-31): the state machine of the weekly siege, the bidders with their admitted
// marks, the pending stop request, the last result and the next weekly opening. Verbs: start, next step (simple), stop with results and cancel
// (typed). A click on Stop or Cancel only takes the request: the next one-second slot acts on it, the panel says so.
import { Badge, Table, type Column } from '../../../components';
import type { SiegeBidderDto } from '../../../gen/dto';
import type { ActionSpec } from './ActionBar';
import { CharacterLink, Fact, GuildLink, When, yesNo } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const S = P.siege;
const money = (v: number): string => v.toLocaleString('en-US');

const specs = (): readonly ActionSpec[] => [
  {
    id: 'open',
    label: S.open,
    title: S.openTitle,
    message: S.openBody,
    reason: 'optional',
    irreversible: false,
    success: 'The siege was started.',
  },
  {
    id: 'next',
    label: S.next,
    title: S.nextTitle,
    message: S.nextBody,
    reason: 'optional',
    irreversible: false,
    success: 'The next row was requested.',
  },
  {
    id: 'stop',
    label: S.stopButton,
    title: S.stopTitle,
    message: S.stopBody,
    reason: 'required',
    irreversible: true,
    danger: true,
    success: 'The stop request was taken.',
  },
  {
    id: 'cancel',
    label: S.cancel,
    title: S.cancelTitle,
    message: S.cancelBody,
    reason: 'required',
    irreversible: true,
    danger: true,
    success: 'The cancel request was taken.',
  },
];

const stopText = (r: string): string =>
  r === 'early' ? S.stopEarly : r === 'gm_cancel' ? S.stopCancel : S.stopNone;

export function SiegePanel() {
  return (
    <PanelFrame id="guild-siege" specs={specs}>
      {(b) => {
        const cols: Column<SiegeBidderDto>[] = [
          {
            id: 'rank',
            header: S.rank,
            cell: (r) => r.rank ?? P.common.none,
            text: (r) => r.rank ?? '',
            align: 'right',
            width: '60px',
            sortable: true,
            sortValue: (r) => r.rank ?? 9999,
          },
          {
            id: 'guild',
            header: P.common.guild,
            cell: (r) => <GuildLink who={r.guild} />,
            text: (r) => r.guild.name,
          },
          {
            id: 'fee',
            header: S.fee,
            cell: (r) => money(r.fee),
            text: (r) => r.fee,
            align: 'right',
          },
          {
            id: 'status',
            header: S.status,
            cell: (r) =>
              r.active ? (
                r.status
              ) : (
                <span className="adm-muted">{`${r.status} (${S.inactive})`}</span>
              ),
            text: (r) => r.status,
          },
          {
            id: 'admitted',
            header: S.admitted,
            cell: (r) =>
              r.admitted ? (
                <Badge tone="ok">{S.admitted}</Badge>
              ) : (
                <span className="adm-muted">{r.active ? S.notAdmitted : P.common.none}</span>
              ),
            text: (r) => yesNo(r.admitted),
            width: '120px',
          },
          {
            id: 'applied',
            header: P.common.local,
            cell: (r) => <When at={r.applied_at} />,
            text: (r) => r.applied_at.local,
          },
        ];
        return (
          <>
            <dl className="panel-facts">
              <Fact label={S.state}>{`${b.state} (${b.war_state})`}</Fact>
              <Fact label={S.siegeId}>{b.siege_id}</Fact>
              <Fact label={S.opened}>
                <When at={b.opened_at} />
              </Fact>
              <Fact label={S.step}>{b.step}</Fact>
              <Fact label={S.stepIn}>{P.common.secondsLeft(b.step_in_s)}</Fact>
              <Fact label={S.stop}>{stopText(b.stop_request)}</Fact>
              {b.gm_cancelled && <Fact label={S.state}>{S.cancelled}</Fact>}
              <Fact label={S.nextOpen}>
                <When at={b.next_open} />
              </Fact>
            </dl>
            <section aria-label={S.bidders} className="panel-section">
              <h4 className="content-h4">{S.bidders}</h4>
              <dl className="panel-facts">
                <Fact label={S.nBidders}>{b.n_bidders}</Fact>
                <Fact label={S.pool}>{money(b.prize_pool)}</Fact>
              </dl>
              {b.bidders.length === 0 ? (
                <p className="adm-muted">{S.noBidders}</p>
              ) : (
                <Table
                  label={S.bidders}
                  columns={cols}
                  rows={b.bidders}
                  rowKey={(r) => String(r.guild.id)}
                />
              )}
            </section>
            <section aria-label={S.winner} className="panel-section">
              <h4 className="content-h4">{S.winner}</h4>
              <dl className="panel-facts">
                <Fact label={S.winner}>
                  <GuildLink who={b.win_guild} />
                </Fact>
                <Fact label={S.streak}>{b.win_count}</Fact>
                <Fact label={S.best}>
                  <CharacterLink who={b.best_player} />
                </Fact>
              </dl>
            </section>
            <section aria-label={S.config} className="panel-section">
              <h4 className="content-h4">{S.config}</h4>
              <dl className="panel-facts">
                <Fact label={S.minBid}>{money(b.config.join_penya)}</Fact>
                <Fact label={S.minLevel}>{b.config.guild_level}</Fact>
                <Fact label={S.minGuilds}>{b.config.min_join_guild_size}</Fact>
                <Fact label={S.maxGuilds}>{b.config.max_join_guild_size}</Fact>
              </dl>
            </section>
          </>
        );
      }}
    </PanelFrame>
  );
}
