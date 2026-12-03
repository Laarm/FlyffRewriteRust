// FloatingLayer: a popup (the list of a Menu, the suggestions of a typeahead) rendered in a portal on <body> and placed with `position: fixed`
// against an anchor element, so that no ancestor with `overflow: hidden | auto | clip` (tab panels, table wrappers, drawers, dialogs) can cut it
// off. It opens below the anchor, flips above it when there is more room there, stays inside the window, gets its own scroll when it is taller
// than the room (the CSS variable `--adm-floating-room` is the height it may use; lists with a CSS cap use `min(cap, var(--adm-floating-room))`),
// follows the anchor while any ancestor scrolls or the window is resized, and calls `onAnchorHidden` when the anchor is scrolled out of view.
import {
  createElement,
  forwardRef,
  useCallback,
  useLayoutEffect,
  useRef,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Placement {
  readonly left: number;
  readonly top: number;
  /** The height the popup may use at that place (it scrolls when its content is taller). */
  readonly room: number;
  readonly side: 'below' | 'above';
}

/** Space kept free at the window edges and between anchor and popup. */
export const EDGE = 8;
export const GAP = 4;
/** A popup is never squeezed below this height (it scrolls instead). */
const MIN_ROOM = 96;

/**
 * Where a popup of `size` goes for `anchor` in a window of `view`: below the anchor unless that does not fit and there is more room above;
 * `align: 'end'` right-aligns it with the anchor, `'start'` left-aligns it; it always stays inside the window.
 */
export function placeFloating(
  anchor: Box,
  size: { readonly w: number; readonly h: number },
  view: { readonly w: number; readonly h: number },
  align: 'start' | 'end' = 'start',
): Placement {
  const below = view.h - anchor.bottom - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  const side = size.h <= below || below >= above ? 'below' : 'above';
  const room = Math.max(MIN_ROOM, Math.floor(side === 'below' ? below : above));
  const h = Math.min(size.h, room);
  const top = side === 'below' ? anchor.bottom + GAP : anchor.top - GAP - h;
  const wanted = align === 'end' ? anchor.right - size.w : anchor.left;
  const maxLeft = view.w - size.w - EDGE;
  const left = Math.max(EDGE, Math.min(wanted, maxLeft));
  return {
    left,
    top: Math.max(EDGE, Math.min(top, view.h - h - EDGE)),
    room,
    side,
  };
}

const CLIPPING = /(auto|scroll|hidden|clip)/;

/**
 * `true` when the anchor is not visible any more: its box, cut by every clipping ancestor and by the window, is empty. An anchor without a
 * box (not laid out: tests) counts as visible.
 */
export function isClippedAway(anchor: Element): boolean {
  const own = anchor.getBoundingClientRect();
  if (own.width === 0 && own.height === 0) return false;
  let left = Math.max(own.left, 0);
  let top = Math.max(own.top, 0);
  let right = Math.min(own.right, window.innerWidth);
  let bottom = Math.min(own.bottom, window.innerHeight);
  for (let n = anchor.parentElement; n && n !== document.body; n = n.parentElement) {
    const style = getComputedStyle(n);
    if (!CLIPPING.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) continue;
    const r = n.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    left = Math.max(left, r.left);
    top = Math.max(top, r.top);
    right = Math.min(right, r.right);
    bottom = Math.min(bottom, r.bottom);
  }
  return right <= left || bottom <= top;
}

export interface FloatingLayerProps extends HTMLAttributes<HTMLElement> {
  /** The element the popup hangs on (the trigger button, the input of a typeahead). `null`: nothing is shown. */
  readonly anchor: HTMLElement | null;
  readonly align?: 'start' | 'end';
  /** The popup is as wide as the anchor (suggestion lists). */
  readonly matchWidth?: boolean;
  /** The anchor was scrolled out of view: the owner closes the popup. */
  readonly onAnchorHidden?: () => void;
  /** The element to render (`ul` for a listbox). */
  readonly as?: 'div' | 'ul';
  readonly children?: ReactNode;
}

export const FloatingLayer = forwardRef<HTMLElement, FloatingLayerProps>(function FloatingLayer(
  {
    anchor,
    align = 'start',
    matchWidth = false,
    onAnchorHidden,
    as = 'div',
    className,
    children,
    ...rest
  },
  ref,
) {
  const el = useRef<HTMLElement | null>(null);
  // the node goes to the owner's ref and to our own
  const setNode = useCallback(
    (node: HTMLElement | null): void => {
      el.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  const hidden = useRef(onAnchorHidden);
  useLayoutEffect(() => {
    hidden.current = onAnchorHidden;
  });

  useLayoutEffect(() => {
    const node = el.current;
    if (!node || !anchor) return;
    let frame = 0;
    const place = (): void => {
      frame = 0;
      if (isClippedAway(anchor)) {
        hidden.current?.();
        return;
      }
      const a = anchor.getBoundingClientRect();
      // the natural size first (only the CSS caps apply), then the room decides
      node.style.removeProperty('--adm-floating-room');
      if (matchWidth) node.style.width = `${String(Math.round(a.width))}px`;
      const p = placeFloating(
        a,
        { w: node.offsetWidth, h: node.offsetHeight },
        { w: window.innerWidth, h: window.innerHeight },
        align,
      );
      node.style.setProperty('--adm-floating-room', `${String(p.room)}px`);
      node.style.left = `${String(Math.round(p.left))}px`;
      node.style.top = `${String(Math.round(p.top))}px`;
      node.dataset['side'] = p.side;
      node.style.visibility = 'visible';
    };
    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(place);
    };
    place();
    // any scrolling ancestor counts: scroll events do not bubble, the capture phase of the document sees them all
    document.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observer?.observe(node);
    observer?.observe(anchor);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      observer?.disconnect();
    };
  }, [anchor, align, matchWidth]);

  if (!anchor) return null;
  return createPortal(
    createElement(
      as,
      {
        ...rest,
        ref: setNode,
        className: `adm-floating ${className ?? ''}`,
        style: { left: 0, top: 0, visibility: 'hidden' },
      },
      children,
    ),
    document.body,
  );
});
