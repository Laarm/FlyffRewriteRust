// The keys a web page cannot capture (Plan/43 §3.8, task ui-options, WP-INPUT-18): shown in the Advanced page of the options window
// ("Keys the browser keeps") and in the help tree of `ui-help-gm`.

/** One row: the keys and what happens to them. */
export interface NonCapturableKey {
  readonly keys: string;
  readonly note: string;
}

export const NON_CAPTURABLE_KEYS: readonly NonCapturableKey[] = [
  {
    keys: 'Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+Tab',
    note: 'close, open or switch browser tabs and windows',
  },
  { keys: 'Ctrl+Shift+W, Ctrl+Shift+T', note: 'close a window, reopen a closed tab' },
  { keys: 'Alt+F4', note: 'closes the browser window' },
  { keys: 'Alt+Tab', note: 'switches programs' },
  { keys: 'Windows / Meta combinations', note: 'belong to the operating system' },
  { keys: 'Cmd+Q, Cmd+W, Cmd+H', note: 'quit, close and hide on macOS' },
  { keys: 'PrintScreen', note: 'takes a screenshot' },
  {
    keys: 'Escape',
    note: 'leaves fullscreen or the mouse lock (the keyboard lock option keeps it for the game in fullscreen)',
  },
];

/** The text row of the Advanced page: one line per entry. */
export function nonCapturableKeysText(): string {
  return NON_CAPTURABLE_KEYS.map((k) => `${k.keys}: ${k.note}.`).join('\n');
}
