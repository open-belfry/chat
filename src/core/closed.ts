// A closed account (docs/encrypted.md §16.6, 26 Dec: a steward's switch had cleared a member's only keys). Its session here was ended, but
// not by the person from another device: nobody else may destroy what a person keeps. So it stays in its slot, unopened: the session is
// gone, with the old device's key, for good; nothing connects or is sent; the start screen says so. It opens again only when the SAME
// account signs in: a new session with a new device key. "Closed" means hidden by the app: it is NOT encrypted on the computer's disk.
import type { IDBPDatabase } from 'idb'
import { activeId, clearClosed, closedHere, closedSlots, leave, markClosed, markIn, moveToFresh, moveToSlot, openSlot, putNext, STORES, type Closed } from './accounts'
import { claimEmpty, db, type OutboxItem } from './db'
import { heldAgain, PRIVATE } from './owner'
import { notice } from './notice'
import type { Session } from './auth'

type Any = IDBPDatabase<any> // eslint-disable-line @typescript-eslint/no-explicit-any

/** This page's account closes: the session goes in one step with the word about it, then the page starts again. */
export async function closeHere(c: Closed) {
  const tx = (await db()).transaction('kv', 'readwrite')
  void tx.store.delete('session'); void tx.store.put(c, 'closed')
  await tx.done
  markClosed(c)
  leave()
}
/** At the start, nobody signed in: is this slot closed? What the database says counts (the browser's list may have been lost). */
export async function closedAtStart(): Promise<Closed | undefined> {
  const c = (await (await db()).get('kv', 'closed').catch(() => undefined)) as Closed | undefined
  if (c && !closedHere()) markClosed(c)
  return c
}

/** ME signs in again: what was kept is theirs to open. The old device's own things don't come along: what it had sealed is dropped or
 *  written anew by this device, what it had asked and seen is asked and seen again, and the relays are read from the beginning (the
 *  envelopes for this new device are among what is new to it). The conversation keys stay. */
export async function reopen(d: Any, session: Session, me: string): Promise<boolean> {
  const tx = d.transaction([...STORES], 'readwrite'), kv = tx.objectStore('kv')
  const [names, vals, waiting] = await Promise.all([kv.getAllKeys(), kv.getAll(), tx.objectStore('outbox').getAll()])
  const all = new Map<string, unknown>(names.map((n, i) => [String(n), vals[i]])), c = all.get('closed') as Closed | undefined, owner = all.get('owner')
  if (all.get('session') || c?.pk !== me || (typeof owner === 'string' && owner !== me)) { await tx.done; return false }
  const again = heldAgain(all, waiting, me), held = again.held
  // nothing the old device sealed or signed goes out any more: its private messages are held again above; a private group's message that
  // was sealed already has only its sealed form left, so it is counted and said
  const known = new Set([...all].flatMap(([k, v]) => (/^dm-encout:/.test(k) ? ((v as { left?: string[] }).left ?? []) : []))), sealed = (o: OutboxItem) => PRIVATE.has(o.kind) || (!!o.signed && o.signed.pubkey !== me)
  const lost = again.lost + again.keep.filter((o) => sealed(o) && o.kind === 8572 && o.tags.some((t) => t[0] === 'h') && !(o.signed && known.has(o.signed.id))).length
  const keep = again.keep.filter((o) => !sealed(o)).map((o) => ({ ...o, ...(o.signedOnce && o.signedOnce.pubkey !== me ? { signedOnce: undefined } : {}), ...(o.made?.sealed ? { made: undefined } : {}) }))
  for (const n of names) if (/^(closed|enc-asked|enc-shared-by|enc-first-n|enc-first-screen|enc-answered|dm-encout:.*|dm-out:.*|read:.*)$/.test(String(n))) void kv.delete(n)
  void tx.objectStore('outbox').clear()
  for (const o of keep) void tx.objectStore('outbox').put(o)
  for (const [rid, h] of held) void kv.put(h, 'dm-held:' + rid)
  void kv.put(me, 'owner'); void kv.put(me, 'pubkey'); void kv.put(session, 'session')
  await tx.done
  if (lost) notice(lost === 1 ? '1 message wasn’t sent. Send it again if you still want to.' : `${lost} messages weren’t sent. Send them again if you still want to.`)
  return true
}

/** Where the account PK, signing in on this start screen, belongs. 'here': its session is stored in this slot; 'moved': the browser goes
 *  to another slot, this page starts again; 'no': somebody was first. PK is asked for only when it decides something. */
export async function takeSeat(session: Session, whose: () => Promise<string>): Promise<'here' | 'moved' | 'no'> {
  const slots = closedSlots()
  if (slots.length) {
    const pk = await whose(), own = slots.find((a) => a.closed!.pk === pk)
    if (own?.id === activeId()) { if (!(await reopen(await db() as unknown as Any, session, pk))) return 'no'; markIn(); return 'here' }
    if (own) { const d = await openSlot(own.db); let ok = false; try { ok = await reopen(d as unknown as Any, session, pk) } finally { d.close() } if (ok) { moveToSlot(own.id); return 'moved' } }
    // somebody else: an empty slot of their own; the closed one stays as it is
    if (closedHere()) { moveToFresh(); await putNext(session); location.reload(); return 'moved' }
  }
  if (!(await claimEmpty(session))) return 'no'
  markIn()
  return 'here'
}
/** The person takes away what is kept of the closed account here. */
export async function discardClosed() { const d = await db(); await Promise.all(STORES.map((s) => d.clear(s))); clearClosed(); location.reload() }
