// Several accounts on this browser (board home/accounts; the lead's limits for the web, 2026-11-18):
// - on this belfry: real switches. Each account has its OWN IndexedDB (its session and so its own
//   client key, its events, its outbox, its blobs) and its own copy of this app's localStorage
//   keys; only one is live at a time. Switching saves the live keys of the one leaving, puts back
//   those of the one coming, and reloads the page: nothing of one account is ever in memory or on
//   screen for another, and an outbox item queued by A can only be sent by A's session.
// - other belfries: rows that open https://chat.<domain> (its domain, name and picture only).
// Only one account is connected at a time: no background connection, no dots for the others.
import { openDB } from 'idb'
import { keysOf } from './scope'
import { wellKnown } from './wellknown'
import { BELFRY, isOwnDomain } from '../config'

export interface Account {
  id: string
  /** its IndexedDB: the first account keeps the original name, so nothing moves for it */
  db: string
  pubkey?: string
  name?: string
  picture?: string
  email?: string
  /** its role or "Guest", as the row's second line */
  label?: string
  /** somebody is signed in here (known before their key is) */
  in?: boolean
  /** signed out, but not by the person: kept, and opened only for the same account (closed.ts) */
  closed?: Closed
}
export interface Closed { /** whose */ pk: string; why: 'app_off' | 'other'; at: number; name?: string; /** messages that wait, in a few words each */ waits: string[]; /** no other device of theirs was on the list, and keys are held here */ only: boolean }
export interface OtherBelfry { domain: string; name?: string; picture?: string }

const REG = 'belfry-accounts'
const ACTIVE = 'belfry-account'
const OTHERS = 'belfry-other-belfries'
const SNAP = 'belfry-accounts-ls:' // + id: the keys of an account that isn't live
const LEGACY_DB = 'osv-village'
/** Kept for the whole device, never swapped: which backend, the belfry's look and name, dev mode. */
// (belfry-enc-format: the belfry's encryption format belongs to the belfry, not to an account)
const DEVICE = new Set([REG, ACTIVE, OTHERS, 'osv-backend', 'osv-branding', 'belfry-community-name', 'osv-dev-mode', 'belfry-enc-format', 'belfry-enc-seen', 'belfry-old-dbs', 'belfry-logout-due'])
const mine = (k: string) => /^(belfry|osv)[-:]/.test(k) && !DEVICE.has(k) && !k.startsWith(SNAP)

const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d } catch { return d } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode */ } }

export const accounts = (): Account[] => read<Account[]>(REG, [])
export const otherBelfries = (): OtherBelfry[] => read<OtherBelfry[]>(OTHERS, [])
export const activeId = (): string => { try { return localStorage.getItem(ACTIVE) ?? 'a0' } catch { return 'a0' } }
export const active = (): Account => accounts().find((a) => a.id === activeId()) ?? { id: activeId(), db: activeId() === 'a0' ? LEGACY_DB : `${LEGACY_DB}-${activeId()}` }
/** The IndexedDB of the live account (db.ts opens this one). */
export const dbName = () => active().db

/** The live account, once signed in: who it is, for its row. Returns the other accounts of this
 *  browser that are the same person (signed in twice): an account is its key on this belfry, never
 *  the address typed to sign in (this browser holds one belfry: the page's). */
export function noteAccount(patch: Omit<Account, 'id' | 'db'>): Account[] {
  const cur = active()
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== ''))
  const list = accounts()
  const i = list.findIndex((a) => a.id === cur.id)
  const next: Account = { ...cur, ...clean }
  if (i >= 0) list[i] = next; else list.push(next)
  write(REG, list)
  setActive(cur.id)
  return list.filter((a) => a.id !== cur.id && !!a.pubkey && a.pubkey === next.pubkey)
}

/** A slot that isn't live and is the same person as the live one: its session was ended by the
 *  caller; its database, its saved keys and its row go (the live one stays). */
export async function dropSlot(id: string) {
  const a = accounts().find((x) => x.id === id)
  if (!a || id === activeId()) return
  write(REG, accounts().filter((x) => x.id !== id))
  try { localStorage.removeItem(SNAP + id) } catch { /* private mode */ }
  bury(a.db); sweep()
}

/** Which slot came first: a0 (the original), then by the time in their ids. */
export const slotAge = (id: string): number => (id === 'a0' ? 0 : parseInt(id.slice(1), 36) || Number.MAX_SAFE_INTEGER)

const ALREADY = 'belfry-already-signed-in'
/** "You're already signed in as <name>", once, after a second sign-in of the same person. */
export function takeAlready(): string {
  try { const v = sessionStorage.getItem(ALREADY) ?? ''; sessionStorage.removeItem(ALREADY); return v } catch { return '' }
}

function snapshot(id: string) {
  const out: Record<string, string> = {}
  try { for (const k of keysOf(localStorage)) if (mine(k)) out[k] = localStorage.getItem(k) ?? '' } catch { /* private mode */ }
  write(SNAP + id, out)
}
function clearLive() {
  for (const store of [localStorage, sessionStorage]) {
    try { for (const k of keysOf(store)) if (mine(k)) drop(store, k) } catch { /* private mode */ }
  }
}
function restore(id: string) {
  const snap = read<Record<string, string>>(SNAP + id, {})
  try { for (const [k, v] of Object.entries(snap)) (rawSet ?? localStorage.setItem).call(localStorage, k, v); // (the incoming account's own)
    localStorage.removeItem(SNAP + id) } catch { /* private mode */ }
}
function setActive(id: string) { try { localStorage.setItem(ACTIVE, id) } catch { /* private mode */ } }

// another tab of this app on the old account goes too (an older version of the app only listens here)
const chan = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('belfry-accounts') : null
if (chan) chan.onmessage = (m) => { if (stillHere() && (m.data as { active?: string })?.active !== openedAs) location.reload() }
const reload = () => { ownWay = left = true; chan?.postMessage({ active: activeId() }); location.hash = ''; location.reload() }

/** Switch to another account of this belfry: its keys back, a full reload. */
export function switchTo(id: string) {
  if (id === activeId() || !accounts().some((a) => a.id === id)) return
  snapshot(activeId())
  clearLive()
  restore(id)
  setActive(id)
  reload()
}

/** A username as an account QR names it (chat.<domain>/login/<username>; Join.tsx's rule). */
export const LOGIN_USER = /^[a-z0-9](?:[a-z0-9._-]{0,28}[a-z0-9])?$/
/** A new, empty account slot (its own IndexedDB): the reload shows this belfry's sign-in. No
 *  pending invite, guest note or draft of the one before comes along. LOGIN_AS (a scanned account
 *  QR): its Log in opens with <username>@<domain> filled in. */
export function addAccount(loginAs = '') {
  const cur = active()
  if (!accounts().some((a) => a.id === cur.id)) write(REG, [...accounts(), cur])
  snapshot(cur.id)
  clearLive()
  const id = 'a' + Date.now().toString(36)
  write(REG, [...accounts(), { id, db: `${LEGACY_DB}-${id}` }])
  setActive(id)
  if (!LOGIN_USER.test(loginAs)) return reload()
  ownWay = left = true
  chan?.postMessage({ active: activeId() })
  location.hash = '#/login/' + loginAs
  location.reload()
}

// ---- signing out (26 Dec: a second tab stayed signed in, and its things could reach the next person) ------------------------
// The account of this browser is a slot: an id, with its own database and its own keys. A page belongs to the slot it opened as.
// Signing out moves the browser to another slot FIRST (the next account, else a new empty one): from that moment every page of the
// old one can tell, asleep or not, and reads, signs, sends and stores nothing more. The old database is emptied and deleted behind
// it; nobody waits for that (a deletion waits for every page that has it open).
const openedAs = activeId()
let left = false
/** This page's account is not the browser's any more: signed out or changed, here or in another tab. */
export const notHere = () => left || activeId() !== openedAs
const leaving = new Set<() => void>()
/** F runs when this page has to go (its connections, its database). */
export const whenLeaving = (f: () => void) => { leaving.add(f) }
/** This page goes: nothing more is written, its connections close, nothing stays on screen; it starts again as whoever is here now. */
export function leave() {
  if (typeof document === 'undefined') return
  const first = !left
  left = true
  if (!first) return
  for (const f of leaving) try { f() } catch { /* the others too */ }
  document.getElementById('root')?.replaceChildren()
  try { for (const k of keysOf(sessionStorage)) if (mine(k)) drop(sessionStorage, k) } catch { /* private mode */ }
  location.reload()
}
/** Every use of the database, the key and the connections asks this first. */
export function stillHere(): boolean { if (!notHere()) return true; if (!ownWay) leave(); return false }
/** this page itself is signing out or changing account: it finishes that, then goes */
let ownWay = false
export const signingOut = () => ownWay

const rawSet = typeof Storage === 'undefined' ? undefined : Storage.prototype.setItem, rawRemove = typeof Storage === 'undefined' ? undefined : Storage.prototype.removeItem
/** What this module itself takes away, whoever the browser stands on by then. */
const drop = (store: Storage, k: string) => (rawRemove ?? store.removeItem).call(store, k)
// (the sign-in on its way, and the channel to open after it, belong to whoever signs in next)
const FOR_NEXT = new Set(['osv-oauth-flow', 'belfry-open-channel', 'belfry-back'])
if (rawSet) Storage.prototype.setItem = function (this: Storage, k: string, v: string) { if (mine(String(k)) && !FOR_NEXT.has(String(k)) && notHere()) return; rawSet.call(this, k, v) }
// (nor does it take away the next person's key of the same name)
if (rawRemove) Storage.prototype.removeItem = function (this: Storage, k: string) { if (this === localStorage && mine(String(k)) && !FOR_NEXT.has(String(k)) && notHere()) return; rawRemove.call(this, k) }
if (typeof window !== 'undefined') {
  const look = () => { if (document.visibilityState === 'visible' || !document.hidden) stillHere() }
  addEventListener('storage', (e) => { if (e.key === ACTIVE || e.key === null) stillHere(); else if (e.key === REG && !!closedHere() !== openedClosed) leave() }) // (closed, or opened again, in another tab)
  addEventListener('pageshow', (e) => { if (e.persisted && left) location.reload(); else stillHere() }) // the browser's Back: a page from its memory
  for (const t of ['focus', 'online']) addEventListener(t, look)
  for (const t of ['visibilitychange', 'resume']) document.addEventListener(t, look)
}

// ---- closed accounts (closed.ts) ---------------------------------------------------------------------------------------------
export const closedHere = () => active().closed
export const closedSlots = () => accounts().filter((a) => a.closed)
const openedClosed = !!closedHere()
export function markClosed(closed: Closed) { const cur = active(); write(REG, [...accounts().filter((a) => a.id !== cur.id), { id: cur.id, db: cur.db, closed }]) }
/** The keys kept aside for slot ID go. */
export const forgetSnap = (id: string) => { try { localStorage.removeItem(SNAP + id) } catch { /* private mode */ } }
/** A closed account that cleared itself is no longer listed (the slot the browser stands on stays, empty). */
export function dropClosed(id: string) { try { localStorage.removeItem(SNAP + id) } catch { /* private mode */ } if (id === activeId()) { clearLive(); clearClosed(); return } const a = accounts().find((x) => x.id === id); write(REG, accounts().filter((x) => x.id !== id)); if (a) { bury(a.db); sweep() } }
export function clearClosed() { const cur = active(); write(REG, accounts().map((a) => (a.id === cur.id ? { id: a.id, db: a.db } : a))) }
/** The browser stands on slot ID (somebody's session was just put there); an empty slot left behind goes, a closed one stays. */
export function moveToSlot(id: string, then?: () => void) {
  const cur = active()
  if (cur.closed) snapshot(cur.id); else bury(cur.db)
  clearLive()
  write(REG, accounts().filter((a) => a.id !== cur.id || a.closed).map((a) => (a.id === id ? { id: a.id, db: a.db, in: true } : a)))
  restore(id); setActive(id); then?.(); reload()
}
/** The browser stands on a new empty slot; the closed one here stays. The caller puts the session there and loads the page again. */
export function moveToFresh() {
  const cur = active(), slot = freshSlot()
  snapshot(cur.id); ownWay = left = true; clearLive()
  write(REG, [...accounts(), slot]); setActive(slot.id); chan?.postMessage({ active: slot.id })
}

/** Databases that are to go: deleted now, or at a later start when a page still has them open. */
const DEAD = 'belfry-old-dbs'
const bury = (name: string) => write(DEAD, [...new Set([...read<string[]>(DEAD, []), name])])
export function sweep() {
  for (const name of read<string[]>(DEAD, [])) {
    if (accounts().some((a) => a.db === name) || active().db === name) continue
    try { const q = indexedDB.deleteDatabase(name); q.onsuccess = () => write(DEAD, read<string[]>(DEAD, []).filter((x) => x !== name)) } catch { /* the next start */ }
  }
}
const freshSlot = (): Account => { const id = 'a' + Date.now().toString(36); return { id, db: `${LEGACY_DB}-${id}` } }

/** The live account leaves this browser: its keys go, and the browser stands on the next account (FRESH: always on an empty slot).
 *  Every other tab goes at once. The caller empties the database, then calls sweep(). */
export function moveOut(fresh = false): { another: boolean } {
  const cur = active()
  const rest = accounts().filter((a) => a.id !== cur.id)
  for (const a of rest) if (!a.pubkey && !a.in && !a.closed) bury(a.db)
  const known = rest.filter((a) => a.pubkey || a.in), kept = rest.filter((a) => a.closed)
  ownWay = left = true
  clearLive()
  try { localStorage.removeItem(SNAP + cur.id) } catch { /* private mode */ }
  bury(cur.db)
  const next = fresh ? undefined : known[0]
  if (next) { write(REG, [...known, ...kept]); restore(next.id); setActive(next.id) } else { const slot = freshSlot(); write(REG, [...known, ...kept, slot]); setActive(slot.id) }
  chan?.postMessage({ active: activeId() })
  return { another: !!next }
}
/** Somebody signed in on this slot: a start screen in another tab of the same slot opens as they. Only a hint, set once the session is
 *  stored: whether somebody is signed in is what the database says (db.ts claimEmpty). */
export function markIn() { const cur = active(); write(REG, [...accounts().filter((a) => a.id !== cur.id), { ...cur, closed: undefined, in: true }]) }
/** The database answered: nobody is signed in on this slot. A mark left on it (an older version, a database the browser threw away) goes. */
export function unmark() { const cur = active(); if (takenHere()) write(REG, accounts().map((a) => (a.id === cur.id ? { id: a.id, db: a.db } : a))) }
export const takenHere = () => { const a = accounts().find((x) => x.id === activeId()); return !!a && (!!a.in || !!a.pubkey) }

/** An account's database, by itself (not the live connection): for what a page does with another slot. */
export const openSlot = (name: string) => openDB(name, 1, { upgrade(x) { for (const n of ['events', 'outbox', 'blobs', 'kv']) x.createObjectStore(n, n === 'events' ? { keyPath: 'id' } : n === 'outbox' ? { keyPath: 'localId' } : undefined) } })
export const STORES = ['events', 'outbox', 'blobs', 'kv'] as const
export async function emptyDb(name: string) {
  const d = await openSlot(name)
  try { await Promise.all(STORES.map((s) => d.clear(s))) } finally { d.close() }
}
/** The session of who comes next, into the slot the browser stands on now. */
export async function putNext(session: unknown) {
  const d = await openSlot(active().db)
  try { await d.put('kv', session, 'session') } finally { d.close() }
  markIn()
}

/** What account A's own database keeps under KEY (its session, for "Forget this device"). */
export async function readOf<T>(a: Account, key: string): Promise<T | undefined> {
  try {
    const d = await openDB(a.db, 1, { upgrade(x) { for (const n of ['events', 'outbox', 'blobs', 'kv']) x.createObjectStore(n, n === 'events' ? { keyPath: 'id' } : n === 'outbox' ? { keyPath: 'localId' } : undefined) } })
    try { return (await d.get('kv', key)) as T | undefined } finally { d.close() }
  } catch { return undefined }
}
/** How many writes wait in account A's own outbox (a duplicate slot holding some is never dropped:
 *  it merges on a later start, once they went out). Unknown counts as waiting. */
export async function outboxCountOf(a: Account): Promise<number> {
  try {
    const d = await openDB(a.db, 1, { upgrade(x) { for (const n of ['events', 'outbox', 'blobs', 'kv']) x.createObjectStore(n, n === 'events' ? { keyPath: 'id' } : n === 'outbox' ? { keyPath: 'localId' } : undefined) } })
    try { return await d.count('outbox') } finally { d.close() }
  } catch { return 1 }
}
/** Does slot A hold conversation keys that slot B lacks? They may be the last ones: A is then never dropped. Unknown counts as yes. */
export async function keysOnlyIn(a: Account, b: Account): Promise<boolean> {
  const of = async (x: Account) => { const d = await openSlot(x.db); try { return new Set((((await d.get('kv', 'enc-keys')) as { K?: string }[] | undefined) ?? []).map((k) => k?.K)) } finally { d.close() } }
  try { const [x, y] = [await of(a), await of(b)]; return [...x].some((k) => !y.has(k)) } catch { return true }
}

/** Every account of this browser (the live one too, even before it was noted). */
export const allAccounts = (): Account[] => { const l = accounts(); return l.some((a) => a.id === activeId()) ? l : [active(), ...l] }

/** "Forget this device": every account, every belfry row, every key (the caller ends each
 *  account's session first). */
export function forgetAll(): string[] {
  const dbs = [...new Set([LEGACY_DB, ...accounts().map((a) => a.db), active().db, ...read<string[]>(DEAD, [])])]
  ownWay = left = true
  for (const store of [localStorage, sessionStorage]) {
    try { for (const k of keysOf(store)) if (/^(belfry|osv)[-:]/.test(k) && k !== 'osv-backend') drop(store, k) } catch { /* private mode */ }
  }
  const slot = freshSlot()
  write(DEAD, dbs); write(REG, [slot]); setActive(slot.id)
  chan?.postMessage({ active: slot.id })
  return dbs
}

/** Leave the live account slot for account ID and throw the slot away: one nobody signed in to
 *  (Add an account, then back), or a second slot of the same person (signed in twice). */
export function discardActiveFor(id: string, already = '') {
  const cur = active()
  if (cur.id === id || !accounts().some((a) => a.id === id)) return
  if (cur.closed) return switchTo(id) // (kept)
  write(REG, accounts().filter((a) => a.id !== cur.id))
  bury(cur.db)
  clearLive()
  if (already) try { sessionStorage.setItem(ALREADY, already) } catch { /* private mode */ }
  restore(id)
  setActive(id)
  reload()
}

// ---- other belfries ---------------------------------------------------------------------------

/** "belfry.example.org", "https://chat.example.org/…" → "example.org"; null when it isn't a domain. */
export function domainOf(input: string): string | null {
  let s = input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '')
  if (/^(chat|belfry)\.[^.]+\.[^.]+/.test(s)) s = s.replace(/^(chat|belfry)\./, '')
  if (s.length > 253 || !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) return null
  return s
}

/** Another belfry by its address: listed only when its /.well-known/belfry.json answers. */
export async function addOtherBelfry(input: string): Promise<OtherBelfry> {
  const domain = domainOf(input)
  if (!domain) throw new Error('That isn’t a belfry’s address, like example.org.')
  if (isOwnDomain(domain)) throw new Error('That is this belfry: add another account here instead.')
  let j: Record<string, unknown>
  try {
    const r = await wellKnown(domain, 'belfry.json') // SRV-129: the root, else belfry.<domain>
    if (!r.ok) throw new Error()
    j = await r.json()
  } catch { throw new Error(`No belfry answers at ${domain}.`) }
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined)
  // a belfry with several names (belfry.json "domains"): the name asked may be one of them; the
  // row is the primary, and one row per belfry whichever of its names was typed
  const ds = (j.domains && typeof j.domains === 'object' ? j.domains : {}) as Record<string, unknown>
  const primary = typeof ds.primary === 'string' && ds.primary ? ds.primary.toLowerCase() : typeof j.domain === 'string' ? j.domain.toLowerCase() : ''
  const names = new Set([primary, typeof j.domain === 'string' ? j.domain.toLowerCase() : '',
    ...[ds.also, ds.redirects].flatMap((l) => (Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase()) : []))].filter(Boolean))
  if (!primary || !names.has(domain) || !domainOf(primary)) throw new Error(`No belfry answers at ${domain}.`)
  if ([...names].some(isOwnDomain)) throw new Error('That is this belfry: add another account here instead.')
  const pic = str(j.picture ?? j.logo, 500)
  const b: OtherBelfry = { domain: primary, name: str(j.name, 80), picture: pic && /^https:\/\//.test(pic) ? pic : undefined }
  write(OTHERS, [...otherBelfries().filter((x) => !names.has(x.domain)), b])
  return b
}
export const removeOtherBelfry = (domain: string) => write(OTHERS, otherBelfries().filter((x) => x.domain !== domain))
