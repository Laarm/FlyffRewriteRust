// The world-map overlay (`CWorldMap`, `src:Neuz/WorldMap.cpp`; ref/99 §4.5; Plan/45 §7.7; WP-CFEAT-28): its state (shown, the map number, the
// teleporter mode), the click and hover rules and the `WorldMapView` the overlay layer draws. The geometry is `worldMap.ts`, the data is
// `worlds.world_maps` and the continent polygons; the game state (position, camera, party, viewport) comes in through `WorldMapEnv`.
//
//   open (key M)     `LoadWorldMap`: the map of the continent the player stands in; outside Madrigal or outside every continent the map
//                    number is 100 and the overlay does NOT open, the player gets `TID_GAME_MAPMSG`
//   teleporter       `SetTelMode( TRUE ); LoadWorldMap(); ProcessingTeleporter( npc )`: the whole-world map (map 0), icons at the NPC's
//                    destinations that lie on the shown map; a click on an icon sends `Teleporter{key, index}` and closes the overlay
//   destination      `SetDestinationMode( TRUE ); LoadWorldMap()`: `LoadWorldMap` forces the whole-world map (map 0) and the mode is never refused; the
//                    sprite sits on the destination while it lies on the shown map (WP-CFEAT-42, completed by WP-CFEAT-48)
//   buttons          the nine continent buttons: the first eight select a map (icons are recomputed), the ninth toggles the monster info
//   monster info     the icons of the records of the shown continent map, the tooltip of the one under the pointer (`mapInfo.ts`, WP-CFEAT-48)
//   rainbow markers  while the race runs for this character: the markers of the shown map (`mapInfo.ts`)
//   hover            polled (`pollPointer`, once per loop iteration): the teleporter icon, the button frames and the monster tooltip follow the pointer
//   Esc              closes (the input layer asks `shown()` / `hide()`); a click anywhere else is eaten

import type { MapMonsterDto, RainbowMarkerDto, WorldMapRow } from '../../gen/bundles';
import type { Rect } from '../../ui/layout/geometry';
import type {
  ViewSource,
  WorldMapPorts,
  WorldMapSprite,
  WorldMapView,
} from '../../ui/windows/nav/ports';
import { type ContinentPoly, MAP_NONE, mapNumber } from './continent';
import {
  monsterAt,
  monsterIcons,
  monsterTip,
  RAINBOW_ATLAS,
  rainbowMarkers,
  type MonsterIcon,
  type TipBadge,
  type TipLookups,
  type TipRun,
} from './mapInfo';
import {
  type BoxRect,
  BUTTON_COUNT,
  buttonAt,
  buttonFrame,
  ICON_HOVER_SIZE,
  iconAt,
  mapBox,
  mapButtons,
  teleportIcons,
  type TeleportIcon,
  worldToMap,
} from './worldMap';

/** One party arrow source. */
export interface WorldMapMember {
  readonly name: string;
  readonly x: number;
  readonly z: number;
}

export interface WorldMapEnv {
  readonly maps: () => readonly WorldMapRow[];
  readonly polys: () => readonly ContinentPoly[];
  /** The virtual UI viewport (V of the scaler). */
  readonly viewport: () => { w: number; h: number };
  readonly worldId: () => number;
  /** The own character: position, the heading of the camera in degrees, the name; `null` outside a world. */
  readonly self: () => { x: number; z: number; heading: number; name: string } | null;
  /** The party members except the own character that are online. */
  readonly members: () => readonly WorldMapMember[];
  /** The rect of frame `i` of `texMapButton.inc` and the path of its texture. */
  readonly buttonSprite: (frame: number) => WorldMapSprite | null;
  /** `Teleporter{key, index}`. */
  readonly sendTeleporter: (key: string, index: number) => void;
  /** `PLAYSND( SND_INF_CLICK )`. */
  readonly click?: () => void;
  /** `g_WndMng.PutString( TID_GAME_MAPMSG )`. */
  readonly noMapMessage: () => void;
  readonly now: () => number;
  /** The destination arrow (`m_vDestinationArrow`), `null` for none (destination mode, 45 WP-CFEAT-42; absent = none). */
  readonly destination?: () => { x: number; z: number } | null;
  // ---- the monster information, the rainbow markers and the hover (45 WP-CFEAT-48); every member is optional: a rig without one shows nothing of it ----
  /** `worlds.map_monsters`: the monster records of the seven continent maps. */
  readonly monsters?: () => readonly MapMonsterDto[];
  /** `worlds.rainbow_markers`. */
  readonly rainbowMarkers?: () => readonly RainbowMarkerDto[];
  /** The race runs for this character (`CRainbowRace::m_dwRemainTime > 0`, behind flag 25): the markers show. */
  readonly rainbowActive?: () => boolean;
  /** The cut of sprite `frame` of an atlas of the `ui-atlases` bundle (`theme/texmapmonster_flaris.inc`, `theme/texmaprainbow_npc.inc`); `null` = no picture. */
  readonly atlasSprite?: (atlas: string, frame: number) => WorldMapSprite | null;
  /** The pointer in virtual UI pixels; `null` when it is not over the overlay (outside the canvas, or a window above it holds it). */
  readonly pointer?: () => { x: number; y: number } | null;
  /** Shows the tooltip of the monster under the pointer (`null` ends it). Called on every `pollPointer` while an icon is hit: the implementation de-duplicates. */
  readonly showTip?: (tip: WorldMapTip | null) => void;
  /** The texts and rows the tooltip reads (a rig without it shows icons but no tooltip). */
  readonly lookups?: TipLookups;
}

/** The tooltip of a monster icon: the runs, the owner rect (the drawn icon) and the element icons. */
export interface WorldMapTip {
  readonly runs: TipRun[];
  readonly rect: Rect;
  readonly badges: TipBadge[];
}

/** The view of a closed overlay (one object: the layer renders nothing). */
const CLOSED: WorldMapView = {
  open: false,
  box: { l: 0, t: 0, r: 0, b: 0 },
  rate: 1,
  mapNo: 0,
  texture: null,
  buttons: [],
  arrows: [],
  icons: [],
  teleporter: false,
  hoverIcon: null,
  viewH: 0,
  destination: null,
  monsters: [],
  rainbow: [],
};

interface TeleMode {
  readonly key: string;
  readonly positions: readonly (readonly [number, number])[];
}

export class WorldMapController {
  readonly #env: WorldMapEnv;
  readonly #listeners = new Set<() => void>();
  #open = false;
  #mapNo = 0;
  #tele: TeleMode | null = null;
  /** `m_bDestinationMode`: the quest destination is drawn (45 WP-CFEAT-42). */
  #destMode = false;
  #hover: { x: number; y: number } | null = null;
  /** `m_bShowMonsterInfo`: lives with the controller for the session; the original never resets it and never saves it. */
  #showMonsters = false;
  /** A monster tooltip was handed to `env.showTip` and not yet ended (so that `showTip( null )` goes out once). */
  #tipShown = false;
  /** Which icon it is for (`map:index`). */
  #tipKey = '';
  /** The runs of that tooltip (the probe reads them). */
  #tipRuns: TipRun[] | null = null;
  #view: WorldMapView | null = null;
  #key = '';
  /** What the controller sent / did, for the probe and the tests. */
  readonly log: string[] = [];

  constructor(env: WorldMapEnv) {
    this.#env = env;
  }

  get shown(): boolean {
    return this.#open;
  }
  get mapNo(): number {
    return this.#mapNo;
  }
  get teleporterMode(): boolean {
    return this.#tele !== null;
  }
  get monsterInfo(): boolean {
    return this.#showMonsters;
  }
  get destinationMode(): boolean {
    return this.#destMode;
  }
  /** The runs of the monster tooltip that is shown, `null` for none (the probe, the tests). */
  get tip(): readonly TipRun[] | null {
    return this.#tipRuns;
  }

  // ---- open / close --------------------------------------------------------------------------------------------------------

  /** `CWndMap::Initialize`: the overlay toggles. */
  toggle(): boolean {
    if (this.#open) {
      this.close();
      return false;
    }
    return this.open();
  }

  /** `LoadWorldMap` for the plain map (key M). Returns whether it opened. */
  open(): boolean {
    const self = this.#env.self();
    if (!self) return false;
    const no = mapNumber(this.#env.worldId(), self.x, self.z, this.#env.polys(), this.#env.maps());
    if (no === MAP_NONE) {
      this.#env.noMapMessage();
      this.log.push('nomap');
      return false;
    }
    this.#tele = null;
    this.#destMode = false;
    this.#mapNo = no;
    this.#set(true);
    return true;
  }

  /**
   * `SetDestinationMode( TRUE ); LoadWorldMap(); UpdateDestinationPosition( dest )` (`ProcessQuestDestinationWorldMap`, `WorldMap.cpp:954-961`): `LoadWorldMap` forces
   * `nMap = CONT_NODATA`, the WHOLE-WORLD map, so the mode is never refused (outside Madrigal too); a continent button then recomputes the sprite. Also while the overlay is
   * already open (the map jumps to 0 as `LoadWorldMap` does). The teleporter state is not touched.
   */
  openDestination(): boolean {
    this.#destMode = true;
    this.#mapNo = 0;
    this.#set(true);
    return true;
  }

  /** `SetTelMode( TRUE ); LoadWorldMap(); ProcessingTeleporter( npc )`: the whole world with the NPC's destinations. */
  openTeleporter(key: string, positions: readonly (readonly [number, number])[]): boolean {
    if (positions.length === 0) return false;
    this.#tele = { key, positions };
    this.#mapNo = 0; // `nMap = CONT_NODATA`
    this.#set(true);
    return true;
  }

  /** `DeleteWorldMap`: closes the overlay and ends the teleporter mode. */
  close(): void {
    if (!this.#open && this.#tele === null) return;
    this.#tele = null;
    this.#destMode = false;
    this.#hover = null;
    this.#set(false);
  }

  #set(open: boolean): void {
    this.#open = open;
    this.#key = '';
    this.#notify();
    this.#syncTip();
  }

  // ---- the pointer -----------------------------------------------------------------------------------------------------------

  /** The pointer moved (virtual UI pixels): the hovered icon and button, the monster tooltip. */
  hover(x: number, y: number): void {
    if (!this.#open) return;
    if (this.#setHover({ x, y })) this.#syncTip();
  }

  /** The pointer is not over the overlay any more (outside the canvas, or a window holds it): no hover, no tooltip. */
  clearHover(): void {
    if (this.#hover === null) return;
    this.#setHover(null);
    this.#syncTip();
  }

  /**
   * The hover by polling (`env.pointer`, once per loop iteration while the overlay is shown): follows the pointer, then re-evaluates the monster tooltip. While an icon is hit
   * `env.showTip` is called on EVERY poll (a press that cancelled the tooltip is re-shown by the next one: the implementation de-duplicates), and once with `null` when the hit ends.
   */
  pollPointer(): void {
    if (!this.#open) return;
    const p = this.#env.pointer?.() ?? null;
    this.#setHover(p);
    this.#syncTip(true);
  }

  /**
   * The monster tooltip follows the state: `showTip` for the icon under the pointer (on every poll; on any other change only when the icon is a new one), `showTip( null )` ONCE when the
   * hit ends, the overlay closes, the map changes or the toggle goes off. The hit rect is the DRAWN rect. `view()` never calls it.
   */
  #syncTip(poll = false): void {
    const env = this.#env;
    const hit = this.#monsterHit();
    if (hit && env.lookups && env.showTip) {
      const key = `${String(this.#mapNo)}:${String(hit.icon.index)}`;
      if (!poll && this.#tipShown && key === this.#tipKey) return;
      const tip = monsterTip(hit.entry, env.lookups);
      this.#tipShown = true;
      this.#tipKey = key;
      this.#tipRuns = tip.runs;
      env.showTip({ runs: tip.runs, rect: { ...hit.icon.rect }, badges: tip.badges });
      return;
    }
    if (!this.#tipShown) return;
    this.#tipShown = false;
    this.#tipKey = '';
    this.#tipRuns = null;
    env.showTip?.(null);
  }

  /** The monster icons of the shown continent map while the info is on (none on the whole-world map: FIX, the original draws nothing there but tests the records of the last map loaded). */
  #monsterIcons(): { icons: MonsterIcon[]; dto: MapMonsterDto } | null {
    if (!this.#open || !this.#showMonsters || this.#mapNo <= 0) return null;
    const dto = this.#env.monsters?.().find((m) => m.map === this.#mapNo);
    if (!dto) return null;
    const { box, rate } = this.#box();
    return { icons: monsterIcons(dto.entries, box, rate), dto };
  }

  /** The icon under the pointer and its record. */
  #monsterHit(): { icon: MonsterIcon; entry: MapMonsterDto['entries'][number] } | null {
    const hover = this.#hover;
    const m = hover ? this.#monsterIcons() : null;
    if (!hover || !m) return null;
    const icon = monsterAt(m.icons, hover.x, hover.y);
    const entry = icon ? m.dto.entries[icon.index] : undefined;
    return icon && entry ? { icon, entry } : null;
  }

  /** Stores the pointer and tells the subscribers when it changed. */
  #setHover(p: { x: number; y: number } | null): boolean {
    const prev = this.#hover;
    if (prev === null ? p === null : p !== null && prev.x === p.x && prev.y === p.y) return false;
    this.#hover = p ? { x: p.x, y: p.y } : null;
    this.#notify();
    return true;
  }

  /** `OnLButtonDown` (virtual UI pixels). Returns whether the click did something. */
  click(x: number, y: number): boolean {
    if (!this.#open) return false;
    const vp = this.#env.viewport();
    const tele = this.#tele;
    if (tele) {
      const icon = iconAt(this.#icons(), x, y);
      if (icon) {
        this.#env.click?.();
        this.#env.sendTeleporter(tele.key, icon.index);
        this.log.push(`teleporter:${tele.key}:${String(icon.index)}`);
        this.close();
        return true;
      }
    }
    const b = buttonAt(mapButtons(vp.w, vp.h), x, y);
    if (b) {
      const maps = this.#env.maps();
      if (b.index < Math.min(BUTTON_COUNT - 1, maps.length)) {
        this.#mapNo = b.index;
        this.#notify();
        this.#syncTip();
      } else if (b.index === BUTTON_COUNT - 1) {
        this.#showMonsters = !this.#showMonsters;
        this.#notify();
        this.#syncTip();
      }
      return true;
    }
    return true; // the overlay eats every left click
  }

  // ---- the model ---------------------------------------------------------------------------------------------------------------

  #box(): { box: BoxRect; rate: number } {
    const vp = this.#env.viewport();
    return mapBox(vp.w, vp.h);
  }

  #icons(): TeleportIcon[] {
    const tele = this.#tele;
    if (!tele) return [];
    const { box } = this.#box();
    return teleportIcons(
      tele.positions,
      this.#env.maps(),
      this.#mapNo,
      this.#env.worldId(),
      this.#env.polys(),
      box,
    );
  }

  /** The view for the overlay layer; the same object while nothing it shows changed. */
  view(): WorldMapView {
    if (!this.#open) return CLOSED;
    const vp = this.#env.viewport();
    const { box, rate } = this.#box();
    const maps = this.#env.maps();
    const polys = this.#env.polys();
    const world = this.#env.worldId();
    const icons = this.#icons();
    const hover = this.#hover;
    const hoverIcon = hover ? (iconAt(icons, hover.x, hover.y)?.index ?? null) : null;
    const buttons = mapButtons(vp.w, vp.h).map((b) => {
      const over =
        hover !== null &&
        hover.x >= b.x &&
        hover.x < b.x + b.w &&
        hover.y >= b.y &&
        hover.y < b.y + b.h;
      const frame = buttonFrame(b.index, this.#mapNo, over, this.#showMonsters);
      return {
        rect: { l: b.x, t: b.y, r: b.x + b.w, b: b.y + b.h },
        sprite: this.#env.buttonSprite(frame),
      };
    });
    const arrows: WorldMapView['arrows'][number][] = [];
    const self = this.#env.self();
    if (self) {
      const at = worldToMap(maps, this.#mapNo, world, self.x, self.z, polys, box);
      if (at) arrows.push({ x: at.x, y: at.y, name: self.name, self: true, heading: self.heading });
      for (const m of this.#env.members()) {
        const p = worldToMap(maps, this.#mapNo, world, m.x, m.z, polys, box);
        if (p) arrows.push({ x: p.x, y: p.y, name: m.name, self: false, heading: 0 });
      }
    }
    // destination mode: the sprite (16 x 16) centred on the destination, recomputed whenever the shown map changes
    let destination: { x: number; y: number } | null = null;
    const dest = this.#destMode ? this.#env.destination?.() : null;
    if (dest) {
      const at = worldToMap(maps, this.#mapNo, world, dest.x, dest.z, polys, box);
      if (at) destination = { x: Math.trunc(at.x - 8), y: Math.trunc(at.y - 8) };
    }
    // the monster info: the icons of the shown continent map (alpha 255 for the one under the pointer); the rainbow markers while the race runs
    const monsters: WorldMapView['monsters'] = this.#monsterViews();
    const rainbow =
      this.#env.rainbowActive?.() === true
        ? rainbowMarkers(this.#env.rainbowMarkers?.() ?? [], this.#mapNo, box, rate).map((m) => ({
            frame: m.frame,
            rect: m.rect,
            sprite: this.#env.atlasSprite?.(RAINBOW_ATLAS, m.frame) ?? null,
          }))
        : [];
    const next: WorldMapView = {
      open: this.#open,
      box: { l: box.x, t: box.y, r: box.x + box.w, b: box.y + box.h },
      rate,
      mapNo: this.#mapNo,
      texture: maps.find((m) => m.map === this.#mapNo)?.texture ?? null,
      buttons,
      arrows,
      icons: icons.map((i) => {
        const hot = hoverIcon === i.index;
        const grow = hot ? (ICON_HOVER_SIZE - i.w) / 2 : 0;
        return {
          index: i.index,
          x: i.x - grow,
          y: i.y - grow,
          w: i.w + grow * 2,
          h: i.h + grow * 2,
        };
      }),
      teleporter: this.#tele !== null,
      hoverIcon,
      viewH: vp.h,
      destination,
      monsters,
      rainbow,
    };
    const key = JSON.stringify(next);
    if (key === this.#key && this.#view) return this.#view;
    this.#key = key;
    this.#view = next;
    return next;
  }

  /** The monster icons for the view: the record's sprite, the hot flag of the hit icon. */
  #monsterViews(): NonNullable<WorldMapView['monsters']> {
    const m = this.#monsterIcons();
    if (!m) return [];
    const hot = this.#monsterHit()?.icon.index ?? -1;
    return m.icons.map((i) => {
      const entry = m.dto.entries[i.index];
      return {
        index: i.index,
        rect: i.rect,
        hot: i.index === hot,
        sprite: entry ? (this.#env.atlasSprite?.(m.dto.atlas, entry.frame) ?? null) : null,
      };
    });
  }

  /** The 10 Hz refresh while the overlay is shown (the own arrow and the party arrows move). */
  refresh(): void {
    if (!this.#open) return;
    const before = this.#key;
    this.view();
    if (this.#key !== before) this.#notify();
  }

  #notify(): void {
    for (const fn of [...this.#listeners]) fn();
  }

  /** The ports the UI service takes. */
  ports(): WorldMapPorts {
    const source: ViewSource<WorldMapView> = {
      get: () => this.view(),
      subscribe: (fn) => {
        this.#listeners.add(fn);
        return () => {
          this.#listeners.delete(fn);
        };
      },
    };
    return {
      view: source,
      hover: (x, y) => {
        this.hover(x, y);
      },
      toggle: () => {
        this.toggle();
      },
    };
  }
}
