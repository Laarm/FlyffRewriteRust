// The ports of the help and notice windows (Plan/42 §19.4 R, 45 §27.4-§27.5, ref/99 App. B; WP-UI-66). The windows only show and report: the lazy `help` bundle, the options
// they write and the strings of the web-only tree node come through this object. They send no game message themselves (the notice is a client-only window), so no
// `// legacy-send` marker lives here. The send table of CA3:
//
//   WndHelpInstant   (APP_HELP_INSTANT 216)   CLOSE                         closes (the title bar's close too)
//   WndHelpHelp      (APP_HELPER_HELP 1040)   a click / double click on WIDC_TREE1 shows the topic of the node
//   WndHelpFAQ       (APP_HELPER_FAQ 1042)    WNM_SELCHANGE on WIDC_LIST1 shows the answer
//   WndHelpTip       (APP_HELPER_TIP 1041)    NEXT steps, CHECK1 `ports.setTips( !tips )` and closes, CLOSE closes
//   WndInfoNotice    (APP_INFO_NOTICE 1030)   CHECK1 `ports.setNotice( !notice )` and closes, CLOSE closes; `ports.noticeSeen( text )` when the text is known

/** One help topic (`HelpBundle.topics`: the text is `"   " + join(strings, "\n\n   ")`). */
export interface HelpTopicRow {
  readonly key: string;
  readonly text: string;
}

/** A node of the help tree (`HelpBundle.tree`). */
export interface HelpTreeRow {
  readonly key: string;
  readonly children: readonly HelpTreeRow[];
}

/** A question (`key`) and its answer (`text`, four leading spaces). */
export interface HelpFaqRow {
  readonly key: string;
  readonly text: string;
}

/** What the windows read of the lazy `help` bundle (a structural subset of `HelpBundle`). */
export interface HelpData {
  readonly topics: readonly HelpTopicRow[];
  readonly tree: readonly HelpTreeRow[];
  readonly faq: readonly HelpFaqRow[];
  readonly tips: readonly string[];
  readonly notice: string;
}

export interface HelpPorts {
  /** The bundle when it is in (`ctx.data?.bundle( 'help' )`), else `null`. */
  data(): HelpData | null;
  /** Starts the lazy load (once) and resolves with the bundle; a failure resolves with `null` (logged once by the feature, never rejects). */
  load(): Promise<HelpData | null>;
  /** Client-side topics that are not in the bundle (the web-only tree node "Keys the browser keeps"). */
  extraTopics(): readonly HelpTopicRow[];
  /** `m_bTip`: the tip window's check box state source. */
  tips(): boolean;
  setTips(on: boolean): void;
  /** `m_bNotice`: the login notice is wanted. */
  notice(): boolean;
  setNotice(on: boolean): void;
  /** The notice text became known (stores its hash: the V15 `m_tNoticeTime`). */
  noticeSeen(text: string): void;
  /** Called once when a request for the bundle failed (the windows stay empty). */
  loadFailed?(error: unknown): void;
}

/** The ports of a UI without the feature: the windows open empty. */
export const NULL_HELP_PORTS: HelpPorts = {
  data: () => null,
  load: () => Promise.resolve(null),
  extraTopics: () => [],
  tips: () => true,
  setTips: () => undefined,
  notice: () => true,
  setNotice: () => undefined,
  noticeSeen: () => undefined,
};

/** The topic of a key, the LAST entry of the key wins (`m_mapHelp[ key ] = text`); the extra topics come after the bundle's. */
export function topicOf(ports: HelpPorts, key: string): string | null {
  let found: string | null = null;
  for (const t of ports.data()?.topics ?? []) if (t.key === key) found = t.text;
  for (const t of ports.extraTopics()) if (t.key === key) found = t.text;
  return found;
}
