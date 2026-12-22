// UI-101 / UI-102 (Xavier 22 Dec, web first, with a screenshot of the Claude app's field in focus): the composer's
// lower row in focus is + · the chip · (space) · microphone · send.
//  - The chip says what will be posted and where: the type in full strength, the place dimmed ("Message #requests",
//    "To-do #garden", "Message Ana", "Reply in thread"). Where more than one type makes sense a tap opens a small
//    menu (Message, To-do; a list a third type, Note, can join once notes exist, CH-93); else it only informs.
//  - The microphone records a voice message at once with the recorder (core/recorder.ts: each second is on the
//    device, a reload or a crash loses nothing; a recording left over comes back in the same field). The row becomes
//    ✕ · a red dot, the time and the level · send; send stops it and posts it with the text already typed, as the
//    audio attachment of today's recordings. ✕ asks first past 10 seconds.
import { useEffect, useRef, useState } from 'react'
import { plainError } from '../core/net'
import { canRecord, clock, current, discard, elapsed, filesOf, level, recover, start, stop, type RecMeta } from '../core/recorder'
import { useRecorder } from './Recorder'
import { ArrowUpIcon, CheckIcon, CloseIcon, MicIcon } from './icons'

export type ChipType = 'message' | 'todo' | 'note'
/** CH-93: Note, the third type, opens the note editor with what was typed (it is never the chip's own state). */
export const CHIP_LABEL: Record<ChipType, string> = { message: 'Message', todo: 'To-do', note: 'Note' }

/** The chip: TYPE strong, PLACE dimmed (cut with … when long, the type never). TYPES with more than one entry: a tap
 *  opens the menu. */
export function TypeChip({ label, place, types, type, onPick }: { label: string; place?: string; types?: ChipType[]; type?: ChipType; onPick?: (t: ChipType) => void }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', out, true)
    document.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc, true) }
  }, [open])
  const words = <><b className="tc-type">{label}</b>{place && <span className="tc-place">{place}</span>}</>
  if (!types || types.length < 2 || !onPick) return <span className="type-chip info" title={place ? `${label} ${place}` : label}>{words}</span>
  return (
    <span className="chip-wrap" ref={wrap}>
      <button type="button" className="type-chip" aria-haspopup="menu" aria-expanded={open} title={place ? `${label} ${place}` : label}
        aria-label={`${label}${place ? ' ' + place : ''}: change what to post`} onClick={() => setOpen((o) => !o)}>{words}</button>
      {open && (
        <span className="chip-menu" role="menu">
          {types.map((t) => (
            <button key={t} type="button" role="menuitemradio" aria-checked={t === type} onClick={() => { setOpen(false); onPick(t) }}>
              <span>{CHIP_LABEL[t]}</span>{t === type && <CheckIcon />}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

const BARS = 18
/** A voice message for the field KEY (null: none here). POST sends the files (and the field's text) the way this
 *  conversation sends; it throws when nothing was kept. */
export function useVoice(key: string | null, post: (files: File[], ms: number) => Promise<void>) {
  const live = useRecorder() // a render every quarter second while it runs
  const gid = 'q:' + (key ?? '')
  const [held, setHeld] = useState<RecMeta | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lv = useRef<number[]>([])
  // a voice message left over here (the page reloaded or crashed while it recorded): back in its field
  useEffect(() => { setHeld(null); if (key) void recover().then((l) => setHeld(l.find((m) => m.groupId === gid) ?? null)) }, [gid]) // eslint-disable-line react-hooks/exhaustive-deps
  const mine = key && live && live.groupId === gid ? live : null
  if (mine) { lv.current = [...lv.current, level()].slice(-BARS) } else if (lv.current.length && !held) lv.current = []
  const on = !!mine || !!held
  const ms = mine ? elapsed() : held?.ms ?? 0
  const begin = async () => {
    setError('')
    if (current() && !mine) { setError('Another recording is running: finish it first.'); return }
    try { lv.current = []; await start(gid) } catch (x) {
      setError(x instanceof DOMException && (x.name === 'NotAllowedError' || x.name === 'SecurityError')
        ? 'Your browser didn’t allow the microphone. Allow it for this site (in the address bar or the browser’s settings), then tap the microphone again.'
        : x instanceof DOMException && x.name === 'NotFoundError' ? 'No microphone was found on this device.' : plainError(x))
    }
  }
  const cancel = async () => {
    if (ms > 10_000 && !window.confirm(`Throw away this voice message (${clock(ms)})? It can’t be brought back.`)) return
    const m = mine ? await stop() : held
    if (m) await discard(m.id)
    setHeld(null); setError('')
  }
  const send = async () => {
    if (busy) return
    setBusy(true); setError('')
    try {
      const m = mine ? await stop() : held
      if (!m) return
      setHeld(m) // until it is out: a failure leaves it here, Send tries again
      const files = await filesOf(m)
      if (!files.length) throw new Error('Nothing was recorded.')
      await post(files, m.ms)
      await discard(m.id)
      setHeld(null)
    } catch (x) { setError(plainError(x)) } finally { setBusy(false) }
  }
  const allowed = !!key && canRecord()
  const mic = allowed && !on ? <button type="button" className="mic" aria-label="Record a voice message" onClick={() => void begin()}><MicIcon /></button> : null
  const shown = lv.current.length ? lv.current : []
  const row = on ? (
    <div className="bar rec-row" role="group" aria-label="Voice message">
      <button type="button" className="rec-x" aria-label="Cancel the voice message" onClick={() => void cancel()}><CloseIcon /></button>
      <span className="rec-live" role="timer" aria-label={`${mine ? 'Recording' : 'Recorded'} ${clock(ms)}`}>
        <span className={'rec-dot' + (mine ? ' on' : '')} aria-hidden="true" />
        <span className="rec-t">{clock(ms)}</span>
        <span className="rec-lvl" aria-hidden="true">{Array.from({ length: BARS }, (_, i) => { const v = shown[i - (BARS - shown.length)] ?? 0; return <i key={i} style={{ height: `${Math.max(3, Math.round(v * 22))}px` }} /> })}</span>
        {!mine && <span className="rec-kept">kept on this device</span>}
      </span>
      <button type="button" className="send" aria-label="Send the voice message" aria-busy={busy || undefined} disabled={busy} onClick={() => void send()}><ArrowUpIcon /></button>
    </div>
  ) : null
  return { mic, row, on, error, clearError: () => setError('') }
}

