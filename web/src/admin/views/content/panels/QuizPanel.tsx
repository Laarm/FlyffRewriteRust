// Content -> Quiz (Plan/25 section 7.3, 22 section 15; WP-ADMIN-31): the round state with its countdown, the type, the question sets of the
// database (counts only: no question text and no answer is ever sent), the refusal of the last open (PD-12: the shipped data has no questions) and
// the verbs open, next step, close and "Import questions...". The import reads a .toml/.txt file in the browser (at most 256 KiB), asks for the
// type and whether to replace the questions of that type (typed), and sends it to `POST /admin/api/content/quiz/import`.
import { useRef, useState } from 'react';
import { runConfirmed } from '../../../app/mutate';
import { Badge, Button, Checkbox, Field, Select, Table, type Column } from '../../../components';
import type { PanelViewDto, QuizImportBody, QuizSetDto } from '../../../gen/dto';
import { useCan } from '../../../stores/session';
import type { ActionSpec } from './ActionBar';
import { importQuestions } from './api';
import { Fact } from './format';
import { PanelFrame } from './PanelFrame';
import { P } from './strings';

const Q = P.quiz;
/** The envelope limit of the import route. */
export const MAX_IMPORT_BYTES = 256 * 1024;

const specs = (): readonly ActionSpec[] => [
  {
    id: 'open',
    label: Q.open,
    title: Q.openTitle,
    message: Q.openBody,
    reason: 'optional',
    irreversible: false,
    success: 'The quiz is opening.',
  },
  {
    id: 'next',
    label: Q.next,
    title: Q.nextTitle,
    message: Q.nextBody,
    reason: 'optional',
    irreversible: false,
    success: 'The next step ran.',
  },
  {
    id: 'close',
    label: Q.close,
    title: Q.closeTitle,
    message: Q.closeBody,
    reason: 'optional',
    irreversible: false,
    success: 'The quiz was closed.',
  },
];

const typeName = (t: string | null): string =>
  t === 'ox' ? Q.ox : t === '4c' ? Q.fourChoice : P.common.none;

/** The import button and its dialog body (a file input, the type, the replace switch). */
export function ImportQuestions({
  onDone,
}: {
  readonly onDone: (view: PanelViewDto | null) => void;
}) {
  const can = useCan('act.world');
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState('');
  const [replace, setReplace] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  const choose = (file: File | undefined): void => {
    setProblem(null);
    if (file === undefined) {
      setText(null);
      setName('');
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setText(null);
      setName(file.name);
      setProblem(Q.importTooLarge);
      return;
    }
    setName(file.name);
    void file.text().then(setText);
  };

  const body = (): QuizImportBody | null => {
    if (text === null) {
      setProblem(Q.importNoFile);
      return null;
    }
    if (replace && type === '') {
      setProblem(Q.importReplaceNeedsType);
      return null;
    }
    return { text, type: type === '' ? null : type, replace };
  };

  const send = (): void => {
    const b = body();
    if (b === null) return;
    void runConfirmed({
      title: b.replace ? Q.importReplaceTitle : Q.importTitle,
      message: `${name}: ${typeName(b.type ?? null)}`,
      confirmLabel: Q.importConfirm,
      reason: b.replace ? 'required' : 'optional',
      facts: { irreversible: b.replace },
      run: (given) => importQuestions(b, given),
      success: (r) => Q.importDone(r),
    }).then((o) => {
      if (o.ok) onDone(null);
    });
  };

  return (
    <span className="panel-import">
      <Field label={Q.importFile}>
        <input
          ref={input}
          type="file"
          accept=".toml,.txt,text/plain"
          onChange={(e) => {
            choose(e.target.files?.[0]);
          }}
        />
      </Field>
      <Field label={Q.importType}>
        <Select
          value={type}
          onChange={(e) => {
            setType(e.target.value);
          }}
        >
          <option value="">{Q.importAuto}</option>
          <option value="4c">{Q.fourChoice}</option>
          <option value="ox">{Q.ox}</option>
        </Select>
      </Field>
      <Checkbox
        label={Q.importReplace}
        checked={replace}
        onChange={(e) => {
          setReplace(e.target.checked);
        }}
      />
      {problem !== null && (
        <span className="panel-error" role="alert">
          {problem}
        </span>
      )}
      <Button variant="secondary" disabled={!can} onClick={send} data-action="import">
        {Q.importButton}
      </Button>
    </span>
  );
}

export function QuizPanel() {
  return (
    <PanelFrame
      id="quiz"
      specs={specs}
      extra={(_body, reload) => (
        <ImportQuestions
          onDone={(v) => {
            if (v !== null) reload(v);
          }}
        />
      )}
    >
      {(b) => {
        const cols: Column<QuizSetDto>[] = [
          {
            id: 'type',
            header: Q.setType,
            cell: (s) => typeName(s.quiz_type),
            text: (s) => s.quiz_type,
          },
          {
            id: 'enabled',
            header: Q.enabled,
            cell: (s) => s.enabled,
            text: (s) => s.enabled,
            align: 'right',
          },
          {
            id: 'never',
            header: Q.never,
            cell: (s) => s.never_asked,
            text: (s) => s.never_asked,
            align: 'right',
          },
          {
            id: 'last',
            header: Q.lastAsked,
            cell: (s) =>
              s.last_asked === null
                ? P.common.none
                : new Date(s.last_asked * 1000).toISOString().replace('T', ' ').slice(0, 19),
            text: (s) => s.last_asked ?? '',
          },
        ];
        const empty = b.sets?.sets.every((s) => s.enabled === 0) === true;
        return (
          <>
            <dl className="panel-facts">
              <Fact label={Q.phase}>
                <Badge>{b.loading ? 'Loading' : b.phase}</Badge>
              </Fact>
              <Fact label={Q.countdown}>
                {b.remaining_ms === null ? P.common.none : P.common.msLeft(b.remaining_ms)}
              </Fact>
              <Fact label={Q.type}>{typeName(b.quiz_type)}</Fact>
              <Fact label={Q.configured}>{typeName(b.configured_type)}</Fact>
              <Fact label={Q.questions}>{b.questions}</Fact>
              <Fact label={Q.left}>{b.questions_left}</Fact>
              <Fact label={Q.number}>{b.question_no}</Fact>
              <Fact label={Q.event}>{b.event_id}</Fact>
            </dl>
            {b.refused !== null && (
              <p className="panel-banner panel-banner--error" role="status">
                {`${Q.refused}: ${b.refused}`}
              </p>
            )}
            <section aria-label={Q.sets} className="panel-section">
              <h4 className="content-h4">{Q.sets}</h4>
              {b.sets_error !== null && <p className="panel-error">{Q.setsError(b.sets_error)}</p>}
              {b.sets !== null && (
                <Table
                  label={Q.sets}
                  columns={cols}
                  rows={b.sets.sets}
                  rowKey={(s) => s.quiz_type}
                />
              )}
              {empty && <p className="adm-muted">{Q.setsEmpty}</p>}
            </section>
          </>
        );
      }}
    </PanelFrame>
  );
}
