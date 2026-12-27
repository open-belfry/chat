// Encrypted conversations, format 3, on this device (docs/encrypted.md with §16–§20): the device
// lists of the people I talk to, the conversation keys this device holds, opening 8572s for dm.ts
// and encrypting what it sends. People conversations (private messages, group messages, Notes);
// private groups come later. Writing format 3 only when belfry.json says so (access.ts); reading
// always. Every signed-in chat session runs it, guests too (the lead's ruling: they are devices).
//
// Keys live in this account's own database (kv 'enc-keys'), never localStorage, never logged.
import { appInFront } from '../scope'
import { stillHere } from '../accounts'
import { belfryFetch } from '../net'
import { b64json } from '../b64'
import { hideWaitingCopy } from '../receiptscore'
import { PRIV_RECEIPT_KIND, takeGroupReceipt } from '../privreceipts'
import { asReceiptCopy } from '../receiptscore'
const receiptCopy = <T extends { tags: string[][] }>(e: T, receipt: boolean): T => (receipt ? { ...e, tags: asReceiptCopy(e.tags) } : e)
import { metadataPinned, relaySelf } from '../relayself'
import { groupOfKey, PackKeys, type Place } from './packkeys'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'
import { finalizeEvent, getPublicKey, nip19, type Filter, type NostrEvent } from 'nostr-tools'
import { BELFRY } from '../../config'
import { belfryGroupsKey, belfryNostrKey, encryptedFormat, loadAccessInfo, onAccessInfo } from '../access'
import { kvGet, kvSet } from '../db'
import { addEvents, all, outboxItems, recheck, setRefuse, subscribe } from '../store'
import { allGroups, group as groupOf, setEncryptedHere } from '../model'
import { isRecord } from '../expenses'
import { connectionOf, enqueueSigned, me, onEose, onOutbox, queryPaged, setEncryptsFiles, setExtraGroupsFilters, setExtraMainFilters, setGroupWrap, setPagedMainFilters, setStreams, testHold } from '../sync'
import { sinceOf } from '../catchup'
import { proofOfDrop } from './removed'
import * as E from './core'
import { isKeyedGroup, openKeyed, startThreads, threadsMaybeChanged, keyedStill, wrapKeyed } from './threads'
import { ensureMyHostsGroups } from '../applications'

let device: { secret: Uint8Array; pub: string } | null = null
let startedAt = 0
/** The device key of this session (public), once started. */
export const encDevice = () => device?.pub ?? ''
/** Format 3 is what this belfry writes (known: belfry.json or this device's memory of it). */
export const writesFormat3 = () => encryptedFormat() === 3
/** Started and writing format 3. */
export const encOn = () => !!device && writesFormat3()

// ---- keys this device holds ------------------------------------------------------------------

interface KeyRec extends E.HeldKey {
  /** the people of the conversation (people keys) */ people?: string[]
  /** a key this device made whose envelopes the outbox hasn't confirmed yet: sent again before
   *  the next message that uses it (the review's P2.1) */ unconfirmed?: NostrEvent[]
  /** what rebuilds those envelopes for the SAME key with fresh dates (N1): its rumor and recipients */
  made?: { rumor: E.Rumor; per: { account: string; devices: string[] }[] }
  /** a people key's rumor as received (what a key pack hands on, §7.5) */ rumor?: E.Rumor
  /** a group key from a key pack: packkeys.ts */ pack?: 'new' | 'held'
  /** a group key's entry set as its maker claims it (adopted only once the entries add up: P1.3) */ claimed?: string
  /** a group key I made whose envelopes aren't confirmed out (P2.2) */ unconfirmedGroup?: { kind: number; created_at: number; tags: string[][]; content: string }[]
}
const keys = new Map<string, KeyRec>() // K → key
/** Group keys from key packs: set aside until the relay says whose group it is (packkeys.ts). */
const packs_ = new PackKeys<KeyRec>(keys, (k) => envelopeOf(k))
const byAlias = new Map<string, string>() // alias(K, me) → K
/** Conversations (peopleId) known to be encrypted here, with the date of their first key (§17.2, §18.6). */
const encConvs = new Map<string, number>()
const KV_KEYS = 'enc-keys', KV_CONVS = 'enc-convs'
const lockOr = <T,>(f: () => Promise<T>): Promise<T> => (navigator.locks?.request ? navigator.locks.request('belfry-enc-' + me(), f) as Promise<T> : f())
/** Saved merged with what another tab of this device saved (never last-writer-wins). */
async function saveKeys(without: string[] = []) {
  await lockOr(async () => {
    for (let i = 0; i < 2; i++) {
      try {
        for (const r of (await kvGet<KeyRec[]>(KV_KEYS)) ?? []) if (r && E.isKey(r.K) && E.isKey(r.k) && !without.includes(r.K)) holdKey(r)
        const convs = (await kvGet<[string, number][]>(KV_CONVS)) ?? []
        for (const [c, at] of Array.isArray(convs) ? convs : []) if (typeof c === 'string' && typeof at === 'number') noteConv(c, at)
        await kvSet(KV_KEYS, [...keys.values()])
        await kvSet(KV_CONVS, [...encConvs.entries()])
        return
      } catch { await new Promise((r) => setTimeout(r, 1000)) } // once more, then kept in memory
    }
  })
}
function noteConv(conv: string, at: number) {
  const was = encConvs.get(conv)
  if (was === undefined || at < was) { encConvs.set(conv, at); if (conv.startsWith('g:')) queueMicrotask(() => recheck()) } // a group's first key: clear events after it go (§17.2)
}
function holdKey(r: KeyRec) {
  if (r.group && !r.pack) packs_.enveloped(r.K) // from the group itself (or made here)
  const had = keys.get(r.K)
  if (had) { // §17.12: the first valid declaration of a K fixes its people; unconfirmed may clear or live envelope upgrade pack metadata
    let updated = false
    if (had.unconfirmed && !r.unconfirmed) { delete had.unconfirmed; updated = true }
    if (had.unconfirmedGroup && !r.unconfirmedGroup) { delete had.unconfirmedGroup; updated = true }
    if (!had.mine && r.mine) { had.mine = true; updated = true }
    if (!had.lists && r.lists) { had.lists = r.lists; updated = true }
    if (!had.claimed && r.claimed) { had.claimed = r.claimed; updated = true }
    return updated
  }
  keys.set(r.K, r)
  byAlias.set(E.alias(r.K, me()), r.K)
  noteConv(r.conv, r.at) // (a group's too, as 'g:<id>': its first key's date, §17.2)
  return true
}
/** How many conversation keys this device holds (tests, Diagnostics). */
export const encKeyCount = () => keys.size

// ---- device lists --------------------------------------------------------------------------

let partners: string[] = []
/** The people I talk to (dm.ts): their lists are kept on the live subscription. */
export function setEncPartners(ps: string[]) {
  const next = [...new Set(ps)].sort()
  if (next.join() === partners.join()) return
  partners = next
  if (device) setExtraMainFilters(filters, 'enc')
}
/** What waits here for somebody's lists: its id → those accounts. They are followed live only while it waits (§28): a stranger's
 *  junk never keeps a place. */
const following = new Map<string, Set<string>>()
const followed = () => { const out = new Set<string>(); for (const l of following.values()) for (const a of l) { out.add(a); if (out.size >= 50) return [...out] } return [...out] }
// asked per account at once, then after 10 s, 30 s, 2 min, and every 10 min (docs/encrypted.md §28); one read answers for everything waiting
const ASK_AGAIN = [10_000, 30_000, 120_000, 600_000]
const asks = new Map<string, { at: number; n: number; conn: number; top?: string }>()
const nowMs = () => performance.now() // never this device's date: it can be set back meanwhile
const topOf = (a: string) => { const c = chainOnly(a); return c && E.current(c).id }
/** When A may be asked for again. The steps start over when its newest list changed, on a new connection, or after a quiet time;
 *  never because something new names it (anybody can send that). */
const askDue = (a: string) => {
  const w = asks.get(a)
  if (!w || w.conn !== connectionOf('main')) return 0
  return w.at + (w.top !== topOf(a) ? ASK_AGAIN[0] : ASK_AGAIN[Math.min(w.n, ASK_AGAIN.length - 1)])
}
// one read at a time, a second apart at least, at most 200 accounts in it: it answers for everything that waits
const toAsk = new Set<string>()
let asking = false, askedLast = -Infinity, pumpTimer: ReturnType<typeof setTimeout> | null = null
function pump() {
  if (asking || pumpTimer || !toAsk.size) return
  const wait = askedLast + 1000 - nowMs()
  if (wait > 0) { pumpTimer = setTimeout(() => { pumpTimer = null; pump() }, wait); return }
  const batch = [...toAsk].slice(0, 200)
  for (const a of batch) toAsk.delete(a)
  asking = true
  askedLast = nowMs()
  void readLists(batch, 5000).catch(() => false).then((ok) => { asking = false; if (ok) void lookAgain(); pump() }) // (one that failed: the timer, or the next connection)
}
let askTimer: ReturnType<typeof setTimeout> | null = null, askAt = Infinity
function askAgainAt(at: number) {
  if (askTimer && askAt <= at) return
  if (askTimer) clearTimeout(askTimer)
  askAt = at
  askTimer = setTimeout(() => { askTimer = null; askAt = Infinity; void lookAgain() }, Math.max(1000, at - nowMs()))
}
/** What waits for somebody's lists (envelopes, packs, group messages, dm.ts's) is judged again. */
async function lookAgain() {
  if (!device || !following.size) return
  await takeEnvelopes()
  void openGroupMessages()
  keyListeners.forEach((l) => l())
}
// whom the live subscription follows changed: renewed at most every 10 s, whatever comes in (each renewal reads the lists again)
let refollowAt = -Infinity, refollowTimer: ReturnType<typeof setTimeout> | null = null
function refollow() {
  if (!device || refollowTimer) return
  refollowTimer = setTimeout(() => { refollowTimer = null; refollowAt = nowMs(); if (followed().some((a) => !partners.includes(a) && a !== me())) setExtraMainFilters(filters, 'enc') }, Math.max(1500, refollowAt + 10_000 - nowMs()))
}
const MAX_NAMED = 20 // accounts one thing can have asked for
/** WHAT waits for ACCOUNTS' lists: they are read, and followed while it waits. */
function want(accounts: string[], what: string) {
  const had = new Set(followed()), mine = following.get(what) ?? new Set<string>()
  for (const a of accounts) if (E.isKey(a) && mine.size < MAX_NAMED) mine.add(a)
  following.set(what, mine)
  if (!belfry() || !mine.size) return
  if ([...mine].some((a) => !had.has(a) && !partners.includes(a) && a !== me())) refollow()
  const now = nowMs(), conn = connectionOf('main')
  for (const a of mine) if (askDue(a) <= now) {
    const w = asks.get(a), top = topOf(a)
    asks.set(a, { at: now, n: w && w.conn === conn && w.top === top && now - w.at <= 2 * ASK_AGAIN[3] ? w.n + 1 : 0, conn, top })
    toAsk.add(a)
  }
  askAgainAt(Math.min(...[...mine].map(askDue)))
  pump()
}
/** WHAT is decided: nothing is followed or kept for it. */
const letGo = (what: string) => { following.delete(what); waitsSince.delete(what) }
const belfry = () => belfryNostrKey()

// the review's P2.5: what is known of a list counts only after one complete read of it on this connection
const listsRead = new Map<string, { conn: number; began: number }>() // account → connection + when the read BEGAN (nowMs)
const readOnThisConnection = (a: string) => listsRead.get(a)?.conn === connectionOf('main')
/** When something that can't be accepted yet was first judged here (its id → nowMs): never its own date, a sender's clock says nothing. */
const waitsSince = new Map<string, number>()
/** §28: has a whole read of ACCOUNT's lists, on this connection, BEGUN after WHAT was here? A device added since the last read is on no
 *  list held here (25 Dec: Android dropped its messages for good). When not: it is asked for, and WHAT waits. */
function readSince(what: string, account: string): boolean {
  const at = waitsSince.get(what)
  if (at === undefined) waitsSince.set(what, nowMs())
  const r = listsRead.get(account)
  if (at !== undefined && r && r.conn === connectionOf('main') && r.began >= at) return true
  want([account], what)
  return false
}
/** WHAT can't be accepted by the lists of ACCOUNT held here. 'wait': read again (asked for here), or the lists have a gap;
 *  'final': a read since names no such device, refused; 'none': a read since finds no list at all: nothing more is asked for it, and it
 *  isn't stored as refused (a list that comes, or the next start, judges it again).
 *  Asked in the same synchronous stretch in which the lists were looked at, never after an await: a read that ends in between would count
 *  for a judgement made on the older lists, and the message would be lost (the iPhone's race, 25 Dec). */
function verdictOf(what: string, account: string): 'wait' | 'final' | 'none' {
  if (chainFor(account) === E.SERVICE) return 'final' // the belfry's own keys: no list to read
  if (!readSince(what, account)) return 'wait'
  const c = chainOnly(account)
  if (c?.gaps) { want([account], what); return 'wait' }
  following.delete(what) // (since when it was here is kept: what is judged again on every change isn't asked for again)
  return c ? 'final' : 'none'
}
/** Read ACCOUNTS' lists whole; true when the read completed (they count as known on this connection). */
async function readLists(accounts: string[], ms: number): Promise<boolean> {
  if (!belfry() || !accounts.length) return false
  const conn = connectionOf('main'), began = nowMs()
  const got = await queryPaged('main', [{ kinds: [E.LIST], authors: [belfry()], '#p': accounts }], ms, 20, ms).catch(() => null)
  if (!got || connectionOf('main') !== conn) return false
  addEvents(got)
  for (const a of accounts) if (!(listsRead.get(a)?.conn === conn && listsRead.get(a)!.began > began)) listsRead.set(a, { conn, began })
  return true
}

// chains are verified once per change of the store, per account (the review's P3)
let chainCache: { list: unknown; map: Map<string, E.Chain | undefined> } = { list: null, map: new Map() }
/** §17.1 + §20: ACCOUNT's devices: its chain; SERVICE only for the belfry key and the groups key
 *  (their own device); undefined when no list is known (Held). */
export function chainFor(account: string): E.Devices {
  if (account && (account === belfry() || account === belfryGroupsKey())) return E.SERVICE
  if (!belfry()) return undefined
  const list = all(me())
  if (chainCache.list !== list) chainCache = { list, map: new Map() }
  if (!chainCache.map.has(account)) chainCache.map.set(account, E.chainOf(list.filter((e) => e.kind === E.LIST), belfry(), account) ?? undefined)
  return chainCache.map.get(account)
}
const chainOnly = (a: string): E.Chain | undefined => { const c = chainFor(a); return c && c !== E.SERVICE ? c : undefined }

let chatSessions = 0
/** How many chat sessions my /api/me/sessions lists (the ruling: 'full' vs 'not yet'). */
export const setChatSessions = (n: number) => { chatSessions = n }
/** This device on its own account's current list; 'full': twenty devices and not listed (§17.4). */
export function listedHere(): 'yes' | 'not_yet' | 'held' | 'full' {
  const c = chainOnly(me())
  if (c && device && E.current(c).devices.includes(device.pub)) return 'yes'
  if (c && E.current(c).devices.length >= E.MAX_LIST && chatSessions >= E.MAX_LIST) return 'full'
  return Date.now() - startedAt < 60_000 ? 'not_yet' : 'held' // §3: "isn't set up for encrypted messages yet" after 60 s
}

function encSince(): number {
  // the live subscription from the last read that finished (catchup.ts); what lies before comes in pages
  return sinceOf('m:enc') ?? 0
}
function listAccounts(m: string): string[] {
  const others = [...new Set([...partners, ...followed()])].filter((a) => a !== m).slice(0, 200)
  return [m, ...others]
}
function filters(): Filter[] {
  if (!device || !belfry()) return []
  const m = me()
  const since = encSince() // §17.11: ordinary catch-up (people only, excludes private-group #h)
  return [
    { kinds: [E.LIST], authors: [belfry()], '#p': listAccounts(m) },
    { kinds: [E.KEY, E.MSG, E.PACK], '#p': [m], since },
    { kinds: [E.ASK, E.ANSWER], '#p': [m] },
  ]
}

// ---- start -----------------------------------------------------------------------------------

let saidReads = false
const KV_READS = 'enc-said-reads'
async function sayReads() {
  if (!device || (await kvGet<string>(KV_READS).catch(() => undefined)) === device.pub) return
  const ev = finalizeEvent({ kind: 30078, created_at: Math.floor(Date.now() / 1000), tags: [['d', 'belfry:device:reads'], ['v', '3']], content: '' }, device.secret)
  await enqueueSigned('main', ev)
  await kvSet(KV_READS, device.pub).catch(() => {})
}
let loading: Promise<void> | null = null
/** Resolved once this device's keys and encrypted conversations are loaded (at once when the runtime doesn't run). */
export const whenEncLoaded = () => loading ?? Promise.resolve()
// the re-read's P1-4: old-style wraps wait until a complete read of my envelopes and messages on this connection
let caughtUpOn = -2, catchingUp = false, lastTry = 0
export const encCaughtUp = () => caughtUpOn === connectionOf('main')
/** How many envelopes and messages can't be judged yet (a device list has to be read first). */
export const encWaits = () => following.size
/** Start that read once per connection (a failed one again after 10 s); dm.ts processes again
 *  when it completed (onEncKeys). */
export function ensureEncCaughtUp() {
  if (!device || catchingUp || encCaughtUp() || Date.now() - lastTry < 10_000) return
  catchingUp = true
  lastTry = Date.now()
  const conn = connectionOf('main')
  void queryPaged('main', [{ kinds: [E.KEY, E.MSG], '#p': [me()] }], 8000, 1000, 60000).then(async (got) => {
    catchingUp = false
    if (!got) { setTimeout(() => keyListeners.forEach((l) => l()), 10_500); return } // tried again at the next process
    addEvents(got)
    await takeEnvelopes()
    caughtUpOn = conn
    keyListeners.forEach((l) => l())
  }, () => { catchingUp = false })
}

export function startEnc(clientSecret: string): Promise<void> {
  if (device || !/^[0-9a-f]{64}$/.test(clientSecret)) return whenEncLoaded()
  loading = startEncNow(clientSecret)
  return loading
}
async function startEncNow(clientSecret: string) {
  const secret = hexToBytes(clientSecret)
  device = { secret, pub: getPublicKey(secret) }
  startedAt = Date.now()
  // ENC-63/64: the hosts' group keys and the event threads (pod-hosts- / pod-apply-)
  startThreads(device, { chainFor, readLists })
  await testHold('enc-keys')
  for (const r of (await kvGet<KeyRec[]>(KV_KEYS).catch(() => undefined)) ?? []) if (r && E.isKey(r.K) && E.isKey(r.k)) holdKey(r)
  const convs = (await kvGet<[string, number][]>(KV_CONVS).catch(() => undefined)) ?? []
  for (const [c, at] of Array.isArray(convs) ? convs : []) if (typeof c === 'string' && typeof at === 'number') noteConv(c, at)
  for (const a of (await kvGet<{ rec: KeyRec; from: string }[]>(KV_ASIDE).catch(() => undefined)) ?? []) if (a?.rec && E.isKey(a.rec.K) && E.isKey(a.rec.k) && !keys.has(a.rec.K)) packs_.aside.set(a.rec.K, a)
  for (const d of (await kvGet<string[]>(KV_DROPPED).catch(() => undefined)) ?? []) packs_.dropped.add(d)
  const old = packs_.setAsideOld()
  if (old.length) { await saveAside(); await saveKeys(old) }
  asked = (await kvGet<Asked>(KV_ASKED).catch(() => undefined)) ?? null
  listedBy = (await kvGet<string>(KV_LISTED_BY).catch(() => undefined)) ?? ''
  firstN = (await kvGet<number>(KV_FIRST).catch(() => undefined)) ?? 0
  firstScreenSeen = !!(await kvGet<boolean>(KV_FIRST_SCREEN).catch(() => undefined)) || firstN > 0 // (an earlier build already saw its first list)
  for (const [d, a] of (await kvGet<[string, { by: string; answer: 'shared' | 'removed' }][]>(KV_ANSWERED).catch(() => undefined)) ?? []) answeredHere.set(d, a)
  sharedBy = (await kvGet<{ device: string; at: number }>(KV_SHARED).catch(() => undefined)) ?? null
  setExtraMainFilters(filters, 'enc')
  // belfry.json: the belfry key (who signs lists) and the format; its filters again once known
  onAccessInfo(() => { setExtraMainFilters(filters, 'enc'); recheck(); void checkRemoved(); void lookAgain() })
  void loadAccessInfo()
  // read whole after each EOSE: the lists, and keys, messages, packs, asks and answers for me (the review's P2.6)
  setPagedMainFilters(() => {
    if (!device || !belfry()) return []
    const m = me()
    return [
      { kinds: [E.LIST], authors: [belfry()], '#p': listAccounts(m) },
      { kinds: [E.ASK, E.ANSWER], '#p': [m] },
    ]
  }, 'enc')
  // my messages, keys and packs; each private group's: a mark of its own (MSG-115)
  setStreams(() => !device || !belfry() ? [] : [
    { name: 'm:enc', target: 'main', filter: { kinds: [E.KEY, E.MSG, E.PACK], '#p': [me()] } },
    ...myPrivateGroups().map((h) => ({ name: 'g:enc:' + h, target: 'groups' as const, filter: { kinds: [E.KEY, E.MSG], '#h': [h] } })),
  ], 'enc')
  // my new key's envelopes: confirmed once the outbox says they are out (P2.1)
  onOutbox((_item, ev) => {
    if (ev.kind !== E.KEY) return
    for (const k of keys.values()) if (k.unconfirmed?.some((x) => x.id === ev.id)) {
      k.unconfirmed = k.unconfirmed.filter((x) => x.id !== ev.id)
      if (!k.unconfirmed.length) { delete k.unconfirmed; void saveKeys() }
    }
  }, () => {})
  let t: ReturnType<typeof setTimeout> | null = null
  subscribe(() => { t ??= setTimeout(() => { t = null; void takeEnvelopes() }, 150) })
  onEose((target) => { if (target === 'main') void lookAgain() }) // a new connection: what waits is asked for at once
  // part 10: private groups: their 8571/8572 on the groups relay, opened into the store; sends wrapped
  const live = (): Filter[] => {
    const ids = myPrivateGroups()
    if (!device || !ids.length) return []
    // from the oldest of their marks. One without a mark (just come into): the newest page of all of them, until that group's first page is
    // read; what the others get meanwhile comes with their own streams
    const since = ids.map((h) => sinceOf('g:enc:' + h))
    return [{ kinds: [E.KEY, E.MSG], '#h': ids, ...(since.some((x) => x === undefined) ? { limit: 300 } : { since: Math.min(...since as number[]), limit: 1000 }) }]
  }
  setExtraGroupsFilters(live, 'enc')
  setGroupWrap((tpl) => wrapForGroup(tpl))
  setEncryptedHere((h) => encConvs.has('g:' + h))
  setEncryptsFiles((h, kind) => groupEncrypts(h) && !clearInGroup({ kind, pubkey: me(), tags: [] }))
  setRefuse(refuseClear)
  let gt: ReturnType<typeof setTimeout> | null = null
  let groupIds = ''
  subscribe(() => { gt ??= setTimeout(() => {
    gt = null
    const ids = myPrivateGroups().sort().join(); if (ids !== groupIds) { groupIds = ids; setExtraGroupsFilters(live, 'enc') }
    void openGroupMessages()
    if (packs_.aside.size && packs_.judge(new Map()).held.map(holdKey).some(Boolean)) { void saveAside(); void saveKeys() } // (an envelope that can be judged now)
    noteListedBy(); noticeGone()
    threadsMaybeChanged()
    ensureMyHostsGroups() // a host: the hosts group (then key n = 1) of every event it hosts, not only the opened one
  }, 200) })
  // removed by another device? at start, every 5 minutes, and back in the foreground (§16.6)
  void checkRemoved()
  setInterval(() => void checkRemoved(), 5 * 60e3)
  document.addEventListener('visibilitychange', () => { if (appInFront()) void checkRemoved() })
}

// ---- receiving -------------------------------------------------------------------------------

/** Envelopes for my account: my entries opened and judged; held when accepted (§5, §16.2). */
const envSeen = new Set<string>()
async function takeEnvelopes() {
  if (!device) return
  const m = me()
  let changed = false
  for (const e of all(m)) {
    if (e.kind !== E.KEY || envSeen.has(e.id) || !e.tags.some((t) => t[0] === 'p' && t[1] === m)) continue
    let o: ReturnType<typeof E.openPeopleEnvelope> = null
    try { o = E.openPeopleEnvelope(device.secret, e) } catch { envSeen.add(e.id); continue } // a bad entry: skipped, never blocking (§17.12)
    checkEntries(e) // P2.5: an entry for a key never on my lists → the warning that stays
    if (!o) { envSeen.add(e.id); continue } // no entry for this device here ("can't be read" only after a complete #d read)
    const v = E.acceptKeyRumor(o.rumor, m, chainFor)
    if (v === 'wait') {
      // the lists it names that aren't here. A whole read since found none of them: it ends here (kept in memory only)
      const lists = o.rumor.tags.filter((t) => t[0] === 'list' && E.isKey(t[1]) && !(chainOnly(t[1]) && E.listById(chainOnly(t[1])!, t[2]))).map((t) => t[1])
      const missing = [...new Set(lists.length ? lists : o.rumor.tags.filter((t) => t[0] === 'p' && E.isKey(t[1])).map((t) => t[1]))].slice(0, MAX_NAMED)
      if (missing.map((a) => verdictOf(e.id, a)).includes('wait')) { following.set(e.id, new Set(missing)); continue } // judged again when lists come
    }
    letGo(e.id)
    envSeen.add(e.id)
    if (v !== 'ok') continue
    const r = o.rumor
    const K = r.tags.find((t) => t[0] === 'K')![1]
    const people = r.tags.filter((t) => t[0] === 'p').map((t) => t[1])
    // mine: made by a device on the list the key names for MY account (the review's P3)
    const named = r.tags.find((t) => t[0] === 'list' && t[1] === m)?.[2]
    const mc = chainOnly(m)
    const mine = !!named && !!mc && !!E.listById(mc, named)?.devices.includes(r.pubkey)
    const lists = E.peopleLists(r.tags.filter((t) => t[0] === 'list').map((t) => ({ account: t[1], id: t[2] })))
    if (holdKey({ K, k: r.content, conv: E.peopleId(people), people, mine, service: r.pubkey === belfry() || r.pubkey === belfryGroupsKey(), lists, at: r.created_at, rumor: r })) changed = true
  }
  // §12 (part 9): once, this device says it reads format 3: a 30078 d=belfry:device:reads, ["v","3"],
  // signed by the device (the console counts the live devices that haven't); sent once it is on my list
  if (!saidReads) { const c = chainOnly(m); if (c && E.current(c).devices.includes(device.pub)) { saidReads = true; void sayReads() } }
  // §6.4: the first list of mine this device sees brings no card
  if (!firstN) { const c = chainOnly(m); if (c && E.current(c).devices.includes(device.pub)) { firstN = E.current(c).n; await kvSet(KV_FIRST, firstN).catch(() => {}) } }
  if (await takePacks()) changed = true
  if (changed) { await saveKeys(); keyListeners.forEach((l) => l()) }
}
const keyListeners = new Set<() => void>()
/** Called when new keys arrive (dm.ts reads the messages waiting for them again). */
export const onEncKeys = (l: () => void) => { keyListeners.add(l) }

export type Opened = { ok: true; rumor: NostrEvent; conv: string; /** the device that sealed it (Notes ticks, receipts.md §3) */ dev: string } | { ok: false; retry: boolean; state?: 'opening' | 'unreadable'; /** its conversation when its key is here (the placeholder's place) */ conv?: string }
const dRead = new Map<string, { at: number; found: boolean }>() // alias → the last complete #d read
/** An 8572 for me: its rumor when it opens and is accepted; retry when its key or the author's
 *  lists aren't here yet (never marked seen on that, §6). */
/** The people conversation a copy belongs to, from keys already on this device (no relay read): undefined when unknown. */
export function encConvOfCopy(e: { tags: string[][] }): string | undefined {
  const d = E.named(e)
  const K = d ? byAlias.get(d) : undefined
  return K ? keys.get(K)?.conv : undefined
}

export async function openEnc(e: NostrEvent): Promise<Opened> {
  if (!device) return { ok: false, retry: true, state: 'opening' }
  const d = E.named(e)
  if (!d) return { ok: false, retry: false }
  let K = byAlias.get(d)
  if (!K) { await takeEnvelopes(); K = byAlias.get(d) }
  if (!K) {
    // its envelopes, asked by #d once a minute whatever came live (a forged empty one never stops it)
    const r = dRead.get(d)
    const cooldown = r?.found ? 60_000 : 5_000
    if (!r || Date.now() - r.at > cooldown) {
      dRead.set(d, { at: Date.now(), found: r?.found ?? false })
      void queryPaged('main', [{ kinds: [E.KEY], '#p': [me()], '#d': [d] }], 5000).then((got) => {
        if (!got) { dRead.delete(d); return } // transient timeout / pre-AUTH: do not throttle for 60s
        addEvents(got)
        // N5: "unreadable" only when envelopes were found and none has an entry for this device (an
        // entry whose key waits for lists is "opening", not unreadable)
        const mineIn = got.some((env) => { try { return !!E.openPeopleEnvelope(device!.secret, env) } catch { return false } })
        dRead.set(d, { at: Date.now(), found: got.length > 0 && !mineIn })
        void takeEnvelopes()
      })
    }
    // "can't be read on this device" only after a complete #d read found envelopes, none with my entry
    return { ok: false, retry: true, state: r?.found ? 'unreadable' : 'opening' }
  }
  const key = keys.get(K)!
  let o: { seal: NostrEvent; rumor: E.Rumor }
  try { o = E.openPeopleMessage(key.k, e) } catch { return { ok: false, retry: false } } // a copy that doesn't open with the right k: dropped
  const v = E.acceptPeopleMessage(e, o.seal, o.rumor, key.conv, chainFor(o.rumor.pubkey))
  if (v !== 'ok') {
    const who = o.rumor.pubkey
    // only what a newer list could change waits (§28): never other people than the key's, nor a date ahead of its envelope
    if (E.peopleOf(o.rumor) !== key.conv || o.rumor.created_at > e.created_at + E.SKEW) return { ok: false, retry: false }
    const j = verdictOf(e.id, who)
    if (j === 'final') { letGo(e.id); return { ok: false, retry: false } }
    if (j === 'none') return { ok: false, retry: true }
    return { ok: false, retry: true, ...(v === 'wait' && chainOnly(who) ? { state: 'opening' as const, conv: key.conv } : {}) }
  }
  letGo(e.id)
  noteConv(key.conv, key.at)
  return { ok: true, rumor: o.rumor as unknown as NostrEvent, conv: key.conv, dev: o.seal.pubkey }
}

/** Is this people conversation encrypted (§18.6), by its accounts; its first key's date. */
export const isEncConv = (accounts: string[]) => encConvs.has(E.peopleId(accounts))
export const encFirstAt = (accounts: string[]) => encConvs.get(E.peopleId(accounts))
/** Typing (docs/typing.md §7): true when a people conversation is encrypted OR on a format-3
 *  belfry (no guest): never fall through to clear 21059 before the first key exists. */
export const encPeopleTyping = (accounts: string[]) => isEncConv(accounts) || (writesFormat3() && !guestIn(accounts))

// ---- sending ---------------------------------------------------------------------------------

/** A guest among these accounts (a channel's guest, or this session's own guest account). */
let guestTest: (pk: string) => boolean = () => false
/** dm.ts: how to tell a guest (core/invite isGuest, auth guestInfo for my own session). */
export const setGuestTest = (f: (pk: string) => boolean, sure: (accounts: string[]) => Promise<boolean>) => { guestTest = f; guestsAsked = sure }
let guestsAsked: (accounts: string[]) => Promise<boolean> = () => Promise.resolve(false)
/** §25: whoever of ACCOUNTS is taken for a guest was said to be one by the belfry within the last minute (asked now if not). Before
 *  anything goes out unencrypted because of a guest; false: it doesn't go. Look at who is a guest again after it. */
export const guestsSure = (accounts: string[]) => guestsAsked(accounts)
const guestIn = (accounts: string[]) => accounts.some((a) => guestTest(a))

export class Held extends Error {
  constructor(public reason: 'no_list' | 'not_listed' | 'no_device' | 'too_many' | 'full' | 'fork' | 'mail' | 'format' | 'guest' | 'role', public who?: string) { super('held: ' + reason) }
}
/** Words for a held message (state-held; §17.4, §17.5). */
export function heldText(h: Held, name: (pk: string) => string): string {
  if (h.reason === 'no_device' && h.who) return `${name(h.who)} isn't signed in on any device · It will be sent when they are`
  if (h.reason === 'not_listed') return 'This device isn’t set up for encrypted messages yet'
  if (h.reason === 'full') return 'You have 20 devices signed in · Remove one to send encrypted messages here'
  if (h.reason === 'too_many') return 'Too many devices to encrypt for everyone here'
  if (h.reason === 'mail') return 'E-mail from the chat waits for this belfry’s update'
  if (h.reason === 'guest') return 'Not sent: this encrypted conversation now includes a guest, and guests can’t read encrypted messages yet'
  return 'Not sent: couldn’t check who can read this conversation'
}

/** §17.2 + §18.6 (the review's P1.3): a conversation over 100 devices goes unencrypted only when it
 *  was never encrypted, known from a complete read of every envelope and message for me on this
 *  connection with every alias resolved; otherwise Held. */
async function neverEncrypted(conv: string): Promise<boolean> {
  if (encConvs.has(conv)) return false
  const got = await queryPaged('main', [{ kinds: [E.KEY, E.MSG], '#p': [me()] }], 8000, 100, 15000).catch(() => null)
  if (!got) return false
  addEvents(got)
  await takeEnvelopes()
  if (got.some((e) => { const d = E.named(e); return !!d && !byAlias.has(d) })) return false // an alias I can't resolve may be this conversation
  return !encConvs.has(conv)
}

/** The events that carry RUMOR to PEOPLE (accounts, me included) encrypted: the key's envelopes
 *  first when a new key is made (or its unconfirmed ones again), then one copy per person. Null: not
 *  encrypted (a conversation that starts over 100 devices: no lock). Throws Held when it can't be
 *  encrypted now. MISSING: people with no device, who won't get it (§17.5). */
/** A receipt (receipts.md §3, 2026-12-04): never makes a key; no key here (or its envelopes not
 *  confirmed out yet): no receipt. */
export class NoReceiptKey extends Error { constructor() { super('error: no key, no receipt') } }

export async function encryptFor(rumor: E.Rumor, people: string[], opts: { receipt?: boolean; silent?: (a: string) => boolean } = {}): Promise<{ events: NostrEvent[]; missing: string[] } | null> {
  const m = me()
  const all = [...new Set([m, ...people])].sort()
  // guests first (a guest's session runs no runtime: the lead): unencrypted, or held when encrypted here before
  if (guestIn(all) && !(await guestsSure(all))) throw new Held('role') // (§25: a member taken for a guest would get it unencrypted)
  if (guestIn(all)) { if (await neverEncrypted(E.peopleId(all))) return null; throw new Held('guest') } // (re-read P1-b: never encrypted, from a complete read)
  if (!device) throw new Held('not_listed')
  await whenEncLoaded() // the keys kept here first: started a moment ago (a guest just made a member), it must not make a new one beside them
  if (E.peopleOf(rumor) !== E.peopleId(all)) throw new Error('the message is not for these people') // a programming error, never shown
  if (new TextEncoder().encode(JSON.stringify(E.withId(rumor))).length > E.MAX_RUMOR) throw new Error('the message is too long to encrypt') // before any key (P2.1)
  // P2.5: lists count only after one complete read for these accounts on this connection
  // (an account with no list known is read again at every try: its list may have come since)
  const toRead = all.filter((a) => chainFor(a) !== E.SERVICE && (!readOnThisConnection(a) || chainFor(a) === undefined))
  if (toRead.length && !(await readLists(toRead, 3000))) throw new Held('no_list')
  await takeEnvelopes() // a key that has arrived and isn't opened yet (they are taken 150 ms after they came): never a second one beside it
  const here = listedHere()
  if (here === 'full') throw new Held('full')
  if (here !== 'yes') throw new Held('not_listed')
  const per: { account: string; list?: string; devices: string[] }[] = []
  for (const a of all) {
    const c = chainFor(a)
    if (c === undefined) throw new Held('no_list', a) // §17.1: never decided by absence
    if (c !== E.SERVICE && (c.fork || c.invalidAbove)) throw new Held('fork', a) // P2.7, §17.7, §18.5
    per.push(c === E.SERVICE ? { account: a, devices: [a] } : { account: a, list: E.current(c).id, devices: E.receivers(E.current(c)) })
  }
  // §17.5: a person with no device: alone, held; with others, sent for the others
  const missing = per.filter((p) => p.account !== m && !p.devices.length).map((p) => p.account)
  const others = per.filter((p) => p.account !== m)
  if (others.length && missing.length === others.length) throw new Held('no_device', missing[0])
  const total = per.reduce((n, p) => n + p.devices.length, 0)
  const conv = E.peopleId(all)
  if (total > E.MAX_PEOPLE_DEVICES) { if (await neverEncrypted(conv)) return null; throw new Held('too_many') }
  // the lists a key is made for: accounts with a list only (a service key has none: P3)
  const lists = E.peopleLists(per.filter((p) => p.list).map((p) => ({ account: p.account, id: p.list! })))
  const out: NostrEvent[] = []
  let key = E.pickKey([...keys.values()], conv, lists) as KeyRec | undefined
  if (opts.receipt && (!key || key.unconfirmed?.length)) throw new NoReceiptKey()
  let freshKey = false
  if (!key) {
    const { k, K } = E.newKey()
    const r = E.keyRumor(device.pub, k, per.map((p) => ({ account: p.account, ...(p.list ? { list: p.list } : {}) })))
    const envs = E.peopleEnvelopes(device.secret, r, per.filter((p) => p.devices.length))
    const made = { rumor: r, per: per.filter((p) => p.devices.length).map((p) => ({ account: p.account, devices: p.devices })) }
    const rec: KeyRec = { K, k, conv, people: all, mine: true, lists, at: r.created_at, unconfirmed: envs, made }
    holdKey(rec)
    key = rec
    freshKey = true
    out.push(...envs)
    await saveKeys()
  }
  // its envelopes not confirmed out yet: still live in the outbox (status queued) → nothing to do;
  // refused or lost (a failed item, a closed tab) → the SAME key's envelopes rebuilt with fresh dates,
  // never a dropped key (messages under it may be out already: N1)
  if (!freshKey && key.unconfirmed?.length) {
    const live = new Set(outboxItems().filter((o) => o.status === 'queued').map((o) => o.signed?.id).filter(Boolean))
    if (key.unconfirmed.some((env) => !live.has(env.id))) {
      if (key.made) {
        const fresh = E.peopleEnvelopes(device.secret, key.made.rumor, key.made.per)
        key.unconfirmed = fresh
        await saveKeys()
        out.push(...fresh)
      } else out.push(...key.unconfirmed) // (an earlier build's record: sent as it was)
    }
  }
  const to = all.filter((a) => !missing.includes(a))
  out.push(...E.peopleMessage(device.secret, rumor, key.K, to, m, undefined, !!opts.receipt, opts.silent))
  noteConv(conv, key.at)
  return { events: out, missing }
}

/** The third read's N1: one of my key's envelopes (ENV_ID) was refused or dropped: that key's
 *  envelopes rebuilt now with fresh dates (same K, from `made`), to be queued on their own, so the
 *  messages already sent under it stay readable whether or not anyone writes again. */
export async function repairKey(envId: string): Promise<NostrEvent[]> {
  if (!device) return []
  for (const k of keys.values()) {
    if (!k.unconfirmed?.some((x) => x.id === envId) || !k.made) continue
    const fresh = E.peopleEnvelopes(device.secret, k.made.rumor, k.made.per)
    k.unconfirmed = fresh
    await saveKeys()
    return fresh
  }
  return []
}

// ---- §7 a new device: earlier messages (part 6) --------------------------------------------

/** How many messages for me this device can't open: format-3 copies whose key it has no copy of,
 *  excluding private-group @mention #h events from the DM count and separately counting unreadable group messages. */
export function unresolvedCount(): number {
  const m = me()
  let n = 0
  for (const e of all(m)) {
    if (e.kind !== E.MSG || hideWaitingCopy(e.tags)) continue
    const h = hOf(e)
    if (h) {
      if (privateHere(h)) { const K = E.named(e); if (K && !keys.has(K)) n++ }
      continue
    }
    if (e.tags.some((t) => t[0] === 'p' && t[1] === m)) { const d = E.named(e); if (d && !byAlias.has(d)) n++ }
  }
  return n
}
/** §25, Reading: from which date on this device can't tell whether a conversation has a key: the oldest envelope or encrypted message
 *  for my account that doesn't open here and is older than this device's first place on my list (a key made later has an entry for it).
 *  Infinity: everything of then opens. */
export function closedFrom(): number {
  const m = me(), c = chainOnly(m)
  if (!device) return Infinity
  const listed = c?.lists.find((l) => l.devices.includes(device!.pub))?.created_at ?? Infinity
  let from = Infinity
  for (const e of all(m)) {
    if ((e.kind !== E.KEY && e.kind !== E.MSG) || e.created_at >= listed || e.created_at >= from || hOf(e) || !e.tags.some((t) => t[0] === 'p' && t[1] === m)) continue
    const d = E.named(e)
    if (d && !byAlias.has(d)) from = e.created_at
  }
  return from
}
/** My devices listed before this one (they hold what this device misses; §17.6). */
export function olderDevices(): string[] {
  const c = chainOnly(me())
  if (!c || !device) return []
  return E.current(c).devices.filter((d) => d !== device!.pub && !websiteKeys.has(d) && E.listedBefore(c, d, device!.pub)) // (a sign-in on the website has nothing to share)
}
interface Asked { at: number; devices: string[]; id: string }
let asked: Asked | null = null
let sharedBy: { device: string; at: number } | null = null
const KV_ASKED = 'enc-asked', KV_SHARED = 'enc-shared-by'
export const askedNow = () => asked
export const canAskForEarlier = (): boolean => {
  if (!asked) return true
  const now = Math.floor(Date.now() / 1000)
  const mineNow = chainOnly(me()) ? E.current(chainOnly(me())!).devices : []
  return now - asked.at >= 86400 || !mineNow.every((d) => asked!.devices.includes(d))
}
export const sharedByNow = () => sharedBy
/** §7.3: ask my other devices for earlier messages (an 8574 signed by this device). Again only after
 *  24 hours, or when another device of mine appeared on the list since (§16.12). */
export async function askForEarlier(): Promise<boolean> {
  if (!device) return false
  const now = Math.floor(Date.now() / 1000)
  const mineNow = chainOnly(me()) ? E.current(chainOnly(me())!).devices : []
  if (asked && now - asked.at < 86400 && mineNow.every((d) => asked!.devices.includes(d))) return false
  const ev = E.ask(device.secret, me(), now)
  await enqueueSigned('main', ev)
  asked = { at: now, devices: mineNow, id: ev.id }
  await kvSet(KV_ASKED, asked).catch(() => {})
  keyListeners.forEach((l) => l())
  return true
}
const v1Listeners = new Set<(list: { lb: string; secret: string }[]) => void>()
/** dm.ts → sealedrt: version-1 letterbox secrets that came in a key pack (§16.3). */
export const onV1Secrets = (l: (list: { lb: string; secret: string }[]) => void) => { v1Listeners.add(l) }
const packSeen = new Set<string>()
/** §7.5 + §16.3 + §19: key packs to this device from an older device of mine: people and group keys
 *  kept to read with (never adopted for sending: the ruling), version-1 secrets handed to sealedrt. */
async function takePacks(): Promise<boolean> {
  if (!device) return false
  const m = me()
  let changed = false
  let gotGroupKeys = false
  for (const e of all(m)) {
    if (e.kind !== E.PACK || packSeen.has(e.id) || !e.tags.some((t) => t[0] === 'd' && t[1] === device!.pub)) continue
    const c = chainOnly(m)
    if (!c || c.gaps) { verdictOf(e.id, m); continue } // judged once my lists are whole (§18.3)
    const o = E.openPack(device.secret, m, e, c)
    if (!o) {
      // Only permanently mark seen when our own list chain was fetched fresh after this pack;
      // otherwise fetch the latest 8570 chain so we don't drop a valid pack forever.
      if (verdictOf(e.id, m) === 'final') packSeen.add(e.id)
      continue
    }
    packSeen.add(e.id); letGo(e.id)
    const v1: { lb: string; secret: string }[] = []
    for (const k of o.keys) {
      if (k.kind === 'people') {
        const people = k.rumor.tags.filter((t) => t[0] === 'p').map((t) => t[1])
        const K = k.rumor.tags.find((t) => t[0] === 'K')![1]
        if (holdKey({ K, k: k.rumor.content, rumor: k.rumor, conv: E.peopleId(people), people, mine: false, lists: E.peopleLists(k.rumor.tags.filter((t) => t[0] === 'list').map((t) => ({ account: t[1], id: t[2] }))), at: k.rumor.created_at })) changed = true
      } else if (k.kind === 'group') {
        const rec: KeyRec = { K: k.K, k: k.k, conv: 'g:' + k.group, group: true, pack: 'new', mine: false, lists: '', at: e.created_at }
        if (packs_.take(e.id, rec)) gotGroupKeys = true // (never used or handed on before the relay said it is mine: settlePacked)
      } else v1.push({ lb: k.lb, secret: k.secret })
    }
    if (v1.length) v1Listeners.forEach((l) => l(v1))
    sharedBy = { device: o.from, at: e.created_at }
    await kvSet(KV_SHARED, sharedBy).catch(() => {})
    changed = true
  }
  if (gotGroupKeys) void saveAside().then(settlePacked)
  return changed
}

// ---- §7 on my other devices: the card, Share, Remove (part 7) -------------------------------

/** ENC-112: what a key of mine is, by a fresh GET /api/me/sessions: a device or app I'm signed in on, my sign-in on the community's
 *  website, or one neither list names; null: couldn't be asked. */
export type KeyKind = 'app' | 'website' | 'unknown'
let keyKind: (key: string) => Promise<KeyKind | null> = async () => null
export const setKeyKinds = (f: typeof keyKind) => { keyKind = f }
let websiteKeys = new Set<string>()
/** The keys known to be website sign-ins: no card. */
export const noteWebsiteKeys = (keys: string[]) => { websiteKeys = new Set(keys) }
let v1Provider: () => { lb: string; secret: string }[] = () => []
/** dm.ts: where this device's version-1 letterbox secrets come from (sealedrt), for Share. */
export const setV1Provider = (f: typeof v1Provider) => { v1Provider = f }
const KV_FIRST = 'enc-first-n', KV_ANSWERED = 'enc-answered'
let firstN = 0 // the n of the first list of mine this device saw: no card for what that list already had (§6.4)
const answeredHere = new Map<string, { by: string; answer: 'shared' | 'removed' }>() // device → an answer seen
/** A device of mine that needs the card: added after the first list this device saw, listed after
 *  this device (only older devices answer, §17.6), not answered by any device yet. One that came and went again while
 *  this device was away gets none (ENC-111). Readers: their own card (§17.9). */
export interface AddedDevice { device: string; at: number; reader: boolean; ask?: string }
export function addedDevices(): AddedDevice[] {
  const c = chainOnly(me())
  if (!c || !device || !firstN) return []
  const cur = E.current(c)
  if (!cur.devices.includes(device.pub)) return []
  const asksById = new Map<string, string>()
  const latestAsk = new Map<string, { id: string; at: number }>()
  for (const e of all(me())) {
    const a = E.readAsk(e, me(), c)
    if (!a) continue
    asksById.set(a.id, a.device)
    const prev = latestAsk.get(a.device)
    if (!prev || e.created_at >= prev.at) latestAsk.set(a.device, { id: a.id, at: e.created_at })
  }
  const latestAnswerAt = new Map<string, number>()
  for (const e of all(me())) {
    if (e.kind !== E.ANSWER) continue
    const askId = e.tags.find((t) => t[0] === 'e')?.[1]
    const about = askId ? asksById.get(askId) : undefined
    const a = E.readAnswer(e, me(), c, about)
    const d = a?.device ?? about
    if (a && d) {
      if ((latestAnswerAt.get(d) ?? -1) < e.created_at) latestAnswerAt.set(d, e.created_at)
      if (!answeredHere.has(d)) answeredHere.set(d, { by: a.by, answer: a.answer })
    }
  }
  const seenDevs = new Set<string>()
  const out: AddedDevice[] = []
  for (const ch of E.changes(c)) {
    if (ch.n <= firstN) continue
    const l = c.lists.find((x) => x.id === ch.list)!
    for (const d of ch.added) {
      if (d === device.pub || seenDevs.has(d) || websiteKeys.has(d)) continue
      if (cur.devices.includes(d) && E.listedBefore(c, device.pub, d)) {
        const ask = latestAsk.get(d)
        const reasked = !!ask && ask.at > (latestAnswerAt.get(d) ?? 0) && answeredHere.get(d)?.answer !== 'removed'
        if (!answeredHere.has(d) || reasked) { seenDevs.add(d); out.push({ device: d, at: l.created_at, reader: false, ask: ask?.id }) }
      }
    }
    for (const d of ch.readersAdded) if (!seenDevs.has(d) && cur.readers.includes(d) && !answeredHere.has(d)) { seenDevs.add(d); out.push({ device: d, at: l.created_at, reader: true }) }
  }
  // Surface explicit 8574 asks from newer devices even if they appeared before firstN
  for (const [d, ask] of latestAsk) {
    if (d === device.pub || seenDevs.has(d) || websiteKeys.has(d) || !cur.devices.includes(d) || !E.listedBefore(c, device.pub, d)) continue
    const reasked = ask.at > (latestAnswerAt.get(d) ?? 0) && answeredHere.get(d)?.answer !== 'removed'
    if (!answeredHere.has(d) || reasked) { seenDevs.add(d); out.push({ device: d, at: ask.at, reader: false, ask: ask.id }) }
  }
  return out
}
/** §17.7 + the review's P2.5: warnings that don't go by themselves: my lists forked, or an envelope for
 *  my account holds an entry for a key that was never on my lists. */
const strangeEntries = new Set<string>()
export function listWarnings(): { fork: boolean; strange: number } {
  const c = chainOnly(me())
  return { fork: !!c && (c.fork || c.invalidAbove), strange: strangeEntries.size }
}
function checkEntries(env: NostrEvent) {
  const c = chainOnly(me())
  if (!c || c.gaps) return
  let map: Record<string, unknown>
  try { map = JSON.parse(env.content) } catch { return }
  const ever = new Set(c.lists.flatMap((l) => [...l.devices, ...l.readers]))
  for (const k of Object.keys(map)) if (E.isKey(k) && !ever.has(k)) strangeEntries.add(k)
}

/** §18.3: on a device's first list, the devices already on it ("These devices can read your messages"). */
let firstScreenSeen = false
const KV_FIRST_SCREEN = 'enc-first-screen'
export function firstScreenDevices(): string[] {
  if (firstScreenSeen || !device) return []
  const c = chainOnly(me())
  if (!c || !E.current(c).devices.includes(device.pub)) return []
  return E.current(c).devices.filter((d) => d !== device!.pub)
}
export async function firstScreenOk() { firstScreenSeen = true; await kvSet(KV_FIRST_SCREEN, true).catch(() => {}); keyListeners.forEach((l) => l()) }

/** How many devices my current list has (agent readers aside): Notes' "Encrypted for your N devices". */
export function myListDevices(): number { const c = chainOnly(me()); return c ? E.current(c).devices.length : 0 }

/** An answer seen for DEVICE (by another device of mine, or this one). */
export const answerFor = (d: string) => answeredHere.get(d)

/** §7.5 Share: every key this device can open (its store, after a read of the envelopes on the relay)
 *  and its version-1 secrets, in key packs to DEVICE; then the answer (8575). PROGRESS: packs sent. */
export async function shareWith(to: AddedDevice, progress: (done: number, total: number) => void): Promise<void> {
  if (!device) throw new Error('not set up')
  if (!(await readLists([me()], 5000))) throw new Error('offline')
  const c = chainOnly(me())
  // §17.6: only to a device of my current list (never a reader: §9), and only from a device listed before it
  if (!c || to.reader || !E.current(c).devices.includes(to.device) || E.current(c).readers.includes(to.device) || !E.current(c).devices.includes(device.pub) || !E.listedBefore(c, device.pub, to.device)) throw new Error('not listed')
  // ENC-112: never a key pack to a sign-in on the website, nor to a key the belfry can't name; asked now, whatever the card said
  const kind = await keyKind(to.device)
  if (kind !== 'app') throw new Error(kind === null ? 'offline' : kind)
  const got = await queryPaged('main', [{ kinds: [E.KEY], '#p': [me()] }], 8000, 1000, 60000).catch(() => null)
  if (!got) throw new Error('offline')
  addEvents(got); await takeEnvelopes()
  const pgroups = myPrivateGroups().filter((h) => !isKeyedGroup(h)) // (keyed groups: a new device gets its entry from the next rotation)
  if (pgroups.length) {
    const ggot = await queryPaged('groups', [{ kinds: [E.KEY], '#h': pgroups }], 8000, 50, 15000).catch(() => null)
    if (ggot) {
      addEvents(ggot)
      for (const e of ggot) if (e.kind === E.KEY) { const h = hOf(e), K = E.named(e); if (h && K) groupKeyFor(h, K) }
    }
  }
  // group keys only of groups whose list names me now; without a whole answer nothing is handed on
  const place = await myPlaceIn([...new Set([...keys.values()].filter((k) => k.group).map(groupOfKey))]), mayGive = place && packs_.gives(place)
  if (!mayGive) throw new Error('offline')
  const list: E.PackKey[] = mayGive.map((k) => ({ kind: 'group', k: k.k, K: k.K, group: groupOfKey(k) }))
  for (const k of keys.values()) {
    if (k.group) continue
    if (k.people?.includes(me()) || k.conv.split(',').includes(me())) list.push({ kind: 'people', rumor: k.rumor ?? k.made?.rumor ?? E.keyRumor(device.pub, k.k, (k.people ?? k.conv.split(',')).map((a) => ({ account: a })), k.at) })
  }
  for (const v of v1Provider()) list.push({ kind: 'v1', secret: v.secret, lb: v.lb })
  const packs = E.packs(device.secret, me(), to.device, list)
  for (const [i, p] of packs.entries()) { await enqueueSigned('main', p); progress(i + 1, packs.length) }
  await answerDevice(to, 'shared')
}
// ---- group keys from key packs (packkeys.ts) ----
const KV_ASIDE = 'enc-aside', KV_DROPPED = 'enc-pack-dropped'
const saveAside = async () => { await kvSet(KV_ASIDE, [...packs_.aside.values()]).catch(() => {}); await kvSet(KV_DROPPED, [...packs_.dropped].slice(-5000)).catch(() => {}) }
/** What the groups relay says of my place in GROUPS now, whole and signed by itself; null: no such answer (nothing is decided then). */
async function myPlaceIn(ids: string[]): Promise<Map<string, Place> | null> {
  const out = new Map<string, Place>()
  if (!ids.length) return out
  const by = relaySelf()
  if (!by) return null
  for (let i = 0; i < ids.length; i += 100) {
    const some = ids.slice(i, i + 100)
    const got = await queryPaged('groups', [{ kinds: [39000, 39002], '#d': some }], 8000, 20, 20000).catch(() => null)
    if (!got) return null
    for (const h of some) {
      const of = got.filter((e) => e.pubkey === by && e.tags.some((t) => t[0] === 'd' && t[1] === h)), list = of.filter((e) => e.kind === 39002).sort((a, b) => b.created_at - a.created_at)[0]
      out.set(h, list ? (list.tags.some((t) => t[0] === 'p' && t[1] === me()) ? 'in' : 'out') : of.length ? 'out' : 'unknown')
    }
  }
  return out
}
/** The group's own envelope of a key a pack brought: judged like any other (groupKeyFor), as if the pack had never been here. */
function envelopeOf(k: KeyRec): 'good' | 'waits' | 'none' {
  const h = groupOfKey(k)
  if (!all(me()).some((e) => e.kind === E.KEY && hOf(e) === h && e.tags.some((t) => t[0] === 'd' && t[1] === k.K))) return 'none'
  const had = keys.get(k.K)
  if (had) keys.delete(k.K)
  const got = groupKeyFor(h, k.K)
  if (got && got !== 'wait') return 'good' // (held now by its envelope)
  if (had) keys.set(k.K, had)
  return got === 'wait' ? 'waits' : 'none'
}
let settling = false
async function settlePacked() {
  if (settling || !device) return
  const ids = packs_.asks()
  if (!ids.length) return
  settling = true
  try {
    const place = await myPlaceIn(ids)
    if (!place) return
    const { held } = packs_.judge(place)
    for (const k of held) holdKey(k)
    await saveAside()
    if (held.length) await saveKeys()
    if (held.length) void openGroupMessages()
  } finally { settling = false }
}
onEose((t) => { if (t === 'groups') void settlePacked() })
/** §7.7 the answer, for every device of mine at once. */
export async function answerDevice(to: AddedDevice, what: 'shared' | 'removed') {
  if (!device) return
  await enqueueSigned('main', E.answer(device.secret, me(), to.ask ? { ask: to.ask } : { device: to.device }, what))
  answeredHere.set(to.device, { by: device.pub, answer: what })
  await kvSet(KV_ANSWERED, [...answeredHere.entries()]).catch(() => {})
  keyListeners.forEach((l) => l())
}

// ---- part 10: private groups (§4, §5, §6, §8, §16.1, §16.9, §18.4, §18.7, §22) -----------------

/** A private group (docs/one-shape.md: closed + private): always encrypted, up to 1000 devices. */
export const isPrivateGroup = (h?: string) => { const g = h ? groupOf(h) : undefined; return !!g && g.isPod && g.closed && g.inviteOnly }
/** P1.2: private here: its metadata says so, or a key of it was seen (once encrypted, never clear). */
export const privateHere = (h: string) => isKeyedGroup(h) || isPrivateGroup(h) || encConvs.has('g:' + h)
/** P2-1 + re-read P1-a: encrypted when a key of it was seen (any format), or private on format 3. */
export const groupEncrypts = (h: string) => isKeyedGroup(h) || encConvs.has('g:' + h) || (writesFormat3() && isPrivateGroup(h))
const myPrivateGroups = () => allGroups().filter((g) => (isKeyedGroup(g.id) || (g.isPod && g.closed && g.inviteOnly)) && g.members.has(me())).map((g) => g.id)
/** §16.9: what stays in clear in a private group (core.clearInGroup with this belfry's groups key). */
export const clearInGroup = (e: { kind: number; pubkey: string; tags: string[][] }) => E.clearInGroup(e, belfryGroupsKey())
const hOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'h')?.[1]
/** The date of a private group's first key known here (§17.2: clear events after it never count). */
const groupFirstAt = (h: string) => encConvs.get('g:' + h)
const opened = new Set<string>() // 8572s opened into the store (their outer ids)
const outerToRumor = new Map<string, string>() // outer 8572 id → decrypted rumor id (deep links / notifications)
/** A push/email link to a private group names the outer 8572: return its decrypted rumor id once opened. */
export const messageIdFor = (id: string): string => outerToRumor.get(id) ?? id

/** §17.2 (store.setRefuse): a clear event in a private group after its first key, outside §16.9's list. */
function refuseClear(e: NostrEvent): boolean {
  if (!writesFormat3()) return false // P2-1: format 1: never (the apps write clear there)
  if (e.kind === E.KEY || e.kind === E.MSG || !('sig' in e) || !e.sig) return false // (opened rumors carry no signature)
  const h = hOf(e)
  if (!h || !privateHere(h) || clearInGroup(e)) return false // §26: private OR ever encrypted here
  if (isKeyedGroup(h)) return true // an event thread or a hosts group: encrypted from its first event, on any format
  const f = groupFirstAt(h)
  return f !== undefined && e.created_at >= f // (the key's own second too: a same-second clear event never counts)
}

/** The group key named by a group 8572/8571 (d = K): held, or opened from the group's envelopes
 *  in the store (all events of that d: the entry set is checked against `set`, §18.4). */
const cantCheck = new Set<string>() // groups whose newest key's entry set doesn't add up here
const groupKeyRead = new Map<string, number>()
function groupKeyFor(h: string, K: string): KeyRec | undefined | 'wait' {
  const envs = all(me()).filter((e) => e.kind === E.KEY && hOf(e) === h && e.tags.some((t) => t[0] === 'd' && t[1] === K))
  const held = keys.get(K)
  if (held) {
    if (held.conv !== 'g:' + h) return undefined // the review's P1.5: a key opens only its own group's messages
    // P1.3 / P2.3: more events of this d arrived: the entries judged again against the claimed set
    if (held.group && held.claimed && !held.unconfirmedGroup?.length && envCount.get(K) !== envs.length) judgeSet(h, held, envs)
    return held
  }
  if (!device) return undefined
  if (!envs.length) {
    const keyId = h + ':' + K
    if (Date.now() - (groupKeyRead.get(keyId) ?? 0) > 30_000) {
      groupKeyRead.set(keyId, Date.now())
      void queryPaged('groups', [{ kinds: [E.KEY], '#h': [h], '#d': [K] }], 5000).then((got) => {
        if (!got) { groupKeyRead.delete(keyId); return }
        if (got.length) { addEvents(got); void openGroupMessages() }
      })
    }
    return undefined
  }
  // §17.12 (the iOS review): keep looking until an envelope is ACCEPTED, never stop at the first that opens
  const dev = device
  const pick = E.pickGroupEnvelope(envs, (env) => E.openGroupEnvelope(dev.secret, env, h), (k) => {
    const v = E.acceptGroupKey(k, chainFor(k.account)), what = `key:${k.K}:${k.maker}:${k.account}`
    // its maker on no list held here: a device added since they were read? Its account's lists first (§28)
    if (v !== 'ok' && k.at > Math.floor(Date.now() / 1000) + E.FUTURE) return 'no' // (dated ahead: no list changes that)
    if (v !== 'ok') return verdictOf(what, k.account) === 'wait' ? 'wait' : 'no'
    letGo(what)
    return 'ok'
  })
  if (!pick) return undefined
  if ('wait' in pick) return 'wait' // (its lists are asked for)
  const got = pick.key
  const svc = got.account === belfryGroupsKey() || got.account === belfry()
  const mc = chainOnly(me())
  const rec: KeyRec = { K, k: got.k, conv: 'g:' + h, group: true, mine: !!mc && mc.lists.some((l) => l.devices.includes(got!.maker)), service: svc, lists: '', claimed: got.set, at: got.at }
  judgeSet(h, rec, envs)
  holdKey(rec)
  void saveKeys()
  return rec
}
/** P1.3: a group key's `lists` (what pickKey adopts by) is its claimed set only while every entry seen
 *  adds up to it; otherwise '' (never adopted) and the group shows "Can't check". */
const envCount = new Map<string, number>()
function judgeSet(h: string, rec: KeyRec, envs: unknown[]) {
  envCount.set(rec.K, envs.length)
  if (rec.mine && !envs.length) return // (my own key: its envelopes may not be back from the relay yet)
  const match = E.deviceSet(E.entryKeys(envs)) === rec.claimed
  rec.lists = match ? rec.claimed! : ''
  if (match) cantCheck.delete(h); else cantCheck.add(h)
}
/** "Can't check who can read this" (group-who-cant-check): the entries seen don't add up to the set. */
export const groupCantCheck = (h: string) => cantCheck.has(h)

function privileged(r: E.Rumor): boolean {
  const Ls = r.kind === 1985 ? r.tags.filter((t) => t[0] === 'L').map((t) => t[1]) : []
  if (Ls.length && Ls.every((x) => x === 'belfry/action-result') && (r.pubkey === belfryGroupsKey() || r.pubkey === belfry())) return false // a service key's answer to a press (§24a)
  if (clearInGroup(r)) return true
  if (r.kind !== 1985) return false
  const L = r.tags.filter((t) => t[0] === 'L').map((t) => t[1])
  if (!L.some((x) => x?.startsWith('belfry/'))) return false
  if (L.every((x) => x === 'belfry/action')) return false
  // the ruling: pins, inbox, event and proposal status come through (the model's own admin / author checks apply);
  // CH-96 Not spam (belfry/mail-sender) too: mailthreads.ts counts it only from a steward, a belfry admin or the groups key
  if (L.every((x) => ['belfry/pin', 'belfry/inbox', 'belfry/event-status', 'belfry/proposal-status', 'belfry/mail-sender'].includes(x))) return false
  if (L.every((x) => x === 'belfry/action-result') && (r.pubkey === belfryGroupsKey() || r.pubkey === belfry())) return false
  return true
}
/** Open the private groups' 8572s into the store: their rumors are the group's events (§6). */
async function openGroupMessages() {
  if (!device) return
  const add: NostrEvent[] = []
  for (const e of all(me())) {
    if (e.kind !== E.MSG || opened.has(e.id) || !('sig' in e) || !e.sig) continue
    const h = hOf(e), K = E.named(e)
    if (!h || !K || !privateHere(h)) continue // §26: private OR ever encrypted (a group's metadata changed later doesn't stop it)
    let o: { seal: NostrEvent; rumor: E.Rumor }
    let keyAt: number | undefined
    if (isKeyedGroup(h)) {
      // ENC-63/64: the thread's (or the hosts') key, the writer's device checked by its belfry label
      const k = openKeyed(e)
      if (k === 'wait') continue
      opened.add(e.id)
      if (k === 'no') continue
      o = { seal: k.seal, rumor: k.rumor as unknown as E.Rumor }
    } else {
      const key = groupKeyFor(h, K)
      if (key === 'wait' || !key) continue // its key not here (no entry for this device: from when it joined, §8) or lists coming
      try { o = E.openGroupMessage(key.k, e) } catch { opened.add(e.id); continue }
      const v = E.acceptGroupMessage(e, o.seal, o.rumor, h, chainFor(o.rumor.pubkey))
      // §28: a device added since the lists were read; nothing is refused while they have a gap
      const byLists = o.rumor.pubkey === e.pubkey && o.rumor.created_at <= e.created_at + E.SKEW && o.rumor.tags.filter((t) => t[0] === 'h').length === 1 && hOf(o.rumor) === h
      if (v !== 'ok' && byLists && verdictOf(e.id, e.pubkey) !== 'final') continue
      letGo(e.id)
      if (v === 'ok' && o.rumor.kind === PRIV_RECEIPT_KIND && !groupOf(h)) continue // wait for 39002 members before deciding receipt
      opened.add(e.id)
      if (v !== 'ok') continue
      keyAt = key.at
    }
    // P1.1: what the relay or the belfry decides never comes from inside an 8572: its clear-list kinds
    // (metadata, members, roles…) and 1985s in belfry/* label spaces are dropped; a press (belfry/action)
    // and the groups key's own answers (belfry/action-result) are what buttons are made of
    if (privileged(o.rumor)) continue
    // a private receipt (receipts.md §3): only from the group's 8572, only a member's, its h the group's;
    // never into the store (no message, no Log line, no unread)
    if (o.rumor.kind === PRIV_RECEIPT_KIND) {
      if (hOf(o.rumor) === h && groupOf(h)?.members.has(o.rumor.pubkey)) takeGroupReceipt(h, o.rumor)
      continue
    }
    outerToRumor.set(e.id, o.rumor.id)
    if (keyAt !== undefined) noteConv('g:' + h, keyAt)
    // (an expense keeps the date of the 8572 it came in: one dated ahead of it is dropped when read, docs/expenses.md §2)
    add.push({ ...o.rumor, sig: '', ...(isRecord(o.rumor) ? { outer: e.created_at } : {}) } as NostrEvent) // into the store as the group's event (mentions from the rumor only, §18.8)
  }
  if (add.length) addEvents(add)
}

/** For a press sent at once (buttons.ts): the group's encryption, outside the outbox. */
export const encryptGroupEvent = (tpl: { kind: number; content: string; tags: string[][]; created_at: number }) => wrapForGroup(tpl)

/** §5 + §16.1 + §18.7 sending in a private group: the members' devices (39002 × their lists, read
 *  whole on this connection), the newest key whose entry set is exactly that device set (mine, or
 *  another member's), else a new key and its envelopes (signed by my account through the signer). */
/** The devices of PEOPLE that get a key, and the lists they come from, as known now. */
function readersOf(people: string[]) {
  const devices: string[] = [], lines: { account: string; id: string }[] = []
  for (const a of people) {
    const c = chainFor(a)
    if (c === undefined) continue // no list found after two reads: skipped for this message (§23); an empty list: no devices, no entry
    if (c === E.SERVICE) { devices.push(a); continue }
    if (guestTest(a)) continue // a guest member gets no entry for now (the lead: guests can't take part in private groups yet)
    if (c.fork || c.invalidAbove) throw new Error('timeout: couldn’t check who can read this group')
    devices.push(...E.receivers(E.current(c))); lines.push({ account: a, id: E.current(c).id })
  }
  return { devices, lines }
}
const CHANGED = () => new Error('timeout: who can read this group changed, encrypting it again')
const membersReadOn = new Map<string, number>() // group → the groups-relay connection its 39002 was read on
async function wrapForGroup(tpl: { kind: number; content: string; tags: string[][]; created_at: number }) {
  const h = hOf(tpl)
  // ENC-63/64: an event thread or a hosts group: by its id alone, never in clear (even before its metadata arrives)
  if (h && isKeyedGroup(h) && !clearInGroup({ ...tpl, pubkey: me() }) && tpl.kind !== E.KEY && tpl.kind !== E.MSG) {
    const event = await wrapKeyed(tpl)
    return { before: [], beforeOut: () => {}, event, still: () => { if (!keyedStill(event)) throw CHANGED() } }
  }
  if (!h || !groupEncrypts(h) || clearInGroup({ ...tpl, pubkey: me() }) || tpl.kind === E.KEY || tpl.kind === E.MSG) return null
  if (!device) throw new Error('timeout: this device isn’t set up for encrypted messages yet')
  if (!metadataPinned()) throw new Error('timeout: couldn’t check who can read this group') // (the member list only from the relay's own key)
  // P2.4: the member list from a 39002 read on this connection, with me in it (never a stale or empty cache)
  if (membersReadOn.get(h) !== connectionOf('groups')) {
    const got = await queryPaged('groups', [{ kinds: [39002], '#d': [h] }], 5000).catch(() => null)
    if (!got) throw new Error('timeout: couldn’t check who can read this group')
    addEvents(got)
    membersReadOn.set(h, connectionOf('groups'))
  }
  const g = groupOf(h)
  if (!g || !g.members.has(me())) throw new Error('timeout: couldn’t check who can read this group')
  const people = [...new Set([...g.members, me()])].sort()
  const toRead = people.filter((a) => chainFor(a) !== E.SERVICE && (!readOnThisConnection(a) || chainFor(a) === undefined))
  if (toRead.length && !(await readLists(toRead, 5000))) throw new Error('timeout: couldn’t check who can read this group')
  // §23 (end): a member with no list at all after that read: read once more, then skipped for this message only
  const none = people.filter((a) => chainFor(a) === undefined)
  if (none.length && !(await readLists(none, 5000))) throw new Error('timeout: couldn’t check who can read this group') // (a failed second read: retried, P3)
  if (listedHere() !== 'yes') throw new Error('timeout: this device isn’t set up for encrypted messages yet')
  const { devices, lines } = readersOf(people)
  if (devices.length > E.MAX_GROUP_DEVICES) throw new Error('error: Too many devices in this group to encrypt for everyone.') // §4: it never falls back
  const set = E.deviceSet(devices)
  let key = E.pickKey([...keys.values()], 'g:' + h, set) as KeyRec | undefined
  // re-read P1-3: another's key judged again right before use (its envelope events counted now); adopted
  // only while every entry seen adds up to what it claims
  if (key && key.claimed && !key.unconfirmedGroup) {
    const envs = all(me()).filter((e) => e.kind === E.KEY && hOf(e) === h && e.tags.some((t) => t[0] === 'd' && t[1] === key!.K))
    judgeSet(h, key, envs)
    if (!key.mine && key.lists !== set) key = undefined
  }
  const before: { kind: number; created_at: number; tags: string[][]; content: string }[] = []
  // a receipt (receipts.md §3): never makes a key, never sends envelopes; refused for good (dropped silently)
  const receipt = tpl.kind === PRIV_RECEIPT_KIND
  if (receipt && (!key || key.unconfirmedGroup?.length)) throw new NoReceiptKey()
  if (!key) {
    const { k, K } = E.newKey()
    const envs = E.groupEnvelopes(device.secret, k, h, devices, E.listsHash(lines))
    key = { K, k, conv: 'g:' + h, group: true, mine: true, lists: set, claimed: set, at: Math.floor(Date.now() / 1000), unconfirmedGroup: envs }
    holdKey(key)
    await saveKeys()
  }
  // P2.2: its envelopes until confirmed out (kept with the key, across reloads), sent again with fresh dates
  if (key.unconfirmedGroup?.length) before.push(...key.unconfirmedGroup.map((x) => ({ ...x, created_at: Math.floor(Date.now() / 1000) })))
  const rumor = E.withId({ ...tpl, pubkey: me() })
  // §17.14: outer p only for the people the text mentions (nostr:npub…), for the belfry's push (P3)
  const mentions: string[] = []
  for (const m of tpl.content.matchAll(/nostr:(npub1[02-9ac-hj-np-z]{58})/g)) { try { const d = nip19.decode(m[1]); if (d.type === 'npub') mentions.push(d.data) } catch { /* not an npub */ } }
  const K = key.K, rec = key
  // belfry, 23 Dec: the signer can take minutes. Right before each event leaves: the same members and devices, read
  // on this same connection; else it waits and the next try makes it again (a new key when someone is out)
  const still = () => {
    const now = groupOf(h)
    if (!now?.members.has(me()) || membersReadOn.get(h) !== connectionOf('groups')
      || E.deviceSet(readersOf([...new Set([...now.members, me()])].sort()).devices) !== set) throw CHANGED()
  }
  return { before, still, beforeOut: () => { if (rec.unconfirmedGroup) { delete rec.unconfirmedGroup; void saveKeys() } }, event: receiptCopy(E.groupMessage(device.secret, rumor, K, h, undefined, [...new Set(mentions)]), receipt) }
}

// ---- typing (docs/typing.md §7) ----------------------------------------------------------------
// Only with the key this device would use for a message now: never a new key, never an envelope,
// never a read of lists or members. The lists and members are what this device knows already (a
// message reads them fresh first, §18; typing can't wait): the key must still be made for exactly
// those, so a key whose entries differ from what is known here is never used.

/** A people conversation with PEERS: one 28572 per other person (signed by one-time keys: no signer
 *  call), or null (no key held for exactly these lists, a guest, Notes, not listed here…). */
export function typingForPeople(peers: string[], stop: boolean): NostrEvent[] | null {
  const m = me()
  if (!device || !writesFormat3() || !m) return null
  const all = [...new Set([m, ...peers])].sort()
  if (all.length < 2 || guestIn(all) || listedHere() !== 'yes') return null
  const per: { account: string; list?: string; devices: string[] }[] = []
  for (const a of all) {
    const c = chainFor(a)
    if (c === undefined) return null
    if (c !== E.SERVICE && (c.fork || c.invalidAbove)) return null
    per.push(c === E.SERVICE ? { account: a, devices: [a] } : { account: a, list: E.current(c).id, devices: E.receivers(E.current(c)) })
  }
  const conv = E.peopleId(all)
  const lists = E.peopleLists(per.filter((p) => p.list).map((p) => ({ account: p.account, id: p.list! })))
  const key = E.pickKey([...keys.values()], conv, lists) as KeyRec | undefined
  if (!key || key.unconfirmed?.length) return null // its envelopes not out yet: a message would send them, typing never does
  const to = per.filter((p) => p.account !== m && p.devices.length).map((p) => p.account)
  if (!to.length) return null
  const rumor = E.typingRumor(m, all.filter((a) => a !== m).map((a) => ['p', a]), undefined, stop)
  return E.peopleTyping(device.secret, rumor, key.K, to, m)
}

/** A private group H (thread ROOT): the 28572 to sign with my account, or null. */
export function typingForGroup(h: string, root: string | undefined, stop: boolean): { kind: number; created_at: number; tags: string[][]; content: string } | null {
  const m = me()
  if (!device || !m || !groupEncrypts(h) || listedHere() !== 'yes') return null
  const g = groupOf(h)
  if (!g || !g.members.has(m)) return null
  const devices: string[] = []
  for (const a of [...new Set([...g.members, m])].sort()) {
    const c = chainFor(a)
    if (c === E.SERVICE) { devices.push(a); continue }
    if (c === undefined || guestTest(a)) continue // as a message: no entry for them
    if (c.fork || c.invalidAbove) return null
    devices.push(...E.receivers(E.current(c)))
  }
  const set = E.deviceSet(devices)
  const key = E.pickKey([...keys.values()], 'g:' + h, set) as KeyRec | undefined
  if (!key || key.unconfirmedGroup?.length || (key.claimed && !key.mine && key.lists !== set)) return null
  const rumor = E.typingRumor(m, [['h', h], ...(root ? [['e', root]] : [])], undefined, stop)
  return E.groupTyping(device.secret, rumor, key.K, h)
}

/** Test builds (__enc.typing): why typing would or wouldn't go in group H now. */
export function typingWhy(h: string) {
  const g = groupOf(h), m = me()
  const devices: string[] = []
  for (const a of [...new Set([...(g?.members ?? []), m])].sort()) { const c = chainFor(a); if (c === E.SERVICE) devices.push(a); else if (c && !guestTest(a)) devices.push(...E.receivers(E.current(c))) }
  const set = E.deviceSet(devices)
  const held = [...keys.values()].filter((k) => k.conv === 'g:' + h).map((k) => ({ K: k.K.slice(0, 8), mine: k.mine, lists: k.lists === set ? 'same' : k.lists ? 'other' : '', claimed: k.claimed === set, at: k.at, unconfirmed: !!k.unconfirmedGroup?.length }))
  return { device: !!device, encrypts: groupEncrypts(h), listed: listedHere(), member: !!g?.members.has(m), members: g?.members.size, devices: devices.length, held, made: !!typingForGroup(h, undefined, false) }
}

/** A 28572 that came in: what it says, or null (no key held for its d: dropped, never fetched). */
export function readTyping(e: NostrEvent): E.TypingSeen | null {
  if (!device || e.kind !== E.TYPING) return null
  const d = E.named(e)
  if (!d) return null
  const h = hOf(e)
  if (h !== undefined) {
    const key = keys.get(d)
    if (!key || key.conv !== 'g:' + h) return null
    return E.readGroupTyping(e, key.k, h, chainFor, me())
  }
  const K = byAlias.get(d)
  const key = K ? keys.get(K) : undefined
  if (!key || key.group) return null
  return E.readPeopleTyping(e, key.k, key.conv, chainFor, me())
}

// ---- for the screens (Who can read this, Me › Devices) --------------------------------------

/** ACCOUNT's current list as the screens show it: its devices and readers (undefined: no list known;
 *  the service keys: themselves). Others are only ever shown as a count. */
export function devicesOf(account: string): { devices: string[]; readers: string[]; since?: Map<string, number> } | undefined {
  const c = chainFor(account)
  if (c === undefined) return undefined
  if (c === E.SERVICE) return { devices: [account], readers: [] }
  const cur = E.current(c)
  // when each one first appeared on a list (Added …), for my own rows
  const since = new Map<string, number>()
  for (const l of c.lists) for (const d of [...l.devices, ...l.readers]) if (!since.has(d)) since.set(d, l.created_at)
  return { devices: cur.devices, readers: cur.readers, since }
}
// ---- encrypted/removed-device: this device was removed (§16.6) ----------------------------------

export interface Removed { /** the account's newest list names another device */ others?: boolean; at: number; by?: string }
let removed: Removed | null = null
const removedListeners = new Set<() => void>()
export const removedNow = () => removed
export const onRemoved = (l: () => void) => { removedListeners.add(l) }
/** GET /api/v1/sessions/removed, NIP-98 signed by this DEVICE's key (a revoked session can't sign
 *  through the signer any more): {removed: false} | {removed: true, at, by_name?} | 404. */
let saidRemoved = 0, closing = false
const closeListeners = new Set<(why: 'app_off' | 'other', at: number) => void>()
export const onClosing = (l: (why: 'app_off' | 'other', at: number) => void) => { closeListeners.add(l); return () => { closeListeners.delete(l) } }
let asksAgain: ReturnType<typeof setTimeout> | undefined
// §16.6, by which key the lists are judged: the belfry key held when this device first saw itself listed, kept once for this session. What
// belfry.json names later proves nothing about a removal: a changed key closes, it never clears
// (trusted at first sight, on purpose: nothing better exists without a key known from elsewhere, and only a device that has just signed in
// can meet a swapped one; belfry-encryption, 26 Dec)
const KV_LISTED_BY = 'enc-listed-by'
let listedBy = ''
function noteListedBy() { if (!listedBy && belfry() && device && chainOnly(me())?.lists.some((l) => l.devices.includes(device!.pub))) { listedBy = belfry()!; void kvSet(KV_LISTED_BY, listedBy).catch(() => { listedBy = '' }) } }
let goneAt = 0
/** The belfry's signed lists held here say this device was on my list and the newest one lacks it: why is asked at once, not at the next
 *  round five minutes later (the lead's switch-off test, 26 Dec: a page looked alive and held back what was written). Once for each such
 *  list. The answer decides, not the list. A device not listed yet, right after its sign-in, is on no list: nothing is asked. */
function noticeGone() {
  const c = chainOnly(me()), cur = c && E.current(c)
  if (!cur || !device || cur.n === goneAt || cur.devices.includes(device.pub) || !c.lists.some((l) => l.devices.includes(device!.pub))) return
  goneAt = cur.n
  for (const ms of [0, 4000, 15_000]) setTimeout(() => { if (listedHere() !== 'yes') void checkRemoved() }, ms) // (the belfry may still be at it)
}
export async function checkRemoved(): Promise<void> {
  if (!device || removed || !stillHere()) return
  const url = `${BELFRY.api}/sessions/removed`
  const auth = finalizeEvent({ kind: 27235, content: '', created_at: Math.floor(Date.now() / 1000), tags: [['u', url], ['method', 'GET']] }, device.secret)
  let d: { removed?: unknown; at?: unknown; by_name?: unknown; why?: unknown; list?: unknown }
  try {
    const r = await belfryFetch(url, { headers: { Authorization: 'Nostr ' + b64json(auth) } })
    if (!r.ok) return // (503: the signer can't say just now)
    d = await r.json()
  } catch { return }
  if (d.removed !== true) { saidRemoved = 0; return }
  if (removed || closing || !device) return
  const at = typeof d.at === 'number' ? d.at : typeof d.at === 'string' ? Math.floor(Date.parse(d.at) / 1000) || 0 : 0
  // §16.6: it clears itself only when the person removed it ('you') AND the belfry's signed lists prove the drop: those held here and the
  // one in the answer (an ended session can read nothing on the relay) judged as ONE chain, none of them trusted for itself
  const proof = proofOfDrop(all(me()).filter((e) => e.kind === E.LIST), d.list, listedBy, me(), device.pub)
  if (d.why === 'you' && proof) {
    removed = { at, others: proof.others, ...(typeof d.by_name === 'string' && d.by_name.trim() ? { by: d.by_name.trim().slice(0, 80) } : {}) }
    removedListeners.forEach((l) => l())
    return
  }
  // everything else closes and clears nothing: another reason, none said (an older belfry), or no proof. Not on one answer alone: the
  // proof may be on its way, and an app's switch may be what ended it
  if (d.why !== 'app_off' && ++saidRemoved < 3) { if (!asksAgain) asksAgain = setTimeout(() => { asksAgain = undefined; void checkRemoved() }, 5000); return }
  closeNow(d.why === 'app_off' ? 'app_off' : 'other', at)
}
/** This account closes on this browser (closed.ts): App stops it, keeps what it holds, and starts the page again. */
/** The belfry's key a removal is judged by (closed.ts keeps it with a closed account); '' : this device never saw itself listed. */
export const knownBelfryKey = () => listedBy
/** This device's own key, for the one question a closed browser still asks (closed.ts). */
export const deviceSecret = () => (device ? bytesToHex(device.secret) : '')
export function closeNow(why: 'app_off' | 'other', at = Math.floor(Date.now() / 1000)) {
  if (closing || removed) return
  closing = true
  closeListeners.forEach((l) => l(why, at))
}

/** encrypted/signout-only: this device is alone on my list and holds keys (its earlier messages go with it). */
export function encOnlyDevice(): boolean {
  const c = chainOnly(me())
  return !!device && !!c && E.current(c).devices.length === 1 && E.current(c).devices[0] === device.pub && keys.size > 0
}
/** No other device of mine is on my list, and keys are held here: they are the last ones, also when this device was taken off it. */
export const encLastKeys = () => keys.size > 0 && !(chainOnly(me()) ? E.current(chainOnly(me())!).devices : []).some((d) => d !== device?.pub)
/** Is CONV (n:…) a format-3 conversation here (keys or messages seen for it, §18.6). */
export const encConvHere = (conv: string) => conv.startsWith('n:') && isEncConv([...conv.slice(2).split(','), me()])

// tests against a local relay (TEST_RELAYS): public facts only, never a secret
export const encProbe = async (h: string) => { const got = await queryPaged('groups', [{ kinds: [39002], '#d': [h] }], 5000).catch((e) => String(e)); return { got: Array.isArray(got) ? got.length : got, conn: connectionOf('groups'), members: [...(groupOf(h)?.members ?? [])].length, mine: !!groupOf(h)?.members.has(me()) } }
export const encWhy = (e: NostrEvent) => { const h = hOf(e) ?? ''; return { private: isPrivateGroup(h), first: groupFirstAt(h) ?? null, clear: clearInGroup(e), refused: refuseClear(e), sig: !!e.sig } }
export const testReadLists = readLists // (vectors/new-device.json: a read that begins when the case says)
export const encTest = () => ({ device: encDevice(), waits: following.size, follows: followed().length, keys: encKeyCount(), unresolved: unresolvedCount(), listed: listedHere(), on: encOn(), convs: [...encConvs.keys()], relay: BELFRY.mainRelay })
