// Notes (CH-93, server docs/notes.md): a long-form Markdown post in a channel or group, NIP-23
// kind 30023 with ["note","1"]. The rules that decide what a note is, with no store and no
// imports, so vectors/notes.json runs against this file alone (tools/tests/notesvectors.mjs).

export interface NoteEv { id: string; pubkey: string; kind: number; created_at: number; tags: string[][]; content: string; /** still in the outbox (store.ts) */ pending?: unknown }

export interface Note {
  /** 30023:<author>:<d> */
  addr: string
  author: string
  d: string
  /** the newest copy (its id is what reactions' e, pins' e and a steward's delete name) */
  ev: NoteEv
  /** every live copy, oldest first */
  copies: NoteEv[]
  h: string
  title: string
  summary: string
  body: string
  published: number
  /** the newest copy came more than a minute after published_at */
  edited: boolean
  editedAt: number
  public: boolean
}

export const NOTE_KIND = 30023
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const MAX_TITLE = 120
export const MAX_SUMMARY = 280
export const MAX_BODY = 60000

const tagOf = (e: { tags: string[][] }, k: string) => e.tags.find((t) => t[0] === k)?.[1]
const newestFirst = (a: NoteEv, b: NoteEv) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1)

/** A 30023 that is a note: ["note","1"], a valid d, a title, a body within the limits, an h. */
export function isNoteEvent(e: NoteEv): boolean {
  if (e.kind !== NOTE_KIND || !e.tags.some((t) => t[0] === 'note' && t[1] === '1')) return false
  const d = tagOf(e, 'd') ?? ''
  const title = (tagOf(e, 'title') ?? '').trim()
  return d.length >= 1 && d.length <= 60 && SLUG_RE.test(d) && !!title && [...title].length <= MAX_TITLE
    && !!e.content.trim() && e.content.length <= MAX_BODY && !!tagOf(e, 'h')
}

export const noteAddr = (author: string, d: string) => `${NOTE_KIND}:${author}:${d}`

/** When each address was deleted (the latest deletion): the author's kind 5 with ["a", addr], or a
 *  9005 (a steward, through the belfry) naming one of its copies. Copies dated up to it are gone. */
export function noteDeletions(evs: NoteEv[], copyAddr: Map<string, string>): Map<string, number> {
  const out = new Map<string, number>()
  const mark = (addr: string, at: number) => { if ((out.get(addr) ?? -1) < at) out.set(addr, at) }
  for (const e of evs) {
    if (e.kind === 5) {
      for (const t of e.tags) if (t[0] === 'a' && t[1]?.startsWith(NOTE_KIND + ':') && t[1].split(':')[1] === e.pubkey) mark(t[1], e.created_at)
    } else if (e.kind === 9005) {
      for (const t of e.tags) { const a = t[0] === 'e' ? copyAddr.get(t[1]) : undefined; if (a) mark(a, e.created_at) }
    }
  }
  return out
}

/** Every note in EVS (any order, any kinds): the newest live copy of each address decides. */
export function resolveNotes(evs: NoteEv[]): { notes: Map<string, Note>; deleted: Map<string, number> } {
  const byAddr = new Map<string, NoteEv[]>()
  const copyAddr = new Map<string, string>()
  for (const e of evs) {
    if (!isNoteEvent(e)) continue
    const a = noteAddr(e.pubkey, tagOf(e, 'd')!)
    copyAddr.set(e.id, a)
    const l = byAddr.get(a)
    if (l) { if (!l.some((x) => x.id === e.id)) l.push(e) } else byAddr.set(a, [e])
  }
  const deleted = noteDeletions(evs, copyAddr)
  const notes = new Map<string, Note>()
  for (const [addr, all] of byAddr) {
    const gone = deleted.get(addr) ?? -1
    const live = all.filter((e) => e.created_at > gone).sort(newestFirst)
    if (!live.length) continue
    const ev = live[0]
    const oldest = live[live.length - 1]
    const pub = Number(tagOf(ev, 'published_at'))
    const published = Number.isFinite(pub) && pub > 0 && /^\d+$/.test(tagOf(ev, 'published_at') ?? '') && pub <= ev.created_at + 300 ? pub : oldest.created_at
    notes.set(addr, {
      addr, author: ev.pubkey, d: tagOf(ev, 'd')!, ev, copies: live.slice().reverse(), h: tagOf(ev, 'h')!,
      title: tagOf(ev, 'title')!.trim(), summary: (tagOf(ev, 'summary') ?? '').trim().slice(0, MAX_SUMMARY),
      body: ev.content, published, edited: ev.created_at - published > 60, editedAt: ev.created_at,
      public: ev.tags.some((t) => t[0] === 'public'),
    })
  }
  return { notes, deleted }
}

/** A title as a slug: accents dropped, lower case, every other sign one "-", at most 60; "note" when nothing is left. */
export function slugOf(title: string): string {
  const s = title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const cut = s.slice(0, 60).replace(/-+$/, '')
  return cut || 'note'
}

/** The first of slug, slug-2, slug-3… the author doesn't hold yet (TAKEN: every d of the author's
 *  30023s, deleted ones and proposals included); the base is cut so the whole stays within 60. */
export function freeSlug(title: string, taken: Set<string>): string {
  const base = slugOf(title)
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const suf = '-' + n
    const b = base.slice(0, 60 - suf.length).replace(/-+$/, '') || 'note'
    if (!taken.has(b + suf)) return b + suf
  }
}

/** Plain lines for the card: the summary, else the body's first words without Markdown signs. */
export function noteLead(n: Pick<Note, 'summary' | 'body'>, max = 300): string {
  if (n.summary) return n.summary
  const t = n.body
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, ' ')
    .replace(/^[ \t]{0,3}(#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+\[[ xX]\][ \t]+|[-*+][ \t]+|\d+[.)][ \t]+)/gm, '')
    .replace(/\|/g, ' ')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*/g, '$1$2')
    .replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t
}

/** Minutes to read, at 200 words a minute (at least 1). */
export const readMinutes = (body: string) => Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 200))

/** Who may read a note of a group, as the editor offers it: open (Members only / Public), closed
 *  (Only <group> / Public), private and event (no choice, no web address). */
export type Audience = 'open' | 'closed' | 'private' | 'event'

/** A note's web addresses (docs/notes.md "On the web"): the members' page for an open channel's notes
 *  and a closed group's public ones; the public page only with ["public"]; none without a username
 *  or in a private or event group (["public"] is ignored there). */
export function addressesFor(audience: Audience, username: string | undefined, d: string, isPublic: boolean, domain: string): { members?: string; public?: string } {
  if (!username || audience === 'private' || audience === 'event') return {}
  const path = `${username}/notes/${d}`
  return {
    ...(audience === 'open' || isPublic ? { members: `https://members.${domain}/${path}` } : {}),
    ...(isPublic ? { public: `https://${domain}/${path}` } : {}),
  }
}
