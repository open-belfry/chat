// The short name of somebody in a sentence: "Only Lina and you can read this", "Ben's profile". An agent keeps its whole name,
// and so does anybody whose first word is "Belfry" or the community's own name: "Only Belfry and you can read this" said the
// belfry could (the lead, 25 Dec, on "Belfry Lead").
import { displayName, looksLikeAgent, realName } from '../core/model'
import { isAgent } from '../core/invite'
import { communityNow } from './community'

/** NAME cut to its first word, unless that word alone would say something else. */
export function firstWord(name: string): string {
  const w = name.trim().split(/\s+/)[0] ?? '', l = w.toLowerCase()
  return !w || l === 'belfry' || l === communityNow().trim().toLowerCase() ? name.trim() : w
}
/** PK's; mine is "You" where displayName says so (REAL: my own name instead). */
export function firstName(pk: string, real = false): string {
  const name = (real && realName(pk)) || displayName(pk)
  return isAgent(pk) || looksLikeAgent(pk) ? name : firstWord(name)
}
