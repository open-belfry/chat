// Group receipts (docs/receipts.md §2): one kind 38576 per person per group on the groups relay,
// d = h = the group, carrying "delivered", "read" and up to 20 "thread" values. The pure rules are
// receiptscore.ts (vectors/receipts.json); this file does the I/O: what this device has received and
// read becomes my receipt (written through the outbox, rate-limited), and the others' receipts become
// the marks under my messages. Private groups and conversations use 8576 (§3), not here.
import { readReceiptsOff } from './settings'
import { isPrivateGroup } from './enc/runtime'
import { kvGet, kvSet } from './db'
import { reading } from './guestmode'
import { group, rootOf } from './model'
import { ownMark, readReady } from './readstate'
import { RECEIPTS_MAX_MEMBERS, mergeReceipt, receiptMovesForward, receiptOf, type Receipt } from './receiptscore'
import { all, dropOutbox, outboxItems, subscribe, touch, type Ev } from './store'
import { enqueue, isLocalOnly, me, onEose, setExtraGroupsFilters } from './sync'

export const RECEIPT_KIND = 38576
const WEEK = 7 * 86400
const MAX_THREADS = 20
const KV_SENT = 'receipts-sent'
const KV_SEEN = 'receipts-seen'

/** One copy's values and when it was written: the times shown next to people ("Read 10:46"). */
interface Point { c: number; d: number; r: number | 'off'; t: Record<string, number> }
interface Seen { best: Receipt; points: Point[] }

let sent: Record<string, Receipt> = {} // per group: the last receipt this device wrote (kept across restarts)
let seen: Record<string, Record<string, Seen>> = {} // per group, per author (me included: my other devices)
const done = new Set<string>() // 38576 event ids taken in already
let owner = ''
let loaded = false
let checked = false // the groups relay answered this session: its copy of mine is known
let asked = false // the filter for my own copies went out (the next answer includes them)
const nowS = () => Math.floor(Date.now() / 1000)
const hOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'h')?.[1]
const dOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'd')?.[1]

/** May this group carry receipts at all (§2): not a private group (§3), at most 100 members. */
export function receiptsGroup(id: string): boolean {
  const g = group(id)
  return !!g && !isPrivateGroup(id) && g.members.size <= RECEIPTS_MAX_MEMBERS
}

/** The receipt of AUTHOR in GROUP: the highest values ever seen (§2). */
export const receiptFor = (groupId: string, author: string): Receipt | undefined => seen[groupId]?.[author]?.best
export const receiptsIn = (groupId: string): Record<string, Receipt> =>
  Object.fromEntries(Object.entries(seen[groupId] ?? {}).map(([k, s]) => [k, s.best]))
/** Has AUTHOR ever written a receipt in GROUP ("Not picked up yet" shows only for them, §2). */
export const everWrote = (groupId: string, author: string) => !!seen[groupId]?.[author]

/** When AUTHOR's receipts first said delivered (or read) up to AT, in the thread ROOT if given;
 *  undefined when they don't yet. The copy's own created_at (a copy fetched later is an upper bound). */
export function whenReached(groupId: string, author: string, at: number, what: 'd' | 'r', root?: string): number | undefined {
  const s = seen[groupId]?.[author]
  if (!s) return undefined
  for (const p of s.points) {
    const v = what === 'd' ? p.d : root ? (p.t[root] ?? 0) : p.r
    if (typeof v === 'number' && v >= at) return p.c
  }
  return undefined
}

// ---- reading ----------------------------------------------------------------------------

function take(e: Ev) {
  done.add(e.id)
  const g = dOf(e)
  if (!g || hOf(e) !== g) return // every copy carries h = d; one that differs is ignored (receipts.md 164c5dc)
  const gr = group(g)
  if (e.pubkey !== me() && !gr?.members.has(e.pubkey)) return // only the group's members count
  const r = receiptOf(e.tags)
  if (!r) return
  const per = (seen[g] ??= {})
  const had = per[e.pubkey]
  const newest = had?.points.length ? Math.max(...had.points.map((p) => p.c)) : 0
  const best = mergeReceipt(had?.best, r, e.created_at >= newest)
  const points = [...(had?.points ?? []), { c: e.created_at, d: r.delivered, r: r.read, t: r.threads }].sort((a, b) => a.c - b.c).slice(-40)
  per[e.pubkey] = { best, points }
}

let scanning = false
function scan() {
  if (!loaded || scanning) return
  scanning = true
  let changed = false
  try {
    for (const e of all(me())) {
      if (e.kind !== RECEIPT_KIND || e.pending || done.has(e.id)) continue
      take(e); changed = true
    }
  } finally { scanning = false }
  if (changed) { touch(); saveSeen() }
  watchSet()
  const groups = eligible()
  if (!groups.length || !checked) return
  const mineNow = myReceipts()
  for (const g of groups) { const r = mineNow.get(g); if (r) schedule(g, r) }
}

let seenTimer: ReturnType<typeof setTimeout> | undefined
function saveSeen() { clearTimeout(seenTimer); seenTimer = setTimeout(() => void kvSet(KV_SEEN, seen), 1000) }

// the groups to listen to: the channel on screen (kept for this page), and those with a message of
// mine of the last 7 days; one subscription for the whole set, re-sent only when the set changes
const opened = new Set<string>()
let watching = '-' // the set sent last ('-': none sent yet)
/** The channel on screen: its receipts are listened to. */
export function watchReceipts(groupId: string) {
  if (!groupId || opened.has(groupId)) return
  opened.add(groupId)
  watchSet()
}
function watchSet() {
  const mine = me()
  if (!mine || !loaded) return
  const since = nowS() - WEEK
  const set = new Set([...opened].filter(receiptsGroup))
  for (const e of all(mine)) {
    if (e.pubkey !== mine || (e.kind !== 9 && e.kind !== 1111) || e.created_at < since) continue
    const h = hOf(e)
    if (h && receiptsGroup(h)) set.add(h)
  }
  const key = [...set].sort().join(',')
  if (key === watching) return
  watching = key
  const hs = key ? key.split(',') : []
  setExtraGroupsFilters(() => [
    ...(hs.length ? [{ kinds: [RECEIPT_KIND], '#h': hs }] : []),
    { kinds: [RECEIPT_KIND], authors: [mine] }, // mine, from my other devices: a write starts from the highest
  ], 'receipts')
  asked = true
}

// ---- writing ----------------------------------------------------------------------------

/** Groups I write a receipt for: a member (not a reading guest), receipts allowed, and a message
 *  (kind 9 or 1111) of the last 7 days that is not mine (§2). */
function eligible(): string[] {
  const mine = me()
  if (!mine || reading()) return []
  const since = nowS() - WEEK
  const out = new Set<string>()
  for (const e of all(mine)) {
    if ((e.kind !== 9 && e.kind !== 1111) || e.pubkey === mine || e.pending || e.created_at < since) continue
    const h = hOf(e)
    if (h && !out.has(h) && group(h)?.members.has(mine) && receiptsGroup(h)) out.add(h)
  }
  return [...out]
}

/** What this device knows, per group. Only other people's messages move a value (a receipt, a
 *  reaction or my own message never causes a write, §2): delivered = the newest of their messages
 *  received; read = the newest of their channel messages at or under my read mark (`c`); a thread =
 *  the newest of their replies at or under my mark for it. One pass over the events. */
function myReceipts(): Map<string, Receipt> {
  const mine = me()
  const out = new Map<string, Receipt>()
  for (const e of all(mine)) {
    if ((e.kind !== 9 && e.kind !== 1111) || e.pubkey === mine || e.pending) continue
    const g = hOf(e)
    if (!g) continue
    let r = out.get(g)
    if (!r) out.set(g, (r = { delivered: 0, read: 0, threads: {} }))
    if (e.created_at > r.delivered) r.delivered = e.created_at
    if (e.kind === 9 && e.created_at <= ownMark('c', g) && e.created_at > (r.read as number)) r.read = e.created_at
    if (e.kind === 1111) {
      const root = rootOf(e)
      if (root && /^[0-9a-f]{64}$/.test(root) && e.created_at <= ownMark('t', root) && e.created_at > (r.threads[root] ?? 0)) r.threads[root] = e.created_at
    }
  }
  return out
}
export const myReceipt = (groupId: string): Receipt => myReceipts().get(groupId) ?? { delivered: 0, read: 0, threads: {} }

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const lastWrite = new Map<string, number>()
const queue: string[] = []
let lastAny = 0
let pumping: ReturnType<typeof setTimeout> | undefined

function schedule(g: string, now: Receipt) {
  if (!checked || timers.has(g) || queue.includes(g)) return
  if (!receiptMovesForward(sent[g], withRelay(g, now))) return
  const wait = Math.max(3000, (lastWrite.get(g) ?? 0) + 10_000 - Date.now()) // debounce 3 s, one per group per 10 s
  timers.set(g, setTimeout(() => { timers.delete(g); queue.push(g); pump() }, wait))
}

function pump() { // at most one group per second
  if (pumping) return
  const g = queue.shift()
  if (!g) return
  const wait = Math.max(0, lastAny + 1000 - Date.now())
  pumping = setTimeout(() => { pumping = undefined; void write(g).finally(pump) }, wait)
}

/** My values, raised to the copy the relay holds (another device of mine may be ahead) and to what
 *  this device sent before (a pruned read mark never moves a value back). */
function withRelay(g: string, now: Receipt): Receipt {
  let r = now
  const relay = seen[g]?.[me()]?.best
  if (relay) r = mergeReceipt(relay.read === 'off' ? { ...relay, read: 0 } : relay, r)
  const s = sent[g]
  if (s) r = mergeReceipt(s.read === 'off' ? { ...s, read: 0 } : s, r)
  const top = Object.entries(r.threads).sort((a, b) => b[1] - a[1]).slice(0, MAX_THREADS)
  // read receipts off (§5): read goes as "off" and no thread values; delivered still goes
  if (readReceiptsOff()) return { ...r, read: 'off', threads: {} }
  return { ...r, threads: Object.fromEntries(top) }
}

async function write(g: string) {
  if (!checked || !me() || reading() || !receiptsGroup(g) || !group(g)?.members.has(me())) return
  const r = withRelay(g, myReceipt(g))
  if (!receiptMovesForward(sent[g], r)) return
  const tags: string[][] = [['d', g], ['h', g]]
  if (r.delivered) tags.push(['delivered', String(r.delivered)])
  tags.push(['read', String(r.read)])
  for (const [root, at] of Object.entries(r.threads)) tags.push(['thread', root, String(at)])
  // an older receipt still waiting in the outbox is out of date now: this one replaces it
  for (const o of outboxItems()) if (o.kind === RECEIPT_KIND && o.status === 'queued' && !o.tries && o.tags.some((t) => t[0] === 'd' && t[1] === g)) await dropOutbox(o.localId)
  try { await enqueue('groups', { kind: RECEIPT_KIND, content: '', tags }) } catch { return } // refused (guest mode): silent
  lastAny = Date.now(); lastWrite.set(g, lastAny)
  sent = { ...sent, [g]: r }
  void kvSet(KV_SENT, sent)
}

// ---- start -------------------------------------------------------------------------------

let listening = false
export async function startReceipts() {
  if (owner === me()) return
  owner = me()
  loaded = false; checked = false; asked = false; sent = {}; seen = {}; done.clear(); watching = '-'; opened.clear()
  for (const t of timers.values()) clearTimeout(t)
  timers.clear(); lastWrite.clear(); queue.length = 0
  if (!listening) {
    listening = true
    onEose((target) => { if (target === 'groups' && asked && !checked) { checked = true; scan() } })
    let t: ReturnType<typeof setTimeout> | null = null
    subscribe(() => { t ??= setTimeout(() => { t = null; scan() }, 300) })
  }
  await readReady
  sent = (await kvGet<Record<string, Receipt>>(KV_SENT)) ?? {}
  seen = (await kvGet<Record<string, Record<string, Seen>>>(KV_SEEN)) ?? {}
  loaded = true
  if (isLocalOnly()) checked = true
  scan()
}
