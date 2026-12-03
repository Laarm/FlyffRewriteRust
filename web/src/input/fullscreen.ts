// Fullscreen and the optional Keyboard Lock (Plan/43 §3.8, task ui-options, WP-INPUT-18): the options window's "Window Mode" check and the
// Advanced page toggle fullscreen; F11 stays the browser's. While fullscreen AND a secure context AND the option `input.keyboardLock`,
// `navigator.keyboard.lock(['Escape'])` makes Escape reach the game instead of leaving fullscreen. Never on plain HTTP (D3: the LAN fast path).
//
// Everything the controller touches is injected (`doc`, `nav`, `secure`), so the tests drive it with fakes; the app host
// (`app/inputHost.ts`) builds the real one and registers it with `setFullscreen(ctx, controller)`.

/** The part of `Document` the controller uses. */
export interface FullscreenDoc {
  readonly fullscreenEnabled?: boolean;
  readonly fullscreenElement?: unknown;
  readonly documentElement: { requestFullscreen?: (options?: unknown) => Promise<void> | void };
  exitFullscreen?: () => Promise<void> | void;
  addEventListener(type: 'fullscreenchange', fn: () => void): void;
  removeEventListener(type: 'fullscreenchange', fn: () => void): void;
}

/** The part of `navigator` the controller uses (`keyboard` exists in Chromium only). */
export interface FullscreenNav {
  readonly keyboard?: {
    lock?: (keys?: string[]) => Promise<void>;
    unlock?: () => void;
  };
}

export interface FullscreenDeps {
  readonly doc: FullscreenDoc;
  readonly nav: FullscreenNav;
  /** `isSecureContext`. */
  readonly secure: boolean;
  /** Where a refusal is logged. */
  readonly warn?: (message: string) => void;
}

export interface FullscreenController {
  /** The browser can go fullscreen (`document.fullscreenEnabled`). */
  supported(): boolean;
  active(): boolean;
  /** Enters or leaves fullscreen; call it inside the click handler (`requestFullscreen` needs the gesture). A refusal is swallowed and logged. */
  toggle(): void;
  /** `fullscreenchange`; returns the unsubscribe. */
  onChange(fn: () => void): () => void;
  /** The Keyboard Lock API exists and the context is secure. */
  lockSupported(): boolean;
  /** Locks Escape while fullscreen and `on`; unlocks otherwise. Safe to call at any time. */
  applyLock(on: boolean): void;
  /** Whether the lock is held now. */
  locked(): boolean;
}

export function createFullscreen(deps: FullscreenDeps): FullscreenController {
  const { doc, nav, secure } = deps;
  const warn = deps.warn ?? (() => undefined);
  let held = false;

  // a window object without a document (a test double) is a browser that cannot do fullscreen
  const supported = (): boolean =>
    doc.fullscreenEnabled === true &&
    typeof (doc.documentElement as FullscreenDoc['documentElement'] | undefined)
      ?.requestFullscreen === 'function';
  const active = (): boolean =>
    doc.fullscreenElement !== null && doc.fullscreenElement !== undefined;
  const lockSupported = (): boolean => secure && typeof nav.keyboard?.lock === 'function';

  const swallow = (what: string, r: Promise<void> | void): void => {
    if (r instanceof Promise) {
      r.catch((e: unknown) => {
        warn(`${what} refused: ${String(e)}`);
      });
    }
  };

  const unlock = (): void => {
    if (!held) return;
    held = false;
    try {
      nav.keyboard?.unlock?.();
    } catch (e) {
      warn(`keyboard unlock failed: ${String(e)}`);
    }
  };

  return {
    supported,
    active,
    toggle() {
      try {
        if (active()) swallow('exitFullscreen', doc.exitFullscreen?.());
        else if (supported())
          swallow('requestFullscreen', doc.documentElement.requestFullscreen?.());
      } catch (e) {
        warn(`fullscreen toggle failed: ${String(e)}`);
      }
    },
    onChange(fn) {
      (doc as Partial<FullscreenDoc>).addEventListener?.('fullscreenchange', fn);
      return () => {
        (doc as Partial<FullscreenDoc>).removeEventListener?.('fullscreenchange', fn);
      };
    },
    lockSupported,
    applyLock(on) {
      if (!on || !active() || !lockSupported()) {
        unlock();
        return;
      }
      if (held) return;
      held = true;
      try {
        swallow('keyboard lock', nav.keyboard?.lock?.(['Escape']));
      } catch (e) {
        held = false;
        warn(`keyboard lock failed: ${String(e)}`);
      }
    },
    locked: () => held,
  };
}

const controllers = new WeakMap<object, FullscreenController>();

/** Registers the controller of a context (the app host). */
export function setFullscreen(key: object, controller: FullscreenController): void {
  controllers.set(key, controller);
}

/** The controller of a context; `undefined` before the input host built it. */
export function fullscreenOf(key: object): FullscreenController | undefined {
  return controllers.get(key);
}
