// Lists kept on the device (UI-72, Xavier 2026-12-05: "browsers with their own local storage that
// stores all the events that they need for offline and fast rendering"): what the belfry answered
// last for a screen (devices, passkeys, attendees at the door, a channel's forwarding, my agents,
// a group's card, the charter, an event read from the belfry) is kept in this account's store and
// shown at once; the network refreshes it behind. Offline, a screen that was ever seen online is
// never empty. Display only: a decision (who may read, what to revoke) asks the belfry fresh.
import { getBackend } from '../config'
import { kvGet, kvSet } from './db'
import { me } from './sync'

const mem = new Map<string, unknown>()
const k = (key: string) => `${me() ?? ''}:${key}`

/** What is kept for KEY, if it was read already in this page (else undefined: see keptGet). */
export const keptNow = <T>(key: string): T | undefined => mem.get(k(key)) as T | undefined
export async function keptGet<T>(key: string): Promise<T | undefined> {
  if (mem.has(k(key))) return mem.get(k(key)) as T
  const v = await kvGet<T>('keep:' + key).catch(() => undefined)
  if (v !== undefined && !mem.has(k(key))) mem.set(k(key), v)
  return mem.get(k(key)) as T | undefined
}
export function keptSet<T>(key: string, v: T) {
  mem.set(k(key), v)
  void kvSet('keep:' + key, v).catch(() => {})
}

/** FETCHER's answer, kept under KEY; when it fails, what was kept (else its error). */
export async function freshOrKept<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  try { const v = await fetcher(); keptSet(key, v); return v } catch (e) {
    const had = await keptGet<T>(key)
    if (had !== undefined) return had
    throw e
  }
}

/** For a screen: SHOW the kept copy at once, then the fresh one. FAILED gets the error and whether
 *  something kept is on screen (then the screen keeps it and says nothing, or a quiet line).
 *  Returns a cancel for the effect's cleanup. */
export function keptThenFresh<T>(key: string, fetcher: () => Promise<T>, show: (v: T) => void, failed?: (e: unknown, kept: boolean) => void): () => void {
  let live = true
  let fresh = false
  const now = keptNow<T>(key)
  const kept = now !== undefined ? Promise.resolve(now) : keptGet<T>(key)
  if (now !== undefined) show(now)
  else void kept.then((v) => { if (live && !fresh && v !== undefined) show(v) })
  // a failure is told only once the kept copy is known (a fast refusal must not read as "nothing")
  fetcher().then((v) => { fresh = true; keptSet(key, v); if (live) show(v) }, (e) => { void kept.then((v) => { if (live) failed?.(e, v !== undefined) }) })
  return () => { live = false }
}

// demo only (tests): the helpers with made-up fetchers
if (typeof window !== 'undefined' && getBackend() === 'demo')
  (window as unknown as { __keep: object }).__keep = {
    run: (key: string, value: unknown, fail: boolean) => new Promise((done) => {
      const seen: unknown[] = []
      keptThenFresh(key, () => (fail ? Promise.reject(new Error('Failed to fetch')) : new Promise((r) => setTimeout(() => r(value), 300))), (v) => { seen.push(v); if (!fail && v === value) done({ seen }) }, (_e, kept) => done({ seen, failedWithKept: kept }))
    }),
    or: (key: string) => freshOrKept(key, () => Promise.reject(new Error('Failed to fetch'))).then((v) => ({ v }), (e) => ({ error: (e as Error).message })),
  }
