// The communities of this app: which ones, how one is found from what somebody types or pastes, and what each tab shows.
import { wellKnown } from '../core/wellknown'
import { prefixOf } from '../core/scope'
import type { Feed, Row, Tab } from './wire'

export interface Community { domain: string; name: string; logo?: string; primary?: string; /** somebody is signed in there */ in?: boolean }
const KEY = 'belfry-app:communities', PICK = 'belfry-app:pick'
const HOST = /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z][a-z0-9-]*[a-z0-9]$/
const text = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const colour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined)
const picture = (v: unknown) => (typeof v === 'string' && /^(https:\/\/[^\s"<>]+|data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$/.test(v) ? v : undefined)

export function load(): Community[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Community[]).filter((c) => HOST.test(c?.domain)).map((c) => ({ domain: c.domain, name: text(c.name, 60) || c.domain, logo: picture(c.logo), primary: colour(c.primary), in: !!c.in })) } catch { return [] }
}
export const save = (l: Community[]) => { try { localStorage.setItem(KEY, JSON.stringify(l)) } catch { /* private mode */ } }
/** Each tab keeps its own choice; '' : all of them. */
export const loadPick = (): Partial<Record<Tab, string>> => { try { return JSON.parse(localStorage.getItem(PICK) ?? '{}') } catch { return {} } }
export const savePick = (p: Partial<Record<Tab, string>>) => { try { localStorage.setItem(PICK, JSON.stringify(p)) } catch { /* private mode */ } }

/** An address or an invitation link → the community's domain and what to open there. */
export function parseAddress(raw: string): { domain: string; to: string } | null {
  const s = raw.trim()
  if (!s || /\s/.test(s) || s.length > 500) return null
  let u: URL
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase(), domain = host.replace(/^(chat|belfry|www)\.(?=[^.]+\.)/, '')
  if (!HOST.test(domain)) return null
  const at = host.startsWith('chat.') || /^\/(join|login|g)\//.test(u.pathname) ? (u.pathname.length > 1 ? u.pathname.slice(1) : u.hash.replace(/^#\/?/, '')) : ''
  return { domain, to: /^(join|login|g|events)\/[A-Za-z0-9._~%-]{1,200}$/.test(at) ? at : '' }
}

export type Found = { ok: true; c: Community; accepts: boolean } | { ok: false; why: 'none' | 'offline' }
// two made-up communities, only in a build made for trying (VITE_MULTI_DEMO=1): nothing of them is asked for on the network
export const DEMO = import.meta.env.VITE_MULTI_DEMO === '1'
const MADE_UP: Record<string, Community> = { 'riverside.example': { domain: 'riverside.example', name: 'Riverside Commons', primary: '#2e7d4f' }, 'hilltop.example': { domain: 'hilltop.example', name: 'Hilltop Makers', primary: '#c0622d' }, 'closed.example': { domain: 'closed.example', name: 'Closed Garden' } }
export async function find(domain: string): Promise<Found> {
  if (DEMO) { const c = MADE_UP[domain]; return c ? { ok: true, c, accepts: domain !== 'closed.example' } : { ok: false, why: 'none' } }
  try {
    const r = await wellKnown(domain, 'belfry.json', '', { cache: 'no-store' })
    if (!r.ok) return { ok: false, why: 'none' }
    const j = await r.json() as { relays?: unknown; name?: unknown; domains?: { primary?: unknown }; branding?: { logo?: unknown; primary?: unknown }; multi_app?: unknown }
    if (!j?.relays) return { ok: false, why: 'none' }
    // a community of several names is kept under its first one, once; that one has to say so itself
    const first = text(j.domains?.primary, 253).toLowerCase()
    if (first && first !== domain && HOST.test(first)) { const f = await find(first); if (f.ok) return f }
    return { ok: true, accepts: j.multi_app === location.origin, c: { domain, name: text(j.name, 60) || domain, logo: picture(j.branding?.logo), primary: colour(j.branding?.primary) } }
  } catch { return { ok: false, why: navigator.onLine ? 'none' : 'offline' } }
}

/** What this browser keeps of DOMAIN, gone (a community taken off the app before anybody signed in there). */
export function forget(domain: string) {
  const P = prefixOf(domain)
  for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (k.startsWith(P)) s.removeItem(k)
  void indexedDB.databases?.().then((l) => { for (const d of l) if (d.name?.startsWith(P)) indexedDB.deleteDatabase(d.name) }).catch(() => {})
}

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
