// The lists as they were when the app was last here, so that it opens with them at once and only what is new comes in (Xavier, 28 Dec).
// Kept with what else this browser keeps of that community (prefixOf: gone with it, places.ts forget), taken away when nobody is signed in.
import { prefixOf } from '../core/scope'
import { cleanFeed } from './places'
import { TABS, type Feed, type Tab } from './wire'

const KEY = 'belfry-app-feed', MOST: Record<Tab, number> = { home: 200, calendar: 80, members: 400, dm: 80, town: 40 }
const keyOf = (domain: string) => prefixOf(domain) + KEY

/** What was kept of these communities; every tab is still to be brought up to date. */
export function loadFeeds(domains: string[]): Map<string, Feed> {
  const out = new Map<string, Feed>()
  for (const d of domains) try {
    const s = localStorage.getItem(keyOf(d)), f = s ? cleanFeed(JSON.parse(s) as Feed) : null
    if (f?.signedIn) out.set(d, { ...f, still: [...TABS], away: false, noList: false })
  } catch { /* private mode, or not readable: it loads as the first time */ }
  return out
}
export function keepFeed(domain: string, f: Feed) {
  try {
    if (!f.signedIn) { localStorage.removeItem(keyOf(domain)); return }
    const rows = Object.fromEntries(TABS.map((t) => [t, f.rows[t].slice(0, MOST[t])]))
    localStorage.setItem(keyOf(domain), JSON.stringify({ ...f, rows, still: undefined, away: undefined, noList: undefined }))
  } catch { /* full or private: the next start loads as the first time */ }
}

/** NEXT as a page tells it while it starts, over what was on show: in a tab that is still loading nothing that stands there goes away for a
 *  moment; its list is taken once it holds all of it, or once that tab is loaded. HELD: the tabs that still show what was kept. */
export function overKept(was: Feed | undefined, next: Feed, held: Set<Tab>): Feed {
  if (!was?.signedIn || !next.signedIn) { held.clear(); return next }
  const out = { ...next, rows: { ...next.rows }, counts: { ...next.counts }, dots: { ...next.dots } }
  for (const t of [...held]) {
    const now = new Set(next.rows[t].map((r) => r.id))
    if (!next.still?.includes(t) || was.rows[t].slice(0, 30).every((r) => now.has(r.id))) { held.delete(t); continue }
    out.rows[t] = was.rows[t]; out.counts[t] = was.counts[t]; out.dots[t] = was.dots[t]
  }
  return out
}
