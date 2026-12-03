// The instant-help lines of the chat window (`ChatPorts.view.helpLines`, Plan/45 §27.5, task ui-help-gm; A5): the `text` of every entry of `HelpBundle.instant` (V15 `InstantHelp.inc`, loader
// `WndCommunication.cpp:321-331`; the list is EMPTY in the shipped data because the whole file sits inside a comment, so the feature shows nothing until a server owner fills it).
// While `ui.instantHelp` is on and the bundle is not in, the first call starts the load once and returns `[]`; `ChatWnd` re-reads the port at its tip tick while its cache is empty.

import type { HelpSource } from './helpData';

export function createInstantHelpLines(
  source: HelpSource,
  instantHelp: () => boolean,
): () => string[] {
  return () => {
    if (!instantHelp()) return [];
    const bundle = source.data();
    if (bundle) return bundle.instant.map((e) => e.text);
    void source.load();
    return [];
  };
}
