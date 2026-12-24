import { utcToZoned, zonedToUtc } from './zones'
// A ticket's price (kind 30402 tags) and the words for it; only pure functions, so tools/vectors/check.mjs
// runs it against vectors/ticket-prices.json (the server's price_of is the reference).
/** A ticket's price (NIP-99 ["price", amount, currency]; Xavier, 2026-11-18): an ISO 4217 code (EUR),
 *  HOUR for time, or the host's own short label. No tag: free. A priced ticket is never self-served:
 *  people ask, the hosts mark it paid and admit them (the belfry agent's contract, belfry-sh). */
export interface Price { amount: string; currency: string; /** VAT rate in %, money only */ vat?: string; vatIncluded?: boolean; /** unix: this price ends then (or the next starts) */ until?: number }
/** One price of a ticket: without dates (["price", …]) or for a while (["price_at", amount, CUR, from, until]). */
export interface PriceRow { amount: string; currency: string; from?: number; until?: number }
export const PRICE_AMOUNT = /^\d{1,7}(\.\d{1,2})?$/
export const PRICE_LABEL = /^[\p{L}\p{N} ]{1,12}$/u
/** The words for a price (the server's Ticket.price_text, vectors/ticket-prices.json): "€15.50",
 *  "2 hours", "20 USD", "3 Time credits"; "Paid" for a price that can't be read. */
export function priceLabel(p: Price): string {
  if (!p.amount) return 'Paid'
  if (p.currency === 'EUR') return '€' + p.amount
  if (p.currency === 'HOUR') return `${p.amount} ${p.amount === '1' ? 'hour' : 'hours'}`
  return `${p.amount} ${p.currency}`
}
export const isMoney = (currency: string) => /^[A-Z]{3}$/.test(currency)
export const VAT_RATE = /^\d{1,2}(\.\d{1,2})?$/
/** "€50 + 21% VAT", "€50 incl. 21% VAT", "2 hours". */
export const priceFull = (p: Price) => priceLabel(p) + (p.vat && isMoney(p.currency) ? (p.vatIncluded ? ` incl. ${p.vat}% VAT` : ` + ${p.vat}% VAT`) : '')
// Dates of prices are the event's: read, shown and written in its time zone TZ, so a host elsewhere means, and everybody
// reads, the same day (the device's own only when the event has none).
const dayIn = (t: number, tz: string | undefined, o: Intl.DateTimeFormatOptions) => { try { return new Date(t * 1000).toLocaleDateString([], { ...o, timeZone: tz }) } catch { return new Date(t * 1000).toLocaleDateString([], o) } }
/** `until` is the moment a price stops (on sale while now < until), so its last day is the one a second before. */
export const lastDay = (until: number) => until - 1
/** Under a ticket's name: "€50 + 21% VAT · until 31 December 2026" (that day included), or "Not on sale now". */
export const priceLine = (t: { price?: Price; priced?: boolean; onSale?: boolean }, tz: string | undefined) =>
  t.priced && t.onSale === false ? 'Not on sale now' : t.price ? priceFull(t.price) + (t.price.until ? ` · until ${dayIn(lastDay(t.price.until), tz, { day: 'numeric', month: 'long', year: 'numeric' })}` : '') : ''
/** The days between two dated prices when nothing is on sale, in words (the form's warning): "31 December", "2 January to
 *  5 January". None with a price without dates (it fills them), nor for days that are over. */
export function daysOff(rows: PriceRow[], tz: string | undefined, now = Date.now() / 1000): string[] {
  if (rows.some((r) => r.from === undefined && r.until === undefined)) return []
  const out: string[] = []
  const day = (t: number) => dayIn(t, tz, { day: 'numeric', month: 'long' })
  let end: number | undefined // on sale without a break up to here
  for (const r of [...rows].sort((a, b) => (a.from ?? -Infinity) - (b.from ?? -Infinity))) {
    if (end !== undefined && r.from !== undefined && r.from > end && r.from > now) {
      const a = day(end), b = day(lastDay(r.from))
      out.push(a === b && r.from - end < 3 * 86400 ? a : `${a} to ${b}`)
    }
    end = Math.max(end ?? -Infinity, r.until ?? Infinity)
  }
  return out
}
const CURRENCY = /^[A-Za-z0-9][A-Za-z0-9 ]{0,11}$/
/** A readable [amount, currency] (the server's _amount): "007.10" → "7.10", "12.5" → "12.50", "eur" → "EUR", "hours" → "HOUR". */
function readAmount(raw = '', cur = ''): [string, string] | undefined {
  raw = raw.trim(); cur = cur.split(/\s+/).filter(Boolean).join(' ')
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(raw) || !CURRENCY.test(cur)) return undefined
  const [whole, frac0 = ''] = raw.split('.')
  const frac = frac0.replace(/0+$/, '')
  const amount = String(Number(whole)) + (frac ? '.' + frac.padEnd(2, '0') : '')
  if (['HOUR', 'HOURS'].includes(cur.toUpperCase())) cur = 'HOUR'
  else if (/^[A-Za-z]{3}$/.test(cur)) cur = cur.toUpperCase()
  return [amount, cur]
}
const ts = (x = '') => (/^\d{9,11}$/.test(x) ? Number(x) : undefined)

/** What a ticket costs now: a port of the server's price_of (docs/checkin.md "Ticket prices"; checked
 *  against vectors/ticket-prices.json). The first dated price whose time it is, else the plain one;
 *  no price tag or an amount of zero now = free; a tag that can't be read still counts as priced
 *  (price.amount empty: "Paid"), so a ticket meant to be paid is never handed out for free; dated
 *  prices and none of them now, with no plain price = not on sale. */
export function pricesOf(tags: string[][], now = Date.now() / 1000): { price?: Price; priced: boolean; prices: PriceRow[]; onSale: boolean } {
  const base = tags.find((t) => t[0] === 'price')
  const dated = tags.filter((t) => t[0] === 'price_at')
  if (!base && !dated.length) return { priced: false, prices: [], onSale: true }
  let unreadable = false
  const rows: PriceRow[] = []
  for (const t of dated) {
    const got = readAmount(t[1], t[2])
    const start = (t[3] ?? '').trim(), end = (t[4] ?? '').trim()
    if (!got || (start && ts(start) === undefined) || (end && ts(end) === undefined)) { unreadable = true; continue }
    rows.push({ amount: got[0], currency: got[1], from: ts(start), until: ts(end) })
  }
  const plain = base ? readAmount(base[1], base[2]) : undefined
  if (base && !plain) unreadable = true
  if (plain) rows.push({ amount: plain[0], currency: plain[1] })
  if (unreadable) return { price: { amount: '', currency: '' }, priced: true, prices: rows, onSale: true }
  const cur = rows.find((r) => (r.from === undefined || r.from <= now) && (r.until === undefined || now < r.until))
  if (!cur) return { priced: true, prices: rows, onSale: false } // dated prices only, none of them now
  if (Number(cur.amount) === 0) return { priced: false, prices: rows, onSale: true }
  let until = cur.until
  if (until === undefined && plain && cur === rows[rows.length - 1]) {
    // the plain price holds until the next dated one starts
    const later = rows.slice(0, -1).map((r) => r.from).filter((f): f is number => f !== undefined && f > now)
    until = later.length ? Math.min(...later) : undefined
  }
  const price: Price = { amount: cur.amount, currency: cur.currency, until }
  const vat = tags.find((t) => t[0] === 'vat')
  if (vat && /^[A-Z]{3}$/.test(cur.currency)) {
    const rate = (vat[1] ?? '').trim()
    if (/^\d{1,2}(\.\d{1,2})?$/.test(rate)) { price.vat = rate.includes('.') ? rate.replace(/0+$/, '').replace(/\.$/, '') : rate; price.vatIncluded = vat[2] === 'included' }
  }
  return { price, priced: true, prices: rows, onSale: true }
}

// ---- the hosts' form ----
/** A price row of the sheet: an amount, and optional dates (YYYY-MM-DD, in the event's time zone). */
export interface FormPrice { amount: string; from: string; until: string }
/** What the form holds about a ticket's prices. */
export interface PriceForm { /** empty amounts: free */ prices: FormPrice[]; /** EUR, HOUR, or the host's label */ currency: string; /** money only; empty: no VAT */ vat: string; vatIncluded: boolean }
const nextDay = (s: string) => new Date(Date.parse(s + 'T00:00:00Z') + 86400e3).toISOString().slice(0, 10) // (of the calendar: no zone in it)
const dayStart = (s: string, tz?: string) => (s ? zonedToUtc(s, tz) : undefined)
/** When a price "until" day S stops: the start of the next day there. */
const dayEnd = (s: string, tz?: string) => (s ? zonedToUtc(nextDay(s), tz) : undefined)
/** The day of T there, as a date input's value; and the last day of a price that stops at T. */
export const dayInput = (t: number | undefined, tz: string | undefined) => (t ? utcToZoned(new Date(t * 1000), tz).slice(0, 10) : '')
export const lastDayInput = (t: number | undefined, tz: string | undefined) => (t ? dayInput(lastDay(t), tz) : '')
/** The form's price tags, or why they can't be written (the sheet shows it). Free: no tags. */
export function formPriceTags(t: PriceForm, tz: string | undefined): { tags: string[][]; error?: string } {
  const currency = t.currency.trim()
  const rows = t.prices.map((r) => ({ ...r, amount: r.amount.trim().replace(',', '.') })).filter((r) => r.amount)
  if (!rows.length) return { tags: [] }
  if (rows.some((r) => !PRICE_AMOUNT.test(r.amount) || !(Number(r.amount) > 0))) return { tags: [], error: 'A price like 15 or 7.50' }
  if (!PRICE_LABEL.test(currency)) return { tags: [], error: 'Say what it is paid in' }
  const plain = rows.filter((r) => !r.from && !r.until)
  if (plain.length > 1) return { tags: [], error: 'Only one price without dates' }
  if (rows.some((r) => r.from && r.until && r.until < r.from)) return { tags: [], error: 'A price ends after it starts' }
  const tags: string[][] = []
  for (const r of rows.filter((x) => x.from || x.until)) tags.push(['price_at', String(Number(r.amount)), currency, String(dayStart(r.from, tz) ?? ''), String(dayEnd(r.until, tz) ?? '')])
  if (plain[0]) tags.push(['price', String(Number(plain[0].amount)), currency])
  const rate = t.vat.trim().replace(',', '.')
  if (isMoney(currency) && rate) {
    if (!VAT_RATE.test(rate)) return { tags: [], error: 'A VAT rate like 21 or 5.5' }
    if (Number(rate) > 0) tags.push(t.vatIncluded ? ['vat', String(Number(rate)), 'included'] : ['vat', String(Number(rate))])
  }
  return { tags }
}
