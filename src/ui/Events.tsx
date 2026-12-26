// An event's own screen (#/events/<link>): the channel header's pattern (one line, pulled down
// for the rest), the event's chat under it, RSVP or apply in one tap, the guest list for hosts.
// And the screen someone with no account sees when they open an event's URL in the chat.
import { EventCodes } from './EventCodes'
import { answeredHere, answerInvite, cohostError, ignoredInvites, ignoreInvite, setAnswered } from '../core/cohost'
import { CodeHelp } from './CodeHelp'
import { b64json } from '../core/b64'
import { belfryFetch, isUnreachable, plainError } from '../core/net'
import { copyText } from './LinkPair'
import { isPictureMedia } from '../core/pictures'
import { replaceHash } from '../core/nav'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BELFRY, NAME, type Backend, PRIMARY } from '../config'
import { QrImg } from './QrCode'
import { ANNOUNCE, calendar, displayName, isAnnouncement, eventByCoord, eventUrl, group, messages, profiles, type CalEvent, type Media, type Rsvp } from '../core/model'
import { useVersion } from '../core/store'
import { isLocalOnly, me } from '../core/sync'
import { reading } from '../core/guestmode'
import { attendees, CHECK_ERRORS, CheckFailed, checkedLive, demoCode, eventRoles, mayCheckIn, onTheDay, roleWord, setGroupRole } from '../core/checkin'
import { postMessage } from '../core/actions'
import { CheckInScreen, TicketCard, TicketScreen } from './CheckIn'
import { needs as ticketNeeds, requiredEvent, requiresWords, addCoHost, askVersions, eventEnd, eventStart, isPastEvent, apiTicket, refreshEvent, hiddenHost, withSales, applyFor, asks, dayInput, daysOff, formPriceTags, lastDayInput, pricesOf, isMoney, priceLabel, priceLine, type FormPrice, type Price, coHostLink, decide, eventByLink, eventLinkOf, goingList, isHost, localTz, myState, people, placesLeft, remoteEvent, rsvp, saveTicket, deleteTicket, setStatus, stillGoing, takeTicket, tickets, withdraw, fetchEvent, setPendingApplication, setUnsentApplication, setWelcomeBack, APPLY_REFUSED, unsentApplication, sendUnsentApplication, type ApiEvent, type People, type Ticket, type TicketForm } from '../core/events'
import { deleteEvent } from '../core/actions'
import { isAgent, isGuest } from '../core/invite'
import { agentOwner } from '../core/access'
import { finalizeEvent, generateSecretKey } from 'nostr-tools'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'
import { type Session } from '../core/auth'
import { kvDel } from '../core/db'
import { Avatar, back, fmtDay, go, Lightbox, openProfile, Sheet, Btn, Form, useMediaUrl, useNow, up } from './common'
import { Conversation, useCommunityName } from './Chat'
import { AnswerSheet, answerWords, ApplicationSheet, AskingRows, HostApplication, MyApplication, QuestionsForm, WithdrawSheet } from './Applications'
import { QuestionsBuilder } from './QuestionsBuilder'
import { applyThreaded, askedFor, toAnswer, ensureHostsGroup, hostsList, myAnswers, myRecord, sendAnswers, shownAnswers, forgetRecord, type AppRecord } from '../core/applications'
import { threadedApplications } from '../core/access'
import { ordersHere } from '../core/orders'
import { OrderSheet } from './OrderSheet'
import { GiftSheet, useGifts } from './GiftTickets'
import { DropHead } from './DropMenu'
import { PartTabs } from './PartTabs'
import { attendeesCsv, csvName, NOT_HERE, shortTitle } from '../core/attendeescsv'
import { EventMenu, onNow, OnNowLine, whenWords, type EventAct } from './EventTop'
import { backToMenu, useBackToMenu } from './ChannelHeader'
import { Markdown } from './markdown'
import { ShareIcon, CheckIcon, CalendarIcon, CheckCircleIcon, ExternalIcon, CloseIcon, CopyIcon, QrIcon, DocIcon, GlobeIcon, LinkIcon, MoreIcon, PencilIcon, PeopleIcon, TrashIcon, Caret, ChevronDownIcon, ChevronUpIcon, ChevronRightIcon, ImageIcon, MessageIcon, PersonPlusIcon, PinIcon, ScanIcon, TicketIcon } from './icons'
import { EventFormSheet, EventRow, DateChip, when, LABEL, severalDays, spanWords } from './Calendar'
import { addByName, attendance, checkIn, handOver, mayRemove, removeFromMeeting, removedFromMeeting } from '../core/meetings'
import { guestJoins, childrenOf, eventLink as linkOfEvent } from '../core/model'
import { Logo } from './Login'
import { CodeBoxes } from './GuestJoin'

const day = fmtDay
/** EV-15: an agent that made the event is listed as an agent ("Your agent", "<owner>'s agent", "Agent"),
 *  never "Host"; its powers stay. Everyone else: their role word (Host, Co-host, Door). */
function agentWord(e: CalEvent, k: string): string {
  const o = agentOwner(k)
  if (o) return o === me() ? 'Your agent' : `${displayName(o)}'s agent`
  return isAgent(k) || (k === e.creator && hiddenHost(e.d, k)) ? 'Agent' : ''
}
const hostWord = (e: CalEvent, k: string) => (k === e.creator && agentWord(e, k)) || roleWord(e.groupId, k, e)
const at = (e: CalEvent) => (e.allDay ? '' : ' ' + when(e).split(' – ')[0])
const ended = (e: CalEvent) => isPastEvent(e)
/** The button that takes a ticket: "Ask for a ticket · €15", "Apply" or "RSVP". */
const pickWord = (t: { closed: boolean; price?: Price | null; priced?: boolean; onSale?: boolean }) => t.priced && t.onSale === false ? 'Not on sale now' : t.price ? `Ask for a ticket · ${priceLabel(t.price)}` : t.closed ? 'Apply' : 'RSVP'
/** A ticket's prices back in the sheet: its rows, currency and VAT (from its tags). */
const formOfPrices = (t: Ticket, tz: string | undefined) => {
  const vat = t.ev?.tags.find((x) => x[0] === 'vat')
  const rows = (t.prices ?? []).map((r) => ({ amount: r.amount, from: dayInput(r.from, tz), until: lastDayInput(r.until, tz) }))
  return { prices: rows.length ? rows : [{ amount: '', from: '', until: '' }], currency: t.prices?.[0]?.currency ?? 'EUR', vat: vat ? vat[1] : t.prices?.length ? '' : '21', vatIncluded: vat?.[2] === 'included' }
}
/** What a ticket is: its price now ("€50 + 21% VAT · until 31 December 2026"), and/or how it is taken. */
const ticketSub = (t: Ticket, tz: string | undefined, open = 'Free') => { const p = priceLine(t, tz); return p ? p + (t.closed ? ' · By application' : '') : t.closed ? 'By application' : open }
const STATE_LINE: Record<string, string> = { ticket: 'You’re going', maybe: 'Maybe', cant: 'Can’t go', applied: 'Application sent: the hosts will answer', waitlist: 'On the waitlist: the hosts will tell you', declined: 'The hosts could not give you a place' }

/** The event by its URL's last part, or (older ones) by coordinate. */
export function EventScreen({ link, coord, activeThread, ticket, app, page, focus }: { /** one of its menu's pages */ page?: 'people' | 'photos'; /** opened on this message */ focus?: string; link?: string; coord?: string; activeThread?: string; ticket?: string; app?: string }) {
  useVersion()
  const found = coord ? { e: eventByCoord(coord) } : eventByLink(link ?? '')
  const e = found.e
  if (e) askVersions([e.d]) // every version of it, any author (rule B; once per page load)
  if (!e) {
    const err = 'error' in found ? found.error : undefined
    return (
      <div className="screen">
        <div className="topbar"><button className="icon-btn" aria-label="Back" onClick={() => back('events')}>‹</button><h1>Event</h1></div>
        <div className="empty">{err === 'members_only' ? 'This event is for members.' : err === 'offline' ? 'No connection to the belfry: the event opens as soon as it is back.' : err ? 'There is no such event here.' : 'Opening the event…'}</div>
      </div>
    )
  }
  if (app) return <HostAppScreen e={e} api={'api' in found ? found.api : undefined} thread={app} />
  return <EventView e={e} api={'api' in found ? found.api : undefined} activeThread={activeThread} ticketCode={ticket && /^[a-z2-7]{16}$/.test(ticket) ? ticket : undefined} page={page} focus={focus} />
}

/** A host's thread with someone who applied, as its own screen (#/events/<link>/app/<thread>): the
 *  same screen container as a channel, so the keyboard fits it like any conversation (Xavier's
 *  iPhone, 17 Dec: as an overlay over the event, the composer floated mid-screen), and a link
 *  (a notification, the guest list) opens it directly. */
function HostAppScreen({ e, api: given, thread }: { e: CalEvent; api?: ApiEvent; thread: string }) {
  useVersion()
  const link = eventLinkOf(e)
  const api = given ?? remoteEvent(link)
  const v = api?.me ?? api?.viewer ?? undefined
  const host = answeredHere(e.d) === 'accepted' || (v ? v.host : isHost(e))
  const tks = withSales(tickets(e, given), api)
  const hl = host && threadedApplications() && !e.meeting ? hostsList(link) : null
  const rec = hl?.applications.find((a) => a.thread === thread) ?? hl?.holders.find((a) => a.thread === thread)
  const close = () => back('events/' + encodeURIComponent(link))
  if (rec) return <HostApplication e={e} rec={rec} tks={tks} onClose={close} />
  return (
    <div className="screen">
      <div className="topbar"><button className="icon-btn" aria-label="Back" onClick={close}>‹</button><h1>Application</h1></div>
      <div className="empty">{hl === undefined ? 'Opening the application…' : 'This application isn’t here. Only the event’s hosts can open it.'}</div>
    </div>
  )
}

type ESheet = '' | 'codes' | 'editcodes' | 'answer' | 'withdraw' | 'people' | 'edit' | 'tickets' | 'guests' | 'qr' | 'cohost' | 'cancel' | 'take' | 'delete' | 'ticket' | 'checkin' | 'questions' | 'myanswer' | 'leave' | 'alltickets' | 'gifts'

/** The event screen (CH-133, boards events/ev133-*; docs/checkin.md §4): the bar (its name over day · place, the caret)
 *  brings down the menu (EventTop.tsx). Under it, as in the new design (docs/panes.md; Xavier, 25 Dec: "a short version
 *  of the header", 60-80 px): what I can do now, then Updates · Attendees · Chat · Photos. The facts are in the panel the
 *  bar pulls down; before I answered they are on the page too, and fold away. On the day a green line says until when. */
function EventView({ e, api: given, activeThread, ticketCode, page, focus }: { e: CalEvent; api?: ApiEvent; activeThread?: string; ticketCode?: string; page?: 'people' | 'photos'; focus?: string }) {
  useVersion()
  const community = useCommunityName(NAME)
  const [menu, setMenu] = useState(() => !page && backToMenu(e.groupId))
  const closeMenu = useCallback(() => setMenu(false), [])
  useBackToMenu(e.groupId, () => setMenu(true))
  // back from one of its own pages (Guests, Photos: the same component): the menu again (UI-99)
  const wasPage = useRef(page)
  useLayoutEffect(() => { if (wasPage.current && !page) setMenu(backToMenu(e.groupId)); wasPage.current = page }, [page, e.groupId])
  // its parts, and what it is folded to one line so the chat has the room; null: folded once I answered
  const [part, setPart] = useState<'updates' | 'chat' | 'people' | 'photos'>('chat')
  const [unfolded, setUnfolded] = useState<boolean | null>(null)
  const [sheet, setSheet] = useState<ESheet>('')
  const [ticketFor, setTicketFor] = useState<Ticket | null>(null)
  const [card, setCard] = useState(ticketCode ?? '')
  useEffect(() => { if (ticketCode) setCard(ticketCode) }, [ticketCode])
  const link = eventLinkOf(e)
  // what the belfry says about me (ticket code, roles): asked for local events too (cached a minute)
  const api = given ?? remoteEvent(link) // demo mode: never asked (remoteEvent), only what a test feeds it
  const v = api?.me ?? api?.viewer ?? undefined
  const p = people(e)
  const tks = withSales(tickets(e, given), api) // left and Buy as the belfry says (sales.md §10)
  // EV-95: the event this one is part of, and the events that are part of this one
  const parent = e.parent ? eventByCoord(e.parent) : undefined
  const parts = childrenOf(e)
  // applications with an encrypted thread (docs/event-applications.md): my record (application or holder)
  const threaded = threadedApplications() && !e.meeting
  const rec = threaded && me() ? myRecord(link) ?? null : null
  const st0 = myState(e, p, given)
  const st = rec?.kind === 'application' && st0 !== 'ticket' ? (rec.state === 'pending' || rec.state === 'approved' ? (rec.waitlist ? 'waitlist' : 'applied') : rec.state === 'declined' ? 'declined' : rec.state === 'withdrawn' ? 'none' : st0) : st0
  // back from the checkout (another tab): ask the belfry again, so "Show my ticket" comes without a reload
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') refreshEvent(link) }
    addEventListener('focus', again); document.addEventListener('visibilitychange', again)
    return () => { removeEventListener('focus', again); document.removeEventListener('visibilitychange', again) }
  }, [link])
  // the belfry's me.host when it answered (EV-14: creator and co-hosts only); accepted here = a host at once
  const host = answeredHere(e.d) === 'accepted' || (v ? v.host : isHost(e))
  // §5 "The first key": a host's app asks for the hosts group (its device then makes key n = 1)
  useEffect(() => { if (threaded && host && e.isNew) ensureHostsGroup(e.d) }, [threaded, host, e.d, e.isNew])
  const nowS = useNow(30_000)
  const g = group(e.groupId)
  const plain = tks.length === 1 && tks[0].implicit
  // Chat · Photos · People once I'm in: in the group, holding a ticket, or (the plain RSVP) having
  // answered; before that the header and the description only (docs/checkin.md §4)
  const inside = !!g && (g.members.has(me()) || g.admins.has(me()) || p.holders.has(me()) || host || (plain && !g.closed && !!e.rsvps.get(me())))
  const readOnly = !!g && g.closed && !g.members.has(me()) && !g.admins.has(me()) && !p.holders.has(me()) && !host
  const open = e.status !== 'cancelled' && !ended(e)
  const hl = host && threaded ? hostsList(link) : null
  const asking = host ? p.applications.length + (hl?.applications.filter((a) => a.state === 'pending').length ?? 0) : 0
  const going = goingList(e, p)
  const maybe = [...e.rsvps].filter(([, s]) => s === 'tentative').map(([k]) => k)
  // my ticket: the belfry's code; in demo mode one made here
  const holds = p.holders.has(me()) || (plain && e.rsvps.get(me()) === 'accepted') || !!v?.ticket
  const code = v?.ticket_code ?? (isLocalOnly() && holds ? demoCode(e.d, me()) : undefined)
  const ticketUrl = v?.ticket_url ?? (code ? `https://chat.${PRIMARY}/events/${encodeURIComponent(link)}/t/${code}` : '')
  // EV-120: the tickets I bought for others; and who has a ticket (or hosts) buys only those
  const [justPaid, setJustPaid] = useState(false)
  const gifts = useGifts(link, v, () => { setJustPaid(true); setSheet('gifts') })
  const unused = gifts.filter((i) => !i.used).length
  const forOthers = holds || host
  const canGive = (t: Ticket) => open && threaded && forOthers && !!t.checkout && ordersHere() && placesLeft(t, p) !== 0
  const myTicket = tks.find((t) => t.d === (p.holders.get(me()) ?? v?.ticket ?? ''))
  const checkedMine = checkedLive(e.groupId, me()) ?? v?.checked_in ?? null
  const may = mayCheckIn(e, v?.may_check_in)
  const holders = useMemo(() => {
    const m = new Map(p.holders)
    if (plain) for (const [k, s] of e.rsvps) if (s === 'accepted' && !m.has(k)) m.set(k, tks[0].d)
    return m
  }, [p.holders, e.rsvps, plain]) // eslint-disable-line react-hooks/exhaustive-deps
  const titles = new Map(tks.map((t) => [t.d, t.title]))
  const pick = (t: Ticket) => { setTicketFor(ticketNeeds(t) ? null : t); setSheet('take') } // EV-95: a ticket I can't take opens the list, which says what it needs
  const asked = threaded && askedFor(e, tks[0] ?? null).fields.length > 0
  const take = async () => {
    if (plain && asked) return pick(tks[0]) // EV-74: Going with questions: through /join, then the form
    if (plain && !e.remote && !isGuest(me())) return rsvp(e, 'accepted')
    if (tks.length === 1) return pick(tks[0])
    setSheet('take'); setTicketFor(null)
  }
  // a ticket's QR opened here: the code leaves the address at once (never shown, never kept)
  useEffect(() => { if (ticketCode) replaceHash('#/events/' + encodeURIComponent(link)) }, [ticketCode])

  const tz = e.tz && e.tz !== localTz() && !e.allDay ? ` (${e.tz.split('/').pop()?.replace(/_/g, ' ')})` : ''
  const mapsUrl = e.location ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(e.location)}` : ''

  const ticketBtn = code && !e.meeting ? <button className="btn ev-main ev-show-ticket" onClick={() => setSheet('ticket')}><TicketIcon /> Show my ticket</button> : null
  // someone who hasn't answered reads an open event's chat; writing comes with an answer
  const peek = !!g && plain && !g.closed && !inside && !e.remote
  const inChat = !!g && (inside || peek)
  const openFacts = unfolded ?? !(host || holds || st === 'ticket' || st === 'cant')
  // the green line while it is on, and the button it holds (then not in the strip under it too)
  const lineOn = inChat && !openFacts && onNow(e, nowS * 1000)
  const lineHas = !lineOn ? '' : may && !e.meeting && onTheDay(e) ? 'checkin' : ticketBtn && (host || st === 'ticket') ? 'ticket' : ''
  const answers = <RsvpRow e={e} p={p} tks={tks} st={st} onPick={pick} onWithdraw={() => withdraw(e)} asked={asked} />
  const control = (
    <div className="ev-control">
      {e.status === 'cancelled' ? <p className="ev-state bad"><b>Cancelled</b>{e.statusReason ? ' · ' + e.statusReason : ''}</p>
        : stillGoing(e) ? <div className="ev-still"><span>The date or the place changed. Still going?</span><Btn className="btn small" onClick={() => rsvp(e, 'accepted', p.holders.get(me()))}>Yes</Btn><Btn className="btn small ghost" onClick={() => rsvp(e, 'declined', p.holders.get(me()))}>No</Btn></div>
        : rec?.kind === 'application' && (st === 'applied' || st === 'waitlist') ? <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}><span>{STATE_LINE[st]}</span>{rec.state === 'pending' && <button className="btn small ghost" onClick={() => setSheet('withdraw')}>Withdraw</button>}</div>
        : st === 'applied' || st === 'waitlist' || st === 'declined' ? answers
        : host ? ticketBtn && lineHas !== 'ticket' && <div className="ev-mine">{ticketBtn}</div> // "Hosted by you" says it (Xavier, 25 Dec)
        : !plain && !p.holders.has(me()) && !v?.ticket ? (open ? <Btn className="btn ev-main" onClick={take}><TicketIcon /> Get tickets</Btn> : null)
        : st === 'ticket' ? lineHas !== 'ticket' && <div className="ev-mine"><span className="ev-yes"><CheckIcon /> {ended(e) ? 'You went' : 'You’re going'}</span>{ticketBtn}</div>
        : open ? answers : null}
      {rec && inside && open && (() => { const a = myAnswers(rec.thread, e.d), n = toAnswer(askedFor(e, tks.find((t) => t.d === rec.ticket) ?? null), a); return n > 0 && <button className="btn small ev-answer" onClick={() => setSheet('answer')}>{a ? (n === 1 ? 'Answer the hosts’ new question' : `Answer the hosts’ ${n} new questions`) : 'Answer the hosts’ questions'}</button> })()}
      {may && !e.meeting && onTheDay(e) && e.status !== 'cancelled' && lineHas !== 'checkin' && <button className="btn ev-checkin" onClick={() => setSheet('checkin')}><ScanIcon /> Check people in</button>}
    </div>
  )
  const giftBtn = unused > 0 && e.status !== 'cancelled' && !ended(e) ? <button type="button" className="btn small ghost ev-gifts" onClick={() => setSheet('gifts')}><TicketIcon /> {unused === 1 ? '1 link' : `${unused} links`} to give away</button> : null
  const faces = (keys: string[]) => (
    <span className="ev-faces">{keys.slice(0, 5).map((k) => <Avatar key={k} pubkey={k} size={24} />)}</span>
  )
  const hostKeys = [e.creator, ...[...e.hosts].filter((k) => k !== e.creator && eventRoles(e, k)[0] === 'cohost')]
  // the hosts line (canvas events/chat-*, 26 Nov): "Hosted by you and Ana Silva", you first; three names at most
  // ("you, Ana Silva and Ben Okafor"), else the first and "N others" ("you and 3 others"); no "You're hosting" line
  // EV-15: the belfry's hosted_by when it answered (co-hosts, else an agent's owner; never an agent), not the creator
  const shownHosts = api?.hosted_by?.length ? api.hosted_by.map((h) => h.pubkey) : hostKeys
  const hostOrder = shownHosts.includes(me()) ? [me(), ...shownHosts.filter((k) => k !== me())] : shownHosts
  const nameOfHost = (k: string) => (k === me() ? 'you' : api?.hosted_by?.find((x) => x.pubkey === k)?.name || api?.hosts?.find((x) => x.pubkey === k)?.name || displayName(k))
  const hostLine = hostOrder.length <= 3
    ? hostOrder.map((k, i) => <Fragment key={k}>{i === 0 ? '' : i === hostOrder.length - 1 ? ' and ' : ', '}<b>{nameOfHost(k)}</b></Fragment>)
    : <><b>{nameOfHost(hostOrder[0])}</b> and <b>{hostOrder.length - 1} others</b></>
  // the empty chat (events/chat-host-empty, -going-empty, -not-going): one line and at most one button, by state
  const othersGoing = going.filter((k) => !hostKeys.includes(k)).length
  const emptyChat = host && othersGoing === 0
    ? <EventEmpty line="Nobody is going yet. Invite people: they'll talk here." button="Invite people" icon={<PersonPlusIcon />} onClick={() => setSheet('qr')} />
    : host || holds || !!g?.members.has(me()) || !!g?.admins.has(me())
      ? <EventEmpty line={`${going.length || 1} ${(going.length || 1) === 1 ? 'person is' : 'people are'} going. Nobody has written yet.`} button="Say hello" icon={<MessageIcon />} hello />
      : <EventEmpty line={`Join the event to start chatting with ${hostOrder.length === 1 ? 'the host' : 'the hosts'} and other participants.`} />
  // Join online (evview-mid, -join-now, -not-going): for people going, from 1 hour before (the lead, canvas v16)
  const online = e.links.length > 0 || !!api?.online
  const startMs = eventStart(e), endMs = eventEnd(e), nowMs = nowS * 1000
  const joinNow = holds && nowMs >= startMs - 3600_000 && nowMs < endMs
  const mins = Math.round(Math.abs(nowMs - startMs) / 60_000)
  const joinWord = !holds ? 'For people going: answer Going to get the link' : nowMs >= endMs ? 'The event has ended' : !joinNow ? 'The link appears here 1 hour before'
    : nowMs < startMs ? `Starts in ${mins} min` : `Started ${mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} h`} ago`
  const PersonRow = ({ k, sub }: { k: string; sub?: string }) => (
    <button className="ev-person" onClick={() => openProfile(k, e.groupId)}><Avatar opens pubkey={k} size={32} /><span className="t"><b>{api?.hosts?.find((x) => x.pubkey === k)?.name || displayName(k)}</b>{sub && <small>{sub}</small>}</span></button>
  )

  const others = going.filter((k) => !hostKeys.includes(k) && !hostOrder.includes(k))
  // who it is and my part in it: the top of the scroll (ev133-visitor, -going, -host)
  const partsList = parts.length > 0 && <section className="ev-parts"><h3>Events in {e.title}</h3><div className="ev-list">{parts.map((c) => <EventRow key={c.coord} e={c} />)}</div></section>
  const factsOf = (inPanel: boolean) => (
    <div className="ev-facts">
      {e.cover && <Cover url={e.cover} />}
      <div className="ev-fact"><CalendarIcon /><span className="t"><b className="ev-when">{severalDays(e) ? spanWords(e) : <>{fmtDay(e.start)}{e.allDay ? '' : `, ${when(e)}`}</>}{tz}</b><small>{whenWords(e, nowS * 1000)}</small></span></div>
      {e.location ? <a className="ev-fact ev-where" href={mapsUrl} target="_blank" rel="noreferrer"><PinIcon /><span className="t"><b>{e.location}</b><small>{online ? 'and online · ' : ''}{community}</small></span></a>
        : online && <div className="ev-fact ev-where"><LinkIcon /><span className="t"><b>Online</b><small>{community}</small></span></div>}
      <button type="button" className="ev-fact ev-hosts" onClick={() => setSheet('people')} aria-label="Who hosts and who is going">
        {faces([...hostOrder, ...others].slice(0, 3))}
        <span className="t"><span>Hosted by {hostLine}</span><small>{[going.length ? `${going.length} going` : '', maybe.length ? `${maybe.length} maybe` : ''].filter(Boolean).join(' · ') || 'Nobody has answered yet'}</small></span>
      </button>
      {e.description && <EventAbout text={e.description} />}
      <div className="evr-rows">
              {parent && <button className="evr evr-partof" onClick={() => go('events/' + encodeURIComponent(linkOfEvent(parent)))}><span className="evr-t"><b>Part of {parent.title}</b><small>{fmtDay(parent.start)}</small></span><span aria-hidden="true">›</span></button>}
              {rec && inside && <button className="evr evr-app" onClick={() => go('c/' + encodeURIComponent(rec.thread))}><span className="evr-t"><b>{rec.kind === 'holder' ? 'Your answers' : 'Your application'}</b><small>Only you and the hosts</small></span><span aria-hidden="true">›</span></button>}
              {online && <div className="evr"><span className="evr-t"><b>Join online</b><small>{joinWord}</small></span>
                {joinNow && e.links[0] && <a className="btn small evr-join" href={e.links[0]} target="_blank" rel="noopener noreferrer">Join</a>}</div>}
              {e.website && <div className="evr"><span className="evr-t"><b>Event website</b><small>{e.website.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}</small></span>
                <a className="icon-btn evr-ic" href={e.website} target="_blank" rel="noopener noreferrer" aria-label="Open the event website"><ExternalIcon /></a></div>}
            </div>
      {!inPanel && partsList}
    </div>
  )
  const facts = factsOf(false)
  const base = 'events/' + encodeURIComponent(link)
  const peopleBody = e.meeting ? <div className="scroll ev-people pad-x"><MeetingPeople e={e} host={host} /></div>
    : <EventPeople e={e} p={p} holders={holders} titles={titles} may={may} plain={plain} tks={tks} host={host} threads={hl && host ? new Map([...hl.holders, ...hl.applications].filter((r) => r.pubkey).map((r) => [r.pubkey!, r])) : undefined} asking={host ? { threaded: hl?.applications.filter((a) => a.state === 'pending') ?? [], plain: p.applications, tks, onGuests: () => setSheet('guests') } : undefined} onCheckIn={() => setSheet('checkin')} />
  const act = (a: EventAct) => { if (a === 'reopen') void setStatus(e, 'scheduled'); else setSheet(a) }
  const onIt = onTheDay(e) && e.status !== 'cancelled' && !e.meeting
  const sheets = <>
      {sheet === 'people' && <PeopleSheet e={e} host={host} hostKeys={hostKeys} going={going} maybe={maybe} onInvite={() => setSheet('qr')} onClose={() => setSheet('')} />}
      {sheet === 'questions' && <QuestionsBuilder e={e} onClose={() => setSheet('edit')} onTickets={() => setSheet('tickets')} />}
      {sheet === 'edit' && <EventFormSheet edit={e} going={going.length} onTickets={() => setSheet('tickets')} onCodes={e.meeting ? undefined : () => setSheet('editcodes')} onCohosts={() => setSheet('cohost')} onQuestions={threaded && e.isNew ? () => setSheet('questions') : undefined} onClose={() => setSheet('')} onSaved={(l) => { if (l !== eventLinkOf(e)) replaceHash('#/events/' + encodeURIComponent(l)) }} />}
      {sheet === 'tickets' && <TicketsSheet e={e} onClose={() => setSheet('')} />}
      {(sheet === 'codes' || sheet === 'editcodes') && <EventCodes e={e} onClose={() => setSheet(sheet === 'codes' ? '' : 'edit')} />}
      {sheet === 'guests' && <GuestList e={e} onClose={() => setSheet('')} onOpenApp={threaded ? (r) => { setSheet(''); go('events/' + encodeURIComponent(link) + '/app/' + r.thread) } : undefined} />}
      {sheet === 'answer' && rec && <AnswerSheet e={e} rec={rec} ticket={tks.find((t) => t.d === rec.ticket) ?? null} title={rec.kind === 'holder' ? 'The hosts’ questions' : 'Edit my answers'} onClose={() => setSheet('')} />}
      {sheet === 'withdraw' && <WithdrawSheet e={e} onClose={() => setSheet('')} />}
      {sheet === 'qr' && <QrSheet url={eventUrl(e)} title="Share" name={e.title} web={e.isNew && e.visibility !== 'members'} onClose={() => setSheet('')} />}
      {sheet === 'cohost' && <CoHostSheet e={e} onClose={() => setSheet('')} />}
      {sheet === 'cancel' && <CancelSheet e={e} onClose={() => setSheet('')} />}
      {sheet === 'delete' && <DeleteSheet e={e} onClose={() => setSheet('')} />}
      {sheet === 'take' && <TakeSheet e={e} tks={tks} p={p} t={ticketFor} threaded={threaded} others={forOthers} onPick={setTicketFor} onClose={() => { setSheet(''); setTicketFor(null) }} />}
      {sheet === 'ticket' && ticketUrl && <TicketScreen e={e} url={ticketUrl} ticketTitle={myTicket && !myTicket.implicit ? myTicket.title : ''} checkedIn={checkedMine} wallet={v?.wallet} onClose={() => setSheet('')} />}
      {sheet === 'checkin' && <CheckInScreen e={e} holders={holders} titles={titles} onClose={() => setSheet('')} />}
      {sheet === 'alltickets' && <Sheet title="Tickets" onClose={() => setSheet('')}>
        {tks.map((t) => <TicketRow tz={e.tz} key={t.d} t={t} p={p} onPick={(open && st === 'none' && !host) || canGive(t) ? () => pick(t) : undefined} word={canGive(t) ? 'Buy for others' : undefined} />)}
        {host && e.isNew && !e.remote && <button type="button" className="btn ghost" onClick={() => setSheet('tickets')}><PencilIcon /> Edit tickets</button>}
      </Sheet>}
      {sheet === 'gifts' && <GiftSheet e={e} tks={tks} links={gifts} paid={justPaid} going={holds} onClose={() => { setSheet(''); setJustPaid(false) }} />}
      {sheet === 'myanswer' && <Sheet title="Your answer" onClose={() => setSheet('')}><div className="ev-control">{answers}</div></Sheet>}
      {sheet === 'leave' && <Sheet title={`Leave ${e.title}?`} onClose={() => setSheet('')}>
        <p className="hint">Your place goes to someone else. You can answer again while there is room.</p>
        <div className="row-btns two"><button type="button" className="btn ghost" onClick={() => setSheet('')}>Stay</button><Btn className="btn danger" onClick={async () => { await rsvp(e, 'declined', p.holders.get(me())); setSheet('') }}>Leave</Btn></div>
      </Sheet>}
  </>
  if (page && inside && g) return (
    <div key={page} className="screen ev-page">
      <div className="topbar"><button className="icon-btn" aria-label="Back to the event" onClick={() => up(base)}>‹</button>
        <h1>{page === 'photos' ? 'Photos' : e.meeting ? 'People' : 'Attendees'}<small>{e.title}</small></h1>
        {page === 'people' && host && !e.meeting && <button type="button" className="btn small ghost ev-guestlist" onClick={() => setSheet('guests')}>Guest list</button>}
      </div>
      <div className="ev-content">{page === 'photos' ? <EventPhotos groupId={e.groupId} readOnly={readOnly || reading()} /> : peopleBody}</div>
      {sheets}
    </div>
  )
  const short = shortTitle(e.title)
  const strip = <div className="ev-strip"><CohostBanner e={e} invite={v?.cohost_invite ?? null} />{control}{giftBtn}</div>
  const bar = (
    <div className="topbar">
      <button className="icon-btn" aria-label="Back" onClick={() => back('events')}>‹</button>
      <h1 className="tap" aria-expanded={menu} onClick={() => setMenu(!menu)}><span className="ev-name">{e.title}</span><small>{[e.meeting ? 'Meeting' : '', `${day(e.start)}${at(e) ? ',' + at(e) : ''}`, e.location || (online ? 'Online' : '')].filter(Boolean).join(' · ')}</small></h1>
      <button type="button" className="icon-btn tc-caret chead-caret" aria-label={menu ? 'Close the event menu' : 'Open the event menu'} aria-expanded={menu} onClick={() => setMenu(!menu)}><Caret open={menu} /></button>
    </div>
  )
  return (
    <div key="event" className="screen ev-screen">
      <DropHead open={menu} onClose={closeMenu} right className="ev-drop" label="Event menu" bar={bar}>
        <EventMenu e={e} inside={inside} host={host} mayCheck={may && onIt} answered={open && (st === 'ticket' || st === 'maybe' || st === 'cant')} going={open && st === 'ticket'} guests={going.length} asking={asking} tickets={plain ? 0 : tks.length} gifts={gifts.length ? (unused ? `${unused} to give away` : '') : undefined} facts={factsOf(true)} after={partsList} open={act} onPick={closeMenu} />
      </DropHead>
      {inChat && openFacts && <button type="button" className="ev-foldline" aria-expanded onClick={() => setUnfolded(false)}><span className="t">About the event</span><Caret open /></button>}
      {lineOn && <OnNowLine e={e} onCheckIn={lineHas === 'checkin' ? () => setSheet('checkin') : undefined} onTicket={lineHas === 'ticket' ? () => setSheet('ticket') : undefined} now={nowS * 1000} />}
      {card && may && <TicketCard e={e} code={card} holders={holders} titles={titles} onDone={() => setCard('')} />}
      {(inside || peek) && g ? <div className="ev-content">
        {strip /* my ticket, my answer, the door: in reach, folded or not */}
        {openFacts && <div className="scroll ev-unfolded">{facts}</div>}
        {inside && !peek && <PartTabs label="The event" on={part} onPick={(k) => { setPart(k); if (unfolded) setUnfolded(false) }}
          items={[{ k: 'updates', label: 'Updates', n: messages(e.groupId).filter((m) => isAnnouncement(m, g)).length }, { k: 'people', label: e.meeting ? 'People' : 'Attendees', n: going.length }, { k: 'chat', label: 'Chat' }, { k: 'photos', label: 'Photos' }]} />}
        {part === 'photos' && inside ? <EventPhotos groupId={e.groupId} readOnly={readOnly || reading()} /> : part === 'people' && inside ? peopleBody
          : <Conversation key={part} id={e.groupId} topic={part === 'updates' && inside ? ANNOUNCE : undefined} focus={focus} readOnly={peek || readOnly || e.remote === true && !p.holders.has(me())} activeThread={activeThread} empty={emptyChat} place={short} placeholder={`Message ${short}`} />}
      </div> : rec && !host ? <div className="ev-content"><MyApplication e={e} rec={rec} tks={tks} top={<>{facts}{strip}</>} onEdit={() => setSheet('answer')} onApplyAgain={take} /></div>
        : <div className="scroll">{facts}{strip}<div className="empty ev-closed">
          {st === 'applied' || st === 'waitlist' ? 'The event’s chat opens once the hosts give you a place.' : e.status === 'cancelled' ? 'This event is cancelled.' : 'The chat, photos and people open once you have a place.'}
        </div></div>}
      {sheets}
    </div>
  )
}

/** An event's chat with no messages yet: one line and at most one button. Say hello only puts the cursor in
 *  the composer (nothing is sent for you); the button then goes (events/chat-say-hello). */
function EventEmpty({ line, button, icon, onClick, hello = false }: { line: string; button?: string; icon?: ReactNode; onClick?: () => void; hello?: boolean }) {
  const [said, setSaid] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const sayHello = () => { setSaid(true); ref.current?.closest('.ev-content')?.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus() }
  return (
    <div className="ev-empty" ref={ref}>
      <p>{line}</p>
      {button && !said && <button className="btn ev-empty-cta" onClick={hello ? sayHello : onClick}>{icon}{button}</button>}
    </div>
  )
}

/** The description under my answer: six lines, then Show more (the conversation stays near). */
function EventAbout({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { const el = box.current; if (el && !open) setLong(el.scrollHeight > el.clientHeight + 4) }, [text, open])
  return <div className="ev-desc"><div ref={box} className={open ? '' : 'clamp'}><Markdown className="ev-about" text={text} /></div>
    {(long || open) && <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show more'}</button>}</div>
}

function Cover({ url }: { url: string }) {
  const src = useMediaUrl(url)
  return src ? <img className="evh-cover" src={src} alt="" draggable={false} /> : null
}


/** The event's photos, newest first; "Add photos" for everyone in the group. */
function CoverThumb({ url }: { url: string }) {
  const src = useMediaUrl(url)
  return src ? <img className="ev-thumb" src={src} alt="" /> : null
}
function EventPhotos({ groupId, readOnly }: { groupId: string; readOnly: boolean }) {
  useVersion()
  const images = messages(groupId).flatMap((m) => m.media).filter(isPictureMedia).reverse()
  const [open, setOpen] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const add = async (files: File[]) => {
    if (!files.length) return
    setBusy(true); setError('')
    try { await postMessage(groupId, '', files) } catch { setError('The photos could not be added. Try again.') } finally { setBusy(false) }
  }
  return (
    <div className="scroll ev-photos">
      {!readOnly && (
        <div className="pad-x ev-photos-add">
          <button className="btn ghost" disabled={busy} aria-busy={busy} onClick={() => picker.current?.click()}><ImageIcon /> {busy ? 'Adding…' : 'Add photos'}</button>
          <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(x) => { const f = [...(x.target.files ?? [])]; x.target.value = ''; void add(f) }} />
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
      {images.length ? (
        <div className="photo-grid">
          {images.map((m, i) => <PhotoThumb key={m.url + i} m={m} onOpen={() => setOpen(i)} />)}
        </div>
      ) : <div className="empty">{readOnly ? 'No photos yet.' : 'Add the first photos.'}</div>}
      {open !== null && <Lightbox images={images} start={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
function PhotoThumb({ m, onOpen }: { m: Media; onOpen: () => void }) {
  const src = useMediaUrl(m.url)
  return <button className="photo-thumb" onClick={onOpen} aria-label="Open the photo">{src && <img src={src} alt="" loading="lazy" />}</button>
}

/** SPEC 19.63: a meeting's people by status, never colour alone (a mark and a word each). */
type MStatus = 'in' | 'yes' | 'maybe' | 'no' | 'invited'
const STATUS_WORD: Record<MStatus, string> = { in: 'Checked in', yes: 'Confirmed', maybe: 'Maybe', no: 'Can’t come', invited: 'Invited' }
const STATUS_COUNT: Record<MStatus, string> = { in: 'checked in', yes: 'confirmed', maybe: 'maybe', no: 'can’t come', invited: 'invited' }
const STATUS_MARK: Record<MStatus, string> = { in: '✔', yes: '✓', maybe: '?', no: '✕', invited: '🕓' }
function meetingStatus(e: CalEvent, k: string, there: Map<string, boolean>): MStatus {
  if (there.get(k)) return 'in'
  const r = e.rsvps.get(k)
  if (r === 'accepted' || (k === e.creator && !r)) return 'yes'
  return r === 'tentative' ? 'maybe' : r === 'declined' ? 'no' : 'invited'
}
const StatusMark = ({ s }: { s: MStatus }) => <span className={'meet-mark ' + s} aria-hidden="true">{STATUS_MARK[s]} </span>

/** Hosts first (Host / Co-host / Door under the name), then Going, then Maybe. Tap → the
 *  profile; the message button opens a conversation. A check for who is in, for those who check in. */
function EventPeople({ e, p, holders, titles, may, plain, tks, host, threads, asking, onCheckIn }: { e: CalEvent; p: People; holders: Map<string, string>; titles: Map<string, string>; may: boolean; plain: boolean; tks: Ticket[]; host: boolean; /** a host or co-host only: each person's application (or a holder's answers) and its conversation, by pubkey */ threads?: Map<string, AppRecord>; /** a host: who asks to come, first in the list (Xavier 18 Dec: here with a number on the tab, not a button on the event) */ asking?: { threaded: AppRecord[]; plain: People['applications']; tks: Ticket[]; onGuests: () => void }; onCheckIn: () => void }) {
  useVersion()
  const going = goingList(e, p)
  const maybe = [...e.rsvps].filter(([, s]) => s === 'tentative').map(([k]) => k)
  const g = group(e.groupId)
  const staff = [e.creator, ...[...new Set([...(g?.admins ?? []), ...going, ...maybe, ...(g?.members ?? [])])].filter((k) => k !== e.creator && eventRoles(e, k).length > 0)]
  const rest = (keys: string[]) => keys.filter((k) => !staff.includes(k))
  const canDm = !reading()
  const [reads, setReads] = useState<AppRecord | null>(null)
  const Row = ({ k, sub }: { k: string; sub?: string }) => {
    const checked = may && holders.has(k) ? checkedLive(e.groupId, k) : undefined
    const rec = threads?.get(k)
    return (
      <div className="member ev-member">
        <button className="member-open" onClick={() => openProfile(k, e.groupId)} aria-label={`${displayName(k)}: profile`}><Avatar opens pubkey={k} /></button>
        <button className="member-name ev-member-name" onClick={() => openProfile(k, e.groupId)}>
          <span>{displayName(k)}{checked ? <span className="in-mark" title="Checked in" aria-label="checked in"> ✓</span> : null}</span>
          {sub && <small>{sub}</small>}
        </button>
        {/* Xavier, 25 Dec: the icon reads what they sent (only when they sent something), › opens the conversation between
            them and the hosts; the picture or the name, their profile (a direct message starts there) */}
        {rec?.answers_sent_at && <button className="icon-btn ev-responses" aria-label={`Read ${displayName(k)}’s ${rec.kind === 'holder' ? 'answers' : 'application'}`} title={rec.kind === 'holder' ? 'Answers' : 'Application'} onClick={() => setReads(rec)}><DocIcon /></button>}
        {rec && <button className="icon-btn ev-conv" aria-label={`Open the conversation between ${displayName(k)} and the hosts`} title="Conversation with the hosts" onClick={() => go('events/' + encodeURIComponent(eventLinkOf(e)) + '/app/' + rec.thread)}><ChevronRightIcon /></button>}
        {canDm && !rec && k !== me() && <button className="icon-btn" aria-label={`Send a direct message to ${displayName(k)}`} title={`Send a direct message to ${displayName(k)}`} onClick={() => go('dm/' + encodeURIComponent('n:' + k))}><MessageIcon /></button>}
      </div>
    )
  }
  const ticketOf = (k: string) => (plain ? '' : titles.get(holders.get(k) ?? '') ?? '')
  return (
    <div className="scroll ev-people">
      {reads && <ApplicationSheet e={e} rec={reads} tks={tks} onClose={() => setReads(null)} />}
      {asking && asking.threaded.length + asking.plain.length > 0 && <>
        <div className="section-title ev-asking-title">Asking to come <span>{asking.threaded.length + asking.plain.length}</span></div>
        {asking.threaded.map((r) => { const t = asking.tks.find((x) => x.d === r.ticket); const name = r.person?.name || (r.pubkey ? displayName(r.pubkey) : 'Someone'); return (
          <button key={r.thread} type="button" className="member ev-member ev-asking-row" onClick={() => go('events/' + encodeURIComponent(eventLinkOf(e)) + '/app/' + r.thread)} aria-label={`Open ${name}’s application`}>
            {r.pubkey ? <Avatar pubkey={r.pubkey} /> : <span className="avatar" aria-hidden="true" />}
            <span className="member-name ev-member-name"><span>{name}</span><small>{[r.waitlist ? 'Waitlist' : 'Asks to come', t && !t.implicit ? t.title : ''].filter(Boolean).join(' · ')}</small></span>
            <ChevronRightIcon />
          </button>) })}
        {asking.plain.map((a) => (
          <button key={a.pubkey} type="button" className="member ev-member ev-asking-row" onClick={asking.onGuests} aria-label={`Review ${displayName(a.pubkey)}’s application`}>
            <Avatar pubkey={a.pubkey} />
            <span className="member-name ev-member-name"><span>{displayName(a.pubkey)}</span><small>{a.waitlist ? 'Waitlist' : 'Asks to come'}</small></span>
            <ChevronRightIcon />
          </button>))}
      </>}
      {host && holders.size > 0 && <DownloadAttendees e={e} tks={tks} holders={holders} titles={titles} threads={threads} />}
      {may && onTheDay(e) && e.status !== 'cancelled' && <button className="pull-row ev-checkin-row" onClick={onCheckIn}><ScanIcon /><span className="t">Check people in<small>Scan tickets or pick from the list</small></span><ChevronRightIcon /></button>}
      <div className="section-title">Hosts</div>
      {staff.map((k) => <Row key={k} k={k} sub={hostWord(e, k) || undefined} />)}
      <div className="section-title">Going <span>{rest(going).length}</span></div>
      {rest(going).length ? rest(going).map((k) => <Row key={k} k={k} sub={ticketOf(k) || undefined} />) : <p className="hint pad-x">Nobody yet.</p>}
      {rest(maybe).length > 0 && <><div className="section-title">Maybe <span>{rest(maybe).length}</span></div>{rest(maybe).map((k) => <Row key={k} k={k} />)}</>}
    </div>
  )
}

/** A host: everyone who comes, with what they answered, as a file for a spreadsheet. Made here: the answers are
 *  encrypted for the hosts and never leave the device but in this file. */
function DownloadAttendees({ e, tks, holders, titles, threads }: { e: CalEvent; tks: Ticket[]; holders: Map<string, string>; titles: Map<string, string>; threads?: Map<string, AppRecord> }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const save = async () => {
    setNote(''); setError('')
    try {
      const { people } = await attendees(e, holders, titles, true) // the addresses go into the file and nowhere else
      let missing = 0
      const rows = people.map((x) => {
        const rec = threads?.get(x.pubkey)
        const answers = new Map<string, string>()
        if (rec) {
          const { a, form } = shownAnswers(rec.thread, x.pubkey, e.d, askedFor(e, tks.find((t) => t.d === rec.ticket) ?? null))
          if (!a && rec.answers_sent_at) missing++
          for (const f of form.fields) answers.set(f.label, !a && rec.answers_sent_at ? NOT_HERE : answerWords(f, a?.values[f.id]))
        }
        return { name: x.name || displayName(x.pubkey), email: x.email, ticket: x.ticket_title, rsvp: x.rsvp, checkedIn: x.checked_in, answers }
      })
      const u = URL.createObjectURL(new Blob([attendeesCsv(rows)], { type: 'text/csv;charset=utf-8' }))
      const a = document.createElement('a'); a.href = u; a.download = csvName(shortTitle(e.title))
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(u), 10_000)
      setNote([people.length && people.every((x) => x.email === undefined) ? 'Without e-mail addresses: this belfry doesn’t give them yet.' : '',
        missing ? `This device can’t read ${missing === 1 ? 'one person’s answers' : `${missing} people’s answers`} yet: the file says so in their place.` : ''].filter(Boolean).join(' '))
    } catch (x) { setError(plainError(x)) }
  }
  return (
    <div className="ev-csv pad-x">
      <Btn className="btn small ghost" onClick={save}><DocIcon /> Download CSV</Btn>
      {note && <p className="hint" role="status">{note}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

/** A meeting's people: the host and everyone invited, what they answered, and whether they were
 *  there; a host marks it for each (for people who don't use their phone). */
function MeetingPeople({ e, host }: { e: CalEvent; host: boolean }) {
  useVersion()
  const there = attendance(e)
  const gone = removedFromMeeting(e) // SPEC 19.63: removed by the maker or a belfry admin
  const keys = [...new Set([e.creator, ...e.invited, ...[...e.rsvps.keys()]])].filter((k) => !gone.has(k))
  // name-only accounts I made: mine to hand over (the belfry checks it too)
  const held = new Set(guestJoins(e.groupId).filter((j) => j.unsaved && j.by === me()).map((j) => j.pubkey))
  const [adding, setAdding] = useState({ name: '', email: '' })
  const [giving, setGiving] = useState<{ k: string; email: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [err, setErr] = useState('')
  // SPEC 19.63: check-in opens AT the start; before it, the maker (or a belfry admin) may remove
  const started = Date.now() >= +e.start
  const remover = mayRemove(e, false) // (the maker only: a belfry admin hosts nothing here, EV-14)
  const st = (k: string) => meetingStatus(e, k, there)
  const counts = (['in', 'yes', 'maybe', 'no', 'invited'] as const).map((s) => [s, keys.filter((k) => st(k) === s).length] as const).filter(([, n]) => n > 0)
  return (
    <section className="meet-people">
      <h3>People <span>{counts.map(([s, n]) => `${n} ${STATUS_COUNT[s]}`).join(' · ')}</span></h3>
      {keys.map((k) => (
        <div key={k} className={'meet-row' + (st(k) === 'in' ? ' there' : '')}>
          <button className="face" onClick={() => openProfile(k)} aria-label={`${displayName(k)}: profile`}><Avatar opens pubkey={k} size={32} /></button>
          <span className="t">{displayName(k)}<small><StatusMark s={st(k)} />{[hostWord(e, k), STATUS_WORD[st(k)]].filter(Boolean).join(' · ')}{held.has(k) ? ' · account held by you' : ''}</small></span>
          {host && held.has(k) && <button className="btn small ghost" onClick={() => setGiving({ k, email: '' })}>Hand over</button>}
          {host && started && <Btn className={'btn small' + (there.get(k) ? '' : ' ghost')} aria-pressed={!!there.get(k)} onClick={() => checkIn(e, k, !there.get(k))}>{there.get(k) ? '✓ Checked in' : 'Check in'}</Btn>}
          {!started && remover && k !== e.creator && <button className="icon-btn meet-remove" aria-label={`Remove ${displayName(k)}`} onClick={() => setRemoving(k)}><CloseIcon /></button>}
        </div>
      ))}
      {removing && (
        <Sheet title={`Remove ${displayName(removing)}?`} onClose={() => setRemoving(null)}>
          <p className="hint">They are no longer invited to {e.title}.</p>
          <Btn className="btn danger" onClick={async () => { setErr(''); try { await removeFromMeeting(e, removing); setRemoving(null) } catch (y) { setErr(plainError(y)) } }}>Remove</Btn>
          <button className="btn ghost" onClick={() => setRemoving(null)}>Cancel</button>
        </Sheet>
      )}
      {giving && (
        <Form className="row meet-give" onSubmit={async (x) => { x.preventDefault(); setErr(''); try { await handOver(e.groupId, giving.k, giving.email); setGiving(null) } catch (y) { setErr(plainError(y)) } }}>
          <input className="input" type="email" autoFocus placeholder={`${displayName(giving.k)}'s e-mail`} value={giving.email} onChange={(x) => setGiving({ ...giving, email: x.target.value })} aria-label="Their e-mail" />
          <button className="btn small" disabled={!/^\S+@\S+\.\S+$/.test(giving.email.trim())}>Give it</button>
        </Form>
      )}
      {host && (
        <Form className="row meet-add" onSubmit={async (x) => { x.preventDefault(); setErr(''); try { await addByName(e, { name: adding.name, ...(adding.email.trim() ? { email: adding.email.trim() } : {}) }); setAdding({ name: '', email: '' }) } catch (y) { setErr(plainError(y)) } }}>
          <input className="input" placeholder="Add someone by name" value={adding.name} maxLength={100} onChange={(x) => setAdding({ ...adding, name: x.target.value })} aria-label="Their name" />
          <input className="input" type="email" placeholder="E-mail (optional)" value={adding.email} onChange={(x) => setAdding({ ...adding, email: x.target.value })} aria-label="Their e-mail (optional)" />
          <button className="btn small ghost" disabled={!adding.name.trim()}>Add</button>
        </Form>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  )
}

/** Going / Maybe / Can't go (the plain RSVP), or the ticket you hold, or your application. */
function RsvpRow({ e, p, tks, st, onPick, onWithdraw, asked }: { e: CalEvent; p: People; tks: Ticket[]; st: string; onPick: (t: Ticket) => void; onWithdraw: () => unknown; /** EV-74: Going goes through /join (the thread), then the form */ asked?: boolean }) {
  const held = p.holders.get(me())
  const plain = tks.length === 1 && tks[0].implicit && !e.remote && !isGuest(me())
  if (st === 'applied' || st === 'waitlist')
    return <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}><span>{st === 'applied' && tks.find((t) => t.d === p.applications.find((a) => a.pubkey === me())?.ticket)?.priced ? 'Waiting for the host to confirm your payment' : STATE_LINE[st]}</span><Btn className="btn small ghost" onClick={onWithdraw}>Withdraw</Btn></div>
  if (st === 'declined') return <p className="hint">{STATE_LINE.declined}.</p>
  if (!plain && !held && st === 'none' && tks.length === 1 && ticketNeeds(tks[0])) return <p className="hint"><NeedsLine t={tks[0]} /></p>
  if (!plain && !held && st === 'none')
    return <div className="rsvp">{tks.length === 1 && tks[0].checkout && !ordersHere() ? <BuyLink href={tks[0].checkout} className="on" /> : tks.length === 1 && tks[0].checkout ? <button className="on" onClick={() => onPick(tks[0])}>Buy</button> : tks.length === 1 ? <button className="on" onClick={() => onPick(tks[0])}>{pickWord(tks[0])}</button> : <button className="on" onClick={() => onPick(tks[0])}>Pick a ticket</button>}</div>
  const mine = e.rsvps.get(me()) ?? (held ? 'accepted' : undefined)
  return (
    <div className="rsvp">
      {(['accepted', 'tentative', 'declined'] as Rsvp[]).map((s) => (
        <Btn key={s} className={mine === s ? 'on' : !mine && s === 'accepted' ? 'first' : ''} aria-pressed={mine === s} onClick={() => (s === 'accepted' && asked && !held && mine !== 'accepted' ? onPick(tks[0]) : rsvp(e, s, held))}>{LABEL[s]}</Btn>
      ))}
    </div>
  )
}

/** "Buy" (sales.md §10, board events/get-tickets): the community's checkout page, in the browser. */
function BuyLink({ href, className = 'btn small' }: { href: string; className?: string }) {
  return <a className={className + ' buy'} href={href} target="_blank" rel="noopener noreferrer" aria-label="Buy, opens the ticket page in the browser" onClick={(x) => x.stopPropagation()}>Buy <ExternalIcon /></a>
}

/** EV-95: "For people with <ticket | a ticket> to <event>", the event as a link; nothing when I qualify. */
function NeedsLine({ t }: { t: Ticket }) {
  const n = ticketNeeds(t)
  if (!n) return null
  if (!n.title || !n.link) return <span className="t-needs">{n.words}</span>
  return <span className="t-needs">For people with {n.ticket || 'a ticket'} to <a href={'#/events/' + encodeURIComponent(n.link)} onClick={(x) => x.stopPropagation()}>{n.title}</a></span>
}

function TicketRow({ t, tz, p, word = 'Buy', onPick: pickIt }: { /** what Buy says */ word?: string; t: Ticket; /** the event's */ tz?: string; p: People; onPick?: () => void }) {
  const left = placesLeft(t, p)
  const full = left === 0
  const onPick = ticketNeeds(t) ? undefined : pickIt // no Get / Buy / Apply for someone without the ticket it needs
  return (
    <div className="ticket-row">
      <div className="t"><b>{t.title}</b>
        <small>{ticketSub(t, tz)}{t.members ? ' · Members only' : ''}{left !== undefined ? ` · ${left} left` : ''}</small>
        {t.summary && <small>{t.summary}</small>}
        {ticketNeeds(t) && <small><NeedsLine t={t} /></small>}
      </div>
      {onPick && (t.checkout && !full && ordersHere() ? <button className="btn small" onClick={onPick}>{word}</button>
        : t.checkout && !full ? <BuyLink href={t.checkout} />
        : <button className="btn small" disabled={t.priced && t.onSale === false} onClick={onPick}>{full ? 'Waitlist' : t.priced && t.onSale === false ? 'Not on sale' : t.price ? 'Ask' : pickWord(t)}</button>)}
    </div>
  )
}

/** Take a ticket in one tap, or answer its question, or join its waitlist. */
function TakeSheet({ e, tks, p, t, threaded, others, onPick, onClose }: { /** only tickets for others (EV-120) */ others?: boolean; e: CalEvent; tks: Ticket[]; p: People; t: Ticket | null; threaded?: boolean; onPick: (t: Ticket) => void; onClose: () => void }) {
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [clientId] = useState(() => crypto.randomUUID())
  const [joined, setJoined] = useState<{ thread: string; hosts: string } | null>(null)
  const member = !isGuest(me()) && !e.remote
  if (!t)
    return (
      <Sheet title="Pick a ticket" onClose={onClose}>
        {tks.map((x) => <TicketRow tz={e.tz} key={x.d} t={x} p={p} onPick={() => onPick(x)} />)}
      </Sheet>
    )
  const left = placesLeft(t, p)
  const waitlist = left === 0
  const needs = asks(t) || waitlist
  if (t.members && !member)
    return <Sheet title={t.title} onClose={onClose}><p>This ticket is for members of {NAME}.</p><button className="btn" onClick={onClose}>OK</button></Sheet>
  // EV-73 / EV-74: a ticket bought on the checkout page, ordered here (the hosts' questions before paying)
  if (threaded && t.checkout && !waitlist && ordersHere()) return <OrderSheet e={e} t={t} p={p} others={others} onClose={onClose} onChange={tks.length > 1 ? () => onPick(null as unknown as Ticket) : undefined} />
  const link = eventLinkOf(e)
  // §4 / §4b: with threads, an application (or a waitlist) sends the hosts' questions into the thread
  if (threaded && (needs || joined)) {
    const form = askedFor(e, t)
    return (
      <Sheet title={joined ? 'The hosts’ questions' : waitlist ? `Waitlist: ${t.title}` : `Apply: ${t.title}`} onClose={onClose}>
        {!joined && <button type="button" className="row qf-ticket" onClick={() => onPick(null as unknown as Ticket)}><span className="t"><b>{t.title}</b><small>{t.price ? priceLine(t, e.tz) : t.summary || 'A free place'}</small></span>{tks.length > 1 && <span className="link">Change</span>}</button>}
        {waitlist && <p className="hint">It is full. The hosts may make an exception.</p>}
        <QuestionsForm form={form} lock="Only the hosts can read your answers. Encrypted end to end." submit={joined ? 'Send my answers' : waitlist ? 'Join the waitlist' : 'Send my application'}
          onSubmit={async (v) => {
            const rec = joined ?? await applyThreaded(e, t.d, [], clientId)
            if (form.fields.length) await sendAnswers(link, rec, e, t.d, form, v)
            forgetRecord(link); onClose()
          }} />
      </Sheet>
    )
  }
  return (
    <Sheet title={waitlist ? `Waitlist: ${t.title}` : t.closed && !t.priced ? `Apply: ${t.title}` : t.title} onClose={onClose}>
      <Form onSubmit={async (x) => {
        x.preventDefault(); setError('')
        try {
          if (needs) await applyFor(e, t, answer.trim(), waitlist)
          else {
            const j = await takeTicket(e, t, !!threaded && askedFor(e, t).fields.length > 0)
            // EV-74 (c): Going on an event with questions: the form at once, into the thread /join made
            if (threaded && j?.thread && j.hosts && askedFor(e, t).fields.length) { setJoined({ thread: j.thread, hosts: j.hosts }); return }
          }
          onClose()
        } catch (err) { setError(plainError(err)) }
      }}>
        {t.closed && !waitlist && <p className="apply-q">{t.prompt || 'Why would you like to come?'}</p>}
        {waitlist && <p className="hint">It is full. Leave a word for the hosts: they may make an exception.</p>}
        {t.price && !waitlist && <p className="ticket-price"><b>{priceLine(t, e.tz)}</b> · you pay the hosts; once they confirm your payment, the place is yours.</p>}
        {needs && <textarea className="input" rows={4} autoFocus value={answer} maxLength={2000} placeholder={waitlist || !t.closed ? 'A word for the hosts (optional)' : 'Your answer'} onChange={(x) => setAnswer(x.target.value)} />}
        {!needs && <p>{t.summary || 'A free place.'}{left !== undefined ? ` ${left} left.` : ''}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div style={{ height: 12 }} />
        <button className="btn" disabled={t.closed && !waitlist && !answer.trim()}>{waitlist ? 'Join the waitlist' : t.price ? `Ask for a ticket · ${priceLabel(t.price)}` : t.closed ? 'Send my application' : 'RSVP'}</button>
      </Form>
    </Sheet>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return <button className="btn small ghost" onClick={async () => { await copyText(text); setDone(true); setTimeout(() => setDone(false), 1500) }}>{done ? 'Copied' : label}</button>
}

/** A QR code is a button: it opens full width on white with the URL under it. */
function QrSheet({ url, title, name, web, onClose }: { url: string; title: string; /** what the phone's share sheet calls it */ name?: string; /** it has a public page to open */ web?: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="qr-full"><QrImg value={url} cellSize={8} alt={`QR code for ${url}`} /></div>
      {/* Xavier (25 Nov): the address on one line, scrolling sideways, a small copy icon beside it */}
      <div className="qr-url">
        <code tabIndex={0} aria-label={url}>{url.replace(/^https:\/\//, '')}</code>
        <button className="icon-btn qr-copy" aria-label={copied ? 'Copied' : 'Copy the link'} onClick={() => { void copyText(url); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? <span className="evr-copied">Copied</span> : <CopyIcon />}</button>
      </div>
      <p className="hint">Show it to someone: their camera opens the page.</p>
      {name && <div className="act-group">
        {!!(navigator as { share?: unknown }).share && <button type="button" className="act qr-share" onClick={() => { void navigator.share({ title: name, url }).catch(() => { /* closed */ }) }}><ShareIcon /><span>Share…</span></button>}
        {web && <button type="button" className="act qr-web" onClick={() => window.open(url, '_blank', 'noopener')}><GlobeIcon /><span>Open the public page</span></button>}
      </div>}
    </Sheet>
  )
}

function CoHostSheet({ e, onClose }: { e: CalEvent; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [qr, setQr] = useState(false)
  useEffect(() => { coHostLink(e).then(setUrl, (x) => setError(plainError(x))) }, [e.d])
  if (qr && url) return <QrSheet url={url} title="Co-host invitation link" onClose={onClose} />
  return (
    <Sheet title="Co-host invitation link" onClose={onClose}>
      <p className="hint">For one person, for a day. Whoever opens it becomes a host: they edit the event and answer applications. Someone new saves an e-mail first.</p>
      {error ? <p className="error">{error}</p> : url ? <><code className="ev-link">{url}</code><div className="row" style={{ gap: 8, marginTop: 10 }}><CopyButton text={url} label="Copy link" /><button className="btn small ghost" onClick={() => setQr(true)}>QR code</button></div></> : <p role="status">Making the link…</p>}
    </Sheet>
  )
}

function CancelSheet({ e, onClose }: { e: CalEvent; onClose: () => void }) {
  const [reason, setReason] = useState('')
  return (
    <Sheet title="Cancel the event?" onClose={onClose}>
      <Form onSubmit={async (x) => { x.preventDefault(); await setStatus(e, 'cancelled', reason.trim()); onClose() }}>
        <p className="hint">Everyone with a place or an application is told by e-mail when they gave one. You can reopen it later.</p>
        <label className="field"><span>A line for the guests (optional)</span><textarea className="input" rows={3} value={reason} maxLength={500} onChange={(x) => setReason(x.target.value)} /></label>
        <div className="row-btns"><button type="button" className="btn ghost" onClick={onClose}>Keep it</button><button className="btn danger">Cancel the event</button></div>
      </Form>
    </Sheet>
  )
}

function DeleteSheet({ e, onClose }: { e: CalEvent; onClose: () => void }) {
  return (
    <Sheet title="Delete this event?" onClose={onClose}>
      <p className="hint">It disappears for everyone; its chat stays. To tell the guests, cancel it instead.</p>
      <div className="row-btns"><button type="button" className="btn ghost" onClick={onClose}>Keep it</button><Btn className="btn danger" onClick={async () => { await deleteEvent(e); onClose(); go('events') }}>Delete</Btn></div>
    </Sheet>
  )
}

/** Ticket types: no price in v1. None = the plain RSVP. */
function TicketsSheet({ e, onClose }: { e: CalEvent; onClose: () => void }) {
  useVersion()
  const list = tickets(e).filter((t) => !t.implicit)
  const [editing, setEditing] = useState<TicketForm | null>(null)
  const [before, setBefore] = useState<TicketForm>() // as the sheet opened: only what differs is written
  const money = editing ? formPriceTags(editing, e.tz) : { tags: [] as string[][] }
  const shown = editing && !money.error ? priceLine(pricesOf(money.tags), e.tz) : ''
  const off = editing && !money.error ? daysOff(pricesOf(money.tags).prices, e.tz) : []
  // EV-95: "Only for people with a ticket to <parent>" (the event's parent; a condition on another event stays as it is)
  const parent = e.parent ? eventByCoord(e.parent) : undefined
  const req = editing?.requires ?? null
  const reqEvent = req ? requiredEvent(req) : undefined
  const other = !!req && (!parent || reqEvent?.coord !== parent.coord) // written for another event than the parent
  const parentTickets = parent ? tickets(parent).filter((x) => !x.implicit) : []
  const formOfRequires = (t: Ticket) => (t.requires?.event ? { event: t.requires.event, ticket: t.requires.ticket ?? '' } : null)
  if (editing) return (
    <Sheet title={editing.id ? 'Edit the ticket' : 'New ticket'} onClose={onClose}>
      <Form onSubmit={async (x) => { x.preventDefault(); await saveTicket(e, editing, before); setEditing(null) }}>
        <label className="field"><span>Name</span><input className="input" autoFocus value={editing.title} maxLength={120} placeholder="e.g. Standard, Speaker, Volunteer" onChange={(x) => setEditing({ ...editing, title: x.target.value })} /></label>
        <label className="field"><span>Summary</span><input className="input" value={editing.summary} maxLength={300} onChange={(x) => setEditing({ ...editing, summary: x.target.value })} /></label>
        <label className="field"><span>How many places</span><input className="input" inputMode="numeric" placeholder="No limit" value={editing.quantity} onChange={(x) => setEditing({ ...editing, quantity: x.target.value.replace(/\D/g, '') })} /></label>
        {/* prices (Xavier, 2026-11-18): an amount, optionally for a while (from / until), in Euros
            (with VAT: 21% on top by default), Hours or a label of the host's own */}
        <div className="field price-head"><span>Price</span>
          <select className="input" aria-label="Currency" value={['EUR', 'HOUR'].includes(editing.currency) ? editing.currency : 'other'} onChange={(x) => setEditing({ ...editing, currency: x.target.value === 'other' ? '' : x.target.value })}>
            <option value="EUR">Euros</option><option value="HOUR">Hours</option><option value="other">Other…</option>
          </select>
        </div>
        {!['EUR', 'HOUR'].includes(editing.currency) && <label className="field"><span>Paid in</span><input className="input" autoFocus maxLength={12} placeholder="e.g. tokens" value={editing.currency} onChange={(x) => setEditing({ ...editing, currency: x.target.value.replace(/[^\p{L}\p{N} ]/gu, '') })} /></label>}
        <div className="price-rows">
          {editing.prices.map((r, i) => {
            const put = (patch: Partial<FormPrice>) => setEditing({ ...editing, prices: editing.prices.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
            return (
              <div key={i} className="price-row">
                <input className="input" inputMode="decimal" aria-label={i ? `Price ${i + 1}` : 'Price'} placeholder="Free" value={r.amount} onChange={(x) => put({ amount: x.target.value.replace(/[^\d.,]/g, '') })} />
                <label className="price-date"><span>From</span><input className="input" type="date" aria-label={`From (price ${i + 1})`} value={r.from} onChange={(x) => put({ from: x.target.value })} /></label>
                <label className="price-date"><span>Until</span><input className="input" type="date" aria-label={`Until (price ${i + 1})`} value={r.until} onChange={(x) => put({ until: x.target.value })} /></label>
                {editing.prices.length > 1 && <button type="button" className="icon-btn" aria-label={`Remove price ${i + 1}`} onClick={() => setEditing({ ...editing, prices: editing.prices.filter((_, j) => j !== i) })}><TrashIcon /></button>}
              </div>
            )
          })}
          <button type="button" className="link price-add" onClick={() => setEditing({ ...editing, prices: [...editing.prices, { amount: '', from: '', until: '' }] })}>＋ Add a price (e.g. early bird until a date)</button>
        </div>
        {isMoney(editing.currency) && money.tags.length > 0 && (
          <div className="vat-row">
            <label className="vat-rate"><input className="input" inputMode="decimal" aria-label="VAT rate" placeholder="0" value={editing.vat} onChange={(x) => setEditing({ ...editing, vat: x.target.value.replace(/[^\d.,]/g, '') })} /><span>% VAT</span></label>
            <label className="toggle"><input type="checkbox" checked={editing.vatIncluded} onChange={(x) => setEditing({ ...editing, vatIncluded: x.target.checked })} /> Price includes VAT</label>
          </div>
        )}
        {money.error && <p className="error" style={{ marginTop: -4 }}>{money.error}</p>}
        {!money.error && money.tags.length > 0 && <p className="hint" style={{ marginTop: -4 }}>{shown ? <><b>{shown}</b> · </> : null}People ask for it; they pay you, and you mark them paid to give them their place.{editing.prices.some((r) => r.amount && (r.from || r.until)) && !editing.prices.some((r) => r.amount && !r.from && !r.until) ? ' Outside its dates it is not on sale.' : ''}</p>}
        {off.length > 0 && <p className="price-off" role="status">Not on sale {off.map((d) => (d.includes(' to ') ? 'from ' : 'on ') + d).join(', ')}.</p>}
        <div className="choice" style={{ marginTop: 4 }}>
          <button type="button" className={!editing.closed ? 'on' : ''} onClick={() => setEditing({ ...editing, closed: false })}><b>Open</b><small>{money.tags.length ? 'Anyone can ask for it' : 'One tap and you’re in'}</small></button>
          <button type="button" className={editing.closed ? 'on' : ''} onClick={() => setEditing({ ...editing, closed: true })}><b>Needs an application</b><small>Hosts approve</small></button>
        </div>
        {editing.closed && <label className="field"><span>The question applicants answer</span><textarea className="input" rows={2} value={editing.prompt} placeholder="Why would you like to come?" onChange={(x) => setEditing({ ...editing, prompt: x.target.value })} /></label>}
        <label className="toggle"><input type="checkbox" checked={editing.members} onChange={(x) => setEditing({ ...editing, members: x.target.checked })} /> Members only (shown to everyone, taken by members)</label>
        {(parent || req) && <label className="toggle tk-requires"><input type="checkbox" checked={!!req} onChange={(x) => setEditing({ ...editing, requires: x.target.checked && parent ? { event: parent.coord, ticket: '' } : null })} /> Only for people with a ticket to {other ? reqEvent?.title ?? 'another event' : parent?.title}</label>}
        {req && !other && parentTickets.length > 0 && <label className="field tk-requires-which"><span>Which ticket</span>
          <select className="input" aria-label="Which ticket" value={parentTickets.find((x) => x.d === req.ticket || x.id === req.ticket)?.d ?? ''} onChange={(x) => setEditing({ ...editing, requires: { event: parent!.coord, ticket: x.target.value } })}>
            <option value="">Any ticket</option>{parentTickets.map((x) => <option key={x.d} value={x.d}>{x.title}</option>)}
          </select></label>}
        <button className="btn" disabled={!editing.title.trim() || !!money.error}>Save the ticket</button>
      </Form>
    </Sheet>
  )
  return (
    <Sheet title="Tickets" onClose={onClose}>
      {list.length === 0 && <p className="hint">No tickets: anyone who may see the event RSVPs in one tap, without a limit. Add a ticket for a limit, an application or a members-only place.</p>}
      {list.map((t) => (
        <div key={t.d} className="ticket-row">
          <div className="t"><b>{t.title}</b><small>{ticketSub(t, e.tz, 'Open')}{t.members ? ' · Members only' : ''}{t.quantity !== undefined ? ` · ${t.quantity} places` : ''}{t.requires ? ` · With a ticket to ${requiredEvent(t.requires)?.title ?? 'another event'}` : ''}</small></div>
          <button className="icon-btn" aria-label={`Edit ${t.title}`} onClick={() => { const f: TicketForm = { requires: formOfRequires(t), id: t.id, title: t.title, summary: t.summary, quantity: t.quantity === undefined ? '' : String(t.quantity), closed: t.closed, prompt: t.prompt, members: t.members, position: t.position, ...formOfPrices(t, e.tz) }; setBefore(f); setEditing(f) }}><PencilIcon /></button>
          <Btn className="icon-btn" aria-label={`Delete ${t.title}`} onClick={() => deleteTicket(e, t)}><TrashIcon /></Btn>
        </div>
      ))}
      <div style={{ height: 8 }} />
      <button className="btn ghost" onClick={() => setEditing({ title: '', summary: '', quantity: '', closed: false, prompt: '', members: false, position: list.length + 1, prices: [{ amount: '', from: '', until: '' }], currency: 'EUR', vat: '21', vatIncluded: false })}>＋ Add a ticket</button>
    </Sheet>
  )
}

type GTab = 'going' | 'asking' | 'waitlist' | 'other'
/** Hosts: who is going, who asks, the waitlist, the rest. Approve, decline, make a co-host. */
function GuestList({ e, onClose, onOpenApp }: { e: CalEvent; onClose: () => void; /** threaded applications: a row opens the person's thread */ onOpenApp?: (r: AppRecord) => void }) {
  useVersion()
  const p = people(e)
  const threadedAsking = onOpenApp ? (hostsList(eventLinkOf(e))?.applications.filter((a) => a.state === 'pending').length ?? 0) : 0
  const [tab, setTab] = useState<GTab>(p.applications.some((a) => !a.waitlist) || threadedAsking ? 'asking' : 'going')
  const going = goingList(e, p)
  const asking = p.applications.filter((a) => !a.waitlist)
  const waiting = p.applications.filter((a) => a.waitlist)
  const other = [...e.rsvps].filter(([k, s]) => s !== 'accepted' && !going.includes(k)).map(([k]) => k)
  const tks = tickets(e)
  const titleOf = (d?: string) => { const t = tks.find((x) => x.d === d); return t ? t.title + (t.price ? ' · ' + priceLabel(t.price) : '') : '' }
  const name = (k: string) => profiles().get(k)?.name ?? displayName(k)
  const Person = ({ k, sub, children }: { k: string; sub?: string; children?: ReactNode }) => (
    <div className="member guest-row">
      <button className="face" onClick={() => openProfile(k)} aria-label={`${name(k)}: profile`}><Avatar opens pubkey={k} /></button>
      <div style={{ flex: 1, minWidth: 0 }}><div>{name(k)}{e.hosts.has(k) && <span className="badge">Host</span>}{isGuest(k) && <span className="badge">Guest</span>}</div>{sub && <small className="hint">{sub}</small>}</div>
      {children}
    </div>
  )
  // a call through the belfry that fails says so (it was silent: the lead's audit 2026-12-04)
  const [fail, setFail] = useState('')
  const said = (x: unknown) => setFail(x instanceof Error && x.message ? x.message : 'That did not work. Try again.')
  const Decide = ({ a }: { a: (typeof p.applications)[number] }) => (
    <span className="row" style={{ gap: 6 }}>
      <Btn className="btn small" onClick={() => { setFail(''); return decide(e, a.pubkey, 'approve', a.ticket, a.ev).catch(said) }}>{tks.find((t) => t.d === a.ticket)?.priced && !a.waitlist ? 'Mark paid and admit' : 'Approve'}</Btn>
      <Btn className="btn small ghost" onClick={() => { setFail(''); return decide(e, a.pubkey, 'decline').catch(said) }}>Decline</Btn>
    </span>
  )
  return (
    <Sheet title="Guest list" onClose={onClose}>
      <div className="seg">
        {([['going', `Going ${going.length}`], ['asking', `Asking ${asking.length + threadedAsking}`], ['waitlist', `Waitlist ${waiting.length}`], ['other', 'Others']] as [GTab, string][]).map(([k, l]) =>
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {fail && <div className="error" role="alert">{fail}</div>}
      <div className="guest-list">
        {tab === 'going' && (going.length ? going.map((k) => (
          <Person key={k} k={k} sub={titleOf(p.holders.get(k))}>
            {!e.hosts.has(k) && !isGuest(k) && !e.remote && <Btn className="btn small ghost" onClick={() => { setFail(''); return Promise.resolve(addCoHost(e, k)).catch(said) }}>Make co-host</Btn>}
          </Person>)) : <p className="hint">Nobody yet.</p>)}
        {tab === 'asking' && onOpenApp && <AskingRows e={e} tks={tks} onOpen={onOpenApp} />}
        {tab === 'asking' && (asking.length ? asking.map((a) => <Person key={a.pubkey} k={a.pubkey} sub={`${titleOf(a.ticket)}${a.answer ? ' · “' + a.answer.slice(0, 200) + '”' : ''}`}><Decide a={a} /></Person>) : !onOpenApp && <p className="hint">No applications waiting.</p>)}
        {tab === 'waitlist' && (waiting.length ? waiting.map((a) => <Person key={a.pubkey} k={a.pubkey} sub={`${titleOf(a.ticket)}${a.answer ? ' · “' + a.answer.slice(0, 200) + '”' : ''}`}><Decide a={a} /></Person>) : <p className="hint">Nobody on the waitlist.</p>)}
        {tab === 'other' && (<>
          {other.map((k) => <Person key={k} k={k} sub={LABEL[e.rsvps.get(k)!]} />)}
          {[...p.declined].map((k) => <Person key={k} k={k} sub="Declined" />)}
          {!other.length && !p.declined.size && <p className="hint">Nobody.</p>}
        </>)}
      </div>
    </Sheet>
  )
}

/** In the drawer: the events I host or have a place at, upcoming and up to 30 days after. */
// ---- someone with no account opens an event's URL in the chat -----------------------------

const VISIT_KEY = 'belfry-event-key'
function keyFor(link: string): Uint8Array {
  try { const k = JSON.parse(localStorage.getItem(VISIT_KEY) ?? 'null'); if (k?.link === link && /^[0-9a-f]{64}$/.test(k.sk)) return hexToBytes(k.sk) } catch { /* none */ }
  const sk = generateSecretKey()
  try { localStorage.setItem(VISIT_KEY, JSON.stringify({ link, sk: bytesToHex(sk) })) } catch { /* private mode */ }
  return sk
}

const DEMO: ApiEvent = {
  d: '2026-demo01', coord: '31923:' + 'a'.repeat(64) + ':2026-demo01', kind: 31923, group: 'ev-2026-demo01', link: 'garden-day', url: '', title: 'Garden day',
  description: 'We plant **beans** and share lunch.', all_day: false, start: new Date(Date.now() + 5 * 86400e3).toISOString(), end: new Date(Date.now() + 5 * 86400e3 + 3 * 3600e3).toISOString(),
  tz: 'Europe/Brussels', location: 'The community garden', online: false, links: [], cover: null, visibility: 'public', status: 'scheduled', status_reason: '',
  hosts: [{ pubkey: 'a'.repeat(64), name: 'Ana' }], going: 12, community: NAME, me: null,
  tickets: [
    { d: '2026-demo01:std', id: 'std', title: 'Standard', summary: 'A place for the day', quantity: 30, left: 18, closed: false, prompt: '', members: false, position: 1, implicit: false },
    { d: '2026-demo01:sp', id: 'sp', title: 'Workshop host', summary: '', quantity: null, left: null, closed: true, prompt: 'What would you show?', members: false, position: 2, implicit: false },
    { d: '2026-demo01:sup', id: 'sup', title: 'Supporter', summary: '', quantity: 20, left: 12, closed: false, prompt: '', members: false, position: 3, implicit: false,
      price: { amount: '50', currency: 'EUR', vat: '21', vat_included: false }, can_pay: true, checkout_url: `https://${PRIMARY}/tickets?event=garden-day&ticket=2026-demo01%3Asup` },
  ],
}

/** A call signed by the visitor's own key: the answer and its HTTP status (codes, never the server's text). */
async function callWith(sk: Uint8Array, url: string, body: unknown): Promise<{ status: number; j: Record<string, unknown> }> {
  const text = JSON.stringify(body)
  const auth = finalizeEvent({ kind: 27235, content: '', created_at: Math.floor(Date.now() / 1000), tags: [['u', url], ['method', 'POST'], ['payload', bytesToHex(sha256(new TextEncoder().encode(text)))]] }, sk)
  const r = await belfryFetch(url, { method: 'POST', headers: { Authorization: 'Nostr ' + b64json(auth), 'Content-Type': 'application/json' }, body: text })
  return { status: r.status, j: (await r.json().catch(() => ({}))) as Record<string, unknown> }
}
const newClientId = () => 'a' + bytesToHex(generateSecretKey()).slice(0, 24)
/** Fixed words by code for the application's first step and its code (docs/checkin.md "Applying to an event"). */
const APPLY_WORDS: Record<string, string> = {
  ...APPLY_REFUSED,
  name_needed: 'Add your name.',
  email_needed: 'Add your e-mail address.',
  invalid: 'That e-mail address doesn’t look right.',
  too_many: 'Too many codes asked for. Try again in a while.',
  use_join: 'This ticket takes no application now: pick it again.',
  unsupported: 'This belfry can’t take applications here yet.',
  expired: 'This code has expired. Send a new code.',
  signer: 'Your account can’t be made just now. Try the same code again in a moment.',
  key_taken: 'This device’s key is in use. Send a new code.',
  already: 'You have a place already. Sign in to see it.',
}

export function EventJoinScreen({ link, backend, onJoined, onSignIn, onApply, onDemo }: { link: string; backend: Backend; onJoined: (s: Session) => void; onSignIn: () => void; /** members only: the start screen's application */ onApply?: () => void; onDemo: (name: string) => void }) {
  const community = useCommunityName(NAME)
  const [ev, setEv] = useState<ApiEvent | null>(null)
  const [error, setError] = useState('')
  const [t, setT] = useState<ReturnType<typeof apiTicket> | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [answer, setAnswer] = useState('')
  // EV-70 (2026-12-09): someone new confirms their e-mail with a 6-digit code before anything is sent
  const [step, setStep] = useState<'form' | 'code'>('form')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [ownKey, setOwnKey] = useState('')
  const sentTo = useRef('')
  const [sentAt, setSentAt] = useState(0)
  const [, tick] = useState(0)
  const wait = Math.max(0, 30 - Math.floor((Date.now() - sentAt) / 1000))
  useEffect(() => { if (!wait) return; const x = setTimeout(() => tick((n) => n + 1), 1000); return () => clearTimeout(x) })
  useEffect(() => {
    if (backend === 'demo') return setEv(DEMO)
    fetchEvent(link, false).then(setEv, (x) => setError(isUnreachable(x) ? 'offline' : x instanceof Error && x.message === 'members_only' ? 'members' : 'missing'))
  }, [link])
  if (!ev)
    return (
      <div className="screen login">
        <Logo />
        {error ? <><h2>{error === 'members' ? 'This event is for members' : error === 'offline' ? 'No connection to the belfry. Try again in a moment.' : 'There is no such event here'}</h2><button className="btn" onClick={onSignIn}>I have an account: sign in</button>{error === 'members' && onApply && <button className="link start-apply" onClick={onApply}>Apply to join {community}</button>}</> : <p role="status">Opening the event…</p>}
      </div>
    )
  const start = ev.start ? new Date(ev.start) : undefined
  const open = ev.status !== 'cancelled' && !(ev.end && new Date(ev.end) < new Date())
  const left = (x: { left: number | null }) => x.left
  const needs = !!t && (asks(t) || left(t) === 0)
  const offline = (m: string) => (/fetch|network|load/i.test(m) ? 'No connection to the belfry. Try again.' : m)
  // the application: a code to the address first (nothing is stored until it's right)
  const askCode = async () => {
    if (!t) return false
    const n = name.trim().replace(/\s+/g, ' ')
    const to = email.trim()
    setError('')
    if (backend === 'demo') { sentTo.current = to; setSentAt(Date.now()); return true }
    try {
      const { status, j } = await callWith(keyFor(link), `${BELFRY.api}/events/${ev.d}/apply`, { ticket: t.d, name: n, email: to, client_id: newClientId() })
      if (status === 202 || j.state === 'code_sent') { sentTo.current = to; setSentAt(Date.now()); return true }
      if (j.already) { setError(APPLY_WORDS.already); return false }
      const c = String(j.error ?? '')
      if (c === 'use_join') setT(null)
      setError(c === 'requires' ? requiresWords(j) : APPLY_WORDS[c] ?? 'That did not work just now. Try again.')
    } catch (err) { setError(offline(plainError(err))) }
    return false
  }
  // the code: the account is made (or found), the session starts, the request goes at once (App)
  const verify = async (c: string) => {
    if (!t || busy) return
    setBusy(true); setError('')
    try {
      if (backend === 'demo') {
        if (c === '000000') { setError('That code isn’t right. 4 tries left.'); setCode(''); return }
        return onDemo(name.trim().replace(/\s+/g, ' ') || 'Guest')
      }
      const sk = keyFor(link)
      const { status, j } = await callWith(sk, `${BELFRY.api}/events/${ev.d}/apply/verify`, { email: sentTo.current, code: c, client: 'belfry-web' })
      if (status !== 200 || typeof j.bunker_url !== 'string') {
        const e = String(j.error ?? '')
        if (e === 'wrong_code') { const n = Number(j.tries_left ?? 0); setError(n > 0 ? `That code isn’t right. ${n} ${n === 1 ? 'try' : 'tries'} left.` : 'That code isn’t right, and no tries are left. Send a new code.'); setCode(''); return }
        if (e === 'own_key') { setOwnKey(String(j.nip05 ?? sentTo.current)); return }
        if (e === 'key_taken') { try { localStorage.removeItem(VISIT_KEY) } catch { /* private mode */ } setCode('') }
        if (e === 'expired') setCode('')
        setError(e === 'requires' ? requiresWords(j) : APPLY_WORDS[e] ?? 'That did not work just now. Try again.')
        return
      }
      await kvDel('pubkey')
      const session: Session = { backend: 'belfry', bunkerUrl: j.bunker_url, clientSecret: bytesToHex(sk), membership: { status: 'unknown' } }
      try { localStorage.removeItem(VISIT_KEY) } catch { /* private mode */ }
      replaceHash(`#/events/${encodeURIComponent(link)}`)
      const welcome = j.signed_in ? { name: name.trim().split(/\s+/)[0] ?? '', email: sentTo.current } : undefined
      if (j.needs_request) setUnsentApplication({ d: ev.d, group: ev.group, ticket: String(j.ticket ?? t.d), answer: answer.trim(), waitlist: !!j.waitlist, member: !!j.member, clientId: newClientId() })
      // waiting (a new account, or an account whose request goes or went to the hosts); a member or
      // someone who holds a ticket already: straight to the event
      if (!j.member && !j.already) setPendingApplication({ link, title: ev.title, ...(welcome ? { welcome } : {}) })
      else if (welcome) setWelcomeBack(welcome)
      onJoined(session)
    } catch (err) { setError(offline(plainError(err))) } finally { setBusy(false) }
  }
  // an open ticket: a name, in at once (unchanged)
  const join = async () => {
    if (!t) return
    const n = name.trim().replace(/\s+/g, ' ')
    if (backend === 'demo') return onDemo(n || 'Guest')
    setError('')
    const sk = keyFor(link)
    try {
      const { status, j } = await callWith(sk, `${BELFRY.api}/events/${ev.d}/join`, { ticket: t.d, name: n, ...(email.trim() ? { email: email.trim() } : {}) })
      if (status !== 200 || typeof j.bunker_url !== 'string') throw new Error('Joining did not work just now. Try again.')
      await kvDel('pubkey')
      const session: Session = { backend: 'belfry', bunkerUrl: j.bunker_url, clientSecret: bytesToHex(sk), membership: { status: 'unknown' } }
      try { localStorage.removeItem(VISIT_KEY) } catch { /* private mode */ }
      replaceHash(`#/events/${encodeURIComponent(link)}`)
      onJoined(session)
    } catch (err) { setError(offline(plainError(err))) }
  }
  const submit = async (x: React.FormEvent) => {
    x.preventDefault()
    if (!t) return
    if (!needs) return join()
    if (await askCode()) { setCode(''); setStep('code') }
  }
  if (ownKey)
    return (
      <div className="screen login">
        <Logo />
        <h2>Sign in with your own key</h2>
        <p><b className="addr">{ownKey}</b> has an account here that signs with its own key. Sign in with it, then apply from the event’s page.</p>
        <button className="btn" onClick={onSignIn}>Sign in</button>
      </div>
    )
  if (t && step === 'code')
    return (
      <div className="screen login ev-join ev-code">
        <Logo />
        <h2>Enter the code</h2>
        <p>One last step: confirm your e-mail to send your application. We sent a 6-digit code to <b className="addr">{sentTo.current}</b>.</p>
        <CodeBoxes value={code} disabled={busy} invalid={!!error} onChange={(v) => { setCode(v); setError(''); if (v.length === 6) void verify(v) }} />
        <CodeHelp email={sentTo.current} />
        <div className="join-state" role="status" aria-live="polite">
          {busy ? <span className="hint">Checking the code…</span> : error ? <span className="error" role="alert">{error}</span> : null}
        </div>
        <div className="join-links">
          <Btn className="link" disabled={busy || wait > 0} onClick={async () => { setCode(''); await askCode() }}>{wait > 0 ? `Send a new code (in ${wait} s)` : 'Send a new code'}</Btn>
          <button type="button" className="link" disabled={busy} onClick={() => { setCode(''); setError(''); setStep('form') }}>Wrong address? Change it</button>
        </div>
      </div>
    )
  return (
    <div className="screen login ev-join">
      <Logo />
      {ev.cover && <img className="ev-cover" src={ev.cover} alt="" />}
      <h2>{ev.title}</h2>
      {start && <p className="ev-when"><b>{fmtDay(start)}</b>{ev.all_day ? '' : ' · ' + start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{ev.location ? ' · ' + ev.location : ev.online ? ' · online' : ''}</p>}
      <p className="hint">Hosted by {(ev.hosted_by?.length ? ev.hosted_by : ev.hosts ?? []).map((h) => h.name || 'a member').join(', ')} · {ev.going} going</p>
      {ev.status === 'cancelled' && <p className="error">This event is cancelled.</p>}
      {open && !t && (
        <div className="ev-tickets">
          {ev.tickets.map(apiTicket).map((x) => ticketNeeds(x) ? (
            <div key={x.d} className="ticket-row">
              <div className="t"><b>{x.title}</b><small>{ticketSub(x, ev.tz)}</small><small><NeedsLine t={x} /></small></div>
            </div>
          ) : x.checkout && x.left !== 0 && !x.members ? (
            <div key={x.d} className="ticket-row">
              <div className="t"><b>{x.title}</b><small>{ticketSub(x, ev.tz)}{x.left !== null ? ` · ${x.left} left` : ''}</small></div>
              <BuyLink href={x.checkout} />
            </div>
          ) : (
            <button key={x.d} className="ticket-row" onClick={() => x.members ? onSignIn() : setT(x)}>
              <div className="t"><b>{x.implicit ? 'RSVP' : x.title}</b><small>{ticketSub(x, ev.tz)}{x.members ? ' · Members only: sign in' : ''}{x.left !== null ? ` · ${x.left} left` : ''}</small></div>
              <span className="btn small">{x.left === 0 ? 'Waitlist' : x.priced && x.onSale === false ? 'Not on sale' : x.price ? 'Ask' : pickWord(x)}</span>
            </button>
          ))}
        </div>
      )}
      {t && (
        <Form onSubmit={submit}>
          <h3 style={{ margin: '8px 0' }}>{t.implicit ? 'RSVP' : t.title}</h3>
          {t.closed && left(t) !== 0 && <p className="apply-q">{t.prompt || 'Why would you like to come?'}</p>}
          {t.price && left(t) !== 0 && <p className="ticket-price"><b>{priceLine(t, ev.tz)}</b> · you pay the hosts; once they confirm your payment, the place is yours.</p>}
          {needs && <>
            {/* events/apply-newcomer: who reads the answer and how long it is */}
            <p className="hint apply-help">Only the hosts read your answer. A few sentences is enough.</p>
            <textarea className="input" rows={3} value={answer} maxLength={2000} aria-label={t.closed && left(t) !== 0 ? 'Your answer' : 'A word for the hosts'} placeholder={left(t) === 0 || !t.closed ? 'A word for the hosts (optional)' : 'Your answer'} onChange={(x) => setAnswer(x.target.value)} />
            <p className="hint apply-count" aria-live="off">{answer.length} / 2000</p>
          </>}
          <label className="field"><span>Your name</span><input className="input" value={name} maxLength={100} autoComplete="name" autoFocus onChange={(x) => setName(x.target.value)} /></label>
          {needs && <p className="hint field-help">Shown to the hosts and, once you have a place, in the event’s chat.</p>}
          <label className="field"><span>E-mail{needs ? '' : ' (optional)'}</span><input className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(x) => setEmail(x.target.value)} /></label>
          {needs && <p className="hint field-help">The hosts answer here. You also use it to come back to your account. Never shown to others.</p>}
          {error && <div className="error" role="alert">{error}</div>}
          <button className="btn" disabled={!name.trim() || (needs && !email.includes('@')) || (t.closed && left(t) !== 0 && !answer.trim())}>{left(t) === 0 ? 'Join the waitlist' : t.price ? `Ask for a ticket · ${priceLabel(t.price)}` : t.closed ? 'Send my application' : 'RSVP'}</button>
          {!needs && <p className="hint" style={{ fontSize: 13, margin: '10px 0 0' }}>You join the event’s chat as a guest, until 30 days after it.</p>}
          <button type="button" className="link" onClick={() => { setT(null); setError('') }}>Other tickets</button>
        </Form>
      )}
      {ev.description && !t && <Markdown className="ev-about" text={ev.description} />}
      <div style={{ height: 20 }} />
      <button type="button" className="link" style={{ alignSelf: 'center' }} onClick={onSignIn}>Already have an account? Sign in</button>
    </div>
  )
}

/** An application sent before having any channel: no "no access" screen, the state instead
 *  (events/apply-newcomer-wait; -existing: "Welcome back" when the code found an account). The account
 *  is saved by its code, so Sign out asks nothing. A request not handed in yet says so, and goes (App). */
// ---- a co-host invitation, the invitee's side (Events canvas events/cohost-banner, -accepted; docs/checkin.md
// "Co-host invitations"): "<name> invited you to co-host this event", Accept · Decline · Ignore (this device
// only: nothing is sent); all three lock while working; after Accept, "You're a co-host". Fixed words per
// error code, never the server's text. Not here: the box in the direct message, the inviter's sheet (drafts).

// the invitation's state (answered here, ignored on this device) is cohost.ts's, shared with Calendar's Invited

function CohostBanner({ e, invite }: { e: CalEvent; invite: NonNullable<ApiEvent['me']>['cohost_invite'] }) {
  const [busy, setBusy] = useState<'' | 'accept' | 'decline'>('')
  const [err, setErr] = useState('')
  const [, redraw] = useState(0)
  const done = answeredHere(e.d)
  if (done === 'accepted') return <div className="cohost-banner done" role="status"><CheckCircleIcon on /><b>You’re a co-host</b></div>
  if (!invite || done || ignoredInvites().includes(invite.id)) return null
  const name = (invite.by?.name || '').trim() || 'A host'
  const answer = async (accept: boolean) => {
    setBusy(accept ? 'accept' : 'decline'); setErr('')
    try { await answerInvite(e.d, accept); redraw((n) => n + 1) } catch (x) {
      const code = x instanceof Error ? x.message : 'failed'
      if (code === 'no_invite' && !accept) { setAnswered(e.d, 'declined'); redraw((n) => n + 1); return }
      setErr(cohostError(code))
    } finally { setBusy('') }
  }
  // Ignore: this device only, nothing sent; gone from the banner and from Invited (cohost.ts, events/cohost-list-open)
  const ignore = () => { ignoreInvite(invite.id); redraw((n) => n + 1) }
  return (
    <div className="cohost-banner" role="region" aria-label="Co-host invitation">
      <b>{name} invited you to co-host this event</b>
      <small>Co-hosts can edit the event, check people in and invite.</small>
      <div className="cb-acts">
        <button type="button" className="btn small" disabled={!!busy} onClick={() => void answer(true)}>{busy === 'accept' ? 'Accepting…' : 'Accept'}</button>
        <button type="button" className="btn small ghost" disabled={!!busy} onClick={() => void answer(false)}>{busy === 'decline' ? 'Declining…' : 'Decline'}</button>
        <button type="button" className="btn small ghost" disabled={!!busy} onClick={ignore}>Ignore</button>
      </div>
      {err && <div className="fl" role="alert">{err}</div>}
    </div>
  )
}

export function EventWaitScreen({ title, welcome, onSignOut }: { title: string; welcome?: { name: string; email: string }; onSignOut: () => void }) {
  useVersion()
  const u = unsentApplication()
  return (
    <div className="screen login">
      <Logo />
      {welcome && <p className="welcome-back" role="status">Welcome back{welcome.name ? `, ${welcome.name}` : ''}. <b className="addr">{welcome.email}</b> already has an account here: you are signed in with it, and the application is yours.</p>}
      {u?.refused ? <>
        <h2>Your application could not be handed in</h2>
        <p>{APPLY_REFUSED[u.refused] ?? 'The belfry did not take it.'}</p>
      </> : u ? <>
        <h2>Sending your application…</h2>
        <p>It goes to the hosts of {title} as soon as the belfry can be reached. You can close this page: it goes when you open it again.</p>
      </> : <>
        <h2>Your application is with the hosts</h2>
        <p>The hosts of {title} will answer by e-mail. Once they give you a place, the event’s chat opens here.</p>
      </>}
      <Btn className="btn" onClick={async () => { const r = await sendUnsentApplication(); if (r === 'none' || r === 'sent') location.reload() }}>{u && !u.refused ? 'Try now' : 'Check again'}</Btn>
      <div style={{ height: 12 }} />
      <button className="link" onClick={onSignOut}>Sign out</button>
    </div>
  )
}

export { DateChip }

/** Everyone, like a channel's or group's members (Event form canvas, evview-people): search, Hosts (Host,
 *  Co-host), Going · N (See all), Maybe · N; a name opens the profile; + invites (shares our page). */
function PeopleSheet({ e, host, hostKeys, going, maybe, onInvite, onClose }: { e: CalEvent; host: boolean; hostKeys: string[]; going: string[]; maybe: string[]; onInvite: () => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  // EV-14: any host removes any other co-host (never the creator), after asking: no longer a host, still attending
  // (POST /group-roles "member": they keep their ticket or RSVP and stay in the chat; the lead, 26 Nov)
  const [removing, setRemoving] = useState('')
  const [rmError, setRmError] = useState('')
  const remove = async (k: string) => { setRmError(''); try { await setGroupRole(e.groupId, k, 'member'); setRemoving('') } catch (x) { setRmError(x instanceof CheckFailed ? x.message : CHECK_ERRORS.failed) } }
  const hostRow = (k: string) => {
    const may = host && k !== e.creator && k !== me() && !e.remote
    return (
      <div key={k} className="ev-host-row">
        {row(k, k === e.creator ? agentWord(e, k) || 'Host' : 'Co-host')}
        {may && (removing === k
          ? <span className="row" style={{ gap: 6 }}><Btn className="btn small danger" onClick={() => remove(k)}>Remove</Btn><button className="btn small ghost" onClick={() => { setRemoving(''); setRmError('') }}>Keep</button></span>
          : <button className="btn small ghost" onClick={() => { setRemoving(k); setRmError('') }} aria-label={`Remove ${displayName(k)} as co-host`}>Remove as co-host</button>)}
      </div>
    )
  }
  const [all, setAll] = useState(false)
  const everyone = [...new Set([...hostKeys, ...going, ...maybe])]
  const hit = (k: string) => !q.trim() || displayName(k).toLowerCase().includes(q.trim().toLowerCase())
  const row = (k: string, sub?: string) => <button key={k} className="ev-person" onClick={() => openProfile(k, e.groupId)}><Avatar opens pubkey={k} size={32} /><span className="t"><b>{displayName(k)}</b>{sub && <small>{sub}</small>}</span></button>
  const g = going.filter((k) => !hostKeys.includes(k) && hit(k))
  return (
    <Sheet title="People" onClose={onClose}>
      <div className="ev-people-top"><small className="hint">{e.title}</small><button className="icon-btn" aria-label="Invite someone" onClick={onInvite}><PersonPlusIcon /></button></div>
      <input className="input" type="search" placeholder={`Search ${everyone.length} ${everyone.length === 1 ? 'person' : 'people'}`} value={q} onChange={(x) => setQ(x.target.value)} />
      <section><h3>Hosts · {hostKeys.length}</h3>{hostKeys.filter(hit).map(hostRow)}{rmError && <p className="error" role="alert">{rmError}</p>}</section>
      {going.length > 0 && <section><h3>Going · {going.length}</h3>{(all || q ? g : g.slice(0, 5)).map((k) => row(k))}
        {!all && !q && g.length > 5 && <button className="link" onClick={() => setAll(true)}>See all {going.length}</button>}</section>}
      {maybe.length > 0 && <section><h3>Maybe · {maybe.length}</h3>{maybe.filter(hit).map((k) => row(k))}</section>}
    </Sheet>
  )
}
