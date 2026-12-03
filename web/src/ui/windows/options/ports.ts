// The ports of the option windows (task ui-options, WP-UI-64, WP-UI-65): plain rows that `features/options/optionsModule` projects from
// the options registry. The windows never import `features/`; a row or a bind may be absent and the windows cope (null ports = every
// row missing).
//
//   value   check: the checked state; choice: the index of the selected choice (-1 when none); slider: the step (0..steps);
//           text: the string; button: null
//   set     check: boolean; choice: the index of the clicked choice; slider: the step; button: `true`

export type OptionRowKind = 'check' | 'choice' | 'slider' | 'button' | 'text';
export type OptionRowTab = 'video' | 'game' | 'advanced';

/** A control of a window layout: the `APP_` name of the page and its `WIDC_` names (one per choice for radios). */
export interface OptionLayoutBind {
  readonly app: string;
  readonly widc: readonly string[];
}

export interface OptionChoiceView {
  readonly label: string;
  readonly enabled: boolean;
}

export interface OptionRowView {
  readonly id: string;
  readonly kind: OptionRowKind;
  readonly tab: OptionRowTab;
  readonly group: string;
  readonly groupTitle: string;
  /** The group lives in a standalone window only: never flowed on the Advanced page. */
  readonly standalone: boolean;
  readonly label: string;
  readonly tooltip: string;
  readonly binds: readonly OptionLayoutBind[];
  /** Placed by code at this rect of the V15 page (only the UI scale combo). */
  readonly slot: {
    readonly tab: 'video' | 'game';
    readonly x: number;
    readonly y: number;
    readonly w: number;
  } | null;
  readonly value: boolean | number | string | null;
  readonly enabled: boolean;
  /** The control and its group are shown now. */
  readonly visible: boolean;
  readonly choices: readonly OptionChoiceView[];
  /** The maximum step index of a slider. */
  readonly steps: number;
  readonly style: 'radios' | 'combo';
  readonly apply: 'live' | 'restart';
}

export interface OptionsPorts {
  rows(): readonly OptionRowView[];
  /** Calls `fn` whenever a row may have changed (a value, the set of rows); returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
  set(id: string, value: boolean | number | string): void;
  /** `TID_*` text. */
  text(tid: number): string;
  /** The own character name (the "My Information" window). */
  characterName?(): string;
}

/** Ports with no rows (the windows before `optionsModule` installed the real ones). */
export const NULL_OPTIONS_PORTS: OptionsPorts = {
  rows: () => [],
  subscribe: () => () => undefined,
  set: () => undefined,
  text: () => '',
};

/** The rows that bind a control of the page `app`, with the bind. */
export function rowsBoundTo(
  ports: OptionsPorts,
  app: string,
): { row: OptionRowView; widc: readonly string[] }[] {
  const out: { row: OptionRowView; widc: readonly string[] }[] = [];
  for (const row of ports.rows()) {
    for (const b of row.binds) if (b.app === app) out.push({ row, widc: b.widc });
  }
  return out;
}
