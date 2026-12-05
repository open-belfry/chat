// Values saved here first and checked by the belfry (UI-74, UI-80, UI-82; boards local/pattern,
// local/username-*): the new value in place with the message marks (clock, one tick, red !; none
// when the belfry answers inside 2 s online), a tap on the mark opens its steps; a refusal adds a
// red ! on my picture until I fix it. The username is the first such value.
import { useEffect, useState } from 'react'
import { MARK_AFTER_MS, discardRefused, usernameItem, usernameMark, usernameRefused } from '../core/localcalls'
import { dropOutbox, useVersion } from '../core/store'
import { me, retry } from '../core/sync'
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
export function MyFace({ size }: { size: number }) {
  useVersion()
  const bad = !!usernameRefused()
  return <span className="face-wrap"><Avatar pubkey={me()} size={size} />{bad && <span className="face-bdg" role="img" aria-label="An update to your profile failed">!</span>}</span>
}
