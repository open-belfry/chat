// ONB-89 (9 Dec): Members shows one line "N pending requests" (PendingLine) that opens Pending requests
// (PendingList, #/requests); a group's request is a message too (groupThread).
// What waits for someone to decide, at the top of the members directory (Xavier 2026-11-14/15), as the
// Local first canvas's section D draws it (v21, the lead's go 2026-12-05; UI-71, UI-74, UI-77, UI-78,
// UI-80, ONB-84): "Waiting for you · N", one row per request like a message (who, "Asks to join …",
// what they wrote, the 👍 chip), no buttons on the row; the row opens the request, where Accept /
// Decline live (the error line below them keeps its space); on touch, swipe right = Accept, left =
// Decline; any decision shows at once with Undo for 8 s and goes to the queue only when Undo lapses;
// a refused one is back in the list with a red mark and its line. A vouch is the 👍 chip: tap =
// vouch / take back, long press (laptop: hover) = who and when; no Vouch button.
// Boards: home/members-request-post, groups/request-post, home/members-request-open,
// groups/request-thread, home/members-request-swipe, -request-undo, home/members-vouch-who,
// home/members-failed, groups/requests-failed, home/members-laptop.
// Replies, other reactions and the thread come with stage 2 (ONB-85). Their words are plain text.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Linkify } from './markdown'
import { DECIDE_ERRORS, relayAdmin } from '../core/checkin'
import { NAME } from '../config'
import { canAdmin } from '../core/access'
import { decline as declineInGroup, admit, postThreadReply, react as react7 } from '../core/actions'
import { requestThread, type RequestReaction } from '../core/joining'
import { JOINING_ID } from '../core/places'
import type { Ev } from '../core/store'
import { EmojiSheet, ReactionChips } from './Reactions'
import { displayName, group, groups as allGroupsNow, type Application, type Group } from '../core/model'
import { isBelfryAdmin } from '../core/people'
import {
  UNDO_MS, agentRequests, belfryRequests, clearRefusal, decideAgent, decideError, decideInGroup, decidePerson, groupRequests, groupVouches,
  heldDecisions, membership, refusedApprove, RequestFailed, stewardOf, undoDecision, vouchInGroup, vouchPerson, type AgentRequest, type BelfryRequest, type Voucher,
} from '../core/requests'
import { useVersion } from '../core/store'
import { me } from '../core/sync'
import { Avatar, fmtTime, go, SheetOrPopover, type Anchor } from './common'
import { useCommunityName } from './community'
import { ArrowUpIcon, BotIcon, ChevronRightIcon, CloseIcon, PersonPlusIcon } from './icons'
import { CompBox } from './CompBox'
import { TypeChip } from './ComposerRow'
import { MarkButton, type MarkInfo } from './Sending'

const secondsOf = (s: string) => {
  const t = Date.parse(s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z'))
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0
}

/** One request, whatever it asks for (the same row and the same opened view for all). */
export interface Req {
  key: string // the decision key: p:<id>, a:<id>, g:<request event id>
  route: string // #/request/<route>
  name: string
  pubkey?: string
  agent?: boolean
  /** "Asks to join Riverside Commons", "Asks to be your agent", "Asks to follow #Tool library" */
  asks: string
  /** the opened view's title line: "to join Riverside Commons" */
  to: string
  at: number
  say: string
  /** a group's question, above the answer */
  prompt?: string
  /** under the name in the opened view: @username · e-mail (admins), the guest line */
  extra?: string[]
  vouch?: { count: number; mine: boolean; needs?: number; who: Voucher[]; can: boolean; toggle: (on: boolean) => Promise<unknown> }
  /** stage 2 (docs/join-requests.md): the request is a message in `joining`: its other reactions, its
   *  replies, the outcome; absent for older requests (list only) */
  thread?: { msg: { id: string; pubkey: string }; others: RequestReaction[]; replies: Ev[]; outcome?: 'accepted' | 'declined'; react: (emoji: string) => Promise<unknown>; reply: (text: string) => Promise<unknown>; /** false: read only (not a member of the group) */ canWrite?: boolean }
  canDecide: boolean
  decide: (approve: boolean, now?: boolean) => Promise<unknown>
}

function personReq(p: BelfryRequest, admin: boolean, community: string): Req {
  const m = membership()
  return {
    key: 'p:' + p.id, route: 'p:' + p.id, name: p.name || 'Someone', pubkey: p.guest?.pubkey,
    asks: `Asks to join ${community}`, to: `to join ${community}`, at: secondsOf(p.created), say: p.motivation,
    extra: [[p.username ? '@' + p.username : '', admin && p.email ? p.email : ''].filter(Boolean).join(' · '),
      p.guest ? `Guest in ${p.guest.channels.map((c) => group(c)?.name ?? c).join(', ') || 'a channel'}${p.guest.since ? ` since ${fmtTime(secondsOf(p.guest.since))}` : ''}${p.guest.inviter ? `, invited by ${p.guest.inviter}` : ''}` : ''].filter(Boolean),
    vouch: { count: p.vouches, mine: p.vouched, needs: m.accept === 'vouches' ? m.vouches : undefined, who: p.vouchesBy ?? [], can: true, toggle: (on) => vouchPerson(p.id, on) },
    canDecide: admin, decide: (approve, now) => decidePerson(p.id, approve, now),
    ...(p.event ? threadOf(p.event, p, m.accept === 'vouches' ? m.vouches : undefined) : {}),
  }
}

/** Stage 2: a request with its message here. The 👍 chip from the relay (a member's 👍 still there),
 *  never below the list's count adjusted for my own change (the list also keeps vouches made before);
 *  a tap is my own kind 7 / kind 5 through the outbox (local first). Without the message: the list. */
function threadOf(id: string, p: BelfryRequest, needs?: number): Partial<Req> {
  const t = requestThread(id)
  if (!t) return {}
  const thumb = t.reactions.find((r) => r.emoji === '👍')
  const mine = !!thumb?.mine
  const adjusted = p.vouches + (mine === p.vouched ? 0 : mine ? 1 : -1)
  const names = new Map((p.vouchesBy ?? []).map((v) => [v.pubkey, v]))
  const who: Voucher[] = [...t.vouchers].map(([pk, at]) => ({ pubkey: pk, name: names.get(pk)?.name ?? '', at }))
  for (const v of p.vouchesBy ?? []) if (!t.vouchers.has(v.pubkey) && v.pubkey !== me()) who.push(v)
  const root = { id: t.msg.id, pubkey: t.msg.pubkey, kind: 9 }
  const react = (emoji: string) => react7(JOINING_ID, root, emoji, t.reactions.find((r) => r.emoji === emoji)?.mine)
  return {
    vouch: { count: Math.max(t.vouchers.size, adjusted), mine, needs, who, can: true, toggle: () => react('👍') },
    thread: { msg: root, others: t.reactions.filter((r) => r.emoji !== '👍'), replies: t.replies, outcome: t.outcome, react, reply: (text) => postThreadReply(JOINING_ID, root, text, []) },
  }
}
function agentReq(a: AgentRequest): Req {
  return {
    key: 'a:' + a.id, route: 'a:' + a.id, name: a.name || 'An agent', pubkey: a.pubkey, agent: true,
    asks: a.forMe ? 'Asks to be your agent' : 'Asks to join as an agent', to: a.forMe ? 'to be your agent' : 'to join as an agent', at: secondsOf(a.created), say: a.about,
    canDecide: true, decide: (approve, now) => decideAgent(a.id, approve, now),
  }
}
export function groupReq(g: Group, a: Application): Req {
  // who decides: an event's hosts on its relay; any other closed group, its own stewards (MOD-9)
  const admin = g.isEvent ? canAdmin(g) && relayAdmin(g.id) : stewardOf(g)
  const name = displayName(a.pubkey)
  const label = g.isPod || g.isEvent ? g.name : '#' + g.name
  const verb = g.isPod || g.isEvent ? 'join' : 'follow'
  const vouchers = groupVouches(g, a)
  return {
    key: 'g:' + a.ev.id, route: `g:${g.id}:${a.ev.id}`, name, pubkey: a.pubkey,
    asks: `Asks to ${verb} ${label}`, to: `to ${verb} ${label}`, at: a.at, say: a.answer || '', prompt: g.prompt || undefined,
    vouch: g.vouches > 0 ? {
      count: vouchers.length, mine: vouchers.includes(me()), needs: g.vouches,
      who: vouchers.map((pk) => ({ pubkey: pk, name: displayName(pk), at: 0 })), can: g.members.has(me()) && a.pubkey !== me(),
      toggle: (on) => vouchInGroup(g, a, on),
    } : undefined,
    ...groupThread(g, a),
    canDecide: admin,
    // an event's requests are answered from the event (at once); the others through the belfry's queue
    decide: (approve, now) => g.isEvent ? (approve ? admit(g.id, a.pubkey) : declineInGroup(g.id, a.pubkey)) : decideInGroup(g, a, approve, now, name),
  }
}

/** ONB-89 (docs/join-requests.md §7): a group's request is a message too: the person's own 9021 in
 *  that group, its members' reactions (kind 7, k "9021") and replies (1111, K/k "9021") in the group,
 *  through the outbox. While the group asks for vouches, the 👍 chip is the vouch (the 1985 label) and
 *  a 👍 reaction isn't shown beside it; otherwise 👍 is a reaction like any other. The person asking
 *  sees none of it (not built on the server): nothing here promises them anything. */
function groupThread(g: Group, a: Application): Partial<Req> {
  const t = requestThread(a.ev.id, g.id, 9021) ?? { msg: a.ev, reactions: [], replies: [] as Ev[], outcome: undefined }
  const root = { id: a.ev.id, pubkey: a.pubkey, kind: 9021 }
  const react = (emoji: string) => react7(g.id, root, emoji, t.reactions.find((r) => r.emoji === emoji)?.mine)
  return {
    thread: {
      msg: root, others: g.vouches > 0 ? t.reactions.filter((r) => r.emoji !== '👍') : t.reactions, replies: t.replies, react,
      reply: (text) => postThreadReply(g.id, root, text, []), canWrite: g.members.has(me()) || stewardOf(g),
    },
  }
}
/** Everything waiting for me, newest first (the members directory's "Waiting for you"). */
export function waitingReqs(community: string): Req[] {
  const admin = isBelfryAdmin(me())
  return [
    ...belfryRequests().map((p) => personReq(p, admin, community)),
    ...(admin ? agentRequests().map(agentReq) : []),
    ...groupRequests().flatMap(({ g, list }) => list.map((a) => groupReq(g, a))),
  ].sort((x, y) => y.at - x.at)
}

/** The request a #/request/<route> names, if it still waits. */
export function findReq(route: string, community: string): Req | undefined {
  const [kind, ...rest] = route.split(':')
  if (kind === 'g') {
    const [gid, ev] = [rest.slice(0, -1).join(':'), rest.at(-1)]
    const g = group(gid)
    const a = g?.applications.find((x) => x.ev.id === ev)
    return g && a ? groupReq(g, a) : undefined
  }
  return waitingReqs(community).find((r) => r.route === route)
}

// ---- the list --------------------------------------------------------------------------------

/** ONB-89 (board home/members-pending-line): Members shows ONE line, "2 pending requests" (1: "1
 *  pending request"), with a red count and ›; nothing when nothing waits. It opens Pending requests. */
export function PendingLine({ on }: { on?: boolean }) {
  useVersion()
  const community = useCommunityName(NAME)
  const n = waitingReqs(community).length
  if (!n) return null
  return (
    <button type="button" className={'pending-line' + (on ? ' on' : '')} onClick={() => go('requests')}>
      <span className="row-ico"><PersonPlusIcon /></span>
      <span className="t"><b>{n} pending {n === 1 ? 'request' : 'requests'}</b></span>
      <span className="count-red" aria-hidden="true">{n}</span><ChevronRightIcon />
    </button>
  )
}

const INFO_GONE = 'belfry-pending-info-gone'
const infoGone = () => { try { return localStorage.getItem(INFO_GONE) === '1' } catch { return false } }

/** Pending requests (board home/members-request-post): the info bubble until dismissed for good on
 *  this device, then one row per request like a message. ONOPEN: the laptop's right column. */
export function PendingList({ onOpen, selected }: { onOpen?: (r: Req) => void; selected?: string }) {
  useVersion()
  const community = useCommunityName(NAME)
  const list = waitingReqs(community)
  const [gone, setGone] = useState(infoGone)
  return (
    <div className="requests">
      {!gone && <div className="info-bubble" role="note">
        <span>Stewards see every request to join the belfry. Everyone sees requests for groups they are in, and vouches when the group asks for vouches.</span>
        <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => { try { localStorage.setItem(INFO_GONE, '1') } catch { /* private mode: for now only */ } setGone(true) }}><CloseIcon /></button>
      </div>}
      {list.length ? <div className="rq-list">{list.map((r) => <RequestRow key={r.key} r={r} onOpen={onOpen} selected={selected === r.route} />)}</div>
        : <div className="empty">Nothing waits for you.</div>}
    </div>
  )
}

/** One request to join group G (its page, its settings): the same row. */
export function GroupRequest({ g, a }: { g: Group; a: Application }) {
  useVersion()
  return <RequestRow r={groupReq(g, a)} />
}

/** "Asks to join Riverside Commons" → "asks to join Riverside Commons": names keep their own capitals. */
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const firstName = (name: string) => name.split(/\s+/)[0] || name
/** The request whose Reply chip was tapped: its composer opens focused. */
let replyNext = ''

/** UI-77 line for a refused decision: "! Could not be accepted", its mark opens why, with Try again. */
function refusalInfo(r: Req): MarkInfo | undefined {
  const why = decideError(r.key)
  if (!why) return undefined
  const approve = refusedApprove(r.key)
  return {
    mark: 'failed', title: approve === false ? 'Could not be declined' : 'Could not be accepted', what: `${r.name} · ${lowerFirst(r.asks)}`, actions: true,
    steps: [{ label: 'Saved on this device', done: true }, { label: 'Refused by the belfry', sub: why, bad: true }],
    onRetry: approve === undefined ? undefined : () => void r.decide(approve, true), onDiscard: () => clearRefusal(r.key),
  }
}
function RefusedLine({ r, keep }: { r: Req; keep?: boolean }) {
  const info = refusalInfo(r)
  if (!info) return keep ? <div className="fl" aria-live="polite" /> : null
  return <div className="fl" role="alert"><MarkButton info={info} />{info.title}</div>
}

function RequestRow({ r, onOpen, selected }: { r: Req; onOpen?: (r: Req) => void; selected?: boolean }) {
  const open = () => (onOpen ? onOpen(r) : go('request/' + encodeURIComponent(r.route)))
  return (
    <Swipe enabled={r.canDecide} onAccept={() => void r.decide(true)} onDecline={() => void r.decide(false)}>
      <div className={'rq' + (selected ? ' on' : '')}>
        <button type="button" className="rq-hd" onClick={open} aria-label={`${r.name}, ${r.asks}. Open the request`}>
          <Face r={r} size={40} />
          <span className="rt"><span className="t1">{r.name}{r.agent && <span className="tagm">agent</span>}</span><span className="t2">{r.asks}{r.at ? ` · ${fmtTime(r.at)}` : ''}</span></span>
          <ChevronRightIcon />
        </button>
        {r.say && <div className="say"><Linkify text={r.say} /></div>}
        {((r.vouch && (r.vouch.count > 0 || !r.thread || !!r.vouch.needs)) || (r.thread && r.thread.others.length > 0)) && <div className="acts">{r.vouch && (r.vouch.count > 0 || !r.thread) && <VouchChip r={r} />}{r.thread && <OtherChips r={r} />}{r.vouch?.needs ? <span className="t2">Needs {r.vouch.needs} to join</span> : null}</div>}
        {r.thread && r.thread.replies.length > 0 && <button type="button" className="tchip" onClick={open} aria-label={`${r.thread.replies.length} ${r.thread.replies.length === 1 ? 'reply' : 'replies'}. Open the request`}>{r.thread.replies.length} {r.thread.replies.length === 1 ? 'reply' : 'replies'}</button>}
        {/* nothing said yet (board groups/request-empty): the chip reads Reply and opens the request with the composer ready */}
        {r.thread && r.thread.canWrite !== false && !r.thread.replies.length && !r.thread.others.length && !r.vouch?.count && <button type="button" className="tchip" onClick={() => { replyNext = r.key; open() }} aria-label={`Reply to ${firstName(r.name)}. Open the request`}>Reply</button>}
        <RefusedLine r={r} />
      </div>
    </Swipe>
  )
}

function Face({ r, size }: { r: Req; size: number }) {
  if (r.agent) return <span className="req-ic agent" style={{ width: size, height: size }}><BotIcon /></span>
  if (r.pubkey) return <Avatar pubkey={r.pubkey} size={size} />
  return <span className="req-ic initial" style={{ width: size, height: size }} aria-hidden="true">{(r.name.trim()[0] ?? '?').toUpperCase()}</span>
}

/** Swipe right = Accept, left = Decline (touch only, board home/members-request-swipe); a vertical
 *  move scrolls as usual; a short move does nothing. */
export function Swipe({ enabled, onAccept, onDecline, children, labels = ['Accept', 'Decline'] }: { enabled: boolean; onAccept: () => void; onDecline: () => void; children: ReactNode; /** right, left (CH-96: Not spam, Delete) */ labels?: [string, string] }) {
  const [dx, setDx] = useState(0)
  const st = useRef<{ x: number; y: number; id: number; locked: boolean } | null>(null)
  const moved = useRef(false)
  const FAR = 110
  if (!enabled) return <>{children}</>
  return (
    <div className="swr"
      onPointerDown={(e) => { if (e.pointerType !== 'touch' || e.clientX < 24) return; /* the screen's left edge stays Safari's back-swipe (the lead) */ st.current = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: false }; moved.current = false }}
      onPointerMove={(e) => {
        const s = st.current
        if (!s || e.pointerId !== s.id) return
        const ddx = e.clientX - s.x, ddy = e.clientY - s.y
        if (!s.locked) {
          if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) { st.current = null; return }
          if (Math.abs(ddx) < 12) return
          s.locked = true; moved.current = true
          try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* gone */ }
        }
        setDx(Math.max(-160, Math.min(160, ddx)))
      }}
      onPointerUp={() => { if (dx >= FAR) onAccept(); else if (dx <= -FAR) onDecline(); st.current = null; setDx(0) }}
      onPointerCancel={() => { st.current = null; setDx(0) }}
      onClickCapture={(e) => { if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false } }}>
      {dx !== 0 && <div className={'sw-under' + (dx < 0 ? ' l' : '')} aria-hidden="true"><div className={'sw-act ' + (dx > 0 ? 'ok' : 'no')} style={{ width: Math.abs(dx) }}>{dx > 0 ? labels[0] : labels[1]}</div></div>}
      <div className="sw-top" style={dx ? { transform: `translateX(${dx}px)` } : undefined}>{children}</div>
    </div>
  )
}

// ---- the 👍 chip (ONB-84) --------------------------------------------------------------------

const whenVouched = (at: number) => (at ? new Date(at * 1000).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '')

function VouchChip({ r }: { r: Req }) {
  const v = r.vouch!
  const [err, setErr] = useState('')
  const [anchor, setAnchor] = useState<Anchor | null | undefined>(undefined)
  const press = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longDone = useRef(false)
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null)
  const toggle = () => { setErr(''); void v.toggle(!v.mine).catch((e) => setErr(e instanceof RequestFailed ? e.message : 'That did not work. Try again.')) }
  const showWho = (el: HTMLElement) => setAnchor({ rect: () => el.getBoundingClientRect(), el })
  const n = v.count
  const label = `👍 ${n}: ${n === 1 ? 'a vouch' : `${n} vouches`}${v.mine ? ', yours among them' : ''}. ${v.can ? 'Tap to ' + (v.mine ? 'take back your vouch' : 'vouch') + '. ' : ''}Long press to see who`
  return <>
    <button type="button" className={'rxc' + (v.mine ? ' mine' : '')} aria-label={label} aria-pressed={v.mine}
      onPointerDown={(e) => { longDone.current = false; const el = e.currentTarget; press.current = setTimeout(() => { longDone.current = true; showWho(el) }, 500) }}
      onPointerUp={() => { if (press.current) clearTimeout(press.current) }}
      onPointerLeave={() => { if (press.current) clearTimeout(press.current); if (hover.current) clearTimeout(hover.current) }}
      onPointerEnter={(e) => { if (e.pointerType !== 'mouse') return; const el = e.currentTarget; hover.current = setTimeout(() => showWho(el), 700) }}
      onContextMenu={(e) => { e.preventDefault(); showWho(e.currentTarget) }}
      onClick={(e) => { e.stopPropagation(); if (longDone.current) { longDone.current = false; return } if (hover.current) clearTimeout(hover.current); if (v.can) toggle(); else showWho(e.currentTarget) }}>
      👍{n > 0 ? ` ${n}` : ''}</button>
    {err && <span className="fl inline" role="alert">{err}</span>}
    {anchor !== undefined && <SheetOrPopover title={`👍 ${n} ${n === 1 ? 'vouch' : 'vouches'}`} popoverTitle anchor={anchor} onClose={() => setAnchor(undefined)}>
      <div className="vouch-who">
        <div className="sub2">{r.name} {lowerFirst(r.asks)}{v.needs ? ` · needs ${v.needs}` : ''}</div>
        {v.who.length ? v.who.map((w) => (
          <div key={w.pubkey} className="who2"><Avatar pubkey={w.pubkey} size={32} /><span className="n">{w.pubkey === me() ? 'You' : w.name || displayName(w.pubkey)}</span><span className="t">{whenVouched(w.at)}</span></div>
        )) : <div className="hint who-none">{n ? 'Who vouched shows once the belfry tells.' : 'Nobody has vouched yet.'}</div>}
        {v.can && <div className="who-act"><button type="button" className="btn" onClick={() => { setAnchor(undefined); toggle() }}>{v.mine ? 'Take back my vouch' : n ? '👍 Vouch too' : '👍 Vouch'}</button></div>}
      </div>
    </SheetOrPopover>}
  </>
}

// ---- the opened request ------------------------------------------------------------------------

/** The request on its own (#/request/<route>, or the laptop's right column): what they wrote, the 👍
 *  chip, Accept / Decline with the error line below (its space kept, UI-77). */
export function RequestView({ r, onDone }: { r: Req; onDone?: () => void }) {
  return (
    <div className="rq-open">
      <div className="root">
        <Face r={r} size={40} />
        <div className="body">
          <span className="who">{r.name}{r.agent && <span className="tagm">agent</span>}</span>{r.at ? <span className="tm">{fmtTime(r.at)}</span> : null}
          {r.extra?.map((x) => <div key={x} className="hint req-extra">{x}</div>)}
          {r.prompt && <div className="hint req-q">{r.prompt}</div>}
          {r.say ? <div className="say"><Linkify text={r.say} /></div> : <div className="say hint">{r.prompt ? '(no answer)' : ''}</div>}
          {(r.vouch || r.thread) && <div className="acts">{r.vouch && (r.vouch.count > 0 || !r.thread) && <VouchChip r={r} />}{r.thread && <OtherChips r={r} />}{r.vouch?.needs ? <span className="t2">Needs {r.vouch.needs} to join</span> : null}</div>}
          {r.thread?.outcome && <div className={'req-outcome ' + r.thread.outcome}>{r.thread.outcome === 'accepted' ? 'Accepted' : 'Declined'}</div>}
          {r.canDecide && !r.thread?.outcome && <div className="acts dec">
            <button type="button" className="btn small" onClick={() => { void r.decide(true); onDone?.() }}>{r.agent && r.asks.includes('your agent') ? 'Let it in as my agent' : 'Accept'}</button>
            <button type="button" className="btn small ghost" onClick={() => { void r.decide(false); onDone?.() }}>Decline</button>
          </div>}
          <RefusedLine r={r} keep={r.canDecide} />
        </div>
      </div>
      {r.thread && <Replies r={r} />}
    </div>
  )
}

/** Stage 2: any emoji besides 👍 (a reaction only, never a vouch), and the + to add one. */
function OtherChips({ r }: { r: Req }) {
  const t = r.thread!
  const [adding, setAdding] = useState(false)
  const chips = t.others.map((x) => ({ emoji: x.emoji, who: x.who, mine: !!x.mine }))
  const can = t.canWrite !== false
  return <>
    <ReactionChips chips={chips} disabled={!can} onToggle={(e) => { if (can) void t.react(e) }} onAdd={() => setAdding(true)} />
    {adding && <EmojiSheet onPick={(e) => { setAdding(false); void (e === '👍' && r.vouch ? r.vouch.toggle(!r.vouch.mine) : t.react(e)) }} onClose={() => setAdding(false)} isOn={(e) => (e === '👍' && r.vouch ? !!r.vouch.mine : t.others.some((x) => x.emoji === e && !!x.mine))} />}
  </>
}

/** Stage 2 (board home/members-request-open): the replies under the request, then "Reply to ‹name›".
 *  A request to the belfry: the person asking takes part from their waiting screen (the belfry posts
 *  for them). A group's: they see nothing of it (ONB-89; not built on the server). */
function Replies({ r }: { r: Req }) {
  const t = r.thread!
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const first = firstName(r.name)
  const n = t.replies.length
  const [focus] = useState(() => { const f = replyNext === r.key; replyNext = ''; return f })
  return (
    <div className="rq-replies">
      {n > 0 && <div className="rsep">{n} {n === 1 ? 'reply' : 'replies'}</div>}
      {t.replies.map((e) => (
        <div key={e.id} className="rep">
          <Avatar pubkey={e.pubkey} size={28} />
          <div className="body"><span className="who">{e.pubkey === t.msg.pubkey ? r.name : displayName(e.pubkey)}</span><span className="tm">{fmtTime(e.created_at)}</span><div className="say"><Linkify text={e.content} /></div></div>
        </div>
      ))}
      {t.canWrite !== false && (!t.outcome || t.outcome === 'declined') ? <form className="composer rq-composer" onSubmit={(ev) => { ev.preventDefault(); const v = text.trim(); if (!v) return; setErr(''); setText(''); void t.reply(v).catch((e) => { setText(v); setErr(e instanceof Error ? e.message : 'Not sent. Try again.') }) }}>
        <CompBox filled={!!text}>{(stacked) => <div className="bar">
        {stacked && <TypeChip label="Reply" place={`to ${first}`} />}
        <input className="rq-in" autoFocus={focus} value={text} maxLength={2000} placeholder={`Reply to ${first}`} aria-label={`Reply to ${first}`} onChange={(e) => setText(e.target.value)} />
        <button className="send" disabled={!text.trim()} aria-label="Send"><ArrowUpIcon /></button>
        </div>}</CompBox>
      </form> : null}
      {err && <div className="fl" role="alert">{err}</div>}
    </div>
  )
}

/** #/request/<route> on a phone. Once decided (or gone), back to the list. */
export function RequestScreen({ route }: { route: string }) {
  useVersion()
  const community = useCommunityName(NAME)
  const r = findReq(route, community)
  const back = () => go(allGroupsNow().length && route.startsWith('g:') ? `c/${encodeURIComponent(route.slice(2).split(':').slice(0, -1).join(':'))}/group` : 'requests')
  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={() => history.length > 1 ? history.back() : back()}>‹</button>
        <h1>Request{r && <small>{r.to}</small>}</h1>
      </div>
      <div className="scroll">
        {r ? <RequestView r={r} onDone={() => (history.length > 1 ? history.back() : back())} /> : <div className="empty">This request is answered or gone.</div>}
      </div>
    </div>
  )
}

// ---- Undo (board home/members-request-undo) ------------------------------------------------------

/** "Lina Moreau accepted · Undo · 8": the newest decision held for Undo, counting down. */
export function UndoBar() {
  useVersion()
  const [, tick] = useState(0)
  const h = heldDecisions().at(-1)
  useEffect(() => {
    if (!h) return
    const t = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(t)
  }, [h?.key])
  if (!h) return null
  const left = Math.max(1, Math.ceil((h.until - Date.now()) / 1000))
  return (
    <div className="undo-bar" role="status">
      <span>{h.label}</span>
      <button type="button" onClick={() => undoDecision(h.key)} aria-label={`Undo, ${left} seconds left`}>Undo · {Math.min(left, UNDO_MS / 1000)}</button>
    </div>
  )
}

export { DECIDE_ERRORS }
