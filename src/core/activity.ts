// Activity lines in a channel's feed (UI-45) and their runs (CH-85), the one rule for the three apps
// (the lead, 30 Nov; belfry-ios writes the SPEC section and vectors/activity.json):
// a line for a to-do made (2100), taken (2101 claim), given to someone (2101 assign, with the name),
// marked done (2101 done); an answer going / maybe to an event whose card was sent here (31925); a
// vote on a proposal of this group (the voter's latest 1018); joins (their own lines, folded too).
// Never a line for unassign, working, reopened (undone), edit, 2103, delete, can't go. No merging of
// steps. A run: FOUR or more lines in a row with the same author and verb (joins: by anyone) fold into
// one ("Dev made 27 to-dos", "5 people joined"); a message or a new day ends a run.
import { calendar, listIdFor, proposals, group, groups } from './model'
import { all, type Ev } from './store'
import { me } from './sync'
import { belfryGroupsKey, belfryHandlerKeys, belfryNostrKey } from './access'

import { lineKey, todoVerb, TO_EVERYBODY, type ActVerb } from './activitycore'
export { JOIN_KEY, RUN_MIN, runsOf, type ActVerb } from './activitycore'
export interface Activity {
  /** the event that is the action (a reaction's `e`) */
  id: string
  /** its kind (a reaction's `k`): 2100, 2101, 31925, 1018 */
  kind: number
  at: number
  who: string
  verb: ActVerb
  title: string
  /** what a tap opens */
  item: { todo: string } | { event: string } | { proposal: string }
  /** gave: to whom (TO_EVERYBODY: to everybody) */
  to?: string
}

const tag = (e: { tags: string[][] }, n: string) => e.tags.find((t) => t[0] === n)?.[1]

/** A channel's activity lines, oldest first. */
export function activities(groupId: string): Activity[] {
  const list = all(me())
  const listId = listIdFor(groupId)
  const titles = new Map<string, string>()
  const out: Activity[] = []
  const todo = list.filter((e) => (e.kind === 2100 || e.kind === 2101) && tag(e, 't') === listId && tag(e, 'h') === groupId).sort((a, b) => a.created_at - b.created_at)
  for (const e of todo) {
    if (e.kind === 2100) {
      const t = e.content.trim().slice(0, 300)
      if (!t) continue
      titles.set(e.id, t)
      out.push({ id: e.id, kind: 2100, at: e.created_at, who: e.pubkey, verb: 'made', title: t, item: { todo: e.id } })
      continue
    }
    const tid = tag(e, 'e') ?? '', t = titles.get(tid), each = tag(e, 'each') === '1', verb = todoVerb(2101, tag(e, 'action'), tag(e, 'p'), each)
    if (!t || !verb) continue
    out.push({ id: e.id, kind: 2101, at: e.created_at, who: e.pubkey, verb, title: t, item: { todo: tid }, ...(verb === 'gave' ? { to: tag(e, 'p') ?? TO_EVERYBODY } : {}) })
  }
  for (const ev of calendar()) {
    if (!ev.channels.includes(groupId)) continue
    for (const [pk, r] of ev.rsvpEvents) {
      const s = ev.rsvps.get(pk)
      if (s !== 'accepted' && s !== 'tentative') continue
      out.push({ id: r.id, kind: r.kind, at: r.created_at, who: pk, verb: s === 'accepted' ? 'going' : 'maybe', title: ev.title, item: { event: ev.coord } })
    }
  }
  for (const p of proposals()) {
    if (!p.poll || (p.groupId !== groupId && group(p.groupId)?.parent !== groupId)) continue
    const latest = new Map<string, Ev>()
    for (const x of list) {
      if (x.kind !== 1018 || tag(x, 'e') !== p.poll.ev.id) continue
      const o = latest.get(x.pubkey)
      if (!o || o.created_at <= x.created_at) latest.set(x.pubkey, x)
    }
    for (const [pk, x] of latest) if (p.poll.votes.has(pk)) out.push({ id: x.id, kind: 1018, at: x.created_at, who: pk, verb: 'voted', title: p.title, item: { proposal: p.coord } })
  }
  return out.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
}

/** What folds with what: one author and verb (core rule). */
export const actKey = (a: Activity) => lineKey(a.who, a.verb)

// ---- a person's latest activity (Xavier 21 Dec: the Home widget "Latest activity", and the same
// section on every profile): what they did in the channels and groups I see, newest first. A message,
// a reply in a thread, and the activity lines above (to-do made / taken / given / done, going, maybe,
// voted). Never a private conversation. Each one opens its place.
export interface PersonAct {
  id: string
  at: number
  groupId: string
  verb: ActVerb | 'posted' | 'replied'
  /** who did it */
  who: string
  /** the to-do's, event's or proposal's title, or the start of the message */
  title: string
  to?: string
  /** the route a tap opens */
  route: string
  /** what it is about: a reply's thread root, a to-do, an event or a proposal (a message: itself) */
  about: string
}

/** Where the belfry tests itself: the channel `tests`, the groups `pod-tests-…` (by id, never by name). */
const isTests = (h: string) => h === 'tests' || h.startsWith('pod-tests-')

const excerpt = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120)
let actsKey: Ev[] | undefined
const actsCache = new Map<string, PersonAct[]>()

/** PK's latest N actions in the groups I'm in (or can read), newest first; PK null: everyone's (the
 *  belfry's own "what everyone is doing", the Home widget, Xavier 21 Dec). */
export function personActs(pk: string | null, n = 5): PersonAct[] {
  const list = all(me())
  if (list !== actsKey) { actsCache.clear(); actsKey = list }
  const k = (pk ?? '*') + ':' + n
  const hit = actsCache.get(k)
  if (hit) return hit
  // everyone's shows people (UI-111, the lead 25 Dec): nothing from the belfry's own tests, nothing its own keys write; other agents stay
  const own = new Set(pk === null ? [belfryNostrKey(), belfryGroupsKey(), ...belfryHandlerKeys()] : [])
  const seen = new Map(groups().filter((g) => pk !== null || !isTests(g.id)).map((g) => [g.id, g]))
  const gone = new Set<string>()
  for (const e of list) if (e.kind === 5 || e.kind === 9005) for (const t of e.tags) if (t[0] === 'e') gone.add(t[1])
  const out: PersonAct[] = []
  const enc = encodeURIComponent
  for (const e of list) {
    if ((e.kind !== 9 && e.kind !== 1111) || (pk !== null && e.pubkey !== pk) || own.has(e.pubkey) || gone.has(e.id)) continue
    const h = tag(e, 'h')
    if (!h || !seen.has(h) || e.tags.some((t) => t[0] === 'pod')) continue
    const text = excerpt(e.content)
    if (!text) continue
    out.push({ id: e.id, at: e.created_at, groupId: h, who: e.pubkey, verb: e.kind === 9 ? 'posted' : 'replied', title: text, route: `c/${enc(h)}/m/${e.id}`, about: (e.kind === 1111 && tag(e, 'E')) || e.id })
  }
  // the activity lines: only in groups where they did something of that kind
  const busy = new Set<string>()
  for (const e of list) if ((pk === null || e.pubkey === pk) && (e.kind === 2100 || e.kind === 2101 || e.kind === 1018 || e.kind === 31925)) { const h = tag(e, 'h'); if (h) busy.add(h); else for (const g of seen.keys()) busy.add(g) }
  for (const g of busy) {
    if (!seen.has(g)) continue
    for (const a of activities(g)) {
      if ((pk !== null && a.who !== pk) || own.has(a.who)) continue
      const route = 'todo' in a.item ? `c/${enc(g)}/todo/${a.item.todo}` : 'event' in a.item ? `ev:${a.item.event}` : `c/${enc(g)}`
      const about = 'todo' in a.item ? a.item.todo : 'event' in a.item ? a.item.event : a.item.proposal
      out.push({ id: a.id, at: a.at, groupId: g, who: a.who, verb: a.verb, title: a.title, to: a.to, route, about })
    }
  }
  const uniq = new Map<string, PersonAct>()
  for (const a of out.sort((x, y) => y.at - x.at || (x.id < y.id ? -1 : 1))) if (!uniq.has(a.id)) uniq.set(a.id, a)
  const res = [...uniq.values()].slice(0, n)
  actsCache.set(k, res)
  return res
}

/** Latest activity's rows (UI-94, Xavier 21 Dec): consecutive actions of one person, one verb, one place
 *  within an hour of the newest become one row ("Valley replied 5 times"); N counts rows, not actions.
 *  Newest first; each row's ITEMS newest first. Not CH-85's runs (a channel feed: four or more, a day). */
export interface PersonActRow { items: PersonAct[] }
const rowsCache = new Map<string, PersonActRow[]>()
let rowsKey: Ev[] | undefined
export function personActRows(pk: string | null, n = 5): PersonActRow[] {
  const list = all(me())
  if (list !== rowsKey) { rowsCache.clear(); rowsKey = list }
  const k = (pk ?? '*') + ':' + n
  const hit = rowsCache.get(k)
  if (hit) return hit
  const rows: PersonActRow[] = []
  for (const a of personActs(pk, 300)) {
    const last = rows[rows.length - 1], top = last?.items[0]
    if (top && top.who === a.who && top.verb === a.verb && top.groupId === a.groupId && top.at - a.at <= 3600) { last.items.push(a); continue }
    if (rows.length === n) break
    rows.push({ items: [a] })
  }
  rowsCache.set(k, rows)
  return rows
}
/** Where a row opens: the newest item when they are all about one thing (one thread, one to-do), else the place. */
export const rowRoute = (r: PersonActRow) => r.items.every((a) => a.about === r.items[0].about) ? r.items[0].route : `c/${encodeURIComponent(r.items[0].groupId)}`
