// Replacing the page's address (no new history entry) without losing our count of where we are in
// the tab's history (ui/common.tsx back() / up() rely on history.state.i). A raw location.replace
// or history.replaceState(null, …) drops that number: the next screen was then counted one step
// too far, and ‹ went "back" to a screen that wasn't there: out of the app, or round in a loop
// (Xavier, 2026-11-18: "the back button … goes sometimes in loop").
/** Replace the address with HASH ("#/…") or URL, keeping this entry's place in the history. */
export function replaceHash(hashOrUrl: string) {
  // a bare "#/…" resolves against this page whatever its path ("//" on a test server made
  // pathname + search read as another host, and the replace threw: nav.cjs, 2026-11-19)
  const url = hashOrUrl
  const before = location.hash
  try { history.replaceState(history.state, '', url) } catch { location.replace(url); return }
  if (location.hash !== before) dispatchEvent(new HashChangeEvent('hashchange'))
}

/** The page on show is now at HASH ("#/…"): the same step under another address (an e-mail that moved to its thread). The panes keep their
 *  steps with the history entry, and each pane its address (ui/panes/Panes.tsx): both change with it, or ‹ would lead back to the one that is
 *  gone. */
export function movedTo(hash: string) {
  const s = history.state as { strip?: unknown } | null
  const at = (h: string) => h.replace(/^#\/?/, '')
  if (Array.isArray(s?.strip) && s.strip.length) try { history.replaceState({ ...s, movedFrom: at(location.hash), strip: [...s.strip.slice(0, -1), at(hash)] }, '') } catch { /* sandboxed */ }
  replaceHash(hash)
}
