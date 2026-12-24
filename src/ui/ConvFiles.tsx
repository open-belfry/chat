// A conversation's pictures and files (its menu's Photos and Files), as a channel has them: pictures as square cells, newest
// first, a tap opens the viewer; files a row each. They are opened on this device, as in the conversation: a few at a time.
import { useEffect, useMemo, useRef, useState } from 'react'
import { runByBelfry } from '../core/access'
import { LockPathScreen } from './LockPath'
import { readByConv } from './readline'
import { attachmentsOf, convName, fileUrl, peers, thread, type Conv, type Dm } from '../core/dm'
import { sizeLabel } from '../core/dmfiles'
import { displayName, type Media } from '../core/model'
import { isPicture, pictureType } from '../core/pictures'
import { useVersion } from '../core/store'
import { Btn, go, Lightbox, listWhen, up } from './common'
import { isNotes } from '../core/dm'

type Item = { key: string; d: Dm; name: string; mime: string; size: number; /** opened: a blob: address */ url: () => Promise<string> }
/** What was sent in CONV, newest first: its pictures, and the other files (a voice message is not a file). */
export function convMedia(conv: Conv): { photos: Item[]; files: Item[] } {
  const photos: Item[] = [], files: Item[] = []
  for (const d of [...thread(conv)].reverse()) {
    if (d.pending || d.failed) continue
    if (d.file && !d.file.mime.startsWith('audio/')) (isPicture(d.file.mime, d.file.name) ? photos : files).push({ key: d.rid, d, name: d.file.name, mime: d.file.mime, size: d.file.size, url: () => fileUrl(d) })
    d.attachments?.forEach((a, i) => (isPicture(a.type, a.name) ? photos : files).push({ key: d.rid + ':' + i, d, name: a.name, mime: a.type, size: a.size, url: async () => {
      const p = (await attachmentsOf(d))[i]
      if (!p?.data.length) throw new Error('not there')
      return URL.createObjectURL(new Blob([p.data as BlobPart], { type: isPicture(a.type, a.name) ? pictureType(a.type, a.name) : a.type }))
    } }))
  }
  return { photos, files }
}

/** Who can read a conversation (its menu's first row). */
export function ConvReadScreen({ conv }: { conv: Conv }) {
  useVersion()
  const ps = peers(conv), parent = 'dm/' + encodeURIComponent(conv)
  return ps.length === 1 && runByBelfry(ps[0]) ? <LockPathScreen kind="agent" parent={parent} /> : <LockPathScreen kind="e2e" who={readByConv(conv)} parent={parent} onWho={() => go(parent + '/lock')} />
}

const STEP = 18
export function ConvFilesScreen({ conv, kind }: { conv: Conv; kind: 'photos' | 'files' }) {
  useVersion()
  const all = convMedia(conv), list = kind === 'photos' ? all.photos : all.files
  const [n, setN] = useState(STEP)
  return (
    <div className="screen conv-files">
      <div className="topbar"><button className="icon-btn" aria-label="Back" onClick={() => up('dm/' + encodeURIComponent(conv))}>‹</button><h1>{kind === 'photos' ? 'Photos' : 'Files'}<small>{isNotes(conv) ? 'Notes to myself' : convName(conv)}</small></h1></div>
      <div className="scroll" onScroll={(e) => { const el = e.currentTarget; if (n < list.length && el.scrollHeight - el.scrollTop - el.clientHeight < 600) setN(n + STEP) }}>
        {!list.length ? <div className="empty">{kind === 'photos' ? 'Pictures sent here show up here.' : 'Files sent here show up here.'}</div>
          : kind === 'photos' ? <Photos list={list.slice(0, n)} /> : <div className="files-list">{list.slice(0, n).map((x) => <FileRow key={x.key} x={x} />)}</div>}
      </div>
    </div>
  )
}

function Photos({ list }: { list: Item[] }) {
  const [urls, setUrls] = useState<Record<string, string>>({}) // '' : it can't be opened
  const asked = useRef(new Set<string>())
  const [open, setOpen] = useState<string | null>(null)
  const keys = list.map((x) => x.key).join()
  useEffect(() => { for (const x of list) if (!asked.current.has(x.key)) { asked.current.add(x.key); x.url().then((u) => setUrls((m) => ({ ...m, [x.key]: u })), () => setUrls((m) => ({ ...m, [x.key]: '' }))) } }, [keys]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => list.filter((x) => urls[x.key]), [keys, urls]) // eslint-disable-line react-hooks/exhaustive-deps
  const media = (x: Item): Media => ({ url: urls[x.key], mime: pictureType(x.mime, x.name), name: x.name, size: x.size, from: /^[0-9a-f]{64}$/.test(x.d.from) ? { pubkey: x.d.from, at: x.d.at } : undefined })
  return (
    <>
      <div className="photo-grid conv-photos">
        {list.map((x, i) => urls[x.key] === '' ? <span key={x.key} className="cell bad">Couldn’t be opened</span>
          : <button key={x.key} type="button" className="cell" disabled={!urls[x.key]} aria-label={`Picture ${i + 1} of ${list.length}`} onClick={() => setOpen(x.key)}>{urls[x.key] && <img src={urls[x.key]} alt="" loading="lazy" />}</button>)}
      </div>
      {open !== null && <Lightbox images={shown.map(media)} start={shown.findIndex((x) => x.key === open)} onClose={() => setOpen(null)} />}
    </>
  )
}

function FileRow({ x }: { x: Item }) {
  const [bad, setBad] = useState(false)
  const ext = (x.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? x.mime.split('/')[1] ?? 'file').toUpperCase().slice(0, 4)
  return (
    <Btn className="file-row" onClick={async () => { try { Object.assign(document.createElement('a'), { href: await x.url(), download: x.name }).click(); setBad(false) } catch { setBad(true) } }}>
      <span className="dm-filebadge" aria-hidden="true">{ext}</span>
      <span className="t"><b>{x.name}</b><small>{bad ? 'Couldn’t be opened' : [x.d.mine ? 'You' : /^[0-9a-f]{64}$/.test(x.d.from) ? displayName(x.d.from) : x.d.fromName || x.d.from, x.size ? sizeLabel(x.size) : '', listWhen(x.d.at)].filter(Boolean).join(' · ')}</small></span>
    </Btn>
  )
}
