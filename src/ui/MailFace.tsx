// CH-99 (Xavier, 8 Dec; Inbound e-mail canvas, note nAv; docs/one-shape.md "Faces for e-mail
// correspondents"): the sender's face on every e-mail row, card and thread header, never a generic
// envelope. A member (their address is a profile's nip05 here): their picture. Anyone else: the
// belfry's copy of their picture, GET belfry.<domain>/api/v1/avatar/<sha256 of the trimmed,
// lowercased address> (the belfry asks Gravatar, never this page: PRIV-23), else their initials on
// a colour picked from that hash. An unverified sender (no DKIM/SPF pass): the grey generic avatar,
// so a forged "From" can't borrow a real person's face. No favicon badge (LATER: no server piece).
import { useState } from 'react'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { BELFRY } from '../config'
import { profiles } from '../core/model'
import { isLocalOnly } from '../core/sync'
import { useVersion } from '../core/store'
import { Avatar } from './common'

const COLORS = ['#E8590C', '#2F9E44', '#1971C2', '#9C36B5', '#C2255C', '#0C8599', '#5F3DC4', '#B08900', '#D9480F', '#364FC7']
const hashes = new Map<string, string>()
/** The hash the belfry's avatar endpoint takes: sha256 hex of the address trimmed and lowercased. */
export function addressHash(address: string): string {
  const a = address.trim().toLowerCase()
  let h = hashes.get(a)
  if (!h) { h = bytesToHex(sha256(new TextEncoder().encode(a))); hashes.set(a, h) }
  return h
}
/** "Ana Maria Silva" → AS, "Lina" → L, no name → the address's first letter (docs/one-shape.md). */
export function faceInitials(name: string, address: string): string {
  const words = name.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w))
  const letter = (w: string) => [...w.replace(/[^\p{L}\p{N}]/gu, '')][0] ?? ''
  const s = words.length >= 2 ? letter(words[0]) + letter(words.at(-1)!) : words.length === 1 ? letter(words[0]) : letter(address.trim())
  return (s || '?').toUpperCase()
}
/** The member whose address this is (their profile's nip05), if any. */
export const memberOf = (address: string): string | undefined => {
  const a = address.trim().toLowerCase()
  if (!a) return undefined
  for (const [pk, p] of profiles()) if (p.nip05?.toLowerCase() === a) return pk
  return undefined
}
// pictures the belfry hasn't got (404) or that didn't load, this session: initials straight away
const noPicture = new Set<string>()

const Generic = () => <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="4.2" /><path d="M3.8 21c.6-4.6 4-7 8.2-7s7.6 2.4 8.2 7z" /></svg>

/** The face of someone who e-mailed (or was e-mailed): see the file's head. */
export function MailFace({ address, name = '', verified, size = 36 }: { address: string; name?: string; verified: boolean; size?: number }) {
  useVersion() // a member's profile may come later
  const [, failed] = useState(0)
  const box = { width: size, height: size, fontSize: Math.round(size * 0.4) }
  if (!verified) return <span className="avatar mail-face generic" style={box} aria-hidden="true" data-face="generic"><Generic /></span>
  const member = memberOf(address)
  if (member) return <span className="mail-face member" data-face="member"><Avatar pubkey={member} size={size} /></span>
  const h = addressHash(address)
  const color = COLORS[parseInt(h.slice(0, 6), 16) % COLORS.length]
  const picture = !isLocalOnly() && !noPicture.has(h)
  return (
    <span className="avatar mail-face" style={{ ...box, background: color }} aria-hidden="true" data-face={picture ? 'picture' : 'initials'}>
      {faceInitials(name, address)}
      {picture && <img src={`${BELFRY.api}/avatar/${h}`} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => { noPicture.add(h); failed((n) => n + 1) }} />}
    </span>
  )
}

/** A thread or conversation's sender counts as verified once one of their e-mails in it passed. */
export const anyVerified = (items: { dir?: 'in' | 'out'; mine?: boolean; verified?: boolean }[]) =>
  items.some((x) => (x.dir ? x.dir === 'in' : !x.mine) && x.verified === true)
