// The lists as they were when the app was last here, so that it opens with them at once and only what is new comes in (Xavier, 28 Dec).
// They are an ACCOUNT's (the lead, 28 Dec): kept with its slot and key, drawn and written only while that account is the live one there
// (whose they are the page itself says with them, wire.ts Feed.who: who is live at the moment of writing may be the next person already;
// core/accounts.ts, whose cleaning at a sign-out, a switch, a Clear takes this key away too: it is one of the live account's names).
import { prefixOf } from '../core/scope'
import { cleanFeed } from './places'
import { TABS, type Feed, type Tab } from './wire'

const KEY = 'belfry-app-feed', MOST: Record<Tab, number> = { home: 200, calendar: 80, members: 400, dm: 80, town: 40 }
const keyOf = (domain: string) => prefixOf(domain) + KEY
interface Kept { slot: string; pk: string; feed: Feed }

/** The account that is live at DOMAIN in this browser, as its pages wrote it down (accounts.ts 'belfry-account', 'belfry-accounts'). None:
 *  nobody signed in, a closed one, or whose it is isn't known yet. */
function liveAt(domain: string): { slot: string; pk: string } | null {
  const P = prefixOf(domain), slot = localStorage.getItem(P + 'belfry-account') ?? 'a0'
  const l = JSON.parse(localStorage.getItem(P + 'belfry-accounts') ?? '[]') as { id: string; pubkey?: string; closed?: unknown }[]
  const a = Array.isArray(l) ? l.find((x) => x?.id === slot) : undefined
  return a?.pubkey && !a.closed ? { slot, pk: a.pubkey } : null
}
const keptOf = (domain: string): Kept | null => { try { return JSON.parse(localStorage.getItem(keyOf(domain)) ?? 'null') as Kept | null } catch { return null } }
const drop = (domain: string) => { try { localStorage.removeItem(keyOf(domain)) } catch { /* private mode */ } }

/** What was kept of these communities, of whoever is live there now; anything else goes. Every tab is still to be brought up to date. */
export function loadFeeds(domains: string[]): Map<string, Feed> {
  const out = new Map<string, Feed>()
  for (const d of domains) try {
    const s = localStorage.getItem(keyOf(d))
    if (!s) continue
    const k = JSON.parse(s) as Kept, live = liveAt(d), f = live && k.slot === live.slot && k.pk === live.pk ? cleanFeed({ ...k.feed, who: k.pk }) : null
    if (f?.signedIn) out.set(d, { ...f, still: [...TABS], away: false, noList: false }); else drop(d)
  } catch { drop(d) } // (not readable: it loads as the first time)
  return out
}
export function keepFeed(domain: string, f: Feed) {
  try {
    const live = f.signedIn && f.who ? liveAt(domain) : null
    // the lists of somebody who isn't the live one: not kept; what the live one has kept stays theirs
    if (!live || live.pk !== f.who) { if (!live || keptOf(domain)?.pk !== live.pk) drop(domain); return }
    const rows = Object.fromEntries(TABS.map((t) => [t, f.rows[t].slice(0, MOST[t])])) as Feed['rows']
    localStorage.setItem(keyOf(domain), JSON.stringify({ ...live, feed: { ...f, rows, still: undefined, away: undefined, noList: undefined } } satisfies Kept))
    // (signed out in another tab in this very moment: not left behind)
    const now = liveAt(domain)
    if (now?.slot !== live.slot || now.pk !== live.pk) drop(domain)
  } catch { drop(domain) /* full or private: the next start loads as the first time */ }
}

/** NEXT as a page tells it while it starts, over what was on show: in a tab that is still loading nothing that stands there goes away for a
 *  moment; its list is taken once it holds all of it, or once that tab is loaded. HELD: the tabs that still show what was kept. */
export function overKept(was: Feed | undefined, next: Feed, held: Set<Tab>): Feed {
  if (!was?.signedIn || !next.signedIn || !next.who || was.who !== next.who) { held.clear(); return next } // (somebody else's: nothing stays)
  const out = { ...next, rows: { ...next.rows }, counts: { ...next.counts }, dots: { ...next.dots } }
  for (const t of [...held]) {
    const now = new Set(next.rows[t].map((r) => r.id))
    if (!next.still?.includes(t) || was.rows[t].slice(0, 30).every((r) => now.has(r.id))) { held.delete(t); continue }
    out.rows[t] = was.rows[t]; out.counts[t] = was.counts[t]; out.dots[t] = was.dots[t]
  }
  return out
}
