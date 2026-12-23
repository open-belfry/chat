// The To-dos column (Xavier 16–17 Dec, canvas "Belfry · To-dos column", boards todo-column/*): one
// component for a conversation (a DM, a group DM) and for one person or agent (from a profile).
// Header: ‹ (closes it), To-dos and the summary under it ("8 open · 3 of 11 done today"). Faces with
// each one's progress today; a face (or Nobody yet) filters. Working on now, Up next, Open, Done today.
// At the foot THE composer: "New to-do" (for the tapped face: "New to-do for Ben"), + attaches
// pictures, files, audio onto the to-do itself (CH-101). A row opens the to-do in place of the list
// (todo-column/todo): its details, pictures and files, one feed (what happened, the comments), a
// composer to comment. Anyone who may do it changes it (CH-106: 1010 edits, ✎ lines).
import { getBackend } from '../config'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { nip19 } from 'nostr-tools'
import { convName, dmTodoRumors, imetaFields, peers, sealTodoFiles, sendConvTodo, sendConvTodoWithFiles, todoConvs, todoFileUrl, type Conv } from '../core/dm'
import { BEAT_FRESH, displayName, EVERYBODY, workingFor, doneBy, doneToday, everybodyPeople, group, groups, namedFirst, openFor, tasklist, type Task } from '../core/model'
import { isAgent } from '../core/invite'
import { addTask, assignTask, giveTodo, taskAction, type TodoChoice } from '../core/actions'
import { me } from '../core/sync'
import { all, useVersion } from '../core/store'
import { plainError } from '../core/net'
import { isTownChannel } from './Places'
import { DESCRIPTION_MAX, titleAndFiles, fileName, type TodoEdit } from '../core/convtodos'
import { Avatar, Btn, ConfirmSheet, Sheet, SheetOrPopover, back, fmtDay, fmtTime, go, useNow, type Anchor } from './common'
import { TODO_MAX, TODO_NEAR } from './TodoField'
import { CompBox } from './CompBox'
import { TypeChip } from './ComposerRow'
import { ArrowUpIcon, CalendarIcon, Caret, CheckIcon, ClockIcon, CloseIcon, ImageIcon, PauseIcon, PersonPlusIcon, PlayIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, LinkIcon, MoreIcon, PencilIcon, PeopleIcon, PlusIcon, TodoIcon, TrashIcon } from './icons'
import { TodoStateIcon } from './Activity'
import { AttachSheet, DmRecordSheet } from './DmFiles'
import { dmTasks } from './DmTodos'
import { ArrowIcon, MoveColumn, MovedBar, MovedFoot, MovedHere } from './TodoMove'
import { movingTo } from '../core/todomove'

type T = Task & { due?: number; files?: string[][]; edits?: TodoEdit[]; description?: string }
const enc = encodeURIComponent
const first = (pk: string) => (pk === me() ? 'You' : displayName(pk).split(' ')[0])

// ---- state of a to-do -----------------------------------------------------------------------------
/** On it now: its assignee started it and hasn't stopped (an agent: its heartbeat is fresh). */
export function working(t: T, now = Date.now() / 1000): boolean {
  if (t.everybody) return workingFor(t, me()) // CH-132: my own start, whoever else started it
  if (!t.assignee || t.done) return false
  if (isAgent(t.assignee)) return !!t.beat && now - t.beat < BEAT_FRESH
  const last = [...t.history].reverse().find((h) => ['working', 'idle', 'claim', 'unclaim', 'assign', 'unassign', 'done', 'undone'].includes(h.what))
  return last?.what === 'working' && last.who === t.assignee
}
/** CH-118: everybody's to-do, as one person sees it: their own mark (when they did it), or none */
const markOf = (t: T, pk: string) => (t.everybody ? t.marks?.get(pk) : undefined)
/** done as far as PK goes: the place's done, or (everybody's) their own mark */
export const doneFor = (t: T, pk: string) => t.done || markOf(t, pk) !== undefined
/** "Everybody · 2 of 4 done" in a closed or private group, "Everybody · 2 done" in an open channel (CH-118) */
export function everybodyWords(t: T, groupId?: string): string {
  const ppl = groupId ? everybodyPeople(groupId) : undefined
  const n = ppl ? ppl.filter((p) => t.marks?.has(p)).length : t.marks?.size ?? 0
  return ppl ? `Everybody · ${n} of ${ppl.length} done` : `Everybody · ${n} done`
}
const since = (t: T) => [...t.history].reverse().find((h) => h.what === 'working' && h.who === (t.everybody ? me() : t.assignee))?.at ?? t.beat ?? t.at
/** "10:12", "yesterday", "Mon 15 Dec" */
function when(at: number): string {
  const d = new Date(at * 1000), now = new Date()
  if (d.toDateString() === now.toDateString()) return fmtTime(at)
  const y = new Date(now); y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
/** a due date: "Sun" within the week, else "Sat 20 Dec" */
export function dueWords(due: number): string {
  const d = new Date(due * 1000), days = (due * 1000 - Date.now()) / 86_400_000
  return days > -1 && days < 6 ? d.toLocaleDateString(undefined, { weekday: 'short' }) : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
export const dueLong = (due: number) => new Date(due * 1000).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

interface Sections { now: T[]; next: T[]; open: T[]; today: T[] }
/** The sections of a list; FOR: one person's list (a face picked, a profile): everybody's they marked today is
 *  in their Done today (before today: gone), and each section has theirs by name first (CH-126). MARKS: whose
 *  marks place everybody's when no face is picked (the lead, 22 Dec: mine), without the CH-126 order. */
function sections(tasks: T[], forPk?: string, marks?: string): Sections {
  const plain = !forPk
  forPk ||= marks
  const mark = (t: T) => (forPk && t.everybody && !t.done ? markOf(t, forPk) : undefined)
  const live = tasks.filter((t) => !t.done && mark(t) === undefined)
  const s: Sections = {
    now: live.filter((t) => working(t)).sort((a, b) => since(a) - since(b)),
    next: live.filter((t) => (t.assignee || t.everybody) && !working(t)).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.at - b.at),
    open: live.filter((t) => !t.assignee && !t.everybody).sort((a, b) => a.at - b.at),
    today: tasks.filter((t) => (mark(t) !== undefined ? mark(t)! * 1000 >= new Date().setHours(0, 0, 0, 0) : t.done && doneToday(t))).sort((a, b) => (mark(b) ?? doneBy(b)?.at ?? 0) - (mark(a) ?? doneBy(a)?.at ?? 0)),
  }
  if (!forPk || plain) return s
  const by = (t: T) => t
  return { now: namedFirst(s.now, by), next: namedFirst(s.next, by), open: namedFirst(s.open, by), today: namedFirst(s.today, by) }
}
/** "8 open · 3 of 11 done today" */
export function summary(tasks: T[]): string {
  const open = tasks.filter((t) => !t.done).length, today = tasks.filter((t) => t.done && doneToday(t)).length
  return `${open} open · ${today} of ${open + today} done today`
}
/** a person's day: done today of (done today + open on them) */
function dayOf(tasks: T[], pk: string) {
  // CH-118: everybody's counts for each person: open until their own mark, done today by it
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const done = tasks.filter((t) => (t.everybody ? (markOf(t, pk) ?? 0) * 1000 >= today.getTime() : t.done && doneToday(t) && (doneBy(t)?.who ?? t.assignee) === pk)).length
  const open = tasks.filter((t) => openFor(t, pk)).length
  return { done, total: done + open }
}

function Ring({ frac, size = 40, agent }: { frac: number; size?: number; agent?: boolean }) {
  const r = size / 2 - 2, c = 2 * Math.PI * r
  return (
    <svg className={'tc-ring' + (agent ? ' agent' : '')} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} />
      <circle cx={size / 2} cy={size / 2} r={r} className="fill" strokeDasharray={`${(frac * c).toFixed(2)} ${c.toFixed(2)}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  )
}

/** A picture of a to-do (one imeta), opened (decrypted when it is encrypted) */
function Pic({ imeta, size, onClick, label }: { imeta: string[]; size?: number; onClick?: () => void; label?: string }) {
  const [url, setUrl] = useState('')
  const [bad, setBad] = useState(false)
  useEffect(() => { let live = true; todoFileUrl(imeta).then((u) => { if (live) setUrl(u) }, () => { if (live) setBad(true) }); return () => { live = false } }, [imeta.join('\n')])
  const st = size ? { width: size, height: size } : undefined
  const inner = url ? <img src={url} alt="" /> : <span className={'tc-pic-wait' + (bad ? ' bad' : '')} aria-hidden="true" />
  return onClick ? <button type="button" className="tc-pic" style={st} aria-label={label ?? 'Open the picture'} onClick={onClick}>{inner}</button> : <span className="tc-pic" style={st}>{inner}</span>
}
const isImage = (m: string[]) => (imetaFields(m).m ?? '').startsWith('image/')

// ---- a row ----------------------------------------------------------------------------------------
/** todo-column/taps (Xavier 17 Dec): the circle's next step: on me (unless it is), then start, then done;
 *  a done one opens again. */
export function nextTap(t: T): { action: 'claim' | 'working' | 'done' | 'undone'; label: string } {
  // CH-118: everybody's: the circle is my own mark (no "done for everyone")
  if (t.everybody) return markOf(t, me()) !== undefined ? { action: 'undone', label: `Mark “${t.title}” as not done for you` } : { action: 'done', label: `Mark “${t.title}” as done for you` }
  if (t.done) return { action: 'undone', label: `Mark “${t.title}” as not done` }
  if (t.assignee !== me()) return { action: 'claim', label: `Put “${t.title}” on you` }
  if (!working(t)) return { action: 'working', label: `Start “${t.title}”` }
  return { action: 'done', label: `Mark “${t.title}” as done` }
}
/** CH-112 on the web (the phones swipe): a row's ⋯ (or a right click) offers Me, the people to-dos here
 *  went to recently (up to 4, most recent first), Other… (everyone), and Delete for its author. */
type RowMenu = { recent: string[]; people: string[]; give: (pk: TodoChoice) => Promise<unknown>; del?: () => Promise<unknown>; /** a channel's: Unassigned and Everybody in Give to…, with counts (CH-117) */ place?: T[] }
/** The people to-dos in TASKS were given to, most recent first (worked out from the 2101 assignments held here). */
const recentGiven = (tasks: T[]): string[] => [...new Set(tasks.flatMap((t) => t.history.filter((h) => h.what === 'assign' && h.text && h.text !== me()).map((h) => ({ at: h.at, p: h.text! })))
  .sort((a, b) => b.at - a.at).map((x) => x.p))].slice(0, 4)
function RowMenuOf({ t, m, anchor, onClose }: { t: T; m: RowMenu; anchor: Anchor | null; onClose: () => void }) {
  const [giving, setGiving] = useState(false)
  const [asking, setAsking] = useState(false)
  const pick = (p: string) => async () => { await m.give(p); onClose() }
  if (giving) return <GiveSheet people={m.people.filter((p) => p !== t.assignee)} place={m.place} t={t} onClose={onClose} onPick={async (p) => { await m.give(p); onClose() }} />
  if (asking && m.del) return <ConfirmSheet title="Delete this to-do?" danger confirmLabel="Delete" onClose={onClose} onConfirm={async () => { await m.del!(); onClose() }}><p>It goes for everyone here, with its comments.</p></ConfirmSheet>
  return (
    <SheetOrPopover title={t.title.slice(0, 60)} anchor={anchor} onClose={onClose}>
      <div className="act-group tc-whomenu tc-rowmenu" role="menu">
        {(t.assignee !== me() || t.everybody) && <Btn className="act" role="menuitem" onClick={pick(me())}><Avatar pubkey={me()} size={22} /><span>Me</span></Btn>}
        {m.recent.filter((p) => p !== t.assignee).map((p) => <Btn key={p} className="act" role="menuitem" onClick={pick(p)}><Avatar pubkey={p} size={22} /><span>{displayName(p)}</span></Btn>)}
        <button type="button" className="act" role="menuitem" onClick={() => setGiving(true)}><PeopleIcon /><span>Other…</span></button>
        {m.del && <button type="button" className="act danger" role="menuitem" onClick={() => setAsking(true)}><TrashIcon /><span>Delete</span></button>}
      </div>
    </SheetOrPopover>
  )
}
function Row({ t, sub, face, onOpen, onTap: tapIt, menu, as }: { t: T; sub: string; face?: string | null; onOpen: () => void; /** the circle (taps): sends the next step */ onTap?: (action: 'claim' | 'working' | 'done' | 'undone') => Promise<unknown>; menu?: RowMenu; /** one person's list (a face picked, a profile) */ as?: string }) {
  const pic = (t.files ?? []).find(isImage)
  const tap = nextTap(t)
  // the lead, 22 Dec: in one person's list an everybody's row follows THEIR mark (circle, strike-through); their
  // mark is theirs alone, so the circle only reads under someone else's face
  const who = as && t.everybody && !t.done ? as : undefined
  const onTap = who && who !== me() ? undefined : tapIt
  const icon = <TodoStateIcon state={doneFor(t, who ?? me()) ? 'done' : working(t) ? 'on' : 'open'} />
  const [at, setAt] = useState<Anchor | null | undefined>(undefined)
  return (
    <div className={'tc-r' + (t.done || (who && markOf(t, who) !== undefined) ? ' fin' : '') + (t.pending ? ' pending' : '')}
      onContextMenu={menu && !t.pending ? (e) => { e.preventDefault(); const x = e.clientX, y = e.clientY; setAt({ rect: () => new DOMRect(x, y, 0, 0), point: true }) } : undefined}>
      {onTap ? <Btn className="tc-tap" aria-label={tap.label} onClick={() => onTap(tap.action)}>{icon}</Btn> : who && tapIt ? <span className="tc-tap ro" role="img" aria-label={markOf(t, who) !== undefined ? `${first(who)} did it` : `${first(who)} hasn't done it yet`}>{icon}</span> : icon}
      <button type="button" className="tc-open" onClick={onOpen}>
        <span className="tx"><b>{t.title}</b><small>{sub}</small></span>
        {pic && <Pic imeta={pic} size={36} />}
        {!pic && (t.files ?? []).length > 0 && <span className="tc-clip" role="img" aria-label={t.files!.length === 1 ? '1 file' : `${t.files!.length} files`} title={t.files!.length === 1 ? '1 file' : `${t.files!.length} files`}>📎</span>}
        {face !== undefined && (t.everybody && !t.done ? <span className="mav all" title="Everybody" aria-hidden="true"><PeopleIcon /></span> : face ? <Avatar pubkey={face} size={24} /> : <span className="mav none" title="Nobody yet" />)}
        <span className="chev" aria-hidden="true"><ChevronRightIcon /></span>
      </button>
      {menu && at !== undefined && <RowMenuOf t={t} m={menu} anchor={at} onClose={() => setAt(undefined)} />}
    </div>
  )
}
/** a step on a conversation's to-do (claim, working, done, undone) */
const convStep = (conv: Conv, id: string, action: string) => sendConvTodo(conv, 2101, [['e', id], ['action', action]])
/** a row's second line in a conversation: who, and how far */
function convSub(t: T): string {
  const due = t.due && !t.done ? ` · due ${dueWords(t.due)}` : ''
  if (t.done) { const d = doneBy(t); return `${first(d?.who ?? t.author)} · done ${when(d?.at ?? t.at)}` }
  if (!t.assignee) return 'Nobody yet' + due
  if (working(t)) return `${first(t.assignee)} · on it since ${when(since(t))}` + due
  return first(t.assignee) + due
}

function Blocks({ s, row }: { s: Sections; row: (t: T) => JSX.Element }) {
  return <>
    {s.now.length > 0 && <div className="tc-blk"><div className="tc-h3">Working on now</div>{s.now.map(row)}</div>}
    {s.next.length > 0 && <div className="tc-blk"><div className="tc-h3">Up next · {s.next.length}</div>{s.next.map(row)}</div>}
    {s.open.length > 0 && <div className="tc-blk"><div className="tc-h3">Open · {s.open.length}</div>{s.open.map(row)}</div>}
    {s.today.length > 0 && <div className="tc-blk"><div className="tc-h3">Done today · {s.today.length}</div>{s.today.map(row)}</div>}
  </>
}

function Bar({ title, sub, onClose, label = 'Close the to-dos', right }: { title: string; sub?: string; onClose: () => void; label?: string; right?: JSX.Element }) {
  return (
    <div className="topbar tc-bar">
      <button className="icon-btn" aria-label={label} onClick={onClose}>‹</button>
      <h1>{title}{sub && <small>{sub}</small>}</h1>
      {right}
    </div>
  )
}

// ---- an open to-do's top bar (CH-113, todo-column/todo, -todo-who, -todo-who-mine, -todo-nobody) -----
export type WhoActs = { take: () => Promise<unknown>; give: (pk: TodoChoice) => Promise<unknown>; start: () => Promise<unknown>; stop: () => Promise<unknown>; done: () => Promise<unknown>; undone: () => Promise<unknown>; nobody: () => Promise<unknown> }
/** ‹, who is on it (a face, or Nobody yet dashed) over "<state> · <place>", ⋯. A tap on who offers the
 *  choices: someone else's or nobody's: Assign to me · Give to someone…; mine: Start (Stop) working on it ·
 *  Mark as done · Give to someone… · Put it back to Nobody. RO (moved away, archived): no choices. */
/** CH-130 + CH-131 (todo131/menu, -open-laptop; Xavier 23 Dec): the bar is "To-do: <title>" over who · due · where;
 *  a tap on it opens and closes the menu, which comes down from under it as a channel's does (the chead panel), the
 *  caret at its right end, no ⋯. TOP first (Edit to-do; Xavier 23 Dec), then what fits the state (Mark as done, Open it
 *  again…), Assign to someone… (its list has Me), Put it back to Nobody (the dotted Nobody face), then MORE (Move to…, Copy link, Go to the
 *  message, Delete…). Who is on it gives way before due and the place; Everybody's count goes as a whole. */
export function TodoWho({ t, on, place, people, acts, ro, onBack, due, top, more, groupId, tasks }: { t: Task; on: boolean; place: string; people: string[]; acts: WhoActs; ro?: boolean; onBack: () => void; due?: number; /** Due date, Edit to-do */ top?: (close: () => void) => JSX.Element; /** the screen's own rows (Move to…, Copy link, the message, Delete…) */ more?: (close: () => void) => JSX.Element; /** a channel's (CH-117/118: Unassigned, Everybody, the counts) */ groupId?: string; tasks?: T[] }) {
  void on
  const [open, setOpen] = useState(false)
  const [giving, setGiving] = useState(false)
  const all = !!t.everybody
  const mine = t.assignee === me()
  const who = all ? 'Everybody' : t.assignee ? (mine ? 'You' : displayName(t.assignee)) : 'Nobody yet'
  const count = all ? everybodyWords(t, groupId).replace(/^Everybody · /, '') : ''
  const rest = [due ? `due ${dueShort(due)}` : '', place ? `in ${place}` : ''].filter(Boolean).join(' · ')
  const line = useRef<HTMLElement>(null)
  const [fit, setFit] = useState(true)
  useLayoutEffect(() => {
    const el = line.current
    if (!el || !count) return
    const check = () => { setFit(true); requestAnimationFrame(() => { const w = el.querySelector('.w') as HTMLElement | null; if (w && w.scrollWidth > w.clientWidth + 1) setFit(false) }) }
    check()
    const ro2 = new ResizeObserver(check); ro2.observe(el)
    return () => ro2.disconnect()
  }, [count, rest, who])
  const panel = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(0)
  useLayoutEffect(() => { setH(open && panel.current ? panel.current.scrollHeight : 0) })
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [open])
  const markedMe = doneFor(t, me())
  const close = () => setOpen(false)
  const pick = (f: () => Promise<unknown>) => async () => { await f(); close() }
  const toggle = () => { if (!ro) setOpen((o) => !o) }
  const row = (icon: JSX.Element, label: string, f: () => Promise<unknown>) => <Btn className="act tc-mrow" role="menuitem" onClick={pick(f)}><span className="ico">{icon}</span><span className="l">{label}</span></Btn>
  return (
    <div className={'chead tc-chead lvl' + (open ? 1 : 0)}>
      <div className="topbar tc-bar tc-titlebar">
        <button className="icon-btn" aria-label="Back to the to-dos" onClick={onBack}>‹</button>
        <h1 className={'tc-bar-t' + (ro ? '' : ' tap')} onClick={toggle} aria-expanded={ro ? undefined : open}><span className="tt">To-do: {t.title}</span>
          <small ref={line} className="tc-bar-l" aria-label={[who, count, rest].filter(Boolean).join(' · ')}><span className="w">{who}{count && fit ? ` · ${count}` : ''}</span>{rest && <span className="r">{' · '}{rest}</span>}</small></h1>
        {ro ? <span className="icon-btn" aria-hidden="true" /> : <button type="button" className="icon-btn tc-caret" aria-label={open ? 'Close the to-do menu' : 'Open the to-do menu'} aria-expanded={open} onClick={toggle}><Caret open={open} /></button>}
      </div>
      <div className="chead-panel" style={{ height: h }} aria-hidden={!open}>
        <div ref={panel} className="tc-whomenu" role="menu">
          {open && <>
            {/* CH-131 (Xavier on his iPhone, 23 Dec): Edit to-do first, always; the due date is on Edit to-do; no
                Assign to me: one "Assign to someone…" whose list has Me */}
            {top?.(close)}
            {t.done && !all ? row(<TodoStateIcon state="open" />, 'Open it again', acts.undone)
              : all ? (markedMe && !t.done && row(<TodoStateIcon state="open" />, 'Open it again for you', acts.undone))
              : !mine ? row(<TodoStateIcon state="done" />, 'Mark as done', acts.done) : null}
            <button type="button" className="act tc-mrow" role="menuitem" onClick={() => { close(); setGiving(true) }}><span className="ico"><PersonPlusIcon /></span><span className="l">Assign to someone…</span><ChevronRightIcon /></button>
            {(t.assignee || all) && row(<span className="mav none" aria-hidden="true" />, 'Put it back to Nobody', acts.nobody)}
            {more?.(close)}
          </>}
        </div>
      </div>
      {open && <div className="tc-scrim" aria-hidden="true" onClick={close} />}
      {giving && <GiveSheet people={people.filter((p) => p !== t.assignee)} place={groupId ? tasks ?? (tasklist(groupId).tasks as T[]) : undefined} t={t as T} onClose={() => setGiving(false)} onPick={async (p) => { await acts.give(p); setGiving(false) }} />}
    </div>
  )
}
/** a row of the to-do menu: icon, words, what is on the right (a value, ›) */
export function MenuRow({ icon, label, value, chev, danger, onClick }: { icon: JSX.Element; label: string; value?: string; chev?: boolean; danger?: boolean; onClick: () => void }) {
  return <button type="button" className={'act tc-mrow' + (danger ? ' danger' : '')} role="menuitem" onClick={onClick}><span className="ico">{icon}</span><span className="l">{label}</span>{value && <span className="v">{value}</span>}{chev && <ChevronRightIcon />}</button>
}
/** "Fri 25 Dec" (the year when it isn't this one) */
export const dueShort = (due: number) => { const d = new Date(due * 1000); return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }).replace(',', '') }

/** CH-130 + CH-131: when it is mine, always two buttons: Start (not started yet), Pause (I work on it) or Resume (I
 *  started it before and paused), and Done (it locks and shows progress). Everybody's: one Done (done for me) until
 *  I did mine (its Start waits for Xavier). Not mine: none. */
export function TodoCtas({ t, on, acts, ro }: { t: Task; on: boolean; acts: WhoActs; ro?: boolean }) {
  if (ro || t.done) return null
  // CH-132: everybody's is anyone's to start, pause, resume and do, each for themselves (no claim)
  if (t.everybody && doneFor(t, me())) return null
  if (!t.everybody && t.assignee !== me()) return null
  const before = t.history.some((h) => h.what === 'working' && h.who === me())
  return <div className="tc-ctas two">
    {on ? <Btn className="btn ghost" onClick={acts.stop}><PauseIcon /> Pause</Btn> : <Btn className="btn ghost" onClick={acts.start}><PlayIcon /> {before ? 'Resume' : 'Start'}</Btn>}
    <Btn className="btn" onClick={acts.done}><CheckIcon /> Done</Btn>
  </div>
}

/** CH-131: the description as text; Show more only when it is longer than four lines */
export function TodoDesc({ text }: { text?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => { const el = ref.current; if (el && !open) setLong(el.scrollHeight > el.clientHeight + 2) }, [text, open])
  if (!text) return null
  return <>
    <div ref={ref} className={'tc-desc ro' + (open ? '' : ' clamp')}><span>{text}</span></div>
    {(long || open) && <button type="button" className="link tc-showmore" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show more'}</button>}
  </>
}

/** CH-131 (todo131/edit): Edit to-do, the only place for the description field and adding files. Cancel · Save; Save
 *  sends one new version (1010) with the title, the description and the files kept, the new ones sealed with it. */
export function TodoEditScreen({ t, description, files, due, onCancel, onSave }: { t: Task; description?: string; files: string[][]; due?: number; onCancel: () => void; onSave: (v: { title: string; description: string; files: string[][]; due: number | null }, add: File[], step: (s: string) => void) => Promise<unknown> }) {
  const [title, setTitle] = useState(t.title)
  const [desc, setDesc] = useState(description ?? '')
  const [keep, setKeep] = useState(files)
  // CH-131 (Xavier 23 Dec): the due date is set here, saved with the rest
  const iso = (s: number) => { const d = new Date(s * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const [dueV, setDueV] = useState(due ? iso(due) : '')
  const dueSecs = (() => { if (!dueV) return null; const x = new Date(dueV + 'T12:00:00'); return Number.isNaN(+x) ? null : Math.floor(+x / 1000) })()
  const [add, setAdd] = useState<File[]>([])
  const [adding, setAdding] = useState(false)
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const urls = useRef(new Map<File, string>())
  useEffect(() => () => { for (const u of urls.current.values()) URL.revokeObjectURL(u) }, [])
  const urlOf = (f: File) => { let u = urls.current.get(f); if (!u) { u = URL.createObjectURL(f); urls.current.set(f, u) } return u }
  const changed = title.trim() !== t.title || desc.trim() !== (description ?? '').trim() || keep.length !== files.length || add.length > 0 || (dueV ? iso(dueSecs ?? 0) : '') !== (due ? iso(due) : '')
  const save = async () => {
    if (busy || !title.trim()) return
    setErr(''); setBusy('Saving…')
    try { await onSave({ title: title.trim(), description: desc.trim().slice(0, DESCRIPTION_MAX), files: keep, due: dueSecs }, add, setBusy) } catch (e) { setErr(plainError(e)); setBusy('') }
  }
  return (
    <div className="screen tcol tc-edit" aria-label="Edit to-do">
      <div className="topbar tc-editbar">
        <button type="button" className="link" onClick={onCancel} disabled={!!busy}>Cancel</button>
        <h1>Edit to-do</h1>
        <button type="button" className="btn small" onClick={() => void save()} disabled={!!busy || !title.trim() || !changed}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
      <div className="scroll tc-edit-sc">
        <label className="field"><span>Title</span><input className="input" aria-label="Title" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} disabled={!!busy} /></label>
        <label className="field"><span>Description</span><textarea className="input" aria-label="Description" rows={5} value={desc} maxLength={DESCRIPTION_MAX} onChange={(e) => setDesc(e.target.value)} disabled={!!busy} /></label>
        <div className="field"><span>Pictures and files</span>
          <div className="tc-edit-files">
            {keep.map((m) => { const f = imetaFields(m); return <span key={f.url} className="tc-ef">{isImage(m) ? <Pic imeta={m} size={72} /> : <span className="tc-ef-n">{fileName(m)}</span>}
              <button type="button" className="tc-ef-x" aria-label={`Remove ${fileName(m)}`} onClick={() => setKeep(keep.filter((x) => x !== m))} disabled={!!busy}><CloseIcon /></button></span> })}
            {add.map((f, i) => <span key={i} className="tc-ef new">{f.type.startsWith('image/') ? <img src={urlOf(f)} alt="" /> : <span className="tc-ef-n">{f.name}</span>}
              <button type="button" className="tc-ef-x" aria-label={`Remove ${f.name}`} onClick={() => setAdd(add.filter((x) => x !== f))} disabled={!!busy}><CloseIcon /></button></span>)}
          </div>
          <button type="button" className="btn ghost tc-ef-add" onClick={() => setAdding(true)} disabled={!!busy}><ImageIcon /> Add a picture or a file</button>
        </div>
        {/* todo131/edit (23 Dec): Due date under Pictures and files: the date and Remove, or Add a due date */}
        <div className="field tc-ef-due"><span>Due date</span>
          <div className="tc-due-box">
            <CalendarIcon /><span className={'d' + (dueV ? '' : ' ph')}>{dueSecs ? dueShort(dueSecs) : 'Add a due date'}</span>
            <input className="tc-due-in" type="date" aria-label="Due date" value={dueV} disabled={!!busy} onChange={(e) => setDueV(e.target.value)}
              onClick={(e) => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.() } catch { /* not allowed here */ } }} />
            {dueV && <button type="button" className="link tc-ef-nodue" onClick={() => setDueV('')} disabled={!!busy}>Remove</button>}
          </div>
        </div>
        {busy && <p className="hint" role="status">{busy}</p>}
        {err && <p className="error" role="alert">{err}</p>}
      </div>
      {adding && <AttachSheet title="Add to the to-do" onFiles={(fs) => { setAdd((a) => [...a, ...fs]); setAdding(false) }} onRecord={() => { setAdding(false); setRecording(true) }} onClose={() => setAdding(false)} />}
      {recording && <DmRecordSheet conv="" onClose={() => setRecording(false)} onSend={async (f) => { setRecording(false); setAdd((a) => [...a, f]) }} />}
    </div>
  )
}
/** Assign to someone… (was Give to someone…, Xavier 23 Dec): everyone who can take it, searchable; a tap gives it (todo-column/swipe-other, web). A channel's
 *  (PLACE: its to-dos; CH-117, CH-118): Unassigned and Everybody first, then me, then everyone else, each with
 *  "<done> of <assigned> done": the to-dos here given to them and how many of those they finished (everybody's not counted). */
export function GiveSheet({ people, onPick, onClose, place, t }: { people: string[]; onPick: (pk: TodoChoice) => Promise<void>; onClose: () => void; place?: T[]; t?: T }) {
  const [q, setQ] = useState('')
  const list = [...new Set(people)].map((p) => ({ p, n: p === me() ? `Me · ${displayName(p)}` : displayName(p) }))
    .filter((x) => !q.trim() || x.n.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (a.p === me() ? -1 : b.p === me() ? 1 : a.n.localeCompare(b.n)))
  const tally = (p: string) => { const given = (place ?? []).filter((x) => !x.everybody && x.assignee === p); return `${given.filter((x) => x.done).length} of ${given.length} done` }
  const searching = !!q.trim()
  const nobody = !!t && !t.assignee && !t.everybody
  return (
    <Sheet title="Assign to…" onClose={onClose}>
      <input className="input" type="search" aria-label="Search people" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="dmt-pick tc-give">
        {place && !searching && <>
          {/* the lead, 22 Dec (Xavier: "offer as a first option Unassigned"): always first, ticked when nobody has it */}
          <Btn className={'dmt-pick-row tc-give-nobody' + (nobody ? ' on' : '')} aria-pressed={nobody} onClick={() => (nobody ? Promise.resolve(onClose()) : onPick('nobody'))}><span className="mav none" aria-hidden="true" /><span className="t"><b>Unassigned</b></span>{nobody && <span aria-hidden="true">✓</span>}</Btn>
          <Btn className={'dmt-pick-row tc-give-all' + (t?.everybody ? ' on' : '')} aria-pressed={!!t?.everybody} onClick={() => (t?.everybody ? Promise.resolve(onClose()) : onPick('everybody'))}><span className="mav all" aria-hidden="true"><PeopleIcon /></span><span className="t"><b>Everybody</b><small>Each person does it for themselves</small></span>{t?.everybody && <span aria-hidden="true">✓</span>}</Btn>
        </>}
        {list.slice(0, 80).map(({ p, n }) => <Btn key={p} className="dmt-pick-row" onClick={() => onPick(p)}><Avatar pubkey={p} size={28} /><span className="t"><b>{n}</b>{place && <small>{tally(p)}</small>}</span></Btn>)}
        {list.length === 0 && <p className="hint">Nobody by that name here.</p>}
      </div>
    </Sheet>
  )
}
/** The feed's items by day: a day line over each day's first one (CH-113: one feed, grouped by day). */
export function ByDay({ items }: { items: { at: number; key: string; node: JSX.Element }[] }) {
  let last = ''
  return <>{items.map((x) => {
    const d = new Date(x.at * 1000), k = d.toDateString(), head = k !== last
    last = k
    return <div key={x.key}>{head && <div className="tc-day" role="separator"><span>{fmtDay(d)}</span></div>}{x.node}</div>
  })}</>
}

// ---- who is on them: the faces, and the filter (todo-column/group, -group-person, -group-nobody, -many) ----
/** The face picked in a list when one of its to-dos was opened: back from it, the list keeps it (a list
 *  opened afresh starts on Nobody, CH-110). */
const backPick = new Map<string, string | null>()
function usePick(key: string, listing = true): [string | null, (v: string | null) => void, () => void] {
  const [sel, setSel] = useState<string | null>(() => { return backPick.has(key) ? backPick.get(key)! : 'nobody' })
  // used once the list shows again (the to-do in place of a conversation's column may mount it meanwhile)
  useEffect(() => { if (listing) backPick.delete(key) })
  return [sel, setSel, () => { backPick.set(key, sel) }]
}
/** CH-115/126 (the lead, 22 Dec): who had T by name (an assign or a claim): their face stays in the row when it
 *  goes to everybody. */
const hadByName = (t: T): string[] => t.history.flatMap((h) => (h.what === 'assign' && h.text && h.text !== EVERYBODY ? [h.text] : h.what === 'claim' ? [h.who] : []))
// browser tests only (?backend=demo): the counts under the faces of a place's to-dos, [done, all] (vectors faces)
if (typeof window !== 'undefined' && getBackend() === 'demo') Object.assign(window, { __demoFaces: (g: string, ppl: string[]) => Object.fromEntries(ppl.map((p) => { const d = dayOf(tasklist(g).tasks as T[], p); return [p, [d.done, d.total]] })) })
/** What a tapped face (or Nobody yet) leaves in the list. */
const shownFor = (tasks: T[], sel: string | null): T[] =>
  sel === 'nobody' ? tasks.filter((t) => !t.done && !t.assignee && !t.everybody)
    : sel ? tasks.filter((t) => (t.everybody && !t.done ? openFor(t, sel) || markOf(t, sel) !== undefined : t.done ? (doneBy(t)?.who ?? t.assignee) === sel : t.assignee === sel)) : tasks
/** CH-110 (Xavier, 20 Dec): Nobody (dashed) first and pinned, then you, then the others, most open first;
 *  with many people only those with to-dos. Nobody is picked when the list opens; tapping the picked face
 *  again unpicks it (everything). No "Showing … · Show all" bar. */
function Faces({ tasks, people, sel, onPick }: { tasks: T[]; people: string[]; sel: string | null; onPick: (sel: string | null) => void }) {
  if (tasks.length === 0) return null
  const many = people.length > 5
  const mine = (p: string) => tasks.some((t) => (t.everybody ? hadByName(t).includes(p) : t.done ? doneToday(t) && (doneBy(t)?.who ?? t.assignee) === p : t.assignee === p))
  const open = (p: string) => { const d = dayOf(tasks, p); return d.total - d.done }
  const faces = [...new Set(people)].filter((p) => !many || p === me() || mine(p))
    .sort((a, b) => (a === me() ? -1 : b === me() ? 1 : open(b) - open(a) || dayOf(tasks, b).total - dayOf(tasks, a).total))
  const nobody = tasks.filter((t) => !t.done && !t.assignee && !t.everybody).length
  const pick = (k: string) => onPick(sel === k ? null : k)
  return (
    <div className="tc-ppl" role="group" aria-label="Who is on them">
      <button type="button" className={'tc-p nobody' + (sel && sel !== 'nobody' ? ' fade' : '')} aria-pressed={sel === 'nobody'} title="Nobody yet" aria-label={`Nobody yet: ${nobody} open`} onClick={() => pick('nobody')}>
        <span className="rg"><span className="av none" /></span><span className="nm">Nobody</span><span className="ct">{nobody}</span>
      </button>
      {faces.map((p) => { const d = dayOf(tasks, p); return (
        <button key={p} type="button" className={'tc-p' + (sel && sel !== p ? ' fade' : '')} aria-pressed={sel === p} title={p === me() ? 'You' : displayName(p)} aria-label={`${p === me() ? 'You' : displayName(p)}: ${d.done} of ${d.total} done today`} onClick={() => pick(p)}>
          <span className="rg"><Ring frac={d.total ? d.done / d.total : 0} agent={isAgent(p)} /><Avatar pubkey={p} size={32} /></span><span className="nm">{first(p)}</span><span className="ct">{d.done}/{d.total}</span>
        </button>) })}
    </div>
  )
}
// ---- a channel's or a group's to-dos: the same list (Xavier, 19 Dec: "the breakdown per person and filter based on that") ----
/** A new to-do in a channel for someone: sent at once; given to them once it is published (a queued
 *  one has no id yet; the same wait as a to-do of mine from Home). */
async function addGroupTodoFor(groupId: string, title: string, who: string, files: File[] = []) {
  const from = Math.floor(Date.now() / 1000) - 5
  await addTask(groupId, title, undefined, files)
  if (!who) return
  void (async () => {
    for (let i = 0; i < 240; i++) {
      const ev = all(me()).find((e) => e.kind === 2100 && !e.pending && e.pubkey === me() && (e.content === title || e.content.startsWith(title + '\n')) && e.created_at >= from && e.tags.some((t) => t[0] === 'h' && t[1] === groupId))
      if (ev) { await (who === me() ? taskAction(groupId, ev.id, 'claim') : assignTask(groupId, ev.id, who, true)); return }
      await new Promise((r) => setTimeout(r, 500))
    }
  })().catch(() => { /* it stays open, nobody on it */ })
}
/** c/<id>/todos and the To-dos tab of a channel's or a group's info: add one, the faces, the list. */
export function GroupTodos({ groupId }: { groupId: string }) {
  useVersion()
  useNow()
  const [sel, setSel, keep] = usePick('g:' + groupId) // CH-110: Nobody picked when the list opens
  const tasks = tasklist(groupId).tasks as T[]
  const g = group(groupId)
  const listed = tasks.filter((t) => !t.done || doneToday(t))
  // everyone on a to-do here, and its members (a channel of many: only those with to-dos show)
  const people = [me(), ...new Set([...(g ? [...g.members, ...g.admins] : []), ...listed.flatMap((t) => [t.assignee, t.done ? doneBy(t)?.who : undefined, ...(t.everybody ? hadByName(t) : [])]).filter((p): p is string => !!p)])]
  const on = sel
  const forWho = on && on !== 'nobody' ? on : ''
  const path = (t: T) => `c/${enc(groupId)}/todo/${t.id}`
  const recent = recentGiven(tasks)
  // who can be given one: its members and admins, and anyone who has to-dos here already (an open channel's people)
  const givable = [me(), ...new Set([...(g?.members ?? []), ...(g?.admins ?? []), ...tasks.flatMap((x) => (x.assignee ? [x.assignee] : []))].filter((k) => k !== me()))]
  const menu = (t: T): RowMenu => ({ recent, people: givable, place: tasks,
    give: (p) => giveTodo(groupId, t, p),
    ...(t.author === me() ? { del: () => taskAction(groupId, t.id, 'delete') } : {}) })
  const row = (t: T) => <Row key={t.id} t={t} menu={menu(t)} sub={(t.everybody && !t.done ? everybodyWords(t, groupId) : convSub(t)) + (t.comments.length ? ` · ${t.comments.length} ${t.comments.length === 1 ? 'comment' : 'comments'}` : '')} face={on ? undefined : t.done ? (doneBy(t)?.who ?? t.assignee ?? null) : (t.assignee ?? null)} as={forWho || (on ? undefined : me())}
    onOpen={() => { keep(); go(path(t)) }} onTap={(a) => taskAction(groupId, t.id, a)} />
  return (
    <div className="tc-in">
      {listed.length === 0 && <div className="empty">No to-dos yet.</div>}
      {listed.length > 0 && <p className="hint pad-x todo-cap">{summary(listed)}</p>}
      <Faces tasks={listed} people={people} sel={on} onPick={setSel} />
      {on && shownFor(listed, on).length === 0 && <div className="empty">{on === 'nobody' ? 'Every to-do here has someone on it.' : 'Nothing here.'}</div>}
      <div className="tc-list"><Blocks s={sections(shownFor(listed, on), forWho || undefined, on ? undefined : me())} row={row} /></div>
      {/* THE composer at the foot (todo-column/add, UI-84), with + (CH-111, Xavier 20 Dec: the files ride on the 2100 as a kind 9's) */}
      <TodoComposer chip={{ label: 'To-do', place: forWho ? `for ${forWho === me() ? 'you' : first(forWho)}` : g ? (g.isPod ? g.name : '#' + g.name) : undefined }}
        placeholder={forWho ? `New to-do for ${forWho === me() ? 'you' : first(forWho)}` : g ? `New to-do in ${g.isPod ? g.name : '#' + g.name}` : 'New to-do'} onSend={async (text, files) => { await addGroupTodoFor(groupId, text, forWho, files) }} />
    </div>
  )
}

// ---- THE composer at the foot ---------------------------------------------------------------------
/** The conversation's composer, for a new to-do (or a comment): text, + for pictures, files, audio.
 *  Send (Return on a keyboard) locks it and says how far it is; it stays focused for the next one. */
export function TodoComposer({ chip, placeholder, onSend, files: allowFiles = true, label, max = TODO_MAX, what = 'to-do' }: { /** UI-101: what will be posted and where (it only informs here: one type) */ chip?: { label: string; place?: string }; placeholder: string; onSend: (text: string, files: File[], step: (s: string) => void) => Promise<void>; files?: boolean; label?: string; /** how much it holds (a to-do: 300); never cut: past it Send is off and a line says by how much (todos/new-todo-limit, todo-column/add-count, -add-too-long) */ max?: number; what?: 'to-do' | 'comment' }) {
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [menu, setMenu] = useState(false)
  const [recording, setRecording] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const u = files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : '')); setPreviews(u); return () => u.forEach((x) => x && URL.revokeObjectURL(x)) }, [files])
  const n = text.trim().length, over = n - max
  useLayoutEffect(() => { const el = ta.current; if (!el) return; el.style.height = 'auto'; if (el.scrollHeight > 0) el.style.height = Math.min(el.scrollHeight + (el.offsetHeight - el.clientHeight), 160) + 'px' }, [text])
  const send = async () => {
    if (busy || !text.trim() || over > 0) return
    setErr(''); setBusy('Sending…')
    try { await onSend(text.trim(), files, setBusy); setText(''); setFiles([]) } catch (e) { setErr(plainError(e)) } finally { setBusy(''); setTimeout(() => ta.current?.focus(), 0) }
  }
  return (
    <div className={'composer tc-composer' + (over > 0 ? ' over' : '')}>
      {err && <div className="error" role="alert" style={{ margin: '0 4px 6px' }}>{err}</div>}
      {busy && <div className="hint tc-sending" role="status">{busy}</div>}
      <CompBox filled={!!text || files.length > 0}>{(stacked) => <>
      {files.length > 0 && (
        <div className="comp-files">
          {files.map((f, i) => (
            <span key={i} className="comp-file">
              {previews[i] ? <img src={previews[i]} alt="" /> : <span className="dm-filebadge">{(f.name.split('.').pop() || 'file').slice(0, 4).toUpperCase()}</span>}
              {!busy && <button type="button" aria-label={`Remove ${f.name || 'the file'}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button>}
            </span>
          ))}
        </div>
      )}
      <div className="bar">
        {allowFiles && <button type="button" className="plus" aria-label="Attach a photo, a file or audio" disabled={!!busy} onClick={() => setMenu(true)}><PlusIcon /></button>}
        {stacked && chip && <TypeChip label={chip.label} place={chip.place} />}
        <textarea ref={ta} rows={1} aria-label={label ?? placeholder} placeholder={placeholder} value={text} readOnly={!!busy} aria-invalid={over > 0 || undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send() } }} />
        <button className="send" aria-label="Send" aria-busy={!!busy || undefined} disabled={!!busy || !text.trim() || over > 0} onClick={() => void send()}><ArrowUpIcon /></button>
      </div>
      </>}</CompBox>
      {over > 0
        ? <p className="todo-limit error" role="alert">{over === 1 ? '1 character' : `${over} characters`} too long. {what === 'to-do' ? `A to-do holds ${max}; put the rest in a comment on it.` : `A comment holds ${max}.`}</p>
        : n >= max - (TODO_MAX - TODO_NEAR) && <p className="todo-limit count" aria-live="polite">{n} of {max}</p>}
      {menu && <AttachSheet onFiles={(f) => setFiles([...files, ...f].slice(0, 10))} onRecord={() => setRecording(true)} onClose={() => setMenu(false)} />}
      {recording && <DmRecordSheet conv="" onClose={() => setRecording(false)} onSend={async (f) => { setFiles([...files, f].slice(0, 10)); setRecording(false) }} />}
    </div>
  )
}

// ---- a conversation's column ----------------------------------------------------------------------
/** #/dm/<conv>/todos (and /todos/<id>): beside the conversation on a laptop, its own screen on a phone. */
export function ConvTodosColumn({ conv, todo }: { conv: Conv; todo?: string }) {
  useVersion()
  useNow()
  const [sel, setSel, keep] = usePick('c:' + conv, !todo) // a face (pubkey) or 'nobody'; CH-110: Nobody when it opens
  const tasks = dmTasks(conv) as T[]
  const listPath = 'dm/' + enc(conv) + '/todos'
  // CH-109: a to-do moved away is out of the list; its own screen still opens (a link, the feed)
  if (todo) { const t = (dmTasks(conv, true) as T[]).find((x) => x.id === todo); if (t) return <TodoScreen key={t.id} conv={conv} t={t} onBack={() => back(listPath)} /> }
  const people = [me(), ...peers(conv)]
  const shown = shownFor(tasks, sel)
  const close = () => back('dm/' + enc(conv))
  const forWho = sel && sel !== 'nobody' ? sel : ''
  const place = peers(conv).length > 1 ? convName(conv) : ''
  const recent = recentGiven(tasks)
  const menu = (t: T): RowMenu => ({ recent, people: [me(), ...peers(conv)],
    give: (p) => (p === me() ? convStep(conv, t.id, 'claim') : sendConvTodo(conv, 2101, [['e', t.id], ['action', 'assign'], ['to', p]])),
    ...(t.author === me() ? { del: () => convStep(conv, t.id, 'delete') } : {}) })
  const row = (t: T) => <Row key={t.id} t={t} menu={menu(t)} sub={convSub(t)} face={sel ? undefined : t.done ? (doneBy(t)?.who ?? t.assignee ?? null) : (t.assignee ?? null)} onOpen={() => { keep(); go(listPath + '/' + enc(t.id)) }} onTap={(a) => convStep(conv, t.id, a)} />
  return (
    <div className="screen tcol" aria-label="To-dos">
      <Bar title="To-dos" sub={tasks.length ? summary(tasks) : [place || displayName(peers(conv)[0] ?? ''), place ? 'and you' : ''].filter(Boolean).join(' ')} onClose={close} />
      <Faces tasks={tasks} people={people} sel={sel} onPick={setSel} />
      <div className="scroll tc-sc">
        {tasks.length === 0
          ? <div className="tc-emp"><b>No to-dos yet</b>Write one below, or from + in the conversation.</div>
          : shown.length === 0 ? <div className="empty">{sel === 'nobody' ? 'Every to-do here has someone on it.' : 'Nothing here.'}</div>
          : <Blocks s={sections(shown, forWho || undefined)} row={row} />}
      </div>
      <TodoComposer chip={{ label: 'To-do', place: forWho ? `for ${forWho === me() ? 'you' : first(forWho)}` : convName(conv) }} placeholder={forWho ? `New to-do for ${forWho === me() ? 'you' : first(forWho)}` : 'New to-do'}
        onSend={async (text, files, step) => { await sendConvTodoWithFiles(conv, text, files, forWho, step) }} />
    </div>
  )
}

// ---- one person's column (from a profile) ---------------------------------------------------------
type Where = { t: T; where: string; open: () => void; step: (a: 'claim' | 'working' | 'done' | 'undone') => Promise<unknown> }
/** What I can see of PK's to-dos: on them (open) or done by them today, in my conversations with them
 *  and in my channels and groups. */
export function personTodos(pk: string): Where[] {
  const out: Where[] = []
  // CH-118/126: everybody's is theirs until they mark it, then done today by them when they did it today
  const theirs = (t: T) => (t.everybody && !t.done ? openFor(t, pk) || (markOf(t, pk) ?? 0) * 1000 >= new Date().setHours(0, 0, 0, 0) : t.done ? doneToday(t) && (doneBy(t)?.who ?? t.assignee) === pk : t.assignee === pk)
  for (const c of todoConvs()) {
    if (pk !== me() && !peers(c).includes(pk)) continue
    const one = peers(c).length === 1
    for (const t of dmTasks(c) as T[]) if (theirs(t)) out.push({ t, where: one ? (pk === me() ? `DM with ${displayName(peers(c)[0])}` : 'DM with you') : convName(c), open: () => go('dm/' + enc(c) + '/todos/' + enc(t.id)), step: (a) => convStep(c, t.id, a) })
  }
  for (const g of groups()) {
    if (!g.members.has(me()) && !isTownChannel(g.id)) continue
    for (const t of tasklist(g.id).tasks as T[]) if (theirs(t)) out.push({ t, where: g.isPod || g.closed ? g.name || g.id : '#' + (g.name || g.id), open: () => go(`c/${enc(g.id)}/todo/${enc(t.id)}`), step: (a) => taskAction(g.id, t.id, a) })
  }
  return out
}
function personSub(x: Where, pk: string): string {
  const { t } = x
  const m = markOf(t, pk)
  if (m !== undefined && !t.done) return `${x.where} · done ${when(m)}`
  if (t.done) return `${x.where} · done ${when(doneBy(t)?.at ?? t.at)}`
  if (working(t)) return `${x.where} · on it since ${when(since(t))}`
  return x.where + (t.due ? ` · due ${dueWords(t.due)}` : '')
}

/** u/<id>/todos (beside the profile's place on a laptop: …/u/<id>/todos): one person's or agent's to-dos,
 *  only what I can see; New to-do for them goes in my DM with them, already on them. */
export function PersonTodosColumn({ id, backTo }: { id: string; backTo: string }) {
  useVersion()
  useNow()
  const pk = pubOf(id)
  if (!pk) return <div className="screen"><Bar title="To-dos" onClose={() => back(backTo)} label="Back" /><div className="empty">This link doesn't point to a person.</div></div>
  const list = personTodos(pk)
  const byId = new Map(list.map((x) => [x.t.id, x]))
  const tasks = list.map((x) => x.t)
  const d = dayOf(tasks, pk)
  const agent = isAgent(pk)
  const row = (t: T) => { const x = byId.get(t.id)!; return <Row key={t.id} t={t} sub={personSub(x, pk)} onOpen={x.open} onTap={x.step} as={pk} /> }
  return (
    <div className="screen tcol" aria-label="To-dos">
      <Bar title="To-dos" sub={displayName(pk)} onClose={() => back(backTo)} label="Back" />
      <div className="tc-hd">
        <span className="rg"><Ring frac={d.total ? d.done / d.total : 0} size={48} agent={agent} /><Avatar pubkey={pk} size={40} /></span>
        <span><b>{displayName(pk)}</b><small>{d.done} of {d.total} done today{pk === me() ? '' : ' · only what you can see'}</small></span>
      </div>
      <div className="scroll tc-sc">
        {tasks.length === 0 ? <div className="tc-emp"><b>No to-dos</b>{pk === me() ? 'Nothing is on you.' : `Nothing is on ${first(pk)} where you can see.`}</div> : <Blocks s={sections(tasks, pk)} row={row} />}
      </div>
      {pk !== me() && <TodoComposer chip={{ label: 'To-do', place: `for ${first(pk)}` }} placeholder={agent ? 'New to-do' : `New to-do for ${first(pk)}`}
        onSend={async (text, files, step) => { await sendConvTodoWithFiles('n:' + pk, text, files, pk, step) }} />}
    </div>
  )
}
function pubOf(id: string): string | undefined {
  if (/^[0-9a-f]{64}$/.test(id)) return id
  try { const d = nip19.decode(id); return d.type === 'npub' ? (d.data as string) : undefined } catch { return undefined }
}

/** A profile's To-dos card (todo-column/phone-profile): at most 3 rows (working on now first, then on
 *  it, then done lately), then All to-dos with the day's count. Nothing when there are none. */
export function ProfileTodos({ pk, to, always = false }: { pk: string; to: string; /** an agent: the section even when empty */ always?: boolean }) {
  const list = personTodos(pk)
  if (!list.length && always) return (
    <section className="card profile-todos" aria-labelledby="profile-todos-h">
      <div className="hint card-title" id="profile-todos-h">To-dos</div>
      <div className="sm2 la-empty">Nothing on it right now</div>
    </section>
  )
  if (!list.length) return null
  const s = sections(list.map((x) => x.t), pk)
  const byId = new Map(list.map((x) => [x.t.id, x]))
  const pickd: { t: T; head: string }[] = [...s.now.map((t) => ({ t, head: 'Working on now' })), ...s.next.map((t) => ({ t, head: 'On it' })), ...s.today.map((t) => ({ t, head: 'Done lately' }))].slice(0, 3)
  const d = dayOf(list.map((x) => x.t), pk)
  let last = ''
  return (
    <section className="card profile-todos" aria-labelledby="profile-todos-h">
      <div className="hint card-title" id="profile-todos-h">To-dos</div>
      {pickd.map(({ t, head }) => {
        const x = byId.get(t.id)!
        const h = head !== last ? head : ''
        last = head
        const m = t.done ? undefined : markOf(t, pk), fin = t.done || m !== undefined
        const line = fin ? `${x.where} · today ${fmtTime(m ?? doneBy(t)?.at ?? t.at)}` : working(t) ? `${x.where} · working on it · since ${when(since(t))}` : `${x.where} · up next`
        return <div key={t.id}>{h && <div className="pt-sub">{h}</div>}
          <button type="button" className={'row pt-row' + (fin ? ' done' : '')} onClick={x.open}><TodoStateIcon state={fin ? 'done' : working(t) ? 'on' : 'open'} /><span className="t"><b>{t.title}</b><small>{line}</small></span><ChevronRightIcon /></button></div>
      })}
      <button type="button" className="row pt-row pt-all" onClick={() => go(to)}><TodoIcon /><span className="t"><b>All to-dos</b><small>{d.done} of {d.total} done today</small></span><ChevronRightIcon /></button>
    </section>
  )
}

// ---- one to-do (todo-column/todo) -----------------------------------------------------------------
/** what a version of the to-do carried: its pictures and files, by rumor (the 2100 and each 1010), in order */
function versions(conv: Conv, id: string) {
  return dmTodoRumors(conv).filter((r) => (r.kind === 2100 && r.id === id) || (r.kind === 1010 && r.tags.some((x) => x[0] === 'e' && x[1] === id)))
    .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))
}
const filesOfVersion = (r: { tags: string[][] }) => r.tags.filter((x) => x[0] === 'imeta')
function countWords(l: string[][]): string {
  const pics = l.filter(isImage).length, other = l.length - pics
  const p = pics ? (pics === 1 ? 'a picture' : `${pics} pictures`) : '', f = other ? (other === 1 ? 'a file' : `${other} files`) : ''
  return [p, f].filter(Boolean).join(' and ')
}
/** a ✎ line's words for an edit (CH-106): "renamed it", "changed the due date to Saturday", "added 3 pictures and a file" */
export function editWords(e: TodoEdit, before?: string[][], after?: string[][]): string[] {
  const out: string[] = []
  if (e.changed.includes('title')) out.push('renamed it')
  if (e.changed.includes('description')) out.push(e.cleared ? 'removed the description' : 'changed the description')
  if (e.changed.includes('due')) out.push(e.due ? `changed the due date to ${dueLong(e.due)}` : 'removed the due date')
  if (e.changed.includes('files')) {
    const url = (m: string[]) => imetaFields(m).url
    const was = new Set((before ?? []).map(url)), now = new Set((after ?? []).map(url))
    const added = (after ?? []).filter((m) => !was.has(url(m))), removed = (before ?? []).filter((m) => !now.has(url(m)))
    if (added.length) out.push('added ' + countWords(added))
    if (removed.length) out.push('removed ' + countWords(removed))
    if (!added.length && !removed.length) out.push('changed its pictures and files')
  }
  return out
}
/** each kept edit of T with the files before and after it (for its words) */
export function editsOf(conv: Conv, t: T): { e: TodoEdit; before: string[][]; after: string[][]; title: string }[] {
  const vs = versions(conv, t.id)
  return (t.edits ?? []).map((e) => {
    const i = vs.findIndex((r) => r.kind === 1010 && r.pubkey === e.who && r.created_at === e.at)
    return { e, before: i > 0 ? filesOfVersion(vs[i - 1]) : [], after: i >= 0 ? filesOfVersion(vs[i]) : [], title: i >= 0 ? titleAndFiles(vs[i]).title : t.title }
  })
}

/** a field in place (todo-desc-edit): Cancel and Save; Save locks and shows Saving… */
export function InPlace({ label, value, max, single, onCancel, onSave }: { label: string; value: string; max: number; single?: boolean; onCancel: () => void; onSave: (v: string) => Promise<unknown> }) {
  const [v, setV] = useState(value)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const save = async () => { if (saving) return; if (single && !v.trim()) return; setSaving(true); setErr(''); try { await onSave(v.trim()) } catch (e) { setErr(plainError(e)); setSaving(false) } }
  const keys = (e: React.KeyboardEvent) => { if (e.key === 'Escape') onCancel(); else if (e.key === 'Enter' && (single || e.metaKey || e.ctrlKey)) { e.preventDefault(); void save() } }
  return (
    <div className={'tc-inplace' + (single ? ' one' : '')}>
      {single ? <input aria-label={label} value={v} maxLength={max} autoFocus disabled={saving} onChange={(e) => setV(e.target.value)} onKeyDown={keys} />
        : <textarea aria-label={label} value={v} maxLength={max} autoFocus rows={4} disabled={saving} onChange={(e) => setV(e.target.value)} onKeyDown={keys} />}
      {err && <p className="error" role="alert">{err}</p>}
      <div className="tc-ipb"><button type="button" className="cx" onClick={onCancel} disabled={saving}>Cancel</button><button type="button" className="sv" onClick={() => void save()} disabled={saving || (single && !v.trim())}>{saving ? 'Saving…' : 'Save'}</button></div>
    </div>
  )
}

function TodoScreen({ conv, t, onBack }: { conv: Conv; t: T; onBack: () => void }) {
  const [open, setOpen] = useState(false)
  const [more, setMore] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [sheet, setSheet] = useState<'' | 'status' | 'who' | 'due'>('')
  const [moving, setMoving] = useState(false)
  const [copied, setCopied] = useState(false)
  /** CH-109: moved away (or on its way): readable, nothing more */
  const ro = !!t.moved || !!movingTo(t.id)
  const files = t.files ?? []
  const act = (action: string, more2: string[][] = []) => sendConvTodo(conv, 2101, [['e', t.id], ['action', action], ...more2])
  /** CH-106: the whole new version (1010): title, due, description (CH-108), imeta: what is not changed is kept */
  const edit = (v: { due?: number | null; files?: string[][]; title?: string; description?: string }) => {
    const due = v.due === undefined ? t.due : v.due ?? undefined
    const desc = (v.description ?? t.description ?? '').trim().slice(0, DESCRIPTION_MAX)
    return sendConvTodo(conv, 1010, [['e', t.id], ['k', '2100'], ...(due ? [['due', String(due)]] : []), ...(desc ? [['description', desc]] : []), ...(v.files ?? files)], v.title ?? t.title)
  }
  const [editingAll, setEditingAll] = useState(false)
  // the files go on the to-do: sealed and uploaded as for a new one, then a 1010 with the old and new imeta
  const addFiles = async (fs: File[], step: (s: string) => void) => { const more2 = await sealTodoFiles(fs, step); await edit({ files: [...files, ...more2] }) }
  const status = working(t) ? 'Working on it' : t.done ? 'Done' : t.assignee ? 'Up next' : 'Open'
  const vs = editsOf(conv, t)
  type Item = { at: number; key: string; node: JSX.Element }
  const feed: Item[] = []
  const name = (pk: string) => (pk === me() ? 'You' : displayName(pk))
  for (const h of t.history) {
    const w = h.what === 'created' ? 'made it' : h.what === 'claim' ? 'took it' : h.what === 'assign' && h.text ? (h.text === h.who ? 'took it' : <>gave it to <b>{name(h.text)}</b></>)
      : h.what === 'unassign' || h.what === 'unclaim' ? 'left it to nobody' : h.what === 'working' ? 'started it' : h.what === 'idle' ? 'paused it' : h.what === 'done' ? 'marked it done' : h.what === 'undone' ? 'opened it again' : null
    if (w) feed.push({ at: h.at, key: `h${h.at}${h.what}${h.who}`, node: <div className="tc-ev"><TodoStateIcon state={h.what === 'done' ? 'done' : h.what === 'working' ? 'on' : 'open'} /><span><b>{name(h.who)} {w}</b><small>{fmtTime(h.at)}</small></span></div> })
  }
  if (t.movedFrom) { const i = feed.findIndex((x) => x.key.startsWith(`h${t.at}created`)); if (i >= 0) feed.splice(i, 1) }
  else if (!t.history.some((h) => h.what === 'created')) feed.push({ at: t.at, key: 'made', node: <div className="tc-ev"><TodoStateIcon state="open" /><span><b>{name(t.author)} made it</b><small>{fmtTime(t.at)}</small></span></div> })
  for (const { e, before, after } of vs) for (const w of editWords(e, before, after)) feed.push({ at: e.at, key: `e${e.at}${e.who}${w}`, node: <div className="tc-ev edit"><PencilIcon /><span><b>{name(e.who)} {w}</b><small>{fmtTime(e.at)}</small></span></div> })
  t.comments.forEach((c, i) => feed.push({ at: c.at, key: 'c' + i, node: <div className="tc-cm"><Avatar pubkey={c.author} size={28} /><span><b>{name(c.author)}</b><small>{fmtTime(c.at)}</small>{c.text && <p>{c.text}</p>}{c.files?.length ? <TodoExtras files={c.files} /> : null}</span></div> }))
  feed.sort((a, b) => a.at - b.at)
  const place = peers(conv).length > 1 ? convName(conv) : `DM with ${displayName(peers(conv)[0] ?? '')}`
  // CH-113: who is on it is the top bar; a tap there offers the choices
  const acts: WhoActs = {
    take: () => act('claim'),
    give: (p) => (p === me() ? act('claim') : act('assign', [['to', p]])),
    start: async () => { if (t.assignee !== me() && !t.everybody) await act('claim'); await act('working') }, // CH-132
    stop: () => act('idle'),
    done: () => act('done'),
    undone: () => act('undone'),
    nobody: () => (t.assignee ? act('unassign', [['to', t.assignee]]) : Promise.resolve()),
  }
  const quiet = <span>{t.due ? <>Due <b>{dueWords(t.due)}</b></> : 'No due date'} · in <b>{place}</b></span>
  if (editingAll && !ro) return <TodoEditScreen t={t} description={t.description} files={files} due={t.due} onCancel={() => setEditingAll(false)} onSave={async (v, add, step) => {
    const more2 = add.length ? await sealTodoFiles(add, step) : []
    await edit({ title: v.title, description: v.description, files: [...v.files, ...more2], due: v.due }); setEditingAll(false)
  }} />
  if (moving && !ro) return <MoveColumn from={{ k: 'conv', conv }} t={t} onBack={() => setMoving(false)} onMoved={(path) => { setMoving(false); if (path) go(path) }} />
  return (
    <div className="screen tcol tc-todo" aria-label="To-do">
      <TodoWho t={t} on={working(t)} place={place} people={[me(), ...peers(conv)]} acts={acts} ro={ro} onBack={onBack} due={t.due}
        top={(close) => <>
          <MenuRow icon={<PencilIcon />} label="Edit to-do" chev onClick={() => { close(); setEditingAll(true) }} />
        </>}
        more={(close) => <>
          <MenuRow icon={<ArrowIcon />} label="Move to…" chev onClick={() => { close(); setMoving(true) }} />
          <MenuRow icon={<LinkIcon />} label={copied ? 'Link copied' : 'Copy link'} onClick={() => { void navigator.clipboard?.writeText(`${location.origin}${location.pathname}#/dm/${enc(conv)}/todos/${enc(t.id)}`).then(() => { setCopied(true); setTimeout(() => { setCopied(false); close() }, 1200) }, () => close()) }} />
          {t.author === me() && <MenuRow icon={<TrashIcon />} label="Delete…" danger onClick={() => { close(); setDeleting(true) }} />}
        </>} />
      <div className="scroll tc-sc">
        <div className="tc-t1">
          {ro ? <span className={'tc-check' + (t.done ? ' on' : '')}><TodoStateIcon state={t.done ? 'done' : working(t) ? 'on' : 'open'} /></span>
            : <Btn className={'tc-check' + (t.done ? ' on' : '')} aria-label={t.done ? `Mark “${t.title}” as not done` : `Mark “${t.title}” as done`} aria-pressed={t.done} onClick={() => act(t.done ? 'undone' : 'done')}>
            <TodoStateIcon state={t.done ? 'done' : working(t) ? 'on' : 'open'} />
          </Btn>}
          <div className="tc-title"><h2>{t.title}</h2></div>
        </div>
        <MovedBar t={t} />
        {/* CH-130: who · due · where are the bar's second line now */}
        {open && !ro && <div className="tc-kv">
          <button type="button" onClick={() => setSheet('status')}><span>Status</span><b>{status}</b><ChevronRightIcon /></button>
          <button type="button" onClick={() => setSheet('who')}><span>On it</span><b>{t.assignee ? <><Avatar pubkey={t.assignee} size={20} />{displayName(t.assignee)}</> : 'Nobody yet'}</b><ChevronRightIcon /></button>
          <button type="button" onClick={() => setSheet('due')}><span>Due</span><b>{t.due ? dueLong(t.due) : 'No due date'}</b><ChevronRightIcon /></button>
          <button type="button" onClick={() => setMoving(true)}><span>In</span><b>{place}</b><ChevronRightIcon /></button>
        </div>}
        {/* CH-131: the description as text (Show more when long); it and the files change under Edit to-do only */}
        <TodoDesc text={t.description} />
        <TodoFiles title={t.title} files={files} ro onAdd={addFiles} onRemove={(m) => edit({ files: files.filter((x) => x !== m) })} />
        <TodoCtas t={t} on={working(t)} acts={acts} ro={ro} />
        <div className="tc-feed">{t.movedFrom && <MovedHere t={t} />}<ByDay items={feed} /></div>
      </div>
      {ro ? <MovedFoot /> : <TodoComposer chip={{ label: 'Comment', place: 'on this to-do' }} placeholder="Comment" max={2000} what="comment" onSend={async (text, fs, step) => {
        // CH-111: a comment's files as the to-do's (the title alone, one imeta per file, sealed)
        const im = fs.length ? await sealTodoFiles(fs, step) : []
        await sendConvTodo(conv, 2103, [['e', t.id], ...im], text)
      }} />}
      {sheet === 'status' && <Sheet title="Status" onClose={() => setSheet('')}>
        <div className="act-group">
          <Btn className="act" onClick={async () => { if (t.done) await act('undone'); else if (working(t)) await act('idle'); setSheet('') }}><span>{t.assignee ? 'Up next' : 'Open'}<small>Not started</small></span></Btn>
          <Btn className="act" onClick={async () => { if (t.done) await act('undone'); if (t.assignee !== me()) await act('claim'); await act('working'); setSheet('') }}><span>Working on it<small>{t.assignee && t.assignee !== me() ? `You take it from ${displayName(t.assignee)}` : 'You are on it now'}</small></span></Btn>
          <Btn className="act" onClick={async () => { await act('done'); setSheet('') }}><span>Done</span></Btn>
        </div>
      </Sheet>}
      {sheet === 'who' && <Sheet title="Who is on it" onClose={() => setSheet('')}>
        <div className="dmt-pick">
          {[me(), ...peers(conv)].map((p) => <Btn key={p} className={'dmt-pick-row' + (t.assignee === p ? ' on' : '')} onClick={async () => { if (p === me()) await act('claim'); else await act('assign', [['to', p]]); setSheet('') }}>
            <Avatar pubkey={p} size={28} /><span className="t"><b>{p === me() ? `Me · ${displayName(p)}` : displayName(p)}</b></span>{t.assignee === p && <span aria-hidden="true">✓</span>}</Btn>)}
          <Btn className={'dmt-pick-row' + (!t.assignee ? ' on' : '')} onClick={async () => { if (t.assignee) await act('unassign', [['to', t.assignee]]); setSheet('') }}><span className="dmt-nobody" aria-hidden="true">–</span><span className="t"><b>Nobody</b><small>Anyone of you can take it</small></span>{!t.assignee && <span aria-hidden="true">✓</span>}</Btn>
        </div>
      </Sheet>}
      {sheet === 'due' && <DueSheet due={t.due} onClose={() => setSheet('')} onSave={async (d) => { await edit({ due: d }); setSheet('') }} />}
      {deleting && <ConfirmSheet title="Delete this to-do?" danger confirmLabel="Delete" onClose={() => setDeleting(false)} onConfirm={async () => { await act('delete'); setDeleting(false); onBack() }}><p>It goes for everyone in this conversation.</p></ConfirmSheet>}
    </div>
  )
}

/** A to-do's pictures and files (todo-column/todo, todo-add-file, todo-file-menu, todo-photo), shared by a
 *  conversation's and a channel's to-do: the pictures in a grid with an Add tile, each file with ⋯ (Open · Share ·
 *  Remove from the to-do), "Add a picture or a file" when it has no picture; a picture opens full screen (its bin
 *  removes it). ONADD / ONREMOVE make the new version (the caller's 1010); RO: shown, nothing more. */
export function TodoFiles({ title, files, ro, onAdd, onRemove }: { title: string; files: string[][]; ro?: boolean; onAdd: (fs: File[], step: (s: string) => void) => Promise<unknown>; onRemove: (m: string[]) => Promise<unknown> }) {
  const [adding, setAdding] = useState(false)
  const [recording, setRecording] = useState(false)
  const [viewing, setViewing] = useState(-1)
  const [fileMenu, setFileMenu] = useState<string[] | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const pics = files.filter(isImage), others = files.filter((m) => !isImage(m))
  const run = async (label: string, f: () => Promise<unknown>) => { setErr(''); setBusy(label); try { await f() } catch (e) { setErr(plainError(e)) } finally { setBusy('') } }
  const add = (fs: File[]) => run('Adding…', () => onAdd(fs, setBusy))
  return <>
    {pics.length > 0 && <div className="tc-grid">
      {pics.map((m, i) => <Pic key={imetaFields(m).url} imeta={m} onClick={() => setViewing(i)} label={`Open picture ${i + 1} of ${pics.length}`} />)}
      {!ro && <button type="button" className="tc-pic tc-add" onClick={() => setAdding(true)} aria-label="Add a picture or a file"><PlusIcon /><span>Add</span></button>}
    </div>}
    {others.map((m) => { const f = imetaFields(m); const nm = fileName(m); return (
      <div key={f.url} className="tc-file"><span className="tfi">{(nm.split('.').pop() || 'file').slice(0, 4).toUpperCase()}</span>
        <span className="tfn"><b>{nm}</b><span>{(f.m ?? '').split('/').pop()?.toUpperCase()}{f.size ? ` · ${Math.max(1, Math.round(Number(f.size) / 1000))} KB` : ''}</span></span>
        {!ro && <button type="button" className="icon-btn" aria-label={`More for ${nm}`} onClick={() => setFileMenu(m)}><MoreIcon /></button>}</div>) })}
    {!pics.length && !ro && <button type="button" className="tc-ph" onClick={() => setAdding(true)}><PlusIcon /> Add a picture or a file</button>}
    {busy && <p className="hint" role="status">{busy}</p>}
    {err && <p className="error" role="alert">{err}</p>}
    {adding && <AttachSheet title="Add to the to-do" onFiles={(fs) => void add(fs)} onRecord={() => setRecording(true)} onClose={() => setAdding(false)} />}
    {recording && <DmRecordSheet conv="" onClose={() => setRecording(false)} onSend={async (f) => { setRecording(false); await add([f]) }} />}
    {fileMenu && <Sheet title={imetaFields(fileMenu).alt || 'File'} onClose={() => setFileMenu(null)}>
      <div className="act-group">
        <button className="act" onClick={() => { const m = fileMenu; setFileMenu(null); void todoFileUrl(m).then((u) => { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.download = imetaFields(m).alt || 'file'; a.click() }, (e) => setErr(plainError(e))) }}><span>Open</span></button>
        {typeof navigator.share === 'function' && <button className="act" onClick={() => { const m = fileMenu; setFileMenu(null); void todoFileUrl(m).then(async (u) => { const b = await (await fetch(u)).blob(); await navigator.share({ files: [new File([b], imetaFields(m).alt || 'file', { type: b.type })] }) }).catch(() => {}) }}><span>Share</span></button>}
        <Btn className="act danger" onClick={async () => { const m = fileMenu; setFileMenu(null); await run('Removing…', () => onRemove(m)) }}><span>Remove from the to-do</span></Btn>
      </div>
    </Sheet>}
    {viewing >= 0 && pics[viewing] && <PhotoView title={title} pics={pics} i={viewing} onIndex={setViewing} onClose={() => setViewing(-1)}
      onRemove={async (m) => { await onRemove(m); setViewing(-1) }} />}
  </>
}

export function DueSheet({ due, onClose, onSave }: { due?: number; onClose: () => void; onSave: (d: number | null) => Promise<void> }) {
  const iso = (s: number) => { const d = new Date(s * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const [v, setV] = useState(due ? iso(due) : '')
  const secs = (s: string) => { const t = new Date(s + 'T12:00:00'); return Number.isNaN(+t) ? null : Math.floor(+t / 1000) }
  return (
    <Sheet title="Due" onClose={onClose}>
      <label className="field"><span>Due</span><input className="input" type="date" aria-label="Due" value={v} onChange={(e) => setV(e.target.value)} /></label>
      <div className="row-btns two">
        <Btn className="btn" disabled={!v || secs(v) === (due ?? null)} onClick={() => onSave(secs(v))}>Save</Btn>
        {due ? <Btn className="btn ghost" onClick={() => onSave(null)}>No due date</Btn> : <button className="btn ghost" onClick={onClose}>Cancel</button>}
      </div>
    </Sheet>
  )
}

/** A picture full screen (todo-column/todo-photo): ‹, its place in the row, the next with the arrows
 *  (or a swipe); the bin removes it from the to-do (asked first, then Removing…). */
function PhotoView({ title, pics, i, onIndex, onClose, onRemove }: { title: string; pics: string[][]; i: number; onIndex: (i: number) => void; onClose: () => void; onRemove: (m: string[]) => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const x0 = useRef<number | null>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight' && i < pics.length - 1) onIndex(i + 1); if (e.key === 'ArrowLeft' && i > 0) onIndex(i - 1) }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [i, pics.length])
  return (
    <div className="tc-view" role="dialog" aria-label={`Picture ${i + 1} of ${pics.length}`}
      onPointerDown={(e) => { x0.current = e.clientX }} onPointerUp={(e) => { if (x0.current === null) return; const dx = e.clientX - x0.current; x0.current = null; if (dx < -50 && i < pics.length - 1) onIndex(i + 1); if (dx > 50 && i > 0) onIndex(i - 1) }}>
      <div className="tc-vbar">
        <button className="icon-btn" aria-label="Close the picture" onClick={onClose}>‹</button>
        <h1>{title}<small>{i + 1} of {pics.length}</small></h1>
        <button className="icon-btn" aria-label="Remove the picture" onClick={() => setAsking(true)}><TrashIcon /></button>
      </div>
      <div className="tc-vimg"><Pic key={i} imeta={pics[i]} /></div>
      {pics.length > 1 && <div className="tc-dots" aria-hidden="true">{pics.map((_, j) => <i key={j} className={j === i ? 'on' : ''} />)}</div>}
      {asking && <ConfirmSheet title="Remove this picture?" danger confirmLabel="Remove" onClose={() => setAsking(false)} onConfirm={async () => { await onRemove(pics[i]); setAsking(false) }}><p>It goes from the to-do for everyone in this conversation.</p></ConfirmSheet>}
    </div>
  )
}

/** a conversation's ✎ lines for the feed (CH-106), one per changed field: "Ana changed the due date of
 *  Fix the shed door to Saturday", "Lina renamed a to-do to Buy 40 tea lights" */
export function convEditLines(conv: Conv, tasks: T[]): { at: number; key: string; node: JSX.Element }[] {
  const out: { at: number; key: string; node: JSX.Element }[] = []
  for (const t of tasks) for (const { e, before, after, title } of editsOf(conv, t)) {
    const who = e.who === me() ? 'You' : displayName(e.who)
    const b = <b>{title}</b> // the to-do as that version named it
    for (const w of editWords(e, before, after)) {
      const m = /^(changed the due date) (to .*)$/.exec(w) ?? /^(added|removed) (.*)$/.exec(w)
      const words = w === 'renamed it' ? <>renamed a to-do to {b}</> : w === 'removed the due date' ? <>removed the due date of {b}</>
        : w === 'changed the description' || w === 'removed the description' ? <>{w} of {b}</>
        : m && m[1] === 'changed the due date' ? <>changed the due date of {b} {m[2]}</> : m ? <>{m[1]} {m[2]} {m[1] === 'added' ? 'to' : 'from'} {b}</> : <>{w.replace(/ it$/, '')} {b}</>
      out.push({ at: e.at, key: `${t.id}-edit-${e.at}-${e.who}-${w}`, node: <div className="dmt-line edit"><PencilIcon /><span>{who} {words}</span><time>{fmtTime(e.at)}</time></div> })
    }
  }
  return out
}

/** CH-109: what a to-do carries beyond its title, read-only (a channel's to-do screen: a to-do must not
 *  lose what it shows by being moved): its due date, its description, its pictures and files. */
export function TodoExtras({ due, description, files }: { due?: number; description?: string; files: string[][] }) {
  const pics = files.filter(isImage), others = files.filter((m) => !isImage(m))
  const open = (m: string[]) => void todoFileUrl(m).then((u) => { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; a.download = imetaFields(m).alt || 'file'; a.click() }, () => {})
  if (!due && !description && !files.length) return null
  return (
    <div className="tc-extras">
      {due ? <p className="tc-due">Due {dueLong(due)}</p> : null}
      {description ? <div className="tc-desc"><span>{description}</span></div> : null}
      {pics.length > 0 && <div className="tc-grid">{pics.map((m, i) => <Pic key={imetaFields(m).url} imeta={m} onClick={() => open(m)} label={`Open picture ${i + 1} of ${pics.length}`} />)}</div>}
      {others.map((m) => { const f = imetaFields(m); const nm = fileName(m); return (
        <button key={f.url} type="button" className="tc-file" onClick={() => open(m)} aria-label={`Open ${nm}`}><span className="tfi">{(nm.split('.').pop() || 'file').slice(0, 4).toUpperCase()}</span>
          <span className="tfn"><b>{nm}</b><span>{(f.m ?? '').split('/').pop()?.toUpperCase()}{f.size ? ` · ${Math.max(1, Math.round(Number(f.size) / 1000))} KB` : ''}</span></span></button>) })}
    </div>
  )
}
