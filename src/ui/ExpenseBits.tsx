// The small parts of expenses that stand in other screens (docs/expenses.md; boards expenses/icon, header-and-menu, feed-preview): the icon,
// the count in a top bar, the row of a menu, the lines of a feed, the grey box of a link. The screens themselves: Expenses.tsx.
import type { ReactNode } from 'react'
import { ShareIcon } from './icons'
import { changed, type Setting, type Version } from '../core/expenses'
import { counted, listPath, mayAddHere, mine, record, recordPath, records, setting, waitsOf, type ExpPlace } from '../core/expensebook'
import { dmSettings, type Conv } from '../core/dm'
import { me } from '../core/sync'
import { Avatar, fmtTime, go } from './common'
import { MenuRow } from './DropMenu'
import { balanceWords, everyone, leadEmoji, money, myPart, nameOf, paidWords, sign, who } from './expensewords'

/** A receipt with a torn lower edge, the currency's sign in it (EXP-5). */
export function ExpenseIcon({ unit = 'eur', size = 22 }: { unit?: string; size?: number }) {
  const s = sign(unit)
  return (
    <svg className="ico exp-ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5.5 2.8h13v18.4l-2.17-1.6-2.16 1.6-2.17-1.6-2.17 1.6-2.16-1.6-2.17 1.6z" />
      <text x="12" y={s.length > 1 ? 13 : 14.6} textAnchor="middle" fontSize={s.length > 2 ? 5.6 : s.length > 1 ? 7 : 10.5} fontWeight={700} fill="currentColor" stroke="none">{s}</text>
    </svg>
  )
}
const unitOf = (p: ExpPlace) => setting(p)?.unit ?? records(p)[0]?.now.unit ?? 'eur'
/** there is something to open: they are on, or an account is left from when they were */
export const hasExpenses = (p: ExpPlace) => !!setting(p)?.on || records(p).length > 0

/** The top bar's count, beside the to-dos'; none at zero, nor once they are off (§5). */
export function ExpenseCount({ place }: { place: ExpPlace }) {
  const n = setting(place)?.on ? counted(place).length : 0
  return n ? <span className="sub-count sub-expenses" aria-label={`${n} ${n === 1 ? 'expense' : 'expenses'}`}><ExpenseIcon unit={unitOf(place)} />{n}</span> : null
}
/** The same in a private conversation's bar, where the counts are buttons. */
export function ExpenseHeadLine({ place }: { place: ExpPlace }) {
  const n = setting(place)?.on ? counted(place).length : 0
  return n ? <button type="button" className="dmt-head exp-head" aria-label={`Expenses: ${n}`} onClick={(e) => { e.stopPropagation(); go(listPath(place)) }}><ExpenseIcon unit={unitOf(place)} /><span>{n}</span></button> : null
}
export function ExpenseMenuRow({ place, onPick }: { place: ExpPlace; onPick: () => void }) {
  if (!hasExpenses(place)) return null
  const l = mine(place)
  return <MenuRow className="cmenu-row row-expenses" icon={<ExpenseIcon unit={unitOf(place)} />} label="Expenses" sub={l.length ? l.map(([u, n]) => balanceWords(n, u)).join(' · ') : undefined} value={counted(place).length || undefined} chev onClick={() => { onPick(); go(listPath(place)) }} />
}

/** Who is in a record: up to four faces (UI-121's stack takes this place when it is built). */
export function ExpenseFaces({ v, size = 20 }: { v: Version; size?: number }) {
  const l = everyone(v)
  return <span className="exp-faces-row" aria-hidden="true">{l.slice(0, 4).map((k) => <Avatar key={k} pubkey={k} size={size} />)}{l.length > 4 && <small>+{l.length - 4}</small>}</span>
}
/** Its emoji, else the receipt. */
export function ExpenseMark({ v }: { v: Version }) {
  const e = leadEmoji(v.title)[0]
  return <span className={'exp-mark' + (e ? '' : ' none')} aria-hidden="true">{e || (v.type === 'transfer' ? <ShareIcon /> : <ExpenseIcon unit={v.unit} />)}</span>
}
/** Not out yet, or refused: said beside it. */
export function ExpenseWaits({ place, id }: { place: ExpPlace; id: string }) {
  const w = waitsOf(place, id)
  return w ? <span className={'exp-waits ' + w}>{w === 'failed' ? 'Not sent' : 'Waiting to be sent'}</span> : null
}

// ---- a feed's lines (board feed-preview) --------------------------------------------------------------
export interface ExpenseFeedRow { at: number; key: string; node: JSX.Element }
const CHANGED = { type: 'what kind it is', title: 'its title', date: 'the date', payers: 'who paid', shares: 'the split', files: 'the receipt' } as const
/** What a version changed, in words: "the amount", "the date and the split" */
export function changeWords(a: Version, b: Version): string {
  const c = changed(a, b).filter((x): x is keyof typeof CHANGED => x in CHANGED)
  // another amount always means other parts: the amount is the news
  const l = (a.amount !== b.amount || a.unit !== b.unit ? c.filter((x) => x !== 'payers' && x !== 'shares') : c).map((x) => CHANGED[x])
  return l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0] ?? ''
}
const Line = ({ place, id, at, unit, children, sub }: { place: ExpPlace; id: string; at: number; unit: string; children: ReactNode; sub?: ReactNode }) => (
  <div className="act-line exp-line" data-expense={id}>
    <div className="act-row"><span className="act-ico" aria-hidden="true"><ExpenseIcon unit={unit} size={16} /></span>
      <button type="button" className="act-tx" onClick={() => go(recordPath(place, id))}>{children}</button><time>{fmtTime(at)}</time></div>
    {sub && <button type="button" className="exp-line-sub" onClick={() => go(recordPath(place, id))}>{sub}</button>}
  </div>
)
/** A record made, and each change of it, as lines. A transfer by who paid is "settled up with". */
export function expenseFeed(place: ExpPlace): ExpenseFeedRow[] {
  const out: ExpenseFeedRow[] = []
  for (const x of records(place)) {
    const v = x.now, title = <i>{leadEmoji(v.title)[0]} {nameOf(v)}</i>, amount = money(v.amount, v.unit)
    const from = v.payers[0].who, to = v.shares[0]?.who
    const made = v.type !== 'transfer' ? <><b>{who(x.author)}</b> added {v.type === 'income' ? 'income' : 'an expense'}: {title} · <i>{amount}</i></>
      : from === x.author ? <><b>{who(from)}</b> settled up with <i>{to === me() ? 'you' : who(to)}</i> · <i>{amount}</i></>
      : <><b>{who(x.author)}</b> recorded that <i>{from === me() ? 'you' : who(from)}</i> paid <i>{to === me() ? 'you' : who(to)}</i> <i>{amount}</i></>
    const part = myPart(v)
    out.push({ at: x.at, key: 'x' + x.id, node: <Line place={place} id={x.id} at={x.at} unit={v.unit} sub={v.removed ? <span>Removed</span> : v.type === 'transfer' ? (waitsOf(place, x.id) ? <ExpenseWaits place={place} id={x.id} /> : undefined)
      : <><ExpenseFaces v={v} size={18} /><span>{v.type === 'income' ? paidWords(v) : `Paid by ${v.payers.length > 1 ? `${v.payers.length} people` : from === me() ? 'you' : who(from)}`} · {part.text}</span><ExpenseWaits place={place} id={x.id} /></>}>{made}</Line> })
    x.versions.slice(1).forEach((b, i) => {
      const a = x.versions[i], c = changed(a, b), what = changeWords(a, b)
      if (!c.length) return
      const words = c.includes('removed') ? <>removed <s>{nameOf(b)}</s> · <i>{money(b.amount, b.unit)}</i></>
        : c.includes('restored') ? <>put back {<i>{nameOf(b)}</i>} · <i>{money(b.amount, b.unit)}</i></>
        : c.includes('amount') ? <>changed <i>{nameOf(b)}</i>: <i>{money(a.amount, a.unit)} → {money(b.amount, b.unit)}</i>{what && `, and ${what}`}</>
        : <>changed {what} of <i>{nameOf(b)}</i></>
      out.push({ at: b.at, key: 'xv' + b.id, node: <Line place={place} id={x.id} at={b.at} unit={b.unit} sub={waitsOf(place, b.id) ? <ExpenseWaits place={place} id={b.id} /> : undefined}><b>{who(b.by)}</b> {words}</Line> })
    })
  }
  return out
}

/** A private conversation: who turned them on or off, and the currency when it changes (§5). */
export function settingLines(conv: Conv): ExpenseFeedRow[] {
  let was: Setting | null = null
  return dmSettings(conv).flatMap(({ e, s }) => {
    const words = s.on !== !!was?.on ? (s.on ? 'turned on expenses' : was ? 'turned off expenses' : '') : s.on && was && s.unit !== was.unit ? `set the currency of expenses to ${s.unit.toUpperCase()}` : ''
    was = s
    return words ? [{ at: e.created_at, key: 'xs' + e.id, node: <div className="act-line exp-line"><div className="act-row"><span className="act-ico" aria-hidden="true"><ExpenseIcon unit={s.unit} size={16} /></span><button type="button" className="act-tx" onClick={() => go(listPath({ conv }))}><b>{who(e.pubkey)}</b> {words}</button><time>{fmtTime(e.created_at)}</time></div></div> }] : []
  })
}

/** A link to one, as the grey box (UI-68). WHERE: " in Kitchen crew", "" for a private conversation. */
export function ExpenseBox({ place, id, where, onClick }: { place: ExpPlace; id: string; where: string; onClick: (e: React.MouseEvent) => void }) {
  const x = record(place, id)
  if (!x) return null
  const v = x.now
  return (
    <button type="button" className={'ref-pv ref-pv-expense' + (v.removed ? ' off' : '')} aria-label={`Open ${nameOf(v)}`} onClick={onClick}>
      <span className="ib"><ExpenseMark v={v} /></span>
      <span className="rt"><span className="t1">{nameOf(v)} · {money(v.amount, v.unit)}</span>
        <span className="t2">{v.type[0].toUpperCase() + v.type.slice(1)}{where}</span>
        <span className="t2 exp-box-part"><ExpenseFaces v={v} size={18} />{v.removed ? 'Removed' : myPart(v).text}</span></span>
    </button>
  )
}
/** Whether the + of a composer offers one here. */
export const offersExpense = (p: ExpPlace) => mayAddHere(p)
