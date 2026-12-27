// References to a channel, group, event or proposal of this belfry in a message (SPEC 19.44;
// boards channels/link-preview-end + -inline, to-do c92a9f45, 2026-11-19; vectors/references.json,
// ported step for step from belfry-android tools/vectors/references.mjs parts()).
// A reference: any address of this belfry's chat, https://chat.<domain>/#/… or
// https://<domain>/chat/#/… (segments percent-encoded or not; #lead 2026-11-20, Xavier: "links to
// things in the belfry never show as a raw link"):
//   #/c/<id> and its pages (/group, /info, /about, /members, /photos, /files, /todos, /log, /events,
//   /t/<topic>) = the channel or group; #/c/<id>/todo/<task> = a to-do; #/c/<id>/m/<event> and
//   #/c/<id>/thread/<event> = a message; #/cal/<31922|31923 coord> (older event addresses) and
//   #/events/<link> = an event, #/events/<link>/m/<event> = a message in its chat; #/u/<npub> = a
//   person. Also the event pages https://chat.<domain>/events/<link> and
//   https://<domain>/events/<slug-or-d> (never /t/<code>: a ticket stays a link), the drop box
//   links https://<domain>/drop/<token>, and nostr:naddr1… of kind 39000 (group id), 31922 / 31923
//   (event coord), 30023 (proposal coord).
// The last one, when the trimmed text ends with it, comes out of the text as a box; the others
// are names inside the text. Anything else stays as written.
import { nip19 } from 'nostr-tools'
import { PRIMARY, OWN } from '../config'
import { deleted, deletedGroup, displayName, eventByCoord, eventByLinkLocal, eventOfGroup, group, groupExpenses, isPodId, isProposalId, proposals, tasklist, type CalEvent, type Group, type Proposal, type Task } from './model'
import { PLACE_NAMES } from './places'
import { isGuest } from './invite'
import { all, heldEvent, tag, type Ev } from './store'
import { resolveNotes, type Note } from './notescore'

export type Ref = { type: 'group'; id: string } | { type: 'event'; link?: string; coord?: string } | { type: 'proposal'; coord: string }
  | { type: 'todo'; group: string; task: string; /** CH-135: a comment on it (not found: the to-do) */ comment?: string } | { type: 'message'; id: string; group?: string; link?: string }
  | { type: 'person'; pubkey: string } | { type: 'drop'; token: string }
  /** CH-93: a note: the chat's #/c/<channel>/note/<username|npub>/<d>, or its page at members.<domain> / <domain> */
  | { type: 'note'; who: string; d: string; group?: string }
  /** CH-135: inside a private conversation, by its inner ids: a message, a to-do, a comment on it */
  | { type: 'expense'; group: string; id: string; comment?: string } | { type: 'dm_expense'; id: string; comment?: string }
  | { type: 'dm_message'; id: string } | { type: 'dm_todo'; task: string; comment?: string }
export type Part = { text: string } | { ref: Ref } | { box: Ref }

const URL = /https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/g // = markdown.tsx URL_RE
const NADDR = /nostr:(naddr1[02-9ac-hj-np-z]{20,400})/g
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const res = new Map<string, { hash: RegExp; event: RegExp; drop: RegExp; note: RegExp }>()
// DOMAIN: this belfry's names (config.ts OWN): a link at any of them is the belfry's own
function patterns(domain: string | string[]) {
  const list = typeof domain === 'string' ? [domain] : domain
  const key = list.join(' ')
  let p = res.get(key)
  if (!p) {
    const D = list.length === 1 ? esc(list[0]) : `(?:${list.map(esc).join('|')})`
    p = {
      hash: new RegExp(`^https://(?:chat\\.${D}|${D}/chat)/#/([^?#\\s]{1,600})$`),
      event: new RegExp(`^https://(?:chat\\.${D}|${D})/events/([A-Za-z0-9_-]{1,80})/?$`),
      drop: new RegExp(`^https://${D}/drop/([A-Za-z0-9_-]{8,100})/?$`),
      note: new RegExp(`^https://(?:members\\.)?${D}/([a-z0-9._-]{1,64})/notes/([a-z0-9]+(?:-[a-z0-9]+)*)/?$`),
    }
    res.set(key, p)
  }
  return p
}

const HEX = /^[0-9a-f]{64}$/
const LINK = /^[A-Za-z0-9_-]{1,80}$/
const COORD = /^3192[23]:[0-9a-f]{64}:[^\s]{1,200}$/
/** A channel's pages that show the channel itself (App.tsx). */
const GROUP_PAGES = new Set(['group', 'info', 'about', 'members', 'images', 'photos', 'files', 'todos', 'expenses', 'log', 'events'])

/** A chat route (after "#/") as a reference, or null (the app's places, a ticket, …). */
function routeRef(path: string): Ref | null {
  const raw = path.replace(/\/+$/, '').split('/')
  let seg: string[]
  try { seg = raw.map((x) => decodeURIComponent(x)) } catch { return null }
  if (seg.some((x, i) => !x || x.length > (i === 1 && seg[0] === 'dm' ? 600 : 200))) return null
  const [a, b, c, d, ...more] = seg
  if (a === 'c' && b && b.length <= 120) {
    if (!c) return { type: 'group', id: b }
    if (c === 'todo' && d && !more.length && /^[A-Za-z0-9_-]{1,100}$/.test(d)) return { type: 'todo', group: b, task: d }
    if (c === 'todo' && d && more.length === 2 && more[0] === 'c' && HEX.test(more[1]) && /^[A-Za-z0-9_-]{1,100}$/.test(d)) return { type: 'todo', group: b, task: d, comment: more[1] }
    if (c === 'expense' && d && HEX.test(d) && !more.length) return { type: 'expense', group: b, id: d }
    if (c === 'expense' && d && HEX.test(d) && more.length === 2 && more[0] === 'c' && HEX.test(more[1])) return { type: 'expense', group: b, id: d, comment: more[1] }
    if ((c === 'm' || c === 'thread') && d && HEX.test(d) && (!more.length || (more.length === 1 && more[0] === 'reply'))) return { type: 'message', group: b, id: d }
    if (GROUP_PAGES.has(c) && (!d || (c === 'info' && d === 'members' && !more.length))) return { type: 'group', id: b }
    if (c === 't' && d && !more.length) return { type: 'group', id: b }
    if (c === 'note' && d && more.length === 1 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(more[0]) && (/^npub1[02-9ac-hj-np-z]{58}$/.test(d) || /^[a-z0-9._-]{1,64}$/.test(d))) return { type: 'note', group: b, who: d, d: more[0] }
    return null
  }
  if (a === 'dm' && b) {
    if (b === 'm' && c && !d && HEX.test(c)) return { type: 'dm_message', id: c }
    if (b === 'todo' && c && HEX.test(c) && !d) return { type: 'dm_todo', task: c }
    if (b === 'todo' && c && HEX.test(c) && d === 'c' && more.length === 1 && HEX.test(more[0])) return { type: 'dm_todo', task: c, comment: more[0] }
    if (b === 'expense' && c && HEX.test(c) && !d) return { type: 'dm_expense', id: c }
    if (b === 'expense' && c && HEX.test(c) && d === 'c' && more.length === 1 && HEX.test(more[0])) return { type: 'dm_expense', id: c, comment: more[0] }
    if (b.startsWith('n:') && c === 'todos' && d && !more.length && HEX.test(d)) return { type: 'dm_todo', task: d } // as written before: read, never written
    return null
  }
  if (a === 'note' && b && c && !d && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(c) && (/^npub1[02-9ac-hj-np-z]{58}$/.test(b) || /^[a-z0-9._-]{1,64}$/.test(b))) return { type: 'note', who: b, d: c }
  if (a === 'cal' && b && !c && COORD.test(b)) return { type: 'event', coord: b }
  if (a === 'events' && b && LINK.test(b)) {
    if (!c) return { type: 'event', link: b }
    if (c === 'm' && d && HEX.test(d) && !more.length) return { type: 'message', link: b, id: d }
    return null // a ticket (/t/<code>) stays a link
  }
  if (a === 'u' && b && !c) {
    if (HEX.test(b)) return { type: 'person', pubkey: b }
    try { const x = nip19.decode(b); if (x.type === 'npub') return { type: 'person', pubkey: x.data as string } } catch { /* not a key */ }
  }
  return null
}

/** What a token (a URL or nostr:naddr1…) points to, or null when it isn't a reference. */
export function target(token: string, domain: string | string[] = OWN): Ref | null {
  if (token.startsWith('nostr:')) {
    let d: ReturnType<typeof nip19.decode>
    try { d = nip19.decode(token.slice(6)) } catch { return null }
    if (d.type !== 'naddr') return null
    const { kind, pubkey, identifier } = d.data
    if (kind === 39000) return { type: 'group', id: identifier }
    if (kind === 31922 || kind === 31923) return { type: 'event', coord: `${kind}:${pubkey}:${identifier}` }
    if (kind === 30023) return { type: 'proposal', coord: `${kind}:${pubkey}:${identifier}` }
    return null
  }
  const p = patterns(domain)
  let m = p.hash.exec(token)
  if (m) return routeRef(m[1])
  m = p.event.exec(token)
  if (m) return { type: 'event', link: m[1] }
  m = p.drop.exec(token)
  if (m) return { type: 'drop', token: m[1] }
  m = p.note.exec(token)
  if (m && m[2].length <= 60) return { type: 'note', who: m[1], d: m[2] }
  return null
}

/** TEXT as parts: {text}, {ref} (inside the text: a name), {box} (the last one, at the very end). */
export function parts(text: string, domain: string | string[] = OWN): Part[] {
  const found: { start: number; end: number; t: Ref }[] = []
  for (const re of [NADDR, URL]) for (const m of text.matchAll(re)) {
    const t = target(m[0], domain); if (t) found.push({ start: m.index!, end: m.index! + m[0].length, t })
  }
  found.sort((a, b) => a.start - b.start)
  const out: Part[] = []
  const push = (s: string) => { if (!s) return; const l = out.at(-1); if (l && 'text' in l) l.text += s; else out.push({ text: s }) }
  const trimmedEnd = text.replace(/\s+$/u, '').length
  let last = 0
  found.forEach((f, i) => {
    if (f.start < last) return
    push(text.slice(last, f.start))
    if (i === found.length - 1 && f.end === trimmedEnd) {
      const l = out.at(-1)
      if (l && 'text' in l) { l.text = l.text.replace(/\s+$/u, ''); if (!l.text) out.pop() }
      out.push({ box: f.t })
    } else out.push({ ref: f.t })
    last = f.end
  })
  if (!out.length || !('box' in out.at(-1)!)) push(text.slice(last))
  return out
}

/** The text before the box and the box, when the message ends with a reference. */
export function endRef(text: string): { rest: string; ref: Ref } | undefined {
  const p = parts(text)
  const b = p.at(-1)
  if (!b || !('box' in b)) return undefined
  // the rest as written: the text up to where the box's token starts, trimmed at the end
  const t = text.replace(/\s+$/u, '')
  let start = t.length
  for (const re of [NADDR, URL]) for (const m of t.matchAll(re)) if (m.index! + m[0].length === t.length) start = Math.min(start, m.index!)
  return { rest: t.slice(0, start).replace(/\s+$/u, ''), ref: b.box }
}

export type RefKind = 'dm' | 'channel' | 'group' | 'event' | 'proposal' | 'todo' | 'message' | 'person' | 'drop' | 'note' | 'expense'
export interface Resolved {
  kind: RefKind
  state: 'ok' | 'loading' | 'locked' | 'deleted'
  group?: Group
  event?: CalEvent
  proposal?: Proposal
  task?: Task
  /** an expense: its id, and the private conversation it is in (else the group) */
  expense?: { id: string; name: string; conv?: string }
  /** a message: its event */
  msg?: Ev
  pubkey?: string
  /** a drop box: until when it takes files (unix seconds) */
  until?: number
  /** where a tap goes (a hash route, no '#/') */
  route?: string
  /** a page outside the chat (a drop box) */
  href?: string
  /** a note (CH-93) */
  note?: Note
}

/** I can't open it: a private place I'm not in, or a closed one for a guest. A closed group is every member's to read (PRIV-55): its
 *  links open, read only (ui/readline.ts readsOnly). An event's chat isn't opened from outside its page (Xavier decides, 25 Dec). */
const shut = (g: Group, me: string) => g.closed && !g.members.has(me) && !g.admins.has(me) && (g.inviteOnly || g.isEvent || g.isProposal || isGuest(me))

const kindOfId = (id: string): RefKind => (isProposalId(id) ? 'proposal' : isPodId(id) ? 'group' : id.startsWith('ev-') || id.startsWith('ws-') ? 'event' : 'channel')
const eventRoute = (e: CalEvent) => 'events/' + encodeURIComponent(e.slug || e.d)

/** dm.ts: what a link into a private conversation is, when this device has it (this file knows nothing of the messages). */
let inPrivate: (r: Ref & { type: 'dm_message' | 'dm_todo' | 'dm_expense' }) => { pubkey?: string; task?: Task; expense?: Resolved['expense'] } | undefined = () => undefined
export const setPrivateRefs = (f: typeof inPrivate) => { inPrivate = f }

/** What a reference points at, as far as this device knows; ME = my key (membership). */
export function resolveRef(r: Ref, me: string): Resolved {
  if (r.type === 'dm_message' || r.type === 'dm_todo' || r.type === 'dm_expense') {
    // not mine, or not here yet: the same words for everybody, whatever it is
    const x = inPrivate(r)
    return x ? { kind: 'dm', state: 'ok', ...x, route: r.type === 'dm_message' ? 'dm/m/' + r.id : r.type === 'dm_expense' ? 'dm/expense/' + r.id + (r.comment ? '/c/' + r.comment : '') : 'dm/todo/' + r.task + (r.comment ? '/c/' + r.comment : '') } : { kind: 'dm', state: 'locked' }
  }
  if (r.type === 'note') {
    const author = noteAuthor(r.who)
    const n = author ? notesNow(me).notes.get(`30023:${author}:${r.d}`) : undefined
    if (!n) return { kind: 'note', state: author && notesNow(me).deleted.has(`30023:${author}:${r.d}`) ? 'deleted' : 'loading' }
    const g = group(n.h)
    if (g && shut(g, me)) return { kind: 'note', state: 'locked', group: g }
    return { kind: 'note', state: 'ok', note: n, group: g, route: `c/${encodeURIComponent(n.h)}/note/${r.who}/${n.d}` }
  }
  if (r.type === 'person') return { kind: 'person', state: 'ok', pubkey: r.pubkey, route: 'u/' + nip19.npubEncode(r.pubkey) }
  if (r.type === 'drop') {
    const list = all(me)
    const e = list.find((x) => x.kind === 30078 && tag(x, 'd') === 'drop:' + r.token)
    if (!e) return { kind: 'drop', state: 'loading', href: 'https://' + PRIMARY + '/drop/' + r.token }
    const g = group(tag(e, 'h') ?? '')
    const until = Number(tag(e, 'expiration')) || undefined
    const ended = (until && until * 1000 < Date.now()) || list.some((x) => x.kind === 5 && x.tags.some((t) => t[0] === 'e' && t[1] === e.id))
    return { kind: 'drop', state: ended ? 'deleted' : 'ok', group: g, until, href: 'https://' + PRIMARY + '/drop/' + r.token }
  }
  if (r.type === 'todo') {
    const g = group(r.group)
    if (!g) return { kind: 'todo', state: deletedGroup(r.group) ? 'deleted' : 'loading' }
    if (shut(g, me)) return { kind: 'todo', state: 'locked', group: g }
    const tl = tasklist(r.group), t = tl.tasks.find((x) => x.id === r.task) ?? tl.moved.find((x) => x.id === r.task)
    return t ? { kind: 'todo', state: 'ok', group: g, task: t, route: `c/${encodeURIComponent(g.id)}/todo/${encodeURIComponent(t.id)}${r.comment ? '/c/' + r.comment : ''}` } : { kind: 'todo', state: tl.gone.has(r.task) ? 'deleted' : 'loading', group: g }
  }
  if (r.type === 'expense') {
    const g = group(r.group)
    if (!g) return { kind: 'expense', state: deletedGroup(r.group) ? 'deleted' : 'loading' }
    if (shut(g, me)) return { kind: 'expense', state: 'locked', group: g }
    const x = groupExpenses(r.group).find((y) => y.id === r.id)
    return x ? { kind: 'expense', state: 'ok', group: g, expense: { id: x.id, name: x.now.title }, route: `c/${encodeURIComponent(g.id)}/expense/${x.id}${r.comment ? '/c/' + r.comment : ''}` } : { kind: 'expense', state: 'loading', group: g }
  }
  if (r.type === 'message') {
    const ev = r.link ? eventByLinkLocal(r.link) : undefined
    const gid = r.group ?? ev?.groupId
    const g = gid ? group(gid) : undefined
    if (gid && !g && deletedGroup(gid)) return { kind: 'message', state: 'deleted' }
    if (g && shut(g, me)) return { kind: 'message', state: 'locked', group: g }
    const m = heldEvent(r.id) ?? all(me).find((x) => x.id === r.id)
    if (!m || !g) return { kind: 'message', state: 'loading', group: g }
    if (deleted(all(me)).has(m.id)) return { kind: 'message', state: 'deleted', group: g }
    const e = eventOfGroup(g.id)
    return { kind: 'message', state: 'ok', group: g, msg: m, event: e, route: (e || ev ? eventRoute((e ?? ev)!) : 'c/' + encodeURIComponent(g.id)) + '/m/' + m.id }
  }
  if (r.type === 'event') {
    const e = (r.coord && eventByCoord(r.coord)) || (r.link ? eventByLinkLocal(r.link) : undefined)
    return e ? { kind: 'event', state: 'ok', event: e, route: eventRoute(e) } : { kind: 'event', state: 'loading' }
  }
  let id: string
  let p: Proposal | undefined
  if (r.type === 'proposal') {
    p = proposals().find((x) => x.coord === r.coord)
    if (!p) return { kind: 'proposal', state: 'loading' }
    id = p.groupId
  } else id = r.id
  const g = group(id)
  if (!g) {
    if (p) return { kind: 'proposal', state: 'ok', proposal: p, route: 'c/' + encodeURIComponent(id) }
    return { kind: kindOfId(id), state: deletedGroup(id) ? 'deleted' : 'loading' }
  }
  const kind: RefKind = g.isEvent ? 'event' : g.isProposal || p ? 'proposal' : g.isPod ? 'group' : 'channel'
  // not mine to open: no name, nothing to tap
  if (shut(g, me)) return { kind, state: 'locked', group: g }
  const e = g.isEvent ? eventOfGroup(g.id) : undefined
  return { kind, state: 'ok', group: g, event: e, proposal: p, route: e ? eventRoute(e) : 'c/' + encodeURIComponent(g.id) }
}

// notes (CH-93): read here from the rules alone (notescore.ts), so this file needs nothing of notes.ts
let noteCache: { list: Ev[]; notes: Map<string, Note>; deleted: Map<string, number> } | undefined
function notesNow(me: string) {
  const list = all(me)
  if (noteCache?.list !== list) noteCache = { list, ...resolveNotes(list) }
  return noteCache
}
/** A note link's author: its npub, or a username a profile here holds at this belfry. */
function noteAuthor(who: string): string | undefined {
  if (who.startsWith('npub1')) { try { const x = nip19.decode(who); return x.type === 'npub' ? x.data as string : undefined } catch { return undefined } }
  const w = who.toLowerCase()
  for (const e of all()) if (e.kind === 0) { try { const n = String(JSON.parse(e.content).nip05 ?? '').toLowerCase(); const [u, d] = n.split('@'); if (u === w && d && OWN.includes(d)) return e.pubkey } catch { /* not JSON */ } }
  return undefined
}

/** The kind's word while a name is not known (SPEC 19.44; "#channel" as channel-refs.json). */
const WORD: Record<RefKind, string> = { dm: 'A link into a private conversation', channel: '#channel', group: '#Group', event: 'Event', proposal: 'Proposal', todo: 'To-do', message: 'Message', person: 'Someone', drop: 'Drop box', note: 'Note', expense: 'Expense' }
export const kindWord = (k: RefKind) => WORD[k]
/** Grey words for something I can't open, inside the text. */
const LOCKED: Record<RefKind, string> = { dm: 'a link into a private conversation', channel: 'a members-only channel', group: 'a closed group', event: 'a members-only event', proposal: 'a members-only proposal', todo: 'a to-do in a closed channel', message: 'a message in a closed channel', person: 'someone', drop: 'a drop box', note: 'a note in a closed channel', expense: 'an expense in a closed group' }
export const lockedWords = (k: RefKind) => LOCKED[k]
export const deletedWords = (k: RefKind) => (k === 'drop' ? 'an ended drop box' : k === 'todo' ? 'a deleted to-do' : `a deleted ${k}`)

/** The coordinates of the events and proposals TEXT names, for `a` tags on send (SPEC 19.44). */
export function refCoords(text: string): string[] {
  const out = new Set<string>()
  for (const p of parts(text)) {
    const r = 'ref' in p ? p.ref : 'box' in p ? p.box : undefined
    if (r && (r.type === 'event' || r.type === 'proposal') && r.coord) out.add(r.coord)
  }
  return [...out]
}

// ---- plain text (one-line previews: the channel list, notifications, the pinned line, reply
// quotes, search results, the DM list; lead 2026-11-20): every reference reads as the thing's
// name, never its address; a thing not known on this device reads as a generic word.

/** The key a name is known by (vectors/references.json `known`). */
export function refKey(r: Ref): string {
  switch (r.type) {
    case 'group': return 'group:' + r.id
    case 'event': return 'event:' + (r.coord ?? r.link)
    case 'proposal': return 'proposal:' + r.coord
    case 'todo': return `todo:${r.group}/${r.task}`
    case 'message': return 'message:' + r.id
    case 'person': return 'person:' + r.pubkey
    case 'drop': return 'drop:' + r.token
    case 'note': return `note:${r.who}/${r.d}`
    case 'dm_message': return 'dm_message:' + r.id
    case 'dm_todo': return 'dm_todo:' + r.task
    case 'expense': return `expense:${r.group}/${r.id}`
    case 'dm_expense': return 'dm_expense:' + r.id
  }
}

/** The word for a thing not known (yet) on this device: never its address. A channel keeps
 *  "#channel" (vectors/channel-refs.json, SPEC 19.44). */
export function genericWord(r: Ref): string {
  if (r.type === 'group') {
    const k = kindOfId(r.id)
    return k === 'event' ? 'an event' : k === 'proposal' ? 'a proposal' : k === 'group' ? '#group' : '#channel'
  }
  if (r.type === 'dm_message' || r.type === 'dm_todo' || r.type === 'dm_expense') return LOCKED.dm
  return { event: 'an event', proposal: 'a proposal', todo: 'a to-do', message: 'a message', person: 'someone', drop: 'a drop box', note: 'a note', expense: 'an expense' }[r.type]
}

/** TEXT as one line of plain text: mentions as NPUB, each reference as NAME(r) (else its generic word). */
export function plainOf(text: string, name: (r: Ref) => string | undefined, domain: string | string[] = OWN, npub = '@…', words: (t: string) => string = (t) => t): string {
  let out = ''
  for (const p of parts(text, domain)) {
    if ('text' in p) out += words(p.text.replace(/nostr:npub1[02-9ac-hj-np-z]+/g, npub))
    else {
      const r = 'ref' in p ? p.ref : p.box
      if ('box' in p && out && !/\s$/.test(out)) out += ' '
      out += name(r) ?? genericWord(r)
    }
  }
  return out
}

/** A reference's name in plain text, as far as this device knows (else undefined). */
export function plainName(r: Ref, me: string): string | undefined {
  const x = resolveRef(r, me)
  if (x.state === 'locked') return lockedWords(x.kind)
  if (x.state === 'deleted') return deletedWords(x.kind)
  if (x.state !== 'ok') return undefined
  switch (x.kind) {
    case 'person': return '@' + displayName(x.pubkey!)
    case 'expense': return x.expense!.name || 'an expense'
    case 'dm': return x.expense ? x.expense.name || 'an expense' : x.task ? (x.task.done ? '☑ ' : '☐ ') + x.task.title : 'a message from ' + displayName(x.pubkey!)
    case 'todo': return (x.task!.done ? '☑ ' : '☐ ') + x.task!.title
    case 'message': return 'a message from ' + displayName(x.msg!.pubkey)
    case 'drop': return x.group && !x.group.unnamed ? 'the drop box of #' + x.group.name : undefined
    case 'note': return x.note ? '“' + x.note.title + '”' : undefined
    case 'event': return x.event?.title || (x.group && !x.group.unnamed ? x.group.name : undefined)
    case 'proposal': return x.proposal?.title || (x.group && !x.group.unnamed ? x.group.name : undefined)
    // a group too keeps its # in a preview (the shared cases, channel-refs.json and references.json); only the Town square has none
    default: return x.group && !x.group.unnamed ? (x.group.name === PLACE_NAMES[x.group.id] ? x.group.name : '#' + x.group.name) : undefined
  }
}
