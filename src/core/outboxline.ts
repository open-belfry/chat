// In which order a direct message's copies leave the outbox (vectors/outbox.json "copies"; one rule for the three apps, the lead, 28 Dec).
// NIP-17: a message is one wrapped copy (1059) for each person and one for me, each with a random date of the last two days.
import type { OutboxItem } from './db'

type Item = Pick<OutboxItem, 'localId' | 'kind' | 'created_at' | 'tags' | 'queuedAt' | 'seq' | 'dm' | 'upload'>
const wrapped = (o: Pick<Item, 'kind'>) => o.kind === 1059 || o.kind === 21059
const pOf = (o: { tags: string[][] }) => o.tags.find((t) => t[0] === 'p')?.[1]

/** Where an item stands in line: a wrapped copy by when it was queued, never by its own date (one stored without that time, by an older
 *  build, by its date: it is before the new ones); everything else by its date. The same moment: by seq. */
export const goesAt = (o: Item) => (wrapped(o) && o.queuedAt ? Math.floor(o.queuedAt / 1000) : o.created_at)
export const byLine = (a: Item, b: Item) => goesAt(a) - goesAt(b) || (a.seq ?? 0) - (b.seq ?? 0)

/** The copies of one message as they are queued: the other people's, then MINE. */
export const ownLast = <T extends { tags: string[][] }>(copies: T[], mine: string): T[] => [...copies.filter((c) => pOf(c) !== mine), ...copies.filter((c) => pOf(c) === mine)]

/** One pass over a queue: a copy the relay refuses for now holds only the later copies for the same person. No answer, or no connection,
 *  concerns them all. No copy goes before its message's file is uploaded, whichever copy the file is with. */
export function copyLine() {
  const held = new Set<string>()
  const to = (o: Item) => (o.kind === 1059 && o.dm ? pOf(o) : undefined)
  return {
    waits: (o: Item, all: Item[]) => !!to(o) && (held.has(to(o)!) || all.some((x) => x.dm === o.dm && x.localId !== o.localId && !!x.upload && !x.upload.done)),
    /** O was tried and stays: do the others go on? */
    goOn: (o: Item, error = '') => { const p = to(o); if (!p || !/^rate-limited:/.test(error)) return false; held.add(p); return true },
  }
}
