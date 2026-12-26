// One belfry, five places (the owner's canvas, boards iOS-Home / iOS-CalGroups / iOS-Town /
// Join-Guest / Join-Apply; iOS SPEC 19.31). On a phone a bottom bar: Today · Calendar · Messages
// · Groups · Town; guests: Today · Calendar · Town. The bar shows only at a place's root: Home,
// Calendar, Groups, and a town channel (the Square and the channels of the Town drawer). Chats of
// groups, events, threads, direct messages and profiles open over it, without the bar. On a laptop
// the same places sit at the top of the left column (App.tsx).
//   Home     = what needs me today on this belfry; calm when nothing does
//   Calendar = My calendar · Invited · Discover (guests: Public events · Going); no buttons on rows
//   Groups   = My groups · Active · All
//   Town     = the town's channels, with the ☰ drawer
//   Messages = direct messages and e-mail (the bar's middle since 2026-11-22: no Create sheet; each
//              thing is made where it lives: the composer's +, Calendar's +, Groups' +)
import { Under } from '../multi/Under'
import { shownTitle } from '../core/model'
import { ListRow } from './ListRow'
import { InvitedList, markInvitedSeen, newInvitations } from './Cohost'
import { askVersions } from '../core/events'
import { myRole } from '../core/myrole'
import { GroupName, GroupMark } from './GroupName'
import { appGroup, appGroupPath, groupTags } from '../core/appgroups'
import { AgreementAbout } from './Charter'
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { NAME, THEME } from '../config'
import { agentOwner } from '../core/access'
import { applyStatus, demoApplyStatus, loadApplyStatus, sendApplication, ApplyFailed, APPLY_ERRORS, type ApplyStatus } from '../core/apply'
import { guestInfo } from '../core/auth'
import { charter, loadRemoteCharter, remoteAgreements, toAgree } from '../core/charter'
import { threads, unreadTotal, notesConv, personalTodoRumors, sendPersonalTodo } from '../core/dm'
import { allDaySpan, allDayWord, isPastEvent, myState, publicEvents } from '../core/events'
import { askToJoin, reading } from '../core/guestmode'
import { isGuest } from '../core/invite'
import { hashName, allGroups, archivedGroups, calendar, channelIcon, displayName, realName, group, groups, guestJoins, messages, tasklist, personalTasks, isWorking, workingSince, doneBy, doneToday, namedFirst, type CalEvent, type Group, type Task, hiddenFromMe, emojiName } from '../core/model'
import { CHARTER_ID, MEMBERS, NOT_CHANNELS } from '../core/places'
import { requestCount } from '../core/requests'
import { useVersion } from '../core/store'
import { me } from '../core/sync'
import { channelNewest, channelUnread, unverifiedMail } from '../core/unread'
import { addTask, joinGroup, taskAction } from '../core/actions'
import { all } from '../core/store'
import { TodoField, todoOver } from './TodoField'
import { isBelfryAdmin } from '../core/people'
import { inOrder } from '../core/order'
import { Avatar, Btn, Form, fmtTime, go, listWhen, isOpen, Sheet, back, useNow, useWide, WorkRing } from './common'
import { useCommunityName } from './community'
import { whoSees } from './readline'
import { ChevronDownIcon, ChevronRightIcon, DocIcon, MessageIcon, PlusIcon, ArchiveIcon, CheckCircleIcon } from './icons'
import { mentions, isNew as isNewMention, preview } from './Mentions'
import { eventPath, NewEventSheet } from './Calendar'
import { Arms } from './Login'
import { NewPod } from './Chat'

// ---- which place, and whether the bar shows ------------------------------------------------

export type Place = 'home' | 'calendar' | 'messages' | 'groups' | 'town'

/** Places are the Belfry look's (the OSV look keeps its drawer); not while only reading a guest
 *  link (guest mode: the channel and Join, nothing else). */
export const placesOn = () => THEME === 'belfry' && !reading()

/** I am here as a guest (of one or more channels), not a member nor a member's agent. */
export const amGuest = () => { const r = myRole(); if (r) return r === 'guest' /* the belfry's word (whois) */; return !agentOwner(me()) && (isGuest(me()) || (!!guestInfo() && !guestInfo()!.member && !isBelfryAdmin(me()))) }

/** A channel of the town (the drawer's): not a group, an event's chat or a proposal. */
export function isTownChannel(id: string): boolean {
  if (NOT_CHANNELS.has(id)) return false
  const g = group(id)
  if (g) return !g.isPod && !g.isEvent && !g.isProposal
  return !/^(pod-|ev-|ws-|prop-)/.test(id)
}

/** The place a route is the root of (the bar shows there), else undefined. */
export function placeOf(route: string[]): Place | undefined {
  const [section = '', a, b] = route
  if (section === '' || section === 'home') return 'home'
  if (section === 'calendar') return 'calendar'
  if (section === 'groups') return 'groups'
  if (section === 'dm' && !a) return 'messages'
  if (section === 'town') return 'town'
  if (section === 'c' && a && !b && isTownChannel(a)) return 'town'
  return undefined
}

/** Where Town opens: always the belfry's main channel, never the last one open (the owner,
 *  2026-11-19: "tapping on 'Town' brings you always back to the Townhall channel"). */
/** Where Town goes: #general; a guest who can't read it (the relay shows a guest only their own channels:
 *  Xavier on belfry.brussels, 27 Nov) goes to the channel they were invited to, else the first one they're in. */
export function townPath(): string {
  if (group('general') || !amGuest()) return 'c/general'
  const mine = guestInfo()?.channel && group(guestInfo()!.channel) ? guestInfo()!.channel : myGuestChannels()[0]?.id
  return 'c/' + encodeURIComponent(mine ?? 'general')
}
/** Town tapped while already on the main channel: it scrolls to the newest message (Chat.tsx). */
export const TO_NEWEST = 'belfry-to-newest'
// ---- the bottom bar ----------------------------------------------------------------------

/** A text field has the focus, or the on-screen keyboard is up (visualViewport): the bar steps
 *  aside so it never sits on top of the keyboard, and the composer keeps the room. */
export function useTyping(): boolean {
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    const field = (el: EventTarget | null) => el instanceof HTMLElement && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|range|color)$/.test((el as HTMLInputElement).type)) || el.isContentEditable)
    const vv = window.visualViewport
    const check = () => setTyping(field(document.activeElement) || (!!vv && window.innerHeight - vv.height > 120))
    const off = () => setTimeout(check, 0) // focus moving to another field: no blink
    document.addEventListener('focusin', check)
    document.addEventListener('focusout', off)
    vv?.addEventListener('resize', check)
    return () => { document.removeEventListener('focusin', check); document.removeEventListener('focusout', off); vv?.removeEventListener('resize', check) }
  }, [])
  return typing
}

/** CH-124 (the lead, 22 Dec; as the iPhone): Groups' count is how many of my groups have something unread. */
export const groupsUnread = () => groups().filter((g) => g.isPod && !hiddenFromMe(g) && (g.members.has(me()) || g.admins.has(me())) && channelUnread(g.id) > 0).length
// ---- what needs me ------------------------------------------------------------------------

const DAY = 86400e3
/** A time short enough for a row: "18:30", or "2:00 PM" where the locale says so. */
export const hm = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const startOfDay = (d = new Date()) => new Date(d.toDateString())
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()

/** To-dos on me (taken by me, not done), the open ones nobody is on yet, and how many are open
 *  in my channels and groups. */
export type MyTodo = { /** none: a personal to-do, "Just me" (CH-102) */ g?: Group; title: string; id: string; t: Task }
/** Where a to-do lives, in words: #channel, the group's name, or "Just me". */
export const todoPlace = (x: Pick<MyTodo, 'g'>) => (!x.g ? 'Just me' : x.g.isPod || x.g.closed ? x.g.name || x.g.id : hashName(x.g))
/** Where it opens: the channel's to-do, or Notes to myself (where a personal one shows as a card). */
export const todoPath = (x: MyTodo) => (x.g ? `c/${encodeURIComponent(x.g.id)}/todo/${encodeURIComponent(x.id)}` : 'dm/' + encodeURIComponent(notesConv()))
/** Tick it back on. */
const todoUndone = (x: MyTodo) => (x.g ? taskAction(x.g.id, x.id, 'undone') : sendPersonalTodo(2101, [['e', x.id], ['action', 'undone']]))
/** Tick it off. */
export const todoDone = (x: MyTodo) => (x.g ? taskAction(x.g.id, x.id, 'done') : sendPersonalTodo(2101, [['e', x.id], ['action', 'done']]))
export function myTodos(nowMs = Date.now()): { mine: MyTodo[]; unclaimed: MyTodo[]; open: number; doneToday: MyTodo[] } {
  const mine: MyTodo[] = [], unclaimed: MyTodo[] = [], today: MyTodo[] = []
  let open = 0
  // my personal to-dos: always mine, never anyone else's
  for (const t of personalTasks(personalTodoRumors())) {
    if (!t.done) { open++; mine.push({ title: t.title, id: t.id, t }) } else if (doneToday(t, nowMs)) today.push({ title: t.title, id: t.id, t })
  }
  for (const g of groups()) {
    if (!g.members.has(me()) && !isTownChannel(g.id)) continue
    for (const t of tasklist(g.id).tasks) {
      // CH-104: done today (viewer's midnight), when it was on me or I did it
      // CH-118: everybody's is mine until I mark it (then done today by me, when I did it today)
      if (t.everybody && !t.done) {
        const m = t.marks?.get(me())
        if (m === undefined) { open++; mine.push({ g, title: t.title, id: t.id, t }) } else if (m * 1000 >= new Date(nowMs).setHours(0, 0, 0, 0)) today.push({ g, title: t.title, id: t.id, t })
        continue
      }
      if (t.done) { if (doneToday(t, nowMs) && (t.assignee === me() || doneBy(t)?.who === me())) today.push({ g, title: t.title, id: t.id, t }); continue }
      open++
      if (t.assignee === me()) mine.push({ g, title: t.title, id: t.id, t })
      else if (!t.assignee) unclaimed.push({ g, title: t.title, id: t.id, t })
    }
  }
  unclaimed.sort((a, b) => b.t.at - a.t.at)
  today.sort((a, b) => (doneBy(b.t)?.at ?? 0) - (doneBy(a.t)?.at ?? 0))
  // CH-126 (Xavier, 22 Dec): the ones given to me by name (and my own) first, then everybody's; each half keeps its order
  return { mine: namedFirst(mine, (x) => x.t), unclaimed, open, doneToday: namedFirst(today, (x) => x.t) }
}

/** My part in an event, in words (no buttons on rows: the event screen holds the actions). */
function stateWords(e: CalEvent): string | undefined {
  const s = myState(e)
  const today = sameDay(e.start, new Date())
  if (s === 'host' || e.hosts.has(me())) return today ? 'you host · check-in today' : 'you host'
  if (s === 'ticket') return 'going'
  if (s === 'maybe') return 'maybe'
  if (s === 'applied') return 'applied'
  if (s === 'waitlist') return 'on the waitlist'
  if (e.meeting && e.invited.includes(me()) && s === 'none') return 'invited · not answered yet'
  return undefined
}
const isMine = (e: CalEvent) => { const s = myState(e); return s === 'host' || s === 'ticket' || s === 'maybe' || s === 'applied' || s === 'waitlist' || e.hosts.has(me()) }
const isInvited = (e: CalEvent) => e.meeting && e.invited.includes(me()) && myState(e) === 'none' && !e.hosts.has(me())
const upcomingEvents = () => calendar().filter((e) => e.status !== 'cancelled' && !isPastEvent(e))
/** Event invitations waiting for an answer, soonest first. */
const invitedEvents = () => upcomingEvents().filter(isInvited).sort((a, b) => +a.start - +b.start)
/** New invitations (event and co-host) not shown in Invited yet (events/cohost-cal-many): a guest has none. */
export const invitedNew = () => (amGuest() ? 0 : newInvitations(invitedEvents()))
// the event in the laptop's right column (Invited, events/cohost-list-laptop): a lazy part
const EventScreenLazy = lazy(() => import('./Events').then((m) => ({ default: m.EventScreen })))

/** The events of the next 7 days I'm part of or invited to. */
export function comingUp(): CalEvent[] {
  const end = +startOfDay() + 8 * DAY
  return upcomingEvents().filter((e) => +e.start < end && (isMine(e) || isInvited(e))).sort((a, b) => +a.start - +b.start)
}

/** Channels and groups with something unread, newest first. */
function recentActivity(): Group[] {
  return groups().filter((g) => !g.isEvent && !NOT_CHANNELS.has(g.id) && channelUnread(g.id) > 0).sort((a, b) => channelNewest(b.id) - channelNewest(a.id))
}

/** The count on Home's tab: things waiting for me (requests, an agreement, my to-dos, mentions, messages). */
export function homeCount(): number {
  if (amGuest()) return 0
  return requestCount() + (charter().length ? toAgree().length : 0) + myTodos().mine.length + mentionsNew() // unread messages: on Messages
}
const mentionsNew = () => mentions(99).filter((e) => isNewMention(e)).length

const shortWhen = listWhen // UI-104: one way of saying a list's time (Messages, Files, Today, Groups)
export const lastLine = (id: string) => {
  const hide = unverifiedMail(id) // CH-96: never an unverified sender's words
  const m = messages(id).filter((x) => !hide.has(x.ev.id)).at(-1)
  return m ? { text: `${m.ev.pubkey === me() ? 'You' : displayName(m.ev.pubkey)}: ${preview(m.text) || (m.media.length ? 'Photo' : '')}`, at: m.ev.created_at } : undefined
}

/** A place's bar, the same as every pane's: its name, the community under it, what one can make there. */
function PlaceHead({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  const community = useCommunityName(NAME)
  return <div className="topbar place-bar"><h1>{title}<Under>{sub ?? community}</Under></h1>{right}</div>
}

/** Home's title: the date, "Tuesday, 17 November" (the owner, 2026-11-17: not "Today"). */
export const homeTitle = (d = new Date()) => d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })

function DayChip({ d }: { d: Date }) {
  const today = sameDay(d, new Date())
  return (
    <div className={'day-chip' + (today ? ' today' : '')}>
      <small>{today ? 'Today' : d.toLocaleDateString([], { weekday: 'short' })}</small>
      <b>{d.getDate()}</b>
    </div>
  )
}

export function EventLine({ e }: { e: CalEvent }) {
  const s = stateWords(e)
  const what = e.meeting ? (e.links.length && !e.location ? 'online meeting' : 'meeting') : e.location
  return (
    <button className="home-row" onClick={() => go(eventPath(e))}>
      <DayChip d={e.start} />
      <span className="t"><b>{e.title}</b><small>{[e.allDay ? allDayWord(e) : hm(e.start), what, s].filter(Boolean).join(' · ')}</small></span>
      <ChevronRightIcon />
    </button>
  )
}

function ActivityRow({ g }: { g: Group }) {
  const n = channelUnread(g.id)
  const last = lastLine(g.id)
  return (
    <button className="home-row activity" onClick={() => go('c/' + encodeURIComponent(g.id))}>
      <span className="row-ico">{g.isPod ? <GroupMark g={g} /> : channelIcon(g)}</span>
      <span className="t"><b><GroupName g={g} /></b><small>{last?.text ?? g.about}</small></span>
      <span className="row-end">{last && <small>{shortWhen(last.at)}</small>}{n > 0 && <span className="badge unread-n">{n > 99 ? '99+' : n}</span>}</span>
    </button>
  )
}

/** #/home (and the app's start): what needs me today. One layout, always (the owner,
 *  2026-11-17: no "all caught up"): the date, the To-dos / Mentions / Messages tiles (a shortcut
 *  even at zero), what waits for me when something does, then what's coming. Guests get their
 *  own (GuestHome). */
// ---- a guest's Home ---------------------------------------------------------------------

const untilWords = (until?: number) => until ? new Date(until * 1000).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'long' }) : ''

/** Channels I'm in as a guest. */
export const myGuestChannels = () => allGroups().filter((g) => !g.archived && (guestJoins(g.id).some((j) => j.pubkey === me() && !j.member) || guestInfo()?.channel === g.id) && !g.isEvent && g.id !== CHARTER_ID)
/** Open to everyone, read-only for guests: the charter and #issues / #requests, each only if it exists. */
const OPEN_IDS = ['issues', 'requests']

export function GuestHome() {
  useVersion()
  const community = useCommunityName(NAME)
  useEffect(() => { void loadApplyStatus(); void loadRemoteCharter().catch(() => {}) }, [])
  const st = applyStatus()
  const name = realName(me()) || 'guest'
  const mine = myGuestChannels()
  const rules = remoteAgreements() ?? (charter().length ? charter() : [])
  const open = OPEN_IDS.map((id) => group(id)).filter((g): g is Group => !!g && !mine.some((m) => m.id === g.id))
  return (
    <div className="screen place home guest-home">
      <div className="scroll">
        <PlaceHead title={homeTitle()} sub={`Welcome, ${name} · ${st?.until ? `guest until ${untilWords(st.until)}` : 'guest'}`} />
        <ApplyCard st={st} community={community} />
        {mine.length > 0 && <>
          <div className="place-section"><h3>You were invited to</h3></div>
          <div className="home-card">{mine.map((g) => <ActivityRow key={g.id} g={g} />)}</div>
        </>}
        {threads().length > 0 && (
          <div className="home-card"><button className="home-row" onClick={() => go('dm')}><span className="row-ico"><MessageIcon /></span><span className="t"><b>Messages</b><small>{unreadTotal() ? `${unreadTotal()} unread` : 'Direct messages and e-mail'}</small></span><ChevronRightIcon /></button></div>
        )}
        {(rules.length > 0 || open.length > 0) && <>
          <div className="place-section"><h3>Open to everyone</h3></div>
          <div className="home-card">
            {rules.length > 0 && (
              <button className="home-row" onClick={() => go('charter')}>
                <span className="row-ico"><DocIcon /></span>
                <span className="t"><b>Charter</b><small>How we do things here · {rules.length === 1 ? '1 rule' : `${rules.length} rules`}</small></span>
                <ChevronRightIcon />
              </button>
            )}
            {open.map((g) => <ActivityRow key={g.id} g={g} />)}
          </div>
        </>}
      </div>
    </div>
  )
}

/** The guest's one big action, then (once sent) the request's state in plain words. */
function ApplyCard({ st, community }: { st: ApplyStatus | null; community: string }) {
  const app = st?.application
  if (app && app.state === 'declined') return (
    <div className="home-card apply-card"><div className="pad-card"><b>Your request to become a member</b><p className="hint">Not this time. You stay a guest{st?.until ? ` until ${untilWords(st.until)}` : ''}.</p></div></div>
  )
  if (app && (app.state === 'new' || app.state === 'pending')) {
    const need = app.needed || 0
    return (
      <div className="home-card apply-card">
        <div className="pad-card">
          <div className="hint">Your request to become a member</div>
          {st?.accept === 'vouches' && need > 0
            ? <><b className="apply-count">{Math.min(app.vouches, need)} of {need} vouches</b>
                <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={need} aria-valuenow={Math.min(app.vouches, need)}><span style={{ width: `${Math.min(100, (100 * app.vouches) / need)}%` }} /></div>
                {app.vouchedBy.map((v) => <div key={v.pubkey} className="vouched"><Avatar pubkey={v.pubkey} size={24} /> {v.name || displayName(v.pubkey)} vouched for you</div>)}
                <p className="hint">Any member can vouch; a steward can also say yes. You stay a guest meanwhile, and your guest access doesn't end while the request is open.</p></>
            : <><b className="apply-count">Waiting for a steward</b><p className="hint">A steward answers your request. You stay a guest meanwhile, and your guest access doesn't end while the request is open.</p></>}
        </div>
      </div>
    )
  }
  return (
    <div className="home-card apply-card">
      <div className="pad-card">
        <b>Become a member of {community}</b>
        <p className="hint">Members see the whole town: the Town square, its events and groups.{st?.accept === 'vouches' ? ' Vouches from members or a steward’s yes make you one.' : ' A steward’s yes makes you one.'}</p>
        <button className="btn" onClick={() => go('apply')}>Apply to become a member</button>
      </div>
    </div>
  )
}

/** #/apply: the guest's request (board Join-Apply 1): the belfry's question, the saved e-mail,
 *  the charter ticked one by one (when there is one); Send waits for all of them. */
export function ApplyScreen() {
  useVersion()
  const community = useCommunityName(NAME)
  const [answer, setAnswer] = useState(() => { try { return localStorage.getItem('belfry-apply-draft') ?? '' } catch { return '' } })
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [showRules, setShowRules] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { void loadRemoteCharter().catch(() => {}); void loadApplyStatus() }, [])
  useEffect(() => { try { localStorage.setItem('belfry-apply-draft', answer) } catch { /* private mode */ } }, [answer])
  const rules = remoteAgreements() ?? []
  const saved = !!guestInfo()?.saved || allGroups().some((g) => guestJoins(g.id).some((j) => j.pubkey === me() && !j.unsaved))
  const st = applyStatus()
  const sent = !!st?.application && st.application.state !== 'declined'
  const allTicked = rules.every((r) => ticked.has(r.id))
  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={() => back('home')}>‹</button>
        <h1>Become a member</h1>
      </div>
      <div className="scroll pad">
        {sent ? <><p>Your request is with {community}’s members and stewards.</p><button className="btn" onClick={() => go('home')}>Back to Home</button></> : (
          <Form onSubmit={async (e) => {
            e.preventDefault()
            setError('')
            try { await sendApplication(answer, [...ticked]); try { localStorage.removeItem('belfry-apply-draft') } catch { /* */ } go('home') } catch (x) { setError(x instanceof ApplyFailed ? x.message : APPLY_ERRORS.failed) }
          }}>
            <p className="hint apply-intro"><Arms size={14} /> {community} asks one question.{st?.accept === 'vouches' ? ' Members vouching, or a steward’s yes, makes you a member.' : ' A steward’s yes makes you a member.'}</p>
            <label className="field"><span>What brings you to {community}?</span>
              <textarea className="input" rows={5} maxLength={2000} value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
            <div className="card row" style={{ justifyContent: 'space-between' }}>
              <span><span className="hint" style={{ fontSize: 13 }}>E-mail</span><br />{saved ? 'Saved on your account' : 'Not saved yet'}</span>
              {saved ? <span className="saved-mark">✓ Saved</span> : <button type="button" className="btn small" onClick={() => askToJoin()}>Save it</button>}
            </div>
            {rules.length > 0 && (
              <button type="button" className="card row charter-pick" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => setShowRules(true)}>
                <span><DocIcon /> <b>Our charter</b><br /><small className="hint">{ticked.size} of {rules.length} agreements ticked</small></span>
                {allTicked ? <span className="saved-mark">✓</span> : <ChevronRightIcon />}
              </button>
            )}
            <p className="hint">Your name and answer are shown to members; your e-mail only to stewards.</p>
            {error && <div className="error" role="alert">{error}</div>}
            <button className="btn" disabled={!answer.trim() || !saved || !allTicked}>Send request</button>
          </Form>
        )}
      </div>
      {showRules && (
        <Sheet title="Our charter" onClose={() => setShowRules(false)}>
          <p className="hint">Tick each one you agree to.</p>
          <div className="charter-list">
            {rules.map((r) => (
              <button key={r.id} type="button" className={'rule' + (ticked.has(r.id) ? ' on' : '')} role="checkbox" aria-checked={ticked.has(r.id)}
                onClick={() => setTicked((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n })}>
                <CheckCircleIcon on={ticked.has(r.id)} />
                <span className="t"><b>{r.title}</b>{r.about && <AgreementAbout text={r.about} />}</span>
              </button>
            ))}
          </div>
          <button className="btn" disabled={!allTicked} onClick={() => setShowRules(false)}>{allTicked ? 'Done' : `${ticked.size} of ${rules.length} agreed`}</button>
        </Sheet>
      )}
    </div>
  )
}

// ---- Calendar ----------------------------------------------------------------------------

type CalTab = 'mine' | 'invited' | 'discover' | 'public' | 'going'
const weekStart = (d: Date) => { const x = startOfDay(d); const wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return x }

function hue(id: string) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return h }

function CalRow({ e }: { e: CalEvent }) {
  const s = stateWords(e)
  const ch = e.channels.map((c) => group(c)?.name).filter(Boolean)[0]
  const where = e.meeting && e.links.length && !e.location ? 'Online meeting' : e.location
  return (
    <button className={'cal-row' + (isOpen(eventPath(e)) ? ' sel' : '')} aria-current={isOpen(eventPath(e)) ? 'page' : undefined} onClick={() => go(eventPath(e))}>
      <span className="cal-time">{e.allDay && allDaySpan(e) ? <><b>{allDaySpan(e)![0]}</b><small>→ {allDaySpan(e)![1]}</small></> : <><b>{e.allDay ? 'All day' : hm(e.start)}</b>{!e.allDay && e.end && <small>{hm(e.end)}</small>}</>}</span>
      <span className="cal-bar" style={{ background: `hsl(${hue(e.channels[0] ?? e.groupId)} 55% 45%)` }} />
      <span className="t"><b>{e.status === 'cancelled' && <span className="badge cancel">Cancelled</span>} {e.title}</b><small>{[where, ch, s ?? (e.visibility === 'public' ? 'open to all' : '')].filter(Boolean).join(' · ')}</small></span>
      <ChevronRightIcon />
    </button>
  )
}

/** #/calendar: My calendar (hosting, going, maybe, applied) · Invited · Discover; a guest's:
 *  Public events · Going. A week strip on top; tap a day to see only that day. */
export function CalendarPlace() {
  useVersion()
  const guest = amGuest()
  // the filter stays for the session: ‹ from an event opened in Invited comes back to Invited (events/cohost-list-open)
  const [tab, setTabState] = useState<CalTab>(() => { try { const t = sessionStorage.getItem('belfry-cal-tab') as CalTab | null; return t && (guest ? ['public', 'going'] : ['mine', 'invited', 'discover']).includes(t) ? t : guest ? 'public' : 'mine' } catch { return guest ? 'public' : 'mine' } })
  const setTab = (t: CalTab) => { setTabState(t); try { sessionStorage.setItem('belfry-cal-tab', t) } catch { /* private mode */ } }
  const [week, setWeek] = useState(() => weekStart(new Date()))
  const [day, setDay] = useState<Date | null>(null)
  const [creating, setCreating] = useState(false)
  const pub = guest ? publicEvents() : []
  const all = useMemo(() => {
    const local = upcomingEvents()
    const byCoord = new Map(local.map((e) => [e.coord, e]))
    for (const e of pub) if (!byCoord.has(e.coord) && e.status !== 'cancelled' && !isPastEvent(e)) byCoord.set(e.coord, e)
    const out = [...byCoord.values()].sort((a, b) => +a.start - +b.start)
    askVersions(out.filter((e) => !e.remote).map((e) => e.d)) // (rule B: every version of what is listed)
    return out
  }, [calendar(), pub]) // eslint-disable-line react-hooks/exhaustive-deps
  const invited = all.filter(isInvited)
  // Invited (events/cohost-list): "To co-host" then the event invitations; opening it clears the number
  const wide = useWide()
  // from 1100 px the column framework (Stage.tsx): the event opens as the next column, by its own route; 900–1100 px keeps the two halves
  const split = false
  const [sel, setSel] = useState('')
  const hereLink = (() => { const m = /^#\/events\/([^/]+)/.exec(location.hash); try { return m ? decodeURIComponent(m[1]) : '' } catch { return '' } })()
  const newN = invitedNew()
  useEffect(() => { if (tab === 'invited') markInvitedSeen(invitedEvents()) }, [tab, newN])
  const mineChannels = new Set(myGuestChannels().map((g) => g.id))
  const list = all.filter((e) => tab === 'mine' ? isMine(e) : tab === 'invited' ? isInvited(e) : tab === 'discover' ? !isMine(e) && !isInvited(e)
    : tab === 'going' ? isMine(e) : e.visibility === 'public' || e.channels.some((c) => mineChannels.has(c)) || mineChannels.has(e.groupId))
  const shown = day ? list.filter((e) => sameDay(e.start, day)) : list
  const days = Array.from({ length: 7 }, (_, i) => new Date(+week + i * DAY + 3600e3))
  const dot = (d: Date) => list.some((e) => sameDay(e.start, d)) ? (all.some((e) => sameDay(e.start, d) && isInvited(e)) ? 'ring' : 'dot') : ''
  // sections: Today, This week, Next week, Later (or the picked day)
  const today = startOfDay()
  const wkEnd = +weekStart(new Date()) + 7 * DAY
  const sections: [string, CalEvent[]][] = day ? [[day.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }), shown]] : [
    ['Today', shown.filter((e) => sameDay(e.start, new Date()) || (+e.start < +today && +(e.end ?? e.start) >= +today))],
    ['This week', shown.filter((e) => +e.start >= +today + DAY && +e.start < wkEnd)],
    ['Next week', shown.filter((e) => +e.start >= wkEnd && +e.start < wkEnd + 7 * DAY)],
    ['Later', shown.filter((e) => +e.start >= wkEnd + 7 * DAY)],
  ]
  const empty = { mine: 'Nothing on your calendar yet.', invited: 'No invitations waiting.', discover: 'No other events coming up.', public: 'No public events coming up.', going: 'You’re not going to anything yet.' }[tab]
  const inviting = tab === 'invited' && !guest
  const openInvite = (link: string) => (split ? setSel(link) : go('events/' + encodeURIComponent(link)))
  const body = (
      <div className="scroll">
        <PlaceHead title="Calendar" right={!guest ? <button className="icon-btn" aria-label="New event" onClick={() => setCreating(true)}><PlusIcon /></button> : undefined} />
        <div className="seg" role="tablist">
          {(guest ? [['public', 'Public events'], ['going', 'Going']] as [CalTab, string][] : [['mine', 'My calendar'], ['invited', 'Invited'], ['discover', 'Discover']] as [CalTab, string][]).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setDay(null) }}>{l}{k === 'invited' && newN > 0 && tab !== 'invited' && <span className="seg-n">{newN}</span>}</button>
          ))}
        </div>
        {inviting ? <InvitedList events={invitedEvents()} open={openInvite} selected={split ? sel : wide ? hereLink : undefined} /> : <>
        <div className="week">
          <div className="week-head">
            <b>{days[3].toLocaleDateString([], { month: 'long', year: 'numeric' })}</b>
            <span>
              <button className="icon-btn" aria-label="Previous week" onClick={() => { setWeek(new Date(+week - 7 * DAY)); setDay(null) }}>‹</button>
              <button className="icon-btn" aria-label="Next week" onClick={() => { setWeek(new Date(+week + 7 * DAY)); setDay(null) }}>›</button>
            </span>
          </div>
          <div className="week-days">
            {days.map((d) => (
              <button key={+d} className={'wd' + (sameDay(d, new Date()) ? ' today' : '') + (day && sameDay(d, day) ? ' on' : '')} aria-pressed={!!day && sameDay(d, day)} onClick={() => setDay(day && sameDay(d, day) ? null : d)}>
                <small>{d.toLocaleDateString([], { weekday: 'short' })}</small><b>{d.getDate()}</b><i className={dot(d)} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
        {shown.length === 0 && <div className="empty">{day ? 'Nothing that day.' : empty}</div>}
        {sections.filter(([, l]) => l.length).map(([title, l]) => (
          <div key={title}>
            <div className="place-section"><h3>{title}</h3>{title === 'Today' && <span className="hint">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric' })}</span>}</div>
            <div className="home-card">{l.map((e) => <CalRow key={e.coord} e={e} />)}</div>
          </div>
        ))}
        </>}
        <div className="place-more"><button className="link" onClick={() => go('events')}>All events, past ones too</button></div>
      </div>
  )
  const sheet = creating && <NewEventSheet onClose={() => setCreating(false)} />
  // a laptop, Invited: the list in the middle, the selected row's event on the right (events/cohost-list-laptop)
  if (split && inviting) return (
    <div className="screen place calendar dir-split">
      <div className="dir-main">{body}</div>
      <div className="dir-side" aria-live="polite">{sel ? <Suspense fallback={<div className="screen" />}><EventScreenLazy key={sel} link={sel} /></Suspense> : <div className="empty">Pick an invitation.</div>}</div>
      {sheet}
    </div>
  )
  return <div className="screen place calendar">{body}{sheet}</div>
}

// ---- Groups ------------------------------------------------------------------------------

/** One group, as a conversation in Messages (UI-110, home/groups-ui110). Nothing said there yet: what it is, in the
 *  last message's place. */
export function GroupRow({ g }: { g: Group }) {
  const mine = g.members.has(me()) || g.admins.has(me())
  const last = lastLine(g.id)
  const thread = appGroup(g.id)?.kind === 'thread'
  const applied = g.applications.some((a) => a.pubkey === me())
  const what = !mine && g.closed ? (applied ? 'Request sent' : 'By application') : `${g.members.size} ${g.members.size === 1 ? 'member' : 'members'}`
  return (
    <div className="group-row">
      <ListRow path={appGroupPath(g.id) ?? 'c/' + encodeURIComponent(g.id)} under={'c/' + encodeURIComponent(g.id)}
        face={thread ? <GroupMark g={g} size={36} /> : g.picture ? <img className="lr-pic" src={g.picture} alt="" loading="lazy" /> : <span className="lr-shape"><GroupMark g={g} size={20} /></span>}
        name={<GroupName g={g} />} lock={g.inviteOnly} line={<small>{last ? last.text : what}</small>} at={last?.at} unread={mine ? channelUnread(g.id) : 0} />
      {!mine && !g.closed && <Btn className="btn small join-btn" onClick={() => joinGroup(g.id)}>Join</Btn>}
    </div>
  )
}

/** #/groups: filter chips like the direct messages' list (CH-123, Xavier 21 Dec, boards home/groups-chips and
 *  -chips-apps: "instead of current filters show tags like on the list of direct messages to filter between All,
 *  Applications (if any) and any other tags"): All · Applications (only when there are any) · the tags in use, one
 *  picked at a time; no My groups. Within the list the groups I'm in come first, then newest activity first. */
export function GroupsScreen() {
  useVersion()
  const [picked, setPicked] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const pods = groups().filter((g) => g.isPod && !hiddenFromMe(g))
  const isMine = (g: Group) => g.members.has(me()) || g.admins.has(me())
  const recent = (g: Group) => lastLine(g.id)?.at ?? g.lastActivity
  // the tags in use: applications first (as its own chip), then by how many groups carry each
  const count = new Map<string, number>()
  for (const g of pods) for (const t of groupTags(g.id)) count.set(t, (count.get(t) ?? 0) + 1)
  const tags = [...count.keys()].filter((t) => t !== 'applications').sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || a.localeCompare(b))
  const on = picked && count.has(picked) ? picked : null
  const list = pods.filter((g) => !on || groupTags(g.id).includes(on)).sort((a, b) => Number(isMine(b)) - Number(isMine(a)) || recent(b) - recent(a))
  const chip = (t: string | null, label: string) => <button key={t ?? '*'} type="button" className={'chip' + (t ? ' tag' : '') + (on === t ? ' on' : '')} aria-pressed={on === t} onClick={() => setPicked(t)}>{label}</button>
  const arch = archivedGroups().filter((g) => g.isPod).length
  const empty = on ? 'No group carries this tag.' : 'No groups yet. Make the first one with ＋.'
  return (
    <div className="screen place groups">
      <div className="scroll">
        <PlaceHead title="Groups" right={<button className="icon-btn" aria-label="New group" onClick={() => setCreating(true)}><PlusIcon /></button>} />
        <div className="chips group-filters" role="group" aria-label="Filter the groups">
          {chip(null, 'All')}
          {count.has('applications') && chip('applications', 'Applications')}
          {tags.map((t) => chip(t, '#' + t))}
        </div>
        {list.length === 0 ? <div className="empty">{empty}</div> : <div className="list-rows">{list.map((g) => <GroupRow key={g.id} g={g} />)}</div>}
        {arch > 0 && (
          <div className="home-card">
            <button className="home-row" onClick={() => go('archived')}><span className="row-ico"><ArchiveIcon /></span><span className="t"><b>Archived</b></span><span className="row-end"><small>{arch}</small></span><ChevronRightIcon /></button>
          </div>
        )}
      </div>
      {creating && <NewPod onClose={() => setCreating(false)} />}
    </div>
  )
}

// ---- #/todos: the to-dos on me, then the open ones nobody is on yet (board todos/my-todos) ------

export function TodosScreen() {
  useVersion()
  const now = useNow()
  const { mine, unclaimed, doneToday: today } = myTodos(now * 1000)
  const doneRow = (x: MyTodo) => {
    const d = doneBy(x.t)
    const line = [todoPlace(x), d ? `${d.who === me() ? 'you' : displayName(d.who)}, ${fmtTime(d.at)}` : ''].filter(Boolean).join(' · ')
    return (
      <div key={x.t.id} className="home-row todo-row done">
        <Btn className="check done" aria-label={`Mark “${shownTitle(x.t.title)}” as not done`} onClick={() => todoUndone(x)}>✓</Btn>
        <button className="todo-open" onClick={() => go(todoPath(x))}>
          <span className="t"><b>{shownTitle(x.t.title)}</b><small>{line}</small></span><ChevronRightIcon />
        </button>
      </div>
    )
  }
  const row = (x: MyTodo) => {
    const { t } = x
    const busy = isWorking(t, now)
    const where = todoPlace(x)
    const line = [where, busy ? `working on it · ${Math.max(1, Math.round((now - (workingSince(t) ?? now)) / 60))} min` : '', t.comments.length ? `${t.comments.length} ${t.comments.length === 1 ? 'comment' : 'comments'}` : ''].filter(Boolean).join(' · ')
    return (
      <div key={t.id} className="home-row todo-row">
        <Btn className={'check' + (t.assignee ? ' claimed' : '') + (busy ? ' working' : '')} aria-label={`Mark “${shownTitle(t.title)}” as done`} onClick={() => todoDone(x)}>
          {busy ? <WorkRing since={workingSince(t) ?? now} now={now} /> : ''}
        </Btn>
        <button className="todo-open" onClick={() => go(todoPath(x))}>
          <span className="t"><b>{shownTitle(t.title)}</b><small>{line}</small></span><ChevronRightIcon />
        </button>
      </div>
    )
  }
  return (
    <div className="screen">
      <div className="topbar"><button className="icon-btn" aria-label="Back" onClick={() => back('home')}>‹</button><h1>To-dos</h1></div>
      <div className="scroll todos-screen">
        {mine.length === 0 && unclaimed.length === 0 && today.length === 0 && <div className="empty">Nothing to do. To-dos from your channels and groups show up here.</div>}
        {mine.length > 0 && <>
          <div className="place-section"><h3>On you</h3></div>
          <div className="home-card">{mine.map(row)}</div>
        </>}
        {unclaimed.length > 0 && <>
          <div className="place-section"><h3>Open · nobody on it yet</h3></div>
          <div className="home-card">{unclaimed.map(row)}</div>
        </>}
        {(mine.length > 0 || unclaimed.length > 0) && <p className="hint todos-foot">Open to-dos in the channels and groups you are in. Tap the ring to tick one off; tap the row to open it.</p>}
        {today.length > 0 && <>
          <div className="place-section todo-done-today"><h3>Done today</h3></div>
          <div className="home-card">{today.map(doneRow)}</div>
        </>}
      </div>
    </div>
  )
}

/** Members (and their requests) in the drawer and its screen. */
export const membersName = () => MEMBERS

// demo hooks (window.demoApplyStatus)
export { demoApplyStatus }

// ---- Today on the wallpaper (branding/wide-today, -today-0…3, -today-dark, -today-add, -today-todo) ----
// From 1100 px, when there is room right of the columns: Today's cards float over the drawing, frosted,
// 330 wide, right-aligned. Each opens its place as a new column (from the left: Stage.tsx tapIn).

const RECENT_KEY = 'belfry-recent'
type Recent = { k: 'c' | 'g' | 'dm'; id: string; at: number }
const recents = (): Recent[] => { try { const r = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(r) ? r.filter((x) => x && typeof x.id === 'string' && (x.k === 'c' || x.k === 'g' || x.k === 'dm')) : [] } catch { return [] } }
/** What I opened last (Recent): channels, groups, conversations; this device only. */
export function noteRecent(route: string[]) {
  const [s, a] = route
  if (!a) return
  let r: Recent | undefined
  if (s === 'dm' && a !== 'requests' && a !== 'unlock') r = { k: 'dm', id: a, at: Date.now() }
  else if (s === 'c') { const id = decodeURIComponent(a); const g = group(id); if (g && !g.isEvent && !NOT_CHANNELS.has(id)) r = { k: g.isPod || g.closed ? 'g' : 'c', id, at: Date.now() } }
  if (!r) return
  const list = [r, ...recents().filter((x) => !(x.k === r!.k && x.id === r!.id))].slice(0, 12)
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)) } catch { /* private mode */ }
}

const greeting = (d = new Date()) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening')
const dayHead = (d = new Date()) => 'Today · ' + d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })

/** Where a to-do from Today goes (the lead, 15 Dec: no personal to-do on the wire yet): the last
 *  channel or group I added one in, else the town's channel; "in #x" under the field changes it. */
const TODO_WHERE = 'belfry-todo-where'
const todoPlaces = () => inOrder(groups().filter((g) => !g.isEvent && !g.archived && !NOT_CHANNELS.has(g.id) && (g.members.has(me()) || g.admins.has(me()) || isTownChannel(g.id))))
/** "Just me" in the picker (CH-102): a personal to-do, the default; the remembered channel comes next. */
const JUST_ME = ':me'
/** Add a to-do, mine: sent at once; claimed once it is published (a queued one has no id yet). */
async function addMyTodo(groupId: string, title: string) {
  try { localStorage.setItem(TODO_WHERE, groupId) } catch { /* private mode */ }
  const since = Math.floor(Date.now() / 1000) - 5
  await addTask(groupId, title)
  for (let i = 0; i < 240; i++) {
    const ev = all(me()).find((e) => e.kind === 2100 && !e.pending && e.pubkey === me() && e.content === title && e.created_at >= since && e.tags.some((t) => t[0] === 'h' && t[1] === groupId))
    if (ev) { await taskAction(groupId, ev.id, 'claim'); return }
    await new Promise((r) => setTimeout(r, 500))
  }
}

/** Xavier 21 Dec: a to-do from Today goes, by default, to the channel or group open beside it, else
 *  the town's channel (Town square); a visible picker changes it: the places I was last active in,
 *  "Just me" (Notes to myself), then every other place I can add to. */
function myLastIn(): Map<string, number> {
  const out = new Map<string, number>()
  for (const e of all(me())) {
    if (e.pubkey !== me()) continue
    const h = e.tags.find((t) => t[0] === 'h')?.[1]
    if (h && (out.get(h) ?? 0) < e.created_at) out.set(h, e.created_at)
  }
  return out
}
/** The words being typed stay when one leaves Today and comes back (rule 8: typed text is never lost). */
let todoDraft = { who: '', title: '', where: '' }
export type NewTodo = { title: string; g?: Group }
/** Today's first to-do, always an empty one (UI-111, Xavier 24 Dec: "Have always a first empty todo with placeholder so that I
 *  can immediate start typing a todo where it will be"): a row like the others, its words a field, its place a choice.
 *  ONADD: what was added, and when it is on me. */
export function TodoNew({ onAdd }: { onAdd: (t: NewTodo, sent: Promise<unknown>) => void }) {
  const kept = todoDraft.who === me() ? todoDraft : undefined
  const [title, setTitle] = useState(kept?.title ?? '')
  const all_ = todoPlaces(), community = useCommunityName(NAME)
  const start = all_.find((g) => g.id === 'general')?.id ?? all_.find((g) => isTownChannel(g.id))?.id ?? JUST_ME
  const [picked, setPicked] = useState(kept?.where ?? '')
  const g = all_.find((x) => x.id === (picked || start))
  const where = picked === JUST_ME ? JUST_ME : g?.id ?? start
  useEffect(() => { todoDraft = { who: me(), title, where: picked } }, [title, picked])
  const last = myLastIn()
  const recent = all_.filter((x) => last.has(x.id) || x.id === start).sort((a, b) => (a.id === start ? -1 : b.id === start ? 1 : (last.get(b.id) ?? 0) - (last.get(a.id) ?? 0))).slice(0, 6)
  const rest = all_.filter((x) => !recent.includes(x))
  const label = (x: Group) => (isTownChannel(x.id) || !(x.isPod || x.closed) ? hashName(x) : x.name || x.id)
  const add = () => {
    const t = title.trim()
    if (!t || todoOver(t)) return
    onAdd({ title: t, g: where === JUST_ME ? undefined : g }, where === JUST_ME ? Promise.resolve(sendPersonalTodo(2100, [], t)) : addMyTodo(where, t))
    setTitle('')
  }
  return (
    <form className={'home-row todo-row todo-new' + (title.trim() ? ' typed' : '')} onSubmit={(e) => { e.preventDefault(); add() }}>
      <span className="check" aria-hidden="true" />
      <div className="tn-t">
        <TodoField value={title} onChange={setTitle} placeholder="A new to-do" label="A new to-do" />
        <p className="tn-in">
          <span className="tn-where">{where === JUST_ME ? 'Just me' : g ? label(g) : ''}<ChevronDownIcon />
            <select className="wd-pick" value={where} onChange={(e) => setPicked(e.target.value)} aria-label="Where the to-do goes">
              {recent.length > 0 && <optgroup label="Recent">{recent.map((x) => <option key={x.id} value={x.id}>{label(x)}</option>)}</optgroup>}
              <option value={JUST_ME}>Just me</option>
              {rest.length > 0 && <optgroup label="All channels and groups">{rest.map((x) => <option key={x.id} value={x.id}>{label(x)}</option>)}</optgroup>}
            </select>
          </span>
          <span className="wd-say">{where === JUST_ME ? 'Only you see it.' : whoSees(g, community)}</span>
        </p>
      </div>
      <button type="submit" className="tn-add" disabled={!title.trim() || todoOver(title) > 0}>Add</button>
    </form>
  )
}
