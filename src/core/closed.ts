// A closed account (docs/encrypted.md §16.6, 26 Dec: a steward's switch had cleared a member's only keys). Its session here was ended, but
// not by the person from another device: nobody else may destroy what a person keeps. So it stays in its slot, unopened: the session is
// gone; nothing connects or is sent; the start screen says so. The old device's key stays for ONE thing: asking the belfry, at each start
// and return, whether the person removed this device after all (a stolen laptop opened before the proof was out); then it clears itself.
// It opens again only when the SAME account signs in: a new session with a new device key, the old one gone in the same step. "Closed" means hidden by the app: it is NOT encrypted on the computer's disk.
import { isRecord } from './expenses'
import type { IDBPDatabase } from 'idb'
import { finalizeEvent, getPublicKey } from 'nostr-tools'
import { hexToBytes } from '@noble/hashes/utils'
import { BELFRY } from '../config'
import { belfryFetch } from './net'
import { proofOfDrop } from './enc/removed'
import { accounts, activeId, clearClosed, closedHere, closedSlots, discardActiveFor, dropClosed, forgetSnap, leave, markClosed, markIn, moveToFresh, moveToSlot, openSlot, putNext, STORES, type Closed } from './accounts'
import { claimEmpty, db, type OutboxItem } from './db'
import { heldAgain, PRIVATE } from './owner'
import { addTrace } from './conn'
import { setBack } from './back'
import type { Session } from './auth'

type Any = IDBPDatabase<any> // eslint-disable-line @typescript-eslint/no-explicit-any

/** This page's account closes: the session goes in one step with the word about it, then the page starts again. */
/** DEVICE: this device's key, for its one question. BELFRY: the belfry's key as it is known now: what is learnt later, over the same
 *  connection as an answer, never judges a list for a closed account (belfry-encryption, 26 Dec). */
export async function closeHere(c: Closed, device: string, belfry: string) {
  const tx = (await db()).transaction('kv', 'readwrite')
  void tx.store.delete('session'); void tx.store.put(c, 'closed'); if (device) void tx.store.put(device, 'closed-device'); if (belfry) void tx.store.put(belfry, 'closed-belfry')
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

/** A kept key without what the old device had signed for it (an aside key has its record in `rec`). */
const unsigned = (r: Record<string, unknown>): Record<string, unknown> => { if (!r || typeof r !== 'object') return r; const { unconfirmed: _a, unconfirmedGroup: _b, ...k } = r; return k.rec && typeof k.rec === 'object' ? { ...k, rec: unsigned(k.rec as Record<string, unknown>) } : k }

/** §16.6, what waited when it closed, by its age when the account is opened again: texts go when younger than a day, else they wait for
 *  Try again; what is made or taken back goes whatever its age; everything else sets a state and is dropped after a day. */
const DAY = 864e5, TOO_OLD = 'it was written more than a day before you signed in again. Try again sends it.'
const PRIVATE_TEXT = new Set([14, 15, 1301]), GROUP_TEXT = new Set([9, 1111]), WHATEVER_AGE = new Set([7, 5, 1010, 2100, 2103, 2110, 1068, 9007]), OF_A_GROUP = new Set([9000, 9001, 9002])
/** An expense's edit is a state others may have changed since (docs/expenses.md §2), unlike a message's */
const anyAge = (r: { kind: number; tags: string[][] }) => WHATEVER_AGE.has(r.kind) && !(r.kind === 1010 && isRecord(r))
/** said once the browser stands on this account's own keys (its line is among them) */
let after = () => { /* nothing waited */ }

/** ME signs in again: what was kept is theirs to open. The old device's own things don't come along: what it had sealed is dropped or
 *  written anew by this device, what it had asked and seen is asked and seen again, and the relays are read from the beginning (the
 *  envelopes for this new device are among what is new to it). The conversation keys stay. */
export async function reopen(d: Any, session: Session, me: string): Promise<boolean> {
  const tx = d.transaction([...STORES], 'readwrite'), kv = tx.objectStore('kv')
  const [names, vals, waiting] = await Promise.all([kv.getAllKeys(), kv.getAll(), tx.objectStore('outbox').getAll()])
  const all = new Map<string, unknown>(names.map((n, i) => [String(n), vals[i]])), c = all.get('closed') as Closed | undefined, owner = all.get('owner')
  if (all.get('session') || c?.pk !== me || (typeof owner === 'string' && owner !== me)) { await tx.done; return false }
  const again = heldAgain(all, waiting, me), nowMs = Date.now(), old = (sec: number) => nowMs - sec * 1000 > DAY
  const back = { sending: 0, unsent: again.lost, conv: undefined as string | undefined }, dropped: string[] = []
  // private messages, held again: the old device had sealed them, this one writes them anew
  const held = new Map(again.held)
  for (const [rid, h] of again.held) {
    const left = (all.get('dm-encout:' + rid) as { left?: string[] } | undefined)?.left, rest = left ? waiting.filter((o) => o.signed && left.includes(o.signed.id)) : []
    // the others have it, only the copy for my own devices waited: not unsent
    if (rest.length && rest.every((o) => { const to = o.signed!.tags.filter((t: string[]) => t[0] === 'p').map((t: string[]) => t[1]); return to.length > 0 && to.every((p: string) => p === me) })) { held.delete(rid); continue }
    if (anyAge(h.rumor as unknown as { kind: number; tags: string[][] })) continue
    if (!PRIVATE_TEXT.has(h.rumor.kind)) { if (old(h.rumor.created_at)) { held.delete(rid); dropped.push('kind ' + h.rumor.kind) } continue }
    if (old(h.rumor.created_at)) { held.set(rid, { ...h, old: true, enc: 'Not sent: ' + TOO_OLD }); if (!back.unsent++) back.conv = h.conv } else { back.sending++; back.conv ??= h.conv }
  }
  // nothing the old device had sealed or signed goes out any more; a private group's message of which only the sealed form is left is
  // counted and said
  const known = new Set([...all].flatMap(([k, v]) => (/^dm-encout:/.test(k) ? ((v as { left?: string[] }).left ?? []) : []))), sealed = (o: OutboxItem) => PRIVATE.has(o.kind) || (!!o.signed && o.signed.pubkey !== me)
  const keep: OutboxItem[] = []
  // a group made here that the relay doesn't have yet goes with ALL that was done to it since, in its order: its name, who is in it, that
  // it is private. Alone it would arrive open and without a name (§16.6). Nobody else can have changed it meanwhile
  const hOf = (o: OutboxItem) => o.tags.find((t) => t[0] === 'h')?.[1], made = new Set(again.keep.filter((o) => o.kind === 9007).map(hOf).filter(Boolean)), ofIts = (o: OutboxItem) => OF_A_GROUP.has(o.kind) && made.has(hOf(o))
  for (const o of again.keep) {
    if (sealed(o)) { if (o.kind === 8572 && o.tags.some((t) => t[0] === 'h') && !(o.signed && known.has(o.signed.id))) back.unsent++; continue }
    const k = { ...o, ...(o.signedOnce && o.signedOnce.pubkey !== me ? { signedOnce: undefined } : {}), ...(o.made?.sealed ? { made: undefined } : {}) }
    if (anyAge(o) || ofIts(o) || !old(o.created_at)) { if (GROUP_TEXT.has(o.kind)) back.sending++; keep.push(k) }
    else if (GROUP_TEXT.has(o.kind)) { back.unsent++; keep.push({ ...k, status: 'failed', error: 'error: Not sent: ' + TOO_OLD }) }
    // it sets a state: with today's date it would beat what others did meanwhile
    else dropped.push('kind ' + o.kind)
  }
  for (const n of names) if (/^(closed|closed-device|closed-belfry|enc-listed-by|enc-asked|enc-shared-by|enc-first-n|enc-first-screen|enc-answered|dm-encout:.*|dm-held:.*|dm-out:.*|read:.*|sealed:.*)$/.test(String(n))) void kv.delete(n)
  // the conversation keys stay; the envelopes the old device had signed for them, kept to be sent once more, don't
  for (const n of ['enc-keys', 'enc-aside']) { const l = all.get(n); if (Array.isArray(l)) void kv.put(l.map(unsigned), n) }
  void tx.objectStore('outbox').clear()
  for (const o of keep) void tx.objectStore('outbox').put(o)
  for (const [rid, h] of held) void kv.put(h, 'dm-held:' + rid)
  void kv.put(me, 'owner'); void kv.put(me, 'pubkey'); void kv.put(session, 'session')
  await tx.done
  for (const what of dropped) addTrace({ at: nowMs, what, steps: [], ms: 0, result: 'dropped: written more than a day before the account was opened again', tries: 0 })
  after = () => setBack(back)
  return true
}

/** Where the account PK, signing in on this start screen, belongs. 'here': its session is stored in this slot; 'moved': the browser goes
 *  to another slot, this page starts again; 'no': somebody was first. PK is asked for only when it decides something. */
export async function takeSeat(session: Session, whose: () => Promise<string>): Promise<'here' | 'moved' | 'no'> {
  const slots = closedSlots()
  if (slots.length) {
    const pk = await whose(), own = slots.find((a) => a.closed!.pk === pk)
    if (own?.id === activeId()) { if (!(await reopen(await db() as unknown as Any, session, pk))) return 'no'; markIn(); after(); return 'here' }
    if (own) { const d = await openSlot(own.db); let ok = false; try { ok = await reopen(d as unknown as Any, session, pk) } finally { d.close() } if (ok) { moveToSlot(own.id, after); return 'moved' } }
    // somebody else: an empty slot of their own; the closed one stays as it is
    if (closedHere()) { moveToFresh(); await putNext(session); location.reload(); return 'moved' }
  }
  if (!(await claimEmpty(session))) return 'no'
  markIn()
  return 'here'
}
/** The person takes away what is kept of the closed account here: its database, and all it left in the browser's own storage (drafts,
 *  notices, settings), or the next person to sign in here would find it. The page writes nothing more and starts again. */
export async function discardClosed() { const d = await db(); await Promise.all(STORES.map((s) => d.clear(s))); /* the address, and the panes' steps kept with it, name the conversation that was open by the person's key */ history.replaceState(null, '', location.pathname + location.search); if (!toSignedIn()) { dropClosed(activeId()); leave() } }
/** The slot the browser stands on is empty now: the account signed in on another one opens, if there is one. */
function toSignedIn(): boolean {
  const next = accounts().find((a) => a.id !== activeId() && (a.pubkey || a.in))
  if (!next) return false
  clearClosed(); discardActiveFor(next.id)
  return true
}

/** Every closed account of this browser: did its owner remove this device after all? The old key signs this question and nothing else.
 *  Cleared only by the same rule as an open one (§16.6): the belfry says 'you', and its signed lists prove it. */
let asking = false
export async function askWhileClosed(): Promise<void> {
  if (asking || !closedSlots().length || (typeof navigator !== 'undefined' && !navigator.onLine)) return
  asking = true
  try {
    for (const a of closedSlots()) {
      const d = await openSlot(a.db)
      let gone: { others: boolean } | null = null, at = 0
      try {
        const [secret, belfry, c] = await Promise.all([d.get('kv', 'closed-device'), d.get('kv', 'closed-belfry'), d.get('kv', 'closed')]) as [string | undefined, string | undefined, Closed | undefined]
        if (!c || typeof secret !== 'string' || !/^[0-9a-f]{64}$/.test(secret) || typeof belfry !== 'string') continue
        const sk = hexToBytes(secret), url = `${BELFRY.api}/sessions/removed`
        const auth = finalizeEvent({ kind: 27235, content: '', created_at: Math.floor(Date.now() / 1000), tags: [['u', url], ['method', 'GET']] }, sk)
        const r = await belfryFetch(url, { headers: { Authorization: 'Nostr ' + btoa(JSON.stringify(auth)) } })
        if (!r.ok) continue
        const j = await r.json() as { removed?: unknown; why?: unknown; list?: unknown; at?: unknown }
        if (j.removed !== true || j.why !== 'you') continue
        gone = proofOfDrop((await d.getAll('events')).filter((e: { kind: number }) => e.kind === 8570), j.list, belfry, c.pk, getPublicKey(sk))
        at = typeof j.at === 'number' ? j.at : 0
        if (gone) await Promise.all(STORES.map((s) => d.clear(s)))
      } catch { /* no answer: nothing changes */ } finally { d.close() }
      if (gone && a.id === activeId()) { noteRemoved({ at, others: gone.others }); if (toSignedIn()) { forgetSnap(a.id); return } }
      if (gone) { dropClosed(a.id); if (a.id === activeId()) { try { sessionStorage.setItem(REMOVED, JSON.stringify({ at, others: gone.others })) } catch { /* private mode */ } location.reload(); return } }
    }
  } finally { asking = false }
}
/** kept until it was read: a page may start again in between (not a belfry- key: it is no account's) */
export const noteRemoved = (r: { at: number; others?: boolean; by?: string }) => { try { sessionStorage.setItem(REMOVED, JSON.stringify(r)) } catch { /* private mode */ } }
export const forgetRemoved = () => { try { sessionStorage.removeItem(REMOVED) } catch { /* private mode */ } }
const REMOVED = 'removed-while-closed'
export function takeRemoved(): { at: number; others?: boolean; by?: string } | null { try { return JSON.parse(sessionStorage.getItem(REMOVED) ?? 'null') } catch { return null } }
