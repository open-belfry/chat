// UI-66: what a send's state is made from (Sending.tsx shows it; dm.ts and Chat.tsx gather it).
import type { OutboxItem, TryLog } from './db'

/** What a send's state is made from (one outbox item, or the items of one message together). */
export interface SendFacts {
  /** when the current try window started (ms): the message's own time, or the last Try again */
  since: number
  /** a Try again started this window: "Sending… · try N" */
  retried: boolean
  /** failed tries so far */
  tries: number
  step?: string
  /** the last answer (the relay's, the belfry's, or this device's "no answer within 30 seconds") */
  error?: string
  /** refused for good: nothing to wait for */
  final: boolean
  /** no connection at all */
  offline: boolean
  log: TryLog[]
  /** for Copy details: what it is ("a direct message", "a channel message") and where it goes */
  what: string
}

/** The facts of outbox ITEMS (one message's), for SendState. */
export function factsOf(items: OutboxItem[], what: string, step?: string, offline = !navigator.onLine, /** the message's own time (ms): the first window counts from it, whatever was queued again since */ start?: number): SendFacts {
  const tried = items.map((o) => o.triedAt ?? 0).filter(Boolean)
  const since = tried.length ? Math.max(...tried) : start ?? Math.min(...items.map((o) => o.queuedAt ?? o.created_at * 1000))
  const withErr = items.filter((o) => o.error).sort((a, b) => (b.log?.at(-1)?.at ?? 0) - (a.log?.at(-1)?.at ?? 0))[0]
  return {
    since: Number.isFinite(since) ? since : Date.now(), retried: tried.length > 0, tries: Math.max(0, ...items.map((o) => o.tries)), step,
    error: withErr?.error, final: items.some((o) => o.status === 'failed'), offline: offline && !items.some((o) => o.status === 'failed'),
    log: withErr?.log ?? [], what,
  }
}

