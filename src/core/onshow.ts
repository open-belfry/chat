// What counts as read in a feed that mixes channels (docs/panes.md rule 11; vectors/read-on-show.json, shared with iOS and
// Android; pure). A message is seen once it stood on show for a second: half of it, or half the height of the list for a long
// one, with the app in front and nothing over the feed. A channel is read up to the newest of ITS messages that were seen,
// never past one that names me and was neither seen nor read before.

export const ON_SHOW_MS = 1000
export interface Drawn { id: string; height: number; /** how much of it is inside the list */ visible: number }
export interface Said { id: string; channel: string; at: number }

export class OnShow {
  private since = new Map<string, number>()
  readonly seen = new Set<string>()
  /** The feed as it is at NOW. True when a message was seen that wasn't before. */
  look(now: number, front: boolean, drawn: Drawn[], viewport: number): boolean {
    const on = new Set(front ? drawn.filter((d) => d.height > 0 && d.visible >= Math.min(d.height, viewport) / 2).map((d) => d.id) : [])
    for (const id of this.since.keys()) if (!on.has(id)) this.since.delete(id)
    let more = false
    for (const id of on) {
      if (this.seen.has(id)) continue
      const from = this.since.get(id)
      if (from === undefined) this.since.set(id, now)
      else if (now - from >= ON_SHOW_MS) { this.seen.add(id); this.since.delete(id); more = true }
    }
    return more
  }
  /** Something stands on show and its second runs. */
  waiting(): boolean { return this.since.size > 0 }
  /** Up to where each channel is read by what was seen: only the marks past READ_TO. NAMED: the messages that name me;
   *  `isNew` says which were not read before (its channel's mark, or the list of mentions). Asked again whenever
   *  something is seen or read: a mention seen at last frees the newer ones it held back. */
  marks(messages: Said[], named: Said[], isNew: (m: Said) => boolean, readTo: (channel: string) => number): Map<string, number> {
    const top = new Map<string, number>()
    for (const m of messages) if (this.seen.has(m.id)) top.set(m.channel, Math.max(top.get(m.channel) ?? 0, m.at))
    for (const m of named) { const at = top.get(m.channel); if (at !== undefined && m.at <= at && !this.seen.has(m.id) && isNew(m)) top.set(m.channel, m.at - 1) }
    for (const [ch, at] of top) if (at <= readTo(ch)) top.delete(ch)
    return top
  }
}

/** A conversation, a thread, the list of mentions: whether what stands in it is read NOW. SHOWS: at least half its width, the
 *  app in front. Opened by the person: as soon as it shows. Uncovered (what lay over it closed or moved, the app came back
 *  to the front): a second later. */
export class OpenReads {
  private opened = true
  private from: number | undefined
  /** The person opens it (a row, a link, a notification), also when it was open under others already. */
  open() { if (this.from === undefined) this.opened = true }
  look(now: number, shows: boolean): boolean {
    if (!shows) { this.from = undefined; return false }
    if (this.from === undefined) { this.from = this.opened ? now - ON_SHOW_MS : now; this.opened = false }
    return now - this.from >= ON_SHOW_MS
  }
}
