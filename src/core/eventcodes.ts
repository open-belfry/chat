// Discount codes, the hosts' side (EV-73, EV-75, EV-110; docs/sales.md §18.3; Events canvas events/codes-menu, -empty,
// -list, -new, -new-saving, -detail, -paused, -delete, approved 16 Dec). The words are the phones' (Android HostCodes.kt,
// iOS CodesUI.swift). Amounts are euros on the wire, cents here. Never the server's text: fixed words by error code.
import { BELFRY } from '../config'
import { isLocalOnly, me, newId, signedFetch } from './sync'
import { childrenOf, type CalEvent } from './model'
import { touch } from './store'
import { isHost, tickets, type Ticket } from './events'
import { normCode } from './orders'
import { isMoney } from './prices'
import { utcToZoned, zonedToUtc } from './zones'

export interface EventCode {
  code: string; kind: 'percent' | 'amount'; /** a percent, or cents */ value: number; currency?: string
  /** null: every ticket of the event and of the events in it that its maker hosts; else ticket d tags */ tickets: string[] | null
  maxTickets?: number; /** cents */ maxValue?: number; expiresAt?: number; state: string; note: string; madeBy?: string; madeAt: number
  usedTickets: number; /** cents */ usedValue: number; orders: number; held: number; closed?: 'paused' | 'expired' | 'used_up' | 'deleted'
}
export interface CodeUse { name: string; tickets: number; held: boolean; at: number; /** cents this code took off */ off?: number }

export const CODE_ERRORS: Record<string, string> = {
  invalid_code: 'A code is 5 to 32 letters, digits or dashes.',
  code_taken: 'This code is taken, try another.',
  unknown_ticket: 'One of these tickets isn’t this event’s any more.',
  event_over: 'This event is over or cancelled: it takes no new codes.',
  too_many: 'Too many codes made for now. Try again in an hour.',
  not_host: 'Only the event’s hosts see its codes.',
  unknown_event: 'There is no such event here.',
  unsupported: 'This belfry can’t sell tickets with codes.',
  unknown_code: 'This code isn’t here any more.',
  deleted: 'This code was deleted.',
  network: 'No connection to the belfry. Check your connection and try again.',
}
const FIELD: Record<string, string> = {
  value: 'Check the amount off.', max_tickets: 'Tickets: 1 to 10 000.', max_value: 'Check the total off.',
  expires_at: 'The end must be in the future, within five years.', tickets: 'Choose the tickets again.', note: 'The note is too long.',
}
export class CodeError extends Error { constructor(public code: string, field = '') { super(code === 'invalid' ? FIELD[field] ?? 'Check the form.' : CODE_ERRORS[code] ?? 'That did not work. Try again.') } }

// ---- amounts ----
/** "12", "12.5", "12,50" → cents; undefined for anything else. */
export const centsOf = (s: string): number | undefined => { const t = s.trim().replace(',', '.'); return /^\d{1,7}(\.\d{1,2})?$/.test(t) && Number(t) <= 1e6 ? Math.round(Number(t) * 100) : undefined }
const wire = (cents: number) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100))
/** "€15", "€12.50"; another currency: "8 GBP". */
export const codeMoney = (cents: number, currency = 'EUR') => (currency === 'EUR' ? '€' + wire(cents) : `${wire(cents)} ${currency}`)
/** What a code takes off one ticket of AMOUNT cents, never more than its price (§18.4). */
export const offCents = (kind: string, value: number, amount: number) => Math.min(amount, Math.max(0, kind === 'percent' ? Math.floor((amount * value + 50) / 100) : value))

// ---- reading the belfry's answers ----
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const cents = (v: unknown) => (typeof v === 'string' ? centsOf(v) : num(v) !== undefined && num(v)! >= 0 ? Math.round(num(v)! * 100) : undefined)
function codeOf(o: Record<string, unknown>): EventCode | undefined {
  const kind = o.kind, value = kind === 'percent' ? num(o.value) : kind === 'amount' ? cents(o.value) : undefined
  if (typeof o.code !== 'string' || !/^[A-Z0-9][A-Z0-9-]{2,39}$/.test(o.code) || !value) return undefined
  const used = (o.used ?? {}) as Record<string, unknown>
  return {
    code: o.code, kind: kind as EventCode['kind'], value, currency: typeof o.currency === 'string' && isMoney(o.currency) ? o.currency : undefined,
    tickets: Array.isArray(o.tickets) ? o.tickets.filter((t): t is string => typeof t === 'string') : null,
    maxTickets: num(o.max_tickets), maxValue: cents(o.max_value), expiresAt: num(o.expires_at), state: typeof o.state === 'string' ? o.state : 'active',
    note: typeof o.note === 'string' ? o.note.trim().slice(0, 200) : '', madeBy: typeof o.made_by === 'string' && /^[0-9a-f]{64}$/.test(o.made_by) ? o.made_by : undefined, madeAt: num(o.made_at) ?? 0,
    usedTickets: num(used.tickets) ?? 0, usedValue: cents(used.value) ?? 0, orders: num(used.orders) ?? 0, held: num(used.held) ?? 0,
    closed: ['paused', 'expired', 'used_up', 'deleted'].includes(o.closed as string) ? (o.closed as EventCode['closed']) : undefined,
  }
}
function useOf(o: Record<string, unknown>): CodeUse {
  const name = typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, 100) : ''
  // the belfry already says "Somebody" for an address or a key; never shown as text here either
  return { name: !name || name.includes('@') || /^(npub1|[0-9a-f]{32})/i.test(name) ? 'Somebody' : name, tickets: num(o.tickets) ?? 0, held: o.state === 'held', at: num(o.at) ?? 0, off: cents(o.off) }
}

// ---- the belfry ----
const lists = new Map<string, EventCode[]>()
/** The event's codes as last read here, newest first. */
export const codesHere = (e: CalEvent) => lists.get(e.d)
const keep = (e: CalEvent, f: (l: EventCode[]) => EventCode[]) => { lists.set(e.d, f(lists.get(e.d) ?? [])); touch() }
const swap = (e: CalEvent, c: EventCode) => keep(e, (l) => l.map((x) => (x.code === c.code ? c : x)))
async function call(e: CalEvent, path: string, body?: unknown): Promise<Record<string, unknown>> {
  let r: Response
  try { r = await signedFetch(`${BELFRY.api}/events/${encodeURIComponent(e.d)}/codes${path}`, body === undefined ? 'GET' : 'POST', body) } catch { throw new CodeError('network') }
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok) throw new CodeError(String(j.error ?? 'failed'), String(j.field ?? ''))
  return j
}
export async function loadCodes(e: CalEvent) {
  if (isLocalOnly()) { if (!lists.has(e.d)) keep(e, () => demoCodes(e)); return }
  const j = await call(e, '')
  keep(e, () => (Array.isArray(j.codes) ? j.codes : []).map((x) => codeOf(x as Record<string, unknown>)).filter((x): x is EventCode => !!x))
}
/** Who used a code (and the code, fresh). */
export async function loadUses(e: CalEvent, code: string): Promise<CodeUse[]> {
  if (isLocalOnly()) return demoUses(lists.get(e.d)?.find((c) => c.code === code))
  const j = await call(e, '/' + encodeURIComponent(code)), c = codeOf(j)
  if (c) swap(e, c)
  return (Array.isArray(j.uses) ? j.uses : []).map((x) => useOf(x as Record<string, unknown>))
}
export async function pauseCode(e: CalEvent, c: EventCode, on: boolean) {
  const state = on ? 'paused' : 'active'
  if (isLocalOnly()) return swap(e, { ...c, state, closed: on ? 'paused' : undefined })
  const got = codeOf(await call(e, '/' + encodeURIComponent(c.code), { state }))
  if (got) swap(e, got); else await loadCodes(e)
}
export async function deleteCode(e: CalEvent, c: EventCode) {
  if (!isLocalOnly()) await call(e, `/${encodeURIComponent(c.code)}/delete`, {})
  keep(e, (l) => l.filter((x) => x.code !== c.code))
}

// ---- the form ----
export interface CodeForm {
  code: string; kind: 'percent' | 'amount'; value: string; /** ticket d tags; used when not `all` */ chosen: string[]; all: boolean
  maxTickets: string; maxValue: string; /** YYYY-MM-DD: the last day, whole unless a time says else (EV-110) */ endDay: string; /** HH:mm, '' = the end of that day */ endTime: string
  /** the same on every try of this form (docs/retries.md) */ clientId: string
}
export const emptyCode = (): CodeForm => ({ code: '', kind: 'percent', value: '', chosen: [], all: true, maxTickets: '', maxValue: '', endDay: '', endTime: '', clientId: 'k' + newId().replace(/[^A-Za-z0-9]/g, '').slice(0, 24).padEnd(12, '0') })
const VALID = /^[A-Z0-9][A-Z0-9-]{4,31}$/
export const codeFormed = (s: string) => VALID.test(normCode(s))
export const formValue = (f: CodeForm) => (f.kind === 'percent' ? (/^\d{1,3}$/.test(f.value.trim()) && +f.value >= 1 && +f.value <= 100 ? +f.value : undefined) : centsOf(f.value) || undefined)
/** When a code ending on DAY (at TIME) stops, in the event's time zone. No time: all of that day counts. */
export function codeEnd(day: string, time: string, tz: string | undefined): number | undefined {
  if (!day) return undefined
  if (time) return zonedToUtc(`${day}T${time}`, tz)
  return zonedToUtc(new Date(Date.parse(day + 'T00:00:00Z') + 86400e3).toISOString().slice(0, 10), tz)
}
/** The body of POST …/codes, or undefined while something is missing or can't be sent. */
export function codeBody(f: CodeForm, tz: string | undefined, now = Date.now() / 1000): Record<string, unknown> | undefined {
  const value = formValue(f), most = f.maxTickets.trim(), total = f.maxValue.trim(), end = codeEnd(f.endDay, f.endTime, tz)
  if (!codeFormed(f.code) || !value || (!f.all && !f.chosen.length)) return undefined
  if (most && !(/^\d{1,5}$/.test(most) && +most >= 1 && +most <= 10000)) return undefined
  if (total && !centsOf(total)) return undefined
  if (end !== undefined && (end <= now || end > now + 5 * 365 * 86400)) return undefined
  return { code: normCode(f.code), kind: f.kind, value: f.kind === 'percent' ? value : wire(value), ...(f.all ? {} : { tickets: f.chosen }),
    ...(most ? { max_tickets: +most } : {}), ...(total ? { max_value: wire(centsOf(total)!) } : {}), ...(end ? { expires_at: end } : {}), client_id: f.clientId }
}
export async function createCode(e: CalEvent, body: Record<string, unknown>): Promise<EventCode> {
  let j: Record<string, unknown>
  if (isLocalOnly()) {
    if (lists.get(e.d)?.some((c) => c.code === body.code)) throw new CodeError('code_taken')
    j = { ...body, currency: body.kind === 'amount' ? 'EUR' : null, state: 'active', made_by: me(), made_at: Math.floor(Date.now() / 1000) }
  } else j = await call(e, '', body)
  const c = codeOf(j)
  if (!c) throw new CodeError('failed')
  keep(e, (l) => [c, ...l.filter((x) => x.code !== c.code)])
  return c
}
/** "Make one": XXXX-XXXX-XXXX, in the belfry's own alphabet (no 0/O, 1/I). */
export function makeCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => A[x % 32]).join('')
  return `${r.slice(0, 4)}-${r.slice(4, 8)}-${r.slice(8)}`
}
export interface Covered { t: Ticket; /** another event's, in this one */ of?: CalEvent }
/** The tickets "All tickets" covers: this event's, and those of the events in it that I host too (§18.2). */
export function coveredTickets(e: CalEvent): { list: Covered[]; mine: CalEvent[]; others: CalEvent[] } {
  const kids = childrenOf(e), mine = kids.filter(isHost)
  const own = (x: CalEvent) => tickets(x).filter((t) => !t.implicit)
  return { list: [...own(e).map((t) => ({ t })), ...mine.flatMap((of) => own(of).map((t) => ({ t, of })))], mine, others: kids.filter((k) => !isHost(k)) }
}

// ---- words ----
export const codeOver = (c: EventCode) => !!c.closed && c.closed !== 'paused'
export const codePaused = (c: EventCode) => c.closed === 'paused' || (!c.closed && c.state === 'paused')
export const codeState = (c: EventCode) => (codePaused(c) ? 'Paused' : c.closed === 'expired' ? 'Expired' : c.closed === 'used_up' ? 'Used up' : c.closed === 'deleted' ? 'Deleted' : 'Active')
/** How much of the nearest count limit is used, 0 to 1 (the row's bar). */
export const codeUsed = (c: EventCode): number | undefined => { const l = [...(c.maxTickets ? [c.usedTickets / c.maxTickets] : []), ...(c.maxValue ? [c.usedValue / c.maxValue] : [])]; return l.length ? Math.min(1, Math.max(...l)) : undefined }
const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }
export const codeDay = (t: number, tz: string | undefined, o = DAY) => { try { return new Date(t * 1000).toLocaleDateString('en-GB', { ...o, timeZone: tz }) } catch { return new Date(t * 1000).toLocaleDateString('en-GB', o) } }
/** When it ends: "31 Dec" for a whole last day, "31 Dec, 18:00" for a time. */
export function endWords(t: number, tz: string | undefined): string {
  const at = utcToZoned(new Date(t * 1000), tz).slice(11)
  return at === '00:00' ? codeDay(t - 1, tz) : `${codeDay(t, tz)}, ${at}`
}
export const offWords = (c: EventCode) => (c.kind === 'percent' ? `${c.value}% off` : `${codeMoney(c.value, c.currency)} off`)
export function forWords(c: EventCode, e: CalEvent): string {
  if (!c.tickets) return 'All tickets'
  const all = coveredTickets(e).list
  return c.tickets.map((d) => { const x = all.find((y) => y.t.d === d); return x ? x.t.title + (x.of ? ` (${x.of.title})` : '') : 'another event’s ticket' }).join(', ') || 'No ticket'
}
/** "7 of 30 tickets · until 10 Jan", "€96 of €200 given", "3 tickets so far". */
export function limitWords(c: EventCode, tz: string | undefined): string {
  const l = [...(c.maxTickets ? [`${c.usedTickets} of ${c.maxTickets} tickets`] : []), ...(c.maxValue ? [`${codeMoney(c.usedValue, c.currency)} of ${codeMoney(c.maxValue, c.currency)} given`] : []), ...(c.expiresAt ? [(c.closed === 'expired' ? 'Ended ' : 'until ') + endWords(c.expiresAt, tz)] : [])]
  return l.join(' · ') || (c.usedTickets === 1 ? '1 ticket so far' : `${c.usedTickets} tickets so far`)
}
export function timeLeft(at: number, now = Date.now() / 1000): string {
  const s = at - now
  if (s <= 0) return 'Ended'
  const n = s < 86400 ? Math.max(1, Math.floor(s / 3600)) : Math.ceil(s / 86400)
  return `${n} ${s < 86400 ? 'hour' : 'day'}${n === 1 ? '' : 's'}`
}
export const deleteWords = (n: number) => `Nobody can use it any more.${n === 0 ? '' : n === 1 ? ' The order that used it keeps its price, and it stays in its receipt.' : ` The ${n} orders that used it keep their price, and it stays in their receipts.`} To stop it for a while instead, pause it.`

// ---- demo (the board's codes) ----
function demoCodes(e: CalEvent): EventCode[] {
  if (/no-codes/.test(e.slug ?? '')) return []
  const now = Math.floor(Date.now() / 1000), first = coveredTickets(e).list[0]?.t.d, x = { state: 'active', note: '', madeBy: me(), madeAt: now - 15 * 86400, held: 0, tickets: null }
  const end = codeEnd(utcToZoned(new Date((now + 24 * 86400) * 1000), e.tz).slice(0, 10), '', e.tz)!
  return [
    { ...x, code: 'NEIGHBOUR10', kind: 'percent', value: 10, maxTickets: 30, expiresAt: end, usedTickets: 7, usedValue: 4300, orders: 4, held: 1 },
    { ...x, code: 'EARLYMILL', kind: 'percent', value: 20, tickets: first ? [first] : null, maxValue: 20000, state: 'paused', closed: 'paused', usedTickets: 12, usedValue: 9600, orders: 7 },
    { ...x, code: 'KITCHENCREW', kind: 'amount', value: 1500, currency: 'EUR', maxTickets: 12, closed: 'used_up', usedTickets: 12, usedValue: 18000, orders: 9 },
  ]
}
function demoUses(c?: EventCode): CodeUse[] {
  const now = Math.floor(Date.now() / 1000)
  return c?.code === 'NEIGHBOUR10' ? [{ name: 'Chloé Martin', tickets: 1, held: true, at: now - 86400, off: 700 }, { name: 'Lina Moreau', tickets: 2, held: false, at: now - 3 * 86400, off: 1200 }, { name: 'Ben Okafor', tickets: 2, held: false, at: now - 5 * 86400, off: 1200 }, { name: 'Emma Lind', tickets: 2, held: false, at: now - 7 * 86400, off: 1200 }] : []
}
