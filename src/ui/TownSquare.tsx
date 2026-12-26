// The town square: what is said in every channel of the town, as one conversation, the newest at the bottom next to the field;
// the channels are its filters. With one chosen its name, what it is about and its menu are in the bar, and the field writes
// there; with All, in the Town square. A message opens its thread.
import { Under } from '../multi/Under'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { NAME } from '../config'
import { knownGroupsKey } from '../core/dm'
import { reading } from '../core/guestmode'
import { mailThreads } from '../core/mailthreads'
import { authorOf, displayName, group, groups, hashName, isAnnouncement, messages, plainRefs, profiles, reactions, threadsOf, type Group, type Message } from '../core/model'
import { inOrder } from '../core/order'
import { OnShow } from '../core/onshow'
import { markRead, readUpTo } from '../core/readstate'
import { isNew, mentions } from './Mentions'
import { newQuestionCard } from '../core/applications'
import { tag, useVersion } from '../core/store'
import { channelUnread } from '../core/unread'
import { Conversation, EditSheet, isCardLine, MessageActions, NewTodoSheet, Row } from './Chat'
import { InFeed } from './Buttons'
import { go, PaneEl } from './common'
import { useCommunityName } from './community'
import { Filters } from './Filters'
import { SearchIcon } from './icons'
import { ChannelHeader } from './ChannelHeader'
import { runsGroup } from '../core/access'
import { me } from '../core/sync'
import { covered } from './panes/Panes'
import { NEW_TODO_EVENT } from './TodoField'
import { isTownChannel } from './Places'

type Said = { g: Group; m: Message }
const PAGE = 30
const c = (id: string) => 'c/' + encodeURIComponent(id)

export function TownSquare({ channel }: { channel?: string }) {
  useVersion()
  const community = useCommunityName(NAME)
  const town = inOrder(groups().filter((g) => isTownChannel(g.id) && !g.archived))
  const on = channel && town.some((g) => g.id === channel) ? channel : ''
  const [many, setMany] = useState(PAGE)
  const [acting, setActing] = useState<{ x: Said; emoji: boolean } | null>(null)
  const [editing, setEditing] = useState<Said | null>(null)
  const [todo, setTodo] = useState<{ text: string; from?: string } | null>(null) // a message too long for a to-do of its own words
  const inPane = useContext(PaneEl)
  useEffect(() => {
    const f = (e: Event) => { const d = (e as CustomEvent<{ text: string; from?: string; pane?: HTMLElement | null }>).detail; if (d.pane && d.pane === inPane) setTodo(d) }
    addEventListener(NEW_TODO_EVENT, f)
    return () => removeEventListener(NEW_TODO_EVENT, f)
  }, [inPane])
  // as a conversation: the newest at the bottom, next to the field (Xavier, 25 Dec); older ones come as one scrolls up
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true), tall = useRef(0)
  useEffect(() => { setMany(PAGE); stick.current = true }, [on])

  const lists = town.filter((g) => !on || g.id === on).map((g) => messages(g.id))
  const feed = useMemo(() => {
    const out: Said[] = [], key = knownGroupsKey()
    for (const g of town) {
      if (on && g.id !== on) continue
      const mail = mailThreads(g.id, key).of // e-mails stay in their channel
      const l = messages(g.id)
      for (let i = l.length - 1, n = 0; i >= 0 && n < 200; i--) if (!mail.has(l[i].ev.id) && !isCardLine(l[i]) && !newQuestionCard(l[i].ev, g.id)) { out.push({ g, m: l[i] }); n++ }
    }
    return out.sort((a, b) => b.m.ev.created_at - a.m.ev.created_at)
  }, [on, ...lists]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = feed.slice(0, many).reverse(), ps = profiles()
  // at the end it stays at the end; older ones added above leave what one reads where it is
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (stick.current) el.scrollTop = el.scrollHeight
    else if (tall.current && el.scrollHeight > tall.current && el.scrollTop < 900) el.scrollTop += el.scrollHeight - tall.current
    tall.current = el.scrollHeight
  }, [on, shown.length, shown.at(-1)?.m.ev.id])
  useEffect(() => { // a picture that loads, the keyboard, the bar
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight })
    ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [])

  // what counts as read (the lead, 25 Dec): a channel up to the newest of ITS messages that stood on show for a second, never
  // past one that names me and wasn't: that one stays in Today until it was seen or opened
  const onShow = useRef(new OnShow())
  useEffect(() => {
    const el = scroller.current
    if (!el || typeof IntersectionObserver !== 'function') return
    const inView = new Set<HTMLElement>()
    let was = false
    const look = () => {
      const box = el.getBoundingClientRect(), s = onShow.current
      const front = document.visibilityState === 'visible' && !covered(el), back = front && !was
      was = front
      const more = s.look(performance.now(), front, [...inView].map((x) => {
        const r = x.getBoundingClientRect()
        return { id: x.dataset.said!, height: r.height, visible: Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) }
      }), box.height)
      if (!more && !(back && s.seen.size)) return // back: a mention that held newer ones may have been read in its own place
      const saidOf = (id: string, channel: string, at: number) => ({ id, channel, at })
      const named = mentions(99).filter((e) => e.kind === 9 && isNew(e)).map((e) => saidOf(e.id, tag(e, 'h') ?? '', e.created_at))
      for (const [g, at] of s.marks(feed.map((x) => saidOf(x.m.ev.id, x.g.id, x.m.ev.created_at)), named, () => true, (g) => readUpTo('c', g))) markRead('c', g, at)
    }
    const io = new IntersectionObserver((l) => { for (const e of l) { if (e.isIntersecting) inView.add(e.target as HTMLElement); else inView.delete(e.target as HTMLElement) } look() }, { root: el })
    for (const x of el.querySelectorAll<HTMLElement>('[data-said]')) io.observe(x)
    // a scroll within a message, a pane that comes over the feed or goes: nothing says so, so it looks while something waits to be seen
    const t = setInterval(() => { if (!was || [...inView].some((x) => !onShow.current.seen.has(x.dataset.said!))) look() }, 250)
    document.addEventListener('visibilitychange', look)
    return () => { io.disconnect(); clearInterval(t); document.removeEventListener('visibilitychange', look) }
  }, [shown.map((x) => x.m.ev.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps

  const todoIn = todo && feed.find((x) => x.m.ev.id === todo.from)?.g.id
  const here = on ? group(on) : undefined, writeIn = here ?? town.find((g) => g.id === 'general') ?? town[0]
  const open = (x: Said, reply = false) => go(`${c(x.g.id)}/thread/${x.m.ev.id}${reply ? '/reply' : ''}`)
  const said = (
    <div className="scroll town-feed" ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; tall.current = el.scrollHeight; if (many < feed.length && el.scrollTop < 700) setMany((n) => n + PAGE) }}>
      <div className="feed">
        <InFeed.Provider value={true}>{shown.map((x) => (
          <div key={x.m.ev.id} className="feed-item" data-said={x.m.ev.id}>
            <Row m={x.m} head groupId={x.g.id} name={displayName(authorOf(x.m.ev), ps)} reactions={reactions(x.g.id).get(x.m.ev.id) ?? []} announce={isAnnouncement(x.m, x.g)}
              tag={on ? undefined : <button type="button" className="feed-where" onClick={() => go('town/' + encodeURIComponent(x.g.id))}>{hashName(x.g)}</button>}
              thread={threadsOf(x.g.id).get(x.m.ev.id)} onThread={() => open(x)} onOpenThread={() => open(x)} onAct={(emoji) => { if (!reading()) setActing({ x, emoji: !!emoji }) }} />
          </div>
        ))}</InFeed.Provider>
        {!feed.length && <div className="empty">{town.length ? 'Nothing said here yet.' : 'No channels yet. They appear here once the relay answers.'}</div>}
      </div>
    </div>
  )
  const mayWrite = !!writeIn && !(writeIn.closed && !writeIn.members.has(me()) && !runsGroup(writeIn))
  return (
    <div className="screen town-square">
      {here ? <ChannelHeader key={here.id} id={here.id} left={null} onTopic={(t) => go(`${c(here.id)}` + (t ? `/t/${encodeURIComponent(t)}` : ''))} sub={here.about ? plainRefs(here.about, '').replace(/[*_`#>]/g, '').split('\n')[0] : undefined} />
        : <div className="topbar">
          <h1>Town square<Under>{community}</Under></h1>
          <button type="button" className="icon-btn" aria-label="Search" onClick={() => go('search')}><SearchIcon /></button>
        </div>}
      <Filters label="Channels" on={on} onPick={(k) => go(k ? 'town/' + encodeURIComponent(k) : 'town')}
        items={[{ k: '', label: 'All' }, ...town.map((g) => ({ k: g.id, label: hashName(g), news: channelUnread(g.id) > 0 }))]}
        end={<button type="button" className="fchip quiet" onClick={() => go('town/channels')}>All channels ›</button>} />
      {writeIn ? <Conversation key={'field:' + writeIn.id + (here ? '' : ':all')} id={writeIn.id} events readOnly={!mayWrite} feed={said} placeholder={here || writeIn.id !== 'general' ? undefined : 'Message Town square'} onSent={() => { stick.current = true }} /> : said}
      {acting && <MessageActions m={acting.x.m} groupId={acting.x.g.id} mine={reactions(acting.x.g.id).get(acting.x.m.ev.id) ?? []} emojiOnly={acting.emoji} thread={threadsOf(acting.x.g.id).get(acting.x.m.ev.id)} onClose={() => setActing(null)}
        onReply={() => open(acting.x, true)} onThread={() => open(acting.x)} onEdit={() => setEditing(acting.x)} />}
      {todo && todoIn && <NewTodoSheet groupId={todoIn} initial={todo.text} from={todo.from} onClose={() => setTodo(null)} />}
      {editing && <EditSheet m={editing.m} groupId={editing.g.id} onClose={() => setEditing(null)} />}
    </div>
  )
}
