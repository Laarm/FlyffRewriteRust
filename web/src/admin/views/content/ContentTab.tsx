// World & Content -> Content (Plan/25 section 7.3; WP-ADMIN-31): the ten panels of the systems of Phase C (Event.lua, lord, tax, secret room, guild
// siege, 1:1 guild combat, rainbow race, quiz, instance dungeons, housing) from `content/registry.ts`. Each panel's view is registered by
// `panels/index.ts` and polls its own REST read; a panel without a view, or whose read answers `501`, says what it will show and offer and which work
// package it waits for. The selected panel is in the URL (`#/content/content?p=<id>`).
import { NeedsFeature } from '../../components';
import type { TabProps } from '../../app/views';
import { CONTENT_PANELS, panelView, type ContentPanel } from '../../content/registry';
import { navigate, useRouteStore } from '../../stores/route';
import './panels';
import { T } from './strings';

const K = T.content;

function PanelBody({ panel }: { readonly panel: ContentPanel }) {
  const draw = panelView(panel.id);
  if (draw !== undefined) return <>{draw()}</>;
  return (
    <div className="content-panel">
      <NeedsFeature wp={panel.wp} title={K.soon} />
      <dl className="content-facts">
        <dt>{K.reads}</dt>
        <dd>{panel.reads}</dd>
        <dt>{K.actions}</dt>
        <dd>
          {panel.actions.length === 0 ? (
            K.readOnly
          ) : (
            <ul>
              {panel.actions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
    </div>
  );
}

export function ContentTab({ route }: Partial<TabProps> = {}) {
  // the shell passes the route it reads from the store; a tab rendered on its own reads the store itself
  const stored = useRouteStore((s) => s.route);
  const wanted = (route ?? stored)?.params['p'];
  const panel = CONTENT_PANELS.find((p) => p.id === wanted) ?? CONTENT_PANELS[0];
  const id = panel?.id ?? '';
  return (
    <div className="content-tab">
      <p className="adm-muted">{K.hint}</p>
      <div className="content-panels">
        <nav aria-label={K.select}>
          <ul className="content-nav">
            {CONTENT_PANELS.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`content-nav__item ${p.id === id ? 'is-selected' : ''}`}
                  aria-current={p.id === id ? 'page' : undefined}
                  onClick={() => {
                    navigate(
                      { category: 'content', tab: 'content', params: { p: p.id } },
                      { replace: true },
                    );
                  }}
                >
                  {p.title}
                  {panelView(p.id) === undefined && <span className="adm-muted"> ({p.wp})</span>}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <section aria-label={panel?.title ?? K.title}>
          {panel && (
            <>
              <h3 className="content-h">{panel.title}</h3>
              <PanelBody key={panel.id} panel={panel} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
