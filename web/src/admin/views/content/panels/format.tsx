// Small pieces the panels share: a moment in both zones, a character or a guild as a link to its drawer, a state badge.
import type { ReactNode } from 'react';
import { Badge, type Tone } from '../../../components';
import type { PanelNamed, PanelStamp } from '../../../gen/dto';
import { P } from './strings';

/** A moment: the text in the server zone, with the UTC text in the tooltip and after it. */
export function When({ at }: { readonly at: PanelStamp | null }) {
  if (at === null) return <span className="adm-muted">{P.common.none}</span>;
  return (
    <time dateTime={new Date(at.unix_ms).toISOString()} title={`${at.utc} ${P.common.utc}`}>
      {at.local} <span className="adm-muted">({`${at.utc} ${P.common.utc}`})</span>
    </time>
  );
}

/** A character: its name, a link to its drawer (`#/players/characters?c=<id>`). */
export function CharacterLink({ who }: { readonly who: PanelNamed | null }) {
  if (who === null) return <span className="adm-muted">{P.common.none}</span>;
  return (
    <a
      href={`#/players/characters?c=${String(who.id)}`}
      aria-label={P.common.openCharacter(who.name)}
      data-character={who.id}
    >
      {who.name}
    </a>
  );
}

/** A guild: its name, a link to its drawer (`#/guilds?g=<id>`). */
export function GuildLink({ who }: { readonly who: PanelNamed | null }) {
  if (who === null) return <span className="adm-muted">{P.common.none}</span>;
  return (
    <a
      href={`#/guilds?g=${String(who.id)}`}
      aria-label={P.common.openGuild(who.name)}
      data-guild={who.id}
    >
      {who.name}
    </a>
  );
}

/** Characters (or guilds) one after another. */
export function NameList({
  people,
  guild = false,
}: {
  readonly people: readonly PanelNamed[];
  readonly guild?: boolean;
}) {
  if (people.length === 0) return <span className="adm-muted">{P.common.none}</span>;
  return (
    <>
      {people.map((w, i) => (
        <span key={`${String(w.id)}-${String(i)}`}>
          {i > 0 && ', '}
          {guild ? <GuildLink who={w} /> : <CharacterLink who={w} />}
        </span>
      ))}
    </>
  );
}

export function yesNo(v: boolean): string {
  return v ? P.common.yes : P.common.no;
}

/** A labelled fact. */
export function Fact({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="panel-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The tone of a manager state word (the quiet states are neutral, the running ones accented). */
export function toneOf(state: string): Tone {
  if (/^(close|closed|ready|expired|waiting)$/i.test(state)) return 'neutral';
  if (/^(war|progress|open|vote|candidacy)$/i.test(state)) return 'ok';
  return 'accent';
}

export function StateBadge({ state }: { readonly state: string }) {
  return <Badge tone={toneOf(state)}>{state}</Badge>;
}
