// Schema `flyff.options.v1` of the client options (Plan/45 §27.1, PL-128): ONE JSON object under
// `localStorage['flyff.options.v1']`. The options WINDOW is M8 (WP-CFEAT-4x); the store exists from the title screens on
// because the UI (scale, window alpha, ramp, chat filters), the audio engine and the renderer read it. Sections:
// `render` (41 §23.1), `ui` (42), `input` (43), `audio` (44 §12.1), `game` (45).
//
// Missing fields take the defaults, unknown fields are kept on save, a version other than 1 or unparsable JSON gives the
// defaults (`persistedStore`, the broken value is kept under `<key>.bad`). Forced values of the original stay forced
// (PL-128): `input.mouseSpeed` is 1 at load. A hand-edited field that is out of its range or of the wrong type takes the
// default of THAT field and the rest survives (the section normalisers below, task ui-options, WP-CFEAT-47); interface
// mode 1, bloom off, roll effect off, slang 0, chat command 0 and buff time on have no field here and cannot change.

import {
  DEFAULT_AUDIO_OPTIONS,
  normalizeAudioOptions,
  type AudioOptions,
} from '../../audio/options';
import { DEFAULT_RENDER_OPTIONS, type RenderOptions } from '../../render/quality';

export const OPTIONS_KEY = 'flyff.options.v1';
export const OPTIONS_VERSION = 1;

export interface UiOptionsV1 {
  /** `WindowAlpha` 0-255. */
  windowAlpha: number;
  /** 0 = automatic, else 0.6-2.0 (42 §16). */
  uiScale: number;
  /** `ChatFilter0..4` (8.1). */
  chatFilters: number[];
  chatFilterEtc: number;
  instantHelp: boolean;
  tooltipColorSet: 0 | 1 | 2;
  buffStatusMode: 0 | 1;
  notice: boolean;
  noticeSeenHash: string;
  tips: boolean;
}

export interface InputOptionsV1 {
  /** 0/1/2 -> 1.0/0.2/0.1; forced 1 at load. */
  mouseSpeed: 0 | 1 | 2;
  cameraLock: boolean;
  autoAttack: boolean;
  zoomLimit: boolean;
  offTarget: boolean;
  showFps: boolean;
  /** Web-only (43 §3.8): hold Escape for the game with the Keyboard Lock API while fullscreen on a secure origin. */
  keyboardLock: boolean;
}

export interface GameOptionsV1 {
  damageRender: boolean;
  viewMask: boolean;
  ignoreNpcDialogue: boolean;
  privacy: {
    trade: boolean;
    whisper: boolean;
    party: boolean;
    shout: boolean;
    messenger: boolean;
    friendLogin: boolean;
  };
  petFilter: number;
}

export interface OptionsV1 {
  v: 1;
  render: RenderOptions;
  ui: UiOptionsV1;
  input: InputOptionsV1;
  audio: AudioOptions;
  game: GameOptionsV1;
}

export function defaultOptions(): OptionsV1 {
  return {
    v: 1,
    render: { ...DEFAULT_RENDER_OPTIONS },
    ui: {
      windowAlpha: 255,
      uiScale: 0,
      chatFilters: [],
      chatFilterEtc: 0,
      instantHelp: true,
      tooltipColorSet: 0,
      buffStatusMode: 0,
      notice: true,
      noticeSeenHash: '',
      tips: true,
    },
    input: {
      mouseSpeed: 1,
      cameraLock: true,
      autoAttack: true,
      zoomLimit: true,
      offTarget: false,
      showFps: false,
      keyboardLock: false,
    },
    audio: { ...DEFAULT_AUDIO_OPTIONS },
    game: {
      damageRender: false,
      viewMask: true,
      ignoreNpcDialogue: false,
      privacy: {
        trade: true,
        whisper: true,
        party: true,
        shout: true,
        messenger: true,
        friendLogin: true,
      },
      petFilter: 0,
    },
  };
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Merges `stored` over `base` section by section (a section that is not an object is ignored); unknown keys are kept. */
function mergeSection<T extends object>(base: T, stored: unknown): T {
  if (!isRec(stored)) return base;
  const out: Rec = { ...stored };
  for (const [k, v] of Object.entries(base)) {
    if (isRec(v)) out[k] = mergeSection(v as object, stored[k]);
    else if (!(k in stored) || typeof stored[k] !== typeof v) out[k] = v;
  }
  return out as T;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
const oneOf = (v: unknown, list: readonly unknown[]): boolean => list.includes(v);

/** `field` of `section` when `ok` accepts it, else the default of that field (one bad field never resets the rest). */
function checked<T extends object>(
  section: T,
  defaults: T,
  rules: { [K in keyof T]?: (v: unknown) => boolean },
): T {
  const out: Rec = { ...(section as unknown as Rec) };
  for (const [key, rule] of Object.entries(rules) as [string, (v: unknown) => boolean][]) {
    if (!rule(out[key])) out[key] = (defaults as unknown as Rec)[key];
  }
  return out as unknown as T;
}

/** `render`: enum and range checks (41 §23.1): `tier`, the 0|1|2 and 0..5 keys, `dprCap` in [1, 3], `msaa` 0|4, `anisotropy` 1|4, `gamma` > 0, `contrast` >= 0, `bright` an integer. */
export function normalizeRender(
  r: RenderOptions,
  d: RenderOptions = defaultOptions().render,
): RenderOptions {
  const tri = (v: unknown): boolean => oneOf(v, [0, 1, 2]);
  return checked(r, d, {
    tier: (v) => oneOf(v, ['low', 'medium', 'high', 'custom']),
    textureQuality: tri,
    terrainView: tri,
    objectDetail: tri,
    objectDistant: tri,
    shadow: tri,
    sfxLevel: (v) => isInt(v) && v >= 0 && v <= 5,
    gamma: (v) => isNum(v) && v > 0,
    bright: isInt,
    contrast: (v) => isNum(v) && v >= 0,
    dprCap: (v) => isNum(v) && v >= 1 && v <= 3,
    msaa: (v) => oneOf(v, [0, 4]),
    anisotropy: (v) => oneOf(v, [1, 4]),
    vramBudgetMb: (v) => isNum(v) && v > 0,
  });
}

/** `ui`: `windowAlpha` 0..255, `uiScale` 0 or 0.6..2.0, `tooltipColorSet` 0..2, `buffStatusMode` 0|1, the chat filters (42 §8.1). */
export function normalizeUi(u: UiOptionsV1, d: UiOptionsV1 = defaultOptions().ui): UiOptionsV1 {
  return checked(u, d, {
    windowAlpha: (v) => isInt(v) && v >= 0 && v <= 255,
    uiScale: (v) => isNum(v) && (v === 0 || (v >= 0.6 && v <= 2.0)),
    tooltipColorSet: (v) => oneOf(v, [0, 1, 2]),
    buffStatusMode: (v) => oneOf(v, [0, 1]),
    chatFilters: (v) => Array.isArray(v) && v.every(isInt),
    chatFilterEtc: isInt,
  });
}

/** `input`: `mouseSpeed` is forced to 1 (`HwOption.cpp:1109-1121`); the rest are booleans (checked by the merge). */
export function normalizeInput(i: InputOptionsV1): InputOptionsV1 {
  return { ...i, mouseSpeed: 1 };
}

/** `game`: `petFilter` a non-negative integer; the privacy flags are booleans (checked by the merge). */
export function normalizeGame(
  g: GameOptionsV1,
  d: GameOptionsV1 = defaultOptions().game,
): GameOptionsV1 {
  return checked(g, d, { petFilter: (v) => isInt(v) && v >= 0 });
}

/** What a loaded state is forced to (the original's forced options, PL-128), the section defaults and the normalisers. */
export function forceOptions(state: OptionsV1): OptionsV1 {
  const d = defaultOptions();
  const merged = mergeSection(d, state);
  return {
    ...merged,
    v: 1,
    render: normalizeRender(merged.render, d.render),
    ui: normalizeUi(merged.ui, d.ui),
    input: normalizeInput(merged.input),
    audio: normalizeAudioOptions(merged.audio as unknown as Rec),
    game: normalizeGame(merged.game, d.game),
  };
}
