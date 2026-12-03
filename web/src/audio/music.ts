// `MusicPlayer` (Plan/44 §11.2, WP-AUDIO-03; port of `Music2.cpp:27-168`): ONE BGM stream through an
// `HTMLAudioElement` routed into the context (`MediaElementAudioSourceNode` -> gain -> bgmBus), never fully decoded.
//
// Rules: M1 `playMusicId` (id 0 / NULL_ID / absent id -> false without stopping; a missing file is a failed open),
// M2 `playBgm`, M3 same file (playing -> no-op; paused or ended -> restart from 0), M4 open (the old stream is closed,
// `filename` is set even when the open fails), M5 loops (0 = forever, else once), M6 start, M7 locked context (the track
// is pending, `isPlaying()` is true, the unlock starts it from 0), M8 `stop` = pause, M9/M10 `isPlaying`/`isStopped`,
// M11 async failure (the path becomes missing and is never requested again), M12 volume (the bgm bus; volume 0 keeps
// playing).
//
// Cross-fade (§11.8, WP-AUDIO-14; the original has none, its fade code is commented out): option `bgmCrossfadeMs` is read at
// EVERY open. 0 is the hard cut of the original: one element `A`, the old stream closed first, no gain ramped. Above 0 and
// when the old stream is audible, the new track takes the other channel (element `B`, created at the first fade) and BOTH
// channel gains ramp linearly when the new element reports `playing` (a track that needs time to buffer keeps the old one
// audible meanwhile); the old element is closed by `update()` once the context clock passes the end (no timers: a hidden tab
// throttles them, the context clock does not). The rules F1-F6 are in the comments below.

import { normalizeResourcePath } from '../assets/paths';
import type { Logger } from '../platform/log';
import { ChannelGain } from './crossfade';
import type { AudioEngine } from './engine';
import { type MusicId, MusicTable } from './tables';

/** The parts of an `HTMLAudioElement` the player uses. */
export interface MediaElementLike {
  src: string;
  preload: string;
  loop: boolean;
  readonly paused: boolean;
  readonly ended: boolean;
  currentTime: number;
  readonly error: unknown;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  addEventListener(type: 'ended' | 'error' | 'pause' | 'playing', fn: () => void): void;
  canPlayType?(type: string): string;
}

export interface MusicDeps {
  readonly engine: AudioEngine;
  readonly log: Logger;
  /** `assetUrl(path)`: the URL of a `/res` file; `''` when it is not client-visible. */
  readonly assetUrl: (path: string) => string;
  /** The `music` bundle (`MusicBundle.music`), `undefined` until it is loaded. */
  readonly bundle: () => Readonly<Record<string, unknown>> | null | undefined;
  /** Creates an audio element (default: `new Audio()` of the page). */
  readonly createElement?: () => MediaElementLike | null;
}

export type ElementName = 'A' | 'B';

/**
 * The cross-fade state: `off` (no outgoing stream), `armed` (an outgoing stream waits for the new one to report `playing`),
 * `running` (both gains are ramping until the context clock reaches the end).
 */
export type CrossfadeState = 'off' | 'armed' | 'running';

export interface MusicSnapshot {
  readonly filename: string | null;
  readonly playing: boolean;
  readonly pending: boolean;
  readonly element: ElementName | null;
  readonly currentTime: number;
  /** The current element loops (`PlayMusic( id, 0 )`: the siege war music, T36); `false` without a track. */
  readonly loop: boolean;
  /** The path of the outgoing stream during a cross-fade, else `null` (WP-AUDIO-14). */
  readonly fading: string | null;
  /** The cross-fade state (WP-AUDIO-14). */
  readonly crossfade: CrossfadeState;
}

/** Which codecs the page can play (44 §11.9). */
export interface CodecSupport {
  readonly ogg: boolean;
  readonly mp3: boolean;
  readonly wav: boolean;
}

interface Stream {
  readonly path: string;
  readonly name: ElementName;
  readonly el: MediaElementLike;
  /** The first `playing` event of the stream was seen (a later one after a stall changes nothing; an M3 restart clears it). */
  started: boolean;
}

interface Channel {
  readonly el: MediaElementLike;
  /** The fade gain between the element and the bgm bus; `null` without a graph. */
  readonly gain: ChannelGain | null;
}

/** How a fade takes over: from an audible stream, from an armed fade (third track), from a running fade (chain). */
interface FadePlan {
  readonly kind: 'start' | 'rearm' | 'chain';
  readonly seconds: number;
}

function extensionOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot < 0 ? '' : path.slice(dot + 1).toLowerCase();
}

export class MusicPlayer {
  readonly #deps: MusicDeps;
  readonly #channels = new Map<ElementName, Channel>();
  #table: MusicTable | null = null;
  #tableSource: unknown = null;
  #filename: string | null = null;
  /** The NEWEST stream: `isPlaying`, `filename`, `currentPath` and the ended listeners refer to it only. */
  #current: Stream | null = null;
  /** The outgoing stream of a cross-fade (still audible or fading out). */
  #fading: Stream | null = null;
  #crossfade: CrossfadeState = 'off';
  /** Context time at which the running fade is over and the outgoing element is closed. */
  #fadeEnd = 0;
  /** Length of the fade armed by the last open (`bgmCrossfadeMs / 1000` of THAT open). */
  #fadeSeconds = 0;
  /** The outgoing stream's ramp already runs (a chained fade): the start of the new stream ramps the incoming only. */
  #outRamped = false;
  #pending = false;
  readonly #missing = new Set<string>();
  readonly #endedListeners = new Set<(path: string) => void>();
  #codecs: CodecSupport | null = null;
  #unsupportedSeen = false;

  constructor(deps: MusicDeps) {
    this.#deps = deps;
    // the first user gesture primes the elements (Safari unlocks media elements per element) and starts a pending track
    deps.engine.onGesture(() => {
      this.#prime();
    });
    deps.engine.onRunning(() => {
      this.#startPending();
    });
  }

  // ---- state ----------------------------------------------------------------------------------------------------

  /** `g_filename`: the last path that was asked for (also when its open failed). */
  get filename(): string | null {
    return this.#filename;
  }
  get pending(): boolean {
    return this.#pending;
  }
  get missing(): readonly string[] {
    return [...this.#missing];
  }
  /** The music table of the current `music` bundle (rebuilt when the bundle changes). */
  get table(): MusicTable {
    return this.#musicTable();
  }
  currentPath(): string | null {
    return this.#current?.path ?? null;
  }
  /** `true` after a track was refused because its codec is not playable (the notice of §11.9 is due). */
  get unsupportedCodecSeen(): boolean {
    return this.#unsupportedSeen;
  }

  snapshot(): MusicSnapshot {
    this.update();
    const cur = this.#current;
    return {
      filename: this.#filename,
      playing: this.isPlaying(),
      pending: this.#pending,
      element: cur?.name ?? null,
      currentTime: cur?.el.currentTime ?? 0,
      loop: cur?.el.loop === true,
      fading: this.#fading?.path ?? null,
      crossfade: this.#crossfade,
    };
  }

  onEnded(fn: (path: string) => void): () => void {
    this.#endedListeners.add(fn);
    return () => {
      this.#endedListeners.delete(fn);
    };
  }

  codecs(): CodecSupport {
    if (this.#codecs) return this.#codecs;
    const probe = this.#element('A')?.el;
    const can = (type: string): boolean => {
      try {
        return (probe?.canPlayType?.(type) ?? '') !== '';
      } catch {
        return false;
      }
    };
    this.#codecs = {
      ogg: can('audio/ogg; codecs="vorbis"'),
      mp3: can('audio/mpeg'),
      wav: true,
    };
    return this.#codecs;
  }

  // ---- the rules ------------------------------------------------------------------------------------------------

  /** M1: `PlayMusic(DWORD id, int loops = 1)`. */
  playMusicId(id: MusicId, loops = 1): boolean {
    const table = this.#musicTable();
    const entry = table.lookup(id);
    if (entry.kind === 'absent') return false;
    if (entry.kind === 'missing') {
      // `null` = the file is missing: a failed open (M4), the old stream is closed
      return this.#open(`missing:${String(id)}`, loops, true);
    }
    return this.playMusicPath(entry.path, loops);
  }

  /** M2: `PlayBGM(id)` = `playMusicId(id, 1)`. */
  playBgm(id: MusicId): boolean {
    return this.playMusicId(id, 1);
  }

  /** `PlayMusic(LPCTSTR, int)`: M3-M6. */
  playMusicPath(path: string, loops: number): boolean {
    this.update();
    const normal = normalizeResourcePath(path) ?? path;
    // M3: the same file
    if (normal === this.#filename) {
      if (this.isPlaying()) return false;
      const cur = this.#current;
      if (cur && !this.#missing.has(normal)) {
        // a paused or ended track of the same path restarts from the beginning; a fading stream is cut (F5)
        this.#endFade();
        cur.el.loop = loops <= 0;
        cur.el.currentTime = 0;
        cur.started = false;
        this.#gainOf(cur.name)?.set(1, this.#now());
        this.#begin(cur);
        return true;
      }
    }
    return this.#open(normal, loops, this.#missing.has(normal));
  }

  /** M8: `StopMusic()` = pause; the track stays loaded. A fade in progress is cut (F5): the outgoing stream is closed. */
  stop(): void {
    this.update();
    const cur = this.#current;
    if (!cur) return;
    this.#pending = false;
    this.#endFade();
    this.#resetGains();
    try {
      cur.el.pause();
    } catch (e) {
      this.#deps.engine.noteError('music-pause', e instanceof Error ? e.message : String(e));
    }
  }

  /** M9. */
  isPlaying(): boolean {
    const cur = this.#current;
    if (!cur) return false;
    if (this.#pending) return true;
    return !cur.el.paused && !cur.el.ended && !cur.el.error;
  }

  /** M10. */
  isStopped(): boolean {
    return !this.isPlaying();
  }

  /** `pagehide`: pause the stream (the page is going away). */
  pageHide(): void {
    this.stop();
  }

  /**
   * F3: closes the outgoing element once the context clock has passed the end of a running fade. Called by `Audio.tick()` first in
   * every step (the hidden-tab pump runs it too), and by `playMusicPath`, `stop` and `snapshot`. No timers.
   */
  update(): void {
    if (this.#crossfade !== 'running') return;
    const ctx = this.#deps.engine.context;
    if (!ctx || ctx.currentTime < this.#fadeEnd) return;
    this.#endFade();
  }

  // ---- internals ------------------------------------------------------------------------------------------------

  #musicTable(): MusicTable {
    const bundle = this.#deps.bundle();
    if (this.#table === null || bundle !== this.#tableSource) {
      this.#tableSource = bundle;
      this.#table = new MusicTable(bundle, () => this.#deps.engine.options.bgmAliasFix);
    }
    return this.#table;
  }

  /** The context clock in seconds (0 without a context: there are no gains to schedule then either). */
  #now(): number {
    return this.#deps.engine.context?.currentTime ?? 0;
  }

  #gainOf(name: ElementName): ChannelGain | null {
    return this.#channels.get(name)?.gain ?? null;
  }

  /** `set(1)` on every channel: a stop, an error or a cut leaves no half-faded gain behind. */
  #resetGains(): void {
    const now = this.#now();
    for (const channel of this.#channels.values()) channel.gain?.set(1, now);
  }

  #element(name: ElementName): Channel | null {
    const existing = this.#channels.get(name);
    if (existing) return existing;
    let el: MediaElementLike | null = null;
    try {
      el = this.#deps.createElement
        ? this.#deps.createElement()
        : typeof Audio === 'function'
          ? new Audio()
          : null;
    } catch {
      el = null;
    }
    if (!el) return null;
    // each element is connected to the graph ONCE (a second createMediaElementSource on it throws)
    let gain: ChannelGain | null = null;
    const ctx = this.#deps.engine.context;
    const bus = this.#deps.engine.bgmBus;
    if (ctx && bus && typeof ctx.createMediaElementSource === 'function') {
      try {
        const source = ctx.createMediaElementSource(el);
        const g = ctx.createGain();
        source.connect(g);
        g.connect(bus);
        gain = new ChannelGain(g.gain, 1);
      } catch (e) {
        this.#deps.engine.noteError('music-graph', e instanceof Error ? e.message : String(e));
      }
    }
    const channel: Channel = { el, gain };
    el.addEventListener('ended', () => {
      const cur = this.#current;
      if (cur?.el === el) {
        for (const fn of [...this.#endedListeners]) {
          try {
            fn(cur.path);
          } catch (err) {
            this.#deps.engine.noteError(
              'music-ended',
              err instanceof Error ? err.message : String(err),
            );
          }
        }
      } else if (this.#fading?.el === el) {
        // the outgoing track ended by itself: it is only dropped (F5), the ended listeners hear the newest stream only
        this.#dropFading();
      }
    });
    el.addEventListener('error', () => {
      const cur = this.#current;
      if (cur?.el === el) {
        // M11: a 404 or a decode error: the path is missing for good, the stream is dropped; the outgoing one goes too (F5)
        this.#missing.add(cur.path);
        this.#deps.log.debug('audio', `music ${cur.path} could not be played`);
        this.#close(cur);
        this.#current = null;
        this.#pending = false;
        this.#endFade();
        this.#resetGains();
      } else if (this.#fading?.el === el) {
        this.#dropFading();
      }
    });
    el.addEventListener('playing', () => {
      this.#onPlaying(el);
    });
    this.#channels.set(name, channel);
    return channel;
  }

  /** The element of the newest stream reports `playing`: the first time it starts the armed fade (F2). */
  #onPlaying(el: MediaElementLike): void {
    const cur = this.#current;
    if (cur?.el !== el || cur.started) return;
    cur.started = true;
    if (this.#crossfade !== 'armed') return;
    const now = this.#now();
    const seconds = this.#fadeSeconds;
    const incoming = this.#gainOf(cur.name);
    const out = this.#fading;
    if (!incoming) {
      this.#crossfade = 'off';
      return;
    }
    if (!out) {
      // the outgoing track ended meanwhile: nothing to cross with, the new track simply plays
      incoming.set(1, now);
      this.#crossfade = 'off';
      return;
    }
    if (!this.#outRamped) this.#gainOf(out.name)?.ramp(0, seconds, now);
    incoming.ramp(1, seconds, now);
    this.#fadeEnd = now + seconds;
    this.#crossfade = 'running';
  }

  /** M4-M6 for a path that may be missing. */
  #open(path: string, loops: number, knownMissing: boolean): boolean {
    // what the path needs is decided before anything is closed: a fade keeps the old stream alive
    const url = this.#playableUrl(path, knownMissing);
    const plan = url === null ? null : this.#fadePlan();
    if (plan === null) this.#closeAll();
    this.#filename = path;
    if (url === null) return false;
    if (plan !== null) return this.#fadeStart(plan, path, loops, url);
    const ch = this.#element('A');
    if (!ch) {
      this.#missing.add(path);
      return false;
    }
    const stream: Stream = { path, name: 'A', el: ch.el, started: false };
    this.#current = stream;
    ch.gain?.set(1, this.#now());
    ch.el.loop = loops <= 0; // M5
    ch.el.preload = 'auto';
    ch.el.src = url;
    this.#begin(stream);
    return true;
  }

  /** The URL of a path that can be played, `null` for a missing, unsupported or not client-visible one (M4: silence). */
  #playableUrl(path: string, knownMissing: boolean): string | null {
    if (knownMissing || path.startsWith('missing:')) return null;
    const ext = extensionOf(path);
    const codecs = this.codecs();
    const playable =
      ext === 'wav' || (ext === 'ogg' && codecs.ogg) || (ext === 'mp3' && codecs.mp3);
    if (!playable) {
      if (ext === 'ogg') this.#unsupportedSeen = true;
      this.#missing.add(path);
      return null;
    }
    const url = this.#deps.assetUrl(path);
    if (url === '') {
      this.#missing.add(path);
      return null;
    }
    return url;
  }

  /**
   * F1: whether the open fades (and from what). The option is read NOW (a running fade never changes with it); a fade needs a
   * running context, an audible old stream (it reported `playing`, is not paused, ended, failed or pending) and both channel gains.
   */
  #fadePlan(): FadePlan | null {
    const engine = this.#deps.engine;
    const ms = engine.options.bgmCrossfadeMs;
    if (!(ms > 0) || engine.state !== 'running') return null;
    const cur = this.#current;
    if (!cur) return null;
    const seconds = ms / 1000;
    if (this.#crossfade === 'armed') {
      // F4: the incoming has not started; its channel is freed for the new track
      return this.#gainOf(cur.name) ? { kind: 'rearm', seconds } : null;
    }
    if (this.#crossfade === 'running') {
      // an incoming that has ended or failed is not audible: that open is a plain start, which cuts the outgoing too
      if (cur.el.ended || cur.el.error) return null;
      return this.#fading && this.#gainOf(cur.name) && this.#gainOf(this.#fading.name)
        ? { kind: 'chain', seconds }
        : null;
    }
    if (!cur.started || this.#pending || cur.el.paused || cur.el.ended || cur.el.error) return null;
    const other: ElementName = cur.name === 'A' ? 'B' : 'A';
    if (!this.#gainOf(cur.name)) return null;
    // the second element is created at the first fade (the default path never makes it)
    if (!this.#element(other)?.gain) return null;
    return { kind: 'start', seconds };
  }

  /** F2/F4: the new stream takes a channel, the old one becomes (or stays) the outgoing stream; the ramps start at `playing`. */
  #fadeStart(plan: FadePlan, path: string, loops: number, url: string): boolean {
    const cur = this.#current;
    const old = this.#fading;
    // `start` takes the other channel, `rearm` the (closed) incoming's, `chain` the cut outgoing's
    const name: ElementName | null =
      plan.kind === 'start'
        ? cur?.name === 'A'
          ? 'B'
          : 'A'
        : plan.kind === 'rearm'
          ? (cur?.name ?? null)
          : (old?.name ?? null);
    const ch = name === null ? undefined : this.#channels.get(name);
    if (!cur || !name || !ch || (plan.kind === 'chain' && !old)) {
      // the plan promised all of it; should it fail anyway the open is a failed open (silence)
      this.#closeAll();
      return false;
    }
    const now = this.#now();
    if (plan.kind === 'start') {
      this.#fading = cur;
      this.#outRamped = false;
    } else if (plan.kind === 'rearm') {
      // the incoming is closed, the old stream keeps playing and fades when the new one starts
      this.#close(cur);
    } else if (old) {
      // a fade is running: the old outgoing is cut at once, the incoming turns outgoing and fades out from where it is
      this.#close(old);
      this.#gainOf(old.name)?.set(0, now);
      this.#gainOf(cur.name)?.ramp(0, plan.seconds, now);
      this.#fading = cur;
      this.#outRamped = true;
    }
    const stream: Stream = { path, name, el: ch.el, started: false };
    this.#current = stream;
    this.#pending = false;
    this.#crossfade = 'armed';
    this.#fadeSeconds = plan.seconds;
    ch.gain?.set(0, now);
    ch.el.loop = loops <= 0; // M5
    ch.el.preload = 'auto';
    ch.el.src = url;
    this.#begin(stream);
    return true;
  }

  /** M6/M7: start now, or mark as pending while the context is locked. */
  #begin(stream: Stream): void {
    const engine = this.#deps.engine;
    if (engine.state === 'locked' || engine.state === 'interrupted') {
      this.#pending = true;
      return;
    }
    this.#pending = false;
    this.#play(stream);
  }

  #play(stream: Stream): void {
    try {
      const p = stream.el.play();
      void p.catch((e: unknown) => {
        // a NotAllowedError keeps the track pending for the next gesture (F6: also the incoming of a fade, whose element was
        // never primed); a running context has no unlock listeners left, so they are armed again; anything else is a play failure
        const name = e instanceof Error ? e.name : '';
        if (name === 'NotAllowedError') {
          if (this.#current === stream) {
            this.#pending = true;
            this.#deps.engine.awaitGesture();
          }
        } else {
          this.#deps.engine.noteError('music-play', e instanceof Error ? e.message : String(e));
        }
      });
    } catch (e) {
      this.#deps.engine.noteError('music-play', e instanceof Error ? e.message : String(e));
    }
  }

  #startPending(): void {
    const cur = this.#current;
    if (!cur || !this.#pending) return;
    this.#pending = false;
    try {
      cur.el.currentTime = 0;
    } catch {
      // a not yet loaded element has no position
    }
    this.#play(cur);
  }

  /** The first gesture: prime the other element (a silent play/pause) and start the pending track inside the gesture. */
  #prime(): void {
    const cur = this.#current;
    if (cur && this.#pending) {
      // the element that holds a pending track calls play() inside the gesture
      this.#pending = false;
      this.#play(cur);
    }
  }

  #closeCurrent(): void {
    const cur = this.#current;
    if (cur) this.#close(cur);
    this.#current = null;
    this.#pending = false;
  }

  /** A plain start: the newest AND the outgoing stream are closed, no fade is left armed. */
  #closeAll(): void {
    this.#closeCurrent();
    this.#endFade();
  }

  /** Closes the outgoing stream and clears the fade (the end of a fade, a cut, a stop). */
  #endFade(): void {
    const out = this.#fading;
    this.#fading = null;
    if (out) this.#close(out);
    this.#crossfade = 'off';
    this.#outRamped = false;
  }

  /** The outgoing stream ended or failed by itself: it is dropped; an armed fade stays armed (the new track just plays). */
  #dropFading(): void {
    const out = this.#fading;
    this.#fading = null;
    if (out) this.#close(out);
    if (this.#crossfade === 'running') this.#crossfade = 'off';
    this.#outRamped = false;
  }

  #close(stream: Stream): void {
    try {
      stream.el.pause();
      stream.el.removeAttribute('src');
      stream.el.load();
    } catch (e) {
      this.#deps.engine.noteError('music-close', e instanceof Error ? e.message : String(e));
    }
  }

  dispose(): void {
    this.#closeAll();
    this.#endedListeners.clear();
  }
}
