// The UI layout sync machine (Plan/40 §11.4, 42 §17; task ui-options, WP-CLIENT-35): the per-character window-rect record of
// `RegInfoStore` (`flyff.ui.v1.reginfo.<idPlayer>`, "42's layout JSON") is mirrored on the server as `client.ui`, so a window moved in
// browser A appears at the same place after logging in with the same character in browser B.
//
// PURE: the clock, the storage, the sender and the log are injected (`layoutSyncModule.ts` wires them). The rules (spec section E):
//   1. A local write (`onLocalWrite(text)`; the write of `replace()` is not one) marks the record dirty when the text differs from the text
//      last sent or loaded (`saveAll()` rewrites the record at every `hidden` event and window close, mostly with the same text) and arms
//      a 10 s trailing debounce; the send carries the latest text. The mark is persisted (`flyff.ui.v1.sync.<idPlayer>` = `{"dirty":true}`).
//   2. The text is measured in UTF-8 bytes: more than 8000 is NOT sent (the generated limit would `Kick PROTOCOL_ERROR`), logged once per
//      distinct text, the record stays local and dirty stays set.
//   3. `ClientUiSave` is sent only while the screen is `InGame`; a change made while leaving waits for the next world entry of this browser.
//   4. `ClientUiLoad`: a dirty LOCAL record wins (it is sent after the debounce, the load is ignored); otherwise a valid load replaces the
//      local record and, when it arrived with the join (not a re-attach replay), the open windows follow (`applyToOpen`). An invalid or
//      oversized load is ignored and logged.
//   5. The join batch is armed by `WorldReadInfo` and ends with the next `ChatSettingsNtf`: no load in between and a non-empty local record =
//      upload it once, without the 10 s wait, as soon as the screen is `InGame`.
//   6. `onHidden()` (pagehide / hidden): `saveAll()`, then send at once when dirty and `InGame`.
//   7. After a send the dirty mark is cleared (the WebSocket is ordered; there is no ack).

/** `MAX_CLIENT_UI_BYTES` of the server (`flyff-db`). */
export const MAX_LAYOUT_BYTES = 8000;
/** The trailing debounce of a local change. */
export const SYNC_DEBOUNCE_MS = 10_000;
/** The storage key prefix of the dirty mark. */
export const SYNC_KEY_PREFIX = 'flyff.ui.v1.sync.';

export interface LayoutSyncDeps {
  /** The dirty-mark key of the current character (`null` while there is none). */
  syncKey(): string | null;
  readStore(key: string): string | null;
  writeStore(key: string, value: string): void;
  removeStore(key: string): void;
  /** The exact stored record of the current character (`regInfo.readRaw()`). */
  readRaw(): string | null;
  /** Stores a record from the server (`regInfo.replace(text)`, validated); `false` when it was refused. */
  replace(text: string): boolean;
  /** `regInfo.applyToOpen()`. */
  applyToOpen(): void;
  /** `regInfo.saveAll()`. */
  saveAll(): void;
  /** Sends `ClientUiSave{layoutJson}`. */
  send(layoutJson: string): void;
  /** The screen is `InGame`. */
  inGame(): boolean;
  warn(message: string): void;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

export interface LayoutSyncSnapshot {
  state: 'idle' | 'pending' | 'waiting';
  dirty: boolean;
  pending: boolean;
  lastSentBytes: number;
  oversize: number;
  sends: number;
  loads: number;
  ignoredLoads: number;
}

const encoder = new TextEncoder();

/** UTF-8 length of a text. */
export function utf8Bytes(text: string): number {
  return encoder.encode(text).length;
}

export class LayoutSync {
  readonly #d: LayoutSyncDeps;
  /** The text last sent or loaded (what the server holds, as far as this page knows). */
  #lastSynced: string | null = null;
  /** The latest text waiting to be sent. */
  #pending: string | null = null;
  #timer: unknown = null;
  #batchArmed = false;
  #batchLoaded = false;
  /** The batch upload (rule 5) waits for `InGame` and then leaves without the debounce. */
  #uploadOnEntry = false;
  #oversizeTexts = new Set<string>();
  #lastSentBytes = 0;
  #sends = 0;
  #loads = 0;
  #ignored = 0;

  constructor(deps: LayoutSyncDeps) {
    this.#d = deps;
  }

  // ---- the dirty mark ---------------------------------------------------------------------------------------------------

  /** The persisted mark of the current character. */
  isDirty(): boolean {
    const key = this.#d.syncKey();
    if (key === null) return false;
    try {
      const v = this.#d.readStore(key);
      return v !== null && (JSON.parse(v) as { dirty?: unknown }).dirty === true;
    } catch {
      return false;
    }
  }

  #setDirty(on: boolean): void {
    const key = this.#d.syncKey();
    if (key === null) return;
    try {
      if (on) this.#d.writeStore(key, JSON.stringify({ dirty: true }));
      else this.#d.removeStore(key);
    } catch {
      // storage unavailable: the in-memory pending text still carries the change
    }
  }

  // ---- sending -------------------------------------------------------------------------------------------------------------

  #cancelTimer(): void {
    if (this.#timer !== null) {
      this.#d.clearTimer(this.#timer);
      this.#timer = null;
    }
  }

  #arm(): void {
    this.#cancelTimer();
    this.#timer = this.#d.setTimer(() => {
      this.#timer = null;
      this.flush();
    }, SYNC_DEBOUNCE_MS);
  }

  /** Sends the latest text now when it is dirty, the screen is `InGame` and the text fits. Returns whether a message left. */
  flush(): boolean {
    this.#cancelTimer();
    if (!this.#d.inGame()) return false;
    this.#uploadOnEntry = false;
    const text = this.#pending ?? (this.isDirty() ? this.#d.readRaw() : null);
    if (text === null || text === '') return false;
    const bytes = utf8Bytes(text);
    if (bytes > MAX_LAYOUT_BYTES) {
      if (!this.#oversizeTexts.has(text)) {
        if (this.#oversizeTexts.size >= 8) this.#oversizeTexts.clear();
        this.#oversizeTexts.add(text);
        this.#d.warn(
          `the window layout is ${String(bytes)} bytes, over the ${String(MAX_LAYOUT_BYTES)} byte limit: it stays on this browser`,
        );
      }
      // dirty stays set, the record stays local; the text is dropped from the queue (the next change brings the next one)
      this.#pending = null;
      return false;
    }
    this.#pending = null;
    this.#d.send(text);
    this.#lastSynced = text;
    this.#lastSentBytes = bytes;
    this.#sends += 1;
    this.#setDirty(false);
    return true;
  }

  // ---- events -------------------------------------------------------------------------------------------------------------

  /** A local write of the record (`regInfo.onWrite`). */
  onLocalWrite(text: string): void {
    if (text === this.#lastSynced) return; // an unchanged rewrite is not a change
    this.#setDirty(true);
    this.#pending = text;
    this.#arm();
  }

  /** `ClientUiLoad` (join batch or re-attach replay). `reattached`: it came with a re-attach replay. */
  onLoad(text: string, reattached: boolean): void {
    this.#loads += 1;
    if (this.#batchArmed) this.#batchLoaded = true;
    if (this.isDirty()) {
      // the local record has an unsent change: it wins and goes out after the debounce
      this.#ignored += 1;
      this.#pending ??= this.#d.readRaw();
      this.#arm();
      return;
    }
    const bytes = utf8Bytes(text);
    if (bytes > MAX_LAYOUT_BYTES) {
      this.#ignored += 1;
      this.#d.warn(`ClientUiLoad ignored: ${String(bytes)} bytes`);
      return;
    }
    if (!this.#d.replace(text)) {
      this.#ignored += 1;
      this.#d.warn('ClientUiLoad ignored: not a window layout record');
      return;
    }
    this.#lastSynced = text;
    if (!reattached) this.#d.applyToOpen();
  }

  /** `WorldReadInfo`: the join batch (and the re-attach replay) begins. */
  onWorldReadInfo(): void {
    this.#batchArmed = true;
    this.#batchLoaded = false;
  }

  /** `ChatSettingsNtf`: the last step of the batch; later ones follow privacy changes and are ignored here. */
  onChatSettings(): void {
    if (!this.#batchArmed) return;
    this.#batchArmed = false;
    if (this.#batchLoaded) return;
    const raw = this.#d.readRaw();
    if (raw === null || raw === '' || raw === this.#lastSynced) return;
    // the first login after this feature ships migrates the local layout; leaves as soon as the screen is InGame
    this.#setDirty(true);
    this.#pending = raw;
    this.#uploadOnEntry = true;
    if (this.#d.inGame()) this.flush();
  }

  /** The screen changed: entering the world resets the per-session state; `InGame` sends what waited. */
  onScreen(inGame: boolean, entering: boolean): void {
    if (entering) {
      this.#cancelTimer();
      this.#pending = null;
      this.#lastSynced = null;
      this.#batchArmed = false;
      this.#batchLoaded = false;
      this.#uploadOnEntry = false;
      return;
    }
    if (inGame && this.#uploadOnEntry) {
      this.flush();
      return;
    }
    if (inGame && this.isDirty() && !this.#batchArmed && this.#timer === null) {
      // a change from before a reload or a logout: the join's load is ignored and this text goes out after the debounce
      this.#pending ??= this.#d.readRaw();
      if (this.#pending !== null) this.#arm();
    }
  }

  /** `pagehide` / hidden: write the record, then send at once when dirty. */
  onHidden(): void {
    this.#d.saveAll();
    this.flush();
  }

  snapshot(): LayoutSyncSnapshot {
    const dirty = this.isDirty();
    return {
      state: this.#timer !== null ? 'pending' : dirty ? 'waiting' : 'idle',
      dirty,
      pending: this.#pending !== null,
      lastSentBytes: this.#lastSentBytes,
      oversize: this.#oversizeTexts.size,
      sends: this.#sends,
      loads: this.#loads,
      ignoredLoads: this.#ignored,
    };
  }
}
