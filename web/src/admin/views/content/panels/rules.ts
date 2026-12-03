// Which verb a panel state allows (WP-ADMIN-31): a client-side HINT that greys a button and names the reason. It mirrors the guards of the owners
// (`flyff-game` admin/actions/content.rs); the server decides, a stale hint only costs a `409 stale_target` the operator reads.
import type { PanelBodyDto } from '../../../gen/dto';

/** Why the verb is not offered now (`null`: it is). */
export type Hint = string | null;

const not = (what: string, state: string): string => `${what} (now: ${state})`;

/** The hint for `action` of the panel whose body is `body`. */
export function hintFor(body: PanelBodyDto, action: string): Hint {
  switch (body.panel) {
    case 'tax':
      return action === 'apply-now' && body.voting
        ? 'The lord election votes: the change waits'
        : null;
    case 'secret-room':
      if (action === 'open')
        return body.state === 'Close' ? null : not('Needs the Close state', body.state);
      if (action === 'next')
        return body.state === 'Close' ? 'Nothing to move on in the Close state' : null;
      if (action === 'close')
        return body.state === 'War' ? null : not('Needs the War state', body.state);
      return null;
    case 'guild-siege':
      if (action === 'open')
        return body.state === 'Close' ? null : not('Needs the Close state', body.state);
      return body.state === 'Close' ? 'The siege is closed' : null;
    case 'gc1to1':
      if (action === 'open')
        return body.state === 'Close' ? null : not('Needs the Close state', body.state);
      return body.state === 'Close' ? 'The combat is closed' : null;
    case 'rainbow-race':
      if (action === 'application')
        return body.state === 'Closed' ? null : not('Needs the Closed state', body.state);
      if (action === 'open')
        return body.state === 'Closed' || body.state === 'Application'
          ? null
          : not('Needs the Closed or Application state', body.state);
      if (action === 'next')
        return body.state === 'Closed' ? 'Nothing to move on in the Closed state' : null;
      if (action === 'finish')
        return body.state === 'Progress' ? null : not('Needs the Progress state', body.state);
      return null;
    case 'quiz':
      if (action === 'open')
        return body.running || body.loading ? 'A quiz runs or is loading its questions' : null;
      if (action === 'next') return body.running ? null : 'No quiz is running';
      if (action === 'close') return body.running || body.loading ? null : 'No quiz is running';
      return null;
    case 'events':
    case 'housing':
    case 'instances':
    case 'lord':
      return null;
  }
}

/** The manager state the console shows (`expect` of an action): the first word of the owner's state line. */
export function expectOf(body: PanelBodyDto): string | undefined {
  switch (body.panel) {
    case 'tax':
      return body.voting ? 'Voting' : 'Waiting';
    case 'secret-room':
    case 'guild-siege':
    case 'gc1to1':
    case 'rainbow-race':
      return body.state;
    case 'quiz':
      return body.loading ? 'Loading' : body.phase;
    case 'events':
    case 'housing':
    case 'instances':
    case 'lord':
      return undefined;
  }
}
