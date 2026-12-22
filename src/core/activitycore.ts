// The rules of activity lines, nothing else (no store): which to-do events get a line, the words, the
// runs. The one rule of the three apps: SPEC §19.71 of open-belfry/ios and vectors/activity.json
// (copied byte for byte; activityvec.cjs runs it).

/** A gave line's `to` when the to-do went to everybody (CH-118: assign with ["each","1"] and no p). */
export const TO_EVERYBODY = '*'

export type ActVerb = 'made' | 'took' | 'gave' | 'done' | 'going' | 'maybe' | 'voted'

/** A to-do event's line, or null: made (2100), took (claim), gave (assign with a p, or with EACH ["each","1"]
 *  and no p: given to everybody, the lead 2026-12-22), done; never unassign, working, undone, reopen, edit,
 *  delete, 2103. */
export function todoVerb(kind: number, action?: string | null, p?: string | null, each?: boolean): ActVerb | null {
  if (kind === 2100) return 'made'
  if (kind !== 2101) return null
  if (action === 'claim') return 'took'
  if (action === 'assign') return p || each ? 'gave' : null
  if (action === 'done') return 'done'
  return null
}

/** The words of a line around its title: [before, after] ("made a to-do: ", ""). TO: whom it was given to (a name). */
export function lineParts(verb: ActVerb, to?: string): [string, string] {
  switch (verb) {
    case 'made': return ['made a to-do: ', '']
    case 'took': return ['took ', '']
    case 'gave': return ['gave ', ` to ${to ?? ''}`]
    case 'done': return ['marked ', ' done']
    case 'going': return ['is going: ', '']
    case 'maybe': return ['might go: ', '']
    case 'voted': return ['voted: ', '']
  }
}
export const lineText = (who: string, verb: ActVerb, title: string, to?: string) => { const [a, b] = lineParts(verb, to); return `${who} ${a}${title}${b}` }

/** A folded run's words after the name: [before, bold, after] ("made ", "27 to-dos", ""). */
export function runParts(verb: ActVerb | null, n: number): [string, string, string] {
  switch (verb) {
    case null: return ['', `${n} people`, ' joined']
    case 'made': return ['made ', `${n} to-dos`, '']
    case 'took': return ['took ', `${n} to-dos`, '']
    case 'gave': return ['gave ', `${n} to-dos`, ' to others']
    case 'done': return ['marked ', `${n} to-dos done`, '']
    case 'going': return ['is going to ', `${n} events`, '']
    case 'maybe': return ['might go to ', `${n} events`, '']
    case 'voted': return ['voted on ', `${n} proposals`, '']
  }
}
export const runText = (who: string, verb: ActVerb | null, n: number) => { const [a, b, c] = runParts(verb, n); return verb ? `${who} ${a}${b}${c}` : `${a}${b}${c}` }

/** A reaction's k for a line of VERB. */
export const reactionKind = (verb: ActVerb) => (verb === 'made' ? 2100 : verb === 'going' || verb === 'maybe' ? 31925 : verb === 'voted' ? 1018 : 2101)

export const RUN_MIN = 4
export const JOIN_KEY = 'join'
/** What folds with what: one author and verb; every join together (JOIN_KEY). */
export const lineKey = (who: string, verb: ActVerb) => `${who}:${verb}`

/** Runs of a feed: KEYS[i] is the item's run key (undefined: never folds and ends a run: a message);
 *  DAY[i] its day (a new day ends a run). [start, end) of each run of at least MIN. */
export function runsOf(keys: (string | undefined)[], day: string[], min = RUN_MIN): [number, number][] {
  const out: [number, number][] = []
  let i = 0
  while (i < keys.length) {
    const k = keys[i]
    if (!k) { i++; continue }
    let j = i + 1
    while (j < keys.length && keys[j] === k && day[j] === day[i]) j++
    if (j - i >= min) out.push([i, j])
    i = j
  }
  return out
}
