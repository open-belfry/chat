// Expenses of a place (docs/expenses.md, EXP-…; canvas expenses/*): the account (my balance, who settles with whom, the records by day), one
// record, the sheet that adds or edits one, and the settings. A pane on a wide screen, its own screen on a phone, as the to-dos. Belfry
// keeps the record; it moves no money (EXP-4).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { balances, changed, leftToPlace, settle, splitEqually, splitParts, TITLE_MAX, WEIGHT_MAX, isDay, versionTags, type Draft, type Expense, type ExpenseType, type Share, type Split } from '../core/expenses'
import { addExpense, changeExpense, commentExpense, counted, draftOf, facesHere, findHere, isHere, listPath, mayAddHere, mayBecomeHere, mayChangeHere, maySettleHere, notBySteward, placeKey, placePath, record, recordPath, records, removeExpense, restoreExpense, setting, waitsOf, withoutPlace, type ExpPlace } from '../core/expensebook'
import { agentGivenName } from '../core/access'
import { fileName } from '../core/convtodos'
import { convName, imetaFields } from '../core/dm'
import { group, hashName, realName } from '../core/model'
import { plainError } from '../core/net'
import { all, outboxItem, useVersion } from '../core/store'
import { me, retry } from '../core/sync'
import { back, Avatar, Btn, ConfirmSheet, fmtDay, fmtTime, Form, go, Sheet, SheetOrPopover, up, type Anchor } from './common'
import { TodoComment } from './ChannelInfo'
import { CommentShell } from './CommentMenu'
import { tagged } from './HashWord'
import { Composer, eventTags, JoinBar } from './Chat'
import { MenuRow } from './DropMenu'
import { ExpenseFaces, ExpenseIcon, ExpenseMark, ExpenseWaits, changeWords } from './ExpenseBits'
import { currencyName, dayDate, KIND, leadEmoji, longName, money, myPart, nameOf, paidWords, plain, readAmount, sign, today, who } from './expensewords'
import { CalendarIcon, CameraIcon, CheckIcon, CloseIcon, LinkIcon, MoreIcon, PencilIcon, PlusIcon, TrashIcon } from './icons'
import { dmExpenseLink, expenseLink } from './links'
import { Faces, FindPerson } from './PeoplePicker'
import { firstName } from './firstname'
import { readsOnly } from './readline'
import { EmojiSheet } from './Reactions'
import { TodoComposer, TodoExtras, TodoFiles } from './TodoColumn'

const inGroup = (p: ExpPlace): p is { groupId: string } => 'groupId' in p
const MOVES = 'Belfry keeps the record; it moves no money.'
export const placeName = (p: ExpPlace) => { if (!inGroup(p)) return convName(p.conv); const g = group(p.groupId); return g ? (g.isPod || g.closed ? g.name : hashName(g)) : '' }
/** a name, "(left)" beside somebody who isn't in the place any more (EXP-21) */
const named = (p: ExpPlace, k: string) => who(k) + (isHere(p, k) ? '' : ' (left)')

// ---- the account ---------------------------------------------------------------------------------------
export function ExpensesScreen({ place }: { place: ExpPlace }) {
  useVersion()
  const [adding, setAdding] = useState(false)
  const [settling, setSettling] = useState<{ from: string; to: string; amount: number; unit: string } | null>(null)
  const l = counted(place), gone = records(place).filter((x) => x.now.removed), may = mayAddHere(place), s = setting(place), m = me()
  const [showGone, setShowGone] = useState(false)
  const all_ = balances(l)
  // every currency the account holds; the place's own when there is nothing yet
  const units = [...new Set(l.map((x) => x.now.unit))].sort()
  let day = ''
  const row = (x: Expense) => {
    const v = x.now, part = myPart(v)
    return (
      <button key={x.id} type="button" className={'exp-row' + (v.removed ? ' gone' : '')} onClick={() => go(recordPath(place, x.id))}>
        <ExpenseMark v={v} />
        <span className="t"><b>{nameOf(v)}</b><small><ExpenseFaces v={v} size={18} />{paidWords(v)}</small>{waitsOf(place, x.id) && <ExpenseWaits place={place} id={x.id} />}{notBySteward(place, x) && <small className="exp-notby">Added by someone who isn’t a steward</small>}</span>
        <span className="n"><b>{money(v.amount, v.unit)}</b><small className={part.tone}>{v.removed ? 'removed' : part.text}</small></span>
      </button>
    )
  }
  return (
    <div className="screen exp-screen" aria-label="Expenses">
      <div className="topbar"><button className="icon-btn" aria-label="Back" onClick={() => up(placePath(place))}>‹</button><h1>Expenses<small>{placeName(place)}</small></h1>
        {may && <button className="icon-btn round exp-add" aria-label="Add an expense" title="Add an expense" onClick={() => setAdding(true)}><PlusIcon /></button>}</div>
      <div className="scroll exp-scroll">
        {units.map((u) => {
          const b = all_[u] ?? {}, n = b[m] ?? 0, pays = settle(b)
          const rows = [...pays.filter((x) => x.from === m || x.to === m), ...pays.filter((x) => x.from !== m && x.to !== m)]
          return (
            <section key={u} className="exp-balance" aria-label={`Balance in ${u.toUpperCase()}`}>
              {n ? <><small>{n > 0 ? 'You are owed' : 'You owe'}</small><strong>{money(Math.abs(n), u)}</strong></> : <><small>{pays.length ? 'You are even' : 'Everybody is even'}</small><strong>{money(0, u)}</strong></>}
              {rows.map((x) => {
                const other = x.to === m ? x.from : x.to
                return (
                  <div key={x.from + x.to} className="exp-pay"><Avatar pubkey={x.from === m ? x.to : x.from} size={30} />
                    <span>{x.to === m ? `${named(place, other)} pays you ` : x.from === m ? `You pay ${named(place, other)} ` : `${named(place, x.from)} pays ${named(place, x.to)} `}{money(x.amount, u)}</span>
                    {maySettleHere(place, x) && <button type="button" className="btn small exp-settle" onClick={() => setSettling({ ...x, unit: u })}>Settle</button>}</div>
                )
              })}
            </section>
          )
        })}
        {l.map((x) => { const head = x.now.date !== day; day = x.now.date; return <div key={x.id}>{head && <h3 className="exp-day">{fmtDay(dayDate(day))}</h3>}{row(x)}</div> })}
        {!l.length && <div className="empty exp-empty"><ExpenseIcon unit={s?.unit} size={34} /><b>No expenses yet</b><p>{!s?.on ? 'Expenses are off here.' : may ? 'Add what somebody paid for the others: everyone sees who owes whom.' : 'Only the stewards add them here.'}</p>{may && <button type="button" className="btn" onClick={() => setAdding(true)}>Add an expense</button>}</div>}
        {gone.length > 0 && <><button type="button" className="link exp-gone" aria-expanded={showGone} onClick={() => setShowGone(!showGone)}>{showGone ? 'Hide what was removed' : `Removed: ${gone.length}`}</button>{showGone && gone.map(row)}</>}
        {l.length > 0 && <p className="hint exp-foot">{MOVES}</p>}
      </div>
      {adding && <ExpenseSheet place={place} onClose={() => setAdding(false)} />}
      {settling && <SettleSheet place={place} pay={settling} onClose={() => setSettling(null)} />}
    </div>
  )
}

/** Settle: asked before it is recorded, the amount as the account works it out, or what was really paid (§6). */
function SettleSheet({ place, pay, onClose }: { place: ExpPlace; pay: { from: string; to: string; amount: number; unit: string }; onClose: () => void }) {
  const { from, to, unit } = pay
  const [text, setText] = useState(plain(pay.amount, unit)), [err, setErr] = useState('')
  const amount = readAmount(text, unit)
  return (
    <ConfirmSheet title={from === me() ? `You paid ${who(to)}` : to === me() ? `${who(from)} paid you` : `${who(from)} paid ${who(to)}`} confirmLabel="Record it" disabled={!amount} error={err || undefined} onClose={onClose}
      onConfirm={async () => {
        if (!amount) return
        setErr('')
        try { await addExpense(place, { type: 'transfer', title: '', amount, unit, date: today(), payers: [{ who: from, amount }], shares: [{ who: to, amount }], split: 'amounts' }); onClose() } catch (e) { setErr(plainError(e)) }
      }}>
      <AmountField unit={unit} value={text} bad={!!text.trim() && !amount} onChange={setText} />
      {text.trim() && !amount && <p className="hint exp-hint" role="status">{amountHint(unit)}</p>}
      <p>{MOVES} Do this once it is paid.</p>
    </ConfirmSheet>
  )
}
const amountHint = (unit: string) => `Write the amount as ${plain(125000, unit)}`
function AmountField({ unit, value, bad, readOnly, onChange }: { unit: string; value: string; bad: boolean; readOnly?: boolean; onChange: (v: string) => void }) {
  return <label className="exp-amount"><span aria-hidden="true">{sign(unit)}</span><input aria-label={`Amount in ${currencyName(unit)}`} inputMode="decimal" autoComplete="off" placeholder={plain(0, unit)} value={value} readOnly={readOnly} aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value)} onBlur={() => onChange(tidy(value, unit))} /></label>
}
/** Left as typed, an amount gets its currency's own decimals: "20" is "20.00", none for a yen. What isn't one stays as it is. */
const tidy = (text: string, unit: string) => { const n = readAmount(text, unit); return n ? plain(n, unit) : text }

// ---- one record ----------------------------------------------------------------------------------------
export function ExpenseScreen({ place, id }: { place: ExpPlace; id: string }) {
  useVersion()
  const [menu, setMenu] = useState<Anchor | null>(null)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [copied, setCopied] = useState(false)
  const [err, setErr] = useState('')
  const x = record(place, id)
  const onBack = () => back(listPath(place))
  const bar = (title: string, right?: ReactNode) => <div className="topbar"><button className="icon-btn" aria-label="Back" onClick={onBack}>‹</button><h1>{title}<small>{placeName(place)}</small></h1>{right}</div>
  if (!x) return <div className="screen exp-screen">{bar('Expense')}<div className="empty">This isn’t here (or it hasn’t reached this device yet).</div></div>
  const v = x.now, mayEdit = mayChangeHere(place, x), g = inGroup(place) ? group(place.groupId) : undefined
  const outside = readsOnly(g), shut = !!g?.archived || outside
  const failed = inGroup(place) ? [x.id, ...x.versions.map((y) => y.id)].find((y) => waitsOf(place, y) === 'failed') : undefined
  const waiting = inGroup(place) && !!outboxItem(x.id) && !outboxItem(x.id)?.signedOnce
  const act = async (f: () => Promise<unknown>) => { setErr(''); try { await f() } catch (e) { setErr(plainError(e)) } }
  const link = inGroup(place) ? expenseLink(place.groupId, x.id) : dmExpenseLink(x.id)
  return (
    <div className="screen exp-screen exp-one" aria-label={KIND[v.type]}>
      {bar(KIND[v.type], <button className="icon-btn" aria-label="More" aria-haspopup="menu" onClick={(e) => { const el = e.currentTarget; setMenu({ rect: () => el.getBoundingClientRect(), el }) }}><MoreIcon /></button>)}
      <div className="scroll exp-scroll">
        <div className="exp-top"><ExpenseMark v={v} /><span><h2 className={v.removed ? 'gone' : ''}>{nameOf(v)}</h2><strong>{money(v.amount, v.unit)}</strong></span></div>
        {v.removed && <p className="exp-off" role="status">Removed. It no longer counts. {mayEdit && <Btn className="link" onClick={() => act(() => restoreExpense(place, x))}>Put it back</Btn>}</p>}
        {failed && <p className="error" role="alert">Not sent. <button type="button" className="link" onClick={() => void retry(failed)}>Try again</button></p>}
        {!failed && <ExpenseWaits place={place} id={v.id} />}
        {err && <p className="error" role="alert">{err}</p>}
        {notBySteward(place, x) && <p className="hint exp-notby">Added by someone who isn’t a steward</p>}
        <dl className="exp-kv">
          <div><dt>{v.type === 'income' ? 'Received by' : v.type === 'transfer' ? 'From' : 'Paid by'}</dt><dd>{v.payers.map((p) => longName(p.who) + (v.payers.length > 1 ? ` ${money(p.amount, v.unit)}` : '')).join(', ')}</dd></div>
          {v.type === 'transfer' && <div><dt>To</dt><dd>{longName(v.shares[0].who)}</dd></div>}
          <div><dt>When</dt><dd>{dayDate(v.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: v.date.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' })}</dd></div>
          {v.type !== 'transfer' && <div><dt>{v.type === 'income' ? 'Belongs to' : 'Split'}</dt><dd>{SPLIT[v.split]}</dd></div>}
        </dl>
        {v.type !== 'transfer' && <><h3 className="exp-h">Shares</h3>
          <div className="exp-shares">{v.shares.map((p) => <span key={p.who}><Avatar pubkey={p.who} size={46} /><small>{named(place, p.who)}</small><b>{money(p.amount, v.unit)}</b></span>)}</div></>}
        {v.files.length > 0 && <><h3 className="exp-h">Receipt</h3><TodoFiles title={nameOf(v)} files={v.files} ro onAdd={async () => {}} onRemove={async () => {}} /></>}
        <h3 className="exp-h">History</h3>
        <ul className="exp-log">
          <li>{who(x.author)} added it · {stamp(x.at)}</li>
          {x.versions.slice(1).map((b, i) => { const w = logWords(x.versions[i], b); return w && <li key={b.id}>{who(b.by)} {w} · {stamp(b.at)}</li> })}
        </ul>
        {x.comments.length > 0 && <><h3 className="exp-h">Comments</h3>
          {x.comments.map((c) => <ExpComment key={c.id} place={place} x={x} c={c} off={shut} />)}</>}
      </div>
      {outside ? <JoinBar g={g!} /> : shut ? null : waiting ? <p className="hint exp-wait-foot">You can comment on it once it is sent.</p>
        : inGroup(place) ? <div className="todo-cbar"><Composer groupId={place.groupId} draft={'expense:' + x.id} placeholder="Comment" onSend={(text, files, _a, pv) => commentExpense(place, x, text, files, [...eventTags(text), ...pv])} /></div>
        : <TodoComposer chip={{ label: 'Comment', place: 'on this' }} placeholder="Comment" max={2000} what="comment" onSend={(text, fs, step) => commentExpense(place, x, text, fs, [], step)} />}
      {menu && <SheetOrPopover title={nameOf(v)} anchor={menu} onClose={() => setMenu(null)}>
        <div className="act-group" role="menu">
          {mayEdit && !v.removed && <MenuRow icon={<PencilIcon />} label="Edit" onClick={() => { setMenu(null); setEditing(true) }} />}
          {!waiting && <MenuRow icon={<LinkIcon />} label={copied ? 'Link copied' : 'Copy link'} onClick={() => { void navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => { setCopied(false); setMenu(null) }, 1000) }, () => setMenu(null)) }} />}
          {mayEdit && !v.removed && <MenuRow icon={<TrashIcon />} label="Remove…" danger onClick={() => { setMenu(null); setErr(''); setRemoving(true) }} />}
          {mayEdit && v.removed && <MenuRow icon={<CheckIcon />} label="Put it back" onClick={() => { setMenu(null); void act(() => restoreExpense(place, x)) }} />}
        </div>
      </SheetOrPopover>}
      {editing && <ExpenseSheet place={place} edit={x} onClose={() => setEditing(false)} />}
      {removing && <ConfirmSheet title={`Remove “${nameOf(v)}”?`} danger confirmLabel="Remove" error={err || undefined} onClose={() => setRemoving(false)}
        onConfirm={async () => { try { const alone = waiting; await removeExpense(place, x); setRemoving(false); if (alone) onBack() } catch (e) { setErr(plainError(e)) } }}>
        <p>{waiting ? 'It was not sent yet: nothing is left of it.' : 'It will no longer count, for anyone. It stays in the history and can be put back.'}</p></ConfirmSheet>}
    </div>
  )
}
const SPLIT: Record<Split, string> = { equal: 'Equally', parts: 'In parts', amounts: 'In amounts' }
const stamp = (at: number) => { const d = new Date(at * 1000); return (d.toDateString() === new Date().toDateString() ? '' : fmtDay(d) + ' ') + fmtTime(at) }
function logWords(a: Expense['now'], b: Expense['now']): string {
  const c = changed(a, b)
  if (!c.length) return ''
  if (c.includes('removed')) return 'removed it'
  const rest = changeWords(a, b), amount = c.includes('amount') ? `changed the amount: ${money(a.amount, a.unit)} → ${money(b.amount, b.unit)}` : ''
  const said = amount ? amount + (rest ? `, and ${rest}` : '') : rest && `changed ${rest}`
  return c.includes('restored') ? 'put it back' + (said ? `, and ${said}` : '') : said
}
function ExpComment({ place, x, c, off }: { place: ExpPlace; x: Expense; c: Expense['comments'][number]; off: boolean }) {
  const ev = useMemo(() => (inGroup(place) ? all(me()).find((e) => e.id === c.id) : undefined), [c.id, place])
  const shaped = { author: c.by, text: c.text, at: c.at, ev: ev ?? ({ id: c.id, pubkey: c.by, kind: 2103, created_at: c.at, tags: [], content: c.text, sig: '' } as never), ...(c.files.length ? { files: c.files } : {}) }
  if (inGroup(place)) return <TodoComment c={shaped} groupId={place.groupId} taskId={x.id} expense off={off} />
  return <CommentShell c={shaped} todo={x.id} expense place={place} off={off} className="tc-cm">{(more) => <><Avatar pubkey={c.by} size={28} /><span><span className="cm-head"><b>{who(c.by)}</b><small>{fmtTime(c.at)}</small>{more}</span>{c.text && <p>{tagged(c.text, 'c')}</p>}{c.files.length > 0 && <TodoExtras files={c.files} />}</span></>}</CommentShell>
}

// ---- adding and editing (boards add, add-parts, add-amounts, add-transfer, add-income) ------------------------
interface Typed { type: ExpenseType; emoji: string; title: string; /** a transfer's title as somebody typed it (null: it follows From and To) */ paid: string | null; amount: string; payer: string; to: string; date: string; split: Split; people: string[]; weights: Record<string, number>; amounts: Record<string, string> }
const FILES_MAX = 4
/** ME alone is in the split of a large place until somebody is picked; in a small one everybody is. */
const ALL_UP_TO = 8
function fresh(place: ExpPlace): Typed {
  const f = facesHere(place)
  return { type: 'expense', emoji: '', title: '', paid: null, amount: '', payer: me(), to: '', date: today(), split: 'equal', people: !f.more && f.faces.length <= ALL_UP_TO ? f.faces : [me()], weights: {}, amounts: {} }
}
/** What a transfer is called until somebody types: names of their own, never "You" nor a stand-in, as everybody reads it and
 *  it stays (one of the two has no name yet: left empty, and each device says who paid whom in its own words, §1). */
const ownName = (k: string) => !!realName(k) || (k !== me() && !!agentGivenName(k))
const paidBack = (from: string, to: string) => (from && to && from !== to && ownName(from) && ownName(to) ? `${firstName(from, true)} paid ${firstName(to, true)} back` : '')
function typedOf(d: Draft): Typed {
  const [emoji, title] = leadEmoji(d.title)
  const own = d.type === 'transfer' && title === paidBack(d.payers[0].who, d.shares[0].who) ? null : title
  return { type: d.type, emoji, title: d.type === 'transfer' ? '' : title, paid: d.type === 'transfer' ? own : null, amount: plain(d.amount, d.unit), payer: d.payers[0].who, to: d.type === 'transfer' ? d.shares[0].who : '', date: d.date, split: d.type === 'transfer' ? 'equal' : d.split, people: d.shares.map((s) => s.who),
    weights: Object.fromEntries(d.shares.map((s) => [s.who, s.weight ?? 1])), amounts: Object.fromEntries(d.shares.map((s) => [s.who, plain(s.amount, d.unit)])) }
}
export function ExpenseSheet({ place, edit, onClose }: { place: ExpPlace; edit?: Expense; onClose: () => void }) {
  useVersion()
  const s = setting(place)
  // the version it was opened on: somebody else's change meanwhile is said, never written over unseen
  const [base, setBase] = useState(edit?.now)
  const now = edit ? record(place, edit.id)?.now : undefined
  const theirs = !!base && !!now && now.id !== base.id && now.by !== me()
  const unit = base?.unit ?? s?.unit ?? 'eur'
  const key = 'expense:' + placeKey(place)
  const [t, setT, forget] = useDraft(edit ? null : key, () => (edit ? typedOf(draftOf(edit)) : fresh(place)))
  const set = (p: Partial<Typed>) => setT((x) => ({ ...x, ...p }))
  // several people paid (another app's record): their parts stay as they are while the amount does
  const several = base && base.payers.length > 1 && t.payer === base.payers[0].who ? base.payers : undefined
  const [keep, setKeep] = useState<string[][]>(edit?.now.files ?? [])
  const [add, setAdd] = useState<File[]>([])
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [finding, setFinding] = useState<'' | 'payer' | 'to' | 'people'>('')
  const [extra, setExtra] = useState<string[]>([])
  const [err, setErr] = useState('')
  const [step, setStep] = useState('')
  const pic = useRef<HTMLInputElement>(null)
  const here = facesHere(place)
  // who left and isn't settled can still be the other side of a transfer (EXP-21)
  const owing = Object.keys(balances(counted(place))[unit] ?? {}).filter((k) => !isHere(place, k))
  const faces = (picked: string[], left = false) => [...new Set([...here.faces, ...extra, ...picked.filter(Boolean), ...(left ? owing : [])])]
  const amount = readAmount(t.amount, unit)
  const transfer = t.type === 'transfer', title = transfer ? t.paid ?? paidBack(t.payer, t.to) : t.title, titled = (x: string): Partial<Typed> => (transfer ? { paid: x } : { title: x })
  // my own repayment where only stewards add: it stays one between the same two people, either of them the one who paid (§5)
  const own = !!edit && !mayAddHere(place), two = own ? [edit.now.payers[0].who, edit.now.shares[0].who] : []
  const typedShares: Share[] = t.people.map((k) => ({ who: k, amount: readAmount(t.amounts[k] ?? '', unit) ?? 0 }))
  const shares: Share[] | null = !amount ? null : transfer ? (t.to && t.to !== t.payer ? [{ who: t.to, amount }] : null)
    : t.split === 'equal' ? splitEqually(amount, t.people, t.payer) : t.split === 'parts' ? splitParts(amount, t.people.map((k) => ({ who: k, weight: t.weights[k] ?? 1 })), t.payer) : typedShares
  const left = amount && t.split === 'amounts' && !transfer ? leftToPlace(amount, typedShares) : 0
  const blank = t.split === 'amounts' && !transfer && t.people.some((k) => (t.amounts[k] ?? '').trim() !== '' ? readAmount(t.amounts[k], unit) === null : true)
  const payersFit = !several || transfer || several.reduce((n, p) => n + p.amount, 0) === amount
  const ok = !!amount && !!t.payer && !!shares && shares.length > 0 && left === 0 && !blank && isDay(t.date) && payersFit && !theirs
  const share = (k: string) => (t.people.includes(k) ? shares?.find((x) => x.who === k)?.amount : undefined)
  const tapSplit = (sp: Split) => set({ split: sp, ...(sp === 'amounts' && shares ? { amounts: Object.fromEntries(shares.map((x) => [x.who, plain(x.amount, unit)])) } : {}) })
  const toggle = (k: string) => set({ people: t.people.includes(k) ? t.people.filter((x) => x !== k) : [...t.people, k] })
  const find = (q: string) => findHere(place, q, longName)
  const adder = (w: 'payer' | 'to' | 'people') => (here.more ? () => setFinding(w) : undefined)
  const finder = (w: 'payer' | 'to' | 'people') => finding === w && <FindPerson find={find} onClose={() => setFinding('')} onPick={(k) => { setExtra((l) => [...l, k]); set(w === 'people' ? { people: [...new Set([...t.people, k])] } : { [w]: k }); setFinding('') }} />
  const send = async () => {
    if (!ok || !amount || !shares) return
    setErr('')
    const d: Draft = { type: t.type, title: base && leadEmoji(base.title).join('\n') === [t.emoji, title].join('\n') ? base.title : [t.emoji, title.trim()].filter(Boolean).join(' ').slice(0, TITLE_MAX), amount, unit, date: t.date, payers: several && !transfer ? several : [{ who: t.payer, amount }],
      shares, split: transfer ? 'amounts' : t.split, files: keep }
    try {
      if (edit) { const x = record(place, edit.id) ?? edit; if (!mayBecomeHere(place, x, d)) throw new Error('Only a steward can change it into that.'); if (d.title !== x.now.title || JSON.stringify(versionTags(d)) !== JSON.stringify(versionTags(draftOf(x))) || add.length) await changeExpense(place, x, d, add, setStep) }
      else await addExpense(place, d, add, setStep)
      forget(); onClose()
    } catch (e) { setErr(plainError(e)); setStep('') }
  }
  const oneFace = (label: string, w: 'payer' | 'to', without?: string) => <div className="exp-field"><span className="exp-label">{label}</span>
    <Faces one className="exp-pick" label={label} faces={(own ? two : faces([t[w]], transfer)).filter((k) => k !== without)} picked={several && w === 'payer' ? several.map((p) => p.who) : [t[w]]} name={(k) => named(place, k)} onTap={(k) => set({ [w]: k, ...(w === 'payer' && k === t.to ? { to: own ? t.payer : '' } : {}) })} onAdd={own || finding === w ? undefined : adder(w)} />{finder(w)}</div>
  const yesterday = today(-1)
  const hint = t.amount.trim() && !amount ? amountHint(unit) : !payersFit ? 'Several people paid this one: the amount has to stay the same, or pick one person.'
    : amount && !transfer && t.split !== 'amounts' && t.people.length > 0 && !shares ? 'Too small to give everybody a part.' : ''
  return (
    <Sheet title={edit ? 'Edit record' : 'New record'} cancel onClose={onClose}>
      <Form className="exp-form" onSubmit={send}>{(busy) => <>
        {!own && <div className="seg exp-seg" role="radiogroup" aria-label="Kind">{(['expense', 'income', 'transfer'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={t.type === k} className={t.type === k ? 'on' : ''} onClick={() => set({ type: k })}>{KIND[k]}</button>)}</div>}
        {theirs && <div className="exp-theirs" role="alert"><p><b>{who(now!.by)}</b> changed this since you opened it: {logWords(base!, now!).replace(/^changed /, '') || 'nothing you see here'}.</p>
          <button type="button" className="btn small" onClick={() => { setBase(now); setT(() => typedOf(now!)); setKeep(now!.files) }}>Start from theirs</button><button type="button" className="btn small ghost" onClick={() => setBase(now)}>Keep what I typed</button></div>}
        <div className="exp-title">
          <button type="button" className="exp-emoji" aria-label={t.emoji ? `Emoji ${t.emoji}: change it` : 'Pick an emoji'} onClick={() => setEmojiOpen(true)}>{t.emoji || <ExpenseIcon unit={unit} />}</button>
          <input aria-label="Title" placeholder={transfer ? 'What for (optional)' : 'What was it for?'} value={title} maxLength={TITLE_MAX - 12} autoFocus={!edit} readOnly={busy} onChange={(e) => { const [em, rest] = leadEmoji(e.target.value); set(em && !t.emoji ? { emoji: em, ...titled(rest) } : titled(e.target.value)) }} />
          <button type="button" className="icon-btn round" aria-label="Add a photo of the receipt" title="Add a photo of the receipt" disabled={busy || keep.length + add.length >= FILES_MAX} onClick={() => pic.current?.click()}><CameraIcon /></button>
          <input ref={pic} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; setErr(''); void Promise.all(f.map(withoutPlace)).then((ok) => setAdd((l) => [...l, ...ok].slice(0, FILES_MAX - keep.length)), (x) => setErr(plainError(x))) }} />
        </div>
        {keep.length + add.length > 0 && <div className="exp-files">
          {keep.map((m) => <span key={m.join(' ')} className="chip">{imetaFields(m).alt || fileName(m)}<button type="button" aria-label="Remove this photo" onClick={() => setKeep(keep.filter((x) => x !== m))}><CloseIcon /></button></span>)}
          {add.map((f, i) => <span key={'n' + i} className="chip">{`Photo ${keep.length + i + 1}`}<button type="button" aria-label="Remove this photo" onClick={() => setAdd(add.filter((x) => x !== f))}><CloseIcon /></button></span>)}</div>}
        <AmountField unit={unit} value={t.amount} bad={!!t.amount.trim() && !amount} readOnly={busy} onChange={(v) => set({ amount: v })} />
        {hint && <p className="hint exp-hint" role="status">{hint}</p>}
        {oneFace(transfer ? 'From' : t.type === 'income' ? 'Received by' : 'Paid by', 'payer')}
        {transfer && oneFace('To', 'to', t.payer)}
        <div className="exp-field"><span className="exp-label">When</span>
          <div className="seg exp-seg exp-when" role="group" aria-label="When">
            <button type="button" aria-pressed={t.date === today()} className={t.date === today() ? 'on' : ''} onClick={() => set({ date: today() })}>Today</button>
            <button type="button" aria-pressed={t.date === yesterday} className={t.date === yesterday ? 'on' : ''} onClick={() => set({ date: yesterday })}>Yesterday</button>
            <label className={t.date !== today() && t.date !== yesterday ? 'on' : ''}><CalendarIcon /><span>{t.date !== today() && t.date !== yesterday && isDay(t.date) ? dayDate(t.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: t.date.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' }) : 'Other day'}</span>
              <input type="date" aria-label="Other day" value={t.date} onChange={(e) => { if (e.target.value) set({ date: e.target.value }) }} onClick={(e) => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.() } catch { /* not allowed here */ } }} /></label>
          </div></div>
        {!transfer && <div className="exp-field"><span className="exp-label">{t.type === 'income' ? 'Belongs to' : 'Split'}</span>
          <div className="seg exp-seg" role="radiogroup" aria-label="How it is split">{(['equal', 'parts', 'amounts'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={t.split === k} className={t.split === k ? 'on' : ''} onClick={() => tapSplit(k)}>{SPLIT[k]}</button>)}</div>
          <Faces className={'exp-pick exp-' + t.split} label={t.type === 'income' ? 'Belongs to' : 'Split between'} faces={faces(t.people)} picked={t.people} name={(k) => named(place, k)} onTap={toggle} onAdd={finding === 'people' ? undefined : adder('people')} slot={(k) => {
            if (!t.people.includes(k)) return null
            if (t.split === 'amounts') return <input className="exp-share-in" aria-label={`${named(place, k)}: amount`} inputMode="decimal" autoComplete="off" value={t.amounts[k] ?? ''} onChange={(e) => set({ amounts: { ...t.amounts, [k]: e.target.value } })} onBlur={() => set({ amounts: { ...t.amounts, [k]: tidy(t.amounts[k] ?? '', unit) } })} />
            const n = share(k), w = t.weights[k] ?? 1, to = (d: number) => set({ weights: { ...t.weights, [k]: Math.min(WEIGHT_MAX, Math.max(1, w + d)) } })
            return <>{t.split === 'parts' && <span className="exp-step"><button type="button" aria-label={`${named(place, k)}: one part less`} disabled={w <= 1} onClick={() => to(-1)}>−</button><b>×{w}</b><button type="button" aria-label={`${named(place, k)}: one part more`} disabled={w >= WEIGHT_MAX} onClick={() => to(1)}>+</button></span>}
              {n !== undefined && <span className="exp-share">{money(n, unit)}</span>}</>
          }} />
          {finder('people')}
          {t.split === 'amounts' && !!amount && (left !== 0 ? <p className="exp-left" role="status">{left > 0 ? `${money(left, unit)} left to place` : `${money(-left, unit)} too much`}</p> : blank && <p className="exp-left" role="status">Give everybody ticked an amount, or untick them.</p>)}
        </div>}
        {step && <p className="hint" role="status">{step}</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn exp-send" disabled={busy || !ok}>{busy ? (edit ? 'Saving…' : 'Adding…') : edit ? 'Save' : 'Add'}</button>
      </>}</Form>
      {emojiOpen && <EmojiSheet title="Emoji" onClose={() => setEmojiOpen(false)} isOn={(e) => e === t.emoji} onPick={(e) => { set({ emoji: e === t.emoji ? '' : e }); setEmojiOpen(false) }} />}
    </Sheet>
  )
}
/** What was typed for a new one stays on this device until it is added (a day later its date would be wrong: then it starts afresh). */
function useDraft(key: string | null, start: () => Typed): [Typed, (f: (x: Typed) => Typed) => void, () => void] {
  const store = key && 'osv-form:' + key
  const [v, setV] = useState<Typed>(() => {
    if (store) try { const d = JSON.parse(localStorage.getItem(store) || 'null') as { at: number; v: Typed } | null; if (d && new Date(d.at).toDateString() === new Date().toDateString()) return { ...start(), ...d.v } } catch { /* none */ }
    return start()
  })
  const gone = useRef(false)
  useEffect(() => { if (store && !gone.current && (v.title.trim() || v.paid?.trim() || v.amount.trim())) try { localStorage.setItem(store, JSON.stringify({ at: Date.now(), v })) } catch { /* private mode */ } }, [v, store])
  return [v, setV, () => { gone.current = true; if (store) try { localStorage.removeItem(store) } catch { /* private mode */ } }]
}

