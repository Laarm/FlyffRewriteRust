// Content -> Guild combat 1:1 (Plan/25 section 7.3 plus the tenth panel, 21 section 8; WP-ADMIN-31): the state machine, the tenders, the failed
// tenders and the arenas. Verbs: open (with "keep the unclaimed refunds claimable"), next step, close. Off by default (PD-14): the banner says so.
import { useState } from 'react';
import { Badge, Checkbox, Table, type Column } from '../../../components';
import type { Gc1to1ArenaDto, Gc1to1FailedDto, Gc1to1TenderDto } from '../../../gen/dto';
import type { ActionSpec } from './ActionBar';
import { Fact, GuildLink, When } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const G = P.gc1to1;
const money = (v: number): string => v.toLocaleString('en-US');

function specs(serverDown: boolean): readonly ActionSpec[] {
  return [
    {
      id: 'open',
      label: G.open,
      title: G.openTitle,
      message: G.openBody,
      reason: 'optional',
      irreversible: false,
      args: { server_down: serverDown },
      success: 'The 1:1 guild combat was opened.',
    },
    {
      id: 'next',
      label: G.next,
      title: G.nextTitle,
      message: G.nextBody,
      reason: 'optional',
      irreversible: false,
      success: 'The next step was requested.',
    },
    {
      id: 'close',
      label: G.close,
      title: G.closeTitle,
      message: G.closeBody,
      reason: 'optional',
      irreversible: false,
      success: 'The 1:1 guild combat was closed.',
    },
  ];
}

export function Gc1to1Panel() {
  const [serverDown, setServerDown] = useState(false);
  return (
    <PanelFrame
      id="gc1to1"
      specs={() => specs(serverDown)}
      extra={() => (
        <Checkbox
          label={G.serverDown}
          checked={serverDown}
          onChange={(e) => {
            setServerDown(e.target.checked);
          }}
        />
      )}
    >
      {(b) => {
        const tenderCols: Column<Gc1to1TenderDto>[] = [
          {
            id: 'guild',
            header: P.common.guild,
            cell: (t) => <GuildLink who={t.guild} />,
            text: (t) => t.guild.name,
          },
          {
            id: 'penya',
            header: G.penya,
            cell: (t) => money(t.penya),
            text: (t) => t.penya,
            align: 'right',
          },
          {
            id: 'lineup',
            header: G.lineup,
            cell: (t) => t.lineup,
            text: (t) => t.lineup,
            align: 'right',
            width: '80px',
          },
          {
            id: 'stage',
            header: G.stage,
            cell: (t) => t.stage ?? P.common.none,
            text: (t) => t.stage ?? '',
            width: '70px',
          },
          {
            id: 'at',
            header: P.common.local,
            cell: (t) => <When at={t.tendered_at} />,
            text: (t) => t.tendered_at.local,
          },
        ];
        const failedCols: Column<Gc1to1FailedDto>[] = [
          {
            id: 'guild',
            header: P.common.guild,
            cell: (f) => <GuildLink who={f.guild} />,
            text: (f) => f.guild.name,
          },
          {
            id: 'penya',
            header: G.penya,
            cell: (f) => money(f.penya),
            text: (f) => f.penya,
            align: 'right',
          },
        ];
        return (
          <>
            <dl className="panel-facts">
              <Fact label={P.common.state}>{b.state}</Fact>
              <Fact label={G.timer}>
                {b.remaining_ms > 0 ? P.common.msLeft(b.remaining_ms) : P.common.none}
              </Fact>
              <Fact label={G.round}>{b.round}</Fact>
              <Fact label={G.nextOpen}>
                <When at={b.next_open} />
              </Fact>
            </dl>
            <section aria-label={G.tenders} className="panel-section">
              <h4 className="content-h4">{G.tenders}</h4>
              {b.tenders.length === 0 ? (
                <p className="adm-muted">{G.noTenders}</p>
              ) : (
                <Table
                  label={G.tenders}
                  columns={tenderCols}
                  rows={b.tenders}
                  rowKey={(t) => String(t.guild.id)}
                />
              )}
            </section>
            {b.failed.length > 0 && (
              <section aria-label={G.failed} className="panel-section">
                <h4 className="content-h4">{G.failed}</h4>
                <Table
                  label={G.failed}
                  columns={failedCols}
                  rows={b.failed}
                  rowKey={(f) => String(f.guild.id)}
                />
              </section>
            )}
            <section aria-label={G.arenas} className="panel-section">
              <h4 className="content-h4">{G.arenas}</h4>
              {b.arenas.length === 0 ? (
                <p className="adm-muted">{G.noArenas}</p>
              ) : (
                <ul className="panel-arenas">
                  {b.arenas.map((a) => (
                    <Arena key={a.world} a={a} />
                  ))}
                </ul>
              )}
            </section>
            <section aria-label={G.config} className="panel-section">
              <h4 className="content-h4">{G.config}</h4>
              <dl className="panel-facts">
                <Fact label={G.minTender}>{money(b.config.min_join_penya)}</Fact>
                <Fact label={G.minGuilds}>{b.config.min_join_guild}</Fact>
                <Fact label={G.maxGuilds}>{b.config.max_join_guild}</Fact>
                <Fact
                  label={G.players}
                >{`${String(b.config.min_join_player)} - ${String(b.config.max_join_player)}`}</Fact>
              </dl>
            </section>
          </>
        );
      }}
    </PanelFrame>
  );
}

function Arena({ a }: { readonly a: Gc1to1ArenaDto }) {
  return (
    <li data-arena={a.world}>
      <strong>{`${G.arena} ${String(a.stage + 1)} (${String(a.world)})`}</strong>{' '}
      <Badge>{a.state}</Badge>{' '}
      <span className="adm-muted">{`${G.progress} ${String(a.prog + 1)} / ${String(a.total)}${a.ended ? ' (ended)' : ''}`}</span>
      <ul>
        {a.sides.map((s) => (
          <li key={s.guild.id}>
            <GuildLink who={s.guild} />{' '}
            <span className="adm-muted">{`${String(s.lineup)} fighters, ${String(s.lives)} ${G.lives}, ${String(s.wins)} ${G.wins}, ${s.last}`}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}
