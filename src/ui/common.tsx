import { ON_SHOW_MS, OpenReads } from '../core/onshow'
import { firstWord } from './firstname'
import { nip19 } from 'nostr-tools'
import { AudioPlayer } from './audio'
import { FormColumn } from './FormColumn'
import { encryptedMedia, openFile } from '../core/dmfiles'
import { ownFileBytes } from '../core/ownfiles'
import { nameLoading } from '../core/names'
import { isPicture, pictureBadge } from '../core/pictures'
import { sizeLabel } from '../core/dmfiles'
import { replaceHash } from '../core/nav'
import { Component, createContext, lazy, Suspense, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type FormHTMLAttributes, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const MobileDrawer = lazy(() => import('./MobileDrawer'))

/** Busy on it now: a ring that fills clockwise over the hour (one minute = 6°), "1h", "2h"… in it
 *  once past an hour. SINCE and NOW in unix seconds. */
export function WorkRing({ since, now, size = 24 }: { since: number; now: number; size?: number }) {
  const min = Math.max(0, (now - since) / 60)
  const r = size / 2 - 2, c = 2 * Math.PI * r
  const frac = min >= 60 ? 1 : Math.max(0.04, min / 60)
  const label = min >= 60 ? `${Math.floor(min / 60)}h` : ''
  return (
    <svg className="work-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Working on it for ${min < 60 ? Math.round(min) + ' min' : label}`}>
      <circle cx={size / 2} cy={size / 2} r={r} className="track" />
      <circle cx={size / 2} cy={size / 2} r={r} className="arc" strokeDasharray={`${frac * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      {label && <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" style={{ fontSize: size * 0.38 }}>{label}</text>}
    </svg>
  )
}

/** The time now (unix seconds), refreshed every MS: for states that expire, like a to-do heartbeat. */
export function useNow(ms = 30_000) {
  const [n, setN] = useState(() => Date.now() / 1000)
  useEffect(() => { const i = setInterval(() => setN(Date.now() / 1000), ms); return () => clearInterval(i) }, [ms])
  return n
}
import { CheckIcon, CloseIcon, DownloadIcon } from './icons'
import { db } from '../core/db'
import { displayName, profiles, type Media } from '../core/model'
import { agentPicture } from '../core/access'
import { outboxItems, status, useVersion } from '../core/store'
import { isLocalOnly, unsentItems } from '../core/sync'
import { BELFRY } from '../config'
import { loadMailAlias, mailAlias, onMailAlias } from '../core/mailalias'

// ---- hash router: #/c/general, #/c/general/info, #/cal, #/cal/<d>, #/me, #/channels

/** The row of what is open in the next column (Stage.tsx, branding/wide-split: the selected row tinted):
 *  the address is PATH, or under it (an event's thread, a group's page). */
export const isOpen = (path: string) => { const h = location.hash.replace(/^#\/?/, ''); return h === path || h.startsWith(path + '/') }

/** The address of the pane a component is in (panes/Panes.tsx); '' outside them: the page's own. */
export const PaneRoute = createContext('')
export function useRoute(): string[] {
  const own = useContext(PaneRoute)
  const [h, setH] = useState(location.hash)
  useEffect(() => {
    const on = () => setH(location.hash)
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return (own || h).replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
}

export const go = (path: string) => { location.hash = '#/' + path }

/** CH-128: what the belfry says about CHANNEL's e-mail (asked once per page, the kept answer meanwhile). */
export function useMailAlias(channel?: string) {
  const [, bump] = useState(0)
  useEffect(() => { if (!channel) return; const off = onMailAlias(() => { bump((n) => n + 1); if (!mailAlias(channel)) void loadMailAlias(channel) }); void loadMailAlias(channel); return off }, [channel])
  return channel ? mailAlias(channel) : undefined
}
export const profileHref = (pubkey: string) => 'u/' + nip19.npubEncode(pubkey)
/** The conversation a profile can open beside (a channel or group, a direct conversation), or ''. */
export function besideOf(hash = location.hash): string {
  const [s = '', a = ''] = hash.replace(/^#\/?/, '').split('/')
  return a && (s === 'c' || (s === 'dm' && a !== 'requests' && a !== 'unlock')) ? `${s}/${a}` : ''
}
/** A person's profile. From a conversation on a screen with room (≥1100 px, as a thread), it opens as
 *  a column right of it (Xavier, 16 Dec: "open another column to the right if there is enough space");
 *  else as its own screen. */
export const openProfile = (pubkey: string, inGroup?: string) => {
  const base = besideOf()
  const tail = (inGroup ? '/in/' + encodeURIComponent(inGroup) : '')
  if (base && window.matchMedia('(min-width: 900px)').matches) go(base + '/' + profileHref(pubkey) + tail)
  else go(profileHref(pubkey) + tail)
}

export function Tabs<T extends string>({ tab, setTab, tabs }: { tab: T; setTab: (t: T) => void; tabs?: [T, string][] }) {
  const list = tabs ?? ([['about', 'About'], ['members', 'Members'], ['tasks', 'To-dos'], ['files', 'Files'], ['log', 'Activity log']] as [T, string][])
  return (
    <div className="seg">
      {list.map(([k, label]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
    </div>
  )
}

// Where we are in this tab's history, and which screen each entry of our own holds. "Back"
// buttons use it: a screen's ‹ goes one step back when that step is the screen it came from,
// and otherwise replaces itself with its parent. Never a push: pushing a parent and then going
// "back" from it would bounce between the two screens for ever.
let cur = typeof history.state?.i === 'number' ? (history.state.i as number) : 0
const trail: (string | undefined)[] = []
let replacing = false
// UI-107 (Xavier 23 Dec): going back looks like going back. Which way the last move went: 'back' (our ‹, or the
// browser's back where it doesn't animate itself), 'fwd' (a new screen), 'none' (a replace, or iOS Safari's own
// swipe back, which already slid the page: no second movement on top).
let lastDir: 'back' | 'fwd' | 'none' = 'none'
let ourBack = false
const selfAnimates = typeof navigator !== 'undefined' && /iP(hone|ad|od)/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone
  && !(typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches)
export const navDir = () => lastDir
/** The last move went back, whoever animated it (Safari's own swipe too). */
export const wentBack = () => lastBack
let lastBack = false
/** A tab of the bottom bar: another place, not something opening (no movement, UI-109). */
export const goTab = (path: string) => { tabTo = '#/' + path; go(path) }
let tabTo = ''
const mark = () => {
  const i = history.state?.i
  const was = cur
  lastBack = typeof i === 'number' ? i < was || ourBack : replacing && ourBack
  if (typeof i === 'number') { lastDir = i < was ? (ourBack || !selfAnimates ? 'back' : 'none') : i > was ? (selfAnimates ? 'none' : 'fwd') : ourBack ? 'back' : 'none'; cur = i } // (the same entry: a replace, our ‹'s fallback is a back) // back or forward to an entry we numbered
  else {
    lastDir = replacing ? (ourBack ? 'back' : 'none') : 'fwd'
    if (!replacing) cur += 1 // a new entry right after the one we were on
    trail.length = cur // what was ahead is gone
    try { history.replaceState({ ...(history.state ?? {}), i: cur }, '') } catch { /* sandboxed */ }
  }
  if (tabTo === location.hash && lastDir === 'fwd') lastDir = 'none'
  tabTo = ''
  replacing = false
  ourBack = false
  trail[cur] = location.hash
}
if (typeof addEventListener === 'function') { mark(); addEventListener('hashchange', mark) }
const first = (h: string | undefined) => (h ?? '').replace(/^#\//, '').split('/')[0]
const replaceWith = (path: string) => replaceHash('#/' + path) // keeps this entry's number (core/nav.ts)

/** ‹ on a screen with no fixed parent (a profile, Me, an event): back to where you were, or
 *  FALLBACK when this is where the tab started. */
// (never "back" onto an entry with this same address: that is how a ‹ goes round in a loop)
/** Counts how often what was opened from this pane went away again: what may have been changed there is asked for again. */
export const PaneTurn = createContext(0)
export const usePaneTurn = () => useContext(PaneTurn)
/** The pane a component is in. */
export const PaneEl = createContext<HTMLElement | null>(null)
/** Is the pane at least PX wide? What a screen lays side by side depends on its own room, not on the window's. */
export function usePaneWide(px: number): boolean {
  const el = useContext(PaneEl)
  const now = () => (el ? el.offsetWidth : innerWidth) >= px
  const [on, set] = useState(now)
  useEffect(() => {
    const f = () => set(now())
    f()
    const ro = new ResizeObserver(f)
    ro.observe(el ?? document.documentElement)
    return () => ro.disconnect()
  }, [el, px]) // eslint-disable-line react-hooks/exhaustive-deps
  return on
}
/** SEEN, unless the pane lies wholly under others. */
export function useOnShow(seen: boolean): boolean { return usePaneShows(false) && seen }
/** SEEN (the app in front), for what counts as read, and so for the receipts others get: only while at least half of the pane's
 *  width shows, as it is at that moment. At once when the person opened it, a second later when it was uncovered or the app
 *  came back to the front (docs/panes.md rule 11, core/onshow.ts). */
export function useReads(seen: boolean): boolean {
  const el = useContext(PaneEl), shows = usePaneShows(true) && seen, rule = useRef(new OpenReads())
  const [ok, setOk] = useState(false)
  useEffect(() => { const f = () => rule.current.open(); el?.addEventListener('belfry-pane-opened', f); return () => el?.removeEventListener('belfry-pane-opened', f) }, [el])
  useEffect(() => {
    const look = () => { const r = rule.current.look(performance.now(), shows); setOk(r); return r }
    if (look() || !shows) return
    const t = setTimeout(look, ON_SHOW_MS + 5)
    return () => clearTimeout(t)
  }, [shows])
  return shows && ok
}
function usePaneShows(half: boolean): boolean {
  const el = useContext(PaneEl)
  const now = () => !el || !(el.inert || el.style.contentVisibility === 'hidden' || (half && el.hasAttribute('data-mostly-under')))
  const [on, set] = useState(now)
  useEffect(() => {
    const f = () => set(now()), names = half ? ['belfry-panes-rest', 'belfry-panes-covers'] : ['belfry-panes-rest']
    f()
    for (const n of names) addEventListener(n, f)
    return () => { for (const n of names) removeEventListener(n, f) }
  }, [el]) // eslint-disable-line react-hooks/exhaustive-deps
  return on
}

/** The panes' part in going back (panes/Panes.tsx): close = the pane whose ‹ was tapped slides back in (false: there is
 *  nothing under it). */
export const paneHooks = { close: () => false as boolean, before: () => (cur > 0 ? trail[cur - 1] : undefined), stepBack: () => { ourBack = true; history.back() } }
export const back = (fallback: string) => { if (paneHooks.close()) return; ourBack = true; return cur > 0 && trail[cur - 1] !== undefined && trail[cur - 1] !== location.hash ? history.back() : replaceWith(fallback) }

/** ‹ on a screen under PARENT (a conversation under Messages, a thread under its channel): one
 *  step back when that is the parent, else the parent takes this screen's place. A one-word
 *  parent ("c", "dm") matches any screen of that section. */
export function up(parent: string) {
  if (paneHooks.close()) return
  const prev = trail[cur - 1]
  const same = prev !== undefined && cur > 0 && prev !== location.hash && (parent.includes('/') ? prev === '#/' + parent : first(prev) === parent && (parent !== 'dm' || prev === '#/dm'))
  ourBack = true
  if (same) history.back(); else replaceWith(parent)
}

/** A person's name standing alone (a message's author, a header, a row): a grey bar while it is
 *  being asked for, then "Somebody" / "An agent" if none came (to-do bbd452d5). */
export function PersonName({ pubkey, name }: { pubkey: string; name?: string }) {
  useVersion()
  if (!name && nameLoading(pubkey) && !profiles().get(pubkey)?.name) return <span className="name-skel" role="img" aria-label="Loading" />
  return <>{name || displayName(pubkey)}</>
}

// ---- avatars -----------------------------------------------------------------

const COLORS = ['#d6ff52', '#f89b0e', '#7ee0a1', '#5ec8e5', '#c792ea', '#ff9a8a', '#f2d06b']

/** A person's face. Hovering it always says who it is (Xavier, 18 Dec): their name, or "Open Lina’s
 *  profile" where the face opens it (`opens`). */
export function Avatar({ pubkey, size = 36, opens = false }: { pubkey: string; size?: number; opens?: boolean }) {
  const p = profiles().get(pubkey)
  const name = displayName(pubkey)
  const color = COLORS[parseInt(pubkey.slice(0, 6) || '0', 16) % COLORS.length]
  const pic = agentPicture(pubkey) || p?.picture // SRV-142: the picture its member gave an agent comes first
  return (
    <div className="avatar" title={opens ? (name === 'You' ? 'Open your profile' : `Open ${firstWord(name)}’s profile`) : name} style={{ background: color, width: size, height: size, fontSize: size * 0.42 }}>
      {pic ? <img key={pic} src={pic} alt="" loading="lazy" /> : (name[0] ?? '?').toUpperCase()}
    </div>
  )
}

// ---- media: idb: URLs are files that only exist on this device (demo / not yet uploaded)

const objectUrls = new Map<string, string>()

/** The address to show URL by; undefined while it opens, '' when it can't be opened. */
export function useMediaUrl(url: string) {
  const enc = encryptedMedia.get(url) // §23: a private group's file, encrypted: fetched, opened, shown from memory
  const [src, setSrc] = useState(() => (url.startsWith('idb:') || enc ? objectUrls.get(url) : url))
  useEffect(() => {
    if (enc && !objectUrls.has(url)) {
      let live = true
      void ownFileBytes(url, enc.find((t) => t[0] === 'x')?.[1]).then((b) => openFile(enc, b)).then((o) => {
        if (!live) return
        if (!o.ok) { setSrc(''); return }
        // (only what a page shows safely by its type; anything else as a plain download, never text/html: P3)
        const safe = /^(image|video|audio)\//.test(o.mime) || o.mime === 'application/pdf' ? o.mime : 'application/octet-stream'
        const u = URL.createObjectURL(new Blob([o.plain as BlobPart], { type: safe }))
        objectUrls.set(url, u)
        setSrc(u)
      }, () => { if (live) setSrc('') })
      return () => { live = false }
    }
    if (!url.startsWith('idb:') || objectUrls.has(url)) return
    let live = true
    db().then((d) => d.get('blobs', url.slice(4))).then((b) => {
      if (!b || !live) return
      const u = URL.createObjectURL(b)
      objectUrls.set(url, u)
      setSrc(u)
    })
    return () => { live = false }
  }, [url])
  return src
}

export function MediaItem({ m, onOpen }: { m: Media; /** images: open them in the lightbox instead of a new tab */ onOpen?: () => void }) {
  const src = useMediaUrl(m.url)
  if (src === '') return <div className="file bad">{m.name ? `${m.name}: couldn’t be opened` : 'This file couldn’t be opened'}</div>
  if (!src) return <div className="file">…</div>
  if (isPicture(m.mime, m.name || m.url))
    return (
      <a href={src} target="_blank" rel="noreferrer" onClick={(e) => { if (!onOpen || e.metaKey || e.ctrlKey) return; e.preventDefault(); e.stopPropagation(); onOpen() }}>
        <img src={src} alt={m.name ?? ''} loading="lazy" style={m.w && m.h ? { aspectRatio: `${m.w}/${m.h}` } : undefined} />
      </a>
    )
  if (m.mime.startsWith('video/')) return <video src={src} controls playsInline preload="metadata" />
  if (m.mime.startsWith('audio/')) return <AudioPlayer className="audio" src={src} />
  return (
    <a className="file" href={src} target="_blank" rel="noreferrer" download={m.name}>
      📎 <span>{m.name || m.url.split('/').pop()}</span>
    </a>
  )
}

/** A message's media: its pictures (pictures.ts: one large, several in the DM grid; a tap opens the
 *  viewer), its videos and sound, then its other files as rows. A picture that can't be loaded
 *  falls back to its file row (canvas v179, note n-email-pictures). */
export function MediaGrid({ media, gallery = false }: { media: Media[]; /** a channel's Photos / Files page: every picture as a tile */ gallery?: boolean }) {
  if (!media.length) return null
  const pics = media.filter((m) => isPicture(m.mime, m.name || m.url))
  const videos = media.filter((m) => !pics.includes(m) && m.mime.startsWith('video/'))
  const files = media.filter((m) => !pics.includes(m) && !videos.includes(m))
  return (
    <>
      <Pictures pics={pics} gallery={gallery} />
      {videos.length > 0 && <div className={'media' + (videos.length === 1 ? ' one' : '')}>{videos.map((m) => <MediaItem key={m.url} m={m} />)}</div>}
      {files.map((m) => <div key={m.url} style={{ marginTop: 6 }}><MediaItem m={m} /></div>)}
    </>
  )
}

/** Pictures in a message: one large (its own shape from dim, else 4:3 while it loads); several in ONE
 *  row (MSG-108, Xavier 15 Dec: "keep them in one row and respect their format / proportion. Make them
 *  horizontally scrollable if needed"): one height for all, each its own width/height ratio (imeta dim
 *  before it loads, else the picture's own once loaded; 4:3 meanwhile), no crop, no grid, no +N; the row
 *  scrolls sideways when they don't fit. A tap opens the viewer at that picture. One
 *  that can't be loaded leaves the grid for its row ("Picture · couldn't be opened"), which saves
 *  it (ON_SAVE, else a link to it). */
export function Pictures({ pics, onSave, gallery = false }: { pics: Media[]; onSave?: (m: Media) => void; gallery?: boolean }) {
  const [bad, setBad] = useState<Set<string>>(() => new Set())
  const [open, setOpen] = useState<number | null>(null)
  if (!pics.length) return null
  const good = pics.filter((m) => !bad.has(m.url))
  const failed = pics.filter((m) => bad.has(m.url))
  const fail = (m: Media) => setBad((b) => (b.has(m.url) ? b : new Set(b).add(m.url)))
  return (
    <div className={'pics' + (gallery ? ' wide' : '')}>
      {gallery && good.length > 0 && (
        <div className="media pics-all">{good.map((m, i) => <PictureTile key={m.url} m={m} tile onOpen={() => setOpen(i)} onBad={() => fail(m)} />)}</div>
      )}
      {!gallery && good.length === 1 && <PictureTile m={good[0]} onOpen={() => setOpen(0)} onBad={() => fail(good[0])} />}
      {!gallery && good.length > 1 && (
        <div className="pic-strip" role="group" aria-label={`${good.length} pictures, scroll sideways for more`}>
          {good.map((m, i) => <PictureTile key={m.url} m={m} strip label={`Picture ${i + 1} of ${good.length}`} onOpen={() => setOpen(i)} onBad={() => fail(m)} />)}
        </div>
      )}
      {failed.map((m) => <PictureRow key={m.url} m={m} onSave={onSave} />)}
      {open !== null && good.length > 0 && <Lightbox images={good} start={Math.min(open, good.length - 1)} onClose={() => setOpen(null)} />}
    </div>
  )
}

function PictureTile({ m, tile = false, strip = false, label, onOpen, onBad }: { m: Media; tile?: boolean; /** in the row: its own ratio at the row's height */ strip?: boolean; /** "Picture n of N" */ label?: string; onOpen: () => void; onBad: () => void }) {
  const src = useMediaUrl(m.url)
  // no dim: the picture's own shape once it has loaded
  const [own, setOwn] = useState<string>('')
  useEffect(() => { if (src === '') onBad() }, [src]) // eslint-disable-line react-hooks/exhaustive-deps
  const ratio = m.w && m.h ? `${m.w} / ${m.h}` : own || '4 / 3'
  return (
    <a className={'dm-pic' + (tile ? ' tile' : strip ? ' strip' : ' one')} href={src} target="_blank" rel="noreferrer" aria-label={label ?? (m.name ? `Picture ${m.name}` : 'Picture')}
      style={tile ? undefined : { aspectRatio: ratio }}
      onClick={(e) => { if (!src) { e.preventDefault(); return } if (e.metaKey || e.ctrlKey) return; e.preventDefault(); e.stopPropagation(); onOpen() }}>
      {src ? <img src={src} alt={m.name ?? ''} loading="lazy" onError={onBad} onLoad={(e) => { const i = e.currentTarget; if (!(m.w && m.h) && i.naturalWidth && i.naturalHeight) setOwn(`${i.naturalWidth} / ${i.naturalHeight}`) }} /> : <span className="dm-pic-wait" aria-hidden="true" />}
    </a>
  )
}

/** A picture that couldn't be opened: its kind, name, "Picture · couldn't be opened · size"; a tap saves it. */
export function PictureRow({ m, onSave, busy }: { m: Media; onSave?: (m: Media) => void; busy?: boolean }) {
  const src = useMediaUrl(m.url)
  const inner = (
    <>
      <span className="dm-filebadge" aria-hidden="true">{pictureBadge(m.mime, m.name || m.url)}</span>
      <span className="t"><b>{m.name || 'Picture'}</b><small>Picture · couldn’t be opened{m.size ? ` · ${sizeLabel(m.size)}` : ''}{busy ? ' · opening…' : ''}</small></span>
    </>
  )
  if (onSave) return <button type="button" className="dm-filecard pic-row" onClick={() => onSave(m)} disabled={busy} aria-busy={busy || undefined}>{inner}</button>
  return <a className="dm-filecard pic-row" href={src || undefined} target="_blank" rel="noreferrer" download={m.name}>{inner}</a>
}

// ---- lightbox -------------------------------------------------------------------

/** A message's images, as big as the screen allows. Swipe sideways for the others: the pictures sit
 *  side by side on one strip that follows the finger and glides to the next one on release (a short
 *  flick is enough), with the neighbours already loaded (Xavier, 2026-11-12: it wasn't smooth).
 *  Swipe down, Esc, ✕ or a tap beside the picture closes it; ←/→ and the side buttons on a laptop.
 *  No history entry (‹ never pushes). */
export function Lightbox({ images, start, onClose }: { images: Media[]; start: number; onClose: () => void }) {
  const n = images.length
  const [i, setI] = useState(Math.min(Math.max(start, 0), n - 1))
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null)
  const [glide, setGlide] = useState(false)
  const at = useRef<{ x: number; y: number; t: number; axis: '' | 'x' | 'y'; moved: boolean } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const swiped = useRef(false) // the click after a swipe is not a tap
  const go = (d: number) => { setGlide(true); setI((x) => Math.min(n - 1, Math.max(0, x + d))) }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      else if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'ArrowLeft') go(-1)
    }
    addEventListener('keydown', k, true)
    const was = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { removeEventListener('keydown', k, true); document.body.style.overflow = was }
  }, [n]) // eslint-disable-line react-hooks/exhaustive-deps
  const down = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    at.current = { x: e.clientX, y: e.clientY, t: performance.now(), axis: '', moved: false }
  }
  const move = (e: React.PointerEvent) => {
    const s = at.current
    if (!s) return
    let dx = e.clientX - s.x
    const dy = e.clientY - s.y
    if (!s.axis) {
      if (Math.hypot(dx, dy) < 6) return
      s.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
      s.moved = true
      ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
      setGlide(false)
    }
    if (s.axis === 'x') {
      if ((i === 0 && dx > 0) || (i === n - 1 && dx < 0)) dx /= 3 // the ends give a little, then stop
      setDrag({ dx, dy: 0 })
    } else setDrag({ dx: 0, dy: Math.max(0, dy) })
  }
  const up = (e: React.PointerEvent) => {
    const s = at.current
    at.current = null
    if (!s?.moved) return
    swiped.current = true
    setTimeout(() => { swiped.current = false }, 0)
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    const speed = Math.abs(s.axis === 'x' ? dx : dy) / Math.max(1, performance.now() - s.t) // px per ms
    const w = box.current?.clientWidth ?? innerWidth
    setGlide(true)
    setDrag(null)
    if (s.axis === 'x' && (Math.abs(dx) > w * 0.2 || (speed > 0.35 && Math.abs(dx) > 20))) go(dx < 0 ? 1 : -1)
    else if (s.axis === 'y' && (dy > 140 || (speed > 0.5 && dy > 40))) onClose()
  }
  const cancel = () => { at.current = null; setGlide(true); setDrag(null) }
  const dx = drag?.dx ?? 0, dy = drag?.dy ?? 0
  return createPortal(
    <div ref={box} className="lightbox" role="dialog" aria-modal="true" aria-label={n > 1 ? `Image ${i + 1} of ${n}` : 'Image'}
      style={{ background: `rgba(0, 0, 0, ${1 - Math.min(dy / 400, 0.6)})` }}
      onClickCapture={(e) => { if (swiped.current) { e.stopPropagation(); e.preventDefault() } }}
      onClick={(e) => { const c = (e.target as HTMLElement).classList; if (e.target === e.currentTarget || c.contains('lb-slide') || c.contains('lb-track')) onClose() }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
      <div className={'lb-track' + (glide ? ' glide' : '')} onTransitionEnd={() => setGlide(false)}
        style={{ transform: `translate3d(calc(${-i * 100}% + ${dx}px), ${dy}px, 0)${dy ? ` scale(${1 - Math.min(dy / 1600, 0.15)})` : ''}` }}>
        {images.map((m, k) => (
          <div key={m.url + k} className="lb-slide" aria-hidden={k !== i}>{Math.abs(k - i) <= 1 ? <LightboxImage m={m} /> : null}</div>
        ))}
      </div>
      {/* UI-103 (ui/viewer): ✕ · n of N · Save the picture; who and when at the bottom left, with the way back to the post */}
      <div className="lb-top" style={dy ? { opacity: 0 } : undefined}>
        <button className="lb-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        <span className="lb-n">{n > 1 ? `${i + 1} of ${n}` : ''}</span>
        <LightboxSave key={images[i].url} m={images[i]} />
      </div>
      {n > 1 && <>
        {i > 0 && <button className="lb-nav prev" aria-label="Previous image" onClick={() => go(-1)}>‹</button>}
        {i < n - 1 && <button className="lb-nav next" aria-label="Next image" onClick={() => go(1)}>›</button>}
      </>}
      {images[i].from && <LightboxCaption from={images[i].from!} onClose={onClose} hidden={!!dy} />}
    </div>,
    document.body,
  )
}

/** Save the picture: a download with its name (Photos / the gallery on a phone's browser); a tick once done. */
function LightboxSave({ m }: { m: Media }) {
  const src = useMediaUrl(m.url)
  const [st, setSt] = useState<'' | 'busy' | 'done'>('')
  const save = async () => {
    if (!src || st === 'busy') return
    setSt('busy')
    const name = m.name || decodeURIComponent(m.url.split('/').pop() || 'picture').split('?')[0] || 'picture'
    try {
      const b = await (await fetch(src)).blob()
      const u = URL.createObjectURL(b)
      const a = document.createElement('a'); a.href = u; a.download = /\.[a-z0-9]{2,5}$/i.test(name) ? name : name + '.' + (b.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(u), 10000)
      setSt('done')
    } catch { window.open(src, '_blank', 'noopener'); setSt('') }
  }
  return (
    <button className={'lb-save' + (st === 'done' ? ' done' : '')} aria-label={st === 'done' ? 'Saved' : 'Save the picture'} title={st === 'done' ? 'Saved' : 'Save the picture'}
      disabled={!src || st === 'busy'} aria-busy={st === 'busy' || undefined} onClick={(e) => { e.stopPropagation(); void save() }}>
      {st === 'done' ? <CheckIcon /> : <DownloadIcon />}
    </button>
  )
}

/** Bottom left: the face, who posted it and when, and Go to the message › (closes the viewer, opens the post there). */
function LightboxCaption({ from, onClose, hidden }: { from: NonNullable<Media['from']>; onClose: () => void; hidden: boolean }) {
  const d = new Date(from.at * 1000)
  const today = new Date().toDateString() === d.toDateString()
  return (
    <div className="lb-cap" style={hidden ? { opacity: 0 } : undefined} onClick={(e) => e.stopPropagation()}>
      <Avatar pubkey={from.pubkey} size={36} />
      <span className="w">
        <b>{displayName(from.pubkey)}</b>
        <small>{today ? 'Today ' + fmtTime(from.at) : fmtDay(d) + ' ' + fmtTime(from.at)}</small>
        {from.link && <button className="go" onClick={() => { onClose(); if (location.hash !== from.link) location.hash = from.link! }}>Go to the message ›</button>}
      </span>
    </div>
  )
}

function LightboxImage({ m }: { m: Media }) {
  const src = useMediaUrl(m.url)
  if (!src) return <div className="lb-loading">{src === '' ? 'Couldn’t be opened' : '…'}</div>
  return <img src={src} alt={m.name ?? ''} draggable={false} />
}

// ---- sheet ---------------------------------------------------------------------

/** A bottom drawer (Vaul, what shadcn/ui's Drawer is built on): slide it down, tap outside or
 *  press Escape to close it. */
/** A form's fields kept on this device while it is being written (Xavier, 2026-11-11: like a
 *  message's draft): closing the sheet and opening it again brings them back; `clear` after
 *  sending. KEY null: no draft (editing something that exists). Drafts older than 30 days go. */
export function useFormDraft<T extends object>(key: string | null, initial: () => T): [T, (f: (x: T) => T) => void, () => void] {
  const store = key ? 'osv-form:' + key : ''
  const [v, setV] = useState<T>(() => {
    if (store) try {
      const d = JSON.parse(localStorage.getItem(store) || 'null') as { at: number; v: T } | null
      if (d && Date.now() - d.at < 30 * 86400e3) return { ...initial(), ...d.v }
    } catch { /* none */ }
    return initial()
  })
  const update = (f: (x: T) => T) => setV((x) => {
    const n = f(x)
    if (store) try { localStorage.setItem(store, JSON.stringify({ at: Date.now(), v: n })) } catch { /* full or private */ }
    return n
  })
  const clear = () => { if (store) try { localStorage.removeItem(store) } catch { /* private */ } }
  return [v, update, clear]
}

export function Sheet({ title, onClose, children, hideTitle = false, cancel = false, column, action, discard, done }: {
  title: string; onClose: () => void; children: ReactNode; hideTitle?: boolean
  /** Cancel at the left of its head, the title in the middle */ cancel?: boolean
  /** from 1100 px a column instead of a dialog (FormColumn.tsx, branding/wide-form-*): 'main' takes the item's place, 'side' a 420 column */
  column?: 'main' | 'side'; action?: string; discard?: string; done?: boolean
}) {
  const wide = useWide()
  // the pane it was opened from went under another (the browser's back): it goes with it
  const shown = useOnShow(true), off = useRef(onClose)
  off.current = onClose
  // (a sheet that is a pane covers it itself; one opened from a form's pane that is still sliding away, Edit event ›
  // Tickets, hasn't been in view yet: it stays)
  const seen = useRef(false)
  useEffect(() => { if (shown) seen.current = true; else if (seen.current && !column) off.current() }, [shown])
  if (column) return <FormColumn kind={column} title={title} onClose={onClose} action={action} discard={discard} done={done}>{children}</FormColumn>
  if (wide) return <Modal title={title} hideTitle={hideTitle} cancel={cancel} onClose={onClose}>{children}</Modal>
  return <Suspense fallback={null}><MobileDrawer title={title} hideTitle={hideTitle} cancel={cancel} onClose={onClose}>{children}</MobileDrawer></Suspense>
}

// ---- a popover next to the button that opened it (laptops; to-do 2fd1780f, Xavier: "travel
// distance with the mouse is too high between clicking on add an emoji reaction and picking it"):
// below or above the button, its left or right edge on the button's, kept in the window; an
// outside click or Esc closes it and the focus goes back to the button. Phones keep the sheet.
export type Anchor = { rect: () => DOMRect; el?: HTMLElement; point?: boolean }
let lastAnchor: { a: Anchor; at: number } | null = null
if (typeof addEventListener === 'function') {
  addEventListener('click', (e) => { const b = (e.target as Element | null)?.closest?.('button, [role=button]') as HTMLElement | null; if (b) lastAnchor = { a: { rect: () => b.getBoundingClientRect(), el: b }, at: Date.now() } }, true)
  // a right-click: where the pointer was (no element to give the focus back to)
  addEventListener('contextmenu', (e) => { const x = e.clientX, y = e.clientY; const at = document.activeElement as HTMLElement | null; lastAnchor = { a: { rect: () => new DOMRect(x, y, 0, 0), el: at ?? undefined, point: true }, at: Date.now() } }, true)
}
/** What opened the popover being made now: the button just clicked or the right-click's spot. */
export function takeAnchor(): Anchor | null {
  const l = lastAnchor
  lastAnchor = null
  if (!l || Date.now() - l.at > 1500 || (!l.a.point && !l.a.el?.isConnected)) return null
  return l.a
}

const GAP = 6, EDGE = 8
export function Popover({ title, anchor, onClose, children, hideTitle = true }: { title: string; anchor: Anchor; onClose: () => void; children: ReactNode; hideTitle?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number; above: boolean } | null>(null)
  const place = () => {
    const el = box.current
    if (!el) return
    const r = anchor.rect(), w = el.offsetWidth, h = el.scrollHeight
    const below = innerHeight - r.bottom - GAP - EDGE, above = r.top - GAP - EDGE
    const up = h > below && above > below
    const room = up ? above : below
    const top = up ? Math.max(EDGE, r.top - GAP - Math.min(h, room)) : r.bottom + GAP
    let left = r.left
    if (left + w > innerWidth - EDGE) left = r.right - w
    left = Math.max(EDGE, Math.min(left, innerWidth - EDGE - w))
    setPos({ left, top, maxHeight: room, above: up })
  }
  useLayoutEffect(place, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const prev = anchor.el
    box.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true })
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    const re = () => place()
    addEventListener('pointerdown', down, true); addEventListener('keydown', key, true); addEventListener('resize', re)
    return () => {
      removeEventListener('pointerdown', down, true); removeEventListener('keydown', key, true); removeEventListener('resize', re)
      if (prev?.isConnected) prev.focus({ preventScroll: true }) // back to the button that opened it
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // grows (More emojis): placed again
  useEffect(() => { const el = box.current; if (!el || typeof ResizeObserver !== 'function') return; const o = new ResizeObserver(() => place()); o.observe(el); return () => o.disconnect() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div ref={box} className={'popover' + (pos?.above ? ' above' : '')} role="dialog" aria-label={title}
      style={pos ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight } : { left: -9999, top: 0, visibility: 'hidden' }}>
      {!hideTitle && <h3>{title}</h3>}
      {children}
    </div>, document.body)
}

/** A sheet on a phone; on a laptop, a popover next to ANCHOR when there is one, else the dialog. */
export function SheetOrPopover({ anchor, popoverTitle = false, ...p }: { title: string; onClose: () => void; children: ReactNode; hideTitle?: boolean; anchor: Anchor | null; /** the popover shows its title too (the bell's "Notify me about #x") */ popoverTitle?: boolean }) {
  const wide = useWide()
  if (wide && anchor) return <Popover anchor={anchor} {...p} hideTitle={!popoverTitle} />
  return <Sheet {...p} />
}

/** A sheet's second screen: ‹ and its title on one line (‹ is this sheet's own step, no history). */
export function BackHead({ title, onBack }: { title: string; onBack: () => void }) {
  return <div className="sheet-back-head"><button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>‹</button><h3 aria-hidden="true">{title}</h3></div>
}

const FIRST_INPUT = '[autofocus], input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=submit]):not([type=button]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), select:not([disabled]), [contenteditable="true"]'

/** On a laptop the same content opens as a dialog in the middle (native <dialog>: focus kept
 *  inside, Escape closes, the page behind is inert); a click on the backdrop closes it too. */
function Modal({ title, onClose, children, hideTitle = false, cancel = false }: { title: string; onClose: () => void; children: ReactNode; hideTitle?: boolean; cancel?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    // Focus the first editable input instead of native <dialog>'s default (the X close button).
    const target = d.querySelector<HTMLElement>(FIRST_INPUT)
    if (target) target.focus({ preventScroll: true })
    else d.focus({ preventScroll: true })
    const onCancel = (e: Event) => { e.preventDefault(); closeRef.current() }
    d.addEventListener('cancel', onCancel)
    return () => { d.removeEventListener('cancel', onCancel); if (d.open) d.close() }
  }, [])
  const titleId = useId()
  return createPortal(
    <dialog ref={ref} tabIndex={-1} className="modal" aria-labelledby={titleId}
      onMouseDown={(e) => { if (e.target === ref.current) closeRef.current() }}>
      <div className={'modal-head' + (cancel ? ' cancel-head' : '')}>
        {cancel && <button type="button" className="link" onClick={() => closeRef.current()}>Cancel</button>}
        <h3 id={titleId} className={hideTitle ? 'sr-only' : undefined}>{title}</h3>
        {!cancel && <button type="button" className="modal-close" aria-label="Close" onClick={() => closeRef.current()}><CloseIcon /></button>}
      </div>
      {children}
    </dialog>,
    document.body,
  )
}

/** True on a laptop-wide window: the channel list stays beside the conversation, sheets are dialogs. */
/** ≥ 900 px: channels stay on the left. useWide(WIDE3): ≥ 1100 px, an open thread gets its own column. */
export const WIDE3 = '(min-width: 1100px)'
/** ≥ 1100 px: the columns on the drawing, Today's widgets (Branding canvas, branding/wide-*). */
export const XL = '(min-width: 1100px)'
export function useWide(q = '(min-width: 900px)') {
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    setWide(m.matches)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [q])
  return wide
}

// ---- sync status -----------------------------------------------------------------

/** The sync state as a dot (on your avatar, top right): green synced, orange sending, grey offline / demo. */
export function syncState(): { cls: 'ok' | 'busy' | 'off'; label: string } {
  const queued = unsentItems().length
  if (isLocalOnly()) return { cls: 'off', label: 'Demo: kept on this device' }
  const up = status.relays[BELFRY.groupsRelay] === 'up'
  if (!status.online || !up) return { cls: 'off', label: `Offline${queued ? `, ${queued} to send` : ''}` }
  if (queued) return { cls: 'busy', label: `Sending ${queued}` }
  return { cls: 'ok', label: 'Synced' }
}

export function SyncDot() {
  useVersion()
  const s = syncState()
  return <span className={'sync-dot ' + s.cls} title={s.label} aria-label={s.label} role="status" />
}

// UI-108: one formatter per option set (toLocale…String with options builds a new one at every call: 3 ms each on
// a phone, 300 ms for a conversation of 100 messages); the same text
const fmts = new Map<string, Intl.DateTimeFormat>()
export const fmt = (locale: string | undefined, o: Intl.DateTimeFormatOptions) => {
  const k = (locale ?? '') + JSON.stringify(o)
  let f = fmts.get(k)
  if (!f) { f = new Intl.DateTimeFormat(locale, o); fmts.set(k, f) }
  return f
}
export function fmtTime(ts: number) {
  return fmt(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(ts * 1000))
}

const pad2 = (n: number) => String(n).padStart(2, '0')
/** Format a Date for `<input type="datetime-local">`. */
export const localInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`

/** Shared screen header: optional ‹ back button, title, and trailing actions. */
export function Topbar({ title, onBack, right, left }: { title: ReactNode; onBack?: () => void; right?: ReactNode; left?: ReactNode }) {
  return (
    <div className="topbar">
      {left}
      {onBack && <button className="icon-btn" aria-label="Back" onClick={onBack}>‹</button>}
      <h1>{title}</h1>
      {right}
    </div>
  )
}

/** Shared toggle switch row. */
export function SwitchRow({ title, sub, checked, onChange, disabled, className = 'card switch-row', style }: {
  title: ReactNode; sub?: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; className?: string; style?: React.CSSProperties
}) {
  return (
    <label className={className} style={style}>
      <span><b>{title}</b>{sub ? <small>{sub}</small> : null}</span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

/** Shared confirmation modal/sheet with cancel + confirm actions and inline error display. */
export function ConfirmSheet({ title, onClose, children, confirmLabel, cancelLabel = 'Cancel', danger = false, disabled = false, error, onConfirm }: {
  /** what is asked for in it isn't complete yet */ disabled?: boolean; title: string; onClose: () => void; children?: ReactNode; confirmLabel: string; cancelLabel?: string; danger?: boolean; error?: string; onConfirm: () => unknown
}) {
  return (
    <Sheet title={title} onClose={onClose}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" className="btn ghost" onClick={onClose}>{cancelLabel}</button>
        <Btn className={'btn' + (danger ? ' danger' : '')} disabled={disabled} onClick={onConfirm}>{confirmLabel}</Btn>
      </div>
    </Sheet>
  )
}

/** "14:05", "Yesterday", "Mon", "Sat 19 Dec", "19 Dec 2025" */
/** UI-104: a list's time. */
export function listWhen(ts: number): string {
  const d = new Date(ts * 1000), now = new Date()
  if (d.toDateString() === now.toDateString()) return fmtTime(ts)
  const y = new Date(now); y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  if (+now - +d < 6 * 864e5) return fmt('en-GB', { weekday: 'short' }).format(d)
  return fmt('en-GB', { weekday: d.getFullYear() === now.getFullYear() ? 'short' : undefined, day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }).format(d).replace(',', '')
}

export function fmtDay(d: Date) {
  const today = new Date()
  const y = new Date(today)
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return fmt(undefined, d.getFullYear() === today.getFullYear()
    ? { weekday: 'long', day: 'numeric', month: 'long' }
    : { day: 'numeric', month: 'long', year: 'numeric' }).format(d)
}


// ---- buttons that lock while their work runs -------------------------------------------------
// A tap is answered at once (the button dims and shows a spinner) and can't be sent twice: Form
// and Btn stay busy until the promise their handler returns settles. main.tsx also swallows a
// second tap on the same button within 600 ms, for the handlers that return nothing.

export function useBusy(): [boolean, (fn: () => unknown) => Promise<void>] {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const run = async (fn: () => unknown) => {
    if (lock.current) return
    lock.current = true
    let done = false
    // only show it when the work isn't instant (no flicker on local actions)
    const t = setTimeout(() => { if (!done && alive.current) setBusy(true) }, 0)
    try { await fn() } finally {
      done = true; clearTimeout(t); lock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return [busy, run]
}

type FormProps = Omit<FormHTMLAttributes<HTMLFormElement>, 'onSubmit' | 'children'> & {
  onSubmit?: (e: FormEvent<HTMLFormElement>) => unknown
  /** UI-70, a one-field form: Enter anywhere on the screen = the main button (when it is enabled), not
   *  only with the cursor in the field (a field filled in by a link, a phone that skipped autofocus) */
  enterAnywhere?: boolean
  children?: ReactNode | ((busy: boolean) => ReactNode)
}
export function Form({ onSubmit, children, enterAnywhere, ...rest }: FormProps) {
  const [busy, run] = useBusy()
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!enterAnywhere) return
    const on = (e: KeyboardEvent) => {
      const f = ref.current
      if (e.key !== 'Enter' || e.isComposing || e.defaultPrevented || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !f) return
      const t = e.target as HTMLElement | null
      if (t && f.contains(t)) return // the browser's own implicit submission
      if (t && t.closest('textarea, button, a, select, input, [contenteditable], dialog, [role=dialog]')) return
      const main = f.querySelector<HTMLButtonElement>('button:not([type=button]), input[type=submit]')
      if (!main || main.disabled || f.getAttribute('aria-busy')) return
      e.preventDefault(); f.requestSubmit(main)
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [enterAnywhere])
  return (
    <form {...rest} ref={ref} aria-busy={busy || undefined} {...(busy ? { inert: '' } : {})}
      onSubmit={(e) => { e.preventDefault(); void run(() => onSubmit?.(e)) }}>
      {typeof children === 'function' ? children(busy) : children}
    </form>
  )
}

type BtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onClick?: (e: MouseEvent<HTMLButtonElement>) => unknown }
export function Btn({ onClick, disabled, children, ...rest }: BtnProps) {
  const [busy, run] = useBusy()
  return <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy || undefined} onClick={(e) => void run(() => onClick?.(e))}>{children}</button>
}

// ---- errors: never a white screen ----------------------------------------------------------

const RELOADED = 'osv-reloaded-at'
/** Load the page again for a newer version, at most once a minute (no loops). */
export function reloadOnce(): boolean {
  try {
    const at = Number(sessionStorage.getItem(RELOADED) || 0)
    if (Date.now() - at < 60_000) return false
    sessionStorage.setItem(RELOADED, String(Date.now()))
  } catch { /* private mode: reload anyway */ }
  location.reload()
  return true
}
const isChunkError = (e: unknown) => /dynamically imported module|Importing a module script failed|module script|Failed to fetch dynamically|error loading dynamically|ChunkLoadError|MIME type/i.test(String((e as Error)?.message ?? e))

/** Catches what a part of the screen throws: a code chunk from an older version reloads the page
 *  once; anything else shows a line (the whole app: with a Reload button) instead of blanking. */
export class Guard extends Component<{ children: ReactNode; whole?: boolean; fallback?: ReactNode }, { error: unknown }> {
  state = { error: null as unknown }
  static getDerivedStateFromError(error: unknown) { return { error } }
  componentDidCatch(error: unknown) {
    console.error('caught:', error)
    if (isChunkError(error)) reloadOnce()
  }
  render() {
    if (!this.state.error) return this.props.children
    if (!this.props.whole) return this.props.fallback ?? <p className="hint pad-x">This part could not be shown. <button className="link" onClick={() => location.reload()}>Reload</button></p>
    return (
      <div className="screen"><div className="empty" role="alert">
        <p><b>Something went wrong.</b></p>
        <p className="hint">{isChunkError(this.state.error) ? 'A new version is out.' : String((this.state.error as Error)?.message ?? this.state.error).slice(0, 200)}</p>
        <button className="btn" onClick={() => location.reload()}>Reload</button>
      </div></div>
    )
  }
}

// ---- dev mode: admins see the raw Nostr events (Me → Developer mode), on this device only ----
const DEV = 'osv-dev-mode'
export const devMode = () => { try { return localStorage.getItem(DEV) === '1' } catch { return false } }
export const setDevMode = (on: boolean) => { try { if (on) localStorage.setItem(DEV, '1'); else localStorage.removeItem(DEV) } catch { /* private mode */ } }
