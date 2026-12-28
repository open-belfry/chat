// Town of all communities: which messages stood on show for a second (docs/panes.md rule 11, core/onshow.ts as in a community's own town
// square). The shell only says so to the page the message came from; that page decides what is read by it and writes the mark.
import { useEffect, useRef, type RefObject } from 'react'
import { OnShow } from '../core/onshow'

/** At least half of LIST is free: the app in front, no page, menu or sheet over it. */
function free(list: HTMLElement) {
  if (document.visibilityState !== 'visible' || list.closest('[inert]')) return false
  const b = list.getBoundingClientRect()
  if (!b.width || !b.height) return false
  const at = [[.5, .5], [.2, .2], [.8, .2], [.2, .8], [.8, .8]].filter(([x, y]) => list.contains(document.elementFromPoint(b.left + b.width * x, b.top + b.height * y)))
  return at.length >= 3
}
/** ROWS: the ids drawn, joined (a change looks again). SAY: seen just now, by community. */
export function useTownSeen(scroller: RefObject<HTMLElement | null>, on: boolean, rows: string, say: (domain: string, l: { id: string; ch: string }[]) => void) {
  const shown = useRef(new OnShow()), tell = useRef(say)
  tell.current = say
  useEffect(() => {
    const list = scroller.current
    if (!on || !list) return
    const look = () => {
      const box = list.getBoundingClientRect(), s = shown.current, before = new Set(s.seen)
      const drawn = [...list.querySelectorAll<HTMLElement>('[data-said]')].map((x) => { const r = x.getBoundingClientRect(); return { x, id: x.dataset.of + ' ' + x.dataset.said, height: r.height, visible: Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) } }).filter((d) => d.visible > 0)
      if (!s.look(performance.now(), free(list), drawn, box.height)) return
      const by = new Map<string, { id: string; ch: string }[]>()
      for (const { id, x } of drawn) if (s.seen.has(id) && !before.has(id)) by.set(x.dataset.of!, [...(by.get(x.dataset.of!) ?? []), { id: x.dataset.said!, ch: x.dataset.ch! }])
      for (const [d, l] of by) tell.current(d, l)
    }
    look()
    const t = setInterval(look, 250)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look) }
  }, [on, rows]) // eslint-disable-line react-hooks/exhaustive-deps
}
