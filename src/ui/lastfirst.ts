// UI-108 (e) (the lead, 23 Dec): a long conversation or feed opens with its newest rows, a screen and a half of them; the
// older ones are drawn just after it has slid in, above, without moving what is on show. All at once when it opens on
// a message, or comes back to a place further up (ALL).
import { useEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

export const FIRST_ROWS = 20
const AFTER = 280 // the slide takes 220 ms (Phone.tsx)

/** The first of TOTAL rows to draw now, for the conversation KEY. */
export function useLastFirst(key: string, total: number, all: boolean, scroller: RefObject<HTMLElement>): number {
  const [, draw] = useState(0)
  const whole = useRef<string | null>(null) // the conversation whose rows are all drawn: never fewer again
  if (all || total <= FIRST_ROWS) whole.current = key
  const partial = whole.current !== key
  useEffect(() => {
    if (!partial) return
    const t = setTimeout(() => {
      const el = scroller.current
      const below = el ? el.scrollHeight - el.scrollTop : 0
      whole.current = key
      flushSync(() => draw((n) => n + 1))
      if (el) el.scrollTop = el.scrollHeight - below
    }, AFTER)
    return () => clearTimeout(t)
  }, [key, partial, scroller])
  return partial ? total - FIRST_ROWS : 0
}
