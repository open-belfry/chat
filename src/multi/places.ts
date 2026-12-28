// The communities of this app: which ones, how one is found from what somebody types or pastes, and what each tab shows.
import { wellKnown } from '../core/wellknown'
import { prefixOf } from '../core/scope'
import { TABS, type Face, type Said, type Feed, type Row, type Tab, type Who } from './wire'

export interface Community { domain: string; name: string; logo?: string; primary?: string; /** somebody is signed in there */ in?: boolean; /** it accepts this app no more */ off?: boolean; /** nobody is signed in there, but an account's messages are kept, closed */ kept?: boolean }
export const KEY = 'belfry-app:communities', PICK = 'belfry-app:pick'
const HOST = /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z][a-z0-9-]*[a-z0-9]$/
/** (as core/accounts.ts LOGIN_USER, which this page can't load) */
const USERNAME = /^[a-z0-9](?:[a-z0-9._-]{0,28}[a-z0-9])?$/
const text = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const colour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined)
const picture = (v: unknown) => (typeof v === 'string' && /^(https:\/\/[^\s"<>]+|data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$/.test(v) ? v : undefined)

export function load(): Community[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Community[]).filter((c) => HOST.test(c?.domain)).map((c) => ({ domain: c.domain, name: text(c.name, 60) || c.domain, logo: picture(c.logo), primary: colour(c.primary), in: !!c.in, off: !!c.off, kept: !!c.kept })) } catch { return [] }
}
/** Two of mine with the same name: each says its address with it. */
export function apart(l: Community[]): Community[] {
  const n = new Map<string, number>(), key = (c: Community) => c.name.trim().toLowerCase()
  for (const c of l) n.set(key(c), (n.get(key(c)) ?? 0) + 1)
  return l.map((c) => (n.get(key(c))! > 1 && c.name !== c.domain ? { ...c, name: `${c.name} (${c.domain})` } : c))
}
export const save = (l: Community[]) => { try { localStorage.setItem(KEY, JSON.stringify(l)) } catch { /* private mode */ } }
/** Each tab keeps its own choice; '' : all of them. */
export const loadPick = (): Partial<Record<Tab, string>> => { try { return JSON.parse(localStorage.getItem(PICK) ?? '{}') } catch { return {} } }
export const savePick = (p: Partial<Record<Tab, string>>) => { try { localStorage.setItem(PICK, JSON.stringify(p)) } catch { /* private mode */ } }

/** An address, an invitation link or somebody's own address there (name@domain) → the community's domain and what to open there. */
export function parseAddress(raw: string): { domain: string; to: string; mail?: boolean } | null {
  const s = raw.trim()
  if (!s || /\s/.test(s) || s.length > 500) return null
  // name@domain: its sign-in, the name filled in (a name no community gives: its sign-in, empty). https://name:word@host stays refused
  const m = /^([^\s@/:?#]{1,64})@([^\s@/:?#]+)$/.exec(s)
  if (m) { const at = parseAddress(m[2]), name = m[1].toLowerCase(); return at && { domain: at.domain, to: USERNAME.test(name) ? 'login/' + name : '', mail: true } }
  let u: URL
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase(), domain = host.replace(/^(chat|belfry|www)\.(?=[^.]+\.)/, '')
  if (!HOST.test(domain)) return null
  const at = host.startsWith('chat.') || /^\/(join|login|g)\//.test(u.pathname) ? (u.pathname.length > 1 ? u.pathname.slice(1) : u.hash.replace(/^#\/?/, '')) : ''
  return { domain, to: /^(join\/[A-Za-z0-9_-]{20,200}|(login|g|events)\/[A-Za-z0-9._~%-]{1,200})$/.test(at) ? at : '' } // (an invitation as core/auth.ts reads it)
}

export type Found = { ok: true; c: Community; accepts: boolean } | { ok: false; why: 'none' | 'offline' }
// two made-up communities, only in a build made for trying (VITE_MULTI_DEMO=1): nothing of them is asked for on the network
export const DEMO = import.meta.env.VITE_MULTI_DEMO === '1'
const MADE_UP: Record<string, Community> = { 'riverside.example': { domain: 'riverside.example', name: 'Riverside Commons', primary: '#2e7d4f' }, 'hilltop.example': { domain: 'hilltop.example', name: 'Hilltop Makers', primary: '#c0622d' }, 'closed.example': { domain: 'closed.example', name: 'Closed Garden' } }
if (DEMO) for (let i = 1; i <= 6; i++) MADE_UP[`c${i}.example`] = { domain: `c${i}.example`, name: `Community ${i}` } // (multiperf.cjs)
export async function find(domain: string, step = true): Promise<Found> {
  if (DEMO && MADE_UP[domain]) return { ok: true, c: MADE_UP[domain], accepts: domain !== 'closed.example' && localStorage.getItem('belfry-app:demo-off') !== domain }
  try {
    const r = await wellKnown(domain, 'belfry.json', '', { cache: 'no-store' })
    if (!r.ok) return { ok: false, why: 'none' }
    const j = await r.json() as { relays?: unknown; name?: unknown; domains?: { primary?: unknown }; branding?: { logo?: unknown; primary?: unknown }; multi_app?: unknown }
    if (!j?.relays) return { ok: false, why: 'none' }
    // a community of several names is kept under its first one, once; that one has to say so itself
    const first = text(j.domains?.primary, 253).toLowerCase()
    if (first && first !== domain && HOST.test(first)) {
      if (!step) return { ok: false, why: 'none' } // (one step only: what it names has to name itself)
      const f = await find(first, false)
      if (f.ok) return f
    }
    return { ok: true, accepts: j.multi_app === location.origin, c: { domain, name: text(j.name, 60) || domain, logo: picture(j.branding?.logo), primary: colour(j.branding?.primary) } }
  } catch { return { ok: false, why: navigator.onLine ? 'none' : 'offline' } }
}

/** …and what it answered about an address (wire.ts Who). */
export function cleanWho(w?: Who): Who {
  if (!w || typeof w !== 'object') return { is: 'failed' }
  if (w.is === 'nobody' || w.is === 'off') return { is: w.is }
  if ((w.is !== 'member' && w.is !== 'outside') || !/^[0-9a-f]{64}$/.test(w.pk)) return { is: 'failed' }
  return { is: w.is, pk: w.pk, name: text(w.name, 120), nip05: text(w.nip05, 200), face: cleanFace(w.face), guest: w.guest === true }
}
const cleanFace = (x?: Face): Face | undefined => (x && typeof x === 'object' ? { name: text(x.name, 120), pic: picture(x.pic), color: colour(x.color), icon: x.icon && ['group', 'todo', 'people', 'doc', 'note'].includes(x.icon) ? x.icon : undefined } : undefined)
/** What a community's page told, once more taken for what it is: texts are texts, a colour is #rrggbb, a picture https or data. React
 *  writes texts as texts; a colour goes to one style property, a picture to one src. */
export function cleanFeed(f: Feed): Feed {
  const face = cleanFace
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const list = <T,>(v: unknown, n: number) => (Array.isArray(v) ? (v as (T | null)[]).filter((x): x is T => !!x && typeof x === 'object').slice(0, n) : [])
  const said = (s?: Said): Said | undefined => {
    if (!s || typeof s !== 'object') return undefined
    const n = num(s.replies?.n) ?? 0
    return { by: text(s.by, 120), where: text(s.where, 120), ch: text(s.ch, 200), text: text(s.text, 1500), more: s.more === true, files: text(s.files, 60), still: s.still === true,
      pics: list<{ u: string; r?: number }>(s.pics, 10).flatMap((p) => { const u = picture(p.u), r = num(p.r); return u ? [{ u, r: r && r > .2 && r < 5 ? r : undefined }] : [] }),
      rx: list<{ e: string; n: number; mine?: boolean; who?: string }>(s.rx, 30).map((x) => ({ e: text(x.e, 16), n: Math.max(1, Math.min(9999, Math.round(num(x.n) ?? 1))), mine: x.mine === true, who: text(x.who, 400) })).filter((x) => x.e),
      replies: n > 0 ? { n: Math.round(n), faces: list<Face>(s.replies!.faces, 3).map((f) => face(f)!), line: text(s.replies!.line, 200) } : undefined,
      tags: Object.fromEntries(Object.entries(s.tags && typeof s.tags === 'object' ? s.tags : {}).slice(0, 30).filter(([, to]) => typeof to === 'string' && /^c\/[^/?#\s]{1,300}$/.test(to))) }
  }
  const rows = {} as Feed['rows'], counts = {} as Feed['counts'], dots = {} as Feed['dots']
  for (const t of TABS) {
    rows[t] = (Array.isArray(f.rows?.[t]) ? f.rows[t] : []).slice(0, 2000).map((r) => ({ id: text(r.id, 300), to: text(r.to, 600), title: text(r.title, 300), line: text(r.line, 300), face: face(r.face), at: num(r.at), n: num(r.n), part: r.part, kind: r.kind, allDay: !!r.allDay, said: t === 'town' ? said(r.said) : undefined, guest: r.guest === true, me: r.me === true }))
    counts[t] = Math.max(0, num(f.counts?.[t]) ?? 0); dots[t] = !!f.dots?.[t]
  }
  return { signedIn: f.signedIn === true, who: typeof f.who === 'string' && /^[0-9a-f]{64}$/.test(f.who) ? f.who : undefined, kept: f.kept === true, name: text(f.name, 60), logo: picture(f.logo), primary: colour(f.primary), me: face(f.me), still: TABS.filter((t) => Array.isArray(f.still) && f.still.includes(t)), away: f.away === true, noList: f.noList === true, mail: /^[^\s@]+@[^\s@]+$/.test(text(f.mail, 200)) ? text(f.mail, 200) : undefined, makes: f.makes === true, counts, dots, rows }
}

/** What this browser keeps of DOMAIN, gone (a community taken off the app). */
export function forget(domain: string, again = true) {
  const P = prefixOf(domain), names = new Set([P + 'osv-village'])
  // (a browser that can't list its databases: those its page wrote down)
  for (const k of ['belfry-accounts', 'belfry-old-dbs']) try { for (const x of JSON.parse(localStorage.getItem(P + k) ?? '[]') as (string | { db?: string })[]) { const n = typeof x === 'string' ? x : x?.db; if (n) names.add(P + n) } } catch { /* nothing kept */ }
  for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (k.startsWith(P)) s.removeItem(k)
  try { localStorage.removeItem('belfry-wk:' + domain) } catch { /* private mode */ } // (where the shell found its belfry.json)
  for (const n of names) indexedDB.deleteDatabase(n) // (waits by itself for a page that still has it open)
  void indexedDB.databases?.().then((l) => { for (const d of l) if (d.name?.startsWith(P)) indexedDB.deleteDatabase(d.name) }).catch(() => {})
  // its page may have written once more while it went
  if (again) setTimeout(() => forget(domain, false), 1500)
}

/** Whose page this is, for a sentence: app.openbelfry.org → openbelfry.org. */
export const HOME = location.hostname.replace(/^app\./, '')
export type Mixed = Row & { of: Community }
/** One tab's rows of several communities, in one order. */
export function mix(tab: Tab, l: Community[], feeds: Map<string, Feed>): Mixed[] {
  const all = l.flatMap((of) => (feeds.get(of.domain)?.rows[tab] ?? []).map((r) => ({ ...r, of })))
  if (tab === 'calendar') return all.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
  if (tab === 'members') return all.sort((a, b) => a.title.localeCompare(b.title) || a.of.name.localeCompare(b.of.name))
  return all.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
}
/** A community's colour when it has none: from its address, the same everywhere. */
export const hue = (domain: string) => { let h = 0; for (const c of domain) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 45% 38%)` }
