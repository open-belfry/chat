// Which panes an address stands for (Panes.tsx). An address names one thing; its chain is the place it belongs to, then what
// it is reached through: "c/garden/thread/x" → Town square · #garden · the thread. Opened from another pane (Today, a
// profile), it comes out right of that one instead: stepsFor.
import { eventOfGroup, group, replyRoot } from '../../core/model'
import { messageIdFor } from '../../core/enc/runtime'
import type { PaneSize } from './engine.js'

export type Route = string[]
export const parse = (h: string): Route => h.replace(/^#?\/?/, '').split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x) } catch { return x } })
export const write = (r: Route) => r.map(encodeURIComponent).join('/')

/** The menu's places: always the first pane. */
export const PLACES = ['home', 'calendar', 'dm', 'groups', 'town', 'members'] as const
export const isPlace = (r: Route) => r.length === 1 && (PLACES as readonly string[]).includes(r[0])

/** What a pane is, whatever part of it the address points at: a message or a topic of a channel is that channel. */
export function keyOf(r: Route): string {
  const [s, a, b, c, d] = r
  if (s === 'c' && a && (!b || ['m', 't', 'about', 'mid'].includes(b) || (b === 'info' && c !== 'members'))) return write(['c', a])
  if (s === 'c' && b === 'thread' && c) return write(['c', a, 'thread', c]) // …/reply: its composer
  if (s === 'events' && a && (!b || b === 't' || b === 'm')) return write(['events', a])
  if (s === 'town' && a !== 'channels') return 'town' // town/<channel>: its filter
  if (b === 'u' && c && d === 'in') return write([s, a, b, c])
  if (s === 'u' && a && b === 'in') return write(['u', a])
  if (s === 'cal' && !a) return 'events'
  return write(r)
}

/** From its place to the address itself. */
export function chainOf(r: Route): Route[] {
  const [s = 'home', a, b, c, d] = r
  if (!r.length) return [['home']]
  if (isPlace(r)) return [r]
  if (s === 'town') return a === 'channels' ? [['town'], r] : [r]
  if (s === 'c' && a) {
    const g = group(a), ev = eventOfGroup(a)
    const base: Route = ['c', a]
    const place: Route[] = ev || g?.isEvent ? [['calendar']] : g?.isPod || a.startsWith('pod-') ? [['groups']] : g?.isProposal && g.parent ? chainOf(['c', g.parent]) : [['town']]
    if (keyOf(r) === write(base)) {
      const root = b === 'm' && c ? replyRoot(a, messageIdFor(c)) : undefined // a link to a reply: its thread, right of the channel
      return root ? [...place, base, ['c', a, 'thread', root, 'm', c]] : [...place, r]
    }
    if (b === 'u' && d === 'todos') return [...place, base, ['c', a, 'u', c], r]
    if (b === 'expense') return [...place, base, ['c', a, 'expenses'], r]
    return [...place, base, r]
  }
  if (s === 'dm' && a) {
    if (a === 'requests' || a === 'unlock' || a === 'm' || a === 'todo' || a === 'expense' || !b) return [['dm'], r] // (m, todo: a link to one thing there, links.tsx)
    if (b === 'u' && d === 'todos') return [['dm'], ['dm', a], ['dm', a, 'u', c], r]
    if ((b === 'todos' || b === 'expenses') && c) return [['dm'], ['dm', a], ['dm', a, b], r]
    return [['dm'], ['dm', a], r]
  }
  if (s === 'events' && a) return keyOf(r) === write(['events', a]) ? [['calendar'], r] : [['calendar'], ['events', a], r]
  if (s === 'cal' && a) return [['calendar'], r]
  if (s === 'events' || s === 'cal') return [['calendar'], ['events']]
  if (s === 'u' && a) return keyOf(r) === write(['u', a]) ? [['members'], r] : [['members'], ['u', a], r]
  if (s === 'request' && a) return [['members'], ['requests'], r]
  if (s === 'requests') return [['members'], r]
  if (s === 'belfry') return a ? [['home'], ['me'], ['belfry'], r] : [['home'], ['me'], r]
  if (s === 'search') return a ? [...chainOf(['c', a]), r] : [['home'], r]
  if (s === 'archived' || s === 'charter') return r.length > 1 ? [['town'], [s], r] : [['town'], r]
  if (['settings', 'me', 'accounts', 'about', 'admin'].includes(s)) {
    const l: Route[] = s === 'accounts' ? [['home'], ['me']] : [['home']]
    for (let i = 1; i <= r.length; i++) l.push(r.slice(0, i))
    return s === 'settings' && r.length > 2 ? [['home'], ['settings'], r] : l
  }
  return [['home'], r] // to-dos, mentions, a note…
}

/** The panes for R when it is opened from the pane that FROM ends with (its strip, left to right); [] : from nowhere. */
export function stepsFor(r: Route, from: Route[]): Route[] {
  const chain = chainOf(r)
  if (!from.length || isPlace(r)) return chain
  const keys = from.map(keyOf), key = keyOf(r), open = keys.indexOf(key)
  if (open >= 0) return [...from.slice(0, open), r] // on the way there already
  // the next steps of the pane it was opened from (Settings → one of them), else that thing itself: a thread or somebody's
  // profile opened from elsewhere comes alone, not with the whole conversation it belongs to
  const at = chain.map(keyOf).lastIndexOf(keys.at(-1)!), own = ['c', 'dm', 'events'].includes(r[0]) && r.length > 2
  return [...from, ...(at >= 0 && !own ? chain.slice(at + 1) : [r])]
}
/** The same with nobody's tap to go by (a notification, a link from outside): beside what it belongs to when that is on show,
 *  else its own place. */
export const stepsAlone = (r: Route, top: Route[]): Route[] => {
  const chain = chainOf(r)
  for (let i = chain.length - 1; i > 0; i--) { const at = top.findIndex((x) => keyOf(x) === keyOf(chain[i])); if (at >= 0) return stepsFor(r, top.slice(0, at + 1)) }
  return chain
}

// ---- how wide ---------------------------------------------------------------------------------------------------------------
export type Kind = 'list' | 'talk' | 'side' | 'page'
export function kindOf(r: Route): Kind {
  const [s, a, b] = r
  if (isPlace(r) || ['mentions', 'todos', 'requests', 'archived', 'settings', 'me', 'accounts'].includes(keyOf(r)) || keyOf(r) === 'town' || write(r) === 'town/channels') return s === 'town' && a !== 'channels' ? 'talk' : 'list'
  if ((s === 'c' || s === 'dm') && a && (keyOf(r) === write([s, a]))) return 'talk'
  if (b === 'note') return 'page'
  if (s === 'events' && a && (!b || b === 'm' || b === 't' || b === 'app')) return 'talk'
  if (s === 'c' || s === 'dm' || s === 'u' || s === 'request' || s === 'events') return 'side'
  return 'page'
}
const SIZE: Record<Kind, PaneSize> = {
  list: { width: 360, min: 290, max: 560 },
  talk: { width: 560, min: 420, max: 860, grow: true },
  side: { width: 420, min: 320, max: 720 },
  page: { width: 640, min: 440, max: 900, grow: true },
}
const wKey = (k: Kind) => 'belfry-pane-w:' + k
export function sizeOf(r: Route): PaneSize {
  const k = kindOf(r)
  let w = 0
  try { w = Number(localStorage.getItem(wKey(k))) || 0 } catch { /* private mode */ }
  const s = SIZE[k]
  return w >= s.min! && w <= s.max! ? { ...s, width: w, grow: false } : s
}
export const keepSize = (r: Route, w: number) => { try { if (w) localStorage.setItem(wKey(kindOf(r)), String(Math.round(w))); else localStorage.removeItem(wKey(kindOf(r))) } catch { /* private mode */ } }
