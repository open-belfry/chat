// UI-108 (Xavier on his iPhone, 23 Dec: "It takes 2s before tapping and something happening"): what each tap
// costs, measured on the device itself. For every tap: press → the first paint after it (the first visible
// change), → the screen finished (no more changes for 300 ms), the longest stall in between (a long task, or
// the longest gap between two frames where long tasks aren't reported, as on iOS), and how much work ran:
// nip44 decrypts and encrypts, conversation keys (ECDH), signature checks, store updates and the components
// they woke. The last 50 stay on this device only (About › Diagnostics, with Copy): no content, no names, no
// ids, no addresses: only the kind of screen ("conversation", "channel-todos"). Tests read window.__perf.
import { nip44, verifyEvent, type NostrEvent } from 'nostr-tools'

export const counts = { decrypt: 0, encrypt: 0, ecdh: 0, verify: 0, bumps: 0, wakes: 0 }
type Counts = typeof counts

// nip44.v2 is a plain object: its functions can be counted where every caller reaches them
const v2 = nip44.v2 as unknown as { decrypt: (...a: unknown[]) => string; encrypt: (...a: unknown[]) => string; utils: { getConversationKey: (...a: unknown[]) => Uint8Array } }
try {
  const dec = v2.decrypt, enc = v2.encrypt, key = v2.utils.getConversationKey
  v2.decrypt = (...a) => { counts.decrypt++; return dec(...a) }
  v2.encrypt = (...a) => { counts.encrypt++; return enc(...a) }
  v2.utils.getConversationKey = (...a) => { counts.ecdh++; return key(...a) }
} catch { /* frozen in some build: no counts, the times still hold */ }

/** verifyEvent, counted */
export const countedVerify = (e: NostrEvent) => { counts.verify++; return verifyEvent(e) }
/** the store: one update, waking N listeners */
export const countBump = (n: number) => { counts.bumps++; counts.wakes += n }

export type Tap = { at: number; from: string; to: string; paint: number | null; done: number; longest: number } & Counts

// the kind of screen, never what it holds: route words kept, anything else (ids, names) as "·"
const WORDS = new Set(['c', 'dm', 'u', 'm', 't', 'thread', 'todos', 'pinned', 'proposals', 'photos', 'files', 'groups', 'topics', 'members', 'notifications', 'settings', 'log', 'unverified', 'events', 'search', 'home', 'today', 'calendar', 'cal', 'town', 'places', 'mentions', 'about', 'diagnostics', 'me', 'profile', 'lock', 'who', 'info', 'requests', 'new', 'description', 'instructions', 'note', 'group', 'app'])
export function screenKind(hash = location.hash): string {
  const segs = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  if (!segs.length) return 'home'
  return segs.map((s, i) => (i === 0 || WORDS.has(s) ? s : '·')).join('/').slice(0, 60)
}

const KEY = 'belfry-taps'
let taps: Tap[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') as Tap[] } catch { return [] } })()
export const lastTaps = () => taps
export const clearTaps = () => { taps = []; try { localStorage.removeItem(KEY) } catch { /* */ } }

let down = 0
let cur: { t0: number; from: string; c0: Counts; first: number | null; paint: number | null; last: number; longest: number; mo: MutationObserver; quiet: number; frame: number; prevFrame: number; stop: number } | null = null
let longTasks = typeof PerformanceObserver === 'function' && PerformanceObserver.supportedEntryTypes?.includes('longtask')
const recentLong: { start: number; dur: number }[] = []
if (longTasks) {
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { recentLong.push({ start: e.startTime, dur: e.duration }); if (recentLong.length > 200) recentLong.shift() } }).observe({ type: 'longtask', buffered: false }) } catch { longTasks = false }
}

function finish() {
  const c = cur
  if (!c) return
  cur = null
  c.mo.disconnect(); clearTimeout(c.quiet); clearTimeout(c.stop); cancelAnimationFrame(c.frame)
  if (c.first === null) return // nothing changed on screen: not a navigation or an action worth timing
  const longest = Math.max(c.longest, ...recentLong.filter((x) => x.start + x.dur >= c.t0 && x.start <= c.last).map((x) => x.dur))
  const t: Tap = { at: Date.now(), from: c.from, to: screenKind(), paint: c.paint === null ? null : Math.round(c.paint - c.t0), done: Math.round(Math.max(c.last, c.paint ?? c.last) - c.t0), longest: Math.round(longest),
    ...Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v - c.c0[k as keyof Counts]])) as Counts }
  taps = [...taps, t].slice(-50)
  try { localStorage.setItem(KEY, JSON.stringify(taps)) } catch { /* full: memory only */ }
}

function start(t0: number) {
  finish()
  const c = { t0, from: screenKind(), c0: { ...counts }, first: null as number | null, paint: null as number | null, last: t0, longest: 0, mo: null as unknown as MutationObserver, quiet: 0, frame: 0, prevFrame: performance.now(), stop: 0 }
  const settle = () => { clearTimeout(c.quiet); c.quiet = window.setTimeout(finish, 300) }
  c.mo = new MutationObserver(() => {
    const now = performance.now()
    c.last = now
    if (c.first === null) {
      c.first = now
      // the first paint after the first change: the next frame
      requestAnimationFrame(() => { c.paint = performance.now() })
    }
    settle()
  })
  c.mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-expanded', 'aria-pressed', 'open'] })
  // frame gaps: the longest stall where long tasks aren't reported
  const loop = () => { const n = performance.now(); c.longest = Math.max(c.longest, n - c.prevFrame - 16.7); c.prevFrame = n; c.frame = requestAnimationFrame(loop) }
  c.frame = requestAnimationFrame(loop)
  c.stop = window.setTimeout(finish, 8000) // at most 8 s
  settle()
  cur = c
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // iOS Safari applies :active (the pressed look) only when the page listens to touchstart: a tap answers at once
  document.addEventListener('touchstart', () => {}, { passive: true })
  addEventListener('pointerdown', (e) => { down = e.timeStamp || performance.now() }, { capture: true, passive: true })
  addEventListener('click', (e) => { const t = down && e.timeStamp - down < 1500 ? down : (e.timeStamp || performance.now()); down = 0; start(t) }, { capture: true })
  ;(window as unknown as { __perf: unknown }).__perf = { counts, taps: lastTaps, clear: clearTaps, screenKind }
}

/** The taps as text to paste (Copy in Diagnostics): one line each, no content. */
export function tapsText(): string {
  const ua = navigator.userAgent.replace(/\s*\([^)]*\)\s*/, ' ').slice(0, 80)
  const head = `belfry taps · ${new Date().toISOString().slice(0, 16)} · ${innerWidth}×${innerHeight} · ${ua}`
  return [head, 'from → to | paint ms | done ms | longest ms | decrypt ecdh verify | updates wakes',
    ...taps.map((t) => `${t.from} → ${t.to} | ${t.paint ?? '–'} | ${t.done} | ${t.longest} | ${t.decrypt} ${t.ecdh} ${t.verify} | ${t.bumps} ${t.wakes}`)].join('\n')
}
