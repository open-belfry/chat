// The second look at old-style private messages (docs/encrypted.md §25; the lead, 26 Dec, the same on both phones). Builds before this one
// remembered a message as seen for good after ONE failed opening, whatever had failed (the signer busy, signed out). Once per account and
// browser the old-style envelopes of the last 30 days are opened again; one whose message isn't here goes back to the normal reading,
// with all of its rules (dm.ts). Slowly: each takes two signer calls, and what the person does goes first.
import type { NostrEvent } from 'nostr-tools'
import { kvGet, kvSet } from './db'
import { notice } from './notice'

export interface LookDeps {
  /** the normal catch-up is done, and the relay and the signer can be reached */
  ready: () => boolean
  me: () => string
  /** the envelopes already remembered as seen, in any order */
  seen: () => { id: string; created_at: number }[]
  open: (id: string) => Promise<NostrEvent | null>
  /** ERR proves that this one can never be opened */
  never: (id: string, err: string) => boolean
  /** a message (not a receipt or a reaction) of the last 30 days that isn't here */
  missed: (r: NostrEvent) => boolean
  /** give it back to the normal reading, here and in this browser's other tabs */
  again: (id: string) => void
  /** read again, whatever came of it */
  settled: (id: string) => boolean
  /** who wrote it, when it is shown now and isn't mine */
  from: (rid: string) => { key: string; name: string } | undefined
}
interface State { until: number; at?: [number, string]; found: [string, string][]; opened: number; failed: number; done?: boolean; back?: number }

const KV = 'dm-old-look1', DAY = 86400, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
let state: State | undefined, touched = 0
/** For Diagnostics: undefined when it never ran here. */
export const oldLook = () => state

/** "3 private messages that this app had missed are back: Lina Moreau, Tom." */
export function backWords(n: number, names: string[]): string {
  const more = names.length - 3, who = names.slice(0, 3).join(', ') + (more > 0 ? ` and ${more} other${more === 1 ? '' : 's'}` : '')
  return `${n} private message${n === 1 ? '' : 's'} that this app had missed ${n === 1 ? 'is' : 'are'} back: ${who}.`
}

let running = false
export async function startOldLook(d: LookDeps) {
  if (running) return
  running = true
  for (const k of ['pointerdown', 'keydown', 'wheel', 'touchmove']) window.addEventListener(k, () => { touched = Date.now() }, { passive: true, capture: true })
  const all = () => look(d, d.me())
  try { await (navigator.locks?.request ? navigator.locks.request('belfry-old-look-' + d.me(), all) : all()) } // (another tab has it: this one waits, and finds it done)
  catch { /* goes on at the next page load, where it was */ }
}

async function look(d: LookDeps, self: string) {
  const calm = async () => { while (d.me() === self && (!d.ready() || Date.now() - touched < 2000)) await sleep(1000); if (d.me() !== self) throw new Error('another account') }
  let s = await kvGet<State>(KV)
  if (s?.done) { state = s; return }
  await calm()
  s = state = s ?? { until: Math.floor(Date.now() / 1000), found: [], opened: 0, failed: 0 }
  const keep = () => kvSet(KV, s)
  // newest first; where it was is a date and an id, so what arrives meanwhile changes nothing. The outer date is moved back by up to two days
  const after = (e: { id: string; created_at: number }) => !s.at || e.created_at < s.at[0] || (e.created_at === s.at[0] && e.id < s.at[1])
  const todo = d.seen().filter((e) => e.created_at <= s.until && e.created_at >= s.until - 32 * DAY && after(e)).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1))
  for (const [i, e] of todo.entries()) {
    for (let n = 1; ; n++) {
      await calm()
      try {
        const r = await d.open(e.id)
        s.opened++
        if (r && r.created_at >= s.until - 30 * DAY && d.missed(r)) { s.found.push([e.id, r.id]); await keep(); d.again(e.id) }
        break
      } catch (x) {
        if (d.never(e.id, String(x))) { s.opened++; break }
        if (n >= 3) { s.failed++; break }
        await sleep(20_000 * n)
      }
    }
    s.at = [e.created_at, e.id]
    if (i % 5 === 4) { await keep(); await sleep(300) }
  }
  await keep()
  for (let n = 0; n < 60 && !s.found.every(([id]) => d.settled(id)); n++) await sleep(2000)
  const back = [...new Set(s.found.map(([, rid]) => rid))].map(d.from).filter((x) => !!x)
  s.done = true; s.back = back.length
  await keep()
  if (back.length) notice(backWords(back.length, [...new Map(back.map((b) => [b.key, b.name])).values()]))
}
