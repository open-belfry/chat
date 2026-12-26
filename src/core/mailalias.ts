// A channel's e-mail address and whether it is reachable by e-mail (Belfry mailalias.py, docs/mail.md
// "A channel's address"; CH-128 "Reachable by e-mail", Xavier 22 Dec). Never in an event: the belfry's own.
//   POST /mail-alias {channel}                   → {channel, alias, address, custom, may_set, on?, may_turn?}
//   POST /mail-alias {channel, on: true|false}   → the same (403 not_allowed, 409 archived turning on)
//   POST /mail-alias {channel, check: "<x>"}     → {state: available|taken|invalid|reserved, alias}
//   POST /mail-alias {channel, alias: "<x>"|null} → the same as the first (belfry admins only)
// No "on" in the answer: an older belfry (or Odoo): the settings stay as they were before CH-128.
// Any member or agent of the belfry may read it; only the changes ask for rights; guests get 403 (no address, no
// e-mail reply, as before). The last answer per channel is kept on the device and refreshed when the channel opens
// (belfry, 23 Dec); never read: the address shows as before and nothing is hidden on a guess.
import { reading } from './guestmode'
import { BELFRY, PRIMARY } from '../config'
import { isLocalOnly, signedFetch } from './sync'
import { group, mailLocal } from './model'

export interface MailAlias {
  alias: string; address: string; custom: boolean; maySet: boolean
  /** undefined: this belfry doesn't know the switch (show the settings as before) */
  on?: boolean; mayTurn: boolean
}
export type AliasCheck = 'available' | 'taken' | 'invalid' | 'reserved'

export type AliasError = 'not_allowed' | 'archived' | 'invalid' | 'taken' | 'reserved' | 'unknown_channel' | 'unsupported' | 'signer' | 'offline' | 'failed'
export const ALIAS_ERRORS: Record<AliasError, string> = {
  not_allowed: 'Only the channel’s admins can change this.',
  archived: 'This channel is archived. Unarchive it first.',
  invalid: 'Use letters, digits, dots, dashes or underscores, 30 at most.',
  taken: 'That address is taken.',
  reserved: 'That address is kept for the belfry.',
  unknown_channel: 'This channel doesn’t exist on the belfry.',
  unsupported: 'This belfry can’t change addresses.',
  signer: 'The belfry couldn’t check the names just now. Try again in a moment.',
  offline: 'No connection to the belfry. Try again.',
  failed: 'That did not work. Try again.',
}
export class AliasFailed extends Error { constructor(public code: AliasError) { super(ALIAS_ERRORS[code]) } }

const KEY = (channel: string) => 'belfry-mail-alias:' + channel
const known = new Map<string, MailAlias>()
const fresh = new Set<string>() // asked this page
function keep(channel: string, a: MailAlias) {
  known.set(channel, a)
  try { localStorage.setItem(KEY(channel), JSON.stringify(a)) } catch { /* full or private */ }
}
function kept(channel: string): MailAlias | undefined {
  if (known.has(channel)) return known.get(channel)
  try { const a = JSON.parse(localStorage.getItem(KEY(channel)) || 'null') as MailAlias | null; if (a && typeof a.address === 'string') { known.set(channel, a); return a } } catch { /* none */ }
  return undefined
}
const asking = new Map<string, Promise<MailAlias | null>>()
const refused = new Set<string>() // 403 / unsupported: don't ask again this page
const listeners = new Set<() => void>()
export const onMailAlias = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
const changed = () => listeners.forEach((f) => f())

function take(d: Record<string, unknown>): MailAlias | null {
  if (typeof d.address !== 'string') return null
  return { alias: String(d.alias ?? ''), address: d.address, custom: !!d.custom, maySet: !!d.may_set, on: typeof d.on === 'boolean' ? d.on : undefined, mayTurn: !!d.may_turn }
}

async function call(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (isLocalOnly()) return demo(body)
  let r: Response
  try { r = await signedFetch(`${BELFRY.api}/mail-alias`, 'POST', body) } catch { throw new AliasFailed('offline') }
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok) throw new AliasFailed((String(d.error) in ALIAS_ERRORS ? d.error : 'failed') as AliasError)
  return d
}

/** What the belfry says about CHANNEL now (cached); null when it won't say (not allowed, older belfry). */
export function mailAlias(channel: string): MailAlias | undefined { return kept(channel) }
/** Ask the belfry once per page per channel (again: ask anyway); the kept answer meanwhile. */
export function loadMailAlias(channel: string, again = false): Promise<MailAlias | null> {
  if (!again && fresh.has(channel)) return Promise.resolve(kept(channel) ?? null)
  if (!again && refused.has(channel)) return Promise.resolve(null)
  if (reading()) return Promise.resolve(null) // a guest who only reads may not ask, and asking would open the Join sheet over what they came to read
  const was = asking.get(channel)
  if (was) return was
  fresh.add(channel)
  const p = call({ channel }).then((d) => { const a = take(d); if (a) { keep(channel, a); changed() } return a })
    .catch((e) => { if (e instanceof AliasFailed && e.code !== 'offline' && e.code !== 'failed') refused.add(channel); return null })
    .finally(() => asking.delete(channel))
  asking.set(channel, p)
  return p
}

/** Off for sure: the belfry said `on: false`. Unknown, or an older belfry: not off (the address shows as before). */
export const mailOff = (channel: string) => kept(channel)?.on === false

export async function setMailOn(channel: string, on: boolean): Promise<MailAlias | null> {
  const a = take(await call({ channel, on }))
  if (a) { keep(channel, a); changed() }
  return a
}
export async function checkAlias(channel: string, wanted: string): Promise<{ state: AliasCheck; alias: string }> {
  const d = await call({ channel, check: wanted })
  const s = String(d.state)
  return { state: (['available', 'taken', 'invalid', 'reserved'].includes(s) ? s : 'invalid') as AliasCheck, alias: String(d.alias ?? wanted) }
}
export async function setAlias(channel: string, alias: string | null): Promise<MailAlias | null> {
  const a = take(await call({ channel, alias }))
  if (a) { keep(channel, a); changed() }
  return a
}

// ---- demo (no belfry): the same answers on this device. window.demoMailAlias.set(channel, {...}) lets a test
// start from a state (on: false, an older belfry without `on`, not an admin) ------------------------------
const demoState = new Map<string, { alias: string; custom: boolean; on?: boolean }>()
const demoOpts = { maySet: true, mayTurn: true, noSwitch: false }
const RESERVED = new Set(['postmaster', 'abuse', 'bounces', 'admin', 'root', 'www', 'mail'])
function demo(body: Record<string, unknown>): Record<string, unknown> {
  const channel = String(body.channel ?? '')
  const g = group(channel)
  const derived = g ? mailLocal(g) : channel // as the belfry: the plain slug when it reaches the channel, else its id
  const cur = demoState.get(channel) ?? { alias: derived, custom: false, on: true }
  const norm = (x: unknown) => String(x ?? '').trim().toLowerCase().replace(new RegExp('@' + PRIMARY.replace(/\./g, '\\.') + '$'), '')
  const state = (w: string): AliasCheck => !/^[a-z0-9][a-z0-9._-]{0,29}$/.test(w) ? 'invalid' : RESERVED.has(w) ? 'reserved' : [...demoState.entries()].some(([c, s]) => c !== channel && s.alias === w) ? 'taken' : 'available'
  if ('check' in body) { const w = norm(body.check); return { state: state(w), alias: w } }
  if ('on' in body) {
    if (!demoOpts.mayTurn) throw new AliasFailed('not_allowed')
    demoState.set(channel, { ...cur, on: !!body.on })
  } else if ('alias' in body) {
    if (!demoOpts.maySet) throw new AliasFailed('not_allowed')
    if (body.alias === null) demoState.set(channel, { ...cur, alias: derived, custom: false })
    else { const w = norm(body.alias), s = state(w); if (s !== 'available') throw new AliasFailed(s); demoState.set(channel, { ...cur, alias: w, custom: true }) }
  }
  const s = demoState.get(channel) ?? cur
  return { channel, alias: s.alias, address: `${s.alias}@${PRIMARY}`, custom: s.custom, may_set: demoOpts.maySet, ...(demoOpts.noSwitch ? {} : { on: s.on ?? true, may_turn: demoOpts.mayTurn }) }
}
if (typeof window !== 'undefined') (window as unknown as { demoMailAlias: unknown }).demoMailAlias = {
  set: (channel: string, s: { alias?: string; custom?: boolean; on?: boolean }) => { demoState.set(channel, { alias: s.alias ?? channel, custom: !!s.custom, on: s.on }); known.delete(channel); fresh.delete(channel); refused.delete(channel); try { localStorage.removeItem(KEY(channel)) } catch { /* private */ } changed() },
  opts: (o: Partial<typeof demoOpts>) => { Object.assign(demoOpts, o); for (const c of [...known.keys(), ...demoState.keys()]) try { localStorage.removeItem(KEY(c)) } catch { /* private */ } known.clear(); fresh.clear(); refused.clear(); changed() },
}

/** The address to show for a channel: the belfry's answer when known, else LOCAL@PRIMARY as before. */
export const channelAddress = (channel: string, local: string) => kept(channel)?.address ?? `${local}@${PRIMARY}`
