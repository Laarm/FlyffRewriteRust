// The quest actions of the character drawer (Plan/25 section 4.3; WP-ADMIN-31): per active quest Complete and Remove, per finished quest Reset and
// Remove, a "Start quest" form (an id with a datalist of the titles of the game data), "Remove all completed" and "Remove all" (typed). Online
// characters only (the semantics of /bq /eq /rq /raq /rcq plus Reset); capability `act.character.edit`. Every action goes through `runConfirmed`
// and `editQuest` (`POST /admin/api/actions/edit-character`, a star route: it sends an `Idempotency-Key`). Complete gives NO reward; the toast
// reads the answer's `after`, because completing a repeatable quest only drops its record.
import { useState } from 'react';
import { runConfirmed } from '../../app/mutate';
import { Button, Field, TextInput } from '../../components';
import type { ActionResult, QuestEntry, QuestOp } from '../../gen/dto';
import { useCan } from '../../stores/session';
import { editQuest } from './api';
import { useBundle } from './gamedata';
import { T } from './strings';

const K = T.quests;

/** The `after` of the answer of a quest edit: `{state: number | null, completed: boolean}` (the bulk operations answer counts instead). */
export function afterOf(r: ActionResult): { state: number | null; completed: boolean } | null {
  const info = r.results[0]?.info;
  if (typeof info !== 'object' || info === null) return null;
  const after = (info as { after?: unknown }).after;
  if (typeof after !== 'object' || after === null) return null;
  const a = after as { state?: unknown; completed?: unknown };
  if (!('completed' in a)) return null;
  return {
    state: typeof a.state === 'number' ? a.state : null,
    completed: a.completed === true,
  };
}

/** "Quest 9001: Title", or "Quest 9001" for an id the bundle does not know. */
export function questName(titles: ReadonlyMap<number, string>, q: number): string {
  const t = titles.get(q);
  return t === undefined || t === '' ? K.unknown(q) : `${K.unknown(q)}: ${t}`;
}

export function useQuestTitles(): { titles: ReadonlyMap<number, string>; empty: boolean } {
  const { data } = useBundle('quests');
  const titles = new Map<number, string>();
  for (const q of data?.quests ?? []) titles.set(q.id, q.title);
  return { titles, empty: data !== null && data.quests.length === 0 };
}

interface Run {
  readonly op: QuestOp;
  readonly quest: number;
  readonly title: string;
  readonly message: string;
  readonly label: string;
  readonly irreversible?: boolean;
  readonly success: (r: ActionResult) => string;
}

/** Runs a quest edit through the confirmation; resolves when it is done or cancelled. */
export function runQuestEdit(character: number, r: Run): Promise<unknown> {
  return runConfirmed({
    title: r.title,
    message: r.message,
    confirmLabel: r.label,
    reason: 'optional',
    facts: { irreversible: r.irreversible === true },
    run: (given) => editQuest(character, r.op, r.quest, given),
    success: r.success,
  });
}

export interface QuestRowActionsProps {
  readonly character: number;
  readonly quest: QuestEntry;
  readonly finished: boolean;
  readonly titles: ReadonlyMap<number, string>;
}

/** The buttons of one row: Complete and Remove (active), Reset and Remove (finished). */
export function QuestRowActions({ character, quest, finished, titles }: QuestRowActionsProps) {
  const q = quest.quest;
  const name = questName(titles, q);
  const run = (r: Omit<Run, 'quest'>): void => {
    void runQuestEdit(character, { ...r, quest: q });
  };
  return (
    <span className="adm-row" data-quest-actions={q}>
      {finished ? (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${K.reset} ${name}`}
          onClick={() => {
            run({
              op: 'reset',
              title: K.confirmReset(name),
              message: K.resetBody,
              label: K.reset,
              success: () => K.done(K.reset, name),
            });
          }}
        >
          {K.reset}
        </Button>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${K.complete} ${name}`}
          onClick={() => {
            run({
              op: 'complete',
              title: K.confirmComplete(name),
              message: K.completeBody,
              label: K.complete,
              success: (r) =>
                afterOf(r)?.completed === false
                  ? K.completedDropped(name)
                  : K.completedNoReward(name),
            });
          }}
        >
          {K.complete}
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        aria-label={`${K.remove} ${name}`}
        onClick={() => {
          run({
            op: 'remove',
            title: K.confirmRemove(name),
            message: K.removeBody,
            label: K.remove,
            success: () => K.done(K.remove, name),
          });
        }}
      >
        {K.remove}
      </Button>
    </span>
  );
}

/** The toolbar: the "Start quest" form and the two bulk removals. */
export function QuestToolbar({
  character,
  titles,
  noQuests,
}: {
  readonly character: number;
  readonly titles: ReadonlyMap<number, string>;
  readonly noQuests: boolean;
}) {
  const [text, setText] = useState('');
  const id = Number(text);
  const valid = Number.isInteger(id) && id > 0 && id <= 0xffff;
  const start = (): void => {
    if (!valid) return;
    const name = questName(titles, id);
    void runQuestEdit(character, {
      op: 'start',
      quest: id,
      title: K.confirmStart(name),
      message: K.startBody,
      label: K.startLabel,
      success: () => K.done(K.startLabel, name),
    });
  };
  return (
    <div className="plr-toolbar" role="toolbar" aria-label={K.toolbar}>
      {noQuests ? (
        <p className="adm-muted">{K.noQuests}</p>
      ) : (
        <>
          <Field label={K.startId}>
            <TextInput
              inputMode="numeric"
              list="quest-titles"
              value={text}
              onChange={(e) => {
                setText(e.target.value.trim());
              }}
            />
          </Field>
          <datalist id="quest-titles">
            {[...titles].map(([q, t]) => (
              <option key={q} value={String(q)}>
                {t}
              </option>
            ))}
          </datalist>
          <Button size="sm" variant="secondary" disabled={!valid} onClick={start}>
            {K.start}
          </Button>
        </>
      )}
      <Button
        size="sm"
        variant="danger"
        onClick={() => {
          void runQuestEdit(character, {
            op: 'remove_completed',
            quest: 0,
            title: K.confirmRemoveCompleted,
            message: K.removeCompletedBody,
            label: K.removeCompleted,
            irreversible: true,
            success: () => K.done(K.removeCompleted, ''),
          });
        }}
      >
        {K.removeCompleted}
      </Button>
      <Button
        size="sm"
        variant="danger"
        onClick={() => {
          void runQuestEdit(character, {
            op: 'remove_all',
            quest: 0,
            title: K.confirmRemoveAll,
            message: K.removeAllBody,
            label: K.removeAll,
            irreversible: true,
            success: () => K.done(K.removeAll, ''),
          });
        }}
      >
        {K.removeAll}
      </Button>
    </div>
  );
}

/** The actions are offered to an editor of an ONLINE character. */
export function useQuestEditing(online: boolean): { canEdit: boolean; note: string | null } {
  const can = useCan('act.character.edit');
  return { canEdit: can && online, note: can && !online ? K.offline : null };
}
