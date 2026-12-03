// Continent environments (Plan/41 section 8.6, WP-REND-29; WorldEnvironment.cpp 217-450, SkyBox.cpp 70-95 and 355-580; ref/19 sections
// 11, 19.4): which environment continent the active mover stands in, the 2 s transition of the light, fog and sky when it crosses
// a border, and the weather lock of the continent (`C_weather`).
//
//   pointInPolygon / continentAt   the crossing test of `CWorld::GetInContinent` on (x, z) in float, the first polygon in FILE order wins
//   ContinentEnvironment           the state machine `world | toContinent | inside | toWorld`; `observe` once per drawn frame,
//                                  `tick` per cosmetic step; it hands out the continent light and transition for the
//                                  `EnvironmentTracker` and the sky override for the `SkyFrame`
//
// Departures from the C++ (each is a FIX of an obvious defect; recorded in sky/NOTES.md and as a note under PL-136):
//   * the transition starts from the light of the PREVIOUS FRAME (`StartEV` copied `m_kCurContinent`, which held the light of the last
//     transition frame, hours old after a stretch in the world: the fog jumped), so reversing a transition midway is continuous
//   * the world sky is not faded out for a continent without a sky override (and not faded in again when leaving it); a move from one
//     continent to another cross-fades the old override out instead of popping
//   * the world weather is remembered only when a lock is taken and restored whenever the lock is released (the original kept the
//     rain of Estia_envir for good after Estia_envir -> Estia -> out because `SetWeather` is refused under the first lock)
//   * the polygon counter is reset per polygon (it could not change a result: the counter is only carried after an EVEN count)

import type { ContinentDef } from '../../gen/bundles/types';
import type { RGB } from '../types';
import type { SkyOverride, SkyOverrideLayer } from '../sky/Sky';
import type { ContinentLight, EnvTransition, LightFog, WeatherKind } from './environment';

/** `fCON_DUR = 2` seconds at the 60 Hz cosmetic rate. */
export const CONTINENT_TRANSITION_TICKS = 120;

/** An environment continent in the form the detection and the sky need (`ENVIR_INFO`). */
export interface EnvContinent {
  readonly id: number;
  readonly name: string;
  readonly ambient: RGB;
  readonly diffuse: RGB;
  /** `C_fogstartend`, `null` keeps the world fog. */
  readonly fog: readonly [number, number] | null;
  /** `C_weather`: 0 = none, 2 = rain, 3 = snow, any other non-zero value locks without a particle effect. */
  readonly weather: number;
  /** The VFS path (lower-case) of the sky cylinder override, `null` = none (`C_sky 0 ...`). */
  readonly sky: string | null;
  /** The VFS path of the cloud dome override. */
  readonly cloud: string | null;
  /** The polygon as (x, z), closed by vertex 0, `y` dropped. */
  readonly vertices: readonly (readonly [number, number])[];
}

/** The folder the sky overrides live in. */
const WEATHER_DIR = 'weather/';

function overridePath(entry: readonly [boolean, string] | null): string | null {
  if (entry === null || !entry[0] || entry[1] === '') return null;
  return `${WEATHER_DIR}${entry[1]}`.toLowerCase();
}

/**
 * The environment continents of a world in file order. A block without `ambient` or `diffuse` is dropped with one log line (the
 * original reuses ONE `ENVIR_INFO` for all blocks and would inherit the previous block's values; the real data always has both);
 * `weather: null` counts as 0, a `sky` / `cloud` of `null` as unused.
 */
export function prepareContinents(
  defs: readonly ContinentDef[],
  log?: (message: string) => void,
): EnvContinent[] {
  const out: EnvContinent[] = [];
  for (const d of defs) {
    if (!d.use_envir) continue;
    if (d.ambient === null || d.diffuse === null) {
      log?.(`continent ${d.name}: C_ambient / C_diffuse missing, the environment block is ignored`);
      continue;
    }
    out.push({
      id: d.id,
      name: d.name,
      ambient: [d.ambient[0], d.ambient[1], d.ambient[2]],
      diffuse: [d.diffuse[0], d.diffuse[1], d.diffuse[2]],
      fog: d.fog === null ? null : [d.fog[0], d.fog[1]],
      weather: d.weather ?? 0,
      sky: overridePath(d.sky),
      cloud: overridePath(d.cloud),
      vertices: d.vertices.map((v) => [Math.fround(v[0]), Math.fround(v[2])] as const),
    });
  }
  return out;
}

const f = Math.fround;

/**
 * `CWorld::GetInContinent` for ONE polygon (ref/19 section 11): the crossing test on (x, z) in float, the polygon closed by vertex 0.
 * Fewer than 3 vertices are never inside. The counter is per polygon (FIX; it never changed a result).
 */
export function pointInPolygon(
  x: number,
  z: number,
  vertices: readonly (readonly [number, number])[],
): boolean {
  const n = vertices.length;
  if (n < 3) return false;
  const tx = f(x);
  const tz = f(z);
  let counter = 0;
  let p1 = vertices[0];
  for (let i = 1; i <= n; i++) {
    const p2 = vertices[i % n];
    if (p1 === undefined || p2 === undefined) return false;
    const [x1, z1] = p1;
    const [x2, z2] = p2;
    if (tz > Math.min(z1, z2) && tz <= Math.max(z1, z2) && tx <= Math.max(x1, x2) && z1 !== z2) {
      // `xinters` is a double in the C++, but every operand is a float and the expression is evaluated in float
      const xinters = f(f(f(f(tz - z1) * f(x2 - x1)) / f(z2 - z1)) + x1);
      if (x1 === x2 || tx <= xinters) counter++;
    }
    p1 = p2;
  }
  return counter % 2 === 1;
}

/** The first polygon of `list` (FILE order: Estia_envir wins where it overlaps Estia) that contains (x, z), else `null`. */
export function continentAt(
  list: readonly EnvContinent[],
  x: number,
  z: number,
): EnvContinent | null {
  for (const c of list) if (pointInPolygon(x, z, c.vertices)) return c;
  return null;
}

/** The weather kind of a `C_weather` value (`SetWeather` of an unknown kind: no particle effect, the controller stays locked). */
export function weatherKindOf(weather: number): WeatherKind {
  switch (weather) {
    case 2:
      return 'rain';
    case 3:
      return 'snow';
    default:
      return 'none';
  }
}

/** The part of `SkySystem.weather.controller` the lock sequences use (a fake in the tests). */
export interface WeatherPort {
  readonly kind: WeatherKind;
  /** `m_bLockWeather`. */
  locked: boolean;
  /** `CSkyBox::SetWeather(kind, on)`: refused while locked. */
  setWeather(kind: WeatherKind, on: boolean): void;
}

/** `world`: no continent, `toContinent` / `toWorld`: the 2 s transition after crossing a border, `inside`: settled in a continent. */
export type ContinentPhase = 'world' | 'toContinent' | 'inside' | 'toWorld';

/** What a frame hands to the environment tracker and the sky. */
export interface ContinentFrame {
  /** `EnvironmentTracker.setContinentLight`: light case 1 while the target is a continent. */
  readonly light: (ContinentLight & { readonly id: number }) | null;
  /** `EnvironmentTracker.setTransition`. */
  readonly transition: EnvTransition | null;
  /** `SkyFrame.override`; `undefined` when the world sky is untouched. */
  readonly sky: SkyOverride | undefined;
}

/** The cross-fade weights of a transition at `t`: `grow = trunc(1 + 254 t)` (1, 128, 255) and `degrow = 255 - grow` (SkyBox.cpp). */
export function growOf(t: number): { grow: number; degrow: number } {
  const clamped = Math.min(1, Math.max(0, t));
  const grow = Math.trunc(1 + 254 * clamped);
  return { grow, degrow: 255 - grow };
}

/** The probe row of `render.env()` (the continent part). */
export interface ContinentProbe {
  readonly continent: string | null;
  readonly continentId: number | null;
  readonly phase: ContinentPhase;
  readonly t: number;
  readonly grow: number;
  readonly locked: boolean;
  readonly savedWeather: WeatherKind | null;
  readonly from: LightFog | null;
  readonly count: number;
}

export class ContinentEnvironment {
  private current: EnvContinent | null = null;
  /** The continent left when the running transition began (its sky override fades out). */
  private left: EnvContinent | null = null;
  private phaseValue: ContinentPhase = 'world';
  private ticks = 0;
  private from: LightFog | null = null;
  /** The lock was taken by a continent (and not yet released). */
  private lockedByUs = false;
  private saved: WeatherKind | null = null;

  constructor(
    private readonly list: readonly EnvContinent[],
    private readonly weather: WeatherPort,
  ) {}

  /** `true` when the world has at least one environment continent. */
  get any(): boolean {
    return this.list.length > 0;
  }

  get phase(): ContinentPhase {
    return this.phaseValue;
  }

  /** The continent the active mover stands in (the target of the light), `null` in the world. */
  get continent(): EnvContinent | null {
    return this.current;
  }

  /** The transition progress `t = min(1, ticks / 120)` (0 when no transition runs and 1 when settled inside). */
  get t(): number {
    switch (this.phaseValue) {
      case 'toContinent':
      case 'toWorld':
        return Math.min(1, this.ticks / CONTINENT_TRANSITION_TICKS);
      case 'inside':
        return 1;
      case 'world':
        return 0;
    }
  }

  private get running(): boolean {
    return this.phaseValue === 'toContinent' || this.phaseValue === 'toWorld';
  }

  /** Cosmetic 60 Hz steps (`HookUpdateLight` advanced by `timeGetTime`; the cosmetic backlog of a hidden tab is already dropped). */
  tick(steps: number): void {
    if (!this.running) return;
    this.ticks = Math.min(CONTINENT_TRANSITION_TICKS, this.ticks + Math.max(0, Math.trunc(steps)));
    if (this.ticks >= CONTINENT_TRANSITION_TICKS) this.settle();
  }

  private settle(): void {
    this.phaseValue = this.current ? 'inside' : 'world';
    this.left = null;
    this.from = null;
  }

  /**
   * One drawn frame: tests (x, z) of the active mover against the polygons, starts a transition when the continent changed and
   * returns what the frame needs. `lastLit` is the blended light and fog of the previous frame BEFORE the boosts (the world-case
   * light of this frame at the first frame of a world); `resident` tells whether a sky override texture can be drawn yet.
   */
  observe(
    x: number,
    z: number,
    lastLit: LightFog,
    resident: (path: string) => boolean = () => true,
  ): ContinentFrame {
    const found = continentAt(this.list, x, z);
    if (found !== this.current) this.begin(found, lastLit);
    return this.frame(resident);
  }

  private begin(found: EnvContinent | null, lastLit: LightFog): void {
    // the lock sequences first: a move between two continents releases the old lock before the new one is taken
    if (this.lockedByUs) this.unlockWeather();
    if (found !== null && found.weather !== 0) this.lockWeather(found.weather);
    this.left = this.current;
    this.current = found;
    this.from = lastLit;
    this.ticks = 0;
    this.phaseValue = found ? 'toContinent' : 'toWorld';
  }

  /** `MoveInContinent`: remember the world weather, set the continent's and lock it. */
  private lockWeather(weather: number): void {
    this.saved = this.weather.kind;
    this.weather.locked = false;
    this.weather.setWeather(weatherKindOf(weather), true);
    this.weather.locked = true;
    this.lockedByUs = true;
  }

  /** `MoveOutContinent`: unlock and restore the world weather. */
  private unlockWeather(): void {
    this.weather.locked = false;
    if (this.saved !== null) this.weather.setWeather(this.saved, true);
    this.saved = null;
    this.lockedByUs = false;
  }

  private frame(resident: (path: string) => boolean): ContinentFrame {
    const c = this.current;
    const light = c ? { id: c.id, ambient: c.ambient, diffuse: c.diffuse, fog: c.fog } : null;
    const transition: EnvTransition | null =
      this.running && this.from ? { from: this.from, t: this.t } : null;
    const sky = this.skyFrame(resident);
    return {
      light: this.phaseValue === 'toWorld' ? null : light,
      transition,
      sky,
    };
  }

  private skyFrame(resident: (path: string) => boolean): SkyOverride | undefined {
    const side = this.layer('sky', resident);
    const cloud = this.layer('cloud', resident);
    if (side === null && cloud === null) return undefined;
    const none: SkyOverrideLayer = { entries: [], worldAlpha: 1 };
    return { side: side ?? none, cloud: cloud ?? none };
  }

  /** `HookRenderSky_Side` / `_Cloud` for one layer; `null` leaves the world layer alone. */
  private layer(
    which: 'sky' | 'cloud',
    resident: (path: string) => boolean,
  ): SkyOverrideLayer | null {
    const pick = (c: EnvContinent | null): string | null => {
      const p = c ? c[which] : null;
      return p !== null && resident(p) ? p : null;
    };
    if (this.phaseValue === 'world') return null;
    if (this.phaseValue === 'inside') {
      const dst = pick(this.current);
      return dst === null ? null : { entries: [{ path: dst, alpha: 255 }], worldAlpha: 0 };
    }
    const src = pick(this.left);
    const dst = pick(this.current);
    if (src === null && dst === null) return null;
    const { grow, degrow } = growOf(this.t);
    const entries: { path: string; alpha: number }[] = [];
    if (src !== null) entries.push({ path: src, alpha: degrow });
    if (dst !== null) entries.push({ path: dst, alpha: grow });
    // the world layers: kept when neither side overrides, faded out towards an override, in from one, hidden between two
    const w = src !== null && dst !== null ? 0 : dst !== null ? degrow : grow;
    return { entries, worldAlpha: w / 255 };
  }

  /** The override textures the sky must keep resident and request (the current continent's and the left one's). */
  wanted(): string[] {
    const out: string[] = [];
    for (const c of [this.current, this.left]) {
      if (c === null) continue;
      for (const p of [c.sky, c.cloud]) if (p !== null && !out.includes(p)) out.push(p);
    }
    return out;
  }

  probe(): ContinentProbe {
    const { grow } = growOf(this.t);
    return {
      continent: this.current?.name ?? null,
      continentId: this.current?.id ?? null,
      phase: this.phaseValue,
      t: this.t,
      grow: this.running ? grow : this.phaseValue === 'inside' ? 255 : 0,
      locked: this.weather.locked,
      savedWeather: this.saved,
      from: this.from,
      count: this.list.length,
    };
  }
}
