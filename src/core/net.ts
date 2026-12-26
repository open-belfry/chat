import { HERE } from './scope'
import { getBackend } from '../config'

// ---- every call to the belfry (UI-76): a timeout, and plain words when it can't be reached --------

let turnedOff = () => { /* multi/frame.ts */ }
export const onAppOff = (f: () => void) => { turnedOff = f }
/** How long a call to the belfry may take before it counts as no answer (UI-76). */
export const BELFRY_MS = 20_000
export const NO_CONNECTION = 'No connection to the belfry. Try again.'
export const NO_ANSWER = 'The belfry didn’t answer in time. Try again.'
/** The belfry could not be reached ('offline') or did not answer in time ('timeout'): never the
 *  browser's own words ("Failed to fetch"). */
export class BelfryUnreachable extends Error {
  /** SENT: the request may have reached the belfry (a single-use code step is then never repeated) */
  constructor(public why: 'offline' | 'timeout', public sent = true) { super(why === 'offline' ? NO_CONNECTION : NO_ANSWER) }
}
export const isUnreachable = (e: unknown): e is BelfryUnreachable => e instanceof BelfryUnreachable
/** fetch() to the belfry (or its sign-in), cut after MS; a caller's own signal still aborts it. */
export async function belfryFetch(url: string, init: RequestInit = {}, ms = BELFRY_MS): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new BelfryUnreachable('offline', false)
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  const outer = init.signal
  if (outer) { if (outer.aborted) ctl.abort(); else outer.addEventListener('abort', () => ctl.abort(), { once: true }) }
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal })
    // docs/multi-app.md §2: this community accepts the app for all communities no more
    if (HERE && r.status === 403) void r.clone().json().then((j: { error?: unknown } | null) => { if (j?.error === 'app_off') turnedOff() }, () => { /* another refusal */ })
    return r
  } catch (e) {
    if (outer?.aborted) throw e // the caller cancelled it: theirs to handle
    throw new BelfryUnreachable(ctl.signal.aborted ? 'timeout' : 'offline')
  } finally {
    clearTimeout(timer)
  }
}

/** What a failure says to a person: a sentence, never the browser's or the outbox's own words
 *  ("Failed to fetch", "timeout: …", "upload failed (413 …)"). */
export function plainError(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  if (!m) return 'That did not work. Try again.'
  if (/^(Failed to fetch|NetworkError|Load failed|network error)/i.test(m) || (e instanceof TypeError && /fetch/i.test(m))) return NO_CONNECTION
  if (/^upload failed \(413/.test(m)) return 'This file is too big for the belfry.'
  if (/^upload failed/.test(m)) return 'The file could not be uploaded. Try again.'
  if (/^timeout: .*upload/.test(m)) return 'The file could not be uploaded: no connection. Try again.'
  if (/^timeout:/.test(m)) return NO_ANSWER
  if (/^(error|blocked|invalid|restricted|pow|duplicate): /.test(m)) return m.replace(/^\w+: /, '')
  return m
}

// demo only (tests): the pieces, to try against a server that never answers and an offline browser
if (typeof window !== 'undefined' && getBackend() === 'demo')
  (window as unknown as { __net: object }).__net = {
    call: (url: string, ms: number) => belfryFetch(url, {}, ms).then((r) => 'answered ' + r.status, (e) => (e instanceof BelfryUnreachable ? e.why + ': ' : 'other: ') + (e as Error).message),
    plain: (m: string, type?: boolean) => plainError(type ? new TypeError(m) : new Error(m)),
  }

/** The belfry's own words for a refusal (4xx) whose code the app doesn't know: plain text, one line, 300 characters at
 *  most; '' for anything else, a broken server's (5xx) raw text above all (the lead, 24 Dec). */
export const refusalWords = (status: number, message: unknown): string =>
  status >= 400 && status < 500 && typeof message === 'string' ? message.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
