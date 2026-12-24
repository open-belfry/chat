import { useEffect, useRef } from 'react'

/** The one way to filter a list: a row of chips, one picked at a time; tapping the picked one again goes back to the first (All). */
export function Filters<T extends string>({ label, items, on, onPick, end }: { label: string; items: { k: T; label: string; news?: boolean }[]; on: T; onPick: (k: T) => void; end?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // the picked one is always in view, however it was picked
  useEffect(() => { const b = box.current, c = b?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (b && c && (c.offsetLeft < b.scrollLeft || c.offsetLeft + c.offsetWidth > b.scrollLeft + b.clientWidth)) b.scrollLeft = c.offsetLeft - b.clientWidth / 3 }, [on, items.length])
  return (
    <div ref={box} className="filters" role="group" aria-label={label} data-no-drag>
      {items.map((x) => <button key={x.k} type="button" className="fchip" aria-pressed={on === x.k} onClick={() => onPick(on === x.k ? items[0].k : x.k)}>{x.label}{x.news && <i className="pm-dot" aria-label="something new" />}</button>)}
      {end}
    </div>
  )
}
/** The parts of one thing (an event's Updates, Chat, Attendees, Photos). */
export function PartTabs<T extends string>({ label, items, on, onPick }: { label: string; items: { k: T; label: string; n?: number }[]; on: T; onPick: (k: T) => void }) {
  return (
    <div className="part-tabs" role="tablist" aria-label={label} data-no-drag>
      {items.map((x) => <button key={x.k} type="button" role="tab" aria-selected={on === x.k} onClick={() => onPick(x.k)}>{x.label}{!!x.n && <small>{x.n}</small>}</button>)}
    </div>
  )
}
