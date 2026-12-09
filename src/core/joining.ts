// A request to join is a message (docs/join-requests.md, ONB-84, ONB-85; stage 2). The belfry posts one
// kind 9 per request in the members-only group `joining` (tags request=join, application=<id>, name,
// username), signed as the person asking; members react (kind 7) and reply in its thread (1111) as on
// any message. A 👍 (or "+", skin tones left out) by someone who is a member now, still there, is a vouch;
// other emoji are reactions only. The outcome: a 1985 by the groups key, L belfry/request, l accepted |
// declined, on the message. This file reads all that from the local store; writing goes through the
// outbox (actions.react, actions.postThreadReply). The group is never listed as a channel (places.ts).
import { JOINING_ID } from './places'
import { isAgent, isGuest } from './invite'
import { all, type Ev } from './store'
import { me } from './sync'

const tag = (e: { tags: string[][] }, k: string) => e.tags.find((t) => t[0] === k)?.[1]
const inGroup = (e: Ev, groupId: string) => tag(e, 'h') === groupId

/** "+" and an empty reaction are 👍; a skin tone is left out (§3). */
export function emojiOf(content: string): string {
  const c = (content || '').trim()
  if (c === '' || c === '+') return '👍'
  return c.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '')
}
export const isVouchEmoji = (content: string) => emojiOf(content) === '👍'

/** Kind 5 / 9005 deletions in `joining`: the ids each one takes away (a 5 counts only for its author's events). */
function deletions(list: Ev[], groupId: string): { byAuthor: Map<string, string>; byAdmin: Set<string> } {
  const byAuthor = new Map<string, string>() // event id → who deleted it (their own)
  const byAdmin = new Set<string>()
  for (const e of list) {
    if (!inGroup(e, groupId)) continue
    if (e.kind === 5) for (const t of e.tags) if (t[0] === 'e' && t[1]) byAuthor.set(t[1], e.pubkey)
    if (e.kind === 9005) for (const t of e.tags) if (t[0] === 'e' && t[1]) byAdmin.add(t[1])
  }
  return { byAuthor, byAdmin }
}

export interface RequestReaction { emoji: string; who: Map<string, number>; mine?: { id: string; pending?: unknown } }
export interface RequestThread {
  msg: Ev
  reactions: RequestReaction[]
  /** members whose 👍 is there now, with when */
  vouchers: Map<string, number>
  replies: Ev[]
  outcome?: 'accepted' | 'declined'
}

/** The request message ID and what was said and done on it, from this device's store; undefined when
 *  the message isn't here (yet). A group's request (ONB-89, docs/join-requests.md §7): the person's own
 *  9021 in GROUPID is the message, its reactions and replies are in that group (k / K "9021"). */
export function requestThread(id: string, groupId = JOINING_ID, kind = 9): RequestThread | undefined {
  const mine = me()
  const list = all(mine)
  const msg = list.find((e) => e.id === id && e.kind === kind && inGroup(e, groupId))
  if (!msg) return undefined
  const del = deletions(list, groupId)
  const gone = (e: Ev) => (del.byAuthor.get(e.id) === e.pubkey) || del.byAdmin.has(e.id)
  const per = new Map<string, Map<string, { at: number; ev: Ev }>>() // emoji → person → their newest reaction with it
  const replies: Ev[] = []
  let outcome: RequestThread['outcome']
  let outcomeAt = 0
  for (const e of list) {
    if (!inGroup(e, groupId)) continue
    if (e.kind === 7 && tag(e, 'e') === id && !gone(e)) {
      const em = emojiOf(e.content)
      const m = per.get(em) ?? per.set(em, new Map()).get(em)!
      const had = m.get(e.pubkey)
      if (!had || had.at < e.created_at) m.set(e.pubkey, { at: e.created_at, ev: e })
    } else if (e.kind === 1111 && (tag(e, 'E') === id || tag(e, 'e') === id) && !gone(e)) replies.push(e)
    else if (e.kind === 1985 && groupId === JOINING_ID && tag(e, 'L') === 'belfry/request' && tag(e, 'e') === id && e.created_at >= outcomeAt) {
      const l = e.tags.find((t) => t[0] === 'l')?.[1]
      if (l === 'accepted' || l === 'declined') { outcome = l; outcomeAt = e.created_at }
    }
  }
  const reactions: RequestReaction[] = [...per].map(([emoji, m]) => {
    const my = m.get(mine)
    return { emoji, who: new Map([...m].map(([pk, x]) => [pk, x.at])), ...(my ? { mine: { id: my.ev.pending ? my.ev.pending.localId : my.ev.id, pending: my.ev.pending } } : {}) }
  }).sort((a, b) => (a.emoji === '👍' ? -1 : b.emoji === '👍' ? 1 : b.who.size - a.who.size))
  // a vouch: a member's 👍 (never the asker's own, never a guest's or an agent's)
  const vouchers = new Map([...(per.get('👍') ?? new Map<string, { at: number }>())].filter(([pk]) => pk !== msg.pubkey && !isGuest(pk) && !isAgent(pk)).map(([pk, x]) => [pk, x.at]))
  return { msg, reactions, vouchers, replies: replies.sort((a, b) => a.created_at - b.created_at), outcome }
}
