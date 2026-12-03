// The performance overlay (`?debug=perf`, Plan/40 section 5.7 and 15, WP-CLIENT-32): a small panel in a corner that shows what the
// debug probe already measures - fps, the frame time percentiles, the sections of the loop iteration, the renderer's counters, the
// boundary calls, the sim events, the JS heap and the wasm memory, the asset queue. It also exists in production builds (the flag is
// the only switch), it never takes input (`pointer-events: none`) and costs nothing while the flag is off: `app/Root.tsx` does not mount
// it then and loads this file with a dynamic `import()` only when `perfDebugEnabled(location.search)` holds.
//
// The panel is a single `<pre>` whose text is replaced at 4 Hz by a timer, not by React state, so a frame of the game never renders it.
// Everything it shows is read through the probe (a copy), which is the same surface the Playwright perf suites use.

import { useEffect, useRef } from 'react';
import type { FlyffDebugProbe } from './probe';

export { perfDebugEnabled } from './perfFlag';

/** The update interval of the panel: 4 Hz. */
export const OVERLAY_INTERVAL_MS = 250;

/** The loop sections in the order of the iteration (Plan/40 section 10.2). */
const SECTION_ORDER = [
  'net',
  'input',
  'sim',
  'events',
  'systems',
  'report',
  'pose',
  'send',
  'render',
  'publish',
] as const;

interface SectionLike {
  readonly last: number;
  readonly max: number;
}

/** Everything one text build reads (each member is absent while its subsystem does not exist on the page). */
export interface PerfOverlayData {
  readonly fps: number;
  readonly frameMs: readonly number[];
  readonly lastFrameMs: number;
  readonly sections: Readonly<Record<string, SectionLike>>;
  readonly iterations: number;
  readonly overBudgetFrames: number;
  readonly eventsPerFrameMax: number;
  readonly wasmCallsMax: number;
  readonly wasmByCategory: Readonly<Record<string, number>>;
  readonly wasmOverBudget: number;
  readonly wasmUiCallsMax: number;
  readonly render: {
    readonly drawCalls: number;
    readonly triangles: number;
    readonly uploadsBytesLastFrame: number;
  } | null;
  readonly perf: { readonly jsHeapBytes: number | null; readonly wasmMemoryBytes: number } | null;
  readonly assets: {
    readonly inflight: number;
    readonly queued: number;
    readonly cpuBytes: number;
    readonly gpuBytes: number;
  };
  readonly inbound: { readonly depth: number; readonly max: number };
}

/** The `p`-th percentile (0..1) of `values` by linear interpolation; `0` for an empty list. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.min(sorted.length - 1, Math.max(0, p * (sorted.length - 1)));
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? a;
  return a + (b - a) * (at - lo);
}

const MIB = 1024 * 1024;
const f1 = (n: number): string => n.toFixed(1);
const mib = (bytes: number): string => (bytes / MIB).toFixed(1);

/** The rows of the panel, one string per line. Pure: the DOM test and the build of the text share it. */
export function perfOverlayLines(d: PerfOverlayData): string[] {
  const lines: string[] = [];
  lines.push(
    `fps ${f1(d.fps)}   frame ms p50 ${f1(percentile(d.frameMs, 0.5))} p95 ${f1(percentile(d.frameMs, 0.95))}   cpu ${f1(d.lastFrameMs)}`,
  );
  const parts: string[] = [];
  for (const name of SECTION_ORDER) {
    const s = d.sections[name];
    if (s) parts.push(`${name} ${f1(s.last)}`);
  }
  lines.push(`sections ms: ${parts.length > 0 ? parts.join('  ') : '-'}`);
  lines.push(
    `iterations ${String(d.iterations)}  over 8 ms ${String(d.overBudgetFrames)}  events/frame max ${String(d.eventsPerFrameMax)}`,
  );
  const cat = d.wasmByCategory;
  lines.push(
    `wasm calls max ${String(d.wasmCallsMax)} (F ${String(cat['F'] ?? 0)} C ${String(cat['C'] ?? 0)} Q ${String(cat['Q'] ?? 0)} L ${String(cat['L'] ?? 0)} R ${String(cat['R'] ?? 0)})  ui ${String(d.wasmUiCallsMax)}  over ${String(d.wasmOverBudget)}`,
  );
  lines.push(
    d.render
      ? `draw calls ${String(d.render.drawCalls)}  triangles ${String(d.render.triangles)}  uploads ${mib(d.render.uploadsBytesLastFrame)} MiB`
      : 'draw calls -',
  );
  lines.push(
    d.perf
      ? `js heap ${d.perf.jsHeapBytes === null ? '-' : `${mib(d.perf.jsHeapBytes)} MiB`}  wasm ${mib(d.perf.wasmMemoryBytes)} MiB`
      : 'js heap -',
  );
  lines.push(
    `assets inflight ${String(d.assets.inflight)} queued ${String(d.assets.queued)}  cpu ${mib(d.assets.cpuBytes)} MiB gpu ${mib(d.assets.gpuBytes)} MiB`,
  );
  lines.push(`inbound queue ${String(d.inbound.depth)} (max ${String(d.inbound.max)})`);
  return lines;
}

/** A section other tasks attach with `probe.extend` (the probe type lists only its own members). */
function member(probe: FlyffDebugProbe, name: string): unknown {
  return Reflect.get(probe, name);
}

/** Reads one snapshot through the probe (copies; called at 4 Hz, never per frame). */
export function readPerfOverlayData(probe: FlyffDebugProbe): PerfOverlayData {
  const loop = probe.loop();
  const assets = probe.assets();
  const net = probe.net();
  const render = member(probe, 'render') as (() => PerfOverlayData['render']) | undefined;
  const perf = member(probe, 'perf') as (() => PerfOverlayData['perf']) | undefined;
  return {
    fps: loop.fps,
    frameMs: loop.frameTimes(240),
    lastFrameMs: loop.lastFrameMs,
    sections: loop.sections,
    iterations: loop.iterations,
    overBudgetFrames: loop.overBudgetFrames,
    eventsPerFrameMax: loop.eventsPerFrameMax,
    wasmCallsMax: loop.wasmCallsMax,
    wasmByCategory: loop.wasmCallsByCategoryMax,
    wasmOverBudget: loop.wasmOverBudget,
    wasmUiCallsMax: loop.wasmUiCallsMax,
    render: typeof render === 'function' ? render() : null,
    perf: typeof perf === 'function' ? perf() : null,
    assets,
    inbound: { depth: net.inboundQueue, max: net.inboundQueueMax },
  };
}

const PANEL_STYLE = {
  position: 'fixed',
  left: 4,
  bottom: 4,
  zIndex: 100000,
  margin: 0,
  padding: '4px 6px',
  font: '11px/1.35 ui-monospace, Menlo, Consolas, monospace',
  color: '#d8f5d8',
  background: 'rgba(0, 0, 0, 0.62)',
  borderRadius: 3,
  pointerEvents: 'none',
  userSelect: 'none',
  whiteSpace: 'pre',
} as const;

export interface PerfOverlayProps {
  readonly probe: FlyffDebugProbe;
  /** Update interval in ms (default 250: 4 Hz). */
  readonly intervalMs?: number;
}

/** The panel. Mount it only when `perfDebugEnabled(location.search)` holds. */
export function PerfOverlay({ probe, intervalMs = OVERLAY_INTERVAL_MS }: PerfOverlayProps) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const update = (): void => {
      const el = ref.current;
      if (!el) return;
      try {
        el.textContent = perfOverlayLines(readPerfOverlayData(probe)).join('\n');
      } catch (error) {
        el.textContent = `perf overlay: ${error instanceof Error ? error.message : String(error)}`;
      }
    };
    update();
    const id = setInterval(update, intervalMs);
    return () => {
      clearInterval(id);
    };
  }, [probe, intervalMs]);
  return <pre ref={ref} data-testid="perf-overlay" aria-hidden="true" style={PANEL_STYLE} />;
}
