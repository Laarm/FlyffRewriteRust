// KQ-33, the Vador-set shout (`features.darkvador`, `__DARKVADOR`; Plan/03 §4.2 row 24, Plan/16 §13.8, C16-4). A client rule with no server part.
//
// The original (`CMover::ProcessETC`, `_Common/Mover.cpp:3351-3388`, called at the end of `CMover::Process` on the client, `Mover.cpp:4071`):
// every mover the client processes has its own frame counter `m_nCount` (`Mover.cpp:236`: `xRandom(128)` when the object is made, +1 at the end of
// every `Process`, `Mover.cpp:4081`). On a frame where `(m_nCount & 131071) == 0` (131072 frames: 36 minutes of 60 Hz) a roll `xRandom(100) > 50`
// (49 of 100) decides; then the mover's hat is read (the own character: the equipped item, `GetEquipItem(PARTS_HAT)`; any other mover:
// `m_aEquipInfo[PARTS_HAT].dwId`, which is what `MoverVisualState.equip` holds for both here) and, when it is the Darkvader hat of the SEX OF THAT
// MOVER (`II_ARM_M_CHR_DARKVADER01HAT` for a male mover, `II_ARM_F_CHR_DARKVADER01HAT` for the others),
//
//     sprintf(szFormat, "/s %s", prj.GetText(TID_GAME_FATHER | TID_GAME_MOTHER)); g_DPlay.SendChat(szFormat);
//
// is executed. The line goes out as the LOCAL player's own chat line, whoever wears the hat (a Vador-set wearer in view makes YOU shout when ITS counter
// reaches the mark: the quirk the Plan keeps, KEEP-QUIRK). The text is the string of the texts bundle with its own colour markup
// (`#cff0000ff I am your father!#nc`); the shout is a plain `/s` line, the server decides whether the player may shout (`gameplay.shout_min_level`).
// `__DARKVADOR` is defined in the repack, so the default of the key is `true`; `false` means the code is not compiled: never.
//
// The counter here is advanced by the number of 60 Hz steps a loop iteration stepped (`due` of the tick systems); it is kept per entity RECORD, so a
// mover that leaves and comes back is a new object with a new random start, like the original's new `CMover`. Only the steps that CROSS a multiple of
// 131072 matter, so a call does one comparison per mover, not one per step.

import { II_ARM_F_CHR_DARKVADER01HAT, II_ARM_M_CHR_DARKVADER01HAT } from '../../gen/defs/item';
import { PARTS_HAT } from '../../gen/defs/neuz';
import { TID_GAME_FATHER, TID_GAME_MOTHER } from '../../gen/defs/text';
import type { EntityRecord } from '../../game/entities';

/** `m_nCount & 131071`: the mask of the counter test, so the period is 131072 frames. */
export const DARKVADOR_PERIOD = 131072;
/** `xRandom(128)`: the random start of a mover's counter. */
export const DARKVADOR_START_RANGE = 128;
/** `xRandom(100) > 50`: the roll at the mark passes for 51..99. */
export const DARKVADOR_ROLL_RANGE = 100;
export const DARKVADOR_ROLL_ABOVE = 50;

export interface DarkvadorDeps {
  /** `features.darkvador`. */
  enabled(): boolean;
  /** Every entity record the client processes (live ones); records without a visual state (items, controls) are skipped by the rule. */
  forEachMover(fn: (rec: EntityRecord) => void): void;
  /** The string of a text id (the texts bundle). */
  text(tid: number): string;
  /** `g_DPlay.SendChat(line)` for the own player: the full line, `/s ...`. */
  shout(line: string): void;
  /** `[0, 1)`: `xRandom(n)` is `floor(rnd() * n)`. */
  rnd(): number;
}

interface Counter {
  /** `m_nCount`: the counter value of the next `Process` call. */
  count: number;
}

export class DarkvadorShout {
  readonly #deps: DarkvadorDeps;
  readonly #counters = new WeakMap<EntityRecord, Counter>();
  /** The steps of the running `step` call (a field and a bound visitor, so a frame allocates nothing). */
  #due = 0;

  constructor(deps: DarkvadorDeps) {
    this.#deps = deps;
  }

  /** The counter of a mover (`m_nCount`), `undefined` before the first step saw it. */
  counterOf(rec: EntityRecord): number | undefined {
    return this.#counters.get(rec)?.count;
  }

  /** Forces the counter of a mover (the probe and the tests: "forced frame counter"). */
  setCounter(rec: EntityRecord, count: number): void {
    const c = this.#counters.get(rec);
    if (c) c.count = count;
    else this.#counters.set(rec, { count });
  }

  /** `due` 60 Hz steps of `CMover::Process` for every mover. */
  step(due: number): void {
    if (due <= 0 || !this.#deps.enabled()) return;
    this.#due = due;
    this.#deps.forEachMover(this.#visit);
  }

  /** One mover of a `step` call. */
  readonly #visit = (rec: EntityRecord): void => {
    if (!rec.visual) return;
    const d = this.#deps;
    let c = this.#counters.get(rec);
    if (!c) {
      c = { count: Math.floor(d.rnd() * DARKVADOR_START_RANGE) };
      this.#counters.set(rec, c);
    }
    const first = c.count;
    c.count = first + this.#due;
    // the first multiple of 131072 at or above `first`; it is reached by this call when it is not above the last count `first + due - 1`
    const mark = Math.ceil(first / DARKVADOR_PERIOD) * DARKVADOR_PERIOD;
    if (mark < c.count) this.#atMark(rec);
  };

  /** The body of `if ((m_nCount & 131071) == 0)` in `ProcessETC`. */
  #atMark(rec: EntityRecord): void {
    const d = this.#deps;
    if (Math.floor(d.rnd() * DARKVADOR_ROLL_RANGE) <= DARKVADOR_ROLL_ABOVE) return;
    const v = rec.visual;
    if (!v) return;
    const hat = v.equip.get(PARTS_HAT)?.itemId;
    if (hat === undefined) return;
    // `GetSex() == SEX_MALE`: the sex of the mover that wears the hat picks the hat and the text
    const male = v.sex === 0;
    if (male ? hat !== II_ARM_M_CHR_DARKVADER01HAT : hat !== II_ARM_F_CHR_DARKVADER01HAT) return;
    const text = d.text(male ? TID_GAME_FATHER : TID_GAME_MOTHER);
    if (text === '') return;
    d.shout(`/s ${text}`);
  }
}
