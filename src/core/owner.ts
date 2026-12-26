// Whose this database is (26 Dec). Until today two people could write to one database (two tabs on the start screen, or a tab left open
// after a sign-out). From now on it says whose it is; at the first start with this rule a database that holds somebody else's things is
// cleaned (belfry-encryption's rules): everything goes but the session, which has the device's own key in one piece with it, and what this
// account itself wrote and still has to send; and all is read from the relays again, from the beginning: the keys come back from the
// envelopes and packs made for this device.
import { keysOf } from './scope'
import { STORES } from './accounts'
import { db, type OutboxItem } from './db'
import { notice } from './notice'

const OWNER = 'owner'
const KEEP = new Set(['session', OWNER])
type Rec = Record<string, unknown>
/** a message written here and not out yet (dm.ts) */
interface Held { rumor: { id: string; pubkey: string }; to: string[]; self: boolean; conv: string; afterRead?: boolean; enc?: string; failed?: string; upload?: Blob }

/** Signs that somebody else wrote here too: only what the app keeps or reads for its own account alone. (Not the addressee of a private
 *  message: a copy of what I sent, if the app ever kept one, would look the same in every healthy browser.) */
function foreign(me: string, kv: Map<string, unknown>, events: { kind: number; pubkey: string; tags: string[][] }[], local: string[]): string {
  const owner = kv.get(OWNER)
  if (typeof owner === 'string' && owner !== me) return 'owner'
  for (const k of (kv.get('enc-keys') as Rec[] | undefined) ?? []) if (!k.group && Array.isArray(k.people) && !k.people.includes(me)) return 'a key of a conversation without me'
  for (const c of (kv.get('enc-convs') as [string, number][] | undefined) ?? []) if (typeof c?.[0] === 'string' && !c[0].startsWith('g:') && /^[0-9a-f]{64}(,|$)/.test(c[0]) && !c[0].split(',').includes(me)) return 'a conversation without me'
  for (const e of events) {
    if (e.kind === 30078 && /^belfry:(read|settings)$/.test(e.tags.find((t) => t[0] === 'd')?.[1] ?? '') && e.pubkey !== me) return 'read marks of somebody else'
  }
  for (const k of local) { const pk = /^(?:belfry:seen-in:|belfry-role:|belfry-notes-shown:|belfry-note-draft:|belfry-invited-seen:)([0-9a-f]{64})/.exec(k)?.[1]; if (pk && pk !== me) return 'local keys of somebody else' }
  return ''
}

/** copies, keys, receipts: made again, or of no use later */
export const PRIVATE = new Set([1059, 8571, 8572, 8573, 8574, 8575, 8576, 28572, 38576])
/** Of what waits in a database, what ME can still send, whatever device had sealed it (KV: its values by name). */
export function heldAgain(kv: Map<string, unknown>, waiting: OutboxItem[], me: string): { held: Map<string, Held>; keep: OutboxItem[]; lost: number } {
  // What this account still has to send. A private message on its way is kept with its sealed copies as it was written (dm-encout:, dm-held:),
  // its author in it: it becomes a held message again, sealed anew with today's date and a good key (dm.ts), whatever became of its copies;
  // who got it already knows it by its id. A plain item counts when this account signed it. Nothing sealed goes as it is, no pack ever.
  const held = new Map<string, Held>()
  for (const [k, v] of kv) {
    const h = v as Partial<Held> | undefined
    if (!/^dm-(encout|held):/.test(k) || h?.rumor?.pubkey !== me || typeof h.rumor.id !== 'string' || !Array.isArray(h.to) || typeof h.conv !== 'string') continue
    held.set(h.rumor.id, { rumor: h.rumor, to: h.to, self: h.self !== false, conv: h.conv, afterRead: true, enc: h.enc ?? 'It is encrypted again before it goes.', ...(h.upload ? { upload: h.upload } : {}), ...(h.failed ? { failed: h.failed } : {}) })
  }
  const keep = waiting.filter((o) => o.by ? o.by === me : o.signedOnce?.pubkey === me).map((o) => ({ ...o, by: me }))
  const lost = waiting.filter((o) => !o.by && o.signedOnce?.pubkey !== me && !o.signed && !PRIVATE.has(o.kind)).length
    + [...kv.keys()].filter((n) => /^dm-out:/.test(String(n)) && !held.has(String(n).slice(7))).length // (the oldest way of sending: who it was for isn't kept with it)
  return { held, keep, lost }
}

/** Before anything of the database is read into the app. ME is who signs here. True: it was cleaned. */
export async function claimDatabase(me: string): Promise<boolean> {
  const d = await db()
  const [names, vals, events, waiting] = await Promise.all([d.getAllKeys('kv'), d.getAll('kv'), d.getAll('events'), d.getAll('outbox')])
  const kv = new Map(names.map((n, i) => [String(n), vals[i]]))
  const local = (() => { try { return keysOf(localStorage) } catch { return [] } })()
  const why = foreign(me, kv, events, local)
  if (!why) {
    if (kv.get(OWNER) === me) return false
    // one person's all along: what waits is theirs
    const tx = d.transaction(['kv', 'outbox'], 'readwrite')
    for (const o of waiting) if (!o.by) void tx.objectStore('outbox').put({ ...o, by: me })
    void tx.objectStore('kv').put(me, OWNER)
    await tx.done
    return false
  }
  const { held, keep, lost } = heldAgain(kv, waiting, me)
  const shown = ((kv.get('dm-items') as { rid: string; mine?: boolean; from?: string }[] | undefined) ?? []).filter((m) => m && held.has(m.rid) && m.from === me).map((m) => ({ ...m, pending: true }))
  const blobs = new Map<string, Blob>()
  for (const o of keep) for (const key of [o.upload?.blobKey, ...o.attachments.map((a) => a.blobKey)]) if (key) { const b = await d.get('blobs', key); if (b) blobs.set(key, b) }
  // in one step: nothing half cleaned if the page goes
  const tx = d.transaction([...STORES], 'readwrite')
  for (const s of STORES) if (s !== 'kv') void tx.objectStore(s).clear()
  for (const n of names) if (!KEEP.has(String(n))) void tx.objectStore('kv').delete(n)
  for (const o of keep) void tx.objectStore('outbox').put(o)
  for (const [k, b] of blobs) void tx.objectStore('blobs').put(b, k)
  for (const [rid, h] of held) void tx.objectStore('kv').put(h, 'dm-held:' + rid)
  if (shown.length) void tx.objectStore('kv').put(shown, 'dm-items')
  void tx.objectStore('kv').put(me, OWNER)
  void tx.objectStore('kv').put(me, 'pubkey') // (the app opens without a connection by it)
  await tx.done
  if (lost) notice(`${lost === 1 ? '1 waiting message' : `${lost} waiting messages`} could not be kept: two people had used this browser at the same time, and it isn’t known whose ${lost === 1 ? 'it was' : 'they were'}. If you wrote ${lost === 1 ? 'it' : 'them'}, please send ${lost === 1 ? 'it' : 'them'} again.`)
  try { for (const k of local) if (/^(osv-draft:|belfry-note-draft:|belfry:seen-in:|belfry-role:|belfry-notes-shown:|belfry-invited-seen|belfry-recent|belfry-send-trace|belfry-manual-tries|belfry-emoji-usage|belfry-event-|belfry-mail-from)/.test(k)) localStorage.removeItem(k) } catch { /* private mode */ }
  return true
}
