// A channel's header (the owner, 2026-11-17): the name, and under it one short subtitle (🔒/🌐 ·
// "6 active" · photos · groups: ChannelMenu.ChannelSubtitle). The line under the header only when
// something must catch the eye (ChannelLine.SummaryLine). CH-133 (23 Dec): a tap on the bar or its caret
// brings the menu down (DropMenu, the open to-do's), the scrim or Esc closes it; no drawer, no handle,
// no drag: the description, who can read it, then rows that open their own screens (ChannelMenu). Opening a channel records that you saw it (markSeen), so the
// count says how many people a message will actually reach.
import { PLACE_NAMES } from '../core/places'
import { groupLock, peopleOnly, READ_MEMBERS, readByGroup } from './readline'
import { runsGroup } from '../core/access'
import { GroupName, GroupMark } from './GroupName'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DropHead } from './DropMenu'
import { editAgain, refusedPrivate, markSeen } from '../core/actions'
import { hashName, channelIcon, displayName, group, isPublicChannel, messages, publicPeriods, recentlyActive, webPage, type Group, nameOf, emojiName, followsIt } from '../core/model'
import { isVisual } from '../core/pictures'
import { PRIMARY } from '../config'
import { dropOutbox, outboxItems, useVersion } from '../core/store'
import { me, retry, signedFetch } from '../core/sync'
import { groupCard } from '../core/cards'
import { Btn, go, navDir, Sheet, SheetOrPopover, type Anchor } from './common'
import { NotifyOptions, useNotifyRow } from './Follow'
import { guestInfo } from '../core/auth'
import { reading } from '../core/guestmode'
import { channelFacts, SummaryLine } from './ChannelLine'
import { Markdown } from './markdown'
import { useTyping, writingWords } from './Typing'
import { PeopleIcon, TodoIcon, BellIcon, Caret, ChevronDownIcon, ChevronUpIcon, GlobeIcon, ImageIcon, PodShape } from './icons'
import { encOn, isPrivateGroup } from '../core/enc/runtime'
import { LockPathSheet } from './LockPath'
import { ReadLock } from './Sealed'
import { ExpenseCount } from './ExpenseBits'

const ChannelMenu = lazy(() => import('./ChannelMenu').then((m) => ({ default: m.ChannelMenu })))

function ChannelSubtitle({ g }: { g: Group }) {
  useVersion()
  const f = channelFacts(g.id)
  const pub = isPublicChannel(g)
  // CH-133 after Xavier ("It's still too busy", 23 Dec): a channel is not locked (the globe of a public one only);
  // the second line is people and open to-dos as icons with counts (none at zero), and a public channel's
  // short address; pinned and files are rows of the menu
  const page = pub ? `${PRIMARY}/${webPage(g)!.slug}` : ''
  const place = useMemo(() => ({ h: g.id }), [g.id])
  const writers = useTyping(place)
  const people = g.members.size
  const todos = f.todos.length
  return (
    <small className="chan-sub">
      {pub && !g.isPod && !g.isProposal && <span className="sub-vis" aria-label="Public"><GlobeIcon /></span>}
      {page && <a className="sub-url" href={`https://${page}`} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>{page}</a>}
      {writers.length > 0 ? <span className="sub-writing writing-text">{writingWords(writers)}</span> : <>
      {people > 0 && <span className="sub-count sub-people" aria-label={`${people} ${followsIt(g) ? (people === 1 ? 'follower' : 'followers') : people === 1 ? 'member' : 'members'}`}><PeopleIcon />{people}</span>}
      {todos > 0 && <span className="sub-count sub-todos" aria-label={`${todos} open to-dos`}><TodoIcon />{todos}</span>}
      <ExpenseCount place={{ groupId: g.id }} /></>}
    </small>
  )
}

/** UI-99 (phones): back from a screen the menu opened lands on the channel with the menu open. The row
 *  remembers the channel; going anywhere but its own pages forgets it. */
let menuReturn = ''
let menuHome = '' // where the menu is when it isn't the channel's own address (an event)
export const leftByMenu = (id: string, home = '') => { menuReturn = id; menuHome = home } // (the feed's place: places-back.ts)
export const backToMenu = (id: string) => {
  const yes = menuReturn === id && navDir() === 'back' && typeof matchMedia === 'function' && !matchMedia('(min-width: 900px)').matches
  if (menuReturn === id) menuReturn = ''
  return yes
}
/** The same for a screen that stayed there underneath (panes/): its menu is open again when what it opened is gone. */
export function useBackToMenu(id: string, open: () => void) {
  const f = useRef(open)
  f.current = open
  useEffect(() => {
    const on = () => { const h = location.hash; if (menuReturn === id && (h === '#/c/' + encodeURIComponent(id) || h === '#/town/' + encodeURIComponent(id) || (menuHome && h === '#/' + menuHome)) && backToMenu(id)) f.current() }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [id])
}
if (typeof addEventListener === 'function') addEventListener('hashchange', () => {
  if (menuReturn && location.hash !== '#/town/' + encodeURIComponent(menuReturn) && !location.hash.startsWith('#/c/' + encodeURIComponent(menuReturn)) && !(menuHome && location.hash.startsWith('#/' + menuHome))) menuReturn = ''
})

export function ChannelHeader({ id, left, topic, onTopic, initialOpen = false, initialMid = false, welcome, sub }: {
  /** under the name, instead of its counts (the town: what the channel is about) */ sub?: string
  id: string; left: ReactNode; topic?: string; onTopic: (t?: string) => void
  /** an old link to the channel's info, or back from a screen the menu opened (UI-99): open the menu */
  initialOpen?: boolean
  /** half open (cards canvas, claim-done / join-visitor): the description, who looks after it and how
   *  many, ⌃ ⌄; the chat stays under it. Touching the chat or the composer folds it. */
  initialMid?: boolean
  /** the first open after a printed card: who is welcomed (cards canvas claim-done) */
  welcome?: 'started' | 'joined'
}) {
  useVersion()
  const g = group(id)
  const [open, setOpen] = useState(() => initialOpen || backToMenu(id))
  const [mid, setMid] = useState(initialMid && !initialOpen)
  useBackToMenu(id, () => setOpen(true))
  const rootRef = useRef<HTMLDivElement>(null)

  const was = useRef(id + '|' + initialOpen)
  useEffect(() => { const k = id + '|' + initialOpen; if (was.current !== k) { was.current = k; setOpen(initialOpen) } }, [id, initialOpen])
  useEffect(() => { setMid(initialMid && !initialOpen) }, [id, initialMid, initialOpen])
  // mid folds up as soon as the person goes for the chat or the composer (outside it)
  useEffect(() => {
    if (!mid) return
    const screen = rootRef.current?.closest('.screen')
    if (!screen) return
    const fold = (e: Event) => { const m = screen.querySelector('.gmid, .drop-head'); if (!m?.contains(e.target as Node)) setMid(false) }
    screen.addEventListener('pointerdown', fold)
    screen.addEventListener('focusin', fold)
    return () => { screen.removeEventListener('pointerdown', fold); screen.removeEventListener('focusin', fold) }
  }, [mid])
  useEffect(() => {
    const ch = group(id)
    if (ch && !(ch.isPod && ch.closed && !ch.members.has(me()))) markSeen(id)
  }, [id])
  const close = useCallback(() => setOpen(false), [])
  const toggle = () => { setMid(false); setOpen((o) => !o) }
  const title = g ? <>{g.isPod ? <GroupMark g={g} size={18} /> : g.name === PLACE_NAMES[id] ? '' : !g.isEvent && !g.isProposal && isPublicChannel(g) ? (emojiName(g.name) ? '' : '#') : channelIcon(g)} <GroupName g={g} /></> : nameOf(id)

  return (
    <div ref={rootRef} className="chead-wrap">
      {/* CH-133: the bar holds the name and a caret at its right end (no bell, no search); a tap on either
          brings the menu down, the same menu as the open to-do's (DropMenu) */}
      <DropHead open={open} onClose={close} right label={`${g ? g.name : nameOf(id)}: menu`} className="chan-drop" bar={
        <div className="topbar chead-bar">
          {left}
          <h1 className="tap" onClick={toggle} aria-expanded={open}>
            {/* a public channel's globe is in the subtitle: one globe, not two (#issues 2026-11-15) */}
            <span className="chead-name">{title}</span>
            {sub ? <small>{sub}</small> : g && !g.isEvent && <ChannelSubtitle g={g} />}
          </h1>
          {/* encrypted: a private group's lock by the name stays (belfry, 23 Dec); it opens Who can read this */}
          {isPrivateGroup(id) && encOn() && <GroupLock id={id} />}
          <SaveFailedIcon id={id} />
          <button type="button" className="icon-btn tc-caret chead-caret" aria-label={open ? 'Close the channel menu' : 'Open the channel menu'} aria-expanded={open} onClick={toggle}><Caret open={open} /></button>
        </div>}>
        <Suspense fallback={null}><ChannelMenu id={id} onPick={close} /></Suspense>
      </DropHead>
      {mid && !open && g && <GroupMid g={g} welcome={welcome} onFold={() => setMid(false)} onMore={() => { setMid(false); setOpen(true) }} />}
      <SummaryLine id={id} open={open} onToggle={toggle} topic={topic} onTopic={onTopic} />
    </div>
  )
}

/** "Steward: Lou · 8 people" (a group) or "Steward: Dev · 23 following" (a topic or channel): one line. */
export function midFacts(g: Group, mine = me()): string {
  const keeper = [...g.admins][0]
  const who = keeper ? (keeper === mine ? 'you' : displayName(keeper)) : ''
  const n = g.isPod ? g.members.size : g.reading.size || g.members.size
  const count = g.isPod ? (n === 1 ? '1 person' : `${n} people`) : `${n} following`
  return [who && 'Steward: ' + who, count].filter(Boolean).join(' · ') // (a topic too: Cards v87, onb-topic-done)
}

/** The mid part: two lines of description (More opens the whole menu), the facts, ⌃ folds, ⌄ opens. */
function GroupMid({ g, welcome, onFold, onMore }: { g: Group; welcome?: 'started' | 'joined'; onFold: () => void; onMore: () => void }) {
  // the card it was created from (its stewards can ask: GET /groups/<id>/card), for the line under the facts
  const [cardId, setCardId] = useState('')
  useEffect(() => {
    if (!runsGroup(g)) return // its own stewards (a closed group: never a belfry steward as such, MOD-9)
    let live = true
    groupCard(g.id, signedFetch).then((c) => { if (live && c) setCardId(c.id) }, () => {})
    return () => { live = false }
  }, [g.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // More only when the two-line clamp really cut the description (Xavier, Cards v73)
  const about = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = about.current?.firstElementChild as HTMLElement | null
    if (!el) { setCut(false); return }
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [g.about])
  return (
    <div className="gmid">
      {g.about && <div ref={about}><Markdown className="gmid-about" text={g.about} /></div>}
      {g.about && cut && <button className="link gmid-more" onClick={onMore}>More</button>}
      <div className="gmid-facts">{midFacts(g)}</div>
      {cardId && <div className="gmid-card">Card {cardId}: {g.isPod ? 'anyone who scans it joins here' : 'anyone who scans it can read, post and follow'}</div>}
      {welcome && <div className="gmid-welcome" role="status"><b>{g.isPod ? `Welcome to ${g.name}!` : welcome === 'started' ? `${hashName(g)} is open!` : `Welcome to ${hashName(g)}!`}</b> {g.isPod
        ? (welcome === 'started' ? 'You created it and you look after it. Say hi and share something to get it going.' : 'Say hi and share something: a photo, a tip, a question.')
        : (welcome === 'started' ? 'You created it and you look after it. Share the first tip, link or question.' : 'No introductions needed: share what you know.')}</div>}
      <div className="gmid-handle">
        <button className="icon-btn" aria-label="Fold up" onClick={onFold}><ChevronUpIcon /></button>
        <span className="gmid-bar" aria-hidden="true" />
        <button className="icon-btn" aria-label="Open more" onClick={onMore}><ChevronDownIcon /></button>
      </div>
    </div>
  )
}

/** The pull-down's words on who reads what and who can write (#issues 2026-11-15): whether every
 *  message is public and where, or members only, and whether people from outside can post. Who can READ: its
 *  e-mail address isn't here, it lives in Settings → E-mail only (Xavier, 22 Nov; belfry, 25 Dec). */
export function visibilityText(g: Group, community = ''): { title: string; lines: string[] } {
  const w = webPage(g)
  const page = w?.on ? `${PRIMARY}/${w.slug}` : ''
  const since = publicPeriods(g).at(-1)?.[0]
  const lines: string[] = []
  if (isPublicChannel(g)) {
    lines.push(`Everything posted here${since ? ` since ${new Date(since * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''} is public: anyone can read it at ${page}.`)
    lines.push(w?.posts === 'proposal' || w?.posts === 'event' ? 'Members post here; people from outside read.' : `People from outside can open a thread there; members answer here.`)
    return { title: '🌐 Public', lines }
  }
  if (peopleOnly(g)) lines.push('The people in this group can read it.')
  else {
    lines.push(`Every member of ${community || 'the community'} can read it.`)
    if (g.closed) lines.push(`Only the people in this ${g.isPod ? 'group' : 'channel'} can write.`)
  }
  if (page) lines.push(`People from outside can open a thread at ${page}: they see only their own.`)
  if (publicPeriods(g).length) lines.push(`What was posted while it was public stays readable at ${page || PRIMARY}.`)
  return { title: '🔒 ' + READ_MEMBERS, lines } // UI-89
}

/** The channel's settings that the relay or the belfry refused for good (a 9002 in the outbox,
 *  failed): a mark next to its name; tapped, what failed, Try again or Discard (the relay's
 *  version comes back). */
export function SaveFailedIcon({ id }: { id: string }) {
  useVersion()
  const [open, setOpen] = useState(false)
  const failed = outboxItems().filter((o) => o.status === 'failed' && o.kind === 9002 && o.tags.some((t) => t[0] === 'h' && t[1] === id))
  if (!failed.length) return null
  const priv = failed.some(refusedPrivate)
  const why = priv ? 'This group is private now, so it stays private' : (failed[failed.length - 1].error ?? '').replace(/^(error|blocked|invalid|restricted):\s*/, '').trim()
  return (
    // (the header around it is dragged and tapped: nothing of this reaches it, the sheet neither)
    <span className="save-failed-wrap" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="icon-btn save-failed" aria-label="The channel's settings weren't saved" onClick={() => setOpen(true)}>!</button>
      {open && (
        <Sheet title="Not saved" onClose={() => setOpen(false)}>
          <p className="save-failed-why">The new settings of this {priv ? 'group' : 'channel'} weren't saved{priv ? `. ${why}` : why ? `: ${why.replace(/[.!]$/, '')}` : ''}.</p>
          <div className="row-btns">
            <Btn className="btn ghost" onClick={async () => { for (const o of failed) await dropOutbox(o.localId); setOpen(false) }}>Discard</Btn>
            <Btn className="btn" onClick={async () => { for (const o of failed) await (refusedPrivate(o) ? editAgain(o) : retry(o.localId)); setOpen(false) }}>Try again</Btn>
          </div>
        </Sheet>
      )}
    </span>
  )
}

/** A private group's lock: the end-to-end path sketch (messages/e2e-lock-sheet), and from it Who can read this. */
function GroupLock({ id }: { id: string }) {
  const { kind } = groupLock(id), said = readByGroup(id)
  if (kind === 'unknown') return null // no lock while nobody can tell (MSG-110); the menu's row says so
  return <button className="seal-lock" aria-label={`${said}: see their devices`} title={said} onClick={(e) => { e.stopPropagation(); go(`c/${encodeURIComponent(id)}/read`) }}><ReadLock kind={kind} size={17} /></button>
}
