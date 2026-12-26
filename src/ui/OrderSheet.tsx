// The app's own order of a ticket bought on the community's checkout page (Events canvas
// events/answers-order, -questions, -missing, -paying; code-checkout, -applied, -refusals; EV-73,
// EV-74; sales.md §18.5, §20.1): a ticket for this account, a discount code, the total; when the
// hosts ask something their questions come next, and the answers go into the order's thread BEFORE
// the buyer pays. EV-120 (Xavier, 26 Dec: "Yes, just add quantity"; sales.md §16): one quantity; each
// ticket above the buyer's own is a link to give away (GiftTickets.tsx). The sum is shown
// before paying (boards events/ev120-order-*); when the order's own total differs, that one is shown first.
// Someone who has a ticket buys only links.
import { useEffect, useRef, useState } from 'react'
import { askedFor, forgetRecord, myAnswers, sendAnswers } from '../core/applications'
import { eventLinkOf, placesLeft, refreshEvent, type People, type Ticket } from '../core/events'
import { valuesOf, type Values } from '../core/forms'
import { BELFRY } from '../config'
import { displayName, type CalEvent } from '../core/model'
import { me } from '../core/sync'
import { plainError } from '../core/net'
import { checkCode, euros, EXTRAS_MAX, grossOf, keepOrder, keptOrder, makeOrder, normCode, offOf, OrderError, orderIs, readOrder, setPaying, wantBody, type CodeCheck, type Want } from '../core/orders'
import { QuestionsForm } from './Applications'
import { Btn, Sheet } from './common'
import { ExternalIcon } from './icons'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const names = (l: string[]) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1])

export function OrderSheet({ e, t, p, others, onClose, onChange }: { e: CalEvent; t: Ticket; p: People; /** I have a ticket (or host it): only tickets for others */ others?: boolean; onClose: () => void; /** more than one ticket: back to the list */ onChange?: () => void }) {
  const [code, setCode] = useState('')
  const [applied, setApplied] = useState<CodeCheck | null>(null)
  const [codeErr, setCodeErr] = useState('')
  const [step, setStep] = useState<'order' | 'questions'>('order')
  const [err, setErr] = useState('')
  const [outside, setOutside] = useState(false) // the belfry wants an address this account hasn't proven: the ticket page
  // the order is made and waits for a tap: the browser kept the new tab from opening, or its total isn't the one shown
  const [ready, setReady] = useState<{ pay: string; gross: number; differs: boolean } | null>(null)
  const [paid, setPaid] = useState(false) // the order was paid already (in another tab)
  const [initial, setInitial] = useState<Values | undefined>()
  // one client_id per wish: the same one again would answer the first order, whatever is asked now
  const ids = useRef(new Map<string, string>())
  // the buyer's own ticket is not in this order, and why
  const [apart, setApart] = useState<'' | 'has' | 'request'>(others ? 'has' : '')
  const [count, setCount] = useState(1)
  const link = eventLinkOf(e)
  const form = askedFor(e, t)
  const own = !apart
  const extras = own ? count - 1 : count
  const asked = own ? form.fields.length : 0 // an order for others only asks nothing (sales.md §20)
  const each = grossOf(t.price), cur = t.price?.currency ?? 'EUR'
  const left = placesLeft(t, p)
  // the belfry sells links past the places left, and the last ones would then find it full: not here
  const most = Math.max(1, Math.min(EXTRAS_MAX + (own ? 1 : 0), left ?? Infinity))
  const cents = (x: number) => Math.round(x * 100) / 100
  const off = offOf(applied, each, count)
  const full = cents(each * count), total = Math.max(0, cents(full - off))
  const money = (x: number) => euros(x, cur)
  const links = (n: number) => (n === 1 ? '1 link' : `${n} links`)
  const vat = t.price?.vat ? `incl. ${t.price.vat}% VAT` : ''
  const cut = !applied ? '' : applied.kind === 'percent' ? `${applied.value}% off` : `${money(applied.value)} off`
  const hosts = [...e.hosts].map((k) => displayName(k))
  const lock = `Only the hosts${hosts.length && hosts.length <= 3 ? ', ' + names(hosts) + ',' : ''} read your answers. They go to your messages with them, encrypted end to end.`
  // the order this device made for the event before (§20.1: nothing on the event shows it): paid →
  // no second ticket of my own (others' only), the event is asked again for the ticket; cancelled or expired → forgotten;
  // still open → the answers already sent are shown again (Pay finds the same order)
  const [kept, setKept] = useState<'reading' | 'none'>('reading')
  useEffect(() => {
    let on = true
    void (async () => {
      const k = await keptOrder(link).catch(() => null)
      if (!k) { if (on) setKept('none'); return }
      const o = await readOrder(k.order)
      const is = o ? orderIs(o) : 'open'
      if (is === 'over') await keepOrder(link, null)
      if (is === 'paid') refreshEvent(link)
      if (!on) return
      if (is === 'open' && k.thread && k.ticket === t.d) setInitial(valuesOf(form, myAnswers(k.thread, e.d)))
      if (is === 'paid') setApart('has')
      setKept('none')
    })()
    return () => { on = false }
  }, [link, t.d]) // eslint-disable-line react-hooks/exhaustive-deps

  // a code is checked for the number of tickets: another number, checked again (the last one asked counts)
  const asking = useRef(0)
  const [checking, setChecking] = useState(false)
  const check = async (c: string, n: number, mine = own) => {
    const k = ++asking.current
    setCodeErr(''); setChecking(true)
    try { const got = await checkCode(t.d, c, n, t.title, mine); if (k === asking.current) { setApplied(got); setCode('') } }
    catch (x) { if (k === asking.current) { setApplied(null); setCode(normCode(c)); setCodeErr(plainError(x)) } }
    finally { if (k === asking.current) setChecking(false) }
  }
  const howMany = (n: number, mine = own) => { setCount(n); if (applied) void check(applied.code, n, mine) }
  useEffect(() => { if (count > most) howMany(most) }, [count, most]) // eslint-disable-line react-hooks/exhaustive-deps

  /** the order, the answers into its thread, then the checkout in a new tab (opened at the tap, so the browser lets it) */
  const pay = async (v?: Values) => {
    setErr('')
    const w = window.open('', '_blank')
    const want: Want = { ticket: t.d, own, extras, code: applied?.code }
    const key = JSON.stringify(wantBody(want))
    if (!ids.current.has(key)) ids.current.set(key, crypto.randomUUID())
    try {
      if (w) w.opener = null
      // back to the chat's own address of the event: a plain path (§20.1)
      const o = await makeOrder(want, ids.current.get(key)!, `https://chat.${BELFRY.domain}/events/${encodeURIComponent(link)}`, { asked: asked > 0, each, off })
      if (extras) await setPaying(link, o.order)
      if (own) await keepOrder(link, { order: o.order, ticket: t.d, thread: o.questions?.thread })
      if (v && asked && o.questions) { await sendAnswers(link, o.questions, e, t.d, form, v); setInitial(v) }
      if (orderIs(o) === 'paid') { w?.close(); forgetRecord(link); refreshEvent(link); setPaid(true); return }
      if (!o.pay) throw new Error('The checkout could not be opened. Try again.')
      forgetRecord(link)
      // the order's own total is what is paid: when it isn't the one shown, it is shown first
      const differs = Math.abs(o.total.gross - total) > 0.005
      if (w && !differs) { w.location.href = o.pay; onClose() } else { w?.close(); setReady({ pay: o.pay, gross: o.total.gross, differs }) }
    } catch (x) {
      w?.close()
      if (x instanceof OrderError && x.code === 'invalid_email' && t.checkout) { setOutside(true); return }
      // their own ticket can't be in it: say so, and leave the tickets for others to be ordered alone
      if (x instanceof OrderError && own && (x.code === 'already' || (x.code === 'items_with_code' && extras))) {
        setApart(x.code === 'already' ? 'has' : 'request'); howMany(Math.max(1, extras), false); setStep('order'); return
      }
      throw x
    }
  }

  if (outside && t.checkout) return (
    <Sheet title={t.title} onClose={onClose}>
      <p className="hint">This ticket is bought on the community’s ticket page.</p>
      <a className="btn" href={t.checkout} target="_blank" rel="noopener noreferrer" onClick={onClose}>Buy <ExternalIcon /></a>
    </Sheet>
  )
  if (paid) return (
    <Sheet title="This order is paid" onClose={onClose}>
      <p className="hint">There is nothing more to pay. {own ? 'Your ticket shows on the event' : 'The links show on the event'}{own && extras > 0 ? ', and so do the links to give away' : ''}.</p>
      <button type="button" className="btn" onClick={onClose}>OK</button>
    </Sheet>
  )
  if (ready) return (
    <Sheet title="Your order is ready" onClose={onClose}>
      <p className="hint">{ready.differs ? `The total is ${money(ready.gross)}. ` : ''}You pay on the community’s checkout page.</p>
      <a className="btn" href={ready.pay} target="_blank" rel="noopener noreferrer" onClick={onClose}>Pay {money(ready.gross)} <ExternalIcon /></a>
    </Sheet>
  )
  if (step === 'questions') return (
    <Sheet title="The hosts’ questions" onClose={onClose}>
      <button type="button" className="row qf-ticket ord-back" onClick={() => setStep('order')}><span className="t"><b>{t.title} · {count > 1 ? `${count} tickets · ` : ''}{money(total)}</b></span><span className="link">Change</span></button>
      <QuestionsForm form={form} initial={initial} lock={lock} submit={`Pay ${money(total)} ↗`} busyWord="Opening the checkout…" onSubmit={pay} />
    </Sheet>
  )
  return (
    <Sheet title={own ? 'Your order' : 'Tickets for others'} onClose={onClose}>
      <div className="order">
        {apart && <p className="hint ord-apart" role="status">{apart === 'has' ? (others && !p.holders.has(me()) ? 'These tickets are for others.' : 'You have a ticket for this event. These are for others.') : 'Your approved request covers your own ticket, so it goes in an order of its own. This order is for others only.'}</p>}
        <div className="ord-row ord-ticket">
          <span className="t"><b>{t.title}</b><small>{money(each)}{left !== undefined ? ` · ${left} left` : ''}{onChange ? <> · <button type="button" className="link" onClick={onChange}>Change</button></> : null}</small></span>
          <span className="ord-step" role="group" aria-label="How many tickets">
            <button type="button" className="icon-btn" aria-label="One ticket less" disabled={count <= 1} onClick={() => howMany(count - 1)}>−</button>
            <b aria-live="polite">{count}</b>
            <button type="button" className="icon-btn" aria-label="One ticket more" disabled={count >= most} onClick={() => howMany(count + 1)}>+</button>
          </span>
        </div>
        <p className="hint ord-links">{extras ? `${own ? 'Your ticket and ' : ''}${links(extras)} to give away. ${extras > 1 ? 'Each link' : 'It'} works once; whoever uses it sees only your first name.` : 'The first ticket is yours. Each one more is a link to give away.'}</p>
        {applied ? (
          <div className="ord-row ord-applied"><span className="t"><b>{applied.code}</b><small className="good">{cut}{count > 1 ? ` · ${applied.tickets < count ? `${applied.tickets} of ${count}` : count} tickets` : ''}</small></span>
            <button type="button" className="link" onClick={() => { asking.current++; setChecking(false); setApplied(null); setCodeErr('') }}>Remove</button></div>
        ) : (
          <form className="ord-code" onSubmit={(x) => { x.preventDefault(); x.stopPropagation(); if (normCode(code)) void check(code, count) }}>
            <label htmlFor="ord-code">Discount code</label>
            <div className="ord-code-f"><input id="ord-code" className="input" value={code} maxLength={40} autoCapitalize="characters" autoCorrect="off" spellCheck={false} onChange={(x) => { setCode(x.target.value); setCodeErr('') }} />
              <Btn className="btn small ghost" disabled={!normCode(code)} onClick={() => check(code, count)}>Apply</Btn></div>
            {codeErr && <p className="error" role="alert">{codeErr}</p>}
          </form>
        )}
        <div className="ord-lines">
          {own && <div className="ord-row"><span className="t">{t.title} · your ticket{vat && <small>{vat}</small>}</span><span>{money(each)}</span></div>}
          {extras > 0 && <div className="ord-row"><span className="t">{t.title} · {links(extras)} to give away<small>{money(each)} each{!own && vat ? ` · ${vat}` : ''}</small></span><span>{money(cents(each * extras))}</span></div>}
          {applied && off > 0 && <div className="ord-row good"><span className="t">{applied.code} · {cut}{count > 1 ? ` ${plural(applied.tickets, 'ticket', 'tickets')}` : ''}</span><span className="ord-off">−{money(off)}</span></div>}
          <div className="ord-row ord-total"><span className="t"><b>Total</b></span><span>{off > 0 && <s>{money(full)}</s>} <b>{money(total)}</b></span></div>
        </div>
        <p className="hint">{asked ? `Next: ${plural(asked, 'question', 'questions')} from the hosts, then you pay on the community’s checkout page.` : `You pay on the community’s checkout page${applied ? '; the code goes with the order' : ''}.`}{extras > 0 ? ' A link nobody uses is not refunded.' : ''}</p>
        {err && <p className="error" role="alert">{err}</p>}
        {asked ? <button type="button" className="btn" disabled={kept === 'reading' || checking} onClick={() => setStep('questions')}>Next</button>
          : <Btn className="btn" disabled={kept === 'reading' || checking} onClick={async () => { try { await pay() } catch (x) { setErr(plainError(x)) } }}>Pay {money(total)} ↗</Btn>}
      </div>
    </Sheet>
  )
}
