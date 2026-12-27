// What I am on this belfry, from the belfry itself (POST /api/v1/whois for my key: member · guest ·
// agent), never from the event history alone (a member who once came in through a card or a guest
// link keeps a guest join in that channel's history: Xavier on belfry.brussels, 25 Nov, saw the guest
// Today, the Apply card and the guest bar while he is a steward). Asked at start and after a sign-in;
// the last answer is kept per key so the first paint is right too. A member's stale guest-link info
// (localStorage) goes once whois says member.
import { guestInfo, setGuestInfo } from './auth'
import { touch } from './store'
import { takeAgentCare } from './access'
import { isLocalOnly, me, signedFetch } from './sync'
import { BELFRY } from '../config'

export type Role = 'member' | 'guest' | 'agent'
const KEY = (pk: string) => 'belfry-role:' + pk
let role: { pk: string; role: Role } | null = null

/** My role on this belfry as it last answered, or undefined (not asked yet, offline the first time). */
export function myRole(): Role | undefined {
  const pk = me()
  if (!pk) return undefined
  if (role?.pk === pk) return role.role
  try { const v = localStorage.getItem(KEY(pk)); if (v === 'member' || v === 'guest' || v === 'agent') { role = { pk, role: v }; return v } } catch { /* private mode */ }
  return undefined
}

/** Ask the belfry again (start, sign-in, back to the app). Nothing changes when it can't answer. */
export async function refreshMyRole(): Promise<void> {
  const pk = me()
  if (!pk || isLocalOnly()) return
  let v: unknown
  const at = Date.now()
  try {
    const r = await signedFetch(`${BELFRY.api}/whois`, 'POST', { pubkeys: [pk] })
    if (!r.ok) return
    const d = (await r.json().catch(() => null)) as { people?: Record<string, unknown> } | null
    v = d?.people?.[pk]
  } catch { return }
  if ((v !== 'member' && v !== 'guest' && v !== 'agent') || me() !== pk) return
  saidAt.set(pk, at); none.delete(pk)
  applyRole(v)
}

/** Told each time the belfry says I am a member: what only a member's session runs starts then, not at the next opening (27 Dec: a guest who
 *  became a member with the chat open had no encryption, and their messages waited). */
const memberHere = new Set<() => void>()
export const onMember = (f: () => void) => { memberHere.add(f); return () => { memberHere.delete(f) } }
/** The belfry's answer for my key: kept, and a member's leftover guest-link info dropped (the demo's
 *  window.demoRole drives this too). */
export function applyRole(v: Role) {
  const pk = me()
  if (!pk) return
  let changed = role?.pk !== pk || role.role !== v
  role = { pk, role: v }
  try { localStorage.setItem(KEY(pk), v) } catch { /* private mode */ }
  if (v === 'member' && guestInfo()) { setGuestInfo(null); changed = true } // (a guest link's info from before: not mine any more)
  if (changed) touch()
  if (v === 'member') for (const f of memberHere) f()
}

// ---- other people's roles, from the same belfry answer (the lead, 25 Nov: older guests' joins carry no
// ["guest", …] tag, so the history can't tell; the tag is only the fallback while whois hasn't answered)
const roles = new Map<string, Role>()
const asked = new Set<string>()
/** When the belfry last said what somebody is: the moment it was ASKED, on this page load only (a kept role has none). */
const saidAt = new Map<string, number>()
const ROLE_FRESH_MS = 60_000
/** Keys the belfry's latest answer left out (§25): no guests, whatever an old tag or a kept role says, until it names them again. */
const none = new Set<string>()
export const roleNone = (pk: string) => none.has(pk)
/** The belfry said what PK is within the last minute. */
export const roleSaid = (pk: string) => { const age = Date.now() - (saidAt.get(pk) ?? -Infinity); return age >= 0 && age < ROLE_FRESH_MS }
/** docs/encrypted.md §25, a guest's word must be fresh: true when the belfry said what every one of PKS is within the last minute,
 *  asking now where it didn't (a key it leaves out is no guest: roleNone). False: no answer. Their roles are up to date after. */
export async function askRoles(pks: string[], ms = 5000): Promise<boolean> {
  const mine = me()
  const need = [...new Set(pks)].filter((pk) => !roleSaid(pk))
  if (!need.length) return true
  if (!mine || isLocalOnly()) return false
  const ask = async () => {
    for (let i = 0; i < need.length; i += 100) {
      const batch = need.slice(i, i + 100), at = Date.now()
      const r = await signedFetch(`${BELFRY.api}/whois`, 'POST', { pubkeys: batch })
      if (!r.ok || me() !== mine) return
      const d = (await r.json().catch(() => null)) as { people?: Record<string, unknown> } | null
      if (me() !== mine || !d?.people || typeof d.people !== 'object') return // (no answer to this question)
      let any = false
      for (const k of batch) {
        const v = d?.people?.[k]
        saidAt.set(k, at)
        if (v !== 'member' && v !== 'guest' && v !== 'agent') { if (!none.has(k)) { none.add(k); any = true } continue }
        none.delete(k)
        if (k === mine) applyRole(v); else if (roles.get(k) !== v) { roles.set(k, v); any = true }
      }
      if (any) touch()
    }
  }
  await Promise.race([ask().catch(() => {}), new Promise((r) => setTimeout(r, ms))])
  return me() === mine && need.every(roleSaid)
}
let queue = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined
/** PK's role as the belfry said it, or undefined (asked in the background: a batch a moment later). */
export function roleOf(pk: string): Role | undefined {
  if (pk === me()) return myRole()
  const r = roles.get(pk)
  if (r || asked.has(pk) || isLocalOnly() || !/^[0-9a-f]{64}$/.test(pk)) return r
  asked.add(pk)
  queue.add(pk)
  if (!timer) timer = setTimeout(() => { void flush() }, 300)
  return undefined
}
async function flush() {
  timer = undefined
  const batch = [...queue].slice(0, 100)
  queue = new Set([...queue].slice(100))
  if (queue.size && !timer) timer = setTimeout(() => { void flush() }, 300)
  if (!batch.length || !me()) return
  const at = Date.now()
  try {
    const r = await signedFetch(`${BELFRY.api}/whois`, 'POST', { pubkeys: batch })
    if (!r.ok) { batch.forEach((k) => asked.delete(k)); return }
    const d = (await r.json().catch(() => null)) as { people?: Record<string, unknown>; agent_descriptions?: unknown; agent_pictures?: unknown } | null
    takeAgentCare(d, batch) // SRV-142: the pictures and descriptions of the agents among them
    let any = false
    for (const k of batch) { const v = d?.people?.[k]; if (v === 'member' || v === 'guest' || v === 'agent') { roles.set(k, v); saidAt.set(k, at); none.delete(k); any = true } }
    if (any) touch()
  } catch { batch.forEach((k) => asked.delete(k)) } // (offline: asked again next time it's needed)
}
