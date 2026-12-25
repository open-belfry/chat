// Notes (CH-93, server docs/notes.md): what the chat reads and writes. The rules themselves are
// in notescore.ts (vectors/notes.json).
import { nip19 } from 'nostr-tools'
import { BELFRY, OWN, PRIMARY, isOwnDomain } from '../config'
import { all, dropOutbox, tag, touch, type Ev } from './store'
import { enqueue, isLocalOnly, me, queryComplete } from './sync'
import { PIN_NS, group, hashtags, privateNow, profiles, threadReplies, type Group } from './model'
import { mentionTags } from './actions'
import { deleteInChannel } from './moderation'
import { wellKnown } from './wellknown'
import { addressesFor, freeSlug, noteAddr, resolveNotes, MAX_SUMMARY, type Audience, type Note } from './notescore'

export type { Note } from './notescore'
export { noteLead, readMinutes, slugOf, MAX_TITLE, MAX_BODY } from './notescore'

let cache: { list: Ev[]; notes: Map<string, Note>; deleted: Map<string, number> } | undefined
function index() {
  const list = all(me())
  if (cache?.list !== list) cache = { list, ...resolveNotes(list) }
  return cache
}

/** The notes of GROUP, oldest first by published_at. */
export const notesIn = (groupId: string): Note[] => [...index().notes.values()].filter((n) => n.h === groupId).sort((a, b) => a.published - b.published || (a.addr < b.addr ? -1 : 1))
export const noteByAddr = (addr: string): Note | undefined => index().notes.get(addr)
export const noteOf = (author: string, d: string) => noteByAddr(noteAddr(author, d))
/** a note's address deleted (a link to it: "not here any more") */
export const noteDeleted = (addr: string) => index().deleted.has(addr)

export type { Audience } from './notescore'
/** CH-93: who may read a note of G (notescore.Audience). */
export function audienceOf(g: Group | undefined): Audience {
  if (!g) return 'open'
  if (g.isEvent) return 'event'
  if (privateNow(g.id) || (g.isPod && g.closed && g.inviteOnly)) return 'private'
  return g.closed ? 'closed' : 'open'
}

// ---- usernames: from the nip05, when it is at a domain of this belfry and nostr.json gives the same key back

const named = new Map<string, string | null>() // pubkey → username (null: none)
const asking = new Set<string>()
const byName = new Map<string, string | null>() // username → pubkey

async function lookup(name: string): Promise<string | null> {
  if (byName.has(name)) return byName.get(name)!
  try {
    const r = await wellKnown(BELFRY.domain, 'nostr.json', `?name=${encodeURIComponent(name)}`)
    const j = (await r.json()) as { names?: Record<string, string> }
    const pk = j?.names?.[name]
    const v = typeof pk === 'string' && /^[0-9a-f]{64}$/.test(pk) ? pk : null
    byName.set(name, v)
    return v
  } catch { return null } // not remembered: asked again later
}

/** The username of PUBKEY at this belfry, or undefined while unknown / when it has none. Mine: from my account. */
export function usernameOf(pubkey: string): string | undefined {
  if (pubkey === me()) { const n = myUsername(); if (n) return n }
  if (named.has(pubkey)) return named.get(pubkey) ?? undefined
  const nip05 = profiles().get(pubkey)?.nip05 ?? ''
  const m = /^([a-z0-9._-]{1,64})@([a-z0-9.-]+)$/i.exec(nip05.trim())
  if (!m || !isOwnDomain(m[2])) { named.set(pubkey, null); return undefined }
  const name = m[1].toLowerCase()
  if (isLocalOnly()) { named.set(pubkey, name); return name }
  if (!asking.has(pubkey)) {
    asking.add(pubkey)
    void lookup(name).then((pk) => { asking.delete(pubkey); named.set(pubkey, pk === pubkey ? name : null); touch() })
  }
  return undefined
}

function myUsername(): string | undefined {
  const n = profiles().get(me())?.nip05 ?? ''
  const m = /^([a-z0-9._-]{1,64})@([a-z0-9.-]+)$/i.exec(n.trim())
  return m && OWN.includes(m[2].toLowerCase()) ? m[1].toLowerCase() : undefined
}

/** A link's author: an npub, or a username resolved through nostr.json (undefined while asked, null: nobody). */
export function authorFromLink(who: string): string | null | undefined {
  if (who.startsWith('npub1')) { try { const d = nip19.decode(who); return d.type === 'npub' ? d.data : null } catch { return null } }
  const name = who.toLowerCase()
  for (const [pk, n] of named) if (n === name) return pk
  if (pubkeyNamed(name)) return pubkeyNamed(name)
  if (byName.has(name)) return byName.get(name)
  if (isLocalOnly()) return null
  void lookup(name).then((pk) => { if (pk) named.set(pk, name); touch() })
  return undefined
}
const pubkeyNamed = (name: string) => { for (const [pk, p] of profiles()) if (isLocalOnly() && p.nip05?.toLowerCase().startsWith(name + '@')) return pk; return undefined }

/** Where a note's web pages are (docs/notes.md "On the web"): members (open channels, and public ones of a
 *  closed group), public (only with ["public"]); none without a username or in a private / event group. */
export const webAddresses = (n: Pick<Note, 'author' | 'd' | 'h' | 'public'>, username = usernameOf(n.author)) =>
  addressesFor(audienceOf(group(n.h)), username, n.d, n.public, PRIMARY)

/** The chat's link to a note: #/c/<channel>/note/<username or npub>/<d>. */
export const noteHash = (n: Pick<Note, 'author' | 'd' | 'h'>) => `c/${encodeURIComponent(n.h)}/note/${usernameOf(n.author) ?? nip19.npubEncode(n.author)}/${n.d}`

// ---- writing ------------------------------------------------------------------------

export interface NoteDraft { title: string; body: string; summary?: string; public: boolean; files?: File[] }

const SLUG_KEY = 'belfry-note-slugs:' // + my key: the slugs this device gave (a note still in the outbox)

/** Every d of my 30023s: here, on both relays, and the ones this device gave. SURE: the groups relay, where notes live, really answered. */
async function takenSlugs(): Promise<{ taken: Set<string>; sure: boolean }> {
  const mine = me()
  const out = new Set<string>()
  for (const e of all(mine)) if (e.kind === 30023 && e.pubkey === mine) { const d = tag(e, 'd'); if (d) out.add(d) }
  for (const a of index().deleted.keys()) { const [, pk, d] = a.split(':'); if (pk === mine && d) out.add(d) }
  try { for (const d of JSON.parse(localStorage.getItem(SLUG_KEY + mine) ?? '[]') as string[]) out.add(d) } catch { /* none */ }
  let sure = true
  if (!isLocalOnly()) {
    const got = await Promise.all((['groups', 'main'] as const).map((t) => queryComplete(t, [{ kinds: [30023], authors: [mine], limit: 1000 }], 6000, false, true).catch(() => null)))
    sure = got[0] !== null
    for (const l of got) for (const e of l ?? []) { const d = tag(e, 'd'); if (d) out.add(d) }
  }
  return { taken: out, sure }
}
function keepSlug(d: string) {
  try { const k = SLUG_KEY + me(); const l = JSON.parse(localStorage.getItem(k) ?? '[]') as string[]; localStorage.setItem(k, JSON.stringify([...l, d].slice(-500))) } catch { /* private mode */ }
}

const noteTags = (d: string, groupId: string, n: NoteDraft, published: number, carried: string[][] = []) => {
  const pub = n.public && audienceOf(group(groupId)) !== 'private' && audienceOf(group(groupId)) !== 'event'
  const summary = (n.summary ?? '').trim().slice(0, MAX_SUMMARY)
  return [
    ['d', d], ['h', groupId], ['note', '1'], ['title', n.title.trim()], ['published_at', String(published)],
    ...(summary ? [['summary', summary]] : []), ...(pub ? [['public']] : []),
    ...carried, ...mentionTags(n.body, [me()]),
  ]
}

/** Publish a new note in GROUP; it shows at once and goes through the outbox. Its pictures are
 *  N.files, written "](att:<i>)" in the body (sync.ts puts each address there). Returns its d. */
export async function publishNote(groupId: string, n: NoteDraft): Promise<string> {
  // no answer isn't "free": a note with the address of an older one of mine would replace it. Then the address gets a tail of its own
  const { taken, sure } = await takenSlugs()
  const d = freeSlug(sure ? n.title : `${n.title.slice(0, 50)} ${Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, '0')}`, taken)
  keepSlug(d)
  const now = Math.floor(Date.now() / 1000)
  await enqueue('groups', { kind: 30023, content: n.body, tags: noteTags(d, groupId, n, now) }, n.files ?? [])
  return d
}

/** A new copy of NOTE (the author only): same d, h and published_at, created_at after the last copy.
 *  The pictures still in the body keep their imeta (a private group's carry what opens them). */
export async function editNote(note: Note, n: NoteDraft) {
  const carried = note.ev.tags.filter((t) => t[0] === 'imeta' && t.some((p) => p.startsWith('url ') && n.body.includes(p.slice(4))))
  const after = Math.max(...note.copies.map((c) => c.created_at)) + 1
  await enqueue('groups', { kind: 30023, content: n.body, tags: noteTags(note.d, note.h, n, note.published, carried), created_at: after }, n.files ?? [])
}

/** The author's delete (kind 5 with the address), or a steward's through the belfry (its copies and replies). */
export async function deleteNote(note: Note) {
  if (note.author === me()) return void await enqueue('groups', { kind: 5, tags: [['h', note.h], ['a', note.addr], ['k', '30023']] })
  // In an open group the server finds the replies itself by #A (thread: true); a private group's replies are
  // sealed, so the web names them (belfry, 2026-12-22).
  const sealed = privateNow(note.h)
  const also = [...note.copies.map((c) => c.id).filter((id) => id !== note.ev.id), ...(sealed ? threadReplies(note.h, note.addr).map((r) => r.ev.id) : [])].filter((id) => !id.startsWith('local-'))
  await deleteInChannel(note.h, note.ev.id, also, !sealed)
}

/** Pin or unpin NOTE in its channel: the existing label, keyed by the note's `a` (and its newest id). */
export const pinNote = (note: Note, on: boolean) =>
  enqueue('groups', { kind: 1985, tags: [['h', note.h], ['L', PIN_NS], ['l', on ? 'pinned' : 'unpinned', PIN_NS], ['a', note.addr], ['e', note.ev.id]] })

/** A reaction to NOTE: a = the note, e = the copy seen (docs/notes.md). */
export const reactNoteTags = (note: Note) => [['h', note.h], ['a', note.addr], ['e', note.ev.id], ['p', note.author], ['k', '30023']]

/** A reply in NOTE's thread (NIP-22, kind 1111). */
export const replyNoteTags = (note: Note) => [['h', note.h], ['A', note.addr], ['K', '30023'], ['P', note.author], ['a', note.addr], ['k', '30023'], ['p', note.author]]

// ---- drafts: on this device until published or discarded ---------------------------

export interface StoredDraft { title: string; body: string; public: boolean; at: number }
const DRAFT_KEY = (groupId: string) => `belfry-note-draft:${me()}:${groupId}`
export function noteDraft(groupId: string): StoredDraft | null {
  try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY(groupId)) ?? 'null') as StoredDraft | null; return d && (d.title || d.body) ? d : null } catch { return null }
}
export function saveNoteDraft(groupId: string, d: StoredDraft | null) {
  try { if (d && (d.title.trim() || d.body.trim())) localStorage.setItem(DRAFT_KEY(groupId), JSON.stringify(d)); else localStorage.removeItem(DRAFT_KEY(groupId)) } catch { /* private mode */ }
  touch()
}

/** React to NOTE with EMOJI, or take MINE back (react() in actions.ts, for a note: a, e, p, k, h). */
export async function reactNote(note: Note, emoji: string, mine?: { id: string; pending?: unknown }) {
  if (mine) {
    if (mine.pending) return dropOutbox(mine.id)
    return enqueue('groups', { kind: 5, tags: [['h', note.h], ['e', mine.id], ['k', '7']] })
  }
  return enqueue('groups', { kind: 7, content: emoji, tags: reactNoteTags(note) })
}

/** A reply in NOTE's thread. */
export const postNoteReply = (note: Note, text: string, files: File[]) =>
  enqueue('groups', { kind: 1111, content: text, tags: [...replyNoteTags(note), ...hashtags(text).map((t) => ['t', t]), ...mentionTags(text, [note.author])] }, files)
