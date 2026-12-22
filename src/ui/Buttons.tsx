import { createContext, useContext, useEffect, useState } from 'react'
import type { NostrEvent } from 'nostr-tools'
import { PRIMARY } from '../config'
import { ANSWER_TIMEOUT, FIXED, buttonsOf, isBelfryAction, knownAction, messageButtons, press, type Button } from '../core/buttons'
import { askToJoin, reading } from '../core/guestmode'
import { nowS, useVersion } from '../core/store'
import { Btn, fmtTime, Sheet } from './common'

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
  // the feed (channels/actions-feed): nothing until it is finished (the closed line above), except a press of
  // mine that failed: a short line in the error colour, without the reason (the lead, 22 Dec, found on Android);
  // the reason and another try are in the opened message
  if (feed) {
    if (st.mine?.status !== 'error') return null
    const b = buttons.find((x) => x.id === st.press?.button)
    return <div className="msg-buttons in-feed" role="status"><span className="mb-line error">{b ? `Couldn't ${b.label.charAt(0).toLowerCase()}${b.label.slice(1)}` : "Couldn't do that"}</span></div>
  }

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
