// SRV-142, the stewards' reading (board home/agent-care-instructions-steward; "to be confirmed by Xavier",
// the lead 23 Dec): a steward reads a member's agent's instructions, never edits them, from an
// Instructions › row on the agent's profile. All of it is here: to take it away, set STEWARDS_READ to
// false (the row and the words "the stewards can read them" go; the server still answers stewards).
import { useEffect, useState } from 'react'
import { nip19 } from 'nostr-tools'
import { agentGivenName, agentOwner, isAdmin } from '../core/access'
import { displayName } from '../core/model'
import { me } from '../core/sync'
import { getInstructions, type Instructions } from '../core/agentcare'
import { back, go } from './common'
import { ChevronRightIcon } from './icons'

export const STEWARDS_READ = true
/** "Tue 22 Dec" (and the year when not this one), as the board */
const edited = (at: number) => { const d = new Date(at * 1000); return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }).replace(/,/g, '') }
const nameOf = (pk: string) => agentGivenName(pk) || displayName(pk)

/** On an agent's profile, for a steward who isn't its member: Instructions › (when it has some here). */
export function StewardInstructionsRow({ pk }: { pk: string }) {
  const owner = agentOwner(pk)
  const show = STEWARDS_READ && !!owner && owner !== me() && isAdmin()
  const [ok, setOk] = useState(false)
  useEffect(() => { if (!show) return; let on = true; getInstructions(pk).then((r) => { if (on) setOk(typeof r === 'object') }, () => {}); return () => { on = false } }, [pk, show])
  if (!show || !ok) return null
  return (
    <section className="card ac-card ac-steward">
      <button type="button" className="ac-row" onClick={() => go(`u/${nip19.npubEncode(pk)}/instructions`)}><span className="l">Instructions</span><ChevronRightIcon /></button>
    </section>
  )
}

/** "Lou's instructions", read-only: "Only Sam Rivera edits these. Edited Tue 22 Dec." */
export function StewardInstructions({ pk, st }: { pk: string; st: Instructions }) {
  const owner = agentOwner(pk)
  return (
    <div className="screen ap-screen ac-screen ac-read">
      <div className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={() => back(`u/${nip19.npubEncode(pk)}`)}>‹</button>
        <h1>{nameOf(pk)}’s instructions</h1>
      </div>
      <div className="scroll pad">
        {!STEWARDS_READ ? <div className="empty">Only its member reads these instructions.</div> : <>
          <div className="ac-readbox" tabIndex={0} aria-label="Instructions">{st.text.trim() || <span className="ph">No instructions yet.</span>}</div>
          <p className="hint ap-foot"><span>Only {owner ? displayName(owner) : 'its member'} edits these.{st.at ? ` Edited ${edited(st.at)}.` : ''}</span></p>
        </>}
      </div>
    </div>
  )
}
