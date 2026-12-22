import { createContext, useContext, useEffect, useState } from 'react'
import type { NostrEvent } from 'nostr-tools'
import { NAME, PRIMARY } from '../config'
import { useCommunityName } from './community'
import { ANSWER_TIMEOUT, FIXED, buttonsOf, isBelfryAction, knownAction, messageButtons, press, type Button } from '../core/buttons'
import { askToJoin, reading } from '../core/guestmode'
import { nowS, useVersion } from '../core/store'
import { Avatar, Btn, fmtTime, openProfile, Sheet } from './common'
import { belfryAdminKeys, belfryAdminsKnown } from '../core/access'
import { isAgent } from '../core/invite'
import { displayName } from '../core/model'
import { me } from '../core/sync'
import { ChevronRightIcon, InfoIcon } from './icons'

// Buttons under a message (docs/actions.md): the person's own key signs the press, the handler
// answers. All of a message's buttons lock while a press waits for its answer (at most 20 s).

/** "9:02" today, "14 Dec, 9:02" another day (and the year when not this one). */
function closedWhen(ts: number): string {
  const d = new Date(ts * 1000), now = new Date()
  if (d.toDateString() === now.toDateString()) return fmtTime(ts)
  const day = d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })
  return `${day}, ${fmtTime(ts)}`
}

/** The client's own words before a belfry: action (never the button's label alone). */
function confirmText(action: string, id = ''): { text: string; yes: string } | undefined {
  if (action === 'belfry:offer-decide') {
    // what the answer is comes from the button's id, in the app's own words
    const pct = /^offer-(\d{1,3})$/.exec(id)?.[1]
    const what = id === 'offer-no' ? 'Decline this request?' : pct ? `Give ${pct}% off?` : 'Answer this offer?'
    return { text: `${what} ${FIXED['confirm:belfry:offer-decide'].replace(/^Answer this offer\? /, '')}`, yes: id === 'offer-no' ? 'Decline' : pct ? `Give ${pct}% off` : 'Answer' }
  }
  if (action === 'belfry:request-close') return { text: FIXED['confirm:belfry:request-close'], yes: 'Close' }
  if (action === 'belfry:website-publish') return { text: FIXED['confirm:belfry:website-publish'].replace('<domain>', PRIMARY), yes: 'Publish' }
  return undefined
}

/** The pressed button's words while the belfry answers (canvas v101: "Closing"). */
const BUSY: Record<string, string> = { 'belfry:request-close': 'Closing' }

/** MSG-113 (the owner, 22 Dec, "to avoid overwhelming the interface"): in a channel's feed a message's buttons
 *  never show, only what came of them in words ("Approved by …"); opened (its thread) they do. */
export const InFeed = createContext(false)

export function MessageButtons({ ev, groupId, disabled = false }: { ev: NostrEvent; groupId: string; disabled?: boolean }) {
  // Fast guard: 99%+ of messages have no action buttons — don't subscribe them to useVersion().
  if (!ev.tags.some((t) => t[0] === 'button')) return null
  return <MessageButtonsInner ev={ev} groupId={groupId} disabled={disabled} />
}

function MessageButtonsInner({ ev, groupId, disabled = false }: { ev: NostrEvent; groupId: string; disabled?: boolean }) {
  useVersion()
  const feed = useContext(InFeed)
  const buttons = buttonsOf(ev)
  const [asking, setAsking] = useState<Button | null>(null)
  const [sendError, setSendError] = useState('')
  const [, tick] = useState(0)
  const [who, setWho] = useState(false)
  const community = useCommunityName(NAME) // the community's name, as the sidebar (never the address)
  const st = buttons.length ? messageButtons(ev, buttons) : null
  const waitingFor = st?.press && !st.mine ? nowS() - st.press.created_at : -1
  const waiting = waitingFor >= 0 && waitingFor < ANSWER_TIMEOUT
  // wake up when the 20 s are over (the line changes to "No answer yet.")
  useEffect(() => {
    if (!waiting) return
    const t = setTimeout(() => tick((n) => n + 1), (ANSWER_TIMEOUT - waitingFor) * 1000 + 50)
    return () => clearTimeout(t)
  }, [waiting, waitingFor])
  if (!st) return null
  // a no (Decline: a danger button; a request's Close): a grey ×, never a success's green ✓ (channels/actions-feed)
  // docs/actions.md "How a finished action looks": the mark from the answered button, never the words; a press
  // this device doesn't know: the words in grey, no mark
  const cb = st.closedButton
  const no = !!cb && (cb.style === 'danger' || cb.action === 'belfry:request-close' || (cb.action === 'belfry:offer-decide' && cb.id === 'offer-no'))
  // opened (channels/actions-open-done, the lead 22 Dec): the time after it, with the day when not today; the feed: none
  const at = !feed && st.closedAt ? ' · ' + closedWhen(st.closedAt) : ''
  if (st.closed) return <div className="msg-buttons closed" role="status"><span className={'mb-line ' + (!cb ? 'plain' : no ? 'no' : 'ok')}>{(st.closed_text || 'Done.').replace(/\.$/, at ? '' : '.')}{at && <span className="mb-at">{at}</span>}</span></div>
  // MSG-113 (channels/actions-waiting, -waiting-open, -waiting-sheet; the lead 22 Dec): only belfry: buttons, not
  // decided yet: "Waiting for a decision ⓘ" (only a Close: "Open ⓘ") to everyone, in the feed and opened. ⓘ: who
  // decides, the belfry's stewards (belfry.json admins, no agents); a version that doesn't know the action: no ⓘ.
  const belfryOnly = buttons.every((b) => isBelfryAction(b.action))
  const onlyClose = buttons.every((b) => b.action === 'belfry:request-close')
  const allKnown = buttons.every((b) => knownAction(b.action))
  const admins = belfryAdminsKnown()
  const stewards = (admins ?? belfryAdminKeys()).filter((k) => !isAgent(k))
  // opened: the buttons only for those who may decide, when that's sure (the list read fresh, I'm not in it)
  const notMine = belfryOnly && !!admins && admins.length > 0 && !admins.includes(me())
  const wait = belfryOnly ? (
    <div className="mb-wait">
      <span>{onlyClose ? 'Open' : 'Waiting for a decision'}</span>
      {allKnown && stewards.length > 0 && <button type="button" className="mb-wait-i" aria-label={onlyClose ? 'Who can close this' : 'Who can decide'} onClick={(e) => { e.stopPropagation(); setWho(true) }}><InfoIcon /></button>}
      {who && (
        <Sheet title={onlyClose ? 'Open' : 'Waiting for a decision'} onClose={() => setWho(false)}>
          <p>A steward of {community} can {onlyClose ? 'close' : 'approve or decline'} this:</p>
          <div className="mb-stewards">{stewards.map((k) => (
            <button type="button" key={k} className="chan" onClick={() => { setWho(false); openProfile(k) }}>
              <Avatar pubkey={k} size={36} /><span className="t"><b>{displayName(k)}{k === me() ? ' (you)' : ''}</b></span><ChevronRightIcon />
            </button>))}</div>
          {stewards.includes(me()) && <p className="mb-you">That includes you.{feed ? ' Open the message to decide.' : ''}</p>}
        </Sheet>
      )}
    </div>
  ) : null
  // the feed (channels/actions-feed): nothing until it is finished (the closed line above) but the waiting line,
  // and a press of mine that failed: a short line in the error colour, without the reason (the lead, 22 Dec, found
  // on Android); the reason and another try are in the opened message
  if (feed) {
    const b = st.mine?.status === 'error' ? buttons.find((x) => x.id === st.press?.button) : undefined
    if (!wait && st.mine?.status !== 'error') return null
    return <div className="msg-buttons in-feed" role="status">{wait}{st.mine?.status === 'error' && <span className="mb-line error">{b ? `Couldn't ${b.label.charAt(0).toLowerCase()}${b.label.slice(1)}` : "Couldn't do that"}</span>}</div>
  }
  if (notMine) return <div className="msg-buttons" role="status">{wait}</div>

  const send = async (b: Button) => {
    setSendError('')
    try {
      await press(ev, groupId, b)
    } catch (e) {
      console.warn('press:', e instanceof Error ? e.message : e) // (the why stays in the console; the line says it in words)
      setSendError("Couldn't send. Check your connection and try again.")
    }
  }
  const tap = async (b: Button) => {
    if (reading()) { askToJoin(); return }
    if (isBelfryAction(b.action) || b.style === 'danger') { setAsking(b); return }
    await send(b)
  }
  const line = sendError ? { cls: 'error', text: sendError }
    : st.mine ? { cls: st.mine.status, text: st.mine.text }
    : waiting ? null
    : st.press ? { cls: 'muted', text: FIXED.timeout }
    : null
  const unknown = buttons.some((b) => !knownAction(b.action))
  const ask = asking ? (isBelfryAction(asking.action) ? confirmText(asking.action, asking.id) : { text: `${asking.label}?`, yes: asking.label }) : undefined
  return (
    <div className="msg-buttons" onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      {wait}
      <div className="mb-row">
        {buttons.map((b) => (
          <Btn key={b.id} className={'mb' + (b.style ? ' ' + b.style : '')} aria-busy={waiting || undefined}
            disabled={disabled || waiting || !knownAction(b.action)} onClick={() => tap(b)}>
            {waiting && st.press?.button === b.id && <span className="mb-spin" aria-hidden />}{waiting && st.press?.button === b.id && BUSY[b.action] || b.label}
          </Btn>
        ))}
      </div>
      {waiting && <div className="mb-line muted" role="status">Waiting for an answer…</div>}
      {unknown && <div className="mb-line muted">{FIXED.unknown_belfry_action}</div>}
      {line && <div className={'mb-line ' + line.cls} role={line.cls === 'error' ? 'alert' : 'status'}>{line.text}</div>}
      {asking && ask && (
        <Sheet title={ask.text} hideTitle onClose={() => setAsking(null)}>
          <p className="mb-ask">{ask.text}</p>
          <div className="row-btns">
            <button type="button" className="btn ghost" onClick={() => setAsking(null)}>Cancel</button>
            <Btn className={'btn' + (asking.style === 'danger' ? ' danger' : '')} onClick={async () => { const b = asking; setAsking(null); await send(b) }}>{ask.yes}</Btn>
          </div>
        </Sheet>
      )}
    </div>
  )
}
