// Claims only the belfry can check, sent from the outbox so the edit around them is never lost
// offline (UI-73; the lead 2026-12-05, from the web's audit): a new username, an event's new address.
// The rest of the edit is saved at once; the claim waits in its own lane and goes when it can.
// The username (UI-74, UI-80, UI-82; boards local/pattern, local/username-*): the new value shows in
// place with its mark (none when the belfry answers inside 2 s online); a refusal is kept (the line
// under the field, a red ! on my picture) until I discard it or ask for another name. An event's
// address: a refusal is still a notice.
import { BELFRY, getBackend } from '../config'
import { notice } from './notice'
import { saveNip05 } from './people'
import { kvGet, kvSet } from './db'
import { dropOutbox, outboxItems, touch } from './store'
import { apiAnswer, enqueueApi, isLocalOnly, me, onOutbox, sendStep } from './sync'

/** A local outbox kind: never published, never shown (only its call to the belfry goes). */
const CALL_KIND = -1

async function queue(key: string, path: string, body: unknown, more: { method?: 'POST' | 'PUT'; retry?: string[]; said?: Record<string, string>; done?: string[] }) {
  for (const o of outboxItems()) if (o.http?.key === key) await dropOutbox(o.localId) // a newer value replaces the one waiting
  await enqueueApi('main', { kind: CALL_KIND, tags: [] }, path, body, { queue: key, key, setsState: true, ...more })
}

/** Ask for USERNAME as my address here; when the belfry gives it, my profile says it (nip05). */
export const queueUsername = async (username: string) => { await setRefused(undefined); return queue('username', '/username', { username }, {
  said: {
    taken: 'That username is taken.',
    invalid: 'A username is 1 to 30 lowercase letters, digits, dots, dashes or underscores.',
    not_member: 'Only members have an address here.',
    own_key: 'You hold your own key: set your address in your own profile.',
  },
}) }
/** The username waiting to be confirmed, if any. */
export const usernameWaiting = (): string | undefined => {
  const b = outboxItems().find((o) => o.http?.key === 'username')?.http?.body as { username?: string } | undefined
  return b?.username
}
/** The outbox item of the username waiting, if any (its mark and details). */
export const usernameItem = () => outboxItems().find((o) => o.http?.key === 'username')

/** A username the belfry refused, kept until discarded or replaced (UI-74: "only an error takes space"). */
export interface Refused { username: string; why: string; at: number }
let refused: Refused | undefined
let refusedOwner = ''
const KV_REFUSED = 'username-refused'
async function setRefused(r: Refused | undefined) { refused = r; refusedOwner = me(); touch(); await kvSet(KV_REFUSED, r ?? null).catch(() => {}) }
/** The refused username of this account, if any (loaded once per account). */
export function usernameRefused(): Refused | undefined {
  if (refusedOwner !== me()) { refusedOwner = me(); refused = undefined; void kvGet<Refused | null>(KV_REFUSED).then((r) => { if (r && refusedOwner === me()) { refused = r; touch() } }).catch(() => {}) }
  return refused
}
/** Discard: the refused name goes; the old one stays (it never left). */
export const discardRefused = () => setRefused(undefined)

/** UI-80: the waiting username's mark: none while online and under 2 s (and an answer then simply
 *  replaces the value); the clock while it hasn't gone (offline, or waiting to try again); one tick
 *  while the belfry has it and hasn't answered; ! when refused. */
export const MARK_AFTER_MS = 2000
export function usernameMark(now = Date.now()): 'clock' | 'one' | 'failed' | undefined {
  const o = usernameItem()
  if (!o) return usernameRefused() ? 'failed' : undefined
  const offline = typeof navigator !== 'undefined' && !navigator.onLine
  if (!offline && now - (o.queuedAt ?? o.created_at * 1000) < MARK_AFTER_MS) return undefined
  return !offline && sendStep(o.localId) ? 'one' : 'clock'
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
    if (refused) void setRefused(undefined)
    // only a 2xx answer (first or replayed) gives the name, and the belfry itself writes it into my
    // kind 0 on POST /username: that event comes back from the relay; never a nip05 from a guess
    // (the lead, 2026-12-05). Demo: no belfry, so the device does what it would.
    const d = apiAnswer(item.localId)
    if (isLocalOnly() && typeof d?.nip05 === 'string') void saveNip05(d.nip05)
  }, (item) => {
    const key = item.http?.key
    if (!key || !(key === 'username' || key.startsWith('slug:'))) return
    const why = (item.error ?? '').replace(/^error:\s*/, '')
    if (key === 'username') {
      const u = (item.http?.body as { username?: string } | undefined)?.username ?? ''
      void setRefused({ username: u, why: why || 'The belfry refused it.', at: Date.now() })
    } else notice(`${WHAT[key.split(':')[0]]}: ${why || 'try again.'}`)
    void dropOutbox(item.localId)
  })
}
listenLocalCalls()

// demo only (tests)
if (typeof window !== 'undefined' && getBackend() === 'demo')
  (window as unknown as { __localcalls: object }).__localcalls = { queueSlug, queueUsername, saveNip05, domain: BELFRY.domain, waiting: usernameWaiting, refused: usernameRefused, mark: usernameMark }
