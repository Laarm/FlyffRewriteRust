// Content -> Tax (Plan/25 section 7.3, 22 section 10; WP-ADMIN-31): the owners, rates and counters of East, West and the lord's "All" entry, the
// next weekly change and the last payout. Two typed verbs: apply the weekly change now (`/tan`) and pay the collected taxes now.
import { Table, type Column } from '../../../components';
import type { TaxEntryDto, TaxKindDto } from '../../../gen/dto';
import type { ActionSpec } from './ActionBar';
import { CharacterLink, Fact, GuildLink, When, yesNo } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';
import { formatCountdown } from '../../../components';

const X = P.tax;

const specs = (): readonly ActionSpec[] => [
  {
    id: 'apply-now',
    label: X.applyNow,
    title: X.applyTitle,
    message: X.applyBody,
    reason: 'required',
    irreversible: true,
    danger: true,
    success: X.applied,
  },
  {
    id: 'pay',
    label: X.pay,
    title: X.payTitle,
    message: X.payBody,
    reason: 'required',
    irreversible: true,
    success: X.paid,
  },
];

function Entry({ e }: { readonly e: TaxEntryDto }) {
  const cols: Column<TaxKindDto>[] = [
    { id: 'kind', header: X.colKind, cell: (k) => X.kind[k.kind] ?? k.kind, text: (k) => k.kind },
    {
      id: 'rate',
      header: X.colRate,
      cell: (k) => `${String(k.rate)} %`,
      text: (k) => k.rate,
      align: 'right',
    },
    {
      id: 'next',
      header: X.colNext,
      cell: (k) => `${String(k.next_rate)} %`,
      text: (k) => k.next_rate,
      align: 'right',
    },
    {
      id: 'count',
      header: X.colCount,
      cell: (k) => k.count.toLocaleString('en-US'),
      text: (k) => k.count,
      align: 'right',
    },
    {
      id: 'gold',
      header: X.colGold,
      cell: (k) => k.gold.toLocaleString('en-US'),
      text: (k) => k.gold,
      align: 'right',
    },
    {
      id: 'perin',
      header: X.colPerin,
      cell: (k) => k.perin.toLocaleString('en-US'),
      text: (k) => k.perin,
      align: 'right',
    },
  ];
  const who = (w: TaxEntryDto['owner']) =>
    w === null ? X.none : e.area === 'all' ? <CharacterLink who={w} /> : <GuildLink who={w} />;
  const title = X.area[e.area] ?? e.area;
  return (
    <section aria-label={title} className="panel-section" data-area={e.area}>
      <h4 className="content-h4">{title}</h4>
      <dl className="panel-facts">
        <Fact label={X.owner}>{who(e.owner)}</Fact>
        <Fact label={X.nextOwner}>{who(e.next_owner)}</Fact>
        <Fact label={X.rateSet}>{yesNo(e.rate_set)}</Fact>
      </dl>
      <Table label={`${title} ${X.rates}`} columns={cols} rows={e.kinds} rowKey={(k) => k.kind} />
    </section>
  );
}

export function TaxPanel() {
  return (
    <PanelFrame id="tax" specs={specs}>
      {(b) => (
        <>
          {b.voting && (
            <p className="panel-banner" role="status">
              {X.voting}
            </p>
          )}
          <dl className="panel-facts">
            <Fact label={X.round}>{b.round}</Fact>
            <Fact label={X.changedAt}>
              <When at={b.changed_at} />
            </Fact>
            <Fact label={X.nextChange}>
              <When at={b.next_change} />{' '}
              <span className="adm-muted">{`(${formatCountdown(b.next_change_in_s)})`}</span>
            </Fact>
            <Fact label={X.lastPaid}>{b.last_paid_on ?? X.never}</Fact>
            <Fact label={X.rates}>{X.bounds(b.min_rate, b.max_rate)}</Fact>
          </dl>
          {b.entries.map((e) => (
            <Entry key={e.area} e={e} />
          ))}
        </>
      )}
    </PanelFrame>
  );
}
