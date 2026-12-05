// Claims only the belfry can check, sent from the outbox so the edit around them is never lost
// offline (UI-73; the lead 2026-12-05, from the web's audit): a new username, an event's new address.
// The rest of the edit is saved at once; the claim waits in its own lane and goes when it can; a
// refusal comes back as a notice. The value shown as waiting (UI-74) comes with the Local first canvas.
import { BELFRY, getBackend } from '../config'
import { notice } from './notice'
import { saveNip05 } from './people'
import { dropOutbox, outboxItems } from './store'
import { apiAnswer, enqueueApi, isLocalOnly, onOutbox } from './sync'

/** A local outbox kind: never published, never shown (only its call to the belfry goes). */
const CALL_KIND = -1

async function queue(key: string, path: string, body: unknown, more: { method?: 'POST' | 'PUT'; retry?: string[]; said?: Record<string, string>; done?: string[] }) {
  for (const o of outboxItems()) if (o.http?.key === key) await dropOutbox(o.localId) // a newer value replaces the one waiting
  await enqueueApi('main', { kind: CALL_KIND, tags: [] }, path, body, { queue: key, key, setsState: true, ...more })
}

/** Ask for USERNAME as my address here; when the belfry gives it, my profile says it (nip05). */
export const queueUsername = (username: string) => queue('username', '/username', { username }, {
  said: {
    taken: 'That username is taken.',
    invalid: 'A username is 1 to 30 lowercase letters, digits, dots, dashes or underscores.',
    not_member: 'Only members have an address here.',
    own_key: 'You hold your own key: set your address in your own profile.',
  },
})
/** The username waiting to be confirmed, if any. */
export const usernameWaiting = (): string | undefined => {
  const b = outboxItems().find((o) => o.http?.key === 'username')?.http?.body as { username?: string } | undefined
  return b?.username
}

/** Event D's new address (its slug): the event may reach the belfry after this call (not_found:
 *  asked again later). */
export const queueSlug = (d: string, slug: string) => queue('slug:' + d, `/events/${d}/slug`, { slug }, {
  method: 'PUT', retry: ['not_found'],
  said: { taken: 'That address is taken by another event.', invalid: 'That address can’t be used.' },
})

const WHAT: Record<string, string> = { username: 'Your new username wasn’t saved', slug: 'The event’s new address wasn’t saved' }
let listening = false
export function listenLocalCalls() {
  if (listening || typeof window === 'undefined') return
  listening = true
  onOutbox((item) => {
    if (item.http?.key !== 'username') return
    // only a 2xx answer (first or replayed) gives the name, and the belfry itself writes it into my
    // kind 0 on POST /username: that event comes back from the relay; never a nip05 from a guess
    // (the lead, 2026-12-05). Demo: no belfry, so the device does what it would.
    const d = apiAnswer(item.localId)
    if (isLocalOnly() && typeof d?.nip05 === 'string') void saveNip05(d.nip05)
  }, (item) => {
    const key = item.http?.key
    if (!key || !(key === 'username' || key.startsWith('slug:'))) return
    const why = (item.error ?? '').replace(/^error:\s*/, '')
    notice(`${WHAT[key.split(':')[0]]}: ${why || 'try again.'}`)
    void dropOutbox(item.localId)
  })
}
listenLocalCalls()

// demo only (tests)
if (typeof window !== 'undefined' && getBackend() === 'demo')
  (window as unknown as { __localcalls: object }).__localcalls = { queueSlug, queueUsername, saveNip05, domain: BELFRY.domain, waiting: usernameWaiting }
