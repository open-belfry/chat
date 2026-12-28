// The search of a list (UI-113): always there, the first thing in the list, and out of sight above its top at first: one scrolls up to it, as
// in any iPhone list (Xavier, 28 Dec: "It shouldn't be pull to search. Search should always be there. It's just that is hidden behind the
// top bar and so the user need to scroll to reveal it"). Let go with less than half of it on show, it goes back; else it stands whole.
import { useLayoutEffect, useRef } from 'react'

/** Stands first in the element that scrolls. */
export function PullSearch({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const row = useRef<HTMLDivElement>(null), now = useRef(value)
  now.current = value
  useLayoutEffect(() => {
    const r = row.current, el = r?.parentElement // (the list itself: its own ref isn't set yet)
    if (!el || !r) return
    el.classList.add('has-search')
    // a short list (or one that isn't there yet) gets just enough room under it to scroll the search away
    const own = document.createRange(), tall = () => Math.ceil(r.getBoundingClientRect().height)
    let placed = false
    const fill = () => {
      const h = tall()
      if (!h || !el.clientHeight) return // (a pane that isn't on show yet)
      own.selectNodeContents(el) // (its own content, not the room)
      const end = own.getBoundingClientRect().bottom - el.getBoundingClientRect().top + el.scrollTop + (parseFloat(getComputedStyle(el).paddingBottom) || 0)
      el.style.setProperty('--search-room', Math.max(0, Math.ceil(el.clientHeight + h - end)) + 'px')
      if (!placed) { placed = true; if (!inUse()) el.scrollTop = h } // out of sight at first
    }
    const inUse = () => !!now.current || r.contains(document.activeElement)
    let finger = false, t: ReturnType<typeof setTimeout> | undefined
    const settle = () => { const h = tall(), y = el.scrollTop; if (finger || inUse() || y <= 0 || y >= h) return; el.scrollTo({ top: y < h / 2 ? 0 : h, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }
    const soon = () => { clearTimeout(t); t = setTimeout(settle, 140) }
    const down = () => { finger = true; clearTimeout(t) }, up = () => { finger = false; soon() }
    fill()
    const size = new ResizeObserver(fill), kids = new MutationObserver(() => { for (const c of el.children) size.observe(c); fill() })
    size.observe(el); for (const c of el.children) size.observe(c)
    kids.observe(el, { childList: true })
    el.addEventListener('scroll', soon, { passive: true }); el.addEventListener('touchstart', down, { passive: true }); el.addEventListener('touchend', up); el.addEventListener('touchcancel', up)
    return () => { clearTimeout(t); size.disconnect(); kids.disconnect(); el.removeEventListener('scroll', soon); el.removeEventListener('touchstart', down); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', up); el.classList.remove('has-search'); el.style.removeProperty('--search-room') }
  }, [])
  const top = () => { const el = row.current?.parentElement; if (el) el.scrollTop = 0 }
  return (
    <div ref={row} className="pad-x dir-search pull-search">
      <input className="input" type="search" placeholder={label} aria-label={label} value={value} onFocus={top} onChange={(e) => { onChange(e.target.value); top() }} />
    </div>
  )
}
/** Every word of Q is in TEXT (accents and capitals don't count). */
const plain = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const hasWords = (text: string, q: string) => { const t = plain(text); return plain(q).split(/\s+/).filter(Boolean).every((w) => t.includes(w)) }
