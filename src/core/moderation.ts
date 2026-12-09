// Deleting in a channel through the belfry (MSG-24, server docs/moderation.md): POST
// /api/v1/message-delete, NIP-98 by my account key. The belfry checks who asks (the author, the
// channel's stewards, the belfry's admins) and publishes the kind 9005 as the groups key.
// Used for CH-96: a steward deletes an e-mail thread from an unverified sender.
//   {channel, id, thread?, also?} → 200 {deleted, ids, remaining?, more?} | {already: true}
// Errors are shown in fixed words by code, never the server's text.
import { finalizeEvent } from 'nostr-tools'
import { hexToBytes } from '@noble/hashes/utils'
import { BELFRY } from '../config'
import { DEMO_GROUPS } from './dm'
import { addEvents } from './store'
import { isLocalOnly, me, signedFetch } from './sync'

const WORDS: Record<string, string> = {
  not_allowed: 'Only the channel’s stewards and the belfry’s admins can delete this.',
  archived: 'This channel is archived.',
  not_found: 'This is not here any more.',
  too_many: 'Too many at once. Try again in a minute.',
  offline: 'You’re offline. Try again when you’re back online.',
  failed: 'That didn’t work. Try again in a moment.',
}
export class DeleteFailed extends Error { constructor(public code: string) { super(WORDS[code] ?? WORDS.failed) } }

/** Delete ID in CHANNEL for everyone, with its thread (replies, answers sent by e-mail) and ALSO
 *  (oldest first). `also` takes at most 100 ids: a longer list goes in calls before, newest first,
 *  ID itself in the last call. */
export async function deleteInChannel(channel: string, id: string, also: string[] = [], thread = true): Promise<void> {
  if (isLocalOnly()) {
    addEvents([finalizeEvent({ kind: 9005, created_at: Math.floor(Date.now() / 1000), content: '',
      tags: [['h', channel], ...[...also, id].map((x) => ['e', x]), ['by', me()], ...(thread ? [['thread', '1']] : [])] }, hexToBytes(DEMO_GROUPS))])
    return
  }
  if (!thread && !also.length) { await call({ channel, id, thread: false }); return } // one message (a steward's Delete on it)
  const rest = [...also].reverse()
  while (rest.length > 100) { const part = rest.splice(0, 101); await call({ channel, id: part[0], thread: true, also: part.slice(1) }) }
  await call({ channel, id, thread: true, ...(rest.length ? { also: rest } : {}) })
}

/** One call; again while the answer says "more" (already: true is done too). */
async function call(body: { channel: string; id: string; thread: boolean; also?: string[] }): Promise<void> {
  for (let i = 0; i < 10; i++) {
    let r: Response
    try { r = await signedFetch(`${BELFRY.api}/message-delete`, 'POST', body) } catch { throw new DeleteFailed('offline') }
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (!r.ok) throw new DeleteFailed(String(d.error ?? 'failed'))
    if (!d.more) return
  }
  throw new DeleteFailed('failed')
}
