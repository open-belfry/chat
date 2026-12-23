import { useState } from 'react'
import { createDropLink, dropUrl } from '../core/actions'
import { dropLinks, nameOf } from '../core/model'
import { useVersion } from '../core/store'
import { copyText } from './LinkPair'
import { QrImg } from './QrCode'
import { Sheet, Btn } from './common'

// Drop box links (Files tab): anyone with the link or its QR code uploads photos and files to
// this channel, without an account; they may add their name, or sign in to post as themselves.
// The link is a NIP-78 event in the group with a NIP-40 expiry; Belfry serves the upload page.

const DAYS: [number, string][] = [[1, '1 day'], [7, '1 week'], [30, '1 month']]
const until = (ts: number) => new Date(ts * 1000).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** CH-127: the Files screen's ⋯ → New drop box link: the sheet, then the link to share. */
export function NewDropLink({ groupId, onClose }: { groupId: string; onClose: () => void }) {
  const [made, setMade] = useState<string | null>(null)
  return made ? <ShareSheet groupId={groupId} token={made} onClose={onClose} /> : <NewDropSheet groupId={groupId} onClose={onClose} onMade={setMade} />
}

function NewDropSheet({ groupId, onClose, onMade }: { groupId: string; onClose: () => void; onMade: (token: string) => void }) {
  const [days, setDays] = useState(7)
  const [login, setLogin] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <Sheet title="New drop link" onClose={onClose}>
      <p style={{ margin: '0 0 12px' }}>People with the link upload photos and files to <b>{nameOf(groupId)}</b>. They can add their name afterwards, or sign in to post as themselves.</p>
      <div className="field"><span>Works for</span>
        <div className="chips">{DAYS.map(([d, label]) => <button key={d} type="button" className={'chip' + (d === days ? ' on' : '')} onClick={() => setDays(d)}>{label}</button>)}</div>
      </div>
      <div className="choice">
        <button type="button" className={!login ? 'on' : ''} onClick={() => setLogin(false)}><b>Anyone</b><small>No account needed</small></button>
        <button type="button" className={login ? 'on' : ''} onClick={() => setLogin(true)}><b>Members</b><small>Must sign in to upload</small></button>
      </div>
      <Btn className="btn" disabled={busy} onClick={async () => { setBusy(true); try { onMade(await createDropLink(groupId, days, login)) } finally { setBusy(false) } }}>Create link</Btn>
    </Sheet>
  )
}

function ShareSheet({ groupId, token, onClose }: { groupId: string; token: string; onClose: () => void }) {
  useVersion()
  const url = dropUrl(token)
  const l = dropLinks(groupId).find((x) => x.token === token)
  const [copied, setCopied] = useState(false)
  const copy = async () => { await copyText(url); setCopied(true); setTimeout(() => setCopied(false), 1500) }
  return (
    <Sheet title="Drop link" onClose={onClose}>
      <QrImg className="drop-qr" value={url} alt="QR code of the drop link" />
      <div className="drop-url"><code>{url}</code></div>
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <Btn className="btn" style={{ flex: 1 }} onClick={() => copy()}>{copied ? 'Copied' : 'Copy link'}</Btn>
        {'share' in navigator && <Btn className="btn ghost" style={{ flex: 1 }} onClick={() => navigator.share({ title: 'Drop box', url }).catch(() => {})}>Share…</Btn>}
      </div>
      {l && <p className="hint" style={{ fontSize: 13, marginTop: 12 }}>Works until {until(l.expires)} · {l.login ? 'signed-in members only' : 'anyone with the link'}. </p>}
    </Sheet>
  )
}
