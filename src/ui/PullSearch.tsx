// The search of a list, hidden until the list is pulled down at its top (UI-113, Xavier 24 Dec: "Contacts should hide by default the
// search", "Pulling the list of threads should also reveal the search"). A finger pulls; a mouse's wheel or a trackpad going up at the
// top does the same; the Tab key reaches it too. Once there it stays while something is typed; empty, it goes with the next scroll down.
import { useEffect, useState, type RefObject } from 'react'

const FAR = 60 // px pulled
export function PullSearch({ scroller, value, onChange, label }: { scroller: RefObject<HTMLDivElement | null>; value: string; onChange: (v: string) => void; label: string }) {
  const [shown, setShown] = useState(false)
  const [pull, setPull] = useState(0)
  const on = shown || !!value
  useEffect(() => {
    const el = scroller.current
    if (!el || on) return
    let from: { x: number; y: number } | null = null, far = 0, wheel = 0
    const down = (e: TouchEvent) => { from = el.scrollTop <= 0 && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; far = 0 }
    const move = (e: TouchEvent) => {
      if (!from) return
      const dx = e.touches[0].clientX - from.x, dy = e.touches[0].clientY - from.y
      if (!far && Math.abs(dx) > Math.abs(dy)) { from = null; return } // sideways: the pane's
      far = dy > 0 ? Math.min(dy, 120) : 0
      setPull(far)
    }
    const up = () => { if (from && far >= FAR) setShown(true); from = null; far = 0; setPull(0) }
    const turn = (e: WheelEvent) => { wheel = el.scrollTop <= 0 && e.deltaY < 0 ? wheel - e.deltaY : 0; if (wheel >= FAR) setShown(true) }
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchmove', move, { passive: true })
    el.addEventListener('touchend', up)
    el.addEventListener('touchcancel', up)
    el.addEventListener('wheel', turn, { passive: true })
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', up); el.removeEventListener('wheel', turn) }
  }, [scroller, on])
  useEffect(() => {
    const el = scroller.current
    if (!el || !shown || value) return
    const gone = () => { if (el.scrollTop > 160 && !el.contains(document.activeElement)) { const h = el.querySelector<HTMLElement>('.pull-search')?.offsetHeight ?? 0; setShown(false); requestAnimationFrame(() => { el.scrollTop -= h }) } }
    el.addEventListener('scroll', gone, { passive: true })
    return () => el.removeEventListener('scroll', gone)
  }, [scroller, shown, value])
  return (
    <>
      {pull > 0 && !on && <div className="pull-hint" style={{ height: pull }} aria-hidden="true">{pull >= FAR ? 'Release to search' : 'Pull to search'}</div>}
      <div className={'pad-x dir-search pull-search' + (on ? '' : ' hid')}>
        <input className="input" type="search" placeholder={label} aria-label={label} value={value} onFocus={() => setShown(true)} onChange={(e) => onChange(e.target.value)} />
      </div>
    </>
  )
}
/** Every word of Q is in TEXT (accents and capitals don't count). */
const plain = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const hasWords = (text: string, q: string) => { const t = plain(text); return plain(q).split(/\s+/).filter(Boolean).every((w) => t.includes(w)) }
