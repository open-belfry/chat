// Expenses in a channel, a group or a private conversation (open-belfry/server docs/expenses.md, EXP-…):
// what counts as a record, which version of it counts, how an amount is split, who is owed what and the
// payments that settle it. Pure: no store, no network, no clock. Checked by vectors/expenses.json.
// Amounts are whole numbers in the currency's smallest unit, never decimals.

export const EXPENSE = 2110, EXPENSE_EDIT = 1010, EXPENSE_COMMENT = 2103, EXPENSE_SETTING = 30078
export const SETTING_D = 'belfry:expenses'
export const TITLE_MAX = 200, PEOPLE_MAX = 100, WEIGHT_MAX = 999
const HEX = /^[0-9a-f]{64}$/, AMOUNT = /^[1-9][0-9]{0,11}$/, WEIGHT = /^[1-9][0-9]{0,2}$/

/** ISO 4217 codes (lower case, as NIP-60's `unit`) by their number of decimals */
const CODES: Record<number, string> = {
  2: 'aed afn all amd aoa ars aud awg azn bam bbd bdt bmd bnd bob brl bsd btn bwp byn bzd cad cdf chf cny cop crc cup cve czk dkk dop dzd egp ern etb eur fjd fkp gbp gel ghs gip gmd gtq gyd hkd hnl htg huf idr ils inr irr jmd kes kgs khr kpw kyd kzt lak lbp lkr lrd lsl mad mdl mga mkd mmk mnt mop mru mur mvr mwk mxn myr mzn nad ngn nio nok npr nzd pab pen pgk php pkr pln qar ron rsd rub sar sbd scr sdg sek sgd shp sle sos srd ssp stn svc syp szl thb tjs tmt top try ttd twd tzs uah usd uyu uzs ved ves wst xcd xcg yer zar zmw zwg',
  0: 'bif clp djf gnf isk jpy kmf krw pyg rwf ugx vnd vuv xaf xof xpf',
  3: 'bhd iqd jod kwd lyd omr tnd',
}
export const UNITS: Record<string, number> = Object.fromEntries(Object.entries(CODES).flatMap(([d, l]) => l.split(' ').map((c) => [c, Number(d)])))
export const isUnit = (u: unknown): u is string => typeof u === 'string' && Object.prototype.hasOwnProperty.call(UNITS, u)

/** `outer`: for one that came inside an 8572, that 8572's own date (the copy it arrived in); the relay holds it to
 *  its clock, while the inner date is whatever its writer put. Absent in the clear, and on one not sent yet. */
export interface Rumor { id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; outer?: number }
/** An inner date later than its 8572 by more than this is dropped: dated ahead, it would win over every later edit. */
export const AHEAD_MAX = 300
export type ExpenseType = 'expense' | 'income' | 'transfer'
export type Split = 'equal' | 'parts' | 'amounts'
export interface Part { who: string; amount: number }
export interface Share extends Part { /** only for the editor, never to work a share out again */ weight?: number }
export interface Version {
  /** the event this version came with, who sent it and when */ id: string; by: string; at: number
  type: ExpenseType; title: string; amount: number; unit: string; date: string
  payers: Part[]; shares: Share[]; split: Split; files: string[][]; removed: boolean
}
export interface Comment { id: string; by: string; at: number; text: string; files: string[][] }
export interface Expense { /** the 2110's id: the record's, whatever its version */ id: string; author: string; at: number; now: Version; /** every valid version, oldest first */ versions: Version[]; comments: Comment[] }

const vals = (r: { tags: string[][] }, k: string) => r.tags.filter((t) => t[0] === k)
const one = (r: { tags: string[][] }, k: string) => { const l = vals(r, k); return l.length === 1 && typeof l[0][1] === 'string' ? l[0][1] : undefined }
const uniq = (l: string[]) => new Set(l).size === l.length
const sum = (l: Part[]) => l.reduce((n, p) => n + p.amount, 0)
let webUrl = /^url https:\/\/\S+$/
/** the demo and tests against a local relay only: their files are on this device or on http://127.0.0.1 */
export const allowTestFiles = () => { webUrl = /^url (https?:\/\/|idb:)\S+$/ }
const files = (r: { tags: string[][] }) => vals(r, 'imeta').filter((t) => t.slice(1).some((x) => webUrl.test(x)))
/** A 2110, or a 1010 that carries a whole version of one (a 1010 also edits messages and to-dos). */
export const isRecord = (r: { kind: number; tags: string[][] }) => r.kind === EXPENSE || (r.kind === EXPENSE_EDIT && r.tags.some((t) => t[0] === 'payer') && r.tags.some((t) => t[0] === 'share'))
/** A private conversation's own expense setting. */
export const isSetting = (r: { kind: number; tags: string[][] }) => r.kind === EXPENSE_SETTING && one(r, 'd') === SETTING_D

/** A real calendar day, YYYY-MM-DD. */
export function isDay(s: unknown): s is string {
  const m = typeof s === 'string' ? /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(s) : null
  if (!m) return false
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  return y >= 1900 && mo >= 1 && mo <= 12 && d >= 1 && d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]
}

function parts(r: Rumor, k: string): Share[] | null {
  const l = vals(r, k)
  if (!l.length || l.length > PEOPLE_MAX || !l.every((t) => HEX.test(t[1] ?? '') && AMOUNT.test(t[2] ?? ''))) return null
  if (!uniq(l.map((t) => t[1]))) return null
  return l.map((t) => ({ who: t[1], amount: Number(t[2]), ...(WEIGHT.test(t[3] ?? '') ? { weight: Number(t[3]) } : {}) }))
}

/** The version a 2110 or a 1010 carries, or why it doesn't count. PEOPLE: a private conversation's people;
 *  null in a channel or group, where the relay lets only its people write. */
export function readVersion(r: Rumor, people: string[] | null): Version | string {
  const place = placeWhy(r, people)
  if (place) return place
  const type = one(r, 'type')
  if (type !== 'expense' && type !== 'income' && type !== 'transfer') return 'type'
  const a = one(r, 'amount'), unit = one(r, 'unit'), date = one(r, 'date')
  if (!a || !AMOUNT.test(a)) return 'amount'
  if (!isUnit(unit)) return 'unit'
  if (!isDay(date)) return 'date'
  const amount = Number(a), payers = parts(r, 'payer'), shares = parts(r, 'share')
  if (!payers) return 'payer'
  if (!shares) return 'share'
  if (sum(payers) !== amount) return 'payer sum'
  if (sum(shares) !== amount) return 'share sum'
  if (type === 'transfer' && (payers.length !== 1 || shares.length !== 1 || payers[0].who === shares[0].who)) return 'transfer'
  if (people && ![...payers, ...shares].every((p) => people.includes(p.who))) return 'outside'
  // the way it was split only reopens the editor: one that isn't whole reads as amounts, the money still counts
  const s = one(r, 'split')
  const split: Split = s === 'equal' ? 'equal' : s === 'parts' && shares.every((x) => x.weight) ? 'parts' : 'amounts'
  return {
    id: r.id, by: r.pubkey, at: r.created_at, type, title: r.content.trim().slice(0, TITLE_MAX), amount, unit, date,
    payers: payers.map(({ who, amount }) => ({ who, amount })),
    shares: split === 'parts' ? shares : shares.map(({ who, amount }) => ({ who, amount })),
    split, files: files(r).slice(0, 4), removed: one(r, 'removed') === '1',
  }
}

/** Why an event isn't one of this place, or null. */
function placeWhy(r: Rumor, people: string[] | null): string | null {
  if (r.outer !== undefined && r.created_at > r.outer + AHEAD_MAX) return 'dated ahead'
  if (!people) return vals(r, 'h').length === 1 ? null : 'place'
  if (vals(r, 'h').length) return 'place'
  const want = [...new Set(people)].sort(), ps = [...new Set(vals(r, 'p').map((t) => t[1]))].sort()
  if (want.length !== ps.length || want.some((p, i) => p !== ps[i])) return 'place'
  return want.includes(r.pubkey) ? null : 'author'
}

/** newest first by date; the same second: the lowest id first (NIP-01's rule) */
const newer = (a: { at: number; id: string }, b: { at: number; id: string }) => b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** The place's records from its events, in any order (several times the same one too), newest day first.
 *  A removed record is there too, marked. An edit or a comment that names no record here is another thing's. */
export function expensesOf(events: Rumor[], people: string[] | null): Expense[] {
  const seen = new Set<string>(), all = events.filter((e) => !seen.has(e.id) && !!seen.add(e.id))
  const out = new Map<string, Expense>()
  for (const r of all) {
    if (r.kind !== EXPENSE) continue
    const v = readVersion(r, people)
    if (typeof v === 'string') continue
    // a new record is never born removed
    const first = { ...v, removed: false }
    out.set(r.id, { id: r.id, author: r.pubkey, at: r.created_at, now: first, versions: [first], comments: [] })
  }
  for (const r of all) {
    if (r.kind !== EXPENSE_EDIT && r.kind !== EXPENSE_COMMENT) continue
    const x = out.get(one(r, 'e') ?? '')
    if (!x) continue
    if (r.kind === EXPENSE_EDIT) { const v = readVersion(r, people); if (typeof v !== 'string' && v.at >= x.at) x.versions.push(v) }
    else if (!placeWhy(r, people) && (r.content.trim() || files(r).length)) x.comments.push({ id: r.id, by: r.pubkey, at: r.created_at, text: r.content.trim().slice(0, 2000), files: files(r) })
  }
  for (const x of out.values()) {
    // the 2110 is always the first version, whatever an edit's date or id
    x.versions = [x.versions[0], ...x.versions.slice(1).sort((a, b) => newer(b, a))]
    x.now = x.versions[x.versions.length - 1]
    x.comments.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
  }
  return [...out.values()].sort((a, b) => (a.now.date < b.now.date ? 1 : a.now.date > b.now.date ? -1 : b.at - a.at || (a.id < b.id ? -1 : 1)))
}

// ---- splitting (the editor's) ------------------------------------------------------------------------
/** AMOUNT over people by weight: each rounded down, the cents left over one each to the largest remainders;
 *  equal remainders: FIRST (who paid; for an income who received it), then ascending key. null when there is
 *  nobody, a weight is wrong, or somebody would get nothing. */
export function splitParts(amount: number, who: { who: string; weight: number }[], first: string): Share[] | null {
  if (!Number.isInteger(amount) || amount < 1 || !AMOUNT.test(String(amount)) || !who.length || who.length > PEOPLE_MAX || !uniq(who.map((w) => w.who))) return null
  if (!who.every((w) => Number.isInteger(w.weight) && w.weight >= 1 && w.weight <= WEIGHT_MAX)) return null
  const total = who.reduce((n, w) => n + w.weight, 0)
  const l = who.map((w) => ({ ...w, amount: Math.floor((amount * w.weight) / total), rest: (amount * w.weight) % total }))
  let left = amount - l.reduce((n, x) => n + x.amount, 0)
  for (const x of [...l].sort((a, b) => b.rest - a.rest || Number(b.who === first) - Number(a.who === first) || (a.who < b.who ? -1 : 1))) if (left > 0) { x.amount++; left-- }
  return l.every((x) => x.amount > 0) ? l.map(({ who, amount, weight }) => ({ who, amount, weight })) : null
}
export const splitEqually = (amount: number, who: string[], first: string) => splitParts(amount, who.map((w) => ({ who: w, weight: 1 })), first)
/** what is still to place (negative: too much); Add stays locked until it is 0 */
export const leftToPlace = (amount: number, parts: { amount: number }[]) => amount - parts.reduce((n, p) => n + p.amount, 0)

// ---- balances ----------------------------------------------------------------------------------------
/** What a version changes for each person: positive = is owed, negative = owes. */
export function effect(v: Version): Record<string, number> {
  const out: Record<string, number> = {}, sign = v.type === 'income' ? -1 : 1
  if (v.removed) return out
  for (const p of v.payers) out[p.who] = (out[p.who] ?? 0) + sign * p.amount
  for (const s of v.shares) out[s.who] = (out[s.who] ?? 0) - sign * s.amount
  return out
}
/** Each currency apart: who is owed (+) or owes (−); people at zero are left out. */
export function balances(list: Expense[]): Record<string, Record<string, number>> {
  const all: Record<string, Record<string, number>> = {}
  for (const x of list) for (const [who, n] of Object.entries(effect(x.now))) { const b = (all[x.now.unit] ??= {}); b[who] = (b[who] ?? 0) + n }
  const out: Record<string, Record<string, number>> = {}
  for (const u of Object.keys(all).sort()) { const l = Object.entries(all[u]).filter(([, n]) => n !== 0).sort(([a], [b]) => (a < b ? -1 : 1)); if (l.length) out[u] = Object.fromEntries(l) }
  return out
}
/** The payments that bring one currency's balances to zero: the one who owes most pays the one who is owed
 *  most, again and again; equal amounts: ascending key. At most one payment fewer than there are people. */
export function settle(b: Record<string, number>): { from: string; to: string; amount: number }[] {
  const left = { ...b }, out: { from: string; to: string; amount: number }[] = []
  const most = (s: 1 | -1) => Object.keys(left).filter((k) => left[k] * s > 0).sort((x, y) => (left[y] - left[x]) * s || (x < y ? -1 : 1))[0]
  for (let from = most(-1), to = most(1); from && to; from = most(-1), to = most(1)) {
    const amount = Math.min(-left[from], left[to])
    out.push({ from, to, amount }); left[from] += amount; left[to] -= amount
  }
  return out
}

// ---- writing -----------------------------------------------------------------------------------------
export interface Draft { type: ExpenseType; title: string; amount: number; unit: string; date: string; payers: Part[]; shares: Share[]; split: Split; files?: string[][]; removed?: boolean }
export const amountText = (n: number, unit: string) => { const d = UNITS[unit] ?? 2, s = String(n).padStart(d + 1, '0'); return d ? s.slice(0, -d) + '.' + s.slice(-d) : s }
/** The tags of a whole version, without the place's own (h, or p). For an edit, put ["e", <the 2110's id>] first. */
export function versionTags(x: Draft): string[][] {
  const name = { expense: 'Expense', income: 'Income', transfer: 'Transfer' }[x.type]
  return [
    ['type', x.type], ['amount', String(x.amount)], ['unit', x.unit], ['date', x.date],
    ...x.payers.map((p) => ['payer', p.who, String(p.amount)]),
    ...x.shares.map((s) => ['share', s.who, String(s.amount), ...(x.split === 'equal' ? ['1'] : x.split === 'parts' ? [String(s.weight ?? 1)] : [])]),
    ['split', x.split],
    ['alt', `${name} of ${x.unit.toUpperCase()} ${amountText(x.amount, x.unit)}${x.title.trim() ? ': ' + x.title.trim() : ''}`],
    ...(x.files ?? []), ...(x.removed ? [['removed', '1']] : []),
  ]
}
/** The date an edit is sent with: now, and always after the version it changes (in the same second it could lose). */
export const editAt = (now: number, x: Expense) => Math.max(now, x.now.at + 1)

/** What changed between two versions, for the history. */
export function changed(a: Version, b: Version): ('removed' | 'restored' | 'type' | 'title' | 'amount' | 'date' | 'payers' | 'shares' | 'files')[] {
  const flat = (l: Part[]) => JSON.stringify(l.map((p) => [p.who, p.amount]).sort())
  const out: ReturnType<typeof changed> = []
  if (a.removed !== b.removed) out.push(b.removed ? 'removed' : 'restored')
  if (a.type !== b.type) out.push('type')
  if (a.title !== b.title) out.push('title')
  if (a.amount !== b.amount || a.unit !== b.unit) out.push('amount')
  if (a.date !== b.date) out.push('date')
  if (flat(a.payers) !== flat(b.payers)) out.push('payers')
  if (flat(a.shares) !== flat(b.shares)) out.push('shares')
  if (JSON.stringify(a.files) !== JSON.stringify(b.files)) out.push('files')
  return out
}

/** Whether the copy of a conversation's expense event to RECIPIENT is silent (no push): only somebody else who
 *  is in a new record is told. */
export const expenseCopyIsSilent = (r: Rumor, recipient: string) =>
  r.kind !== EXPENSE || recipient === r.pubkey || ![...vals(r, 'payer'), ...vals(r, 'share')].some((t) => t[1] === recipient)

// ---- the setting -------------------------------------------------------------------------------------
export interface Setting { on: boolean; who: 'stewards' | 'everyone'; unit: string }
/** An ["expenses", "stewards" | "everyone" | "off", <unit>] tag, or null when it is not a valid one. */
export function settingTag(t: string[] | undefined): Setting | null {
  if (!t || t[0] !== 'expenses' || !isUnit(t[2])) return null
  return t[1] === 'stewards' || t[1] === 'everyone' ? { on: true, who: t[1], unit: t[2] } : t[1] === 'off' ? { on: false, who: 'stewards', unit: t[2] } : null
}
/** A place's setting: the newest event that carries a valid tag (a group: its 9007, 9002 and 39000; a private
 *  conversation: its 30078 rumors, by any of its people, never "stewards"). null = never set, so off. */
export function settingOf(events: Rumor[], people: string[] | null): Setting | null {
  const l = events.flatMap((r) => {
    const s = settingTag(vals(r, 'expenses')[0])
    if (!s || vals(r, 'expenses').length !== 1) return []
    if (r.outer !== undefined && r.created_at > r.outer + AHEAD_MAX) return []
    if (people) { if (r.kind !== EXPENSE_SETTING || one(r, 'd') !== SETTING_D || placeWhy(r, people) || (s.on && s.who !== 'everyone')) return [] }
    else if (r.kind !== 9007 && r.kind !== 9002 && r.kind !== 39000) return []
    return [{ at: r.created_at, id: r.id, s }]
  })
  return l.sort(newer)[0]?.s ?? null
}
/** Whether somebody of the place is offered to add, change and remove. An agent may what its person may. */
export const mayAdd = (s: Setting | null, steward: boolean) => !!s?.on && (s.who === 'everyone' || steward)

// ---- where only stewards add: one's own repayment (§5) ----------------------------------------------------
// WHO below is one person as the keys that act for them: their own, and an agent's together with its person's.
/** A repayment one of WHO made or received: a transfer with one of them as its payer or its payee. */
export const ownRepayment = (v: { type: ExpenseType; payers: Part[]; shares: Part[] }, who: string[]) =>
  v.type === 'transfer' && [...v.payers, ...v.shares].some((p) => who.includes(p.who))
/** The same of a record: as it was added and as it is now, so that a transfer changed into something else isn't one. */
const staysOwn = (x: Expense, who: string[]) => ownRepayment(x.versions[0], who) && ownRepayment(x.now, who)
/** Whether "Settle" is offered on a payment: to who pays and who is paid, a steward or not. */
export const maySettle = (s: Setting | null, pay: { from: string; to: string }, who: string[]) => !!s?.on && (who.includes(pay.from) || who.includes(pay.to))
/** Whether changing X, removing it or putting it back is offered: to whoever may add; else only for the repayment one
 *  recorded oneself, and one that is removed only when one removed it oneself. */
export const mayChange = (s: Setting | null, steward: boolean, x: Expense, who: string[]) =>
  mayAdd(s, steward) || (!!s?.on && who.includes(x.author) && staysOwn(x, who) && (!x.now.removed || who.includes(x.now.by)))
/** What a change may make of X: anything for whoever may add; one's own repayment stays a transfer between the same two
 *  people, whoever of them paid (its amount, day, title and photos are free). */
export const mayBecome = (s: Setting | null, steward: boolean, x: Expense, d: { type: ExpenseType; payers: Part[]; shares: Part[] }, who: string[]) => {
  const two = (v: { payers: Part[]; shares: Part[] }) => [...v.payers, ...v.shares].map((p) => p.who).sort().join()
  return mayAdd(s, steward) || (mayChange(s, steward, x, who) && d.type === 'transfer' && two(d) === two(x.now))
}
/** Whether X is marked "Added by someone who isn't a steward". AT: the setting that stood when it was added; STEWARD and WHO: its author. */
export const isMarked = (at: Setting | null, steward: boolean, x: Expense, who: string[]) => !!at?.on && !mayAdd(at, steward) && !staysOwn(x, who)
