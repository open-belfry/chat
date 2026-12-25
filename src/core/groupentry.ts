// Somebody comes into a closed or private group, or comes back to one: what was written there before they were in, or while they were out,
// was not shown to them, but the read marks say that everything older was read. So the group is read from its beginning each time
// (MSG-115; the last case from Android, 25 Dec: taken out, and in again later). Two signs: the member list has me and didn't before; or an
// act that let me in, newer than what I noted (belfry-encryption, 25 Dec: taken out and put back while this app was closed, both lists have me).
import { note, setNote } from './catchup'
import { groups } from './model'
import { all, nowS, subscribe, tag } from './store'
import { isLocalOnly, me, readGroup } from './sync'

/** group → up to when an act that let me in is known */
const KEY = 'groups-in'
const PUT = 9000, ASKED = 9021
export function noteGroupsIn() {
  const mine = me()
  if (!mine || isLocalOnly()) return
  const was = note<Record<string, number>>(KEY), now: Record<string, number> = {}, read: string[] = []
  const inside = new Set(groups().filter((g) => (g.closed || g.inviteOnly) && (g.members.has(mine) || g.admins.has(mine))).map((g) => g.id)), acts = new Map<string, number>()
  for (const e of all()) {
    if (!(e.kind === PUT ? e.tags.some((t) => t[0] === 'p' && t[1] === mine) : e.kind === ASKED && e.pubkey === mine)) continue
    const h = tag(e, 'h')
    if (h && inside.has(h)) acts.set(h, Math.max(acts.get(h) ?? 0, e.created_at))
  }
  for (const h of inside) {
    const known = was?.[h], act = acts.get(h) ?? 0
    if (known !== undefined && act <= known) { now[h] = known; continue }
    now[h] = Math.max(nowS() - 300, act) // (this device's clock may run ahead: at most one reading too many)
    if (was) read.push(h) // (the first time: the first read brings them all)
  }
  if (was && !read.length && Object.keys(was).length === inside.size) return
  setNote(KEY, now)
  for (const h of read) readGroup(h)
}
let started = false
export function startGroupEntry() {
  if (started) return
  started = true
  let t: ReturnType<typeof setTimeout> | null = null
  subscribe(() => { t ??= setTimeout(() => { t = null; noteGroupsIn() }, 1000) })
  noteGroupsIn()
}
