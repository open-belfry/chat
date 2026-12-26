import { kvPrefix, waitingItems } from './db'
import { convName, dmByRid } from './dm'
import { group, hashName } from './model'
import { isUnsent, me } from './sync'

/** What is still to be sent on this account, each in a few words: "to Lina Moreau", "in # general". From the disk, not from this page's
 *  memory: another tab may be the one that has it (the lead's try on votc, 26 Dec: "1 message" wasn't said). */
export async function waits(): Promise<string[]> {
  const convs = new Map<string, string>(), texts = new Set([14, 15, 1301])
  for (const pre of ['dm-held:', 'dm-encout:']) for (const h of await kvPrefix<{ rumor?: { id?: string; kind?: number }; conv?: string }>(pre).catch(() => [])) if (h?.rumor?.id && typeof h.conv === 'string' && texts.has(h.rumor.kind ?? 0)) convs.set(h.rumor.id, h.conv)
  const l = (await waitingItems().catch(() => [])).filter(isUnsent)
  for (const o of l) { const d = o.dm && !convs.has(o.dm) ? dmByRid(o.dm) : undefined; if (d && texts.has(d.kind)) convs.set(d.rid, d.conv) }
  const out = [...convs.values()].map((c) => 'to ' + (c === 'n:' + me() ? 'yourself' : convName(c)))
  for (const o of l) if (o.kind === 9) { const h = o.tags.find((x) => x[0] === 'h')?.[1] ?? ''; out.push('in ' + (group(h) ? hashName(group(h)!) : 'a channel')) }
  return out
}
