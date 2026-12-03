// The markup edit of the font editor (`CWndText::BlockSetStyle / BlockClearStyle / BlockSetColor` of V15; Plan/45 §27.7; WP-UI-67). Pure. A native `<input>` has no per-character style, so the web editor writes the markup codes the
// server keeps with the "Font Edit" buff for the selection `[start, end)` of the control's text: Bold `#b ... #nb`, Line `#u ... #nu`, Cancel Line `#s ... #ns`, Color `#cffRRGGBB ... #nc` (alpha `ff`, lower-case hex like the `%x`
// of V15; the parser of `ui/text/markup.ts` also reads upper case, PL-124).
//
//   * checking a style wraps the selection (the codes of that style already inside it go first, and a pair that directly encloses it is kept: applying twice is applying once);
//   * unchecking removes that style's codes inside the selection and a pair that directly encloses it; an empty selection does nothing;
//   * a colour change with Color checked REWRITES the colour code (the directly enclosing one is replaced, else the selection is wrapped);
//   * the selection after an edit is the text inside the codes, so that the next style nests around it;
//   * when the edited text would exceed `maxLength` (counted in Unicode scalars, the chat line counts the codes) the edit is REFUSED: `null`, nothing changes.
// V15 differences, recorded: unchecking Color paints the block black (`BlockSetColor( 0xff000000 )`), the web removes the colour code (the control's own colour shows).

export type LetterStyle = 'bold' | 'underline' | 'strike' | 'color';

/** The result of an edit: the new text and the new selection (UTF-16 offsets, as `selectionStart` / `selectionEnd`). */
export interface LetterEdit {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

const PAIRS: Record<Exclude<LetterStyle, 'color'>, readonly [string, string]> = {
  bold: ['#b', '#nb'],
  underline: ['#u', '#nu'],
  strike: ['#s', '#ns'],
};
const COLOR_OPEN = /#c[0-9a-fA-F]{8}/g;
const COLOR_CLOSE = '#nc';

/** Removes every code of `style` from `s`. */
function stripCodes(s: string, style: LetterStyle): string {
  if (style === 'color') return s.replace(COLOR_OPEN, '').split(COLOR_CLOSE).join('');
  const [open, close] = PAIRS[style];
  // `#nb` contains no `#b`, so the two removals do not interfere
  return s.split(close).join('').split(open).join('');
}

/** The opening code that ends exactly at `at` (`#b`, `#cffffffff`, ...), or `null`. */
function openingBefore(text: string, at: number, style: LetterStyle): string | null {
  if (style === 'color') {
    const m = /#c[0-9a-fA-F]{8}$/.exec(text.slice(0, at));
    return m ? m[0] : null;
  }
  const open = PAIRS[style][0];
  return text.slice(Math.max(0, at - open.length), at) === open ? open : null;
}

function closingAt(text: string, at: number, style: LetterStyle): string | null {
  const close = style === 'color' ? COLOR_CLOSE : PAIRS[style][1];
  return text.startsWith(close, at) ? close : null;
}

const scalars = (s: string): number => Array.from(s).length;

/**
 * Applies `style` on or off to the selection. `colorCode` (`"#cffRRGGBB"`) is required for `on` colour. Returns `null` for an empty selection (nothing to do) and for an edit that would pass `maxLength`.
 */
export function applyStyle(
  text: string,
  start: number,
  end: number,
  style: LetterStyle,
  on: boolean,
  options: { colorCode?: string; maxLength?: number } = {},
): LetterEdit | null {
  const a = Math.max(0, Math.min(start, end, text.length));
  const b = Math.max(0, Math.min(Math.max(start, end), text.length));
  if (a === b) return null;
  const inner = text.slice(a, b);
  const before = text.slice(0, a);
  const after = text.slice(b);
  const open = openingBefore(text, a, style);
  const close = closingAt(text, b, style);
  const enclosed = open !== null && close !== null;

  let result: LetterEdit;
  if (!on) {
    // the codes inside the selection go, and so does a pair that directly encloses it
    const cleaned = stripCodes(inner, style);
    if (enclosed) {
      const head = before.slice(0, before.length - open.length);
      const tail = after.slice(close.length);
      result = {
        text: head + cleaned + tail,
        start: head.length,
        end: head.length + cleaned.length,
      };
    } else {
      result = { text: before + cleaned + after, start: a, end: a + cleaned.length };
    }
  } else {
    const code = style === 'color' ? (options.colorCode ?? '#cff000000') : PAIRS[style][0];
    const closer = style === 'color' ? COLOR_CLOSE : PAIRS[style][1];
    const cleaned = stripCodes(inner, style);
    if (enclosed) {
      // already wrapped: keep one pair (a colour rewrite replaces the opening code, a repeated style changes nothing)
      const head = before.slice(0, before.length - open.length);
      const body = cleaned;
      const next = head + code + body + closer + after.slice(close.length);
      result = {
        text: next,
        start: head.length + code.length,
        end: head.length + code.length + body.length,
      };
    } else {
      const next = before + code + cleaned + closer + after;
      result = { text: next, start: a + code.length, end: a + code.length + cleaned.length };
    }
  }
  if (
    options.maxLength !== undefined &&
    options.maxLength > 0 &&
    scalars(result.text) > options.maxLength
  ) {
    return null;
  }
  return result;
}
