import { Fragment, useEffect, useState } from 'react'
import type { SendFacts } from '../core/sendfacts'
import { TRY_MS } from '../core/sync'
import { Sheet } from './common'

// A send never stays on "Sending…" (UI-66, Xavier 30 Nov: "There should be a timeout and a proper way
// to get more info about the reason it failed"; boards messages/send-not-sent, send-why,
// send-waiting-why, send-laptop; UI-69 for e-mail). Each try has 30 seconds (TRY_MS; the boards' 15 was a placeholder); then, or on a refusal,
// "Not sent · Try again · Discard · Why?" with a red ! (the outbox still tries quietly, at most once a
// minute, unless the refusal was final). No connection at all is not a failure: "Waiting for the
// connection…", it goes by itself when the connection is back (UI-61). Why? says what failed in plain
// words, the relay's or the belfry's own words, when, how many tries; Copy details for a bug report
// (the steps, times and answers, never the message or a key).

/** The step in people's words, the same on the three apps (the lead, 2026-11-21): connecting,
 *  encrypting, uploading x of y MB, or waiting for the server (never "signer" or "relay"). */
export function peopleStep(step?: string): string | undefined {
  if (!step) return undefined
  if (step.startsWith('uploading') || step === 'encrypting') return step
  if (/^(connecting|checking the connection|signing in|waiting for the connection)$/.test(step)) return 'connecting'
  return 'waiting for the server' // signing, publishing, calling the belfry, waiting to try again
}

export const STILL_MS = 5_000

export { factsOf, type SendFacts } from '../core/sendfacts'

type Phase = 'sending' | 'waiting' | 'failed'
export function phaseOf(f: SendFacts, now = Date.now()): Phase {
  if (f.final) return 'failed'
  if (f.offline) return 'waiting'
  return now - f.since < TRY_MS || (f.step?.startsWith('uploading') ?? false) ? 'sending' : 'failed'
}

/** "Sending…" (· try N, or "Still sending… · <step>" after 5 s) / "Waiting for the connection…" /
 *  "! Not sent · Try again · Discard · Why?". A tap on a still-sending line opens Why too. */
export function SendState({ f, onRetry, onDiscard, discardWarn, className = 'dm-state' }: { f: SendFacts; onRetry: () => void; onDiscard: () => void; /** UI-69: an e-mail that may be out already */ discardWarn?: string; className?: string }) {
  const [, tick] = useState(0)
  const [why, setWhy] = useState(false)
  const now = Date.now(), age = now - f.since, phase = phaseOf(f, now)
  useEffect(() => {
    if (phase !== 'sending') return
    const next = age < STILL_MS ? STILL_MS - age : TRY_MS - age
    const t = setTimeout(() => tick((n) => n + 1), Math.max(250, next + 50))
    return () => clearTimeout(t)
  }, [phase, age])
  const dialog = why && <WhyDialog f={f} onClose={() => setWhy(false)} onRetry={() => { setWhy(false); onRetry() }} onDiscard={() => { setWhy(false); onDiscard() }} discardWarn={discardWarn} />
  if (phase === 'waiting') return <><button type="button" className={className + ' queued send-line'} onClick={() => setWhy(true)}>Waiting for the connection…</button>{dialog}</>
  if (phase === 'sending') {
    const said = peopleStep(f.step)
    const text = f.retried ? `Sending… · try ${f.tries + 1}` : age < STILL_MS ? 'Sending…' : `Still sending…${said ? ` · ${said}` : ''}`
    return <><button type="button" className={className + ' queued send-line'} onClick={() => setWhy(true)}>{text}</button>{dialog}</>
  }
  return (
    <>
      <span className={className + ' failed send-failed'}>
        <b className="send-bang" aria-hidden="true">!</b>Not sent · <button type="button" className="link" onClick={onRetry}>Try again</button>
        {' · '}<button type="button" className="link" onClick={onDiscard}>Discard</button>
        {' · '}<button type="button" className="link" onClick={() => setWhy(true)}>Why?</button>
      </span>
      {dialog}
    </>
  )
}

const hm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })
const hms = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', second: '2-digit' })
function dayWord(t: number): string {
  const d = new Date(t), today = new Date(); today.setHours(0, 0, 0, 0)
  if (d.getTime() >= today.getTime()) return 'Today'
  if (d.getTime() >= today.getTime() - 86_400_000) return 'Yesterday'
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
/** "Today 10:42 and 10:43" */
export function whenList(times: number[]): string {
  if (!times.length) return '—'
  const byDay = new Map<string, string[]>()
  for (const t of times) { const k = dayWord(t), l = byDay.get(k) ?? []; if (!l.includes(hm(t))) byDay.set(k, [...l, hm(t)]) }
  const join = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
  return [...byDay].map(([d, l]) => `${d} ${join(l)}`).join('; ')
}
const timesWord = (n: number) => (n <= 1 ? '' : n === 2 ? ', twice' : `, ${n} times`)

/** What failed, in plain words, from the last answer (never a technical word on its own). */
export function failureOf(f: SendFacts): { what: string; sentence: string } {
  const e = (f.error ?? '').toLowerCase(), n = Math.max(1, f.tries)
  if (f.final || /^(blocked|invalid|restricted|pow|error|rate-limited|auth-required|duplicate):/.test(e) || /not allowed|denied|unauthori[sz]ed/.test(e))
    return { what: 'The relay refused it', sentence: `The relay refused your message${timesWord(n)}. Nothing went out.` }
  const again = f.final ? '' : ' It keeps trying in the background.'
  if (/upload/.test(e)) return { what: 'The file server didn’t take it', sentence: `The file couldn’t be uploaded${timesWord(n)}.${again}` }
  if (/signer|bunker|nip-?46|sign(ing)? /.test(e)) return { what: 'The signer did not answer', sentence: `Your account’s signer did not answer${timesWord(n)}.${again}` }
  if (/encrypt/.test(e)) return { what: 'Encryption isn’t ready on this device', sentence: `It couldn’t be encrypted yet${timesWord(n)}.${again}` }
  if (/belfry answered|calling the belfry/.test(e)) return { what: 'The belfry did not answer in time', sentence: `The belfry did not answer${timesWord(n)}.${again}` }
  if (/no connection|connect|offline/.test(e)) return { what: 'No connection', sentence: `There was no connection to the belfry${timesWord(n)}.${again}` }
  return { what: 'The relay did not answer in time', sentence: `The relay did not answer in time${timesWord(n)}.${again}` }
}

/** Copy details: the steps, times and answers of each try, for a bug report. Never the content or a key. */
export function detailsOf(f: SendFacts, state: string): string {
  const build = document.querySelector('script[src*="index-"]')?.getAttribute('src')?.split('/').pop() ?? ''
  const iso = (t: number) => new Date(t).toISOString()
  const lines = [
    `Belfry chat · ${location.host}${build ? ` · ${build}` : ''}`,
    `${f.what}: ${state}`,
    `This try started ${iso(f.since)} · ${f.tries} failed ${f.tries === 1 ? 'try' : 'tries'} · ${navigator.onLine ? 'online' : 'offline'}`,
    ...f.log.map((l, i) => `Try ${f.tries - f.log.length + i + 1} · ${iso(l.at)} · ${l.ms} ms · ${l.steps.map(([s, ms]) => `${s} ${ms} ms`).join(', ') || 'no steps'} · ${l.result}`),
    `Copied ${iso(Date.now())}`,
  ]
  return lines.join('\n')
}

export function CopyDetails({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <>
    <button type="button" className="btn ghost" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500) } catch { /* no clipboard */ } }}>{done ? 'Copied' : 'Copy details'}</button>
    <p className="hint small why-copy">For a bug report: the steps, times and answers. Never your message or any key.</p>
  </>
}

/** Why? for a send: Not sent (what failed, its words, when, tries) or Still sending (what it waits for, this try). */
export function WhyDialog({ f, onClose, onRetry, onDiscard, discardWarn }: { f: SendFacts; onClose: () => void; onRetry: () => void; onDiscard: () => void; discardWarn?: string }) {
  const now = Date.now(), phase = phaseOf(f, now)
  if (phase !== 'failed') {
    const first = f.log[0]
    const waitFor = phase === 'waiting' ? 'A connection' : f.step?.startsWith('uploading') ? 'The upload' : f.step === 'encrypting' ? 'Encryption on this device' : 'The relay to answer'
    return (
      <Sheet title={phase === 'waiting' ? 'Waiting for the connection' : 'Still sending'} onClose={onClose}>
        <div className="why">
          <p>{phase === 'waiting' ? 'This device has no connection. It goes by itself when the connection is back.' : `The relay hasn’t answered yet. If it doesn’t by ${hm(f.since + TRY_MS)}, this reads “Not sent”.`}</p>
          <dl className="why-facts">
            <dt>Waiting for</dt><dd>{waitFor}</dd>
            {first && <><dt>First try</dt><dd>{dayWord(first.at)} {hm(first.at)} · {failureOf({ ...f, error: first.result, final: false }).what.toLowerCase()}</dd></>}
            {phase === 'sending' && <><dt>This try</dt><dd>Started {hms(f.since)} · {Math.min(TRY_MS / 1000, Math.round((now - f.since) / 1000))} of {TRY_MS / 1000} seconds</dd></>}
          </dl>
          <div className="row-btns two"><button type="button" className="btn ghost why-discard" onClick={onDiscard}>Discard</button></div>
          {discardWarn && <p className="hint small">{discardWarn}</p>}
          <CopyDetails text={detailsOf(f, phase === 'waiting' ? 'waiting for the connection' : 'still sending')} />
        </div>
      </Sheet>
    )
  }
  const { what, sentence } = failureOf(f)
  return (
    <Sheet title="Not sent" onClose={onClose}>
      <div className="why">
        <p>{sentence}</p>
        <dl className="why-facts">
          <dt>What failed</dt><dd>{what}</dd>
          {f.error && <><dt>Its words</dt><dd className="why-words">{f.error.replace(/^timeout: /, '')}</dd></>}
          <dt>When</dt><dd>{whenList(f.log.map((l) => l.at))}</dd>
          <dt>Tries</dt><dd>{Math.max(1, f.tries)}, each given {TRY_MS / 1000} seconds</dd>
        </dl>
        <div className="row-btns two">
          <button type="button" className="btn ghost why-discard" onClick={onDiscard}>Discard</button>
          <button type="button" className="btn" onClick={onRetry}>Try again</button>
        </div>
        {discardWarn && <p className="hint small">{discardWarn}</p>}
        <CopyDetails text={detailsOf(f, `not sent (${what.toLowerCase()})`)} />
      </div>
    </Sheet>
  )
}

/** Why?, given its facts directly (an e-mail the belfry did not confirm, or could not send). */
export function WhyFacts({ title, sentence, rows, details, onClose, onRetry, onDiscard, discardWarn }: { title: string; sentence: string; rows: [string, string][]; details: string; onClose: () => void; onRetry?: () => void; onDiscard?: () => void; discardWarn?: string }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="why">
        <p>{sentence}</p>
        <dl className="why-facts">{rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd className={k === 'Its words' ? 'why-words' : undefined}>{v}</dd></Fragment>)}</dl>
        {(onRetry || onDiscard) && <div className="row-btns two">
          {onDiscard && <button type="button" className="btn ghost why-discard" onClick={onDiscard}>Discard</button>}
          {onRetry && <button type="button" className="btn" onClick={onRetry}>Try again</button>}
        </div>}
        {discardWarn && <p className="hint small">{discardWarn}</p>}
        <CopyDetails text={details} />
      </div>
    </Sheet>
  )
}
