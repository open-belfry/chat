// Discount codes, the hosts' side (EV-73, EV-75, EV-110; Events canvas events/codes-*). One sheet, two ways in: the event
// editor, next to Tickets, and the event menu. The list; a new code; one code. Rules, words and calls: core/eventcodes.ts.
import { useEffect, useState } from 'react'
import { useVersion } from '../core/store'
import { displayName, type CalEvent } from '../core/model'
import { me } from '../core/sync'
import { localTz } from '../core/events'
import { priceLabel, isMoney } from '../core/prices'
import { normCode } from '../core/orders'
import {
  centsOf, codeBody, codeDay, codeFormed, codeMoney, codeOver, codePaused, codesHere, codeState, codeUsed, coveredTickets, createCode, deleteCode, deleteWords, emptyCode,
  CODE_ERRORS, endWords, formValue, forWords, limitWords, loadCodes, loadUses, makeCode, offCents, offWords, pauseCode, timeLeft, type CodeForm, type CodeUse, type EventCode,
} from '../core/eventcodes'
import { Btn, ConfirmSheet, Form, Sheet, useFormDraft } from './common'
import { ChevronRightIcon, CopyIcon, PauseIcon, PlayIcon, PlusIcon, TrashIcon } from './icons'
import { copyText } from './LinkPair'

/** The editor's row: how many can be used now, once read. */
export function useCodesWord(e?: CalEvent): string {
  useVersion()
  useEffect(() => { if (e) loadCodes(e).catch(() => { /* the row says nothing more */ }) }, [e?.d]) // eslint-disable-line react-hooks/exhaustive-deps
  const l = e && codesHere(e)
  if (!l) return ''
  const n = l.filter((c) => !codeOver(c)).length
  return n ? `${n} active` : l.length ? `${l.length} ended` : 'None'
}

const Bar = ({ c }: { c: EventCode }) => { const f = codeUsed(c); return f === undefined || codeOver(c) ? null : <span className={'dc-bar' + (f >= 0.8 ? ' near' : '')} aria-hidden="true"><i style={{ width: `${Math.max(2, f * 100)}%` }} /></span> }
const State = ({ c }: { c: EventCode }) => <span className={'dc-state ' + (codeOver(c) ? 'over' : codePaused(c) ? 'paused' : 'on')}>{codeState(c)}</span>

export function EventCodes({ e, onClose }: { e: CalEvent; onClose: () => void }) {
  useVersion()
  const [view, setView] = useState<'' | 'new' | { code: string }>('')
  const [error, setError] = useState('')
  const [read, setRead] = useState(false)
  useEffect(() => { loadCodes(e).then(() => setError(''), (x: Error) => setError(x.message)).finally(() => setRead(true)) }, [e.d]) // eslint-disable-line react-hooks/exhaustive-deps
  if (view === 'new') return <NewCode e={e} onClose={() => setView('')} onMade={(c) => setView({ code: c.code })} />
  if (view) return <OneCode e={e} code={view.code} onClose={() => setView('')} />
  const list = codesHere(e), hosts = [...e.hosts].map((k) => displayName(k))
  const row = (c: EventCode) => (
    <button type="button" key={c.code} className="act dc-row" onClick={() => setView({ code: c.code })}>
      <span className="t"><span className="dc-top"><b className="dc-code">{c.code}</b><State c={c} /></span><small>{offWords(c)} · {forWords(c, e)}</small><small>{limitWords(c, e.tz)}</small><Bar c={c} /></span><ChevronRightIcon />
    </button>
  )
  const fresh = <button type="button" className="act dc-new" onClick={() => setView('new')}><PlusIcon /><span>New code</span></button>
  const on = list?.filter((c) => !codeOver(c)) ?? [], over = list?.filter(codeOver) ?? []
  return (
    <Sheet title="Discount codes" onClose={onClose} column="side">
      <p className="hint dc-who">Only the hosts see these{hosts.length ? `: ${hosts.length < 3 ? hosts.join(' and ') : hosts.slice(0, -1).join(', ') + ' and ' + hosts.at(-1)}` : ''}.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {!list ? !read && <p className="hint">Loading…</p>
        : !list.length ? <div className="dc-none"><b>No codes yet</b><p className="hint">Give a code to neighbours, volunteers or a partner group: a percentage or an amount off their tickets.</p><button type="button" className="btn" onClick={() => setView('new')}>New code</button></div>
        : <><h4 className="dc-h">Active · {on.length}</h4><div className="act-group">{on.map(row)}{fresh}</div>{over.length > 0 && <><h4 className="dc-h">Ended · {over.length}</h4><div className="act-group">{over.map(row)}</div></>}</>}
    </Sheet>
  )
}

const Back = ({ on }: { on: () => void }) => <button type="button" className="link dc-back" onClick={on}>‹ All codes</button>

// ---- one code: its numbers, who used it, Pause / Resume, Delete ----
function OneCode({ e, code, onClose }: { e: CalEvent; code: string; onClose: () => void }) {
  useVersion()
  const [uses, setUses] = useState<CodeUse[] | null>()
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => { loadUses(e, code).then(setUses, () => setUses(null)) }, [e.d, code]) // eslint-disable-line react-hooks/exhaustive-deps
  const c = codesHere(e)?.find((x) => x.code === code)
  if (!c) return <Sheet title="Discount code" onClose={onClose} column="side"><Back on={onClose} /><p className="hint">{CODE_ERRORS.unknown_code}</p></Sheet>
  if (asking) return (
    <ConfirmSheet title={`Delete ${c.code}?`} danger confirmLabel="Delete" error={error} onClose={() => { setAsking(false); setError('') }}
      onConfirm={async () => { try { await deleteCode(e, c); onClose() } catch (x) { setError((x as Error).message) } }}><p>{deleteWords(c.orders)}</p></ConfirmSheet>
  )
  const pause = async (on: boolean) => { try { setError(''); await pauseCode(e, c, on) } catch (x) { setError((x as Error).message) } }
  const cur = c.currency
  return (
    <Sheet title="Discount code" onClose={onClose} column="side">
      <Back on={onClose} />
      <div className="dc-head"><b className="dc-code">{c.code}</b><State c={c} />
        <button type="button" className="icon-btn" aria-label={copied ? 'Copied' : `Copy ${c.code}`} onClick={async () => { await copyText(c.code); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? '✓' : <CopyIcon />}</button></div>
      <p className="hint">{offWords(c)} · {forWords(c, e)}{c.madeAt ? ` · made ${c.madeBy ? `by ${c.madeBy === me() ? 'you' : displayName(c.madeBy)}, ` : ''}${codeDay(c.madeAt, e.tz)}` : ''}</p>
      {c.note && <p>{c.note}</p>}
      <div className="dc-tiles">
        <div><b>{c.usedTickets}</b><small>{c.maxTickets ? `of ${c.maxTickets} tickets` : 'tickets · no limit'}</small></div>
        <div><b>{codeMoney(c.usedValue, cur)}</b><small>{c.maxValue ? `given of ${codeMoney(c.maxValue, cur)}` : 'given · no limit'}</small></div>
        <div><b>{c.expiresAt ? timeLeft(c.expiresAt) : 'No end'}</b><small>{c.expiresAt ? `until ${endWords(c.expiresAt, e.tz)}` : ''}</small></div>
      </div>
      <Bar c={c} />
      <h4 className="dc-h">Who used it · {c.orders} {c.orders === 1 ? 'order' : 'orders'}</h4>
      {uses?.length ? <div className="act-group">{uses.map((u, i) => (
        <div key={i} className="act dc-use"><span className="avatar" aria-hidden="true">{u.name.slice(0, 1).toUpperCase()}</span><span className="t">{u.name}<small>{u.tickets} {u.tickets === 1 ? 'ticket' : 'tickets'} · {u.held ? 'waiting for payment' : codeDay(u.at, e.tz, { weekday: 'short', day: 'numeric', month: 'short' })}</small></span>
          {u.held && <span className="dc-state paused">held</span>}{u.off !== undefined && <span>−{codeMoney(u.off, cur)}</span>}</div>))}</div>
        : <p className="hint">{uses === undefined && c.orders ? 'Loading…' : uses === null && c.orders ? 'Who used it can’t be shown just now.' : 'Nobody has used it yet.'}</p>}
      {(c.held > 0 || uses?.some((u) => u.held)) && <p className="hint">A use waiting for payment is held, and given back if the order is cancelled or never paid.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="act-group">
        {codePaused(c) ? <Btn className="act" onClick={() => pause(false)}><PlayIcon /><span>Resume</span></Btn> : !codeOver(c) && <Btn className="act" onClick={() => pause(true)}><PauseIcon /><span>Pause</span></Btn>}
        <button type="button" className="act danger" onClick={() => setAsking(true)}><TrashIcon /><span>Delete</span></button>
      </div>
      {codePaused(c) && <p className="hint">Buyers are told: This code is paused. Resume brings it back with its counts.</p>}
    </Sheet>
  )
}

// ---- a new code ----
function NewCode({ e, onClose, onMade }: { e: CalEvent; onClose: () => void; onMade: (c: EventCode) => void }) {
  const [f, setF, clear] = useFormDraft<CodeForm>('code:' + e.d, emptyCode)
  const [taken, setTaken] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const put = (p: Partial<CodeForm>) => setF((x) => ({ ...x, ...p }))
  const { list, mine, others } = coveredTickets(e)
  const paid = list.filter((x) => x.t.price && isMoney(x.t.price.currency)), chosen = f.all ? paid : paid.filter((x) => f.chosen.includes(x.t.d))
  const value = formValue(f), body = codeBody({ ...f, chosen: f.chosen.filter((d) => paid.some((x) => x.t.d === d)) }, e.tz)
  const each = value ? chosen.flatMap(({ t }) => { const a = centsOf(t.price!.amount), cur = t.price!.currency; return a === undefined ? [] : [`${t.title} ${codeMoney(a, cur)} → ${codeMoney(a - offCents(f.kind, value, a), cur)}`] }) : []
  const abroad = !!e.tz && e.tz !== localTz()
  const badEnd = !!f.endDay && !!f.code && !!value && !body && !!codeBody({ ...f, endDay: '', chosen: f.all ? [] : ['x'] }, e.tz)
  const save = async () => {
    if (!body) return
    setBusy(true); setError(''); setTaken('')
    try { const c = await createCode(e, body); clear(); onMade(c) } catch (x) {
      const w = (x as Error).message
      if (w === CODE_ERRORS.code_taken || w === CODE_ERRORS.invalid_code) { setTaken(w); put({ clientId: emptyCode().clientId }) } else setError(w)
    } finally { setBusy(false) }
  }
  return (
    <Sheet title="New code" onClose={onClose} column="side">
      <Back on={onClose} />
      <Form className="dc-form" onSubmit={(x) => { x.preventDefault(); return save() }}>
        <div className="field"><label htmlFor="dc-code">Code</label>
          <div className="dc-line"><input id="dc-code" className="input dc-code" value={f.code} placeholder="MILLFRIENDS" maxLength={40} autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} aria-invalid={!!taken} onChange={(x) => { put({ code: normCode(x.target.value) }); setTaken('') }} />
            <button type="button" className="btn small ghost" onClick={() => { put({ code: makeCode() }); setTaken('') }}>Make one</button></div>
          {taken || (f.code.length > 4 && !codeFormed(f.code)) ? <p className="error" role="alert">{taken || CODE_ERRORS.invalid_code}</p> : <p className="hint">Buyers type it at checkout; capitals or not, it works.</p>}</div>
        <div className="field"><span>Off each ticket</span>
          <div className="seg2" role="radiogroup" aria-label="Off each ticket">{([['percent', 'Percentage'], ['amount', 'Amount']] as const).map(([k, w]) => <button key={k} type="button" role="radio" aria-checked={f.kind === k} className={f.kind === k ? 'on' : ''} onClick={() => f.kind !== k && put({ kind: k, value: '' })}>{w}</button>)}</div>
          <div className="dc-line dc-off">{f.kind === 'amount' && <span aria-hidden="true">€</span>}<input className="input" inputMode={f.kind === 'percent' ? 'numeric' : 'decimal'} aria-label={f.kind === 'percent' ? 'Percent off' : 'Amount off'} placeholder={f.kind === 'percent' ? '15' : '5'} value={f.value} maxLength={10} onChange={(x) => put({ value: x.target.value.replace(f.kind === 'percent' ? /\D/g : /[^\d.,]/g, '') })} />{f.kind === 'percent' && <span aria-hidden="true">%</span>}</div>
          {each.length > 0 && <p className="hint dc-preview">{each.slice(0, 3).join(' · ')}{each.length > 3 ? ` · and ${each.length - 3} more` : ''}</p>}</div>
        <div className="field"><span>For</span>
          <div className="seg2" role="radiogroup" aria-label="For">{([[true, 'All tickets'], [false, 'Chosen tickets']] as const).map(([k, w]) => <button key={w} type="button" role="radio" aria-checked={f.all === k} className={f.all === k ? 'on' : ''} onClick={() => put({ all: k })}>{w}</button>)}</div>
          {f.all ? <p className="hint dc-covers">{mine.length ? `This event’s tickets, and those of the ${mine.length === 1 ? 'event' : `${mine.length} events`} in it that you host too: ${list.length} in all.` : `This event’s ${list.length === 1 ? 'ticket' : `${list.length} tickets`}, and those you add later.`}{others.length > 0 && ` Not those of ${others.length === 1 ? others[0].title : `${others.length} events`} in it that you don’t host.`}</p>
            : paid.length ? <div className="act-group dc-pick">{paid.map(({ t, of }) => <label key={t.d} className="act"><input type="checkbox" checked={f.chosen.includes(t.d)} onChange={(x) => put({ chosen: x.target.checked ? [...f.chosen, t.d] : f.chosen.filter((d) => d !== t.d) })} /><span className="t">{t.title}{of && <small>{of.title}</small>}</span><span className="muted">{priceLabel(t.price!)}</span></label>)}</div>
            : <p className="hint">No ticket has a price yet.</p>}</div>
        <h4 className="dc-h">Limits · optional</h4>
        <label className="field"><span>Tickets</span><input className="input" inputMode="numeric" placeholder="No limit" value={f.maxTickets} maxLength={5} onChange={(x) => put({ maxTickets: x.target.value.replace(/\D/g, '') })} /><small className="hint">The code stops after this many</small></label>
        <label className="field"><span>Total off</span><input className="input" inputMode="decimal" placeholder="No limit" value={f.maxValue} maxLength={10} onChange={(x) => put({ maxValue: x.target.value.replace(/[^\d.,]/g, '') })} /><small className="hint">The most it gives away, all orders together</small></label>
        <div className="field"><span>Ends</span>
          <div className="dc-line"><input className="input" type="date" aria-label="Last day" value={f.endDay} onChange={(x) => put({ endDay: x.target.value })} />{f.endDay && <input className="input" type="time" aria-label="Time on the last day" value={f.endTime} onChange={(x) => put({ endTime: x.target.value })} />}</div>
          {badEnd ? <p className="error" role="alert">The end must be in the future, within five years.</p> : <p className="hint">Date and time, {abroad ? 'the event’s' : 'your'} time zone. Without a time, all of that day counts.</p>}</div>
        <p className="hint">The first limit reached ends the code. One person may use it as often as they like within them.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn" disabled={!body || busy}>{busy ? 'Creating…' : 'Create'}</button>
      </Form>
    </Sheet>
  )
}
