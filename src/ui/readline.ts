// UI-89 (Xavier, 17 Dec; canvas consolidate/g-lock-wording): ONE sentence says who can read a
// conversation, everywhere: next to the lock, as the lock sheet's title and as the first line of
// "Who can read this". "Only <who> can read this", or "Your belfry can read this" when it is not end
// to end (an agent the belfry runs, e-mail, Nostr). The details (devices, keys, who joins later) stay
// below it. No other wording for the same thing.
import { peers, takesOldWay, type Conv } from '../core/dm'
import { group, looksLikeAgent, type Group } from '../core/model'
import { encConvHere, groupEncrypts, isPrivateGroup } from '../core/enc/runtime'
import { encryptedFormat, knowsAgentsRun, runByBelfry, runsGroup } from '../core/access'
import { isAgent } from '../core/invite'
import { isLocalOnly, me } from '../core/sync'
import { firstName } from './firstname'

export const READ_BELFRY = 'Your belfry can read this'
export const READ_MEMBERS = 'Only members can read this'
const only = (who: string) => `Only ${who} can read this`
const first = (k: string) => firstName(k, true)
/** Who of KEYS makes a conversation readable for the belfry: the agents it runs (it holds their device keys, MSG-110), whether
 *  or not they answer there. */
const throughBelfry = (keys: Iterable<string>): string[] => [...new Set(keys)].filter((k) => k !== me() && runByBelfry(k))
/** What the lock of these people says (MSG-110): e2e = the double lock; agent = the single one, an agent the belfry runs is here;
 *  unknown = an agent is here and this device hasn't read yet which ones the belfry runs: no lock, no promise either way. */
export type ReadKind = 'e2e' | 'agent' | 'unknown'
export interface LockOf { kind: ReadKind; agents: string[] }
function lockOf(keys: Iterable<string>): LockOf {
  const all = [...keys], agents = throughBelfry(all)
  if (agents.length) return { kind: 'agent', agents }
  return { kind: !knowsAgentsRun() && all.some((k) => k !== me() && (isAgent(k) || looksLikeAgent(k))) ? 'unknown' : 'e2e', agents }
}
export const convLock = (conv: Conv) => lockOf(peers(conv))
export const groupLock = (id: string) => lockOf(group(id)?.members ?? [])
/** The amounts of a place's expenses (EXP-34): the same lock, and only where what is written there is end-to-end encrypted; without that
 *  (a belfry without encryption, a guest in the conversation) the belfry can read them. (The demo keeps everything here.) */
export function amountsLock(place: { conv: Conv } | { groupId: string }): ReadKind {
  if ('groupId' in place) return isLocalOnly() || groupEncrypts(place.groupId) ? groupLock(place.groupId).kind : 'agent'
  const sealed = isLocalOnly() || ((encryptedFormat() === 3 || encConvHere(place.conv)) && !takesOldWay(place.conv))
  return sealed ? convLock(place.conv).kind : 'agent'
}
export const READ_UNKNOWN = 'Who can read this'
export const unknownWords = (what: 'conversation' | 'group') => `Not known yet if your belfry can read this ${what}. This device finds out once it reaches the belfry.`
/** Only its own people can read this group, channel or event chat: the relay hides a place with the `private` tag and no other
 *  (docs/encrypted.md §22). `closed` says who joins and writes: every member of the belfry still reads it. */
export const peopleOnly = (g?: Group) => !!g && (g.inviteOnly || isPrivateGroup(g.id))
/** I read this closed group or channel as any member does, and don't write in it: "Ask to join" stands where a field would be
 *  (belfry, 25 Dec). An event's chat has its own page and answers. */
export const readsOnly = (g?: Group) => !!g && g.closed && !g.isEvent && !g.isProposal && !g.archived && !g.members.has(me()) && !g.admins.has(me()) && (g.isPod || !runsGroup(g))
/** Under a new to-do (board todos/new-todo): who sees it in the place chosen. */
export const whoSees = (g: Group | undefined, community: string) => (peopleOnly(g) ? `Everyone in ${g!.name} sees it.` : `Every member of ${community} can see it.`)
/** the people of a conversation, me among them: "you", "Lina and you", "the 3 people here" */
export function readByPeople(keys: Iterable<string>): string {
  const all = new Set(keys); all.add(me())
  const others = [...all].filter((k) => k !== me())
  const { kind } = lockOf(others)
  if (kind !== 'e2e') return kind === 'agent' ? READ_BELFRY : READ_UNKNOWN
  return only(others.length === 0 ? 'you' : others.length === 1 ? `${first(others[0])} and you` : `the ${all.size} people here`)
}
/** an end-to-end conversation between people (a DM, a group DM, my notes) */
export const readByConv = (conv: Conv) => readByPeople(peers(conv))
/** a private group (a pod, an application's thread): its members */
export const readByGroup = (id: string) => readByPeople(group(id)?.members ?? [])
