// The menu that comes down from under a top bar: one component for the open to-do (CH-131) and for a
// channel, a group, a conversation and Notes to myself (CH-133, "the same menu as the to-do's"). The bar
// toggles it (a tap on its title or on the caret at its right end); a tap on the dimmed screen or Esc
// closes it. No grab bar, no levels, no drag. It is as tall as what it holds, at most the room under the
// bar (then it scrolls inside). On a laptop, `right` makes it a 420 px card at the bar's right end.
// Rows: MenuRow, with one icon column of a fixed width so every label starts at one edge.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRightIcon } from './icons'

export function DropHead({ open, onClose, bar, label, right, className, children }: {
  open: boolean; onClose: () => void
  /** the top bar (its title and caret call the owner's toggle) */
  bar: ReactNode
  label?: string
  /** laptop: a 420 px card at the bar's right end (CH-133) */
  right?: boolean
  className?: string
  /** rendered only while open */
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(0)
  const [room, setRoom] = useState(0)
  useLayoutEffect(() => {
    if (!open) { setH(0); return }
    const m = () => {
      const p = panel.current, b = box.current
      if (!p || !b) return
      const r = Math.max(160, (window.visualViewport?.height ?? innerHeight) - b.getBoundingClientRect().top - 12)
      setRoom(r)
      setH(Math.min(p.scrollHeight, r))
    }
    m()
    const ro = typeof ResizeObserver === 'function' && panel.current ? new ResizeObserver(m) : null
    if (ro && panel.current) ro.observe(panel.current)
    addEventListener('resize', m)
    return () => { ro?.disconnect(); removeEventListener('resize', m) }
  }, [open])
  useEffect(() => {
    if (!open) return
    // Esc closes the top layer only: a sheet opened from the menu first, then the menu
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.sheet, dialog[open], .popover')) onClose() }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [open, onClose])
  return (
    <div className={'chead tc-chead drop-head lvl' + (open ? 1 : 0) + (right ? ' drop-right' : '') + (className ? ' ' + className : '')}>
      {bar}
      <div ref={box} className="chead-panel drop-panel" style={{ height: h }} aria-hidden={!open}>
        <div className="drop-scroll" style={{ maxHeight: room || undefined }}>
          <div ref={panel} className="tc-whomenu" role="menu" aria-label={label}>{open && children}</div>
        </div>
      </div>
      {open && <div className="tc-scrim" aria-hidden="true" onClick={onClose} />}
    </div>
  )
}

/** A row of a drop menu: icon, words, what is on the right (a value, ›) */
export function MenuRow({ icon, label, sub, value, chev, danger, onClick, className }: { icon: ReactNode; label: string; /** a quiet second line */ sub?: string; value?: ReactNode; chev?: boolean; danger?: boolean; onClick: () => void; className?: string }) {
  return <button type="button" className={'act tc-mrow' + (danger ? ' danger' : '') + (className ? ' ' + className : '')} role="menuitem" onClick={onClick}><span className="ico">{icon}</span><span className="l">{label}{sub && <small>{sub}</small>}</span>{value !== undefined && value !== '' && <span className="v">{value}</span>}{chev && <ChevronRightIcon />}</button>
}
