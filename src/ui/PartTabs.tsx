/** The parts of one thing (an event's Updates, Chat, Attendees, Photos). */
export function PartTabs<T extends string>({ label, items, on, onPick }: { label: string; items: { k: T; label: string; n?: number }[]; on: T; onPick: (k: T) => void }) {
  return (
    <div className="part-tabs" role="tablist" aria-label={label} data-no-drag>
      {items.map((x) => <button key={x.k} type="button" role="tab" aria-selected={on === x.k} onClick={() => onPick(x.k)}>{x.label}{!!x.n && <small>{x.n}</small>}</button>)}
    </div>
  )
}
