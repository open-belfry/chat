// New message of the app for all communities: what one community's page does for the shell (wire.ts 'who', 'group'). The shell lists the
// contacts; who an address is, and making a group, is asked of the one community it is about, with this page's own key.
import { BELFRY, isOwnDomain } from '../config'
import { admit, createPod } from '../core/actions'
import { relayAdmin, setGroupRole } from '../core/checkin'
import { convFor, LookupFailed } from '../core/dm'
import { isGuest } from '../core/invite'
import { displayName, profiles } from '../core/model'
import { lookupOutside, outsideHere } from '../core/outside'
import { reading } from '../core/guestmode'
import { directory } from '../core/requests'
import { outboxItems } from '../core/store'
import { me, signedFetch } from '../core/sync'
import { faceOf } from '../ui/common'
import { amGuest } from '../ui/Places'
import type { Join, Who } from './wire'

const member = (pk: string): Who => ({ is: 'member', pk, name: profiles().get(pk)?.name || displayName(pk), nip05: profiles().get(pk)?.nip05 ?? '', face: faceOf(pk), guest: isGuest(pk) })
export async function whoIs(address: string): Promise<Who> {
  const a = String(address).trim().toLowerCase().slice(0, 300), domain = a.split('@').pop() ?? ''
  if (a.includes('@') && isOwnDomain(domain)) {
    try {
      const c = await convFor(a, [...profiles().entries()].filter(([, p]) => p.nip05).map(([pubkey, p]) => ({ pubkey, name: '', nip05: p.nip05 })))
      return c?.startsWith('n:') ? member(c.slice(2)) : { is: 'nobody' }
    } catch (e) { if (e instanceof LookupFailed) return { is: 'failed' }; throw e }
  }
  if (!outsideHere()) return { is: 'off' }
  try {
    const l = await lookupOutside(a)
    return l.inside ? member(l.pubkey) : { is: 'outside', pk: l.pubkey, name: l.name || l.nip05 || 'Someone on Nostr', nip05: l.nip05 ?? '', face: { name: l.name || l.nip05 || '?', pic: l.picture } }
  } catch (e) {
    const code = (e as { code?: string }).code
    return { is: code === 'unknown' || code === 'invalid' ? 'nobody' : code === 'off' ? 'off' : 'failed' }
  }
}

export const mayMake = () => !!me() && !reading() && !amGuest()
const made = new Map<string, Promise<{ to?: string; left: number }>>() // the same question twice makes one group
export function makeGroup(n: string, name: string, join: Join, people: string[]) {
  let p = made.get(n)
  if (!p) made.set(n, p = make(String(name).trim().slice(0, 100), join, people))
  return p
}
/** The belfry extends a guest's pass to GROUP (as core/invite.ts inviteMember asks it). True: a member by now, nothing was done. */
async function inviteGuest(group: string, pubkey: string): Promise<boolean> {
  const r = await signedFetch(`${BELFRY.api}/channel-guests`, 'POST', { channel: group, pubkey })
  if (!r.ok) throw new Error(String(r.status))
  return !!((await r.json().catch(() => ({}))) as { member?: boolean }).member
}
async function make(name: string, join: Join, people: string[]) {
  // only who this community knows as its members, whatever the shell says
  const known = new Set((directory() ?? []).flatMap((m) => [m.pubkey, ...m.agents.map((x) => x.pubkey)]))
  const all = [...new Set(Array.isArray(people) ? people : [])].filter((pk) => pk !== me()), in_ = all.filter((pk) => known.has(pk) && !isGuest(pk)), guests = all.filter((pk) => isGuest(pk))
  // (a guest can't read an encrypted group: private ones today, closed ones soon)
  if (!name || !mayMake() || !['private', 'closed', 'open'].includes(join) || !(in_.length + guests.length) || (guests.length && join !== 'open')) return { left: all.length }
  const id = await createPod(name, '', 'general', { closed: join !== 'open', inviteOnly: join === 'private', prompt: '', vouches: 0 })
  let left = all.length - in_.length - guests.length
  for (const pk of in_) try { if (relayAdmin(id)) await admit(id, pk); else await setGroupRole(id, pk, 'member') } catch { left++ }
  // a guest's pass is extended to the group by the belfry (never a plain 9000), once the belfry has the group
  if (guests.length) for (const end = Date.now() + 12_000; Date.now() < end && outboxItems().some((o) => o.status === 'queued' && o.tags.some((t) => t[0] === 'h' && t[1] === id));) await new Promise((r) => setTimeout(r, 300))
  for (const pk of guests) try { if (await inviteGuest(id, pk)) await admit(id, pk) } catch { left++ }
  return { to: 'c/' + encodeURIComponent(id), left }
}
