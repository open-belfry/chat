import { openDB, type IDBPDatabase } from 'idb'
import type { NostrEvent } from 'nostr-tools'
import { dbName, emptyDb, leave, notHere, stillHere, STORES, whenLeaving } from './accounts'

// Everything the app knows lives in IndexedDB first. The UI reads from memory
// (loaded from here at start), writes go here before they go anywhere else.

export type Target = 'groups' | 'main'

export interface Attachment {
  blobKey: string // key in the `blobs` store
  name: string
  mime: string
  size: number
  width?: number
  height?: number
}

/** One failed try of an outbox item: when (ms), how long, the steps (name, ms from the start), and its answer. */
export interface TryLog { at: number; ms: number; steps: [string, number][]; result: string }
export interface OutboxItem {
  localId: string
  target: Target
  kind: number
  content: string
  tags: string[][]
  created_at: number
  attachments: Attachment[]
  status: 'queued' | 'failed'
  error?: string
  tries: number
  /** Per-device order of creation (never the second): outboxItems sorts by created_at, then this;
   *  a retry keeps it. Older items may not have one. */
  seq?: number
  /** An event signed already (a gift wrap, by its one-time key): published as is. */
  signed?: NostrEvent
  /** A plain event signed on an earlier try: reused on retries (same id, no duplicate signing). */
  signedOnce?: NostrEvent
  /** Whose it is: the account that made it. Sending checks it against the key that signs (sync.ts send): never another's. */
  by?: string
  /** Its files uploaded on an earlier try: the content and tags they made (SEALED: encrypted first, a private
   *  group's), reused on retries so a retry never uploads or encrypts again and the message keeps its id. */
  made?: { content: string; tags: string[][]; sealed: boolean }
  /** The direct message or e-mail it carries (dm.ts), told when it is out. */
  dm?: string
  /** Not an event to publish but a call to the belfry's API (POST BELFRY.api + path, NIP-98
   *  signed when it is sent). Its kind and tags still show in the app while it waits (a 9002:
   *  the channel's new name at once); what the belfry publishes comes back from the relay. */
  http?: {
    path: string; body: unknown
    /** its own queue (a decision never waits behind the relay's writes) */
    queue?: string
    /** error codes that mean it is done already (someone decided first: 409 "decided") */
    done?: string[]
    /** what it decides (requests.ts: 'p:<id>', 'a:<id>', 'g:<9021 id>'): hides that row meanwhile */
    key?: string
    /** HTTP method (default POST) */
    method?: 'POST' | 'PUT'
    /** error codes that mean "not yet" (an event the belfry hasn't read yet: not_found): tried again */
    retry?: string[]
    /** docs/retries.md (SRV-69): one per item, the same on every try; the belfry answers a repeat
     *  with its first answer (writes only; never on a code step) */
    clientId?: string
    /** a set-to-a-state call (a name, an address, a group's settings): older than 24 h it is
     *  dropped, not sent (it would overwrite newer changes from another device; the lead 2026-12-05) */
    setsState?: boolean
    /** the sentence for each refusal code (else the generic one) */
    said?: Record<string, string>
  }
  /** When it was first saved (ms): the UI's "Still sending…" after 5 s, "Not sent yet" after 30 s. */
  queuedAt?: number
  /** The conversation a direct message belongs to: its order is kept within it (sync.ts). */
  conv?: string
  /** An encrypted file to upload before this item is published (a kind 15's ciphertext, in
   *  'blobs' under BLOBKEY): the upload is a step of the item; done once the storage took it. */
  upload?: { blobKey: string; size: number; done?: boolean }
  /** UI-66: when the current try window started (ms): queued, or Try again. Past TRY_MS without
   *  going out it reads "Not sent"; the outbox still tries quietly (at most once a minute). */
  triedAt?: number
  /** UI-66: the failed tries, newest last (at most 6): for Why? and Copy details (never the content). */
  log?: TryLog[]
}

type Schema = {
  events: { key: string; value: NostrEvent }
  outbox: { key: string; value: OutboxItem }
  blobs: { key: string; value: Blob }
  kv: { key: string; value: unknown }
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null

whenLeaving(() => { const was = dbp; dbp = null; void was?.then((d) => d.close(), () => {}) })

export function db(): Promise<IDBPDatabase<Schema>> {
  // signed out or changed, here or in another tab: nothing of the old account is read or written any more (accounts.ts)
  if (!stillHere()) return new Promise(() => {})
  if (!dbp) {
    dbp = openDB<Schema>(dbName(), 1, { // the live account's own database (accounts.ts)
      upgrade(d) {
        d.createObjectStore('events', { keyPath: 'id' })
        d.createObjectStore('outbox', { keyPath: 'localId' })
        d.createObjectStore('blobs')
        d.createObjectStore('kv')
      },
      // another page wants this database gone or newer: never in its way. Gone (the site's data cleared, an older version of the app
      // signing out in another tab): there is nothing to go on with here, the page starts again. (A page that signs out empties it first.)
      blocking(_now, next) {
        if (notHere()) return void stillHere()
        if (next === null) return leave()
        const was = dbp; dbp = null; void was?.then((d) => d.close(), () => {})
      },
      terminated() { dbp = null }, // the browser closed it (storage cleared, a crash of its process): opened anew at the next use
    })
    dbp.catch(() => { dbp = null })
  }
  return dbp
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined
}

export async function kvSet(key: string, value: unknown) {
  await (await db()).put('kv', value, key)
}

/** Every kv entry whose key starts with PREFIX (one entry per item: nothing a tab deleted comes back). */
export async function kvPrefix<T>(prefix: string): Promise<T[]> {
  const d = await db()
  const range = IDBKeyRange.bound(prefix, prefix + '\uffff')
  return (await d.getAll('kv', range)) as T[]
}

/** Remove every kv entry whose key starts with PREFIX. */
export async function kvDelPrefix(prefix: string) {
  await (await db()).delete('kv', IDBKeyRange.bound(prefix, prefix + '\uffff'))
}

export async function kvDel(key: string) {
  await (await db()).delete('kv', key)
}

/** Somebody signs in: this account's database is theirs, empty, with their session in it. One transaction: it checks, empties and stores,
 *  or does nothing. False: somebody's session is here already (another tab was first), and it stays untouched. */
export async function claimEmpty(session: unknown): Promise<boolean> {
  const tx = (await db()).transaction([...STORES], 'readwrite'), kv = tx.objectStore('kv')
  if (await kv.get('session') || await kv.get('closed')) { await tx.done; return false } // (closed: closed.ts opens it, or somebody else gets a slot of their own)
  for (const s of STORES) void tx.objectStore(s).clear()
  void kv.put(session, 'session')
  await tx.done
  return true
}

export async function wipe() {
  const d = await db()
  await Promise.all((['events', 'outbox', 'blobs', 'kv'] as const).map((s) => d.clear(s)))
}

/** What waits to be sent on this account, other tabs' too (this page's own list knows only what it queued itself). */
export async function waitingItems(): Promise<OutboxItem[]> { return (await db()).getAll('outbox') }

/** The live connection, to empty the database at the end of signing out, when db() gives none any more. */
export async function holdDb(): Promise<{ empty(): Promise<void> }> {
  const name = dbName()
  const d = await Promise.race([db(), new Promise<null>((r) => setTimeout(() => r(null), 2000))]).catch(() => null)
  return { empty: async () => {
    try { if (!d) throw new Error('closed'); await Promise.all(STORES.map((s) => d.clear(s))) } catch { await Promise.race([emptyDb(name), new Promise((r) => setTimeout(r, 3000))]).catch(() => {}) }
    try { d?.close() } catch { /* closed already */ }
  } }
}
