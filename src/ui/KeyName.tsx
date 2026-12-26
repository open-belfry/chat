// A key in what somebody wrote is never shown (UI-30; the lead, 26 Dec): somebody this belfry knows reads as their name, which
// opens their profile like a mention; any other key is "…". Copy text still gives the message as it was sent.
import { nip19 } from 'nostr-tools'
import type { ReactNode } from 'react'
import { displayName, fallbackName, realName } from '../core/model'
import { KEY_WORD, noKeys } from '../core/nokeys'
import { me } from '../core/sync'
import { openProfile, PersonName } from './common'

export function Mention({ npub }: { npub: string }) {
  const pk = personOf(npub)
  if (!pk) return <>…</>
  return <button type="button" className={'mention' + (pk === me() ? ' me' : '')} onClick={() => openProfile(pk)}>@{realName(pk) || <PersonName pubkey={pk} />}</button>
}

function personOf(word: string): string {
  try { const d = nip19.decode(word.toLowerCase()); return d.type === 'npub' ? d.data : d.type === 'nprofile' ? d.data.pubkey : '' } catch { return '' }
}
const known = (pk: string) => pk === me() || displayName(pk) !== fallbackName(pk)

/** TEXT with the keys in it as names or "…"; INLINK: inside a link's words, where a name can't be a button. */
export function keyed(text: string, key: string, inLink = false): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0, n = 0
  for (const m of text.matchAll(KEY_WORD)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    const pk = personOf(m[1])
    out.push(!pk || !known(pk) ? noKeys(m[1]) : inLink ? '@' + (realName(pk) || displayName(pk)) : <Mention key={`${key}-k${n++}`} npub={nip19.npubEncode(pk)} />)
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
