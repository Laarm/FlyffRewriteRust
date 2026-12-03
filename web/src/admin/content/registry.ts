// The registry of the content panels (Plan/25 section 7.3; WP-ADMIN-30 builds the registry, WP-ADMIN-31 the panels): one entry per system of
// Phase C (Event.lua, lord, tax, secret room, guild siege, 1:1 guild combat, rainbow race, quiz, instance dungeons, housing), with what its read
// view and its actions show (the table of 7.3) and the work package of the system (metadata; the table is pinned by
// `crates/flyff-server/tests/golden/admin/content_panels.json`).
//
// `views/content/panels/index.ts` registers a view per panel with `registerPanelView('lord', () => <LordPanel />)`; the Content tab looks the view
// up here and keeps the "not available yet" state for a panel that has none, or whose GET answers `501 needs_feature`.
import type { ReactNode } from 'react';

export type PanelId =
  | 'events'
  | 'lord'
  | 'tax'
  | 'secret-room'
  | 'guild-siege'
  | 'gc1to1'
  | 'rainbow-race'
  | 'quiz'
  | 'instances'
  | 'housing';

export interface ContentPanel {
  readonly id: PanelId;
  readonly title: string;
  /** The work package of the system the panel shows (metadata: the panels are built, WP-ADMIN-31). */
  readonly wp: string;
  /** What the read view shows (7.3, column "Read"). */
  readonly reads: string;
  /** The actions (7.3, column "Actions", capability `act.world`); empty = read only. */
  readonly actions: readonly string[];
}

export const CONTENT_PANELS: readonly ContentPanel[] = [
  {
    id: 'events',
    title: 'Event.lua & scheduler',
    wp: 'WP-ADMIN-31',
    reads:
      'The script families, the Event.lua events and their state, the running events, the rate modifiers, the next fire of the wall jobs',
    actions: ['Reload a script family (/reload lua)'],
  },
  {
    id: 'lord',
    title: 'Lord & election',
    wp: 'WP-EVENT-10',
    reads:
      'The current lord, the election phase, the candidates, the lord events, the cool-downs of the lord skills',
    actions: [],
  },
  {
    id: 'tax',
    title: 'Tax',
    wp: 'WP-EVENT-12',
    reads:
      'The owners, rates and collected amounts of East, West and the lord, the next weekly change',
    actions: ['Apply the weekly change now (typed)', 'Pay the collected taxes now (typed)'],
  },
  {
    id: 'secret-room',
    title: 'Secret room',
    wp: 'WP-EVENT-13',
    reads: 'The manager and side states, the tenders, the line-ups and the kill counts',
    actions: ['Open', 'Next step', 'Close the war (typed)'],
  },
  {
    id: 'guild-siege',
    title: 'Guild siege',
    wp: 'WP-SOCIAL-16',
    reads:
      'The state machine, the bidders with their admitted marks, the pending stop request, the last result',
    actions: ['Start', 'Next step', 'Stop with results (typed)', 'Cancel (typed)'],
  },
  {
    id: 'gc1to1',
    title: 'Guild combat 1:1',
    wp: 'WP-SOCIAL-25',
    reads: 'The state machine, the tenders and failed tenders, the arenas and their sides',
    actions: ['Open', 'Next step', 'Close'],
  },
  {
    id: 'rainbow-race',
    title: 'Rainbow race',
    wp: 'WP-EVENT-17',
    reads: 'The state, the applicants and racers with the mask of their games, the rankings',
    actions: ['Open the applications', 'Open the race', 'Next step', 'Finish (typed)'],
  },
  {
    id: 'quiz',
    title: 'Quiz',
    wp: 'WP-EVENT-19',
    reads: 'The state of the round and the question sets',
    actions: ['Open', 'Next step', 'Close', 'Import questions'],
  },
  {
    id: 'instances',
    title: 'Instance dungeons',
    wp: 'WP-EVENT-08',
    reads: 'The live instances with their party and state (also on the map)',
    actions: ['Close an instance (typed confirmation)'],
  },
  {
    id: 'housing',
    title: 'Housing & guild houses',
    wp: 'WP-EVENT-14',
    reads: 'The guild houses, their upkeep and expiry, the personal rooms in memory',
    actions: [],
  },
];

export function panelById(id: string): ContentPanel | undefined {
  return CONTENT_PANELS.find((p) => p.id === id);
}

/** Draws a panel (`() => <LordPanel />`). */
export type PanelRenderer = () => ReactNode;

const views = new Map<PanelId, PanelRenderer>();

/** Registers how to draw a panel whose system exists (the Content tab then shows it instead of the "not available yet" state). */
export function registerPanelView(id: PanelId, view: PanelRenderer): void {
  views.set(id, view);
}

/** The renderer of a panel, if one is registered. */
export function panelView(id: PanelId): PanelRenderer | undefined {
  return views.get(id);
}

/** Tests: forgets the registered views. */
export function resetPanelViewsForTests(): void {
  views.clear();
}
