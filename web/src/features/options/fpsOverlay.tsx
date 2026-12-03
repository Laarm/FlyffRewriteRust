// The FPS display (task ui-options, WP-INPUT-18; Plan/43 §3.8 "show FPS"): a pointer-events-none DOM element between the world canvas and
// the UI (the `mountGc1to1Hud` pattern), top right, 10 px inset, `"<fps> fps  <ms> ms"` from `ctx.loop.stats.fps` and `lastFrameMs`,
// refreshed four times per second and shown while `input.showFps` (Ctrl+F toggles it, the check box of the Advanced page too).
// A number display, not a budget.

import { createElement, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ClientContext } from '../../app/context';
import { defineOptionsStore } from './store';

/** The refresh period of the numbers. */
export const FPS_REFRESH_MS = 250;

/** `"60 fps  4.2 ms"`. */
export function fpsText(fps: number, frameMs: number): string {
  const f = Number.isFinite(fps) ? Math.round(fps) : 0;
  const ms = Number.isFinite(frameMs) ? frameMs : 0;
  return `${String(f)} fps  ${ms.toFixed(1)} ms`;
}

interface FpsProps {
  readonly read: () => { fps: number; ms: number };
  readonly intervalMs: number;
}

function Fps({ read, intervalMs }: FpsProps) {
  const [text, setText] = useState(() => {
    const v = read();
    return fpsText(v.fps, v.ms);
  });
  useEffect(() => {
    const tick = (): void => {
      const v = read();
      setText(fpsText(v.fps, v.ms));
    };
    tick();
    const id = setInterval(tick, intervalMs);
    return () => {
      clearInterval(id);
    };
  }, [read, intervalMs]);
  return createElement(
    'div',
    {
      'data-testid': 'fps-display',
      style: {
        position: 'fixed',
        top: '10px',
        right: '10px',
        padding: '2px 6px',
        font: '12px/16px monospace',
        color: '#ffffff',
        background: 'rgba(0, 0, 0, 0.45)',
        borderRadius: '3px',
        pointerEvents: 'none',
        whiteSpace: 'pre',
      },
    },
    text,
  );
}

export interface FpsOverlayHandle {
  /** The element is in the document (tests). */
  readonly mounted: boolean;
  dispose(): void;
}

/**
 * Mounts the overlay while `input.showFps` is on and removes it when the option goes off. `after` is the element the container follows
 * (the world canvas), so the overlay sits between the canvas and the UI; the document body when absent.
 */
export function mountFpsOverlay(
  ctx: ClientContext,
  options: { after?: Element | null; intervalMs?: number } = {},
): FpsOverlayHandle {
  const store = defineOptionsStore(ctx.stores.registry);
  const intervalMs = options.intervalMs ?? FPS_REFRESH_MS;
  let el: HTMLDivElement | null = null;
  let root: Root | null = null;
  const read = (): { fps: number; ms: number } => {
    const s = ctx.loop.stats;
    return { fps: s.fps, ms: s.lastFrameMs };
  };
  const show = (): void => {
    if (el) return;
    el = document.createElement('div');
    el.dataset['testid'] = 'fps-overlay-root';
    el.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:0';
    const after = options.after ?? document.getElementById('world');
    if (after?.parentNode) after.parentNode.insertBefore(el, after.nextSibling);
    else document.body.append(el);
    root = createRoot(el);
    root.render(createElement(Fps, { read, intervalMs }));
  };
  const hide = (): void => {
    root?.unmount();
    el?.remove();
    root = null;
    el = null;
  };
  const sync = (): void => {
    if (store.getState().input.showFps) show();
    else hide();
  };
  sync();
  const off = store.subscribe(sync);
  return {
    get mounted() {
      return el !== null;
    },
    dispose() {
      off();
      hide();
    },
  };
}
