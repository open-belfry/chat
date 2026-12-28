// A town's messages stood on show (core/onshow.ts, docs/panes.md rule 11): each of its channels is read up to the newest one seen, never past
// one that names me and wasn't. The same for the town square and for Town of all communities (src/multi/frame.ts).
import type { OnShow, Said } from '../core/onshow'
import { markRead, readUpTo } from '../core/readstate'
import { tag } from '../core/store'
import { isNew, mentions } from './Mentions'

export function readTown(s: OnShow, feed: Said[]) {
  const named = mentions(99).filter((e) => e.kind === 9 && isNew(e)).map((e) => ({ id: e.id, channel: tag(e, 'h') ?? '', at: e.created_at }))
  for (const [g, at] of s.marks(feed, named, () => true, (g) => readUpTo('c', g))) markRead('c', g, at)
}
