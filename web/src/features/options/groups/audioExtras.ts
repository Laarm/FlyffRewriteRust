// The diagnostics rows of the Advanced page's audio group (task audio-options, WP-AUDIO-14; Plan/44 §14, the invited extension
// point of ui-options' Seams). The nine audio options themselves are the shipped controls of `game.sound` and `advanced.audio`; this
// file adds, to `advanced.audio`:
//
//   advanced.audio.status   a text row: the one-sentence status of the audio layer ("Sound is on.", "Sound is waiting for a click or
//                           key press ...", "Music is off: this browser cannot play Ogg Vorbis"); re-read whenever the page re-syncs
//   advanced.audio.report   a button: prints the report lines to the chat box as client-only system lines and logs `report()` (one
//                           JSON text) at info level, for bug reports
//
// Both read `ctx.audio` as a `Partial<Audio>` (the port type is narrow) and its `probe`; no audio (the engine was never built) reads
// as "Sound is off". `navigator.clipboard` is not used (the plain-HTTP lint rule forbids it).

import type { ClientContext } from '../../../app/context';
import type { Audio } from '../../../audio';
import { audioStatus } from '../../../audio/debug';
import { CHATSTY } from '../../../ui/chat/styles';
import type { OptionControl, OptionsEnv, OptionsRegistry } from '../registry';
import { T } from '../texts';

/** The group the rows join (registered by ui-options before this file runs). */
export const AUDIO_GROUP = 'advanced.audio';
export const AUDIO_STATUS_ID = 'advanced.audio.status';
export const AUDIO_REPORT_ID = 'advanced.audio.report';

/** Client notices are yellow (the colour of the Ogg notice). */
const REPORT_COLOR = 0xffffff00;

const probeOf = (ctx: ClientContext) => (ctx.audio as Partial<Audio> | null | undefined)?.probe;

/** One client-only system line: the chat box under the default masks; without a chat object the log (ruling R32). */
function printLine(ctx: ClientContext, line: string): void {
  const chat = (ctx.ui as { chat?: { putString?: (...a: unknown[]) => void } } | null)?.chat;
  if (typeof chat?.putString === 'function')
    chat.putString(line, null, REPORT_COLOR, CHATSTY.SYSTEM);
  else ctx.log.info('audio', line);
}

/** The two rows. */
export function audioExtraControls(): OptionControl[] {
  return [
    {
      kind: 'text',
      id: AUDIO_STATUS_ID,
      label: T('Audio status'),
      text: (env: OptionsEnv) => audioStatus(probeOf(env.ctx)).text,
      persist: 'none',
      apply: 'live',
    },
    {
      kind: 'button',
      id: AUDIO_REPORT_ID,
      label: T('Print audio report'),
      run: (env: OptionsEnv) => {
        const probe = probeOf(env.ctx);
        for (const line of audioStatus(probe).lines) printLine(env.ctx, line);
        if (probe) env.ctx.log.info('audio', probe.report());
      },
      persist: 'none',
      apply: 'live',
    },
  ];
}

/**
 * Adds the two rows to `advanced.audio`. `extend` needs the group, so this runs after the shipped groups are registered; a failure
 * (a missing group, a duplicate id) is caught and logged at debug level and never breaks the options window. Returns the function that
 * removes the rows again.
 */
export function registerAudioExtras(registry: OptionsRegistry): () => void {
  try {
    return registry.extend(AUDIO_GROUP, audioExtraControls());
  } catch (e) {
    registry.env.ctx.log.debug(
      'options',
      `the audio diagnostics rows were not added: ${e instanceof Error ? e.message : String(e)}`,
    );
    return () => undefined;
  }
}
