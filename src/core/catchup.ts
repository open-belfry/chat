// Nothing is missed by a break (MSG-115, the lead, 25 Dec). Until now the web asked each relay ONCE for "everything since the newest event I
// hold": the groups relay cuts an answer at 1000, so whatever was older than that never came, and the mark jumped over it.
//
// A stream is one filter of one relay, with a mark of its own:
//   h     everything the relay held up to H was read (the moment the read BEGAN)
//   t     … back to T: the history is read from the newest backwards, a page at a time, and goes on from T after a break; 0 = all of it
// The mark moves only with a page whose end the relay itself gave (EOSE), signed in. It lives in the same database as the events, and is
// written in the same transaction as the page it speaks for (store.ts): both are there after a crash, a full disk, a dropped database, or neither.
// A read ends at an empty page: a relay cuts at its own limit, and several events can share a second. (On the
// groups relay that holds since server 8491cf36: before, it cut first and took out what I may not see after, so an empty page could come early.)
// One page at a time over all streams; my outbox and my taps go before a page.
import type { Filter, NostrEvent } from 'nostr-tools'
import type { Target } from './db'

export interface Stream { name: string; target: Target; filter: Filter; /** read again this many seconds before the mark (late and back-dated events) */ overlap?: number }
export interface Mark { h: number; t: number; /** the question it was made for: another one (a new kind) is read from its beginning */ q?: string }
interface Io {
  /** one page, or null: not known (no answer to its end, no sign-in, another connection) */
  ask: (target: Target, f: Filter) => Promise<NostrEvent[] | null>
  /** into the store, at once; written with the notes set in the same step */
  keep: (evs: NostrEvent[]) => void
  /** resolves when all of that is on this device, throws when it couldn't be written (it is tried again there) */
  written: () => Promise<void>
  /** the signed-in connection to TARGET now; -1: none */
  conn: (target: Target) => number
  /** resolves when nothing of mine waits to go out and nobody just tapped */
  quiet: () => Promise<void>
  /** the newest of everything came (what is on screen is no longer a part of it) */
  newest?: () => void
  now: () => number
}
const HOUR = 3600, BROKEN_MS = 60_000
/** The groups relay's own limit; the community relay gives 300 at most. */
const pageOf = (t: Target) => (t === 'groups' ? 1000 : 300)
const KEY = 'to:', AS = 'as', TALLY = 'first'

// What this device knows about its reading, kept with the events (store.ts loads it with them, and writes it in one transaction with them).
const notes = new Map<string, unknown>()
let save: (k: string, v: unknown) => void = () => {}
export function notesFrom(kept: Iterable<[string, unknown]>, f: typeof save) { notes.clear(); for (const [k, v] of kept) notes.set(k, v); save = f }
export const note = <T,>(k: string) => notes.get(k) as T | undefined
export function setNote(k: string, v: unknown) { if (v === undefined) notes.delete(k); else notes.set(k, v); save(k, v) }

export const markOf = (name: string): Mark | undefined => note<Mark>(KEY + name)
/** From when a live subscription of this stream asks: its mark with the overlap; no mark: undefined. */
export const sinceOf = (name: string, overlap = HOUR) => { const m = markOf(name); return m && Math.max(0, m.h - overlap) }
/** This stream is read from its beginning again (somebody came into a group, a guest became a member). */
export function forget(name: string) { turns.set(name, (turns.get(name) ?? 0) + 1); setNote(KEY + name, undefined) }
export function forgetAll() { allTurn++; for (const k of [...notes.keys()]) if (k.startsWith(KEY)) setNote(k, undefined) }
// a page asked for before a stream was forgotten says nothing about it afterwards, also when there was no mark yet (the first page): each
// forgetting is a new turn, and a page of an older turn moves no mark
const turns = new Map<string, number>()
let allTurn = 0
const turnOf = (name: string) => `${allTurn}:${turns.get(name) ?? 0}`
/** What was read as WHO (a guest, somebody only looking) says nothing about what a member may read: then from the beginning. */
export function readingAs(who: 'member' | 'guest' | 'looking') {
  const was = note<string>(AS)
  if (was === who) return
  if (was !== undefined) forgetAll()
  setNote(AS, who)
}

/** The first read of this device, for Diagnostics (tell the lead when a belfry passes 20,000 events). */
export interface Tally { events: number; ms: number; pages: number; done?: number }
export const firstRead = (target: Target): Tally | undefined => note<Record<string, Tally>>(TALLY)?.[target]
function count(target: Target, events: number, ms: number, done: boolean, now: number) {
  const all = { ...note<Record<string, Tally>>(TALLY) }, t = all[target] ?? { events: 0, ms: 0, pages: 0 }
  all[target] = { events: t.events + events, ms: t.ms + Math.round(ms), pages: t.pages + 1, ...(done ? { done: now } : t.done ? { done: t.done } : {}) }
  setNote(TALLY, all)
}

/** Pages of F from the newest backwards, each stored before the next is asked for. True when it came to its end. */
async function pages(io: Io, target: Target, f: Filter): Promise<boolean> {
  let until: number | undefined
  const conn = io.conn(target), seen = new Set<string>()
  for (;;) {
    await io.quiet()
    if (conn < 0 || io.conn(target) !== conn) return false
    const page = await io.ask(target, { ...f, limit: pageOf(target), ...(until !== undefined ? { until } : {}) })
    if (page === null || io.conn(target) !== conn) return false
    if (!page.length) return true
    if (until !== undefined && page.some((e) => e.created_at > until!)) return false // (a relay that doesn't keep to `until`: no end to it)
    const fresh = page.filter((e) => !seen.has(e.id)), oldest = Math.min(...page.map((e) => e.created_at))
    for (const e of fresh) seen.add(e.id)
    if (fresh.length) { io.keep(fresh); await io.written() }
    // the same second again, until it brings nothing new; then the second before
    until = fresh.length ? oldest : oldest - 1
    if (until < 0 || (f.since !== undefined && until < f.since)) return true
  }
}

/** F read whole, nothing noted (metadata, lists: asked for whole each time). */
export const readWhole = (io: Io, target: Target, f: Filter) => pages(io, target, f)

const asked = (s: Stream) => JSON.stringify(s.filter)
/** What came since the mark. The mark moves when the empty page came, to the moment this read began. */
async function forward(io: Io, s: Stream): Promise<boolean> {
  const m = markOf(s.name)
  if (!m) return true
  const began = io.now(), turn = turnOf(s.name)
  if (!(await pages(io, s.target, { ...s.filter, since: Math.max(0, m.h - (s.overlap ?? HOUR)) }))) return false
  const now = markOf(s.name)
  if (now && turnOf(s.name) === turn) setNote(KEY + s.name, { ...now, h: Math.max(now.h, began), q: asked(s) }) // (forgotten meanwhile: stays forgotten)
  return true
}
/** One page of its history. 'more', 'done', or 'broken'. */
async function back(io: Io, s: Stream): Promise<'more' | 'done' | 'broken'> {
  const m = markOf(s.name)
  if (m?.t === 0) return 'done'
  const began = io.now(), t0 = performance.now()
  await io.quiet()
  const conn = io.conn(s.target), turn = turnOf(s.name)
  if (conn < 0) return 'broken'
  if (m && !markOf(s.name)) return 'more' // forgotten while it waited
  const page = await io.ask(s.target, { ...s.filter, limit: pageOf(s.target), ...(m ? { until: m.t } : {}) })
  if (page === null || io.conn(s.target) !== conn) return 'broken'
  if (m && page.some((e) => e.created_at > m.t)) return 'broken'
  if (page.length) io.keep(page)
  if (turnOf(s.name) !== turn) { await io.written(); return 'more' } // forgotten meanwhile: from the beginning
  const oldest = page.length ? Math.min(...page.map((e) => e.created_at)) : 0
  // a page all in the second it began at brought what it could of it: on from the second before
  const t = !page.length ? 0 : m && oldest >= m.t ? m.t - 1 : oldest
  const got = t <= 0 ? 'done' : 'more'
  // in one step with the page: one transaction (when it can't be written both wait for the next try, and no further page is asked for)
  setNote(KEY + s.name, { h: Math.max(m?.h ?? 0, markOf(s.name)?.h ?? began), t: Math.max(0, t), q: asked(s) })
  count(s.target, page.length, performance.now() - t0, got === 'done', io.now())
  await io.written()
  return got
}

/** Reads STREAMS up to now, then their history, one page at a time in turns, WHOLE filters in between. One run at a time for each relay;
 *  a break waits 60 s on the same connection, a new connection starts at once. */
export function catcher(io: Io, streams: (t: Target) => Stream[], whole: (t: Target) => Filter[]) {
  const running = new Map<Target, boolean>(), again = new Map<Target, boolean>(), brokeOn = new Map<Target, { conn: number; at: number }>()
  const upTo = new Map<string, number>() // stream → the connection it was brought up to date on
  const wholeOn = new Map<string, string>() // a whole filter, as asked → the connection it was read on
  const newestOn = new Map<Target, number>() // the connection on which the newest of everything came
  let timers: Partial<Record<Target, ReturnType<typeof setTimeout>>> = {}
  const broke = (t: Target, conn: number) => {
    brokeOn.set(t, { conn, at: performance.now() })
    clearTimeout(timers[t]); timers[t] = setTimeout(() => void run(t), BROKEN_MS)
  }
  async function run(t: Target): Promise<void> {
    if (running.get(t)) { again.set(t, true); return }
    const conn = io.conn(t), b = brokeOn.get(t)
    if (conn < 0 || (b && b.conn === conn && performance.now() - b.at < BROKEN_MS - 50)) return
    running.set(t, true)
    let hurt = false // one the relay refuses or doesn't answer never holds up the others: they go on, it is tried again later
    const lost = () => io.conn(t) !== conn
    try {
      do {
        again.set(t, false)
        const out = new Set<string>()
        let first = true
        const wholes = async (): Promise<boolean> => {
          for (const f of whole(t)) {
            const k = t + JSON.stringify(f)
            const on = `${conn}:${allTurn}` // (a guest became a member: the lists again too)
            if (wholeOn.get(k) === on) continue
            if (await readWhole(io, t, f)) wholeOn.set(k, on)
            else if (lost()) return false
            else hurt = true
          }
          return true
        }
        for (const s of streams(t)) { const q = markOf(s.name)?.q; if (q !== undefined && q !== asked(s)) forget(s.name) }
        for (const s of streams(t)) if (upTo.get(s.name) !== conn) {
          if (await forward(io, s)) upTo.set(s.name, conn)
          else if (lost()) return
          else { hurt = true; out.add(s.name) }
        }
        for (let left = streams(t).filter((s) => !out.has(s.name) && markOf(s.name)?.t !== 0); left.length;) {
          const next: Stream[] = []
          for (const s of left) {
            const r = await back(io, s)
            if (lost()) return
            if (r === 'broken') hurt = true
            else if (r === 'more') next.push(s)
          }
          left = next
          if (first) { first = false; if (!(await wholes())) return; newestOn.set(t, conn); io.newest?.() } // the newest page of each first, then the lists, then the rest of the history
        }
        if (first && !(await wholes())) return
        if (newestOn.get(t) !== conn) { newestOn.set(t, conn); io.newest?.() }
      } while (again.get(t))
      if (hurt) broke(t, conn)
    } catch { broke(t, conn) /* not written (a full disk): the page and its mark wait in store.ts, no further page meanwhile */
    } finally { running.set(t, false) }
  }
  return {
    /** What there is to read now: called on a sign-in, and when a stream or a filter came or was forgotten. */
    run,
    /** The app was asleep: what came meanwhile is asked for again, also on the same connection. */
    again: (t: Target) => { upTo.clear(); wholeOn.clear(); return run(t) },
    /** Has the newest of everything come on this connection (older history may still be on its way)? */
    newest: (t: Target) => io.conn(t) >= 0 && newestOn.get(t) === io.conn(t),
    /** Is this stream read to its beginning, and up to this connection? */
    done: (name: string, t: Target) => markOf(name)?.t === 0 && upTo.get(name) === io.conn(t),
    stop: () => { for (const x of Object.values(timers)) clearTimeout(x); timers = {} },
  }
}
