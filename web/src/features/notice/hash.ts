// The hash of the login notice text (Plan/45 §27.4, task ui-help-gm; WP-CFEAT-49): V15 stored the mtime of `notice_ENG.inc` (`m_tNoticeTime`) to learn that the text changed; the web client stores a hash of the text instead
// (the server owner edits the file, the content hash of the `help` bundle changes, the text changes, the hash changes). FNV-1a, 32 bit, over the UTF-16 code units with the carriage returns removed (the file has CRLF
// line ends, a copy with LF is the same text), written `'h'` + 8 lower-case hex digits. Synchronous and pure; `''` is never a hash (it means "no text seen yet").

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function noticeHash(text: string): string {
  let h = FNV_OFFSET;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit === 13) continue;
    h = Math.imul(h ^ unit, FNV_PRIME) >>> 0;
  }
  return `h${h.toString(16).padStart(8, '0')}`;
}
