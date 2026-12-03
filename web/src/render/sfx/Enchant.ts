// Weapon enchant and element effects (Plan/41 section 18.4, WP-REND-32; `CMover::SetRenderPartsEffect` MoverRender.cpp:23-160, the `RenderEffect` dispatch
// ModelObject.cpp:1262-1480 and `MoverRender.cpp:940-1030`, `CModelObject::CreateParticle` :1848-2130, `CPartsFire` ModelGlobal.cpp:347-495, `RenderItemElec_Adv`
// :2137-2230, `CPartsBeam` ModelGlobal.cpp:708-922). The port of the build at `__VER 15` with `__CSC_ENCHANT_EFFECT_2`, `__Y_ADV_ENCHANT_EFFECT` and
// `__EXT_ENCHANT` on.
//
//   selection   `slotEffect` (SetRenderPartsEffect): the item's `sfx_elemental` (forced element, XE level 5; ELEC level 0) or `-1` = "from the item option":
//               the XE level is the UPGRADE `option & 0xFF`, the kind is the option's element byte (0 = GEN), `refer_stat1` ULTIMATE selects the `_AL` family.
//               `selectEnchant` is the per-hand dispatch of `RenderEffect` (the yo-yo rules, shield-first `dwItemKind3`)
//   fire        `EnchantHand` (CPartsFire, 28 + 16 slots): every tick the per-mover counter walks the blade (`counter / effectCount(sfxLevel)`); on the ticks with
//               `(tick & 3) === 0` the main effect (only with `upgrade > 0`, scale `scaleBand(t) * level_scale[AL][upgrade - 1]`) and the second effect
//               (`XI_NAT_{FIRE,WATER,WIND,EARTH}01 + levelMap(elementLevel)` for `0.1 < t < 0.93`) are created at the blade point, local to the weapon
//   beams       `BeamRing` (CPartsBeam, 32 segments): ELEC / ELEC_AL with `levelMap(elementLevel)` in 1..5 add four jittered segments per tick and blade line
//
// Everything runs in the 60 Hz tick (X8, PL-134: the original ran it per rendered frame). The fire instances are ordinary effects (`SfxSystem.createProjectile`)
// that follow the blade every frame; the beams are drawn by `PartsFx` (pass `partsFx`).

import { Matrix4 } from 'three';
import {
  ELEMENTAL_EARTH,
  ELEMENTAL_ELEC,
  ELEMENTAL_FIRE,
  ELEMENTAL_WATER,
  ELEMENTAL_WIND,
  _EARTH,
  _ELECTRICITY,
  _FIRE,
  _WATER,
  _WIND,
} from '../../gen/defs/attribute';
import { IK3_YOYO, WEAPON_GENERAL, WEAPON_ULTIMATE } from '../../gen/defs/itemkind';
import { PARTS_LWEAPON, PARTS_RWEAPON, PARTS_SHIELD } from '../../gen/defs/neuz';
import {
  XI_NAT_EARTH01,
  XI_NAT_EARTH01_ADV,
  XI_NAT_EARTH01_ADV_AL,
  XI_NAT_ELEC01_ADV,
  XI_NAT_ELEC01_ADV_AL,
  XI_NAT_FIRE01,
  XI_NAT_FIRE01_ADV,
  XI_NAT_FIRE01_ADV_AL,
  XI_NAT_NONE01_ADV,
  XI_NAT_WATER01,
  XI_NAT_WATER01_ADV,
  XI_NAT_WATER01_ADV_AL,
  XI_NAT_WIND01,
  XI_NAT_WIND01_ADV,
  XI_NAT_WIND01_ADV_AL,
} from '../../gen/defs/obj';
import type { SfxHandle } from '../fx';
import type { AttachPoint } from '../movers/attachments';
import type { PartElement } from '../movers/partRules';
import { laserCorners } from './laser';
import type { PartsFx } from './PartsFx';
import type { ProjectileSfx } from './SfxSystem';
import type { PartsWorld } from './worldQuery';

const f32 = Math.fround;

/** `NULL_ID`. */
export const NULL_ID = 0xffff_ffff;
/** `MAX_PARTS_FIRE` / `MAX_PARTS_FIRE_2`: the slots of the two effect lists of a hand. */
export const MAX_PARTS_FIRE = 28;
export const MAX_PARTS_FIRE_2 = 16;
/** `MAX_BEAM`. */
export const MAX_BEAM = 32;
/** `m_pElecTexture[level * 3 + roll]` is the file `etc_elec{index + 1}.tga`. */
export const ELEC_TEXTURE_DIR = 'model/texture/';
/** Draw `m_nMax` more segments per generation. */
export const BEAM_SEGMENTS_PER_GENERATION = 4;

type V3 = [number, number, number];
type Pt = readonly [number, number, number];

// ---- the data -------------------------------------------------------------------------------------------------------------------

/** The enchant tables of `propEnchant.inc` (`bundle('item-ext').enchant`). */
export interface EnchantTables {
  /** `NORMAL`, `AL`, `NONE` (`prj.m_nEnchantLimitLevel`). */
  readonly limitLevel: readonly number[];
  /** `NORMAL_SCAL` and `ALL_SCAL`: ten scales each (`prj.m_fEnchantLevelScal`). */
  readonly levelScale: readonly (readonly number[])[];
}

/** The bundle shape (`EnchantDef`) as the tables. */
export function tablesOf(
  def: { limit_level: number[]; level_scale: number[][] } | undefined,
): EnchantTables | undefined {
  return def ? { limitLevel: def.limit_level, levelScale: def.level_scale } : undefined;
}

/** What the selection needs of an item (`ItemProp`). */
export interface EnchantItemProp {
  /** `dwSfxElemental` (`ELEMENTAL_*`, `NULL_ID` = from the option). */
  readonly sfxElemental: number;
  /** `dwReferStat1` (`WEAPON_*`). */
  readonly referStat1: number;
  /** `dwItemKind3` (`IK3_*`). */
  readonly kind3: number;
}

export type EnchantKind = 'fire' | 'water' | 'wind' | 'earth' | 'elec' | 'gen';

/** The effect of a slot (`m_nEffect`: the type bits and the level in the top byte). */
export interface SlotEffect {
  readonly kind: EnchantKind;
  /** The `_AL` family (`WEAPON_ULTIMATE`). */
  readonly al: boolean;
  /** `m_nEffect >> 24`: 5 / 0 for a forced element, else the upgrade level. */
  readonly level: number;
}

// ---- pure rules ---------------------------------------------------------------------------------------------------------------

/** `CreateParticle`: element level 10 and above -> effect level 5, 9 -> 4, 8 -> 3, 7 -> 2, 4..6 -> 1, else 0 (`nEffLevel_2`). */
export function levelMap(n: number): number {
  if (n >= 10) return 5;
  if (n === 9) return 4;
  if (n === 8) return 3;
  if (n === 7) return 2;
  if (n >= 4) return 1;
  return 0;
}

/** `nEffCount` by `g_Option.m_nSfxLevel` (`MAX_PARTS_FIRE` 28): 1 -> 9, 2 -> 14, 3 -> 18, 4 -> 20, 5 -> 28; below 1 nothing. */
export function effectCount(sfxLevel: number): number {
  const n = Math.min(5, Math.trunc(sfxLevel));
  if (n <= 0) return 0;
  return (
    [0, Math.floor(28 / 3), Math.floor(28 / 2), Math.floor(28 / 3) * 2, Math.floor(28 / 5) * 4, 28][
      n
    ] ?? 0
  );
}

/** The size of the second list (`MAX_PARTS_FIRE_2` 16): 5, 8, 10, 12, 16. */
export function effectCount2(sfxLevel: number): number {
  const n = Math.min(5, Math.trunc(sfxLevel));
  if (n <= 0) return 0;
  return (
    [0, Math.floor(16 / 3), Math.floor(16 / 2), Math.floor(16 / 3) * 2, Math.floor(16 / 5) * 4, 16][
      n
    ] ?? 0
  );
}

/**
 * The size band of the fire at the point `t` of the blade (floats, the conditions are applied in this order): 0.5; outside 0.4..0.6 -> 1.1; outside 0.25..0.75
 * -> 0.85; outside 0.1..0.9 -> 0.6; strictly between 0.4 and 0.6 -> 1.2.
 */
export function scaleBand(t: number): number {
  const f = f32(t);
  let s = f32(0.5);
  if (f < f32(0.4) || f > f32(0.6)) s = f32(1.1);
  if (f < f32(0.25) || f > f32(0.75)) s = f32(0.85);
  if (f < f32(0.1) || f > f32(0.9)) s = f32(0.6);
  if (f > f32(0.4) && f < f32(0.6)) s = f32(1.2);
  return s;
}

const isNullId = (v: number): boolean => v >>> 0 === NULL_ID;

/**
 * `SetRenderPartsEffect` for one slot: the effect the item in it shows, `null` for none. `option` is the item's `GetAttrOption` word
 * (`upgrade | element << 16 | element_level << 24`).
 */
export function slotEffect(
  prop: Pick<EnchantItemProp, 'sfxElemental' | 'referStat1'> | undefined,
  option: number,
  tables: EnchantTables,
): SlotEffect | null {
  if (!prop) return null;
  // the forced elements (`ELEMENTAL_*`, a different numbering from the option's element byte)
  switch (prop.sfxElemental) {
    case ELEMENTAL_FIRE:
      return { kind: 'fire', al: false, level: 5 };
    case ELEMENTAL_ELEC:
      return { kind: 'elec', al: false, level: 0 };
    case ELEMENTAL_WATER:
      return { kind: 'water', al: false, level: 5 };
    case ELEMENTAL_WIND:
      return { kind: 'wind', al: false, level: 5 };
    case ELEMENTAL_EARTH:
      return { kind: 'earth', al: false, level: 5 };
    default:
      break;
  }
  if (!isNullId(prop.sfxElemental)) return null; // LASER, DARK, the ANGEL values select nothing
  const element = (option >>> 16) & 0xff;
  let attrLevel = (option >>> 24) & 0xff;
  const upgrade = option & 0xff;
  if (attrLevel > 10) attrLevel = 10; // __EXT_ENCHANT
  let al = false;
  if (prop.referStat1 === WEAPON_ULTIMATE) {
    if ((tables.limitLevel[1] ?? 0) > attrLevel) return null;
    al = true;
  } else if (prop.referStat1 === WEAPON_GENERAL || prop.referStat1 === 1 /* WEAPON_UNIQUE */) {
    if ((tables.limitLevel[0] ?? 0) > attrLevel) return null;
  }
  // `__CSC_ENCHANT_EFFECT_2`: no `nEffLevel >= 1` requirement; the level of the effect is the upgrade
  switch (element) {
    case 0:
      return { kind: 'gen', al, level: upgrade };
    case _FIRE:
      return { kind: 'fire', al, level: upgrade };
    case _ELECTRICITY:
      return { kind: 'elec', al, level: upgrade };
    case _WATER:
      return { kind: 'water', al, level: upgrade };
    case _WIND:
      return { kind: 'wind', al, level: upgrade };
    case _EARTH:
      return { kind: 'earth', al, level: upgrade };
    default:
      return null;
  }
}

/** The element level of an option word as `RenderEffect` receives it (`nLO` / `nRO`, clamped at 10 like `CreateParticle`). */
export function elementLevelOf(option: number): number {
  return Math.min(10, (option >>> 24) & 0xff);
}

/** What the dispatch knows of one weapon slot. */
export interface HandSource {
  /** `absent`: no element (or not resident); `hidden`: `XE_HIDE`; `visible`. */
  readonly state: 'absent' | 'hidden' | 'visible';
  /** The result of {@link slotEffect} for the item in the slot. */
  readonly effect: SlotEffect | null;
  /** {@link elementLevelOf} the option of the slot's item. */
  readonly elementLevel: number;
}

/** The effect one blade shows (the output of {@link selectEnchant}). */
export interface HandDispatch {
  /** The blade it is drawn on: 0 = `PARTS_RWEAPON`, 1 = `PARTS_LWEAPON`. */
  readonly hand: 0 | 1;
  readonly effect: SlotEffect;
  /** `nLevel2`: the element level that sizes the effect (the right hand's for a yo-yo). */
  readonly level2: number;
}

/**
 * The per-hand dispatch of `RenderEffect`: the right hand uses its own effect and element level; the left hand its own, EXCEPT for a yo-yo (`kind3`), where it takes
 * the right hand's (both visible -> the right's info; right visible, left hidden -> nothing; right hidden, left visible -> the right's info drawn on the left
 * blade). Nothing at all without `sfxLevel > 0`.
 */
export function selectEnchant(
  right: HandSource,
  left: HandSource,
  kind3: number,
  sfxLevel: number,
): HandDispatch[] {
  const out: HandDispatch[] = [];
  if (sfxLevel <= 0) return out;
  if (right.state === 'visible' && right.effect) {
    out.push({ hand: 0, effect: right.effect, level2: right.elementLevel });
  }
  if (kind3 !== IK3_YOYO) {
    if (left.state === 'visible' && left.effect) {
      out.push({ hand: 1, effect: left.effect, level2: left.elementLevel });
    }
    return out;
  }
  // a yo-yo: the right element carries the information
  const r = right.state;
  const l = left.state;
  let use: HandSource | null = null;
  if (r === 'visible' && l === 'visible') use = right;
  else if (r === 'hidden' && l === 'visible') use = right; // `bYoYoAttakLEquip`: the hidden right element still lends its info
  if (use?.effect) out.push({ hand: 1, effect: use.effect, level2: right.elementLevel });
  return out;
}

/** `dwItemKind3` handed to `RenderEffect`: the shield's when a shield is worn (`MoverRender.cpp:960-1000`), else the right weapon's, else `NULL_ID`. */
export function holderKind3(
  equip: ReadonlyMap<number, { itemId: number }> | undefined,
  propOf: (itemId: number) => Pick<EnchantItemProp, 'kind3'> | undefined,
): number {
  const shield = equip?.get(PARTS_SHIELD);
  if (shield) {
    const p = propOf(shield.itemId);
    if (p) return p.kind3;
  }
  const right = equip?.get(PARTS_RWEAPON);
  if (right) {
    const p = propOf(right.itemId);
    if (p) return p.kind3;
  }
  return NULL_ID;
}

/** The first-list effect id of a kind (`dwSfx` before `+ (nLevel2 - 1)`). */
export function mainEffectBase(kind: EnchantKind, al: boolean): number {
  switch (kind) {
    case 'fire':
      return al ? XI_NAT_FIRE01_ADV_AL : XI_NAT_FIRE01_ADV;
    case 'elec':
      return al ? XI_NAT_ELEC01_ADV_AL : XI_NAT_ELEC01_ADV;
    case 'water':
      return al ? XI_NAT_WATER01_ADV_AL : XI_NAT_WATER01_ADV;
    case 'wind':
      return al ? XI_NAT_WIND01_ADV_AL : XI_NAT_WIND01_ADV;
    case 'earth':
      return al ? XI_NAT_EARTH01_ADV_AL : XI_NAT_EARTH01_ADV;
    case 'gen':
      return XI_NAT_NONE01_ADV;
  }
}

/** The second-list effect id base (`dwSfx_2` before `+ nEffLevel_2`); `undefined` for ELEC and GEN. */
export function secondEffectBase(kind: EnchantKind): number | undefined {
  switch (kind) {
    case 'fire':
      return XI_NAT_FIRE01;
    case 'water':
      return XI_NAT_WATER01;
    case 'wind':
      return XI_NAT_WIND01;
    case 'earth':
      return XI_NAT_EARTH01;
    case 'elec':
    case 'gen':
      return undefined;
  }
}

/** A hand that survived the early outs of `CreateParticle`. */
export interface HandPlan {
  readonly hand: 0 | 1;
  readonly kind: EnchantKind;
  readonly al: boolean;
  /** `nLevel`: the XE level (the upgrade for an option-driven effect). */
  readonly level: number;
  /** `nLevel2` after the clamp at 10. */
  readonly level2: number;
  /** `nEffLevel_2` = {@link levelMap}(level2). */
  readonly eff2: number;
}

/**
 * The early outs of `CreateParticle`: a non-`_AL` effect (GEN, FIRE, ELEC, WATER, WIND, EARTH) with `nEffLevel_2 == 0 && nLevel < 6` shows nothing; the `_AL` types
 * are never cut by this rule.
 */
export function planHand(d: HandDispatch): HandPlan | null {
  const level2 = Math.min(10, Math.max(0, d.level2));
  const eff2 = levelMap(level2);
  if (!d.effect.al && eff2 === 0 && d.effect.level < 6) return null;
  return {
    hand: d.hand,
    kind: d.effect.kind,
    al: d.effect.al,
    level: d.effect.level,
    level2,
    eff2,
  };
}

/** The key that tells whether the hand's effect TYPE changed (`m_pPartsEffect->m_nType != nType` deletes the `CPartsFire`). */
export function typeKey(p: Pick<HandPlan, 'kind' | 'al'>): string {
  return `${p.kind}${p.al ? '_al' : ''}`;
}

/** One effect to create at a blade point. */
export interface SpawnRequest {
  readonly xi: number;
  /** The absolute scale of the main effect; `undefined` = the `sfx-table` row's. */
  readonly scale?: number;
}

/**
 * The creations of one spawn tick at the blade parameter `t` (`counter / nEffCount`, floats): the MAIN effect only with `level > 0` (id by kind + `max(1, level2) - 1`,
 * scale `band * level_scale[AL][level - 1]`; a zero scale draws nothing and is not made) and the SECOND effect for fire, water, wind and earth with
 * `eff2 > 0` and `0.1 < t < 0.93`.
 */
export function planSpawn(
  plan: HandPlan,
  t: number,
  tables: EnchantTables,
): { main: SpawnRequest | null; second: SpawnRequest | null } {
  const f = f32(t);
  let main: SpawnRequest | null = null;
  if (plan.level > 0) {
    const row = tables.levelScale[plan.al ? 1 : 0];
    const level = Math.min(10, plan.level);
    const scale = f32(scaleBand(f) * f32(row?.[level - 1] ?? 0));
    if (scale > 0) {
      main = { xi: mainEffectBase(plan.kind, plan.al) + (Math.max(1, plan.level2) - 1), scale };
    }
  }
  let second: SpawnRequest | null = null;
  const base = secondEffectBase(plan.kind);
  if (base !== undefined && plan.eff2 > 0 && f > f32(0.1) && f < f32(0.93)) {
    second = { xi: base + plan.eff2 };
  }
  return { main, second };
}

// ---- the fire slots ---------------------------------------------------------------------------------------------------------------

/** One live effect of a hand: its handle and the blade point it follows (local to the weapon, three.js). */
interface Slot {
  handle: SfxHandle;
  readonly point: V3;
}

/** What the fire needs of the effect system. */
export interface FireHost {
  create(xi: number, o: ProjectileSfx): SfxHandle;
  /** The effect still exists. */
  alive(handle: SfxHandle): boolean;
  remove(handle: SfxHandle): void;
  /** Moves a driven effect (LH world position). */
  place(handle: SfxHandle, pos: Pt): void;
}

/** `CPartsFire` of one hand: two lists of effects that follow the blade. */
export class EnchantHand {
  /** The effect type the slots belong to (`typeKey`), `null` while the hand shows nothing. */
  type: string | null = null;
  readonly main: (Slot | null)[] = new Array<Slot | null>(MAX_PARTS_FIRE).fill(null);
  readonly second: (Slot | null)[] = new Array<Slot | null>(MAX_PARTS_FIRE_2).fill(null);
  /** The attachment the blade hangs on. */
  mount: AttachPoint | null = null;
  /** Effects created over the life of the hand. */
  spawned = 0;

  /** Declares the type of the hand's effect: another type (or `null`) deletes the slots (the C++ deletes the `CPartsFire`). */
  setType(type: string | null, host: FireHost): void {
    if (this.type === type) return;
    this.clear(host);
    this.type = type;
  }

  /** Deletes every slot. */
  clear(host: FireHost): void {
    for (const list of [this.main, this.second]) {
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (s) host.remove(s.handle);
        list[i] = null;
      }
    }
  }

  private spawnInto(
    list: (Slot | null)[],
    room: number,
    xi: number,
    scale: number | undefined,
    point: Pt,
    host: FireHost,
  ): boolean {
    for (let i = 0; i < Math.min(room, list.length); i++) {
      const s = list[i];
      if (s && host.alive(s.handle)) continue;
      const handle = host.create(xi, {
        pos: [0, 0, 0],
        rot3: null,
        yaw: 0,
        ...(scale !== undefined ? { scale } : {}),
        once: true,
        cls: 'normal',
      });
      list[i] = { handle, point: [point[0], point[1], point[2]] };
      this.spawned++;
      return true;
    }
    return false; // a full list drops the spawn
  }

  /** `CPartsFire::Create` (first list), among the first `room` slots. */
  spawnMain(xi: number, scale: number, point: Pt, room: number, host: FireHost): boolean {
    return this.spawnInto(this.main, room, xi, scale, point, host);
  }

  /** `CPartsFire::Create` (second list). */
  spawnSecond(xi: number, point: Pt, room: number, host: FireHost): boolean {
    return this.spawnInto(this.second, room, xi, undefined, point, host);
  }

  /** The live slots (frees the finished ones). */
  forEachLive(host: FireHost, fn: (handle: SfxHandle, point: Pt) => void): void {
    for (const list of [this.main, this.second]) {
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (!s) continue;
        if (!host.alive(s.handle)) {
          list[i] = null;
          continue;
        }
        fn(s.handle, s.point);
      }
    }
  }

  get live(): number {
    let n = 0;
    for (const list of [this.main, this.second]) for (const s of list) if (s) n++;
    return n;
  }
}

// ---- the lightning ring -------------------------------------------------------------------------------------------------------------

/** `CPartsBeam`: a ring of 32 segments in the LEFT-HANDED local space of the weapon. */
export class BeamRing {
  readonly start = new Float64Array(MAX_BEAM * 3);
  readonly end = new Float64Array(MAX_BEAM * 3);
  /** `m_vCenter`: a slot whose `x` is 0 is empty. */
  readonly center = new Float64Array(MAX_BEAM * 3);
  readonly size = new Float64Array(MAX_BEAM);
  readonly level = new Int32Array(MAX_BEAM);
  /** `xRandom(3)` of the texture, re-rolled every tick. */
  readonly roll = new Int32Array(MAX_BEAM);
  /** `m_nMax`: the next slot. */
  max = 0;
  generations = 0;

  /** `CPartsBeam::Create(v1, v2, fSize, nLevel)`. */
  create(v1: Pt, v2: Pt, size: number, level: number): void {
    if (this.max >= MAX_BEAM) this.max = 0;
    const i = this.max;
    for (let k = 0; k < 3; k++) {
      this.start[i * 3 + k] = v1[k] ?? 0;
      this.end[i * 3 + k] = v2[k] ?? 0;
      this.center[i * 3 + k] = (v1[k] ?? 0) + ((v2[k] ?? 0) - (v1[k] ?? 0)) / 2;
    }
    this.size[i] = size;
    this.level[i] = level;
    this.max++;
  }

  /**
   * `CPartsBeam::Generate`: `size = 0.025 + U(0, 0.1)` and four segments `v1 -> p1 -> p2 -> p3 -> v2` where `p1..p3` lie at 0.25 / 0.5 / 0.75 of the line, each axis
   * jittered by `(2 - U(0, 4)) / 20`. `rnd` yields `[0, 1)`.
   */
  generate(v1: Pt, v2: Pt, level: number, rnd: () => number): void {
    const size = 0.025 + rnd() / 10;
    let prev: Pt = v1;
    for (const f of [0.25, 0.5, 0.75]) {
      const p: V3 = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const a = v1[k] ?? 0;
        const b = v2[k] ?? 0;
        p[k] = a + (b - a) * f + (2 - rnd() * 4) / 20;
      }
      this.create(prev, p, size, level);
      prev = p;
    }
    this.create(prev, v2, size, level);
    this.generations++;
  }

  /** The texture roll of every filled slot (`xRandom(3)` of the draw, here once per tick). */
  reroll(rnd: () => number): void {
    for (let i = 0; i < MAX_BEAM; i++) {
      if ((this.center[i * 3] ?? 0) !== 0) this.roll[i] = Math.min(2, Math.floor(rnd() * 3));
    }
  }

  /** `etc_elec{level * 3 + roll + 1}.tga` of slot `i`. */
  texturePath(i: number): string {
    const n = (this.level[i] ?? 0) * 3 + (this.roll[i] ?? 0) + 1;
    return `${ELEC_TEXTURE_DIR}etc_elec${n < 10 ? '0' : ''}${String(n)}.tga`;
  }

  /** Slots drawn each frame (`x != 0`). */
  get filled(): number {
    let n = 0;
    for (let i = 0; i < MAX_BEAM; i++) if ((this.center[i * 3] ?? 0) !== 0) n++;
    return n;
  }

  /** Writes the quad of slot `i` (`laserCorners` with the original's mixed spaces: the eye and forward are world values, the points local). */
  corners(i: number, eye: Pt, forward: Pt, out: Float64Array): Float64Array {
    const s: Pt = [this.start[i * 3] ?? 0, this.start[i * 3 + 1] ?? 0, this.start[i * 3 + 2] ?? 0];
    const e: Pt = [this.end[i * 3] ?? 0, this.end[i * 3 + 1] ?? 0, this.end[i * 3 + 2] ?? 0];
    return laserCorners(s, e, this.size[i] ?? 0, eye, forward, out);
  }
}

// ---- the per-mover driver ---------------------------------------------------------------------------------------------------------

/** One hand of a tick: its plan and the blade it burns on. */
export interface HandTick {
  readonly plan: HandPlan;
  /** The weapon's force points, three.js model space (2 or 4). */
  readonly force: readonly Pt[];
  readonly mount: AttachPoint;
}

export interface EnchantTickContext {
  readonly tick: number;
  readonly sfxLevel: number;
  readonly tables: EnchantTables;
  readonly host: FireHost;
  readonly rnd: () => number;
}

const lerp3 = (a: Pt, b: Pt, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** `CModelObject`'s enchant state of one mover: the two `CPartsFire`, the shared `m_nEffectCount` and the two `CPartsBeam`. */
export class EnchantFx {
  /** `m_nEffectCount`, shared by both hands. */
  count = 0;
  readonly hands: [EnchantHand, EnchantHand] = [new EnchantHand(), new EnchantHand()];
  readonly rings: [BeamRing | null, BeamRing | null] = [null, null];
  /** The ring has a second blade line (drawn twice per frame). */
  readonly line2: [boolean, boolean] = [false, false];
  beamGenerations = 0;

  /** One 60 Hz tick: `hands[i]` is the plan of hand `i` or `null` (the hand shows nothing: its slots go). */
  tick(hands: readonly [HandTick | null, HandTick | null], c: EnchantTickContext): void {
    const nEff = effectCount(c.sfxLevel);
    const nEff2 = effectCount2(c.sfxLevel);
    for (const i of [0, 1] as const) {
      const hand = this.hands[i];
      const h = hands[i];
      if (!h) {
        hand.setType(null, c.host);
        this.rings[i] = null;
        continue;
      }
      const plan = h.plan;
      hand.setType(typeKey(plan), c.host);
      hand.mount = h.mount;
      const f1 = h.force[0];
      const f2 = h.force[1];
      if (!f1 || !f2) continue;
      const f3 = h.force[2];
      const f4 = h.force[3];
      const second = f3 !== undefined && f4 !== undefined && f3[0] !== 0 && f4[0] !== 0;
      // the counter walks the blade; at the end the call only resets it
      if (this.count < nEff) {
        const t = f32(this.count / nEff);
        this.count++;
        if ((c.tick & 3) === 0) {
          const req = planSpawn(plan, t, c.tables);
          const points: Pt[] = [lerp3(f1, f2, t)];
          if (second) points.push(lerp3(f3, f4, t));
          for (const p of points) {
            if (req.main) hand.spawnMain(req.main.xi, req.main.scale ?? 1, p, nEff, c.host);
            if (req.second) hand.spawnSecond(req.second.xi, p, nEff2, c.host);
          }
        }
      } else {
        this.count = 0;
      }
      // the lightning: ELEC / ELEC_AL with an effect level of 1..5
      if (plan.kind === 'elec') {
        const level = plan.eff2;
        if (level >= 1 && level <= 5) {
          const ring = this.rings[i] ?? new BeamRing();
          this.rings[i] = ring;
          const lh = (p: Pt): V3 => [p[0], p[1], -p[2]];
          ring.generate(lh(f1), lh(f2), level, c.rnd);
          this.line2[i] = second;
          if (second) ring.generate(lh(f3), lh(f4), level, c.rnd);
          ring.reroll(c.rnd);
          this.beamGenerations += second ? 2 : 1;
        } else {
          this.rings[i] = null;
        }
      } else {
        this.rings[i] = null;
      }
    }
  }

  clear(host: FireHost): void {
    for (const h of this.hands) h.setType(null, host);
    this.rings[0] = null;
    this.rings[1] = null;
  }
}

// ---- the manager --------------------------------------------------------------------------------------------------------------------

/** What the manager needs of the game and the renderer. */
export interface EnchantDeps extends FireHost {
  readonly world: () => PartsWorld & { activePos(out: V3): boolean };
  /** The weapon element of a slot with its model's force points (`MoverVisual.weaponPart`); `null` while absent or not resident. */
  weaponPart(id: number, slot: number): { element: PartElement; force: readonly Pt[] } | null;
  /** The item properties the selection reads; `undefined` for an unknown item. */
  itemProp(itemId: number): EnchantItemProp | undefined;
  /** The enchant tables; `undefined` while the bundle is not loaded (no effect yet). */
  tables(): EnchantTables | undefined;
  sfxLevel(): number;
  readonly rnd?: () => number;
}

export interface EnchantStats {
  /** Hands that show an effect now. */
  hands: number;
  /** Live fire instances. */
  instances: number;
  /** Fire effects created so far. */
  spawned: number;
  /** Lightning quads staged in the last frame. */
  beams: number;
  /** Beam generations so far (four segments each). */
  generations: number;
}

const MODE_TRANSPARENT = 0x2;

const _world = new Matrix4();
const _attach = new Matrix4();
const _m = new Matrix4();

/** The enchant effects of the movers in view. */
export class EnchantMng {
  private readonly movers = new Map<number, EnchantFx>();
  readonly stats: EnchantStats = { hands: 0, instances: 0, spawned: 0, beams: 0, generations: 0 };
  private readonly corners = new Float64Array(20);
  private readonly rnd: () => number;
  private readonly at: V3 = [0, 0, 0];
  /** The effects and beam generations of movers that are gone. */
  private goneSpawned = 0;
  private goneGenerations = 0;

  constructor(private readonly deps: EnchantDeps) {
    this.rnd = deps.rnd ?? Math.random;
  }

  /** The enchant state of a mover (tests, probes). */
  fxOf(id: number): EnchantFx | undefined {
    return this.movers.get(id);
  }

  /** The two hands' plans of mover `id` this tick (`SetRenderPartsEffect` + the dispatch + the early outs of `CreateParticle`). */
  private resolve(
    id: number,
    world: PartsWorld,
    tables: EnchantTables,
    sfxLevel: number,
  ): [HandTick | null, HandTick | null] {
    const result: [HandTick | null, HandTick | null] = [null, null];
    if (sfxLevel <= 0 || (world.modeOf(id) & MODE_TRANSPARENT) !== 0) return result;
    const equip = world.equipOf(id);
    const source = (slot: number): HandSource => {
      const part = this.deps.weaponPart(id, slot);
      const entry = equip?.get(slot);
      const option = entry?.option ?? 0;
      const prop = entry ? this.deps.itemProp(entry.itemId) : undefined;
      return {
        state: part === null ? 'absent' : part.element.hidden ? 'hidden' : 'visible',
        effect: slotEffect(prop, option, tables),
        elementLevel: elementLevelOf(option),
      };
    };
    const right = source(PARTS_RWEAPON);
    const left = source(PARTS_LWEAPON);
    const kind3 = holderKind3(equip, (itemId) => this.deps.itemProp(itemId));
    for (const d of selectEnchant(right, left, kind3, sfxLevel)) {
      const part = this.deps.weaponPart(id, d.hand === 0 ? PARTS_RWEAPON : PARTS_LWEAPON);
      const plan = planHand(d);
      if (!part || !plan) continue;
      const f1 = part.force[0];
      const f2 = part.force[1];
      // `m_vForce1.x == 0 || m_vForce2.x == 0` shows nothing
      if (!f1 || !f2 || f1[0] === 0 || f2[0] === 0) continue;
      const mount = part.element.mount;
      if (mount === null || mount === 'wing') continue;
      result[d.hand] = { plan, force: part.force, mount };
    }
    return result;
  }

  /** One 60 Hz tick (`tick` counts the cosmetic ticks: the spawn happens on every fourth). */
  tick(tickNo: number): void {
    const world = this.deps.world();
    const tables = this.deps.tables();
    const sfxLevel = this.deps.sfxLevel();
    // before the own player exists nothing is made (`CObj::GetActiveObj()`)
    if (!tables || !world.activePos(this.at)) {
      this.clearAll();
      return;
    }
    const host: FireHost = this.deps;
    const seen = new Set<number>();
    world.forEachPlayer((id) => {
      seen.add(id);
      let fx = this.movers.get(id);
      const hands = this.resolve(id, world, tables, sfxLevel);
      if (!fx) {
        if (hands[0] === null && hands[1] === null) return;
        fx = new EnchantFx();
        this.movers.set(id, fx);
      }
      fx.tick(hands, { tick: tickNo, sfxLevel, tables, host, rnd: this.rnd });
    });
    // a mover that left the table loses its effects; one that is only out of view keeps them until they end
    for (const [id, fx] of this.movers) {
      if (seen.has(id)) continue;
      if (!world.exists(id)) {
        this.drop(id, fx);
      }
    }
  }

  /** Per frame: the fire instances follow the blades; the lightning quads go to `parts`. */
  update(eye: Pt, forward: Pt, parts: PartsFx): void {
    const world = this.deps.world();
    const host: FireHost = this.deps;
    const st = this.stats;
    st.hands = 0;
    st.instances = 0;
    st.beams = 0;
    st.spawned = this.goneSpawned;
    st.generations = this.goneGenerations;
    for (const [id, fx] of this.movers) {
      st.generations += fx.beamGenerations;
      const drawn = world.isDrawn(id) && world.worldMatrix(id, _world);
      for (const i of [0, 1] as const) {
        const hand = fx.hands[i];
        if (hand.type !== null) st.hands++;
        st.spawned += hand.spawned;
        const mount = hand.mount;
        const placed = drawn && mount !== null && world.attachMatrix(id, mount, _attach);
        if (placed) _m.multiplyMatrices(_world, _attach);
        hand.forEachLive(host, (handle, point) => {
          st.instances++;
          if (!placed) return; // no attachment data this frame: the effect keeps its last placement
          const e = _m.elements;
          const x = point[0];
          const y = point[1];
          const z = point[2];
          this.at[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
          this.at[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
          this.at[2] = -(e[2] * x + e[6] * y + e[10] * z + e[14]);
          host.place(handle, this.at);
        });
        const ring = fx.rings[i];
        if (!ring || !placed) continue;
        // `RenderItemElec_Adv`: `Render` once per blade line, each one drawing the whole ring
        const draws = fx.line2[i] ? 2 : 1;
        for (let d = 0; d < draws; d++) {
          for (let k = 0; k < MAX_BEAM; k++) {
            if ((ring.center[k * 3] ?? 0) === 0) continue;
            parts.addBeam(ring.texturePath(k), _m, ring.corners(k, eye, forward, this.corners));
            st.beams++;
          }
        }
      }
    }
  }

  private drop(id: number, fx: EnchantFx): void {
    this.goneSpawned += fx.hands[0].spawned + fx.hands[1].spawned;
    this.goneGenerations += fx.beamGenerations;
    fx.clear(this.deps);
    this.movers.delete(id);
  }

  private clearAll(): void {
    for (const [id, fx] of [...this.movers]) this.drop(id, fx);
  }

  clear(): void {
    this.clearAll();
  }

  get count(): number {
    return this.movers.size;
  }
}
