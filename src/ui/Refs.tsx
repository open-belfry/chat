// A reference to a channel, group, event, proposal, to-do, message, person or drop box (core/refs.ts): its name inside the text
// (tappable; grey words when I can't open it), a preview box when it ends the message. Loading:
// a grey bar, then after ~5 s the kind's word (GroupName's shared rule).
import { shownTitle } from '../core/model'
import './DmTodos' // (it says what a link into a private conversation is, when this device has it)
import { PLACE_NAMES } from '../core/places'
import { useEffect, useState } from 'react'
import { useVersion } from '../core/store'
import { me } from '../core/sync'
import { hashName, channelIcon, displayName, group, peopleCount, plainRefs, profiles, proposalFor, STATUS_LABEL } from '../core/model'
import { Avatar, go } from './common'
import { isGuest } from '../core/invite'
import { peopleOnly } from './readline'
import { PeopleIcon } from './icons'
import { TodoNow, todoNow } from './TodoNow'
import { ExpenseBox } from './ExpenseBits'
import { TodoStateIcon } from './Activity'
import { deletedWords, kindWord, lockedWords, resolveRef, type Ref, type RefKind } from '../core/refs'
import { EventCard } from './Calendar'
import { useCommunityName } from './community'
import { NAME } from '../config'

const START = Date.now()
const WAIT = 5000
function useWaited() {
  const [, tick] = useState(0)
  const waited = Date.now() - START > WAIT
  useEffect(() => {
    if (waited) return
    const t = setTimeout(() => tick((x) => x + 1), WAIT - (Date.now() - START) + 50)
    return () => clearTimeout(t)
  }, [waited])
  return waited
}

const mark = (k: RefKind) => (k === 'dm' ? '💬 ' : k === 'channel' || k === 'group' ? '#' : k === 'event' ? '📅 ' : k === 'todo' ? '☐ ' : k === 'message' ? '💬 ' : k === 'person' ? '@' : k === 'drop' ? '📥 ' : k === 'note' ? '📝 ' : k === 'expense' ? '🧾 ' : '☑️ ')
/** A drop box opens its page outside the chat, in a new tab. */
const openOut = (href: string) => window.open(href, '_blank', 'noopener')
import { foldHead } from '../lib/fold'
import { NoteLinkBox } from './Notes'
const excerpt = (t: string) => { const s = plainRefs(t).replace(/\s+/g, ' ').trim(); return s.length > 160 ? s.slice(0, 159) + '…' : s }
const until = (t?: number) => (t ? new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '')

/** Inside the text: the name, tappable. */
export function RefName({ r }: { r: Ref }) {
  useVersion()
  const waited = useWaited()
  const x = resolveRef(r, me())
  if (x.state === 'deleted') return <span className="ref-off">{deletedWords(x.kind)}</span>
  if (x.state === 'locked') return <span className="ref-off">{lockedWords(x.kind)}</span>
  if (x.state === 'loading' && x.kind === 'drop' && x.href) return <button type="button" className="mention channel-ref" onClick={(e) => { e.stopPropagation(); openOut(x.href!) }}>📥 a drop box</button>
  if (x.state === 'loading' || (x.group?.unnamed && !x.event && !x.proposal && !x.task && !x.msg && x.kind !== 'drop')) {
    if (!waited) return <span className="name-skel ref-skel" role="img" aria-label="Loading" />
    return <span className="ref-off">{kindWord(x.kind)}</span>
  }
  const tap = (e: React.MouseEvent) => { e.stopPropagation(); if (x.href) openOut(x.href); else go(x.route!) }
  if (x.kind === 'dm') return <button type="button" className="mention channel-ref" onClick={tap}>{x.task ? (x.task.done ? '☑ ' : '☐ ') + x.task.title : `a message from ${displayName(x.pubkey!)}`}</button>
  if (x.kind === 'person') return <button type="button" className="mention" onClick={tap}>@{displayName(x.pubkey!)}</button>
  if (x.kind === 'todo') return <button type="button" className="mention channel-ref" onClick={tap}>{x.task!.done ? '☑ ' : '☐ '}{shownTitle(x.task!.title)}</button>
  if (x.kind === 'message') return <button type="button" className="mention channel-ref" onClick={tap}>a message from {displayName(x.msg!.pubkey)}</button>
  if (x.kind === 'drop') return <button type="button" className="mention channel-ref" onClick={tap}>📥 the drop box{x.group ? ` of ${hashName(x.group)}` : ''}</button>
  if (x.kind === 'note') return <button type="button" className="mention channel-ref" onClick={tap}>📝 {shownTitle(x.note!.title)}</button>
  const name = x.event?.title || x.proposal?.title || x.group!.name
  const icon = x.kind === 'channel' || x.kind === 'group' ? channelIcon(x.group) : mark(x.kind)
  return (
    <button type="button" className="mention channel-ref" onClick={(e) => { e.stopPropagation(); go(x.route!) }}>
      {icon === '🌐' || (icon === '#' && name !== PLACE_NAMES.general) ? (name === PLACE_NAMES.general ? '' : '#') : icon === '#' ? '' : icon + (x.kind === 'group' ? ' ' : '')}{name}
    </button>
  )
}

const KIND_LABEL: Record<RefKind, string> = { dm: 'Private conversation', channel: 'Channel', group: 'Group', event: 'Event', proposal: 'Proposal', todo: 'To-do', message: 'Message', person: 'Person', drop: 'Drop box', note: 'Note', expense: 'Expense' }

/** At the end of a message: a box that opens it. */
export function RefPreview({ r }: { r: Ref }) {
  useVersion()
  const waited = useWaited()
  const community = useCommunityName(NAME)
  const x = resolveRef(r, me())
  if (r.type === 'note') return <NoteLinkBox who={r.who} d={r.d} /> // CH-93: title and author, never the address
  if (x.kind === 'event' && x.event && x.state === 'ok') return <div className="ev-cards ref-pv-ev"><EventCard coord={x.event.coord} fallback="" /></div>
  if (x.state === 'locked' || x.state === 'deleted') {
    // an event's chat I'm not in: a member could still read it, so no lock and no claim (a private group, or for a guest: nobody else opens it)
    const mayRead = x.state === 'locked' && !!x.group && !peopleOnly(x.group) && !isGuest(me())
    const what = x.state === 'deleted' ? deletedWords(x.kind) : lockedWords(x.kind)
    return (
      <div className={'ref-pv off' + (x.kind === 'dm' ? ' dm-off' : '')} role="note">
        <span className="ib" aria-hidden="true">{mayRead ? <PeopleIcon /> : '🔒'}</span>
        <span className="rt"><span className="t1">{what[0].toUpperCase() + what.slice(1)}</span>
          {x.state === 'locked' && <span className="t2">{mayRead ? 'You’re not in it' : x.kind === 'dm' ? 'It opens only for the people in it' : x.kind === 'channel' ? `Only members of ${community} can open it` : 'Only its members can open it'}</span>}</span>
      </div>
    )
  }
  const tap = (e: React.MouseEvent) => { e.stopPropagation(); if (x.href) openOut(x.href); else go(x.route!) }
  if (x.expense && x.state === 'ok') return <ExpenseBox place={x.expense.conv ? { conv: x.expense.conv } : { groupId: x.group!.id }} id={x.expense.id} where={x.expense.conv ? '' : ` in ${hashName(x.group!)}`} onClick={tap} />
  if (x.kind === 'dm' && x.state === 'ok') { // CH-135: who wrote it or the to-do, never the words: such a link can stand in a public channel
    const t = x.task
    return (
      <button type="button" className={'ref-pv ref-pv-dm' + (t?.done ? ' done' : '')} aria-label={t ? `Open the to-do ${shownTitle(t.title)}` : `Open the message from ${displayName(x.pubkey!)}`} onClick={tap}>
        {t ? <span className="ib" aria-hidden="true"><TodoStateIcon state={todoNow(t).state} /></span> : <Avatar pubkey={x.pubkey!} size={40} />}
        <span className="rt"><span className="t1">{t ? t.title : displayName(x.pubkey!)}</span><span className="t2">{t ? <TodoNow t={t} /> : 'Message in a private conversation'}</span></span>
      </button>
    )
  }
  const inChan = x.group ? ` in ${hashName(x.group)}` : ''
  if (x.kind === 'person') {
    const p = profiles().get(x.pubkey!)
    const name = displayName(x.pubkey!)
    return (
      <button type="button" className="ref-pv" aria-label={`Open ${name}'s profile`} onClick={tap}>
        <Avatar pubkey={x.pubkey!} size={40} />
        <span className="rt"><span className="t1">{name}</span><span className="t2">{isGuest(x.pubkey!) ? 'Guest' : p?.nip05?.includes('@') ? p.nip05 : 'Person'}</span></span>
      </button>
    )
  }
  if (x.kind === 'drop' && (x.state === 'ok' || x.state === 'loading')) {
    return (
      <button type="button" className="ref-pv" aria-label="Open the drop box" onClick={tap}>
        <span className="ib" aria-hidden="true">📥</span>
        <span className="rt"><span className="t1">Drop box</span>
          <span className="t2">{x.group ? `Files go to ${hashName(x.group)}` : 'Send files without an account'}{x.until ? ` · until ${until(x.until)}` : ''}</span></span>
      </button>
    )
  }
  if (x.kind === 'todo' && x.task && x.state === 'ok') {
    const t = x.task
    return (
      <button type="button" className={'ref-pv ref-pv-todo' + (t.done ? ' done' : '')} aria-label={`Open the to-do ${shownTitle(t.title)}`} onClick={tap}>
        <span className="ib" aria-hidden="true"><TodoStateIcon state={todoNow(t).state} /></span>
        <span className="rt"><span className="t1">{shownTitle(t.title)}</span>
          <span className="t2">{'To-do' + inChan}</span><span className="t2"><TodoNow t={t} /></span></span>
      </button>
    )
  }
  if (x.kind === 'message' && x.msg && x.state === 'ok') {
    const m = x.msg
    return (
      <button type="button" className="ref-pv ref-pv-msg" aria-label={`Open the message from ${displayName(m.pubkey)}`} onClick={tap}>
        <Avatar pubkey={m.pubkey} size={40} />
        <span className="rt"><span className="t1">{displayName(m.pubkey)}</span>
          <span className="t2">{'Message' + (x.event ? ` in ${x.event.title}` : inChan)}</span>
          {m.content && <span className="d">{excerpt(foldHead(m.content))}</span>}</span>
      </button>
    )
  }
  if (x.state === 'loading' || x.group?.unnamed) {
    return (
      <div className="ref-pv" role="note" aria-label={waited ? kindWord(x.kind) : 'Loading'}>
        <span className="ib" aria-hidden="true">{mark(x.kind).trim()}</span>
        <span className="rt">{waited ? <span className="t1">{kindWord(x.kind)}</span> : <><span className="name-skel" /><span className="name-skel short" /></>}</span>
      </div>
    )
  }
  const g = x.group
  const p = x.proposal ?? (x.kind === 'proposal' && g ? proposalFor(g.id) : undefined)
  const name = x.event?.title || p?.title || g?.name || ''
  const parent = p && group(p.groupId)?.parent
  const sub = x.kind === 'proposal'
    ? ['Proposal' + (parent && group(parent) ? ` in ${hashName(group(parent)!)}` : ''), p ? STATUS_LABEL[p.status] : ''].filter(Boolean).join(' · ')
    : [KIND_LABEL[x.kind], peopleCount(g!, g!.members.size), g!.closed ? 'closed' : ''].filter(Boolean).join(' · ')
  const votes = p?.poll ? [...p.poll.votes.values()] : []
  const about = p?.summary || g?.about
  return (
    <button type="button" className="ref-pv" aria-label={`Open the ${x.kind} ${name}`} onClick={(e) => { e.stopPropagation(); go(x.route!) }}>
      <span className="ib" aria-hidden="true">{x.kind === 'proposal' ? '☑️' : channelIcon(g)}</span>
      <span className="rt">
        <span className="t1">{name}</span>
        <span className="t2">{sub}</span>
        {about && <span className="d">{about}</span>}
        {votes.length > 0 && <span className="votes">{['yes', 'no', 'abstain'].map((v) => { const n = votes.filter((x) => x === v).length; return n ? <span key={v}>{n} {v === 'yes' ? 'for' : v === 'no' ? 'against' : 'abstain'}</span> : null })}</span>}
      </span>
    </button>
  )
}
