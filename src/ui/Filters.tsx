/** The one way to filter a list: a row of chips, one picked at a time; tapping the picked one again goes back to the first (All). */
export function Filters<T extends string>({ label, items, on, onPick, end }: { label: string; items: { k: T; label: string; news?: boolean }[]; on: T; onPick: (k: T) => void; end?: React.ReactNode }) {
  return (
    <div className="filters" role="group" aria-label={label} data-no-drag>
      {items.map((x) => <button key={x.k} type="button" className="fchip" aria-pressed={on === x.k} onClick={(e) => { onPick(on === x.k ? items[0].k : x.k); e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' }) }}>{x.label}{x.news && <i className="pm-dot" aria-label="something new" />}</button>)}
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
