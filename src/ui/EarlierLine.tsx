// A new device and earlier messages (Encrypted canvas: encrypted/new-list, new-thread, new-asked,
// new-arrived, transition, lost-all): one line at the bottom of Messages and above the history of
// an encrypted conversation. It can't know which conversation a message it can't open belongs to
// (the alias hides it: the lead's ruling), so it speaks generally.
import { useEffect, useState } from 'react'
import { addedDevices, answerDevice, listWarnings, askForEarlier, askedNow, canAskForEarlier, olderDevices, sharedByNow, shareWith, unresolvedCount, type AddedDevice } from '../core/enc/runtime'
import { displayName } from '../core/model'
import { RemoveSheet } from './WhoCanRead'
import { missingLetterboxes, myDeviceRows, type SessionRow } from '../core/sealedrt'
import { useVersion } from '../core/store'
import { Btn, fmtDay, fmtTime, go } from './common'

const LOST_OK = 'belfry-enc-lost-ok'
const listOf = (names: string[], word: 'and' | 'or') => names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} ${word} ${names.at(-1)}`

export function EarlierLine({ where }: { where: 'list' | 'thread' }) {
  useVersion()
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [lostOk, setLostOk] = useState(() => { try { return localStorage.getItem(LOST_OK) === '1' } catch { return false } })
  useEffect(() => { void myDeviceRows().then(setRows) }, [])
  const missing = unresolvedCount() + missingLetterboxes()
  const shared = sharedByNow()
  const name = (k: string) => (rows ?? []).find((r) => r.client_pubkey === k)?.device || (rows ?? []).find((r) => r.client_pubkey === k)?.application_name || ''
  if (!missing) return shared && where === 'thread' ? <div className="enc-line quiet" role="note">Earlier messages shared by {name(shared.device) || 'another of your devices'}</div> : null
  const older = olderDevices()
  if (!older.length) { // §8 lost-all: none of the devices that could read them is signed in any more
    if (lostOk) return null
    return (
      <div className="enc-line" role="note">
        <b>Earlier messages can’t be recovered</b>
        <span>None of the devices that could read them is signed in any more. New messages work as usual.</span>
        {where === 'list' && <button className="link" onClick={() => { setLostOk(true); try { localStorage.setItem(LOST_OK, '1') } catch { /* private mode */ } }}>OK</button>}
      </div>
    )
  }
  // names from my sessions, once each; none known: "your other devices"
  const names = [...new Set(older.map(name).filter(Boolean))]
  const unnamed = names.length < older.length
  const asked = askedNow()
  if (asked && !canAskForEarlier()) return (
    <div className="enc-line" role="status">
      <b>Asked your other devices</b>
      <span>Earlier messages arrive here when {names.length && !unnamed ? listOf(names, 'or') : 'one of your other devices'} is next open.</span>
      <button className="link" onClick={() => go('me/devices')}>Your devices ›</button>
    </div>
  )
  return (
    <div className="enc-line" role="note">
      <b>Earlier messages are on your other devices</b>
      {where === 'list' && <span>{names.length && !unnamed ? `${listOf(names, 'and')} can` : 'Your other devices can'} share them with this one.</span>}
      <Btn className="link" onClick={async () => { await askForEarlier() }}>Ask for them</Btn>
    </div>
  )
}

/** On my other devices (encrypted/card, card-sharing, card-shared, card-remove; §17.9 for a reader):
 *  one card per added device, answered once for every conversation and every device. No "Not now". */
export function AddedCards() {
  useVersion()
  // what each key is comes from my own sessions, read now (ENC-112). One that isn't in them: read once more; not known: no card yet
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [reads, setReads] = useState(0)
  const waiting = addedDevices().filter((a) => !a.reader).map((a) => a.device).join()
  useEffect(() => { if (waiting) setReads(0) }, [waiting]) // another device came: asked again at once (the list can stay open for days)
  const unnamed = !rows || waiting.split(',').some((k) => k && !rows.some((r) => r.client_pubkey === k))
  useEffect(() => {
    if (!waiting || !unnamed) return
    let live = true
    const t = setTimeout(() => void myDeviceRows(0).then((r) => { if (!live) return; if (r) setRows(r); setReads((n) => n + 1) }), reads === 0 ? 0 : reads < 3 ? 4000 : 60_000)
    return () => { live = false; clearTimeout(t) }
  }, [waiting, unnamed, reads])
  const [said, setSaid] = useState<string[]>([]) // confirmations stay after their card went (card-shared, card-removed)
  const byName = (k: string) => (rows ?? []).find((r) => r.client_pubkey === k)
  const list = addedDevices().filter((a) => a.reader || (!!byName(a.device) && !(byName(a.device) as { website?: string }).website) || (!byName(a.device) && !!rows && reads >= 2))
  if (!list.length && !said.length && !listWarnings().fork && !listWarnings().strange) return null
  const name = (k: string) => (rows ?? []).find((r) => r.client_pubkey === k)?.device || (rows ?? []).find((r) => r.client_pubkey === k)?.application_name || 'A new device'
  const warn = listWarnings()
  return <>
    {warn.fork && <div className="enc-card warn" role="alert"><b>Your belfry gave out two different lists of your devices</b><p>Something is wrong on the belfry’s side. Tell its admins; check Me › Devices.</p></div>}
    {warn.strange > 0 && <div className="enc-card warn" role="alert"><b>A device that was never on your list got your messages</b><p>Someone may be reading what is sent to you. Tell the belfry’s admins; check Me › Devices.</p></div>}
    {said.map((t, i) => <div key={i} className="enc-card done" role="status">{t}<button className="link" onClick={() => setSaid(said.filter((_, j) => j !== i))}>OK</button></div>)}
    {list.map((a) => <AddedCard key={a.device} a={a} known={a.reader || !!byName(a.device)} name={a.reader ? displayName(a.device) : byName(a.device) ? name(a.device) : 'A device this app can’t name'} onSaid={(t) => setSaid((x) => [...x, t])} bunker={(rows ?? []).find((r) => r.client_pubkey === a.device) as { bunker_pubkey?: string } | undefined} />)}
  </>
}
function AddedCard({ a, name, known, bunker, onSaid }: { a: AddedDevice; name: string; /** the belfry says what it is: only then can it get earlier messages (ENC-112) */ known: boolean; bunker?: { bunker_pubkey?: string }; onSaid: (t: string) => void }) {
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState('')
  const when = new Date(a.at * 1000)
  const at = fmtDay(when) + ' ' + fmtTime(a.at)
  return (
    <div className="enc-card" role="region" aria-label={`${name} was added`}>
      {a.reader ? <>
        <b>{name} can now read your private messages</b>
        <button className="btn" onClick={async () => { await answerDevice(a, 'shared'); onSaid(`${name} reads your private messages from now on.`) }}>OK</button>
        <button className="link danger" onClick={() => setRemoving(true)}>Remove</button>
      </> : <>
        <b>{name} was added · {at}</b>
        <p>{known ? 'Share your earlier messages with it? If this wasn’t you, remove it.' : 'If this wasn’t you, remove it.'}</p>
        {known && <button className="btn" disabled={!!busy} onClick={async () => {
          setError(''); setBusy({ done: 0, total: 0 })
          try { await shareWith(a, (d, t) => setBusy({ done: d, total: t })); onSaid(`Earlier messages shared with ${name}`) } catch { setError('That did not work. Try again.') } finally { setBusy(null) }
        }}>{busy ? (busy.total ? `Sharing… ${busy.done} of ${busy.total}` : 'Sharing…') : 'Share earlier messages'}</button>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="link danger" disabled={!!busy} onClick={() => setRemoving(true)}>Remove this device</button>
      </>}
      {removing && <RemoveSheet r={a.reader ? { kind: 'agent', key: a.device, name } : { kind: 'device', key: a.device, name, bunker: bunker?.bunker_pubkey }} onClose={() => setRemoving(false)}
        onDone={async (said) => { setRemoving(false); await answerDevice(a, 'removed'); onSaid(said) }} />}
    </div>
  )
}
