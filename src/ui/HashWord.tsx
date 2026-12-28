// A #hashtag is a link to its channel, wherever it is written (Xavier, 28 Dec): messages, comments, descriptions, private
// conversations. The channel is one of the community the text is in. No channel of that name (or none I can open): plain words
// here; in a channel's own messages Topics.tsx still shows the messages with that hashtag.
import type { ReactNode } from 'react'
import { channelOfHashtag, HASHTAG } from '../core/model'
import { resolveRef } from '../core/refs'
import { useVersion } from '../core/store'
import { me } from '../core/sync'
import { go } from './common'

/** Where #NAME leads: the channel's id and route, or null. */
export function hashtagRoute(name: string): { id: string; route: string } | null {
  const g = channelOfHashtag(name, me())
  const x = g && resolveRef({ type: 'group', id: g.id }, me())
  return g && x?.state === 'ok' && x.route ? { id: g.id, route: x.route } : null
}

export function HashWord({ name }: { name: string }) {
  useVersion()
  const to = hashtagRoute(name)
  if (!to) return <>#{name}</>
  return <button type="button" className="hashtag" onClick={(e) => { e.stopPropagation(); go(to.route) }}>#{name}</button>
}

/** TEXT with its #hashtags as links. */
export function tagged(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0, n = 0
  for (const m of text.matchAll(HASHTAG)) {
    const at = m.index! + m[1].length
    if (at > last) out.push(text.slice(last, at))
    out.push(<HashWord key={`${key}-h${n++}`} name={m[2]} />)
    last = at + 1 + m[2].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
