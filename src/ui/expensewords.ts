// The words and numbers of expenses (docs/expenses.md §1, §7): amounts in the reader's own way of writing, typed amounts read without
// guessing, what a record means for me.
import { UNITS, effect, type Version } from '../core/expenses'
import { displayName, shownTitle } from '../core/model'
import { me } from '../core/sync'
import { firstName } from './firstname'

const fmts = new Map<string, Intl.NumberFormat>()
const fmt = (unit: string) => {
  let f = fmts.get(unit)
  const d = UNITS[unit] ?? 2
  if (!f) fmts.set(unit, (f = new Intl.NumberFormat(undefined, { style: 'currency', currency: unit.toUpperCase(), minimumFractionDigits: d, maximumFractionDigits: d })))
  return f
}
/** 4250 eur → "€42.50" ("42,50 €" for who reads that way) */
export const money = (n: number, unit: string) => fmt(unit).format(n / 10 ** (UNITS[unit] ?? 2))
/** The currency's own sign, or its code when it has no short one (EXP-5). */
export function sign(unit: string): string {
  let s = ''
  try { s = new Intl.NumberFormat('en', { style: 'currency', currency: unit.toUpperCase(), currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? '' } catch { /* an old browser: the code */ }
  return s && [...s].length <= 2 ? s : unit.toUpperCase()
}
export function currencyName(unit: string): string {
  try { return new Intl.DisplayNames(undefined, { type: 'currency' }).of(unit.toUpperCase()) ?? unit.toUpperCase() } catch { return unit.toUpperCase() }
}
/** "42.50", as a field shows it, in this reader's decimals */
export const plain = (n: number, unit: string) => { const d = UNITS[unit] ?? 2; return new Intl.NumberFormat(undefined, { useGrouping: false, minimumFractionDigits: d, maximumFractionDigits: d }).format(n / 10 ** d) }
/** What somebody typed, in the smallest unit; null when it is not one clear amount. Never a guess: "1.250" of a currency with cents can
 *  mean two things, so it is refused (1250 and 1.250,00 are clear). */
export function readAmount(text: string, unit: string): number | null {
  const d = UNITS[unit] ?? 2, t = text.replace(/[\s'’  ]/g, '')
  const m = /^(\d{1,3}(?:([.,])\d{3})+|\d+)(?:([.,])(\d*))?$/.exec(t)
  if (!m) return null
  const [, whole, group, point, cents = ''] = m
  if (group && (point === group || (!point && d))) return null
  if (cents.length > d || (point && !d)) return null
  const n = Number(whole.replace(/[.,]/g, '') + cents.padEnd(d, '0'))
  return n >= 1 && n <= 999_999_999_999 ? n : null
}

const REGION: Record<string, string> = Object.fromEntries(Object.entries({
  eur: 'AD AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK', usd: 'US EC SV PR', gbp: 'GB IM JE GG', chf: 'CH LI', dkk: 'DK FO GL', sek: 'SE', nok: 'NO', isk: 'IS', pln: 'PL', czk: 'CZ', huf: 'HU', ron: 'RO', rsd: 'RS', uah: 'UA', try: 'TR',
  cad: 'CA', mxn: 'MX', brl: 'BR', ars: 'AR', clp: 'CL', cop: 'CO', pen: 'PE', uyu: 'UY', aud: 'AU', nzd: 'NZ CK', jpy: 'JP', cny: 'CN', krw: 'KR', inr: 'IN BT', idr: 'ID', thb: 'TH', vnd: 'VN', php: 'PH', myr: 'MY', sgd: 'SG', hkd: 'HK', twd: 'TW', ils: 'IL PS', aed: 'AE', sar: 'SA',
  zar: 'ZA', mad: 'MA', egp: 'EG', tnd: 'TN', kes: 'KE', ngn: 'NG', ghs: 'GH', xof: 'SN CI BJ BF ML NE TG', xaf: 'CM GA CG TD CF GQ', xpf: 'PF NC WF',
}).flatMap(([u, l]) => l.split(' ').map((c) => [c, u])))
/** What a place's currency starts as: the device's region (§5). */
export function deviceCurrency(): string {
  for (const l of navigator.languages ?? [navigator.language]) { try { const u = REGION[new Intl.Locale(l).region ?? '']; if (u) return u } catch { /* not a locale */ } }
  return 'eur'
}

const EMOJI = /^((?:\p{Regional_Indicator}{2})|(?:\p{Extended_Pictographic}️?\p{Emoji_Modifier}?(?:‍\p{Extended_Pictographic}️?\p{Emoji_Modifier}?)*))\s*/u
/** a title's own emoji, and the rest */
export function leadEmoji(title: string): [string, string] { const m = EMOJI.exec(title); return m ? [m[1], title.slice(m[0].length)] : ['', title] }

export const who = (k: string) => (k === me() ? 'You' : firstName(k))
const lower = (k: string) => (k === me() ? 'you' : firstName(k))
export const KIND = { expense: 'Expense', income: 'Income', transfer: 'Transfer' } as const
/** What a record is called: its title without the emoji; none: who paid whom, or its kind (§1). */
export function nameOf(v: Version): string {
  const t = shownTitle(leadEmoji(v.title)[1].trim())
  return t || (v.type === 'transfer' ? `${who(v.payers[0].who)} paid ${lower(v.shares[0].who)}` : KIND[v.type])
}
const names = (l: string[]) => (l.length <= 2 ? l.map(who).join(' and ') : `${who(l[0])} and ${l.length - 1} others`)
/** "Ana paid", "Received by Ana", "Transfer" */
export const paidWords = (v: Version) => (v.type === 'transfer' ? 'Transfer' : v.type === 'income' ? `Received by ${v.payers.length === 1 ? lower(v.payers[0].who) : names(v.payers.map((p) => p.who))}` : `${names(v.payers.map((p) => p.who))} paid`)
/** What it means for me: "you owe €14.16", "you lent €12.00", "you get €15.00", "not you". */
export function myPart(v: Version): { text: string; tone: '' | 'owe' | 'get' } {
  const m = me(), n = effect({ ...v, removed: false })[m] ?? 0
  if (![...v.payers, ...v.shares].some((p) => p.who === m)) return { text: 'not you', tone: '' }
  if (v.type === 'transfer') return { text: n > 0 ? 'you paid' : 'you received', tone: '' }
  if (!n) return { text: 'nothing to settle', tone: '' }
  if (n < 0) return { text: `you owe ${money(-n, v.unit)}`, tone: 'owe' }
  return { text: `${v.type === 'income' ? 'you get' : 'you lent'} ${money(n, v.unit)}`, tone: 'get' }
}
export const balanceWords = (n: number, unit: string) => (n > 0 ? `You are owed ${money(n, unit)}` : `You owe ${money(-n, unit)}`)
/** everybody in a record, who paid first */
export const everyone = (v: Version) => [...new Set([...v.payers, ...v.shares].map((p) => p.who))]
export const longName = (k: string) => (k === me() ? 'You' : displayName(k))
export const today = (shift = 0) => { const d = new Date(); d.setDate(d.getDate() + shift); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
/** a calendar day as a date of this device (its noon: the same day in any time zone) */
export const dayDate = (s: string) => new Date(s + 'T12:00:00')
