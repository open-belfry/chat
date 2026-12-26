import { waitingItems } from './db'
import { convName, isHeld, thread, threads } from './dm'
import { group, hashName } from './model'
import { isUnsent, me } from './sync'

/** What is still to be sent, each in a few words: "to Lina Moreau", "in # general". */
export async function waits(): Promise<string[]> {
  const out = threads().flatMap((t) => thread(t.conv).filter((d) => d.mine && (d.pending || isHeld(d.rid))).map(() => 'to ' + (t.conv === 'n:' + me() ? 'yourself' : convName(t.conv))))
  const l = await waitingItems().catch(() => [])
  for (const o of l) if (isUnsent(o) && o.kind === 9) { const h = o.tags.find((x) => x[0] === 'h')?.[1] ?? ''; out.push('in ' + (group(h) ? hashName(group(h)!) : 'a channel')) }
  return out
}
