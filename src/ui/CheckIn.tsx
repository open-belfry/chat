// Tickets and checking people in (docs/checkin.md, Xavier 2026-11-15).
//   TicketScreen   "Show my ticket": the QR full screen on white, my name, the ticket, the event.
//   CheckInScreen  for the host, co-hosts and stewards: the camera on top (a scan checks in and
//                  shows a card for 2 s; scanning goes on), then "12 of 40 checked in", a search
//                  and the list (tap → check in; a checked one asks before undoing).
//   TicketCard     a ticket's QR opened by someone who checks in: the result, on the event.
import { keptNow, keptThenFresh } from '../core/keep'
import { useEffect, useRef, useState } from 'react'
import { displayName, profiles, type CalEvent } from '../core/model'
import { attendees, checkedLive, checkIn, CheckFailed, CHECK_ERRORS, codeFromScan, DoorAsks, signUpAtDoor, type Attendee, type DoorAsk } from '../core/checkin'
import { useVersion } from '../core/store'
import { me } from '../core/sync'
import { madeBy } from '../core/install'
import { eventByLink, type ApiViewer } from '../core/events'
import { Avatar, Btn, fmt, fmtTime, Sheet } from './common'
import { CheckIcon, ClockIcon, CloseIcon, TicketIcon } from './icons'
import { when } from './Calendar'
import { QrImg } from './QrCode'

const errorOf = (x: unknown): string => (x instanceof CheckFailed ? x.message : CHECK_ERRORS.failed)

/** Keep the screen on while a ticket or the scanner shows (where the browser allows it). */
function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | undefined
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    nav.wakeLock?.request('screen').then((l) => { lock = l }, () => { /* not allowed: fine */ })
    return () => { void lock?.release().catch(() => undefined) }
  }, [])
}

/** Apple's official badge, unchanged, from the belfry (docs/wallet.md §3; its licence is the belfry's, so it isn't in this
 *  repository). Our own button in words until it is there, and when it can't be loaded. Google's comes the same way later. */
const BADGE: { apple: string; google: string } = { apple: '/brand/wallet/add-to-apple-wallet.svg', google: '' }
function WalletLink({ which, href, words, tab }: { which: 'apple' | 'google'; href: string; words: string; tab?: boolean }) {
  const [there, setThere] = useState(false)
  const src = BADGE[which] && new URL(BADGE[which], href).href
  return (
    <a className={there ? 'wallet-badge' : 'btn ghost wallet-link'} href={href} rel="noopener noreferrer" {...(tab ? { target: '_blank' } : {})}>
      {src && <img src={src} alt={there ? words : ''} hidden={!there} referrerPolicy="no-referrer" onLoad={() => setThere(true)} onError={() => setThere(false)} />}
      {!there && words}
    </a>
  )
}
/** Under the QR code (events/wallet-ticket-web, -none; EV-111…): Apple's card on Apple devices, Google's on Android, both
 *  elsewhere; what the belfry can't make isn't there. A plain link, opened as it is: Safari shows Apple's own sheet. */
function WalletLinks({ wallet }: { wallet?: ApiViewer['wallet'] }) {
  const here = madeBy()
  const ok = (u?: string | null) => (typeof u === 'string' && /^https:\/\/[^\s/?#@]+\/api\/v1\/events\/[^\s?#]+\/(ticket\.pkpass|google)$/.test(u) ? u : '')
  const apple = here !== 'android' && ok(wallet?.apple), google = here !== 'apple' && ok(wallet?.google)
  if (!apple && !google) return null
  return (
    <div className="wallet-links">
      {apple && <WalletLink which="apple" href={apple} words="Add to Apple Wallet" />}
      {google && <WalletLink which="google" href={google} words="Add to Google Wallet" tab />}
      {google && <p className="wallet-note">Google keeps the ticket on its servers.</p>}
    </div>
  )
}

export function TicketScreen({ e, url, ticketTitle, checkedIn, wallet, onClose }: { e: CalEvent; url: string; ticketTitle: string; checkedIn?: number | null; wallet?: ApiViewer['wallet']; onClose: () => void }) {
  useWakeLock()
  useEffect(() => {
    const k = (x: KeyboardEvent) => { if (x.key === 'Escape') onClose() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onClose])
  const name = profiles().get(me())?.name || '' // never "You" on a ticket: the door needs the name
  return (
    <div className="ticket-screen" role="dialog" aria-modal="true" aria-label="My ticket">
      <button className="icon-btn ticket-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
      <div className="ticket-card">
        <QrImg className="ticket-qr" value={url} cellSize={8} alt="The ticket's QR code" />
        <WalletLinks wallet={wallet} />
        {name && <div className="ticket-name">{name}</div>}
        {ticketTitle && <div className="ticket-type">{ticketTitle}</div>}
        <div className="ticket-event"><b>{e.title}</b><span>{when(e)}</span></div>
        {checkedIn ? <div className="ticket-in">✓ Checked in at {fmtTime(checkedIn)}</div> : <p className="ticket-hint">Show this at the door.</p>}
      </div>
    </div>
  )
}

type Result = { kind: 'ok' | 'already' | 'bad'; text: string; under?: string; at: number }
function resultOf(r: { person: Attendee; already: boolean }): Result {
  const name = r.person.name || displayName(r.person.pubkey)
  if (r.already) return { kind: 'already', text: r.person.checked_in ? `${name}: already checked in at ${fmtTime(r.person.checked_in)}` : `${name}: already checked in`, at: Date.now() }
  return { kind: 'ok', text: [name, r.person.ticket_title, 'checked in'].filter(Boolean).join(' · '), at: Date.now() }
}
const badResult = (text: string): Result => ({ kind: 'bad', text, at: Date.now() })

function ResultCard({ r }: { r: Result }) {
  return <div className={'scan-result ' + r.kind} role="status">{r.kind === 'ok' ? '✓ ' : r.kind === 'already' ? '• ' : '✕ '}{r.text}{r.under && <small>{r.under}</small>}</div>
}

const isToday = (e: CalEvent, now = new Date()) => { const day = (d: Date) => fmt('en-CA', { timeZone: e.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); return day(e.start) === day(now) }
const signedUp = (e: CalEvent, ask: DoorAsk) => `${isToday(e) ? 'Signed up for today' : 'Signed up'} · ${ask.from.ticket_title}`

/** A ticket of the parent event at this event's door (events/checkin-parent, -pass-count, -used-up; EV-118): who, which ticket it
 *  is, and the question. Nothing is recorded before the yes. */
function DoorSheet({ e, code, ask: first, onIn, onClose }: { e: CalEvent; code: string; ask: DoorAsk; onIn: (x: { person: Attendee; already: boolean; signedUp: boolean }) => void; onClose: () => void }) {
  const [ask, setAsk] = useState(first)
  const [error, setError] = useState('')
  const id = useRef('door-' + crypto.randomUUID()) // this yes's own, kept for a second try
  const at = useRef(Date.now() / 1000)
  const { person, from, usedUp } = ask
  const name = person.name || displayName(person.pubkey)
  const part = (d: Date, o: Intl.DateTimeFormatOptions) => fmt(undefined, { ...o, timeZone: e.tz }).format(d)
  const day = (d: Date, month = false) => (month ? part(d, { weekday: 'short', day: 'numeric', month: 'short' }) : `${part(d, { weekday: 'short' })} ${part(d, { day: 'numeric' })}`)
  const used = from.used ?? 0, limit = from.limit
  const parent = from.event_link ? eventByLink(from.event_link).e : undefined
  const dates = parent && fmt(undefined, { day: 'numeric', month: 'short', timeZone: parent.tz }).formatRange(parent.start, parent.end && +parent.end > +parent.start ? new Date(+parent.end - 1) : parent.start)
  const days = (from.days ?? []).map((d) => new Date(d.start ?? '')).filter((d) => !isNaN(+d)).sort((a, b) => +a - +b)
  const here = limit && isToday(e) ? 'today' : `${e.title} on ${day(e.start, true)}`
  return (
    <Sheet title="Another event’s ticket" hideTitle onClose={onClose}>
      <div className="door-ask">
        <div className="door-who"><Avatar pubkey={person.pubkey} size={52} /><span><b>{name}</b><small>Ticket scanned {fmtTime(at.current)}</small></span></div>
        <div className="door-ticket"><TicketIcon /><span><b>{from.ticket_title}{from.test && <span className="door-test">Test ticket</span>}</b><small>{[from.event_title, limit ? `${used} of ${limit} days used` : dates].filter(Boolean).join(' · ')}</small></span></div>
        {!!limit && (days.length > 0 || !usedUp) && (
          <ul className="door-days" aria-label="Days of this pass">
            {days.map((d) => <li key={+d} className="used"><CheckIcon />{day(d)}<span className="sr-only"> used</span></li>)}
            {!usedUp && <li>{day(e.start)}</li>}
          </ul>
        )}
        {usedUp
          ? <p className="door-note"><CloseIcon />{limit ? `${limit === 1 ? 'The day is' : `All ${limit} days are`} used. Ask them for another ticket.` : ask.message}</p>
          : <p className="door-note"><ClockIcon />Not signed up for {here} yet.{limit && used === limit - 1 ? ' This uses the last day.' : ''}</p>}
        {ask.full && !usedUp && <p className="door-note"><CloseIcon />No places left. You can still let them in.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {!usedUp && <Btn className="btn" onClick={async () => {
          setError('')
          try { onIn(await signUpAtDoor(e, code, id.current)) } catch (x) { if (x instanceof DoorAsks) setAsk(x.ask); else setError(errorOf(x)) }
        }}>Sign up and check in</Btn>}
        <button type="button" className="btn ghost" onClick={onClose}>{usedUp ? 'Close' : 'Cancel'}</button>
      </div>
    </Sheet>
  )
}

/** A ticket's QR opened by someone who may check in: who it is, their ticket and whether they are
 *  in, and a "Check in" button (a link can be opened by accident or by a link preview: nothing
 *  happens by itself). Then the green state, with Undo. */
export function TicketCard({ e, code, holders, titles, onDone }: { e: CalEvent; code: string; holders: Map<string, string>; titles: Map<string, string>; onDone: () => void }) {
  const [person, setPerson] = useState<Attendee | null>(null)
  const [state, setState] = useState<'looking' | 'out' | 'in' | 'just' | 'bad'>('looking')
  const [error, setError] = useState('')
  const [ask, setAsk] = useState<DoorAsk | null>(null)
  const [pass, setPass] = useState('') // signed up at the door, with this ticket of the parent event
  useEffect(() => {
    let gone = false
    checkIn(e, { code }, false, holders, true).then(
      (x) => { if (!gone) { setPerson(x.person); setState(x.person.checked_in ? 'in' : 'out') } },
      (x) => { if (!gone) { if (x instanceof DoorAsks) { setAsk(x.ask); return } setError(errorOf(x)); setState('bad') } })
    return () => { gone = true }
  }, [code])
  const name = person ? person.name || displayName(person.pubkey) : ''
  const ticket = pass || (person ? person.ticket_title || titles.get(person.ticket) || '' : '')
  if (ask) return <DoorSheet e={e} code={code} ask={ask} onClose={onDone} onIn={(x) => { setAsk(null); setPerson(x.person); setPass(x.signedUp ? signedUp(e, ask) : ''); setState(x.already ? 'in' : 'just') }} />
  const kind = state === 'just' ? 'ok' : state === 'in' ? 'already' : state === 'bad' ? 'bad' : ''
  const line = state === 'looking' ? 'Checking the ticket…'
    : state === 'bad' ? error
    : [name, ticket, state === 'just' ? 'checked in' : state === 'in' ? (person?.checked_in ? `already checked in at ${fmtTime(person.checked_in)}` : 'already checked in') : 'not checked in yet'].filter(Boolean).join(' · ')
  return (
    <div className={'ticket-check card ' + kind} role="status">
      {person && <Avatar pubkey={person.pubkey} size={32} />}
      {person && state !== 'bad'
        ? <div className="t two"><b>{name}</b><small>{[ticket, line.split(' · ').at(-1)].filter(Boolean).join(' · ')}</small></div>
        : <div className="t">{line}</div>}
      <div className="row" style={{ gap: 8 }}>
        {person && state === 'out' && <Btn className="btn small" onClick={async () => {
          try { const x = await checkIn(e, { pubkey: person.pubkey }, false, holders); setPerson({ ...person, checked_in: x.person.checked_in }); setState(x.already ? 'in' : 'just') } catch (y) { setError(errorOf(y)); setState('bad') }
        }}>Check in</Btn>}
        {person && state === 'just' && <Btn className="btn small ghost" onClick={async () => {
          try { await checkIn(e, { pubkey: person.pubkey }, true, holders); setPerson({ ...person, checked_in: null }); setState('out') } catch (y) { setError(errorOf(y)); setState('bad') }
        }}>Undo</Btn>}
        <button className={'btn small' + (state === 'out' ? ' ghost' : '')} onClick={onDone}>{state === 'out' ? 'Not now' : 'OK'}</button>
      </div>
    </div>
  )
}

export function CheckInScreen({ e, holders, titles, onClose }: { e: CalEvent; holders: Map<string, string>; titles: Map<string, string>; onClose: () => void }) {
  useVersion()
  useWakeLock()
  const [list, setList] = useState<Attendee[] | null>(keptNow<Attendee[]>('attendees:' + e.d) ?? null)
  const [loadError, setLoadError] = useState('')
  const [local, setLocal] = useState<Map<string, number | null>>(new Map()) // answers from my own check-ins
  const [q, setQ] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [confirm, setConfirm] = useState('')
  const [camera, setCamera] = useState<'starting' | 'on' | 'off'>('starting')
  const video = useRef<HTMLVideoElement>(null)
  const last = useRef<{ code: string; at: number }>({ code: '', at: 0 })
  const [ask, setAsk] = useState<{ code: string; ask: DoorAsk } | null>(null)
  const asking = useRef(false) // the scanner waits while the sheet asks
  asking.current = !!ask
  const answered = () => { last.current.at = Date.now(); setAsk(null) } // still in front of the camera: not asked again at once

  // UI-72: the door's list is kept on the device: it opens at once, and offline it still shows
  // who has a ticket (checking in still needs the belfry)
  const load = () => new Promise<void>((done) => { keptThenFresh('attendees:' + e.d, () => attendees(e, holders, titles).then((x) => x.people), (p) => { setList(p); setLoadError(''); done() }, (x, kept) => { if (!kept) setLoadError(errorOf(x)); done() }) })
  useEffect(() => { void load() }, [e.d])
  useEffect(() => {
    const k = (x: KeyboardEvent) => { if (x.key === 'Escape' && !x.defaultPrevented && !document.querySelector('.door-ask')) onClose() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onClose])
  useEffect(() => { if (!result) return; const t = setTimeout(() => setResult(null), result.under ? 3500 : 2000); return () => clearTimeout(t) }, [result])

  const took = (x: { person: Attendee; already: boolean }) => {
    setLocal((m) => new Map(m).set(x.person.pubkey, x.person.checked_in))
    setList((l) => (l && !l.some((p) => p.pubkey === x.person.pubkey) ? [...l, x.person] : l))
  }
  // the camera: every 250 ms a frame is read; a ticket's URL checks in at once
  useEffect(() => {
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (stopped) return
        const v = video.current
        if (!v) return
        v.srcObject = stream
        await v.play().catch(() => undefined)
        setCamera('on')
        const { qrReader } = await import('../core/scan')
        const read = await qrReader(v)
        const tick = async () => {
          if (stopped) return
          if (asking.current) { timer = setTimeout(tick, 250); return }
          const text = await read()
          const code = text ? codeFromScan(text) : undefined
          const now = Date.now()
          if (text && !(code === last.current.code && now - last.current.at < 3000) && !(text === last.current.code && now - last.current.at < 3000)) {
            last.current = { code: code ?? text, at: now }
            try { navigator.vibrate?.(60) } catch { /* no vibration */ }
            if (!code) setResult(badResult(CHECK_ERRORS.no_ticket))
            else {
              try { const x = await checkIn(e, { code }, false, holders); took(x); setResult(resultOf(x)) } catch (y) {
                if (stopped) return
                if (y instanceof DoorAsks) { asking.current = true; setResult(null); setAsk({ code, ask: y.ask }) } else setResult(badResult(errorOf(y)))
              }
            }
          }
          timer = setTimeout(tick, 250)
        }
        void tick()
      } catch { if (!stopped) setCamera('off') }
    })()
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [e.d])

  const stateOf = (p: Attendee): number | null => {
    const live = checkedLive(e.groupId, p.pubkey)
    if (local.has(p.pubkey)) {
      const mine = local.get(p.pubkey) ?? null
      return live !== undefined && (live ?? 0) > (mine ?? 0) ? live : mine
    }
    return live !== undefined ? live : p.checked_in
  }
  const shown = (list ?? []).filter((p) => !q.trim() || (p.name || displayName(p.pubkey)).toLowerCase().includes(q.trim().toLowerCase()))
  const total = list?.length ?? 0
  const inside = (list ?? []).filter((p) => stateOf(p)).length
  return (
    <div className="checkin-screen" role="dialog" aria-modal="true" aria-label="Check people in">
      <div className="topbar">
        <button className="icon-btn" aria-label="Close" onClick={onClose}>‹</button>
        <h1>Check people in<small>{e.title}</small></h1>
      </div>
      <div className={'scan-box ' + camera}>
        <video ref={video} muted playsInline aria-label="Camera" />
        {camera === 'starting' && <p className="scan-note">Starting the camera…</p>}
        {camera === 'off' && <p className="scan-note">The camera isn’t available. Pick people from the list.</p>}
        {camera === 'on' && !result && <span className="scan-frame" aria-hidden="true" />}
        {result && <ResultCard r={result} />}
      </div>
      <div className="checkin-count"><b>{inside} of {total}</b> checked in</div>
      <div className="pad-x"><input className="input" type="search" placeholder="Search people" aria-label="Search people" value={q} onChange={(x) => setQ(x.target.value)} /></div>
      <div className="scroll checkin-list">
        {!list && <div className="empty">{loadError || 'Loading…'}</div>}
        {list && !total && <div className="empty">Nobody has a ticket yet.</div>}
        {shown.map((p) => {
          const at = stateOf(p)
          const name = p.name || displayName(p.pubkey)
          if (confirm === p.pubkey)
            return (
              <div key={p.pubkey} className="checkin-row confirm">
                <span className="t"><b>Undo check-in?</b><small>{name}</small></span>
                <Btn className="btn small danger" onClick={async () => { try { took(await checkIn(e, { pubkey: p.pubkey }, true, holders)); setConfirm('') } catch (y) { setResult(badResult(errorOf(y))); setConfirm('') } }}>Undo</Btn>
                <button className="btn small ghost" onClick={() => setConfirm('')}>Keep</button>
              </div>
            )
          return (
            <Btn key={p.pubkey} className={'checkin-row' + (at ? ' in' : '')} aria-pressed={!!at}
              onClick={async () => {
                if (at) { setConfirm(p.pubkey); return }
                try { const x = await checkIn(e, { pubkey: p.pubkey }, false, holders); took(x); setResult(resultOf(x)) } catch (y) { setResult(badResult(errorOf(y))) }
              }}>
              <Avatar pubkey={p.pubkey} size={36} />
              <span className="t"><b>{name}</b><small>{[p.ticket_title, p.rsvp === 'tentative' ? 'Maybe' : p.rsvp === 'declined' ? 'Can’t go' : '', at ? `in at ${fmtTime(at)}` : ''].filter(Boolean).join(' · ')}</small></span>
              <span className={'check-mark' + (at ? ' on' : '')} aria-hidden="true">{at ? '✓' : ''}</span>
            </Btn>
          )
        })}
      </div>
      {ask && <DoorSheet key={ask.code} e={e} code={ask.code} ask={ask.ask} onClose={answered} onIn={(x) => {
        took(x); answered()
        setResult(x.signedUp ? { kind: 'ok', text: `${x.person.name || displayName(x.person.pubkey)} · checked in`, under: signedUp(e, ask.ask), at: Date.now() } : resultOf(x))
      }} />}
    </div>
  )
}
