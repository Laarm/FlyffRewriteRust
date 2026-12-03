// `?debug=perf` (Plan/40 section 5.7, WP-CLIENT-32): the flag that turns the performance overlay on. It lives in a file of its own so that
// `app/Root.tsx` can test it without pulling the overlay into the boot chunk (the overlay is loaded with a dynamic `import()` only when
// the flag is set).

/**
 * `true` when the query string carries `debug=perf`, alone or in a comma list (`debug=net,perf`); the same rule as `netDebugEnabled`
 * in `net/inspector.ts`. `debug=performance` and a bare `perf=1` do not count.
 */
export function perfDebugEnabled(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.getAll('debug').some((v) => v.split(',').some((flag) => flag.trim() === 'perf'));
}
