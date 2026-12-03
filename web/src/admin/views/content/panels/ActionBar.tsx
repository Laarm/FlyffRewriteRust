// The action bar of a content panel (Plan/25 section 7.3, 2.3): one button per verb, gated by `act.world`, by the flag of the feature and by the
// client-side hint of `rules.ts` (which only greys a button and names the reason: the server decides). A click goes through `runConfirmed`
// (reason and typed `CONFIRM` as the table of the server says) and sends the state the console showed as `expect`.
import type { ReactNode } from 'react';
import { runConfirmed } from '../../../app/mutate';
import { Button } from '../../../components';
import type {
  ContentActionBody,
  ContentActionResult,
  PanelBodyDto,
  PanelViewDto,
} from '../../../gen/dto';
import { useCan } from '../../../stores/session';
import { contentAction } from './api';
import { expectOf, hintFor } from './rules';
import { P } from './strings';

/** One verb of a panel. */
export interface ActionSpec {
  /** The action id of the route. */
  readonly id: string;
  readonly label: string;
  readonly title: string;
  readonly message: ReactNode;
  readonly reason: 'required' | 'optional';
  /** Typed `CONFIRM`. */
  readonly irreversible: boolean;
  readonly danger?: boolean;
  /** The arguments besides `expect`. */
  readonly args?: Readonly<ContentActionBody>;
  /** The toast. */
  readonly success: string;
  /** Always offered (no state hint): reload per family and the like. */
  readonly ignoreHint?: boolean;
}

export interface ActionBarProps {
  readonly panel: string;
  readonly body: PanelBodyDto;
  /** The feature's flag is off: every verb is disabled. */
  readonly flagOff: boolean;
  readonly specs: readonly ActionSpec[];
  readonly onDone: (result: ContentActionResult) => void;
  /** Extra controls (the import button of the quiz). */
  readonly extra?: ReactNode;
}

/** Runs one spec through the confirmation dialog. */
export function runSpec(
  panel: string,
  body: PanelBodyDto,
  spec: ActionSpec,
  onDone: (view: PanelViewDto, result: ContentActionResult) => void,
): Promise<unknown> {
  const expect = expectOf(body);
  return runConfirmed({
    title: spec.title,
    message: spec.message,
    confirmLabel: spec.label,
    ...(spec.danger === undefined ? {} : { danger: spec.danger }),
    reason: spec.reason,
    facts: { irreversible: spec.irreversible },
    run: async (given) => {
      const result = await contentAction(
        panel,
        spec.id,
        { ...(expect === undefined ? {} : { expect }), ...(spec.args ?? {}) },
        given,
      );
      onDone(result.view, result);
      return result;
    },
    success: spec.success,
  });
}

export function ActionBar({ panel, body, flagOff, specs, onDone, extra }: ActionBarProps) {
  const can = useCan('act.world');
  if (specs.length === 0 && !extra) {
    return <p className="adm-muted panel-actions-none">{P.frame.noActions}</p>;
  }
  return (
    <div className="panel-actions" role="group" aria-label={P.frame.actions}>
      {specs.map((spec) => {
        const hint = spec.ignoreHint === true ? null : hintFor(body, spec.id);
        const why = !can ? P.frame.needsCap : flagOff ? P.state.off : hint;
        return (
          <Button
            key={`${spec.id}:${JSON.stringify(spec.args ?? {})}`}
            variant={spec.danger === true ? 'danger' : 'secondary'}
            disabled={why !== null}
            title={why ?? spec.title}
            data-action={spec.id}
            onClick={() => {
              void runSpec(panel, body, spec, (_view, result) => {
                onDone(result);
              });
            }}
          >
            {spec.label}
          </Button>
        );
      })}
      {extra}
    </div>
  );
}
