// The sliding panes with React in them (Xavier, 24 Dec). engine.js owns where every pane is and how it moves; React draws
// what is in each (a portal per pane). The address and the panes say the same thing, always:
//   the address changes (a tap, a link, back and forward) → routes.ts says which panes that is → the engine goes there;
//   a pane is slid away by hand or closed with its ‹      → the address becomes what is on top.
// Every history entry keeps the strip it was (history.state.strip), so back, forward and a reload find the same panes.
import { closePart, part, takeSingle, tellAt } from '../../multi/frame'
import { createContext, memo, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Panes, type PaneSize } from './engine.js'
import './panes.css'
import './panes-app.css'
import { Guard, PaneEl, PaneTurn, paneHooks, PaneRoute, wentBack } from '../common'
import { replaceHash } from '../../core/nav'
import { onAccessInfo } from '../../core/access'
import { keepSize, keyOf, parse, sizeOf, stepsAlone, stepsFor, write, type Route, isPlace } from './routes'

type Open = { el: HTMLElement; key: string; route: Route }
const EngineCtx = createContext<Panes | null>(null)
let engine: Panes | null = null
/** Is NODE in a pane nobody reads now (more than half under others, a phone's screen underneath)? What is written there stays unread. */
export const covered = (node: Element | null | undefined) => { const p = node?.closest<HTMLElement>('.pane'); return !!p && (p.inert || p.style.contentVisibility === 'hidden' || p.hasAttribute('data-mostly-under')) }

const same = (a: Route[], b: Route[]) => a.length === b.length && a.every((r, i) => keyOf(r) === keyOf(b[i]))
const isForm = (k: string) => k.startsWith('form:')

/** A pane's content is drawn again when its own address changes, or by itself: not each time another pane moves. */
const Body = memo(function Body({ route, render, next, el }: { el: HTMLElement; route: string; render: (r: Route, next?: Route) => ReactNode; next?: string }) {
  const turn = useRef(0), had = useRef(next)
  const [, said] = useState(0) // belfry.json read again: who is an agent, an admin
  useEffect(() => onAccessInfo(() => said((n) => n + 1)), [])
  if (had.current && !next) turn.current++
  had.current = next
  return (
    <PaneEl.Provider value={el}><PaneRoute.Provider value={route}><PaneTurn.Provider value={turn.current}>
      <Guard fallback={<div className="screen"><div className="empty">This can’t be shown.</div></div>}>
        <Suspense fallback={<div className="screen" />}>{render(parse(route), next ? parse(next) : undefined)}</Suspense>
      </Guard>
    </PaneTurn.Provider></PaneRoute.Provider></PaneEl.Provider>
  )
})

export function PaneStage({ render, menu, folded, onDepth, children }: {
  render: (r: Route, next?: Route) => ReactNode; menu: HTMLElement | null; folded: boolean
  /** how many panes are on top, and the place they belong to */ onDepth: (n: number, place: Route) => void
  children?: ReactNode
}) {
  const stage = useRef<HTMLDivElement>(null)
  const [eng, setEng] = useState<Panes | null>(null)
  const [open, setOpen] = useState<Open[]>([])
  const live = useRef(new Map<HTMLElement, Open>())
  const busy = useRef(false) // the address leads: what the engine tells meanwhile is not a hand's doing
  // the last tap: which pane it was in, kept from that moment (a menu's row is gone by the time its page opens)
  const from = useRef<{ pane: HTMLElement | null; menu: boolean; keys: string[]; at: number } | null>(null)
  const depth = useRef(onDepth)
  depth.current = onDepth

  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const all = live.current
    const draw = () => setOpen([...all.values()])
    const routeOf = (key: string) => [...all.values()].reverse().find((o) => o.key === key)?.route ?? parse(key)
    const strip = (keys: string[]) => keys.filter((k) => k && !isForm(k)).map(routeOf)
    const make = (r: Route) => {
      const box = document.createElement('div')
      box.className = 'pane-app'
      all.set(box, { el: box, key: keyOf(r), route: r })
      return box
    }
    let known: Route[] = [] // the strip the address stands for; a form's pane that goes away changes nothing about it
    const remember = (steps: Route[]) => { known = steps; try { history.replaceState({ ...(history.state ?? {}), movedFrom: undefined, strip: steps.map(write) }, '') } catch { /* sandboxed */ } }
    const tell = () => {
      for (const o of all.values()) o.el.toggleAttribute('data-root', p.keysTo(o.el).length < 2)
      const l = strip(p.keys); depth.current(p.list.length, l[0] ?? ['home'])
      tellAt(write(l.at(-1) ?? ['home']), l.length < 2 && isPlace(l[0] ?? ['home']))
    }

    /** The address → the panes. */
    const follow = () => {
      const r = parse(location.hash), kept = (history.state?.strip as string[] | undefined)?.map(parse)
      const src = from.current && performance.now() - from.current.at < 2500 ? strip(from.current.keys) : []
      const top = strip(p.keys)
      const steps = kept?.length && keyOf(kept.at(-1)!) === keyOf(r.length ? r : ['home']) ? [...kept.slice(0, -1), r.length ? r : ['home']]
        : src.length ? stepsFor(r, src) : stepsAlone(r, from.current?.menu ? [] : top)
      if (part() && steps.length > 1 && !isPlace(r) && takeSingle()) steps.splice(0, steps.length - 1)
      if (part() && steps.length > 1 && isPlace(steps[0])) steps.shift() // the shell's own list is its place (multi/frame.ts)
      // the pane on show has another address now (core/nav.ts movedTo): the same pane, nothing slides
      const moved = history.state?.movedFrom as string | undefined, it = moved ? all.get(p.last!) : undefined
      if (it && it.key === keyOf(parse(moved!))) { it.key = keyOf(r); it.route = r; p.rename(it.el, it.key) }
      busy.current = true
      // the same pane, another part of it (a message of this channel, a topic)
      for (const s of steps) for (const o of all.values()) if (o.key === keyOf(s) && write(o.route) !== write(s)) o.route = s
      p.to(steps.map((s) => ({ key: keyOf(s), size: sizeOf(s) })), (st) => make(steps.find((s) => keyOf(s) === st.key)!), { back: wentBack() })
      if (!wentBack()) p.last?.dispatchEvent(new Event('belfry-pane-opened')) // by the person: what is in it is read once half of it is out
      busy.current = false
      remember(steps); draw(); tell()
    }

    const p = new Panes(el, {
      menu, folded, bar: '.topbar, .place-head, .fc-head, .chead-bar, .nv-bar', oneBelow: 900, peek: 26, deep: 5, menuW: { wide: 232, narrow: 60 },
      on: {
        closed: (x) => { all.delete(x); draw() },
        rest: () => dispatchEvent(new Event('belfry-panes-rest')),
        covers: () => dispatchEvent(new Event('belfry-panes-covers')),
        sized: (x, w) => { const o = all.get(x); if (o) keepSize(o.route, w) },
        /** The panes → the address: one was slid away, or a place came out from the menu. */
        change: () => {
          if (busy.current) return
          const now = strip(p.keys)
          if (!now.length) return
          const was = known
          if (!same(now, was)) {
            const to = '#/' + write(now.at(-1)!), shorter = now.length < was.length || p.one
            busy.current = true
            if (shorter && paneHooks.before() === to) { known = now; busy.current = false; paneHooks.stepBack(); return } // the entry before is it: one step back, no new one
            if (to !== location.hash) { if (shorter) replaceHash(to); else location.hash = to }
            remember(now)
            busy.current = false
          }
          draw(); tell()
        },
      },
    })
    engine = p
    const onHash = () => { if (busy.current) return; flushSync(follow) }
    // a tap in a sheet, a menu or the picture viewer comes from the pane that opened it
    const tap = (e: Event) => {
      const t = e.target as Element, own = t.closest?.('.pane, .pane-menu, .pane-tabs')
      if (!own && from.current) { from.current.at = performance.now(); return }
      const pane = t.closest?.<HTMLElement>('.pane') ?? null
      from.current = { pane, menu: !!own && !pane, keys: pane ? p.keysTo(pane) : [], at: performance.now() }
    }
    for (const t of ['pointerdown', 'keydown', 'click']) document.addEventListener(t, tap, true)
    addEventListener('hashchange', onHash)
    // ‹ in a pane slides that pane back in, wherever it was opened from
    paneHooks.close = () => {
      const x = from.current && performance.now() - from.current.at < 2500 ? from.current.pane : p.last
      if (!x || !live.current.has(x)) return false
      const keys = p.keysTo(x)
      if (keys.length < 2) return closePart()
      p.close(x)
      return true
    }
    follow()
    setEng(p)
    return () => {
      for (const t of ['pointerdown', 'keydown', 'click']) document.removeEventListener(t, tap, true)
      removeEventListener('hashchange', onHash)
      paneHooks.close = () => false
      p.destroy(); all.clear(); if (engine === p) engine = null
    }
  }, [menu]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (eng && eng.folded !== folded) eng.fold(folded) }, [eng, folded])

  const top = eng ? eng.keys : []
  return (
    <EngineCtx.Provider value={eng}>
      <div ref={stage} className="pane-stage" />
      {open.map((o) => {
        const i = top.indexOf(o.key), n = i >= 0 ? open.find((x) => x.key === top[i + 1]) : undefined
        return createPortal(<Body el={o.el} route={write(o.route)} next={n && write(n.route)} render={render} />, o.el, o.key + ':' + idOf(o.el))
      })}
      {children}
    </EngineCtx.Provider>
  )
}
const ids = new WeakMap<HTMLElement, number>()
let nextId = 0
const idOf = (el: HTMLElement) => { let n = ids.get(el); if (!n) ids.set(el, (n = ++nextId)); return n }

/** A menu's place tapped: out over the rest, with what was open there; again, back in (the engine's go). A phone's tabs: the place itself. */
export function goPlace(r: Route) {
  const key = keyOf(r)
  if (engine && !engine.one && engine.isPlace(key)) engine.go(key, () => document.createElement('div'))
  else location.hash = '#/' + write(r)
}

/** On a phone such a pane is one step of the browser's history too: its back gesture slides the pane away, nothing else. */
type FormState = { pane?: number }
const inForm = () => !!(history.state as FormState | null)?.pane
/** ‹ of a form's pane. */
export const closePane = (done: () => void) => { if (inForm()) history.back(); else done() } // popstate closes it

/** A form that opens as a pane of its own right of what it was opened from (FormColumn.tsx); not part of the address. */
export function useFormPane(size: PaneSize, onClosed: () => void): HTMLElement | null {
  const eng = useContext(EngineCtx) ?? engine
  const [box, setBox] = useState<HTMLElement | null>(null)
  const off = useRef(onClosed)
  off.current = onClosed
  useLayoutEffect(() => {
    if (!eng) return
    const el = document.createElement('div')
    el.className = 'pane-app pane-form'
    const n = ++nextId
    eng.open(el, { ...size, key: 'form:' + n, focus: false })
    setBox(el)
    if (eng.one) try { history.pushState({ ...(history.state ?? {}), pane: n }, '') } catch { /* sandboxed */ }
    const pop = () => { if ((history.state as FormState | null)?.pane !== n) off.current() }
    addEventListener('popstate', pop)
    const mo = new MutationObserver(() => { if (!el.isConnected) { mo.disconnect(); off.current() } }) // slid away by hand
    if (el.parentElement) mo.observe(el.parentElement, { childList: true })
    return () => {
      mo.disconnect(); removeEventListener('popstate', pop); eng.close(el)
      if ((history.state as FormState | null)?.pane === n) try { history.replaceState({ ...history.state, pane: undefined }, '') } catch { /* sandboxed */ }
    }
  }, [eng]) // eslint-disable-line react-hooks/exhaustive-deps
  return box
}
