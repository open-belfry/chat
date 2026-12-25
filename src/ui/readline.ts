// UI-89 (Xavier, 17 Dec; canvas consolidate/g-lock-wording): ONE sentence says who can read a
// conversation, everywhere: next to the lock, as the lock sheet's title and as the first line of
// "Who can read this". "Only <who> can read this", or "Your belfry can read this" when it is not end
// to end (an agent the belfry runs, e-mail, Nostr). The details (devices, keys, who joins later) stay
// below it. No other wording for the same thing.
import { peers, type Conv } from '../core/dm'
import { group, looksLikeAgent } from '../core/model'
import { knowsAgentsRun, runByBelfry } from '../core/access'
import { isAgent } from '../core/invite'
import { me } from '../core/sync'
import { firstName } from './firstname'

export const READ_BELFRY = 'Your belfry can read this'
export const READ_MEMBERS = 'Only members can read this'
const only = (who: string) => `Only ${who} can read this`
const first = (k: string) => firstName(k, true)
/** Who of KEYS makes a conversation readable for the belfry: the agents it runs (it holds their device keys, MSG-110), whether
 *  or not they answer there. While the belfry hasn't said which it runs, any agent: never a promise nobody can check. */
export const throughBelfry = (keys: Iterable<string>): string[] => [...new Set(keys)].filter((k) => k !== me() && (runByBelfry(k) || (!knowsAgentsRun() && (isAgent(k) || looksLikeAgent(k)))))
export const convThrough = (conv: Conv) => throughBelfry(peers(conv))
export const groupThrough = (id: string) => throughBelfry(group(id)?.members ?? [])
/** the people of a conversation, me among them: "you", "Lina and you", "the 3 people here" */
export function readByPeople(keys: Iterable<string>): string {
  const all = new Set(keys); all.add(me())
  const others = [...all].filter((k) => k !== me())
  if (throughBelfry(others).length) return READ_BELFRY
  return only(others.length === 0 ? 'you' : others.length === 1 ? `${first(others[0])} and you` : `the ${all.size} people here`)
}
/** an end-to-end conversation between people (a DM, a group DM, my notes) */
export const readByConv = (conv: Conv) => readByPeople(peers(conv))
/** a private group (a pod, an application's thread): its members */
export const readByGroup = (id: string) => readByPeople(group(id)?.members ?? [])
