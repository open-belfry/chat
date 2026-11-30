// Activity lines in a channel's feed (UI-45) and their runs (CH-85), the one rule for the three apps
// (the lead, 30 Nov; belfry-ios writes the SPEC section and vectors/activity.json):
// a line for a to-do made (2100), taken (2101 claim), given to someone (2101 assign, with the name),
// marked done (2101 done); an answer going / maybe to an event whose card was sent here (31925); a
// vote on a proposal of this group (the voter's latest 1018); joins (their own lines, folded too).
// Never a line for unassign, working, reopened (undone), edit, 2103, delete, can't go. No merging of
// steps. A run: FOUR or more lines in a row with the same author and verb (joins: by anyone) fold into
// one ("Dev made 27 to-dos", "5 people joined"); a message or a new day ends a run.
import { calendar, listIdFor, proposals, group } from './model'
import { all, type Ev } from './store'
import { me } from './sync'

import { lineKey, todoVerb, type ActVerb } from './activitycore'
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
  /** gave: to whom */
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
    const tid = tag(e, 'e') ?? '', t = titles.get(tid), verb = todoVerb(2101, tag(e, 'action'), tag(e, 'p'))
    if (!t || !verb) continue
    out.push({ id: e.id, kind: 2101, at: e.created_at, who: e.pubkey, verb, title: t, item: { todo: tid }, ...(verb === 'gave' ? { to: tag(e, 'p') } : {}) })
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
