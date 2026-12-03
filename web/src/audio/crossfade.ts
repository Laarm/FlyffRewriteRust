// `ChannelGain` (Plan/44 §11.8, WP-AUDIO-14): the gain of ONE music channel with its own ramp plan. The cross-fade of the
// `MusicPlayer` moves two channels in opposite directions; to cancel or chain a ramp the player needs the value a channel has
// RIGHT NOW, and `AudioParam.value` is not a stable thing to read in the middle of an automation (a browser may answer the value
// of the last block, a fake the target). So every change goes through this wrapper, which remembers the plan it scheduled and
// answers `valueAt(now)` by linear interpolation of it.
//
// The ramps are LINEAR (§11.8; no equal-power curve). The wrapper never reads `param.value`.

import type { AudioParamLike } from './engine';

/** One scheduled linear ramp: `from` at `start` to `to` at `end` (context seconds). */
interface Plan {
  readonly from: number;
  readonly to: number;
  readonly start: number;
  readonly end: number;
}

export class ChannelGain {
  readonly #param: AudioParamLike;
  /** The settled value when no ramp is planned. */
  #value: number;
  #plan: Plan | null = null;

  constructor(param: AudioParamLike, initial = 1) {
    this.#param = param;
    this.#value = initial;
  }

  /** Jumps to `v` at once and forgets every scheduled change (`cancelScheduledValues`, `value = v`). */
  set(v: number, now: number): void {
    this.#param.cancelScheduledValues(now);
    this.#param.value = v;
    this.#value = v;
    this.#plan = null;
  }

  /**
   * Ramps linearly to `to` over `seconds`, starting from the value the channel has at `now` (a running ramp is replaced, not
   * restarted from its old end). A length of 0 or less is `set(to)`.
   */
  ramp(to: number, seconds: number, now: number): void {
    if (!(seconds > 0)) {
      this.set(to, now);
      return;
    }
    const from = this.valueAt(now);
    this.#param.cancelScheduledValues(now);
    this.#param.setValueAtTime(from, now);
    this.#param.linearRampToValueAtTime(to, now + seconds);
    this.#plan = { from, to, start: now, end: now + seconds };
    this.#value = from;
  }

  /** The gain at context time `now`: the value of the tracked plan (linear), the settled value without one. */
  valueAt(now: number): number {
    const p = this.#plan;
    if (p === null) return this.#value;
    if (now >= p.end) return p.to;
    if (now <= p.start) return p.from;
    return p.from + ((p.to - p.from) * (now - p.start)) / (p.end - p.start);
  }

  /** The context time the tracked ramp ends; 0 without one. */
  get doneAt(): number {
    return this.#plan?.end ?? 0;
  }
}
