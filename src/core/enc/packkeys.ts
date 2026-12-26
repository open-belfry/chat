// Group keys that came in a key pack (vectors/group-key-packs.json, shared with iOS and Android; pure). A pack is made by another device of
// mine; whether the group is mine is said by the groups relay only: one complete answer, on the connection it signed me in on, with the
// group's list signed by the relay itself. Until then a key is set aside: it opens nothing, is shown nowhere and given to nobody. Judged
// once: held for good, or dropped for good (per pack: a new pack is judged anew). A key that came in the group's own envelope always stays.

export interface PackRec { K: string; conv: string; group?: boolean; mine: boolean; claimed?: string; /** came in a pack: not judged yet, or judged and held */ pack?: 'new' | 'held' }
/** 'in': the group's list names me; 'out': it doesn't, or the group is there and no list is shown to me; 'unknown': nothing about it. */
export type Place = 'in' | 'out' | 'unknown'
export const groupOfKey = (k: { conv: string }) => k.conv.replace(/^g:/, '')

export class PackKeys<R extends PackRec> {
  /** K → what was set aside, and the pack it came in */
  readonly aside = new Map<string, { rec: R; from: string }>()
  /** "<pack>:<K>" dropped */
  readonly dropped = new Set<string>()
  constructor(private held: Map<string, R>, /** the group's own envelope of this key: here and good; here, but its maker's devices aren't known yet; or none */ private envelope: (k: R) => 'good' | 'waits' | 'none') {}
  /** From pack FROM. True: it has to be judged. */
  take(from: string, rec: R): boolean {
    if (this.held.has(rec.K) || this.dropped.has(from + ':' + rec.K)) return false
    this.aside.set(rec.K, { rec: { ...rec, pack: 'new' }, from })
    return true
  }
  /** The group's own envelope gave K: it is no pack's key any more. */
  enveloped(K: string) { this.aside.delete(K); const k = this.held.get(K); if (k) delete k.pack }
  /** At the start: what an earlier version held and only a pack ever brought (nobody's own envelope here, no set claimed by its maker) is
   *  set aside like any other, until it is judged. */
  setAsideOld(): string[] {
    const old = [...this.held.values()].filter((k) => !!k.group && !k.mine && k.pack !== 'held' && !k.claimed && this.envelope(k) !== 'good')
    for (const k of old) { this.held.delete(k.K); this.aside.set(k.K, { rec: { ...k, pack: 'new' }, from: 'before' }) }
    return old.map((k) => k.K)
  }
  /** The groups to ask about. */
  asks(): string[] { return [...new Set([...this.aside.values()].map((a) => groupOfKey(a.rec)))] }
  /** PLACE: complete answers only; a group that isn't in it had none, and nothing is decided. */
  judge(place: Map<string, Place>): { held: R[] } {
    const got: R[] = []
    for (const [K, { rec, from }] of this.aside) {
      const env = this.envelope(rec)
      if (env === 'waits') continue // whatever the list says: judged by its envelope, once that can be
      const at = env === 'good' ? 'in' : place.get(groupOfKey(rec))
      if (!at || at === 'unknown') continue
      this.aside.delete(K)
      if (env === 'good') got.push({ ...rec, pack: undefined }); else if (at === 'in') got.push({ ...rec, pack: 'held' }); else this.dropped.add(from + ':' + K)
    }
    return { held: got }
  }
  /** What a pack of mine may give; null: a group had no complete answer, so nothing is sent. */
  gives(place: Map<string, Place>): R[] | null {
    const l = [...this.held.values()].filter((k) => k.group)
    return l.some((k) => !place.has(groupOfKey(k))) ? null : l.filter((k) => place.get(groupOfKey(k)) === 'in')
  }
}
