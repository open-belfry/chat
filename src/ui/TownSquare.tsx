// The town square: what is said in every channel of the town, newest first, as one feed; the channels are its filters. A
// message opens its thread; "Open the channel" is the channel as a chat, with its members, notifications and settings.
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { NAME } from '../config'
import { knownGroupsKey } from '../core/dm'
import { reading } from '../core/guestmode'
import { mailThreads } from '../core/mailthreads'
import { authorOf, displayName, group, groups, hashName, isAnnouncement, messages, profiles, reactions, threadsOf, type Group, type Message } from '../core/model'
import { inOrder } from '../core/order'
import { markRead } from '../core/readstate'
import { newQuestionCard } from '../core/applications'
import { useVersion } from '../core/store'
import { channelNewest, channelUnread } from '../core/unread'
import { EditSheet, isCardLine, MessageActions, NewTodoSheet, Row } from './Chat'
import { InFeed } from './Buttons'
import { go, PaneEl } from './common'
import { useCommunityName } from './community'
import { Filters } from './Filters'
import { ChevronRightIcon, PlusIcon, SearchIcon } from './icons'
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
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => { setMany(PAGE); if (scroller.current) scroller.current.scrollTop = 0 }, [on])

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
  const shown = feed.slice(0, many), ps = profiles()

  // a channel counts as read once its newest message has been on show a moment
  useEffect(() => {
    const el = scroller.current
    if (!el || typeof IntersectionObserver !== 'function') return
    const wait = new Map<Element, ReturnType<typeof setTimeout>>()
    const io = new IntersectionObserver((l) => {
      for (const e of l) {
        const id = (e.target as HTMLElement).dataset.newest!
        clearTimeout(wait.get(e.target))
        if (e.isIntersecting) wait.set(e.target, setTimeout(() => { if (document.visibilityState === 'visible' && !covered(el)) markRead('c', id, channelNewest(id)) }, 1200))
      }
    }, { root: el, threshold: 0.4 })
    for (const x of el.querySelectorAll('[data-newest]')) io.observe(x)
    return () => { io.disconnect(); for (const t of wait.values()) clearTimeout(t) }
  }, [shown.map((x) => x.m.ev.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps

  const todoIn = todo && feed.find((x) => x.m.ev.id === todo.from)?.g.id
  const seen = new Set<string>()
  const here = on ? group(on) : undefined, writeIn = here ?? town.find((g) => g.id === 'general') ?? town[0]
  const open = (x: Said, reply = false) => go(`${c(x.g.id)}/thread/${x.m.ev.id}${reply ? '/reply' : ''}`)
  return (
    <div className="screen town-square">
      <div className="topbar">
        <h1>Town square<small>{community}</small></h1>
        <button type="button" className="icon-btn" aria-label="Search" onClick={() => go('search')}><SearchIcon /></button>
      </div>
      <Filters label="Channels" on={on} onPick={(k) => go(k ? 'town/' + encodeURIComponent(k) : 'town')}
        items={[{ k: '', label: 'All' }, ...town.map((g) => ({ k: g.id, label: hashName(g), news: channelUnread(g.id) > 0 }))]}
        end={<button type="button" className="fchip quiet" onClick={() => go('town/channels')}>All channels ›</button>} />
      <div className="scroll" ref={scroller} onScroll={(e) => { const el = e.currentTarget; if (many < feed.length && el.scrollHeight - el.scrollTop - el.clientHeight < 900) setMany((n) => n + PAGE) }}>
        {here && <button type="button" className="pane-line" onClick={() => go(c(here.id))}><span className="t">Open the channel<small>{here.about || 'Chat, members, notifications'}</small></span><ChevronRightIcon /></button>}
        {writeIn && !reading() && <button type="button" className="pane-line new" onClick={() => { go(c(writeIn.id)); setTimeout(() => document.querySelector<HTMLElement>(`.pane:not([inert]) .composer textarea`)?.focus(), 420) }}><span className="plus"><PlusIcon /></span><span className="t">New message in {hashName(writeIn)}</span></button>}
        <div className="feed">
          <InFeed.Provider value={true}>{shown.map((x) => {
            const newest = !seen.has(x.g.id)
            seen.add(x.g.id)
            return (
              <div key={x.m.ev.id} className="feed-item" data-newest={newest ? x.g.id : undefined}>
                <Row m={x.m} head groupId={x.g.id} name={displayName(authorOf(x.m.ev), ps)} reactions={reactions(x.g.id).get(x.m.ev.id) ?? []} announce={isAnnouncement(x.m, x.g)}
                  tag={on ? undefined : <button type="button" className="feed-where" onClick={() => go('town/' + encodeURIComponent(x.g.id))}>{hashName(x.g)}</button>}
                  thread={threadsOf(x.g.id).get(x.m.ev.id)} onThread={() => open(x)} onOpenThread={() => open(x)} onAct={(emoji) => { if (!reading()) setActing({ x, emoji: !!emoji }) }} />
              </div>
            )
          })}</InFeed.Provider>
          {!feed.length && <div className="empty">{town.length ? 'Nothing said here yet.' : 'No channels yet. They appear here once the relay answers.'}</div>}
        </div>
      </div>
      {acting && <MessageActions m={acting.x.m} groupId={acting.x.g.id} mine={reactions(acting.x.g.id).get(acting.x.m.ev.id) ?? []} emojiOnly={acting.emoji} thread={threadsOf(acting.x.g.id).get(acting.x.m.ev.id)} onClose={() => setActing(null)}
        onReply={() => open(acting.x, true)} onThread={() => open(acting.x)} onEdit={() => setEditing(acting.x)} />}
      {todo && todoIn && <NewTodoSheet groupId={todoIn} initial={todo.text} from={todo.from} onClose={() => setTodo(null)} />}
      {editing && <EditSheet m={editing.m} groupId={editing.g.id} onClose={() => setEditing(null)} />}
    </div>
  )
}
