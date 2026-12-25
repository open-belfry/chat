// Values saved here first and checked by the belfry (UI-74, UI-80, UI-82; boards local/pattern,
// local/username-*): the new value in place with the message marks (clock, one tick, red !; none
// when the belfry answers inside 2 s online), a tap on the mark opens its steps; a refusal adds a
// red ! on my picture until I fix it. The username is the first such value.
import { belfryTab } from '../core/belfryevents'
import { useEffect, useState } from 'react'
import { MARK_AFTER_MS, discardRefused, usernameItem, usernameMark, usernameRefused } from '../core/localcalls'
import { dropOutbox, useVersion } from '../core/store'
import { me, retry, sendStep } from '../core/sync'
import { decisionItem, isHeld } from '../core/requests'
import { manualTries } from '../core/sync'
import { factsOf } from '../core/sendfacts'
import { Avatar } from './common'
import { MarkButton, dayOf, sendPart, type MarkInfo } from './Sending'

/** Re-render once the 2 s of UI-80 have passed for the waiting value (its mark may appear then). */
function useAfterTwoSeconds(since?: number) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!since) return
    const left = MARK_AFTER_MS - (Date.now() - since)
    if (left < 0) return
    const t = setTimeout(() => tick((n) => n + 1), left + 50)
    return () => clearTimeout(t)
  }, [since])
}

/** The steps behind the username's mark (the message details, SendDetails). */
export function usernameMarkInfo(): MarkInfo | undefined {
  const mark = usernameMark()
  if (!mark) return undefined
  const o = usernameItem()
  const r = usernameRefused()
  if (mark === 'failed' || !o) {
    if (!r) return undefined
    return {
      mark: 'failed', title: 'Not saved', what: `New username @${r.username} · ${dayOf(r.at)}`, actions: true,
      steps: [{ label: 'Saved on this device', done: true }, { label: 'Refused by the belfry', sub: r.why, bad: true }],
      onDiscard: () => void discardRefused(),
    }
  }
  const u = (o.http?.body as { username?: string } | undefined)?.username ?? ''
  const saved = o.queuedAt ?? o.created_at * 1000
  const what = `New username @${u} · ${dayOf(saved)}`
  const savedRow = { label: 'Saved on this device', at: saved, done: true }
  if (mark === 'one') return { mark: 'one', title: 'At the belfry', what, steps: [savedRow, { label: 'Sent to the belfry', done: true }, { label: 'Confirmed' }] }
  const f = factsOf([o], 'a new username', undefined, !navigator.onLine, saved)
  return {
    mark: 'clock', title: 'Not sent yet', what, facts: f, manual: manualTries(o.localId),
    steps: [savedRow, sendPart(f).step, { label: 'Confirmed' }],
    onRetry: () => void retry(o.localId), onDiscard: () => void dropOutbox(o.localId), // Discard: the old name stays
  }
}

/** The username's mark, as a button, or nothing (UI-80). */
export function UsernameMark() {
  useVersion()
  const o = usernameItem()
  useAfterTwoSeconds(o ? (o.queuedAt ?? o.created_at * 1000) : undefined)
  const info = usernameMarkInfo()
  return info ? <MarkButton info={() => usernameMarkInfo() ?? info} /> : null
}

/** My picture, with a red ! while an update to my profile was refused (UI-82). */
/** My picture. ALERT (Today, the menu's row of me: UI-114): the red ! also for anything of mine that was refused. */
export function MyFace({ size, alert = false }: { size: number; alert?: boolean }) {
  useVersion()
  const name = !!usernameRefused(), bad = name || (alert && belfryTab().failed)
  return <span className="face-wrap"><Avatar pubkey={me()} size={size} />{bad && <span className="face-bdg" role="img" aria-label={name ? 'An update to your profile failed' : 'Something you sent was refused: see Settings'}>!</span>}</span>
}

/** A decision on a request (boards home/members-accepted, -accepted-offline): its mark while the belfry
 *  hasn't confirmed it. None while held for Undo (nothing sent yet, and the row says "Accepted by you"),
 *  none online under 2 s, the clock while it waits, one tick while the belfry has it; nothing once done. */
export function decisionMarkInfo(key: string, what: string): MarkInfo | undefined {
  if (isHeld(key)) return undefined
  const o = decisionItem(key)
  if (!o) return undefined
  const offline = !navigator.onLine
  const saved = o.queuedAt ?? o.created_at * 1000
  if (!offline && Date.now() - saved < MARK_AFTER_MS) return undefined
  const savedRow = { label: 'Saved on this device', at: saved, done: true }
  if (!offline && sendStep(o.localId)) return { mark: 'one', title: 'At the belfry', what, steps: [savedRow, { label: 'Sent to the belfry', done: true }, { label: 'Confirmed' }] }
  const f = factsOf([o], 'an answer to a request', undefined, offline, saved)
  return { mark: 'clock', title: 'Not sent yet', what, facts: f, manual: manualTries(o.localId), steps: [savedRow, sendPart(f).step, { label: 'Confirmed' }], onRetry: () => void retry(o.localId) }
}
export function DecisionMark({ k, what }: { k: string; what: string }) {
  useVersion()
  const o = decisionItem(k)
  useAfterTwoSeconds(o ? (o.queuedAt ?? o.created_at * 1000) : undefined)
  const info = decisionMarkInfo(k, what)
  return info ? <MarkButton info={() => decisionMarkInfo(k, what) ?? info} /> : null
}
