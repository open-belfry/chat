// The phone layout: the page, and the channel drawer underneath it on the left (drawer.ts).
// Opening slides the page to the right (250 ms, decelerating) and the drawer in from a little
// to the left; closing reverses it (200 ms, accelerating). The drawer follows a finger dragging it
// shut, and closes past a third of its width or on a quick flick.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { navDir } from './common'
import { keepPlaces, putPlaces } from './places-back'
import { ChannelList } from './Chat'
import { closeDrawer } from './drawer'

/** The screen on top in the page (a note's reading view comes after its channel). */
const topScreen = (main: HTMLElement | null) => [...(main?.querySelectorAll(':scope > .screen, :scope > .phone-page > .screen') ?? [])].at(-1) ?? null

export function Phone({ children, open, at, current, section, bar }: { children: ReactNode; open: boolean; /** the route on show */ at: string; current?: string; section?: string; /** the bottom bar (Places.tsx), at a place's root */ bar?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLDivElement>(null)
  // only one side takes taps and focus (React 18 has no inert prop)
  useEffect(() => {
    if (drawerRef.current) drawerRef.current.inert = !open
    if (mainRef.current) mainRef.current.inert = open
  }, [open])
  // focus: into the drawer when it opens, back to ☰ when it closes
  // UI-107, UI-109 (Xavier 23 Dec): a screen that opens slides in from the right, going back slides it in from the
  // left; every screen, from here. In the commit that shows the new screen, before its first paint: it never stands
  // still first, and what loads later (Suspense) fills in while it moves. Not when: a tab of the bottom bar was
  // tapped (another place, not something opening: goTab), the drawer was open (closing it moves the page already), the route
  // moved within the screen on show (a message in this channel), iOS Safari slid it itself (navDir() is 'none'
  // then), or less motion was asked for.
  const last = useRef({ at, open })
  const seen = useRef<Element | null>(null)
  // the screen on show before this commit (read while rendering: the page still holds it)
  const left = useRef('')
  if (last.current.at !== at && left.current !== at) { left.current = at; seen.current = topScreen(mainRef.current); keepPlaces(last.current.at, seen.current) }
  useLayoutEffect(() => {
    const before = last.current
    last.current = { at, open }
    if (before.at === at) return
    left.current = ''
    putPlaces(at, topScreen(mainRef.current))
    if (before.open || open) return
    const dir = navDir()
    if (dir === 'none') return
    const screen = (r: string) => r.replace(/\/m\/[^/]+$/, ''), place = (r: string) => r.split('/').slice(0, 2).join('/')
    if (screen(before.at) === screen(at) || (topScreen(mainRef.current) === seen.current && place(before.at) === place(at))) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const el = mainRef.current?.querySelector<HTMLElement>(':scope > .phone-page') ?? mainRef.current
    if (dir === 'back') el?.animate?.([{ transform: 'translateX(-30%)', opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0, 0, 0.2, 1)' })
    else el?.animate?.([{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0, 0, 0.2, 1)' })
  })
  const was = useRef(open)
  useEffect(() => {
    if (open && !was.current) drawerRef.current?.querySelector<HTMLElement>('.drawer-close')?.focus({ preventScroll: true })
    if (!open && was.current) root.current?.querySelector<HTMLElement>('.phone-main .menu-btn')?.focus({ preventScroll: true })
    was.current = open
  }, [open])
  // drag to close
  useEffect(() => {
    const el = root.current
    if (!el || !open) return
    let x0 = 0, y0 = 0, t0 = 0, dx = 0, dragging = false, decided = false
    const width = () => drawerRef.current?.offsetWidth ?? 300
    const setX = (v: number) => el.style.setProperty('--drag', `${v}px`)
    const start = (e: TouchEvent) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = e.timeStamp; dx = 0; dragging = false; decided = false }
    const move = (e: TouchEvent) => {
      // a channel held to be moved (Categories.tsx) takes the finger: not a drag of the drawer
      if (e.defaultPrevented && !dragging) { decided = true; return }
      const t = e.touches[0]
      const mx = t.clientX - x0, my = t.clientY - y0
      if (!decided) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return
        decided = true
        dragging = mx < 0 && Math.abs(mx) > Math.abs(my) // a horizontal drag to the left; else it's a scroll
        if (dragging) el.classList.add('dragging')
      }
      if (!dragging) return
      e.preventDefault()
      dx = Math.min(0, Math.max(-width(), mx))
      setX(dx)
    }
    const end = (e: TouchEvent) => {
      if (!dragging) return
      el.classList.remove('dragging')
      el.style.removeProperty('--drag')
      const v = dx / Math.max(1, e.timeStamp - t0) // px per ms
      if (dx < -width() / 3 || v < -0.5) closeDrawer()
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [open])
  return (
    <div ref={root} className={'phone' + (open ? ' drawer-open' : '')}>
      <aside ref={drawerRef} className="drawer" aria-label="Channels" aria-hidden={!open}>
        <ChannelList side drawer current={current} section={section} />
      </aside>
      <div ref={mainRef} className={'phone-main' + (bar ? ' with-bar' : '')}>
        {bar ? <><div className="phone-page">{children}</div>{bar}</> : children}
      </div>
      <div className="drawer-shade" onClick={() => closeDrawer()} aria-hidden="true" />
    </div>
  )
}
