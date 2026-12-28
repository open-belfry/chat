// The app for all of a person's communities (server docs/multi-app.md; UI-117; boards multi/*). Each community is today's chat in
// a frame of its own (scope.ts) that stays loaded; this draws what they say mixed, in one list per tab, and shows a community's
// frame for what was opened, or whole when that one is chosen in the title.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { CalendarIcon, ChevronDownIcon, ChevronRightIcon, DocIcon, GlobeIcon, HomeIcon, InfoIcon, MessageIcon, NoteIcon, PeopleIcon, PlusIcon, TodoIcon, TownIcon } from '../ui/icons'
import { apart, cleanFeed, HOME, DEMO, find, forget, hue, KEY, load, loadPick, mix, parseAddress, save, savePick, type Community, type Found, type Mixed } from './places'
import { SaidRow } from './Said'
import { useTownSeen } from './seen'
import { keepFeed, loadFeeds, overKept } from './kept'
import { NewMessage } from './NewMessage'
import { MORE_EMOJIS } from '../ui/emojis'
import { prefixOf } from '../core/scope'
import { Form } from '../ui/form'
import { hasWords, PullSearch } from '../ui/PullSearch'
import { TABS, type Asked, type Face, type Feed, type Join, type Tab, type Told } from './wire'

const NAMES: Record<Tab, string> = { home: 'Today', calendar: 'Calendar', members: 'Contacts', dm: 'Messages', town: 'Town' }
const ICONS: Record<Tab, ReactNode> = { home: <HomeIcon />, calendar: <CalendarIcon />, members: <PeopleIcon />, dm: <MessageIcon />, town: <TownIcon /> }
/** (React 18 doesn't know the attribute as a switch) */
const quiet = (on: boolean) => (on ? { inert: '' } : {}) as Record<string, string>
const wideNow = () => matchMedia('(min-width: 900px)').matches

/** A community's mark: its logo, else its first letter on its colour. */
function Mark({ c, size = 24 }: { c: Community; size?: number }) {
  const [bad, setBad] = useState(false)
  if (c.logo && !bad) return <img className="cmark" src={c.logo} alt="" style={{ width: size, height: size }} referrerPolicy="no-referrer" onError={() => setBad(true)} />
  return <span className="cmark" aria-hidden="true" style={{ width: size, height: size, fontSize: size * .5, background: c.primary ?? hue(c.domain) }}>{(c.name[0] ?? '?').toUpperCase()}</span>
}
const DRAWN = { group: <PeopleIcon />, people: <PeopleIcon />, todo: <TodoIcon />, doc: <DocIcon />, note: <NoteIcon /> }
function FaceOf({ f, size = 36 }: { f?: Face; size?: number }) {
  if (!f) return null
  if (f.pic) return <img className="lr-pic" src={f.pic} alt="" loading="lazy" referrerPolicy="no-referrer" style={size === 36 ? undefined : { width: size, height: size }} />
  if (f.icon) return <span className="lr-shape">{DRAWN[f.icon]}</span>
  return <span className="avatar" style={{ background: f.color, width: size, height: size, fontSize: Math.round(size * .42) }}>{(f.name[0] ?? '?').toUpperCase()}</span>
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
function listTime(at: number): string {
  const d = new Date(at * 1000), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1)
  if (sameDay(d, now)) return time(d)
  if (sameDay(d, y)) return 'Yesterday'
  if (+now - +d < 6 * 864e5) return d.toLocaleDateString('en-GB', { weekday: 'short' })
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}
function dayName(at: number): string {
  const d = new Date(at * 1000), now = new Date(), t = new Date(now); t.setDate(now.getDate() + 1)
  if (+d < +now && !sameDay(d, now)) return 'On now'
  const day = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  return sameDay(d, now) ? `Today, ${day}` : sameDay(d, t) ? `Tomorrow, ${day}` : day
}

const N = ({ n }: { n: number }) => (n > 0 ? <i className="pm-n" aria-label={`${n} waiting`}>{n > 99 ? '99+' : n}</i> : null)

function Line({ r, on, open, name, more }: { r: Mixed; on: boolean; open: (r: Mixed) => void; name: boolean; /** a › at its end */ more?: boolean }) {
  // nothing to say at the end of the row: the words take its room (Xavier, 28 Dec)
  const when = r.at !== undefined && r.part !== 'today' && !r.allDay ? listTime(r.at) : ''
  return (
    <button type="button" className={'chan dm-row list-row' + (r.n ? ' unread' : '') + (on ? ' sel' : '')} aria-current={on ? 'page' : undefined} onClick={() => open(r)}>
      {r.face && <span className="lr-face"><FaceOf f={r.face} /></span>}
      <span className="t"><b><span className="lr-name">{r.title}</span></b>{r.line && <small>{r.line}</small>}{name && <small className="of"><Mark c={r.of} size={14} />{r.of.name}</small>}</span>
      {(when || !!r.n) && <span className="dm-meta">{when && <time>{when}</time>}<N n={r.n ?? 0} /></span>}
      {more && <ChevronRightIcon />}
    </button>
  )
}

/** The globe (UI-122), brought after the screen is there: its room is kept, nothing waits for it. */
function Globe() {
  const [svg, setSvg] = useState('')
  useEffect(() => { let on = true; void import('./globe.svg').then((m) => { if (on) setSvg(m.default) }, () => { /* the screen does without */ }); return () => { on = false } }, [])
  return <span className="mu-lens" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
}

/** Typed or pasted: which community that is (boards multi/start*, add-find). Whom one trusts stands above Continue from the start. */
function Finder({ have, onChoose, first }: { have: Community[]; onChoose: (c: Community, to: string) => void; first?: boolean }) {
  const [q, setQ] = useState('')
  const [got, setGot] = useState<{ q: string; to: string; mail: boolean; f: Found } | null>(null)
  const [unread, setUnread] = useState(false) // Continue on what is no address
  const box = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null), button = useRef<HTMLButtonElement>(null), said = useRef<HTMLDivElement>(null)
  const p = parseAddress(q), shows = got && got.q === q ? got : null, f = shows?.f
  const look = async () => ({ q, to: p!.to, mail: !!p!.mail, f: await find(p!.domain) })
  useEffect(() => {
    if (!p) { setGot(null); return }
    let off = false
    const t = setTimeout(() => void look().then((g) => { if (!off) setGot(g) }), 350)
    return () => { off = true; clearTimeout(t) }
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  // the phone's keyboard: the field, the line and Continue stay above it (the page gets room to scroll, and scrolls)
  const bottom = () => { const v = window.visualViewport; return v ? v.offsetTop + v.height : innerHeight }
  useEffect(() => {
    const v = window.visualViewport
    const fit = () => {
      const page = box.current?.closest<HTMLElement>('.mu-start, .scroll'), b = button.current
      if (!page || !b) return
      const under = Math.max(0, page.getBoundingClientRect().bottom - bottom()), up = document.activeElement === field.current && under > 80
      page.classList.toggle('kb', up)
      box.current!.style.paddingBottom = up ? `${under}px` : ''
      if (up) page.scrollTop += Math.max(0, b.getBoundingClientRect().bottom + 12 - bottom())
    }
    v?.addEventListener('resize', fit)
    return () => v?.removeEventListener('resize', fit)
  }, [])
  const onward = async () => {
    if (p) {
      const g = f?.ok ? shows! : await look() // (what was no answer is asked again)
      if (g.f.ok && g.f.accepts) return onChoose(g.f.c, g.to)
      setGot(g)
    } else setUnread(true)
    // the answer stands under the button: under the keyboard the keyboard goes, else one types on
    setTimeout(() => { const s = said.current; if (!s) return; if (s.getBoundingClientRect().bottom <= bottom()) field.current?.focus(); else { field.current?.blur(); s.scrollIntoView({ block: 'nearest' }) } }, 50)
  }
  return <div ref={box}><Form className="mu-find" enterAnywhere noValidate onSubmit={onward}>{(busy) => <>
    <p className="hint">Type your community’s address, or your own address there (name@yourcommunity.org). Or paste the invitation link you were sent.</p>
    <input ref={field} className="input" type="text" inputMode="email" enterKeyHint="go" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus aria-label="Address or invitation link" placeholder="Address or invitation link" value={q} onChange={(e) => { setQ(e.target.value); setUnread(false) }} />
    <p className="trust-line"><InfoIcon />This app is run by {HOME} and keeps your sign-ins to all your communities in this browser.</p>
    <button ref={button} className="btn">{busy ? 'Looking…' : 'Continue'}</button>
  </>}</Form>
    <div ref={said} className="mu-said" aria-live="polite">
      {unread && <p className="error">This can’t be read as an address. Type one like yourcommunity.org, or paste the whole invitation link.</p>}
      {f?.ok && f.accepts && <button type="button" className="found" onClick={() => onChoose(f.c, shows!.to)}><Mark c={f.c} size={36} /><span className="t"><b>{f.c.name}</b><small>{shows!.to.startsWith('join/') ? 'Invitation' : f.c.domain}</small></span>{have.some((c) => c.domain === f.c.domain && c.in) && <small>Joined</small>}</button>}
      {f?.ok && !f.accepts && <div className="refused"><Mark c={f.c} size={56} /><h2>{f.c.name}</h2><p className="hint">{f.c.domain}</p><p>{f.c.name} doesn’t accept this app yet.</p><a className="btn" href={`https://chat.${f.c.domain}/${shows!.to}`} rel="noopener">Open its own chat</a></div>}
      {f && !f.ok && (f.why === 'offline' ? <p className="error">You’re offline. Try again when you’re connected.</p>
        : shows!.mail ? <><p className="error">No community answers at this e-mail address.</p><p className="hint">Type your community’s address instead, or ask a member for an invitation link.</p></>
        : <><p className="error">No community answers at this address.</p><p className="hint">Check the spelling, or ask a member for an invitation link.</p></>)}
      {!q.trim() && !unread && first && <p className="hint">You can add more communities later.</p>}
    </div>
  </div>
}

const offWords = (c: Community) => `${c.name} no longer accepts this app. Its own chat goes on as before: chat.${c.domain}`
type Opened = { domain: string; to: string }
export function MultiShell() {
  const [stored, setList] = useState<Community[]>(load), list = useMemo(() => apart(stored), [stored])
  const [feeds, setFeeds] = useState<Map<string, Feed>>(() => loadFeeds(stored.map((c) => c.domain))) // as they were: on show at once
  const held = useRef(new Map<string, Set<Tab>>([...feeds.keys()].map((d) => [d, new Set(TABS)]))), latest = useRef(feeds); latest.current = feeds
  const [tab, setTab] = useState<Tab>('home')
  const [pick, setPick] = useState<Partial<Record<Tab, string>>>(loadPick)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [adding, setAdding] = useState(false)
  const [about, setAbout] = useState('') // a community's own page, from Add a community
  const [going, setGoing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [leaving, setLeaving] = useState<{ waits: string[]; only: boolean } | null>(null)
  const leftOf = useRef<((told: boolean) => void) | null>(null) // signed out there: it can be taken off
  const [joining, setJoining] = useState('') // the community somebody is signing in to
  const [menu, setMenu] = useState<{ x: number; y: number; making?: boolean } | null>(null)
  const [aud, setAud] = useState<'all' | 'direct' | 'groups' | 'agents'>('all')
  const [below, setBelow] = useState(false) // something is open over the chosen community's place (a phone hides its bar)
  const [typing, setTyping] = useState(false)
  const [wide, setWide] = useState(wideNow)
  const had = useRef(list); had.current = list
  const frames = useRef(new Map<string, HTMLIFrameElement>()), waiting = useRef(new Map<string, Asked[]>()), ready = useRef(new Set<string>())
  useEffect(() => { const m = matchMedia('(min-width: 900px)'), f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])

  const change = (f: (l: Community[]) => Community[]) => setList((l) => { const n = f(l); if (n !== l) save(n); return n })
  // a link pasted for a community where nobody is signed in: its page starts with it in its address, as chat.<domain> does
  const [starts, setStarts] = useState<Map<string, { to: string; n: number }>>(new Map())
  const lastAt = useRef(new Map<string, string>()), invited = useRef(new Set<string>())
  const say = useCallback((domain: string, m: Asked) => {
    if (m.t === 'show') m = { ...m, beside: wideNow(), as: had.current.find((c) => c.domain === domain)?.name }
    const w = frames.current.get(domain)?.contentWindow
    if (w && ready.current.has(domain)) w.postMessage(m, location.origin)
    else {
      const w = waiting.current.get(domain) ?? [], was = w.find((x) => x.t === 'show')
      if (m.t === 'show' && m.to === undefined && was?.t === 'show' && was.to !== undefined && m.mode !== 'away') m = { ...m, to: was.to, push: was.push } // (shown again before it was up: still that thing)
      waiting.current.set(domain, [...w.filter((x) => m.t !== 'show' || x.t !== 'show'), m]) // (two to-dos ticked before it is up: both)
    }
  }, [])

  // a question to one community's page, and its answer (null: none in time). Only that page can answer it
  const asks = useRef(new Map<string, { domain: string; done: (m: Told & { t: 'answer' }) => void }>())
  const ask = useCallback((domain: string, m: { t: 'who'; a: string } | { t: 'group'; name: string; join: Join; people: string[] }, ms = 15_000) => new Promise<Told & { t: 'answer' } | null>((r) => {
    const n = crypto.randomUUID(), t = setTimeout(() => { asks.current.delete(n); r(null) }, ms)
    asks.current.set(n, { domain, done: (x) => { clearTimeout(t); asks.current.delete(n); r(x) } })
    say(domain, { ...m, n })
  }), [say])
  /** C accepts the app again: its page starts anew, and what was said about it is no longer true. */
  const again = (c: Community) => { ready.current.delete(c.domain); setStarts((o) => new Map(o).set(c.domain, { to: '', n: (o.get(c.domain)?.n ?? 0) + 1 })); setNotes((l) => l.filter((t) => t !== offWords(c))) }
  // another tab of the app took a community off: its page goes here too, and what that one wrote meanwhile
  useEffect(() => {
    const f = (e: StorageEvent) => { if (e.key !== KEY) return; const l = load(), gone = had.current.filter((c) => !l.some((x) => x.domain === c.domain)); for (const c of l) if (c.off && c.in && had.current.some((x) => x.domain === c.domain && !x.off)) note(offWords(c)); for (const c of l) if (!c.off && had.current.some((x) => x.domain === c.domain && x.off)) again(c); /* every open tab says it: somebody may be writing there */ setList(l); for (const c of gone) setTimeout(() => forget(c.domain), 300) }
    addEventListener('storage', f)
    return () => removeEventListener('storage', f)
  }, [])
  const takeOff = (c: Community) => { change((l) => l.filter((x) => x.domain !== c.domain)); setFeeds((o) => { const n = new Map(o); n.delete(c.domain); return n }); ready.current.delete(c.domain); waiting.current.delete(c.domain); setTimeout(() => forget(c.domain), 300) }
  const [ticked, setTicked] = useState<Set<string>>(new Set()) // to-dos ticked here, on their way
  const tick = (r: Mixed) => { setTicked((o) => new Set(o).add(r.of.domain + r.id)); say(r.of.domain, { t: 'done', id: r.id }) }
  // written from All: that community's own place, for this once; the tab's choice stays
  const [once, setOnce] = useState('')
  const inside = useMemo(() => list.filter((c) => c.in && !c.off), [list])
  const [notes, setNotes] = useState<string[]>([]) // said once, until OK
  const note = (t: string) => setNotes((l) => [...l.filter((x) => x !== t), t].slice(-3))
  const turnedOff = (domain: string) => change((l) => { const c = l.find((x) => x.domain === domain); if (!c || c.off) return l; if (c.in || c.kept) note(offWords(c)); return l.map((x) => (x === c ? { ...x, off: true } : x)) })
  // does each still accept this app? Asked at the start and when one comes back to it after a while. belfry.json without its word only
  // makes the community's page ask the belfry itself (frame.ts 'look'), and is read again a minute later; it closes nothing
  useEffect(() => {
    let at = 0, soon = 0
    const ask = () => { if (document.hidden || Date.now() - at < 60e3) return; at = Date.now(); for (const c of had.current) void find(c.domain).then((f) => { if (!f.ok || f.c.domain !== c.domain) return; if (!f.accepts) { if (!had.current.find((x) => x.domain === c.domain)?.off) { say(c.domain, { t: 'look' }); clearTimeout(soon); soon = window.setTimeout(ask, 61e3) } } else change((l) => { const x = l.find((y) => y.domain === c.domain); if (!x?.off) return l; again(x); return l.map((y) => (y === x ? { ...y, off: false } : y)) }) }) }
    const t = setTimeout(ask, 1500), every = setInterval(ask, 5 * 60e3)
    document.addEventListener('visibilitychange', ask)
    return () => { clearTimeout(t); clearTimeout(soon); clearInterval(every); document.removeEventListener('visibilitychange', ask) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const one = inside.find((c) => c.domain === (once || pick[tab])) // the community chosen in this tab
  const shown = joining || (adding || about ? '' : one ? one.domain : opened?.domain ?? '')
  const now = useRef({ joining, one, opened, tab }); now.current = { joining, one, opened, tab }

  // kept for the next start: a moment after the last change, and when the app goes away
  const toKeep = useRef(new Map<string, Feed>())
  const keepNow = useCallback(() => { for (const [d, f] of toKeep.current) if (had.current.some((c) => c.domain === d)) keepFeed(d, f); toKeep.current.clear() }, [])
  const keepSoon = (d: string, f: Feed) => { toKeep.current.set(d, f); if (!f.signedIn) { keepNow(); return } clearTimeout(keepAt.current); keepAt.current = window.setTimeout(keepNow, 1500) }, keepAt = useRef(0)
  useEffect(() => { const f = () => { if (document.hidden) keepNow() }; document.addEventListener('visibilitychange', f); addEventListener('pagehide', keepNow); return () => { document.removeEventListener('visibilitychange', f); removeEventListener('pagehide', keepNow) } }, [keepNow])
  // the communities' pages start after the lists are on the screen, one after the other: each is a whole chat, and all at once they held up the first tap
  const [up, setUp] = useState(0), [hello, setHello] = useState(0)
  useEffect(() => {
    if (up >= list.length) return
    if (!up) { let t = 0; const f = requestAnimationFrame(() => { t = window.setTimeout(() => setUp(1), 0) }); return () => { cancelAnimationFrame(f); clearTimeout(t) } }
    const t = setTimeout(() => setUp((n) => n + 1), ready.current.has(list[up - 1].domain) ? 0 : 1500)
    return () => clearTimeout(t)
  }, [up, hello, list.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // what the pages tell
  useEffect(() => {
    const hear = (e: MessageEvent<Told>) => {
      if (e.origin !== location.origin || !e.data || typeof e.data !== 'object') return
      const domain = [...frames.current].find(([, f]) => f.contentWindow === e.source)?.[0]
      if (!domain) return
      const m: Told = e.data.t === 'feed' ? { t: 'feed', feed: cleanFeed(e.data.feed) } : e.data, s = now.current, front = s.joining || s.one?.domain || s.opened?.domain
      if (m.t === 'hello') {
        if (ready.current.has(domain)) held.current.get(domain)?.clear() // (its page started again: maybe as somebody else)
        ready.current.add(domain); setHello((n) => n + 1)
        const w = waiting.current.get(domain) ?? []
        waiting.current.delete(domain)
        if (!w.some((x) => x.t === 'show')) w.unshift(domain !== front ? { t: 'show', mode: 'away' } : s.one ? { t: 'show', mode: 'whole', to: s.tab } : s.joining ? { t: 'show', mode: 'whole' } : { t: 'show', mode: 'part', to: s.opened!.to })
        for (const x of w) (e.source as Window).postMessage(x.t === 'show' ? { ...x, beside: wideNow(), as: had.current.find((c) => c.domain === domain)?.name } : x, location.origin)
        return
      }
      if (m.t === 'feed') {
        const next = overKept(latest.current.get(domain), m.feed, held.current.get(domain) ?? new Set())
        latest.current = new Map(latest.current).set(domain, next); setFeeds(latest.current); keepSoon(domain, next)
        change((l) => { const c = l.find((x) => x.domain === domain); return !c || (c.in === m.feed.signedIn && !!c.kept === !!m.feed.kept && c.name === m.feed.name && c.logo === m.feed.logo && (!m.feed.primary || c.primary === m.feed.primary)) ? l : l.map((x) => (x === c ? { ...x, in: m.feed.signedIn, kept: m.feed.kept, name: m.feed.name || x.name, logo: m.feed.logo ?? x.logo, primary: m.feed.primary ?? x.primary } : x)) })
        if (m.feed.signedIn && s.joining === domain) {
          setJoining(''); setAdding(false)
          const to = invited.current.has(domain) ? lastAt.current.get(domain) : '' // an invitation: the channel it was for
          invited.current.delete(domain)
          setOpened(to ? { domain, to } : null)
        }
        if (!m.feed.signedIn && s.opened?.domain === domain) setOpened(null)
        return
      }
      if (m.t === 'answer') { const q = asks.current.get(String(m.n)); if (q?.domain === domain) q.done(m); return }
      if (m.t === 'leaving') { setLeaving({ waits: (Array.isArray(m.waits) ? m.waits : []).slice(0, 500).map((x) => String(x).slice(0, 80)), only: m.only === true }); return }
      if (m.t === 'off') { turnedOff(domain); if (s.opened?.domain === domain) setOpened(null); return }
      if (m.t === 'left') { leftOf.current?.(m.told !== false); return }
      if (m.t === 'at') lastAt.current.set(domain, m.root ? '' : String(m.to))
      if (m.t === 'undone') { setTicked((o) => { const n = new Set(o); n.delete(domain + m.id); return n }); return }
      if (domain !== front) return
      if (m.t === 'close') setOpened(null)
      else if (m.t === 'choose') { const f = frames.current.get(domain)!.getBoundingClientRect(); setMenu({ x: f.left + m.x, y: f.top + m.y }) }
      else if (m.t === 'typing') setTyping(m.on)
      else if (m.t === 'at') { setBelow(!m.root); if (s.opened && !s.one) { if (m.root) setOpened(null); else setOpened({ domain, to: m.to }) } }
    }
    addEventListener('message', hear)
    return () => removeEventListener('message', hear)
  }, [])

  // each page is told how it is on show
  useEffect(() => { for (const c of list) say(c.domain, c.domain !== shown ? { t: 'show', mode: 'away' } : one || joining ? { t: 'show', mode: 'whole', ...(one ? { to: tab } : {}) } : { t: 'show', mode: 'part' }) }, [shown, one?.domain, joining, tab, list.map((c) => c.name).join(), wide]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setBelow(false) }, [tab, one?.domain])

  const open = (r: Mixed) => { setOpened({ domain: r.of.domain, to: r.to }); say(r.of.domain, { t: 'show', mode: 'part', to: r.to, push: true }) }
  const goTab = (t: Tab) => { setTab(t); setMany(PAGE); setAbout(''); setOnce(''); setOpened(null); setMenu(null); setAdding(false) }
  const choose = (d: string) => { setOnce(''); setPick((p) => { const n = { ...p, [tab]: d }; savePick(n); return n }); setOpened(null); setMenu(null); setAdding(false) }
  const start = (c: Community, to: string) => {
    const have = list.find((x) => x.domain === c.domain)
    if (have?.in && to.startsWith('login/')) to = '' // (signed in there already: that community, nothing to open)
    if (have?.off) change((l) => l.map((x) => (x.domain === c.domain ? { ...x, off: false } : x))) // (found just now: it accepts it again)
    if (!have) { change((l) => [...l, { ...c, in: false }]); try { localStorage.setItem(prefixOf(c.domain) + 'belfry-community-name', c.name) } catch { /* private mode */ } } // (its page says it from its first moment)
    if (have?.in) { setAdding(false); if (to) { setPick((p) => ({ ...p, [tab]: '' })); setOpened({ domain: c.domain, to }); say(c.domain, { t: 'show', mode: 'part', to, push: true }) } else choose(c.domain); return }
    setJoining(c.domain)
    if (/^(join|g)\//.test(to)) invited.current.add(c.domain)
    if (to) { ready.current.delete(c.domain); setStarts((o) => new Map(o).set(c.domain, { to, n: (o.get(c.domain)?.n ?? 0) + 1 })) }
  }
  const make = (d: string) => { const t = tab as 'dm' | 'calendar' | 'town'; setOpened(null); setMenu(null); setOnce(d); setTimeout(() => say(d, { t: 'make', what: t }), 350) }
  const sum = (t: Tab) => inside.reduce((n, c) => n + (feeds.get(c.domain)?.counts[t] ?? 0), 0)
  const dot = (t: Tab) => inside.some((c) => feeds.get(c.domain)?.dots[t])
  const badge = (t: Tab) => (sum(t) ? <N n={sum(t)} /> : dot(t) ? <i className="pm-dot" aria-label="something new" /> : null)

  const all = useMemo(() => mix(tab, inside, feeds), [tab, inside, feeds])
  // Contacts pulled down at its top: a search over everybody of every community (Xavier, 28 Dec), as in one community's own
  const [q, setQ] = useState(''), scroller = useRef<HTMLDivElement>(null)
  useEffect(() => { setQ('') }, [tab])
  // the first screens at once, more as one scrolls: six communities' Town were 360 rows for one tap (UI-108)
  const PAGE = 40, [many, setMany] = useState(PAGE)
  useEffect(() => { setMany(PAGE) }, [tab, aud, q])
  const asked = tab === 'members' ? q.trim() : ''
  const every = tab === 'dm' && aud !== 'all' ? all.filter((r) => r.kind === aud) : asked ? all.filter((r) => hasWords(r.title, asked)) : all
  const rows = tab !== 'home' && every.length > many ? every.slice(0, many) : every
  const [writing, setWriting] = useState(false) // New message
  const [picking, setPicking] = useState<{ r: Mixed; x: number; y: number } | null>(null) // an emoji for that message
  const react = (r: Mixed, emoji: string) => { setPicking(null); say(r.of.domain, { t: 'react', id: r.id, ch: r.said!.ch, emoji }) }
  const line = (r: Mixed) => r.said ? <SaidRow key={r.of.domain + r.id} r={r} face={<FaceOf f={r.face} />} small={r.said.replies?.faces.map((f, i) => <FaceOf key={i} f={f} size={18} />)} when={r.at === undefined ? '' : listTime(r.at)} on={wide && opened?.domain === r.of.domain && opened.to === r.to} open={(to) => open(to ? { ...r, to } : r)} react={(e) => react(r, e)} pick={(b) => setPicking({ r, x: b.left, y: b.bottom + 4 })} />
    : r.part === 'todo' ? <div key={r.of.domain + r.id} className={'mu-todo' + (ticked.has(r.of.domain + r.id) ? ' done' : '')}><button type="button" className="check claimed" aria-label={`Mark “${r.title}” as done`} disabled={ticked.has(r.of.domain + r.id)} onClick={() => tick(r)}>{ticked.has(r.of.domain + r.id) ? '✓' : ''}</button><Line r={{ ...r, face: undefined, line: `${r.of.name} · ${r.line}` }} name={false} more open={open} on={wide && opened?.domain === r.of.domain && opened.to === r.to} /></div> : r.part === 'act' ? <Line key={r.of.domain + r.id} r={{ ...r, line: `${r.line} · ${r.of.name}` }} name={false} open={open} on={wide && opened?.domain === r.of.domain && opened.to === r.to} /> : <Line key={r.of.domain + r.id} r={r} more={r.part === 'wait'} name={inside.length > 1} open={open} on={wide && opened?.domain === r.of.domain && opened.to === r.to} />
  // still loading: a community whose page hasn't told anything yet, or says that this tab's newest isn't all here. One that doesn't answer
  // in time is said so instead, and may still come
  const [whyOff, setWhyOff] = useState<{ x: number; y: number } | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => { const f = () => setOnline(navigator.onLine); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f) } }, [])
  const silent = inside.filter((c) => !feeds.has(c.domain)).map((c) => c.domain).join()
  const [late, setLate] = useState('')
  useEffect(() => { if (!silent) return; const t = setTimeout(() => setLate(silent), 30_000); return () => clearTimeout(t) }, [silent])
  const isLate = (c: Community) => !feeds.has(c.domain) && late.split(',').includes(c.domain)
  const loading = inside.some((c) => (feeds.has(c.domain) ? feeds.get(c.domain)!.still?.includes(tab) : !isLate(c))), gone = inside.filter((c) => isLate(c) || feeds.get(c.domain)?.away)
  const body = (): ReactNode => {
    // (nothing is only said to be nothing once every community has answered)
    if (loading && !rows.length) return <div className="empty">Loading…</div>
    if (asked && !rows.length && all.length) return <div className="empty">Nobody found for “{asked}”.</div>
    if (gone.length && !rows.length) return null
    const without = tab === 'members' ? inside.filter((c) => feeds.get(c.domain)?.noList) : []
    if (without.length && !rows.length) return <div className="empty">The contacts of {without.map((c) => c.name).join(', ')} can’t be loaded just now.</div>
    if (tab === 'home') {
      const parts = [['wait', 'Waiting for you'], ['todo', 'Your to-dos'], ['today', 'On today'], ['new', 'New for you'], ['act', 'Latest activity']] as const
      return rows.length ? parts.map(([k, name]) => { const l = rows.filter((r) => r.part === k).slice(0, k === 'act' ? 15 : undefined); return l.length ? <section key={k}><h3 className="pane-sec">{name}</h3>{l.map(line)}</section> : null }) : <div className="empty">Nothing is waiting for you.</div>
    }
    if (tab === 'calendar') {
      const days = new Map<string, Mixed[]>()
      for (const r of rows) { const d = dayName(r.at!); days.set(d, [...(days.get(d) ?? []), r]) }
      return rows.length ? [...days].map(([d, l]) => <section key={d}><h3 className="pane-sec">{d}</h3>{l.map((r) => line({ ...r, allDay: true }))}</section>) : <div className="empty">Nothing planned yet.</div>
    }
    return rows.length ? rows.map(line) : <div className="empty">{tab === 'dm' ? 'No conversations yet.' : tab === 'town' ? 'Nothing said here yet.' : 'Nobody here yet.'}</div>
  }

  // a phone: what a list opened slides in from the right, and out again; a community shown whole doesn't
  const lastOn = useRef({ domain: '', slid: false })
  const slides = !wide && !one && !joining && (!!opened || (!shown && lastOn.current.slid))
  useEffect(() => { if (shown) lastOn.current = { domain: shown, slid: !!opened && !one && !joining } })
  const first = !inside.length
  const pages = list.map((c, i) => {
    const on = c.domain === shown
    if (i >= up && !on && !frames.current.has(c.domain)) return null
    const st = starts.get(c.domain)
    return <iframe key={c.domain + '#' + (st?.n ?? 0)} title={c.name} className={'mu-frame' + (on ? ' on' : !shown && lastOn.current.domain === c.domain ? ' last' : '')} {...quiet(!on)} src={`/frame.html?in=${encodeURIComponent(c.domain)}${DEMO ? '&backend=demo' : ''}${st?.to ? '#/' + st.to : ''}`} ref={(el) => { if (el) frames.current.set(c.domain, el); else frames.current.delete(c.domain) }} />
  })
  const signedInAs = (c: Community) => { const n = feeds.get(c.domain)?.me?.name; return n ? `Signed in as ${n}` : 'Signed in' } // (a guest has no name yet)
  const joinC = list.find((c) => c.domain === joining), aboutC = list.find((c) => c.domain === about)
  // signing out may ask something first (messages not sent, "This is your only device"): on that community's own page, in sight
  const signOut = (c: Community) => { setAbout(''); setAdding(false); setOnce(''); setPick((p) => ({ ...p, [tab]: '' })); setOpened({ domain: c.domain, to: 'me' }); say(c.domain, { t: 'show', mode: 'part', to: 'me', push: true }); setTimeout(() => say(c.domain, { t: 'make', what: 'out' }), 600) }
  const remove = (c: Community) => {
    setGoing(true)
    const off = (told: boolean) => {
      if (!leftOf.current && (c.in || c.kept)) return
      leftOf.current = null
      if (!told && !c.off && c.in) note(`${c.name} could not be told. This browser is still in your list of devices there: remove it in its own chat.`)
      takeOff(c); setTimeout(() => { setGoing(false); setAsking(false); setAbout('') }, 400)
    }
    if (!c.in && !c.kept) return off(true)
    leftOf.current = off
    say(c.domain, { t: 'leave' }) // it ends its session with the community itself
    setTimeout(() => off(false), 12_000) // no answer: it goes all the same
  }
  const cancel = () => { // nothing was signed in: what the page made meanwhile goes, unless a request waits there
    setJoining('')
    let asked = false
    try { asked = Object.keys(localStorage).some((k) => k.startsWith(`@${joining}/`) && /applicant|apply/i.test(k)) } catch { asked = true }
    if (!asked && joinC && !joinC.in) takeOff(joinC)
  }
  const listOn = !joining && !one && !first && !adding // (a phone: also under what was opened from it, which slides over it)
  useTownSeen(scroller, tab === 'town' && listOn, rows.map((r) => r.of.domain + r.id).join(), (d, l) => say(d, { t: 'seen', l }))
  const makes = tab === 'dm' ? 'New message' : tab === 'calendar' ? 'New event' : tab === 'town' ? 'Write in the town' : ''
  return (
    <div className={'mu pane-shell ' + (wide ? 'wide' : 'phone') + (joining || first ? ' alone' : '')}>
      {wide && !first && !joining && (
        <nav className="pane-menu" aria-label="Places">
          <div className="pm-head"><img className="brand-logo" src="/icons/app/towers-192.png" alt="" /><b className="pm-name">Belfry</b></div>
          {TABS.map((t) => <button key={t} type="button" className="pm-item" aria-current={t === tab ? 'page' : undefined} onClick={() => goTab(t)}>{ICONS[t]}<span>{NAMES[t]}</span>{badge(t)}</button>)}
          <div className="pm-fill" />
          <Me c={one ?? inside[0]} feeds={feeds} n={inside.length} />
        </nav>
      )}
      {listOn && (
        <section className="mu-list screen" aria-label={NAMES[tab]} {...quiet(!wide && !!opened)}>
          <div className="topbar"><h1>{NAMES[tab]}{gone.length || !online ? <button type="button" className="mu-off" aria-haspopup="dialog" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setWhyOff({ x: r.left - 16, y: r.bottom }) }}>offline</button> : loading && <i className="spinner small mu-still" role="status" aria-label="Loading" />}<small><button type="button" className="which" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom }) }}>All communities<ChevronDownIcon /></button></small></h1>
            {makes && <button type="button" className="icon-btn" aria-label={makes} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); if (tab === 'dm') setWriting(true); else if (inside.length === 1) make(inside[0].domain); else setMenu({ x: r.right - 270, y: r.bottom, making: true }) }}><PlusIcon /></button>}
          </div>
          {tab === 'dm' && <div className="filters" role="group" aria-label="Show">{([['all', 'All'], ['direct', 'Direct'], ['groups', 'Groups'], ['agents', 'Agents']] as const).map(([k, l]) => <button key={k} type="button" className="fchip" aria-pressed={aud === k} onClick={() => setAud(k)}>{l}</button>)}</div>}
          <div className="scroll" key={tab} ref={scroller} onScroll={(e) => { const el = e.currentTarget; if (every.length > many && el.scrollHeight - el.scrollTop - el.clientHeight < 900) setMany((n) => n + PAGE) }}>{tab === 'members' && <PullSearch value={q} onChange={setQ} label="Search contacts" />}{body()}</div>
        </section>
      )}
      <div className={'mu-pages' + (one || joining ? ' whole' : '') + (shown ? ' on' : '') + (slides ? ' slides' : '')} style={{ '--mu-bar': !wide && !first && !joining && !below ? '1' : '0' } as CSSProperties}>{pages}
        {wide && listOn && !opened && <p className="empty mu-none">Choose something from the list.</p>}
      </div>
      {joining && <button type="button" className="mu-back icon-btn" aria-label="Back" onClick={cancel}>‹</button>}
      {!joining && !about && first && (
        <main className="screen login start mu-start"><div className="mu-two">
          <div className="mu-hero"><Globe /><h1>Connect to the internet of sovereign communities</h1></div>
          <div className="mu-card"><Finder first have={list} onChoose={start} />
            {list.map((c) => <button key={c.domain} type="button" className="found" onClick={() => setAbout(c.domain)}><Mark c={c} size={36} /><span className="t"><b>{c.name}</b><small>{c.off ? 'No longer accepts this app' : c.kept ? 'Signed out' : 'Not signed in'}</small></span></button>)}</div>
        </div>
        </main>
      )}
      {!joining && !first && adding && !about && (
        <main className="mu-add screen"><div className="topbar"><button type="button" className="icon-btn" aria-label="Back" onClick={() => setAdding(false)}>‹</button><h1>Add a community</h1></div>
          <div className="scroll"><Finder have={list} onChoose={start} />{list.length > 0 && <h3 className="pane-sec">Yours</h3>}{list.map((c) => <button key={c.domain} type="button" className="found" onClick={() => setAbout(c.domain)}><Mark c={c} size={36} /><span className="t"><b>{c.name}</b><small>{c.off ? 'No longer accepts this app' : c.in ? signedInAs(c) : c.kept ? 'Signed out' : 'Not signed in'}</small></span></button>)}</div>
        </main>
      )}
      {!joining && aboutC && (
        <main className="mu-add mu-about screen"><div className="topbar"><button type="button" className="icon-btn" aria-label="Back" onClick={() => setAbout('')}>‹</button><h1>{aboutC.name}</h1></div>
          <div className="scroll">
            <div className="who"><Mark c={aboutC} size={56} /><span className="t"><b>{aboutC.name}</b><small>{aboutC.domain}</small></span></div>
            {aboutC.off ? <><p>{aboutC.name} no longer accepts this app.{(aboutC.in || aboutC.kept) && ' Your messages are kept here.'}</p><div className="lines"><a className="line" href={`https://chat.${aboutC.domain}/`} target="_blank" rel="noopener">Open its own chat</a></div></> : aboutC.in ? <div className="lines"><div className="line"><FaceOf f={feeds.get(aboutC.domain)?.me} /><span>{signedInAs(aboutC)}</span></div><button type="button" className="line" onClick={() => signOut(aboutC)}>Sign out</button></div>
              : <div className="lines"><button type="button" className="line" onClick={() => { setAbout(''); setJoining(aboutC.domain) }}><span className="t">Log in<small>{aboutC.kept ? 'Your messages are kept here' : 'Not signed in here'}</small></span></button></div>}
            <h3 className="pane-sec">Take off this app</h3>
            <div className="lines"><button type="button" className="line danger" disabled={going} aria-busy={going || undefined} onClick={() => (aboutC.in || aboutC.kept ? (setLeaving(null), setAsking(true), say(aboutC.domain, { t: 'ask' })) : remove(aboutC))}>{going ? 'Removing…' : `Remove ${aboutC.name}`}</button></div>
            <p className="hint">{aboutC.in && !aboutC.off ? 'Signs you out here, and everything this browser keeps of it goes.' : 'Everything this browser keeps of it goes.'}</p>
          </div>
        </main>
      )}
      {asking && aboutC && <Ask title={`Remove ${aboutC.name}?`} ok={!!leaving && !going} busy={going} onCancel={() => setAsking(false)} onGo={() => remove(aboutC)}>
        {!leaving ? <p>Looking for messages that wait…</p> : <>
          {leaving.waits.length === 1 ? <p>Your message {leaving.waits[0]} hasn’t been sent yet. It goes too.</p> : leaving.waits.length > 1 ? <p>{leaving.waits.length} messages haven’t been sent yet ({[...new Set(leaving.waits)].slice(0, 3).join(', ')}{new Set(leaving.waits).size > 3 ? '…' : ''}). They go too.</p> : null}
          {leaving.only && <p>This is your only device there: after this, none of your devices can ever read your earlier encrypted messages.</p>}
        </>}
      </Ask>}
      {!wide && !first && !joining && !adding && !about && (
        <nav className={'pane-tabs' + ((one ? below : !!opened) || typing ? ' away' : '')} aria-label="Places" {...quiet((one ? below : !!opened) || typing)}>
          {TABS.map((t) => <button key={t} type="button" className={t === tab ? 'on' : ''} aria-current={t === tab ? 'page' : undefined} onClick={() => goTab(t)}
            onContextMenu={(e) => { e.preventDefault(); goTab(t); setMenu({ x: 12, y: innerHeight - 100 - 56 * (inside.length + 2) }) }}><span className="pt-i">{ICONS[t]}{badge(t)}</span><span>{NAMES[t]}</span></button>)}
        </nav>
      )}
      {notes.length > 0 && <div className="toast mu-note" role="status"><span>{notes.at(-1)}</span><button type="button" onClick={() => setNotes((l) => l.slice(0, -1))}>OK</button></div>}
      {writing && <NewMessage inside={inside} feeds={feeds} ask={ask} FaceOf={FaceOf} Mark={Mark} onClose={() => setWriting(false)} open={(domain, to, words) => { setWriting(false); setOpened({ domain, to }); say(domain, { t: 'show', mode: 'part', to, push: true }); if (words) note(words) }} />}
      {whyOff && (gone.length > 0 || !online) && <Choice at={whyOff} label="Offline" onClose={() => setWhyOff(null)}><div className="mu-why">
        {!online ? <p>This device has no connection.</p> : gone.map((c) => <div key={c.domain} className="line"><Mark c={c} size={22} /><span className="t"><b>{c.name}</b><small>Doesn’t answer just now</small></span></div>)}
        <p className="hint">You see what was here before.</p></div></Choice>}
      {picking && <Choice at={picking} label="Add a reaction" onClose={() => setPicking(null)}><div className="emoji-grid">{MORE_EMOJIS.map((e) => <button key={e} type="button" className={picking.r.said?.rx?.some((x) => x.e === e && x.mine) ? 'on' : ''} aria-label={`React with ${e}`} onClick={() => react(picking.r, e)}>{e}</button>)}</div></Choice>}
      {menu && <Choice at={menu} onClose={() => setMenu(null)}>
        {menu.making ? <p className="hint">{makes === 'Write in the town' ? 'Write in the town of' : `${makes} in`}</p> : <button type="button" role="menuitemradio" aria-checked={!one} onClick={() => choose('')}><GlobeIcon /><span>All communities</span><N n={sum(tab)} /></button>}
        {inside.map((c) => <button key={c.domain} type="button" role={menu.making ? 'menuitem' : 'menuitemradio'} aria-checked={menu.making ? undefined : one === c} onClick={() => (menu.making ? make(c.domain) : choose(c.domain))}><Mark c={c} /><span>{c.name}</span><N n={menu.making ? 0 : feeds.get(c.domain)?.counts[tab] ?? 0} /></button>)}
        {!menu.making && list.filter((c) => c.off).map((c) => <button key={c.domain} type="button" role="menuitem" className="is-off" onClick={() => { setMenu(null); setOpened(null); setAbout(c.domain) }}><Mark c={c} /><span>{c.name}<small>No longer accepts this app</small></span></button>)}
        {!menu.making && <button type="button" role="menuitem" className="add" onClick={() => { setMenu(null); setOpened(null); setAdding(true) }}><PlusIcon /><span>Add a community</span></button>}
      </Choice>}
    </div>
  )
}

/** One question before something goes for good. */
function Ask({ title, ok, busy, onCancel, onGo, children }: { title: string; ok: boolean; busy: boolean; onCancel: () => void; onGo: () => void; children: ReactNode }) {
  const d = useRef<HTMLDialogElement>(null)
  useEffect(() => { d.current?.showModal(); return () => d.current?.close() }, [])
  return <dialog ref={d} className="mu-ask" aria-labelledby="mu-ask-t" onCancel={(e) => { e.preventDefault(); if (!busy) onCancel() }}><h2 id="mu-ask-t">{title}</h2>{children}
    <div className="two"><button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>Cancel</button><button type="button" className="btn danger" disabled={!ok || busy} aria-busy={busy || undefined} onClick={onGo}>{busy ? 'Removing…' : 'Remove'}</button></div></dialog>
}

function Me({ c, feeds, n }: { c?: Community; feeds: Map<string, Feed>; n: number }) {
  const f = c && feeds.get(c.domain)?.me
  return <div className="mu-me"><FaceOf f={f ? { ...f, name: f.name || 'You' } : { name: '?' }} /><span className="t"><b>{f?.name || 'You'}</b><small>{n === 1 ? '1 community' : `${n} communities`}</small></span></div>
}

function Choice({ at, onClose, children, label }: { /** not a list of choices: a box with that name */ label?: string; at: { x: number; y: number }; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current!, was = document.activeElement as HTMLElement | null
    ;(el.querySelector<HTMLElement>('[aria-checked=true]') ?? el.querySelector<HTMLElement>('button'))?.focus()
    const key = (e: KeyboardEvent) => {
      const l = [...el.querySelectorAll<HTMLElement>('button')], i = l.indexOf(document.activeElement as HTMLElement)
      if (e.key === 'Escape') { e.preventDefault(); onClose() } else if (e.key === 'ArrowDown') { e.preventDefault(); l[(i + 1) % l.length].focus() } else if (e.key === 'ArrowUp') { e.preventDefault(); l[(i - 1 + l.length) % l.length].focus() }
    }
    addEventListener('keydown', key)
    return () => { removeEventListener('keydown', key); if (was?.isConnected) was.focus() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const x = Math.max(8, Math.min(at.x, innerWidth - 278)), y = Math.max(8, Math.min(at.y + 6, innerHeight - 200))
  return <><div className="mu-veil" onClick={onClose} /><div ref={box} className="mu-choice" role={label ? 'dialog' : 'menu'} aria-label={label} style={{ left: x, top: y, maxHeight: innerHeight - y - 12 }}>{children}</div></>
}
