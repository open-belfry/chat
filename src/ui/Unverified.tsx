// CH-96 (Xavier via the lead, 2026-12-08; Inbound e-mail canvas email/unverified-menu, -list,
// -thread): an e-mail thread from a sender who is not verified (no e-mail in it carries
// ["belfry-auth","pass"] and the channel never answered it by e-mail; mailthreads.ts) never shows
// in the channel. The channel's menu has a row "Unverified senders" with a count (not for guests,
// not at zero); its list; one opened: the e-mail, why it is here, Delete for the channel's
// stewards and the belfry's admins. No reply, no composer, no "move to the channel" (not decided).
import { useState } from 'react'
import { isAdmin } from '../core/access'
import { isGuest } from '../core/invite'
import { reading } from '../core/guestmode'
import { knownGroupsKey } from '../core/dm'
import { mailThreads, type MailThread } from '../core/mailthreads'
import { channelIcon, group } from '../core/model'
import { deleteInChannel, DeleteFailed } from '../core/moderation'
import { me } from '../core/sync'
import { useVersion } from '../core/store'
import { replaceHash } from '../core/nav'
import { fmtDay, fmtTime, go, up } from './common'
import { mayEdit } from './ChannelMenu'
import { mailText } from './MailPost'
import { ChevronRightIcon, CloseIcon } from './icons'

/** GROUP's threads from unverified senders, newest first. */
export const unverifiedThreads = (groupId: string): MailThread[] =>
  mailThreads(groupId, knownGroupsKey()).list.filter((t) => t.unverified).sort((a, b) => b.last - a.last)

/** Who sees the row and the list: not guests, not someone only reading. */
export const seesUnverified = () => !reading() && !isGuest(me())

/** Who may delete one: the channel's stewards and the belfry's admins. */
const mayDelete = (groupId: string) => { const g = group(groupId); return !!g && (mayEdit(g) || isAdmin()) }

const when = (at: number) => { const d = new Date(at * 1000); return d.toDateString() === new Date().toDateString() ? fmtTime(at) : fmtDay(d) }
const where = (groupId: string) => { const g = group(groupId); return g ? (g.isPod || g.isEvent || g.isProposal ? g.name : '#' + g.name) : 'the channel' }

const Envelope = () => <svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 7l8.5 6 8.5-6" /></svg>
const Shield = () => <svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l7.5 2.8v5.7c0 4.6-3 7.8-7.5 9.5-4.5-1.7-7.5-4.9-7.5-9.5V5.8z" /><path d="M12 8v4.5M12 16h.01" /></svg>

/** c/<id>/unverified: the list (board email/unverified-list). */
export function UnverifiedList({ groupId }: { groupId: string }) {
  useVersion()
  if (!seesUnverified()) return <div className="empty">Only the channel’s members see this.</div>
  const list = unverifiedThreads(groupId)
  return (
    <>
      <p className="hint unv-note">The sender’s address couldn’t be checked, so these aren’t in {where(groupId)}. Open one to read it{mayDelete(groupId) ? ' or delete it' : ''}.</p>
      {list.length === 0 && <div className="empty">Nothing here.</div>}
      {list.length > 0 && <div className="act-group page-rows unv-rows">
        {list.map((t) => (
          <button key={t.id} type="button" className="act page-row unv-row" onClick={() => go(`c/${encodeURIComponent(groupId)}/unverified/${t.id}`)}>
            <span className="unv-mi"><Envelope /></span>
            <span className="t"><b>{t.subject || '(no subject)'}</b><small>{t.address} · {when(t.last)}</small></span>
            <ChevronRightIcon />
          </button>
        ))}
      </div>}
    </>
  )
}

/** c/<id>/unverified/<thread id>: one opened, on its own screen (not beside the channel). */
export function UnverifiedRoute({ groupId, id }: { groupId: string; id: string }) {
  useVersion()
  const t = mailThreads(groupId, knownGroupsKey()).of.get(id)
  if (!t || !t.unverified) return <div className="screen"><div className="topbar"><button className="icon-btn" aria-label="Back" onClick={() => up(`c/${encodeURIComponent(groupId)}/unverified`)}>‹</button><h1>Unverified senders</h1></div><div className="empty">{t ? 'This e-mail is in the channel now.' : 'This e-mail isn’t here any more.'}</div></div>
  return <UnverifiedMail key={t.id} groupId={groupId} t={t} />
}

/** One opened (board email/unverified-thread): the e-mail, the box saying why it is here, Delete. */
export function UnverifiedMail({ groupId, t, pane = false }: { groupId: string; t: MailThread; pane?: boolean }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const g = group(groupId)
  const list = `c/${encodeURIComponent(groupId)}/unverified`
  const back = () => up(list)
  const canDelete = mayDelete(groupId) && !!knownGroupsKey()
  const del = async () => {
    setBusy(true); setErr('')
    try {
      await deleteInChannel(groupId, t.id, [...t.ids].filter((x) => x !== t.id))
      replaceHash('#/' + (unverifiedThreads(groupId).some((x) => x.id !== t.id) ? list : `c/${encodeURIComponent(groupId)}`))
    } catch (e) { setErr(e instanceof DeleteFailed ? e.message : 'That didn’t work. Try again in a moment.'); setBusy(false) }
  }
  if (!seesUnverified()) return <div className="screen"><div className="empty">Only the channel’s members see this.</div></div>
  return (
    <div className="screen unv-screen">
      <div className="topbar">
        {!pane && <button className="icon-btn" aria-label="Back to Unverified senders" onClick={back}>‹</button>}
        <h1>{t.subject || '(no subject)'}<small>{channelIcon(g)} {g?.name ?? groupId} · <span className="unv-pill">Unverified</span></small></h1>
        {pane && <button className="icon-btn" aria-label="Close" onClick={back}><CloseIcon /></button>}
      </div>
      <div className="scroll">
        <div className="unv-box" role="note"><Shield /><span><b>Unverified sender</b>The address {t.address} couldn’t be checked. It may not be who it says.</span></div>
        {t.mails.filter((x) => x.dir === 'in').map((x) => (
          <div key={x.m.ev.id} className="unv-mail" id={'m-' + x.m.ev.id}>
            <div className="unv-mh"><Envelope /><span><b>{x.address}</b> e-mailed</span><time>{when(x.m.ev.created_at)}</time></div>
            <div className="unv-mb">
              <b className="unv-subj">{x.subject || '(no subject)'}</b>
              {/* plain text only: no links, no pictures from a sender nobody could check */}
              <p className="unv-text">{mailText(x.m.text, { subject: x.subject }) || '(empty)'}</p>
            </div>
          </div>
        ))}
      </div>
      {canDelete && <div className="unv-acts">
        {err && <p className="err" role="alert">{err}</p>}
        {!asking
          ? <button type="button" className="btn unv-del" onClick={() => setAsking(true)}>Delete</button>
          : <div className="unv-ask" role="group" aria-label="Delete this e-mail?">
            <span>Delete this e-mail for everyone in {where(groupId)}?</span>
            <button type="button" className="btn unv-del" disabled={busy} onClick={() => void del()}>{busy ? 'Deleting…' : 'Delete'}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
          </div>}
      </div>}
    </div>
  )
}
