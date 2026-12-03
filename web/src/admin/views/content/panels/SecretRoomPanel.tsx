// Content -> Secret room (Plan/25 section 7.3, 22 section 11; WP-ADMIN-31): the manager and the two sides with their tenders, line-ups and
// kill counts. Verbs: open, next step (both simple), close the war (typed).
import { Badge, Table, type Column } from '../../../components';
import type { SrSideDto, SrTenderDto } from '../../../gen/dto';
import type { ActionSpec } from './ActionBar';
import { Fact, GuildLink, NameList } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const S = P.secretRoom;

const specs = (): readonly ActionSpec[] => [
  {
    id: 'open',
    label: S.open,
    title: S.openTitle,
    message: S.openBody,
    reason: 'optional',
    irreversible: false,
    success: S.done('opened'),
  },
  {
    id: 'next',
    label: S.next,
    title: S.nextTitle,
    message: S.nextBody,
    reason: 'optional',
    irreversible: false,
    success: S.done('next step requested'),
  },
  {
    id: 'close',
    label: S.close,
    title: S.closeTitle,
    message: S.closeBody,
    reason: 'required',
    irreversible: true,
    danger: true,
    success: S.done('closing'),
  },
];

const money = (v: number): string => v.toLocaleString('en-US');

function Side({ side }: { readonly side: SrSideDto }) {
  const cols: Column<SrTenderDto>[] = [
    {
      id: 'guild',
      header: S.guild,
      cell: (t) => <GuildLink who={t.guild} />,
      text: (t) => t.guild.name,
    },
    {
      id: 'penya',
      header: S.penya,
      cell: (t) => money(t.penya),
      text: (t) => t.penya,
      align: 'right',
    },
    { id: 'war', header: S.war, cell: (t) => t.war, text: (t) => t.war },
    {
      id: 'kills',
      header: S.kills,
      cell: (t) => t.kills,
      text: (t) => t.kills,
      align: 'right',
      width: '80px',
    },
    {
      id: 'room',
      header: S.room,
      cell: (t) => t.room ?? P.common.none,
      text: (t) => t.room ?? '',
      width: '80px',
    },
    {
      id: 'lineup',
      header: S.lineup,
      cell: (t) => <NameList people={t.lineup} />,
      text: (t) => t.lineup.map((l) => l.name).join(', '),
    },
    {
      id: 'pending',
      header: S.pending,
      cell: (t) => t.pending,
      text: (t) => t.pending,
      align: 'right',
      width: '110px',
    },
  ];
  return (
    <section aria-label={side.name} className="panel-section" data-side={side.name}>
      <h4 className="content-h4">
        {side.name} <Badge>{side.state}</Badge>
      </h4>
      <dl className="panel-facts">
        <Fact label={P.common.state}>{side.state}</Fact>
        <Fact label={S.failed}>{side.failed}</Fact>
      </dl>
      {side.tenders.length === 0 ? (
        <p className="adm-muted">{S.noTenders}</p>
      ) : (
        <Table
          label={`${side.name} ${S.tenders}`}
          columns={cols}
          rows={side.tenders}
          rowKey={(t) => String(t.guild.id)}
        />
      )}
    </section>
  );
}

export function SecretRoomPanel() {
  return (
    <PanelFrame id="secret-room" specs={specs}>
      {(b) => (
        <>
          <dl className="panel-facts">
            <Fact label={S.manager}>{`${b.state} (${P.common.msLeft(b.remain_ms)})`}</Fact>
            <Fact label={S.round}>{b.round}</Fact>
            {b.pending_result > 0 && (
              <Fact label={S.tenders}>{S.pendingResult(b.pending_result)}</Fact>
            )}
          </dl>
          {b.sides.map((s) => (
            <Side key={s.continent} side={s} />
          ))}
        </>
      )}
    </PanelFrame>
  );
}
