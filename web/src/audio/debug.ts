// `window.__flyffDebug.audio` (Plan/44 §14.4, `debug.ts`): the read-only probe of the audio layer for Playwright and the diagnostics:
// the engine state, the options, the telemetry counters of §14.3, the ring of the last plays (`lastPlays`), the music state, the
// director state and the missing files; since WP-AUDIO-14 also the effective bus gains, the hidden flag, the voice and memory limits,
// the codecs, the cross-fade state and `report()` (one JSON text for a bug report). Every property is a getter so a reader always
// sees the current values; every function returns a copy.
//
// `audioStatus(probe)` turns the probe into the status line and the report lines of the options window (browser-only English text,
// no TID, like the Ogg notice).

import type { AudioEngine, AudioState, TargetGains } from './engine';
import type { BgmDirector } from './director';
import type { AudioBufferCache } from './loader';
import type { CodecSupport, CrossfadeState, MusicPlayer, MusicSnapshot } from './music';
import type { AudioOptions } from './options';
import type { PreloadStats, Preloader } from './preload';
import type { RegionTracker } from './regions';
import { MAX_VOICES_PER_FILE, type PlayRecord, type SfxPlayer } from './sfx';

export type AudioPlayRecord = PlayRecord;

/** The probe section. */
export interface AudioProbe {
  readonly state: AudioState;
  readonly options: AudioOptions;
  readonly counters: Record<string, number>;
  /** The last 64 plays, oldest first. */
  readonly lastPlays: readonly PlayRecord[];
  readonly music: MusicSnapshot;
  readonly director: {
    idBgm: number;
    directLatch: boolean;
    firstFlying: boolean;
    insideRegions: number[];
  };
  /** Sound files and music tracks that do not exist for this client. */
  readonly missing: readonly string[];
  /** The decoded-buffer cache: resident / pinned buffers, requests in flight. */
  readonly cache: {
    size: number;
    pinned: number;
    inflight: number;
    budgetBytes: number;
    /** The pinned core set and the resident buffers, as paths (the e2e "all core keys present" check). */
    pinnedPaths: string[];
    residentPaths: string[];
  };
  /** The prefetch policy of §6.5. */
  readonly preload: PreloadStats | null;
  /** What the master, SFX and BGM buses are aimed at, the hidden policy included (`engine.targetGains()`, WP-AUDIO-14). */
  readonly gains: TargetGains;
  /** The page is hidden now (the engine's own flag). */
  readonly hidden: boolean;
  /** The voice and memory limits in force (44 §6.4, §7.5): the tuning constants, read-only. */
  readonly limits: AudioLimits;
  /** What the page can play (the first read creates element A, exactly as the first open does). */
  readonly codecs: CodecSupport;
  /** The cross-fade: the option, the state of the music player and the outgoing track. */
  readonly crossfade: { ms: number; state: CrossfadeState; outgoing: string | null };
  /** One JSON text for a bug report: state, options, gains, hidden, limits, codecs, crossfade, counters, music and missing. */
  report(): string;
  /**
   * Dev/test helper: `play(id, pos?, cls?)` through the SFX player (default: class `ui`, non-positional; `pos` is an LH world
   * position and makes the voice positional). The Playwright micro-benchmark and the kq_30 / pl_014 / pl_166 specs use it.
   */
  play(id: number, pos?: readonly [number, number, number], cls?: 'ui' | 'world'): void;
  /** Dev/test helper: `playMusic(id, loops?)` through the music player. */
  playMusic(id: number, loops?: number): void;
}

/** The tuning constants as the running audio layer holds them (never asserted as literals: compare with the exported ones). */
export interface AudioLimits {
  /** `SfxPlayer.maxVoices`: 48, or 24 on a coarse-pointer / low-memory device. */
  maxVoices: number;
  /** `MAX_VOICES_PER_FILE`. */
  maxVoicesPerFile: number;
  /** `AudioBufferCache.budgetBytes`: 96 MiB, or 48 MiB on a coarse-pointer / low-memory device. */
  decodedBudgetBytes: number;
  /** The device was taken for a phone-class one (`matchMedia('(pointer: coarse)')` or `deviceMemory <= 4`). */
  lowEnd: boolean;
}

export interface ProbeParts {
  /** The phone-class flag `createAudio` chose the limits with (default `false`). */
  readonly lowEnd?: boolean;
  readonly sfx?: SfxPlayer;
  readonly director?: BgmDirector;
  readonly regions?: RegionTracker;
  readonly cache?: AudioBufferCache;
  readonly preload?: Preloader;
}

/** Builds the probe object over the pieces of the audio layer. */
export function createAudioProbe(
  engine: AudioEngine,
  music: MusicPlayer,
  parts: ProbeParts = {},
): AudioProbe {
  const probe: AudioProbe = {
    get state() {
      return engine.state;
    },
    get options() {
      return { ...engine.options };
    },
    get counters() {
      const c = engine.counters;
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(c)) if (typeof v === 'number') out[k] = v;
      for (const [k, v] of Object.entries(c.errors)) out[`error:${k}`] = v;
      return out;
    },
    get lastPlays() {
      return parts.sfx?.lastPlays() ?? [];
    },
    get music() {
      return music.snapshot();
    },
    get director() {
      return {
        idBgm: parts.director?.idBgm ?? 0,
        directLatch: parts.director?.directLatch ?? false,
        firstFlying: parts.director?.firstFlying ?? false,
        insideRegions: parts.regions?.insideRegions ?? [],
      };
    },
    get missing() {
      return [...music.missing, ...(parts.cache?.missing ?? [])];
    },
    get cache() {
      const c = parts.cache;
      return {
        size: c?.size ?? 0,
        pinned: c?.pinned.length ?? 0,
        inflight: c?.inflight ?? 0,
        budgetBytes: c?.budgetBytes ?? 0,
        pinnedPaths: [...(c?.pinned ?? [])],
        residentPaths: [...(c?.residentPaths ?? [])],
      };
    },
    get preload() {
      return parts.preload?.stats ?? null;
    },
    get gains() {
      return { ...engine.targetGains() };
    },
    get hidden() {
      return engine.hidden;
    },
    get limits() {
      return {
        maxVoices: parts.sfx?.maxVoices ?? 0,
        maxVoicesPerFile: MAX_VOICES_PER_FILE,
        decodedBudgetBytes: parts.cache?.budgetBytes ?? 0,
        lowEnd: parts.lowEnd === true,
      };
    },
    get codecs() {
      return { ...music.codecs() };
    },
    get crossfade() {
      const m = music.snapshot();
      return { ms: engine.options.bgmCrossfadeMs, state: m.crossfade, outgoing: m.fading };
    },
    report() {
      return JSON.stringify({
        state: probe.state,
        options: probe.options,
        gains: probe.gains,
        hidden: probe.hidden,
        limits: probe.limits,
        codecs: probe.codecs,
        crossfade: probe.crossfade,
        counters: probe.counters,
        music: probe.music,
        missing: probe.missing,
      });
    },
    play(id, pos, cls = 'ui') {
      parts.sfx?.playId(id, pos, cls);
    },
    playMusic(id, loops = 1) {
      music.playMusicId(id, loops);
    },
  };
  return probe;
}

// ---- the status line and the report of the options window (WP-AUDIO-14) -----------------------------------------------------------

/** How the player should read the audio state: all well, a click or key press is awaited, or nothing can be heard. */
export type AudioStatusLevel = 'ok' | 'waiting' | 'unavailable';

export interface AudioStatus {
  readonly level: AudioStatusLevel;
  /** One sentence for the status row of the options window. */
  readonly text: string;
  /** The multi-line report of the "Print audio report" button (state, gains, voices, memory, counters). */
  readonly lines: string[];
}

/** The fields of the probe the status reads (a probe, or a double in a test). */
export type AudioStatusSource = Pick<
  AudioProbe,
  'state' | 'codecs' | 'gains' | 'crossfade' | 'limits' | 'counters' | 'cache' | 'missing'
>;

const STATUS_OFF = 'Sound is off: this browser has no Web Audio.';

const percent = (v: number): string => `${String(Math.round(v * 100))}%`;
const mib = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;

/** The status of the audio layer; a missing probe (no engine was ever built) reads as "no Web Audio". */
export function audioStatus(probe: AudioStatusSource | null | undefined): AudioStatus {
  if (!probe) return { level: 'unavailable', text: STATUS_OFF, lines: [STATUS_OFF] };
  let level: AudioStatusLevel;
  let text: string;
  switch (probe.state) {
    case 'unavailable':
      level = 'unavailable';
      text = STATUS_OFF;
      break;
    case 'closed':
      level = 'unavailable';
      text = 'Sound is off: the audio engine was closed.';
      break;
    case 'locked':
      level = 'waiting';
      text = 'Sound is waiting for a click or key press (the browser blocks sound until then).';
      break;
    case 'interrupted':
      level = 'waiting';
      text = 'Sound was interrupted by the system; click or press a key to resume.';
      break;
    case 'running':
      level = 'ok';
      text = probe.codecs.ogg
        ? 'Sound is on.'
        : 'Sound is on. Music is off: this browser cannot play Ogg Vorbis.';
      break;
  }
  const c = probe.counters;
  const n = (key: string): number => c[key] ?? 0;
  const errors = Object.entries(c)
    .filter(([k]) => k.startsWith('error:'))
    .map(([k, v]) => `${k.slice('error:'.length)} x${String(v)}`);
  const g = probe.gains;
  const lim = probe.limits;
  const cf = probe.crossfade;
  const lines = [
    `Audio: ${probe.state}. ${text}`,
    `Volume now: master ${percent(g.master)}, effects ${percent(g.sfx)}, music ${percent(g.bgm)}.`,
    `Music cross-fade: ${cf.ms > 0 ? `${String(cf.ms)} ms` : 'off'} (${cf.state}).`,
    `Voices: ${String(n('activeVoices'))} of ${String(lim.maxVoices)}${lim.lowEnd ? ' (phone-class limits)' : ''}.`,
    `Decoded sounds: ${mib(n('decodedBytes'))} of ${mib(lim.decodedBudgetBytes)} (${String(probe.cache.size)} files).`,
    `Plays: ${String(n('plays'))}.`,
    `Dropped: hidden tab ${String(n('droppedHidden'))}, volume 0 ${String(n('droppedVolume0'))}, locked ${String(n('droppedLocked'))}, ` +
      `too late ${String(n('droppedLate'))}, file slots ${String(n('droppedSlotFull'))}, voice cap ${String(n('droppedVoiceCap'))}, ` +
      `missing ${String(n('droppedMissing'))}.`,
    `Decode failures: ${String(n('decodeFailures'))}. Errors: ${errors.length > 0 ? errors.join(', ') : 'none'}.`,
    `Missing files: ${String(probe.missing.length)}.`,
  ];
  return { level, text, lines };
}
