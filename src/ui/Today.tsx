// Today: my to-dos, what is on today, what waits for my word, then everything new that is meant for me, newest first,
// whatever it is (a mention, a conversation, a group).
import { Under } from '../multi/Under'
import { shownTitle } from '../core/model'
import { useEffect, useRef, useState } from 'react'
import { giveTodo, taskAction } from '../core/actions'
import { Swipe } from './Requests'
import { personActRows } from '../core/activity'
import { charter, toAgree } from '../core/charter'
import { threads } from '../core/dm'
import { cohostInvites, loadCohostInvites } from '../core/cohost'
import { displayName, group, groups, hiddenFromMe } from '../core/model'
import { agentRequests, belfryRequests, groupRequests, requestCount, startRequests } from '../core/requests'
import { isBelfryAdmin } from '../core/people'
import { tag, useVersion } from '../core/store'
import { me } from '../core/sync'
import { channelUnread } from '../core/unread'
import { Avatar, Btn, go, openProfile, Sheet, useWide } from './common'
import { LatestActRows } from './Activity'
import { ChevronDownIcon, ChevronRightIcon, DocIcon, GearIcon, PeopleIcon, SearchIcon } from './icons'
import { mentions, isNew, preview } from './Mentions'
import { ListRow } from './ListRow'
import { DmRow } from './Messages'
import { MyFace } from './Pending'
import { amGuest, comingUp, EventLine, GroupRow, GuestHome, homeTitle, lastLine, myTodos, TodoNew, todoDone, todoPath, todoPlace, type MyTodo, type NewTodo } from './Places'

export function TodayScreen() {
  useVersion()
  const wide = useWide()
  const [added, setAdded] = useState<NewTodo[]>([]) // typed here just now: on top, also while they are still on their way
  const arrived = useRef(new Set<NewTodo>()) // those that were in my list once: gone from it, they are done or given away
  const [all, setAll] = useState(false)
  useEffect(() => { startRequests(); void loadCohostInvites() }, [])
  if (amGuest()) return <GuestHome />
  const isNew_ = (x: MyTodo, a: NewTodo) => x.title === a.title && x.g?.id === a.g?.id
  const { mine, open } = myTodos(), fresh = added.flatMap((a) => { const x = mine.find((m) => isNew_(m, a)); if (x) arrived.current.add(a); return x ?? [] }), coming = added.filter((a) => !arrived.current.has(a))
  const todos = [...new Set([...fresh, ...mine])]
  const asks = requestCount(), names = [...belfryRequests().map((p) => p.name), ...(isBelfryAdmin(me()) ? agentRequests().map((a) => `${a.name}, an agent`) : []), ...groupRequests().flatMap(({ list }) => list.map((a) => displayName(a.pubkey)))]
  const rules = charter().length ? toAgree() : [], co = cohostInvites()
  const soon = comingUp(), today = soon.filter((e) => e.start.toDateString() === new Date().toDateString() || +e.start < Date.now())
  const next = today.length ? today : soon.slice(0, 1)
  // everything new, in one line of time
  const seen = new Set<string>()
  const feed: { at: number; key: string; el: JSX.Element }[] = []
  for (const e of mentions(99).filter((x) => isNew(x))) {
    const h = tag(e, 'h')!, g = group(h)
    seen.add(h)
    feed.push({ at: e.created_at, key: e.id, el: <ListRow path={e.kind === 1111 ? `c/${encodeURIComponent(h)}/thread/${tag(e, 'E') || tag(e, 'e')}` : `c/${encodeURIComponent(h)}/m/${e.id}`} under=" " face={<Avatar pubkey={e.pubkey} size={36} />} name={`${displayName(e.pubkey)} · ${g?.name ?? h}`} line={<small>{preview(e.content || '') || 'a photo'}</small>} at={e.created_at} unread={1} /> })
  }
  for (const t of threads().filter((x) => x.unread)) feed.push({ at: t.last.at, key: t.conv, el: <DmRow t={t} /> })
  for (const g of groups()) if (g.isPod && !seen.has(g.id) && !hiddenFromMe(g) && (g.members.has(me()) || g.admins.has(me())) && channelUnread(g.id) > 0) feed.push({ at: lastLine(g.id)?.at ?? 0, key: g.id, el: <GroupRow g={g} /> })
  feed.sort((a, b) => b.at - a.at)
  const shown = all ? todos : todos.slice(0, 5)
  return (
    <div className="screen today">
      <div className="topbar">
        <h1>Today<Under>{homeTitle()}</Under></h1>
        {!wide && <button type="button" className="icon-btn" aria-label="Search" onClick={() => go('search')}><SearchIcon /></button>}
        {!wide && <button type="button" className="icon-btn" aria-label="Your profile" onClick={() => openProfile(me())}>{me() ? <MyFace size={30} alert /> : <GearIcon />}</button>}
      </div>
      <div className="scroll">
        {(asks > 0 || rules.length > 0 || co.length > 0) && <h3 className="pane-sec">Waiting for you</h3>}
        {asks > 0 && <button type="button" className="pane-line" onClick={() => go('requests')}><PeopleIcon /><span className="t">{asks} asking to join<small>{names.slice(0, 3).join(' · ')}</small></span><i className="pm-n">{asks}</i><ChevronRightIcon /></button>}
        {rules.length > 0 && <button type="button" className="pane-line" onClick={() => go('charter')}><DocIcon /><span className="t">{rules.length === 1 ? '1 new agreement to read' : `${rules.length} new agreements to read`}<small>{rules[0].title}</small></span><ChevronRightIcon /></button>}
        {co.map((x) => <button key={x.id} type="button" className="pane-line" onClick={() => go('events/' + encodeURIComponent(x.link))}><PeopleIcon /><span className="t">Host an event together?<small>{x.by?.name || 'Somebody'} asks you</small></span><ChevronRightIcon /></button>)}
        <h3 className="pane-sec">Your to-dos</h3>
        <TodoNew onAdd={(t, sent) => { setAdded((l) => [t, ...l.filter((a) => a.title !== t.title || a.g?.id !== t.g?.id)]); void sent.catch(() => setAdded((l) => l.filter((a) => a !== t))) }} />
        {coming.map((a) => <div key={'new:' + a.g?.id + a.title} className="home-row todo-row coming"><span className="check claimed" aria-hidden="true" /><span className="todo-open"><span className="t"><b>{shownTitle(a.title)}</b><small>{todoPlace(a)}</small></span></span></div>)}
        {shown.map((x) => <TodoRow key={x.id} x={x} />)}
        {(todos.length > shown.length || open > 0) && <button type="button" className="pane-line quiet" onClick={() => (todos.length > shown.length ? setAll(true) : go('todos'))}><span className="t">{todos.length > shown.length ? `${todos.length - shown.length} more` : 'All open to-dos'}</span>{todos.length > shown.length ? <ChevronDownIcon /> : <ChevronRightIcon />}</button>}
        {next.length > 0 && <><h3 className="pane-sec">{today.length ? 'On today' : 'Next'}</h3>{next.map((e) => <EventLine key={e.coord} e={e} />)}</>}
        {feed.length > 0 && <h3 className="pane-sec">New for you</h3>}
        {feed.length > 0 && <div className="list-rows">{feed.map((x) => <div key={x.key}>{x.el}</div>)}</div>}
        {mentions(1).length > 0 && <button type="button" className="pane-line quiet" onClick={() => go('mentions')}><span className="t">All mentions</span><ChevronRightIcon /></button>}
        {/* UI-94, UI-111: who did what, everywhere I can read; never a conversation */}
        {personActRows(null, 10).length > 0 && <section className="today-acts" aria-labelledby="today-acts-h"><h3 className="pane-sec" id="today-acts-h">Latest activity</h3><LatestActRows pk={null} n={10} /></section>}
      </div>
    </div>
  )
}

/** One to-do: the ring ticks it off, the row opens it. A finger: to the right gives it to someone, to the left takes it off me
 *  (deletes it, when I wrote it), with a few seconds to change one's mind. */
function TodoRow({ x }: { x: MyTodo }) {
  const wide = useWide()
  const [state, setState] = useState<'' | 'done' | 'off'>('')
  const [giving, setGiving] = useState(false)
  const wait = useRef<{ t: ReturnType<typeof setTimeout>; go: () => void } | null>(null)
  useEffect(() => () => { if (wait.current) { clearTimeout(wait.current.t); wait.current.go() } }, []) // left meanwhile: it goes
  const mine = x.t.author === me(), g = x.g
  const off = () => {
    if (!g) return
    const run = () => { wait.current = null; void (mine ? taskAction(g.id, x.id, 'delete') : giveTodo(g.id, x.t, 'nobody')) }
    setState('off'); wait.current = { t: setTimeout(run, 5000), go: run }
  }
  if (state === 'off') return <div className="home-row todo-row"><span className="t"><small>{mine ? 'Deleted' : 'No longer yours'}: {shownTitle(x.title)}</small></span><button type="button" className="link" onClick={() => { if (wait.current) clearTimeout(wait.current.t); wait.current = null; setState('') }}>Undo</button></div>
  const people = g ? [...new Set([...g.admins, ...g.members])].filter((k) => k !== me()) : []
  return (
    <>
      <Swipe enabled={!wide && !!g} labels={['Give to…', mine ? 'Delete' : 'Not me']} onAccept={() => setGiving(true)} onDecline={off}>
        <div className={'home-row todo-row' + (state === 'done' ? ' done' : '')}>
          <Btn className={'check' + (x.t.assignee ? ' claimed' : '')} aria-label={`Mark “${shownTitle(x.title)}” as done`} onClick={async () => { setState('done'); try { await todoDone(x) } catch (e) { setState(''); throw e } }}>{state === 'done' ? '✓' : ''}</Btn>
          <button type="button" className="todo-open" onClick={() => go(todoPath(x))}><span className="t"><b>{shownTitle(x.title)}</b><small>{todoPlace(x)}</small></span><ChevronRightIcon /></button>
        </div>
      </Swipe>
      {giving && g && <Sheet title="Give it to" onClose={() => setGiving(false)}>
        {!people.length && <p className="hint">Nobody else is in {todoPlace(x)} yet.</p>}
        {people.map((k) => <Btn key={k} className="act" onClick={async () => { await giveTodo(g.id, x.t, k); setGiving(false) }}><Avatar pubkey={k} size={28} />{displayName(k)}</Btn>)}
      </Sheet>}
    </>
  )
}
