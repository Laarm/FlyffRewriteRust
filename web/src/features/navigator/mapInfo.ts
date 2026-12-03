// The pure rules of the world-map overlay's monster information and rainbow-race markers (`CMonsterInfoPack::LoadScript`, `CRainbowNPCPack::LoadScript`,
// `CWorldMap::Process` / `RenderWorldMap`, `src:Neuz/WorldMap.cpp:426-533, 851-909, 1503-1807`; Plan/45 §7.7; WP-CFEAT-48). No DOM, no context: the data rows
// (`worlds.map_monsters`, `worlds.rainbow_markers`) and the lookups come in as arguments.
//
//   reference space   the records hold 1280 x 960 coordinates; the loader scales them into the 4:3 map box with integer arithmetic
//                     (`((x * box.w) / 1280) + box.x`), the picture is drawn with `RenderScal( rate, rate )`, `rate = viewH / 1024`
//   monster icons     one per record of the shown continent map; the LAST icon under the pointer wins (it is also the one drawn on top)
//   tooltip           per listed mover `Lv.` (blue) + level (grey-blue) + name (black, the giant red) + newline, an empty line, then the drop line
//   rainbow markers   the whole-world map shows all of them at `total_pos`, a continent map the ones of that continent at `map_pos`
//   race clock        the `hh:mm:ss` of the remaining time in the navigator (`CWndNavigator::OnDraw`)

import type { MapMonsterRow, RainbowMarkerDto } from '../../gen/bundles';
import {
  TID_GAME_DROP_ITEM,
  TID_GAME_DROP_NONE,
  TID_GAME_MONSTER_INFORMATION_LEVEL,
} from '../../gen/defs/text';
import type { Rect } from '../../ui/layout/geometry';
import { type RainbowSlice, racingOf } from '../events/rainbow/state';
import type { BoxRect } from './worldMap';

/** `D3DCOLOR_XRGB( 0, 0, 255 )`: the `Lv.` label. */
export const COLOR_LEVEL_LABEL = 0xff0000ff;
/** `D3DCOLOR_XRGB( 130, 130, 200 )`: the level number. */
export const COLOR_LEVEL = 0xff8282c8;
/** The default colour of `CEditString::AddString` (black). */
export const COLOR_BLACK = 0xff000000;
/** `D3DCOLOR_XRGB( 255, 0, 0 )`: the giant, the last mover of a record. */
export const COLOR_GIANT = 0xffff0000;
/** `D3DCOLOR_XRGB( 46, 112, 169 )`: the name of the drop item. */
export const COLOR_DROP_ITEM = 0xff2e70a9;

/** The atlas of the rainbow-race markers (`texMapRainbow_NPC.inc`, 7 sprites); the monster atlases are named by their `map_monsters` row. */
export const RAINBOW_ATLAS = 'theme/texmaprainbow_npc.inc';

/** The reference space of the monster and marker files (`stMonInfo.m_rectPos` scaling, `WorldMap.cpp:1636-1637`). */
export const REF_W = 1280;
export const REF_H = 960;

/**
 * The loader's scaling of one reference point into the map box: `((x * box.w) / 1280) + box.x`, `((y * box.h) / 960) + box.y` with the truncating
 * integer division of C++ (at 1280 x 960 the identity).
 */
export function refPoint(x: number, y: number, box: BoxRect): { x: number; y: number } {
  return {
    x: Math.trunc((x * box.w) / REF_W) + box.x,
    y: Math.trunc((y * box.h) / REF_H) + box.y,
  };
}

/** The drawn rect of a `size` picture at a scaled point: `RenderScal( rate, rate )`, the size cut by the truncation of the pixel grid. */
function scaledRect(
  at: { x: number; y: number },
  size: readonly [number, number],
  rate: number,
): Rect {
  return {
    l: at.x,
    t: at.y,
    r: at.x + Math.trunc(size[0] * rate),
    b: at.y + Math.trunc(size[1] * rate),
  };
}

/** One monster icon: the index of its record (file order) and the rect it is drawn in (and hit-tested with). */
export interface MonsterIcon {
  readonly index: number;
  readonly rect: Rect;
}

/**
 * The icons of a continent map's records, in file order. `rate = viewH / 1024`, so the 40 x 40 icon of a 1280 x 960 viewport is 37 px
 * (`mapBox`). The hit rect is the DRAWN rect (FIX: the original hit-tests the unscaled size at the scaled point).
 */
export function monsterIcons(
  entries: readonly MapMonsterRow[],
  box: BoxRect,
  rate: number,
): MonsterIcon[] {
  return entries.map((e, index) => ({
    index,
    rect: scaledRect(refPoint(e.pos[0], e.pos[1], box), e.size, rate),
  }));
}

/**
 * The icon under the pointer: the LAST one whose half-open rect holds the point (`Process` loops over all records and every hit overwrites
 * `m_nSelMon` and the tooltip; the last one is also the one drawn on top).
 */
export function monsterAt(icons: readonly MonsterIcon[], x: number, y: number): MonsterIcon | null {
  let hit: MonsterIcon | null = null;
  for (const i of icons) {
    const r = i.rect;
    if (x >= r.l && x < r.r && y >= r.t && y < r.b) hit = i;
  }
  return hit;
}

/** One run of a tooltip: the text and its `0xAARRGGBB` colour. */
export interface TipRun {
  readonly text: string;
  readonly color: number;
}

/** The element icon of a listed monster: `line` is its line in the tooltip, `element` its `eElementType` (1..). */
export interface TipBadge {
  readonly line: number;
  readonly element: number;
}

export interface MonsterTip {
  readonly runs: TipRun[];
  readonly badges: TipBadge[];
}

/** What the tooltip reads of the data: the texts and the mover and item rows (a missing row is `undefined`). */
export interface TipLookups {
  text(tid: number): string;
  mover(
    id: number,
  ): { readonly name: string; readonly level: number; readonly element_type: number } | undefined;
  item(id: number): { readonly name: string } | undefined;
}

/**
 * The tooltip of a record (`CWorldMap::Process`, `WorldMap.cpp:471-526`): for each listed mover whose row exists the four runs `Lv.` / `<level> ` /
 * name / newline (the LAST id of the record, the giant, in red: compared with the record's count, not with the number of rows found), one empty
 * line, then `<TID_GAME_DROP_ITEM> : ` and the item name (or `TID_GAME_DROP_NONE`). An unknown mover is skipped. The texts come from the table, never from
 * literals (the shipped English `TID_GAME_DROP_ITEM` is "Quest Item").
 */
export function monsterTip(entry: MapMonsterRow, lookups: TipLookups): MonsterTip {
  const runs: TipRun[] = [];
  const badges: TipBadge[] = [];
  const level = lookups.text(TID_GAME_MONSTER_INFORMATION_LEVEL);
  const count = entry.movers.length;
  let line = 0;
  entry.movers.forEach((id, j) => {
    const mover = lookups.mover(id);
    if (!mover) return;
    runs.push({ text: level, color: COLOR_LEVEL_LABEL });
    runs.push({ text: `${String(mover.level)} `, color: COLOR_LEVEL });
    runs.push({ text: mover.name, color: j + 1 === count ? COLOR_GIANT : COLOR_BLACK });
    runs.push({ text: '\n', color: COLOR_BLACK });
    // (a row without the column, as hand-built test rows may be, has no element)
    if (typeof mover.element_type === 'number' && mover.element_type !== 0) {
      badges.push({ line, element: mover.element_type });
    }
    line += 1;
  });
  runs.push({ text: '\n', color: COLOR_BLACK });
  runs.push({ text: `${lookups.text(TID_GAME_DROP_ITEM)} : `, color: COLOR_BLACK });
  const item = entry.drop_item !== 0 ? lookups.item(entry.drop_item) : undefined;
  if (item) runs.push({ text: item.name, color: COLOR_DROP_ITEM });
  else runs.push({ text: lookups.text(TID_GAME_DROP_NONE), color: COLOR_BLACK });
  return { runs, badges };
}

/**
 * The gate of the markers and of the race clock: the race runs for this character (`RainbowRaceNowState` set a remain time, `CRainbowRace::m_dwRemainTime > 0`) AND the
 * event 25 is on. The C++ tests the remain time alone, but the client never expires it, so a flag switched off at run time must hide the markers too (the same gate as the
 * race button of the rainbow module). With the shipped `events.rainbow_race = false` the server never sends a remain time and the flag is 0: no marker ever exists.
 */
export function markersShown(rainbow: RainbowSlice, flagOn: boolean): boolean {
  return racingOf(rainbow) && flagOn;
}

/** One rainbow-race marker: the sprite index and the drawn rect. */
export interface RainbowIcon {
  readonly frame: number;
  readonly rect: Rect;
}

/**
 * The markers of the map `mapNo` (`RenderWorldMap`, `WorldMap.cpp:882-906`): the whole-world map (0) shows every marker at its `total_pos`, a continent
 * map only the markers with `map === mapNo` at their `map_pos`. Alpha 255, no tooltip, no hit test.
 */
export function rainbowMarkers(
  markers: readonly RainbowMarkerDto[],
  mapNo: number,
  box: BoxRect,
  rate: number,
): RainbowIcon[] {
  const out: RainbowIcon[] = [];
  for (const m of markers) {
    if (mapNo !== 0 && m.map !== mapNo) continue;
    const p = mapNo === 0 ? m.total_pos : m.map_pos;
    out.push({ frame: m.frame, rect: scaledRect(refPoint(p[0], p[1], box), m.size, rate) });
  }
  return out;
}

const two = (n: number): string => String(n).padStart(2, '0');

/**
 * The `hh:mm:ss` of the remaining race time (`CWndNavigator::OnDraw`, `WndField.cpp:10169-10183`). KEEP: the hours are `CTimeSpan::GetHours()`, the
 * hour of the day part 0..23, so the text wraps at 24 h like the original (a race never runs that long). FIX: the original subtracts two unsigned
 * ticks and prints garbage once the time has passed, because the client never expires `m_dwRemainTime`; here it stops at `00:00:00`.
 */
export function raceClock(endMs: number, now: number): string {
  const total = Math.floor(Math.max(0, endMs - now) / 1000);
  const hours = Math.floor(total / 3600) % 24;
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  return `${two(hours)}:${two(minutes)}:${two(seconds)}`;
}
