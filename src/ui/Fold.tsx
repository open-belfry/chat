// A message folded: at its `---` line (MSG-111, lib/fold.ts), and a long one after eight lines (MSG-92; Xavier, 25 Dec: "long messages
// are not by default collapsed. There should be a show more."). The caller draws <FoldHead>, then (open) the thin rule and the rest, and
// puts `more` where "Show more" belongs: after the message's pictures. What was opened stays open until the app is closed.
import { useState, type ReactNode } from 'react'
import { foldAt, isLong } from '../lib/fold'

const opened = new Set<string>()
export interface Fold { head: string; rest: string; open: boolean; /** its head is too long to show whole now */ cut: boolean; more: ReactNode }
/** WHICH: the message (its id), so that two with the same words don't open together. */
export function useFold(text: string, which = text): Fold | null {
  const [, redraw] = useState(0)
  const f = foldAt(text) ?? { head: text, rest: '' }, long = isLong(f.head), open = opened.has(which)
  if (!f.rest && !long) return null
  return {
    ...f, open, cut: long && !open,
    more: <button type="button" className="fold-more" aria-expanded={open} onClick={(e) => {
      e.stopPropagation()
      const row = e.currentTarget.closest('.msg, .dm, .pin-row')
      if (open) { opened.delete(which); if (row && row.getBoundingClientRect().top < 0) requestAnimationFrame(() => row.scrollIntoView({ block: 'start' })) } else opened.add(which)
      redraw((n) => n + 1)
    }}>{open ? 'Show less' : 'Show more'}</button>,
  }
}
export const FoldHead = ({ f, children }: { f: Fold; children: ReactNode }) => (f.cut ? <div className="fold-cut">{children}</div> : <>{children}</>)
export const FoldRule = () => <hr className="fold-rule" />
