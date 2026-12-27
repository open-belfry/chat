import { shownTitle } from '../core/model'
import { noKeys } from '../core/nokeys'
import { peopleOnly, readsOnly } from './readline'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { NAME } from '../config'
import { useVersion } from '../core/store'
import { me } from '../core/sync'
import { displayName, group, pinnedAddrs, reactions, threadReplies, threadsOf, type Media , hashName } from '../core/model'
import { runsGroup, keepsSafe } from '../core/access'
import { topEmojis } from '../core/actions'
import {
  audienceOf, authorFromLink, deleteNote, editNote, noteDeleted, noteDraft, noteHash, noteLead, noteOf, pinNote, postNoteReply,
  publishNote, reactNote, readMinutes, saveNoteDraft, slugOf, usernameOf, webAddresses, MAX_TITLE, type Note,
} from '../core/notes'
import { addressesFor } from '../core/notescore'
import { PRIMARY } from '../config'
import { Avatar, Btn, Lightbox, PersonName, Sheet, fmtDay, fmtTime, openProfile, up, useMediaUrl, useWide } from './common'
import { ReactionChips } from './Reactions'
import { Markdown } from './markdown'
import { RichText, withRefLinks } from './Topics'
import { CheckIcon, ChevronDownIcon, CloseIcon, CopyIcon, GlobeIcon, ImageIcon, LinkIcon, LockIcon, MoreIcon, NoteIcon, PencilIcon, PeopleIcon, PushPinIcon, TrashIcon } from './icons'
import { AgentTag, Composer, JoinBar } from './Chat'
import { NoteField, type NoteFieldApi } from './NoteField'
import { useCommunityName } from './community'
import { mayPin } from './ChannelLine'
import { ownOrigin } from '../config'

const short = (u?: string) => u && noKeys(u.replace(/^https:\/\//, '')) // a note of somebody with no name on the web has a key in its address

// Notes (CH-93; boards notes/* on the Notes canvas; contract docs/notes.md): the card in the feed,
// the editor, the reading view, and the box a link to one shows.

const placeName = (groupId: string) => { const g = group(groupId); return !g ? 'this channel' : hashName(g) }
const chatLink = (n: Note) => `${ownOrigin()}${location.pathname}#/${noteHash(n)}`
const repliesOf = (n: Note) => threadsOf(n.h).get(n.addr)?.count ?? 0

/** The card in the feed (notes/feed-laptop): NOTE, the title, three lines, the replies, "edited". */
export function NoteCard({ note, onOpen }: { note: Note; onOpen: () => void }) {
  const n = repliesOf(note)
  return (
    <button type="button" className="note-card" aria-label={`Read the note ${note.title}`} onClick={(e) => { e.stopPropagation(); onOpen() }}>
      <span className="nk"><NoteIcon />NOTE{note.public && <span className="npub" title="Public: anyone on the web can read it"><GlobeIcon /></span>}</span>
      <span className="nt">{shownTitle(note.title)}</span>
      <span className="nl">{shownTitle(noteLead(note))}</span>
      <span className="nf2"><b>{n ? `${n} ${n === 1 ? 'reply' : 'replies'}` : 'Reply'}</b>{note.edited && <span>edited</span>}</span>
    </button>
  )
}

/** A note in its channel's feed: its author and time as any message's, the card, the reactions. */
export function NoteRow({ note, groupId, prevAt, frozen = false }: { note: Note; groupId: string; prevAt?: number; frozen?: boolean }) {
  const [acting, setActing] = useState<'menu' | 'emoji' | null>(null)
  const rx = reactions(groupId).get(note.addr) ?? []
  const d = new Date(note.published * 1000)
  const newDay = !prevAt || new Date(prevAt * 1000).toDateString() !== d.toDateString()
  const open = () => go(noteHash(note))
  const pending = !!note.ev.pending
  return (
    <>
      {newDay && <div className="day" role="separator"><span>{fmtDay(d)}</span></div>}
      <div id={'m-' + note.ev.id} className={'msg first note-row' + (pending ? ' pending' : '')}>
        <button className="face" onClick={() => openProfile(note.author)} aria-label={`${displayName(note.author)}: profile`}><Avatar opens pubkey={note.author} /></button>
        <div className="body">
          <div className="who"><button className="who-name" onClick={() => openProfile(note.author)}><PersonName pubkey={note.author} /></button><AgentTag pk={note.author} /><time>{fmtTime(note.published)}</time>{note.edited && <span className="edited" title={`Edited ${fmtTime(note.editedAt)}`}>edited</span>}</div>
          <NoteCard note={note} onOpen={open} />
          <ReactionChips chips={rx.map((r) => ({ emoji: r.emoji, who: r.at, mine: !!r.mine }))} disabled={pending || frozen}
            onToggle={(emoji) => { if (frozen) return; const r = rx.find((x) => x.emoji === emoji); void reactNote(note, emoji, r?.mine) }}
            onAdd={pending || frozen ? undefined : () => setActing('emoji')} />
        </div>
        {!pending && !frozen && <div className="msg-tools" role="toolbar" aria-label="Note actions"><button aria-label="More" title="More" onClick={() => setActing('menu')}><MoreIcon /></button></div>}
      </div>
      {acting && <NoteActions note={note} emojiOnly={acting === 'emoji'} onClose={() => setActing(null)} onOpen={open} />}
    </>
  )
}
const go = (path: string) => { location.hash = '#/' + path }

/** What one may do with a note: react, open, copy its link, pin, edit, delete (the author or a steward). */
function NoteActions({ note, onClose, onOpen, emojiOnly = false, onEdit }: { note: Note; onClose: () => void; onOpen?: () => void; emojiOnly?: boolean; onEdit?: () => void }) {
  const g = group(note.h)
  const rx = reactions(note.h).get(note.addr) ?? []
  const [confirm, setConfirm] = useState(false)
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState('')
  const pinnedNow = pinnedAddrs(note.h, mayPin(g)).includes(note.addr)
  const mine = note.author === me()
  const steward = !mine && !!g && !g.archived && (keepsSafe(g) || runsGroup(g))
  const web = webAddresses(note)
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(onClose, 600) } catch { setCopied('') } }
  if (editing) return <NoteEditor groupId={note.h} note={note} onClose={onClose} />
  if (confirm) return <DeleteNote note={note} onClose={onClose} />
  return (
    <Sheet title={note.title} hideTitle onClose={onClose}>
      <div className="emoji-row">
        {topEmojis(6).map((e) => { const r = rx.find((x) => x.emoji === e); return <button key={e} type="button" className={'emoji' + (r?.mine ? ' on' : '')} aria-pressed={!!r?.mine} onClick={() => { void reactNote(note, e, r?.mine); onClose() }}>{e}</button> })}
      </div>
      {!emojiOnly && <div className="act-group">
        {onOpen && <button className="act" onClick={() => { onClose(); onOpen() }}><NoteIcon /><span>Read the note</span></button>}
        <button className="act" onClick={() => void copy('chat', chatLink(note))}><LinkIcon /><span>{copied === 'chat' ? 'Copied' : 'Copy link'}</span></button>
        {web.public && <button className="act" onClick={() => void copy('public', web.public!)}><GlobeIcon /><span>{copied === 'public' ? 'Copied' : 'Copy the public address'}<small>{short(web.public)}</small></span></button>}
        {web.members && !web.public && <button className="act" onClick={() => void copy('members', web.members!)}><CopyIcon /><span>{copied === 'members' ? 'Copied' : 'Copy the members’ address'}<small>{short(web.members)}</small></span></button>}
        {runsGroup(g) && !note.ev.pending && <button className="act" onClick={() => { onClose(); void pinNote(note, !pinnedNow) }}><PushPinIcon /><span>{pinnedNow ? 'Unpin from the channel' : 'Pin to the channel'}</span></button>}
        {mine && !note.ev.pending && <button className="act" onClick={() => (onEdit ? (onClose(), onEdit()) : setEditing(true))}><PencilIcon /><span>Edit</span></button>}
        {(mine || steward) && !note.ev.pending && <button className="act danger" onClick={() => setConfirm(true)}><TrashIcon /><span>Delete</span></button>}
      </div>}
    </Sheet>
  )
}

/** notes/delete-laptop: it asks first, saying the replies go too. */
function DeleteNote({ note, onClose, onDone }: { note: Note; onClose: () => void; onDone?: () => void }) {
  const [err, setErr] = useState('')
  const n = repliesOf(note)
  const mine = note.author === me()
  return (
    <Sheet title="Delete this note?" onClose={onClose}>
      <p className="hint">It goes for everyone in {placeName(note.h)}{n ? `, with its ${n} ${n === 1 ? 'reply' : 'replies'}` : ''}. This can’t be undone.{!mine && ` ${displayName(note.author).split(/\s+/)[0]} is not told; the Activity log shows that you deleted it.`}</p>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="row-btns">
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <Btn className="btn danger" onClick={async () => { setErr(''); try { await deleteNote(note); onClose(); onDone?.() } catch (x) { setErr(x instanceof Error ? x.message : 'That didn’t work. Try again in a moment.') } }}>Delete</Btn>
      </div>
    </Sheet>
  )
}

// ---- the editor (notes/editor-*, publish-audience-laptop, public-confirm-laptop, editor-group-laptop, editor-closed-laptop)

type Choice = { id: 'members' | 'only' | 'public'; title: string; line: string; address?: string; pub: boolean }

/** The picture files a body names ("](att:pN)"), kept while this page lives (a draft keeps their names only). */
const draftFiles = new Map<string, Map<string, File>>()

export function NoteEditor({ groupId, note, initialBody, onClose, onPublished }: { groupId: string; note?: Note; initialBody?: string; onClose: () => void; onPublished?: (d: string) => void }) {
  useVersion()
  const g = group(groupId)
  const wide = useWide()
  const community = useCommunityName(NAME)
  const kept = note ? null : noteDraft(groupId)
  const [title, setTitle] = useState(note?.title ?? kept?.title ?? '')
  const [body, setBody] = useState(() => {
    if (note) return note.body
    const b = kept?.body ?? ''
    const add = (initialBody ?? '').trim()
    return add ? (b ? b.replace(/\s*$/, '\n\n') + add : add) : b
  })
  const [pub, setPub] = useState(note?.public ?? kept?.public ?? false)
  const files = useMemo(() => { if (note) return new Map<string, File>(); let m = draftFiles.get(groupId); if (!m) draftFiles.set(groupId, (m = new Map())); return m }, [groupId, note])
  const [, tick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [menu, setMenu] = useState(false)
  const [asking, setAsking] = useState(false)
  const [saved, setSaved] = useState(!!kept)
  const field = useRef<NoteFieldApi>(null)
  const picker = useRef<HTMLInputElement>(null)
  const dlg = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  const aud = audienceOf(g)
  const username = usernameOf(me())
  const slug = note?.d ?? (slugOf(title || 'note'))
  const addr = (p: boolean) => addressesFor(aud, username, slug, p, PRIMARY)
  const gname = g?.name ?? 'this group'
  const choices: Choice[] = !username || aud === 'private' || aud === 'event' ? [] : [
    aud === 'closed'
      ? { id: 'only', title: 'Members only', line: `Every member of ${community}; no web address`, pub: false } // a closed group: every member reads it
      : { id: 'members', title: 'Members only', line: `Members of ${community}, signed in`, address: short(addr(false).members), pub: false },
    { id: 'public', title: 'Public', line: 'Anyone on the web, also without an account', address: short(addr(true).public), pub: true },
  ]
  const AudIcon = peopleOnly(g) ? LockIcon : PeopleIcon // the lock: only some people can read it
  const fixed = peopleOnly(g) ? `Only the people of ${gname}` : 'Members only' // an event's or a closed group's note: every member reads it
  const current = choices.find((c) => c.pub === pub) ?? choices[0]
  const audLabel = choices.length ? current.title : fixed
  const heading = note ? 'Edit note' : pub && choices.length ? 'New public note' : `New note in ${placeName(groupId)}`

  // the draft saves by itself (a new note only)
  useEffect(() => {
    if (note) return
    const t = setTimeout(() => { saveNoteDraft(groupId, { title, body, public: pub, at: Math.floor(Date.now() / 1000) }); setSaved(!!(title.trim() || body.trim())) }, 400)
    return () => clearTimeout(t)
  }, [title, body, pub, groupId, note])

  useLayoutEffect(() => {
    const d = dlg.current
    if (!d) return
    if (!d.open) d.showModal()
    ;(d.querySelector<HTMLInputElement>('.ne-title'))?.focus({ preventScroll: true })
    if (title && !note) field.current?.focus()
    const cancel = (e: Event) => { e.preventDefault(); close() }
    d.addEventListener('cancel', cancel)
    return () => { d.removeEventListener('cancel', cancel); if (d.open) d.close() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    if (!note) saveNoteDraft(groupId, { title, body, public: pub, at: Math.floor(Date.now() / 1000) })
    onClose()
  }
  const addFiles = (list: File[]) => {
    let s = ''
    for (const f of list) {
      let id = 'p1'
      for (let n = 1; files.has(id) || body.includes(`](att:${id})`); n++) id = 'p' + (n + 1)
      files.set(id, f)
      s += `\n![${f.name.replace(/[\[\]\n]/g, '') || 'picture'}](att:${id})\n`
    }
    field.current?.insert(s)
    tick((x) => x + 1)
  }
  // the pictures the body names, in order
  const used = [...body.matchAll(/\]\(att:(p\d+)\)/g)].map((m) => m[1]).filter((id, i, a) => files.has(id) && a.indexOf(id) === i)
  const lost = [...body.matchAll(/!\[[^\]\n]*\]\(att:(p\d+)\)/g)].filter((m) => !files.has(m[1])).length

  const pick = (c: Choice) => {
    setMenu(false)
    if (c.pub && !pub) { setAsking(true); return } // asks once (notes/public-confirm-laptop)
    setPub(c.pub)
  }
  const publish = async () => {
    if (busy || !title.trim() || !body.trim()) return
    setBusy(true)
    setErr('')
    try {
      // the files in the order the body names them: att:0, att:1… (sync.ts puts each address in its place)
      let text = body.replace(/!\[([^\]\n]*)\]\(att:(p\d+)\)\n?/g, (m, _alt, id) => (files.has(id) ? m : '')) // a picture not kept on this device: dropped
      used.forEach((id, i) => { text = text.split(`](att:${id})`).join(`](att:${i})`) })
      const draft = { title: title.trim().slice(0, MAX_TITLE), body: text.trim(), public: pub && choices.length > 0, files: used.map((id) => files.get(id)!) }
      if (note) await editNote(note, draft)
      else {
        const d = await publishNote(groupId, draft)
        saveNoteDraft(groupId, null)
        files.clear()
        onPublished?.(d)
      }
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'That didn’t work. Try again in a moment.')
    } finally { setBusy(false) }
  }
  const discard = () => { saveNoteDraft(groupId, null); files.clear(); onClose() }
  const canPublish = !!title.trim() && !!body.trim() && !busy
  const audButton = choices.length
    ? <button type="button" className="ne-aud" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>{pub ? <GlobeIcon /> : <AudIcon />}<span>{audLabel}</span><ChevronDownIcon /></button>
    : <span className="ne-aud fixed"><AudIcon /><span>{audLabel}</span></span>

  return createPortal(
    <dialog ref={dlg} className={'note-editor' + (wide ? '' : ' full')} aria-labelledby={titleId} onMouseDown={(e) => { if (e.target === dlg.current) close() }}>
      <div className="ne-head">
        {wide ? <>
          <span className="ne-what"><NoteIcon /><span id={titleId}>{heading}</span></span>
          <span className="sp" />
          {audButton}
        </> : <>
          <button type="button" className="icon-btn ne-x" aria-label={note ? 'Close without saving' : 'Close (the draft is kept)'} onClick={close}><CloseIcon /></button>
          {/* at phone width the title holds the choice (notes/editor-web-phone, editor-iphone-visibility) */}
          {choices.length ? <button type="button" className="ne-what tap" id={titleId} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>{pub ? <GlobeIcon /> : <AudIcon />}<span>{heading}</span><ChevronDownIcon /></button>
            : <span className="ne-what" id={titleId}><AudIcon /><span>{heading}</span></span>}
          <span className="sp" />
        </>}
        <button type="button" className="ne-pub" disabled={!canPublish} aria-busy={busy || undefined} onClick={() => void publish()}>
          {busy ? (note ? 'Saving…' : 'Publishing…') : note ? 'Save' : 'Publish'}
        </button>
        {wide && <button type="button" className="icon-btn ne-x" aria-label={note ? 'Close without saving' : 'Close (the draft is kept)'} onClick={close}><CloseIcon /></button>}
      </div>
      {menu && choices.length > 0 && (
        <div className="ne-menu" role="menu" aria-label="Who can read it">
          {choices.map((c) => (
            <button key={c.id} type="button" role="menuitemradio" aria-checked={c.pub === pub} onClick={() => pick(c)}>
              {c.pub ? <GlobeIcon /> : <AudIcon />}
              <span><b>{c.title}</b>{c.address && <small className="addr">{c.address}</small>}<small>{c.line}</small></span>
              {c.pub === pub && <CheckIcon />}
            </button>
          ))}
        </div>
      )}
      {!wide && !choices.length && <div className="ne-fixed"><AudIcon />{fixed}</div>}
      <div className="ne-body">
        <input className="ne-title" placeholder="Title" aria-label="Title" value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); field.current?.focus() } }} />
        <NoteField ref={field} value={body} onChange={setBody} onFiles={addFiles}
          placeholder={<>Write here. Markdown works: <code>## heading</code>, <code>**bold**</code>, <code>- list</code>, <code>[link](…)</code>. Paste or drop a picture.</>} />
        {used.length > 0 && <div className="ne-pics">{used.map((id) => <DraftPic key={id} file={files.get(id)!} onRemove={() => { setBody((b) => b.replace(new RegExp(`\\n?!\\[[^\\]\\n]*\\]\\(att:${id}\\)\\n?`, 'g'), '\n')); files.delete(id); tick((x) => x + 1) }} />)}</div>}
      </div>
      {err && <div className="error ne-err" role="alert">{err}</div>}
      <div className="ne-foot">
        <span>{!title.trim() ? 'Publish needs a title' : !body.trim() ? 'Publish needs some text' : note ? '' : saved ? 'Draft saved' : ''}</span>
        <span className="sp" />
        {!note && (title.trim() || body.trim()) && <button type="button" className="linkish" onClick={discard}>Discard</button>}
        <button type="button" className="linkish" onClick={() => picker.current?.click()}><ImageIcon /> Picture</button>
        <span className="hint">Markdown</span>
        {used.length > 0 && <span className="hint">{used.length} {used.length === 1 ? 'picture' : 'pictures'}, sent with the note</span>}
        {lost > 0 && <span className="hint">{lost === 1 ? 'A picture' : `${lost} pictures`} not on this device any more</span>}
        <input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) addFiles(l) }} />
      </div>
      {asking && (
        <div className="ne-confirm" role="alertdialog" aria-labelledby={titleId + '-c'}>
          <h3 id={titleId + '-c'}>Make this note public?</h3>
          <p>Anyone on the web will be able to read it at {short(addr(true).public)}.</p>
          <div className="row-btns">
            <button type="button" className="btn ghost" onClick={() => setAsking(false)}>Cancel</button>
            <button type="button" className="btn" onClick={() => { setAsking(false); setPub(true) }}>Make public</button>
          </div>
        </div>
      )}
    </dialog>,
    document.body,
  )
}

function DraftPic({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [src, setSrc] = useState('')
  useEffect(() => { const u = URL.createObjectURL(file); setSrc(u); return () => URL.revokeObjectURL(u) }, [file])
  return <span className="ne-pic">{src && <img src={src} alt="" />}<span>{file.name}</span><button type="button" className="icon-btn" aria-label={`Remove ${file.name}`} onClick={onRemove}><CloseIcon /></button></span>
}

// ---- the body: the shared Markdown, its pictures only from the note's own files ----------

export function NoteBody({ note }: { note: Note }) {
  const media = useMemo(() => {
    const m = new Map<string, Media>()
    for (const t of note.ev.tags) {
      if (t[0] !== 'imeta') continue
      const f = Object.fromEntries(t.slice(1).map((p) => [p.slice(0, p.indexOf(' ')), p.slice(p.indexOf(' ') + 1)]))
      if (f.url) m.set(f.url, { url: f.url, mime: f.m ?? '', name: f.alt })
    }
    return m
  }, [note.ev])
  const pending = note.ev.pending as { attachments?: { blobKey: string; mime: string; name: string }[] } | undefined
  const plain = withRefLinks((t: string) => [t])
  // a picture's address, or null when it isn't one the note carries (only imeta-listed or pending ones show)
  const picUrl = (url: string): string | null => {
    const att = /^att:(\d+)$/.exec(url)
    if (att) { const a = pending?.attachments?.[Number(att[1])]; return a ? 'idb:' + a.blobKey : null }
    const m = media.get(url)
    return m && (m.mime.startsWith('image/') || /\.(jpe?g|png|gif|webp|avif)$/i.test(url) || m.mime === 'application/octet-stream') ? url : null
  }
  // UI-103: every picture of the note, in order, for the one viewer (who: the author; when: published)
  const pics = useMemo(() => {
    const out: Media[] = []
    for (const x of note.body.matchAll(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g)) { const u = picUrl(x[2]); if (u && !out.some((o) => o.url === u)) out.push({ url: u, mime: 'image/*', name: x[1] || undefined, from: { pubkey: note.author, at: note.published } }) }
    return out
  }, [note.body, note.ev]) // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<number | null>(null)
  const image = (url: string, alt: string, key: string): ReactNode | null => {
    const u = picUrl(url)
    if (!u) return null
    return <NotePic key={key} url={u} alt={alt} onOpen={() => setOpen(Math.max(0, pics.findIndex((p) => p.url === u)))} />
  }
  return <>
    <Markdown text={note.body} className="note-md" plain={Object.assign(plain, { image })} />
    {open !== null && pics.length > 0 && <Lightbox images={pics} start={open} onClose={() => setOpen(null)} />}
  </>
}
function NotePic({ url, alt, onOpen }: { url: string; alt: string; onOpen: () => void }) {
  const src = useMediaUrl(url)
  return src
    ? <a className="note-pic" href={src} target="_blank" rel="noreferrer noopener" onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); onOpen() }}><img src={src} alt={alt} loading="lazy" /></a>
    : <span className="note-pic loading" aria-label={alt || 'A picture'}>{src === '' ? 'Couldn’t be opened' : null}</span>
}

// ---- the reading view (notes/read-*): it covers the chat; one calm column ------------------

export function NoteView({ groupId, who, d }: { groupId: string; who: string; d: string }) {
  useVersion()
  const author = authorFromLink(who)
  const note = author ? noteOf(author, d) : undefined
  const [late, setLate] = useState(false)
  const [acting, setActing] = useState<'menu' | 'emoji' | null>(null)
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => { const t = setTimeout(() => setLate(true), 8000); return () => clearTimeout(t) }, [])
  const leave = () => up('c/' + encodeURIComponent(groupId))
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open], .lightbox')) leave() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [groupId]) // eslint-disable-line react-hooks/exhaustive-deps
  const g = group(groupId)
  const frozen = !!g?.archived, outside = readsOnly(g)
  const gone = author && noteDeleted(`30023:${author}:${d}`) && !note
  const bar = (
    <div className="nv-bar">
      <button type="button" className="nv-back" onClick={leave}><span>‹ {placeName(groupId)}</span></button>
      <span className="sp" />
      {note && <>
        <button type="button" className="nv-q" aria-label={copied ? 'Copied' : 'Copy link'} onClick={async () => { try { await navigator.clipboard.writeText(chatLink(note)); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* not allowed */ } }}><LinkIcon /><span className="lbl">{copied ? 'Copied' : 'Copy link'}</span></button>
        {note.author === me() && !note.ev.pending && !frozen && <button type="button" className="nv-q" aria-label="Edit" onClick={() => setEditing(true)}><PencilIcon /><span className="lbl">Edit</span></button>}
        {!note.ev.pending && !frozen && <button type="button" className="nv-q icon" aria-label="More" title="More" onClick={() => setActing('menu')}><MoreIcon /></button>}
      </>}
    </div>
  )
  if (!note || note.h !== groupId) return createPortal(
    <div className="note-view" role="main" aria-label="Note">{bar}
      <div className="nv-col"><p className="empty">{gone ? 'This note was deleted.' : author === null || late || (note && note.h !== groupId) ? 'This note isn’t here. It may have been deleted, or you can’t read it.' : 'Loading the note…'}</p></div>
    </div>, document.body)
  const rx = reactions(groupId).get(note.addr) ?? []
  const replies = threadReplies(groupId, note.addr)
  return createPortal(
    <div className="note-view" role="main" aria-label={note.title}>
      {bar}
      <article className="nv-col">
        <h1>{shownTitle(note.title)}</h1>
        <div className="nv-meta">
          <button type="button" className="face" onClick={() => openProfile(note.author)} aria-label={`${displayName(note.author)}: profile`}><Avatar pubkey={note.author} size={32} /></button>
          <b><PersonName pubkey={note.author} /></b><AgentTag pk={note.author} />
          <span>· {new Date(note.published * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(new Date(note.published * 1000).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })}{note.edited ? ' · edited' : ''} · {readMinutes(note.body)} min read</span>
          {note.public && <span className="npub" title="Public: anyone on the web can read it"><GlobeIcon /></span>}
        </div>
        <NoteBody note={note} />
        <div className="nv-after">
          <ReactionChips chips={rx.map((r) => ({ emoji: r.emoji, who: r.at, mine: !!r.mine }))} disabled={!!note.ev.pending || frozen || outside}
            onToggle={(emoji) => { const r = rx.find((x) => x.emoji === emoji); void reactNote(note, emoji, r?.mine) }}
            onAdd={note.ev.pending || frozen || outside ? undefined : () => setActing('emoji')} />
          <section className="nv-replies" aria-label="Replies">
            {replies.length > 0 && <h3>{replies.length} {replies.length === 1 ? 'reply' : 'replies'}</h3>}
            {replies.map((m) => (
              <div key={m.ev.id} id={'m-' + m.ev.id} className={'nv-reply' + (m.ev.pending ? ' pending' : '')}>
                <button type="button" className="face" onClick={() => openProfile(m.ev.pubkey)} aria-label={`${displayName(m.ev.pubkey)}: profile`}><Avatar pubkey={m.ev.pubkey} size={32} /></button>
                <div><div className="who"><b><PersonName pubkey={m.ev.pubkey} /></b><time>{fmtTime(m.ev.created_at)}</time></div><RichText text={m.text} groupId={groupId} /></div>
              </div>
            ))}
          </section>
          {outside && <JoinBar g={g!} />}
          {!frozen && !outside && <Composer groupId={groupId} voice={false} placeholder="Reply" chip={{ label: 'Reply', place: 'to the note' }} draft={'note:' + note.addr}
            onSend={(text, files) => postNoteReply(note, text, files)} />}
        </div>
      </article>
      {acting && <NoteActions note={note} emojiOnly={acting === 'emoji'} onClose={() => setActing(null)} onEdit={() => setEditing(true)} />}
      {editing && <NoteEditor groupId={groupId} note={note} onClose={() => setEditing(false)} />}
    </div>, document.body)
}

/** #/note/<username|npub>/<d>: a link without the channel (the web pages' "Open in the chat": a group's id
 *  carries its name, a public page mustn't give it away). It opens the note in its channel. */
export function NoteRoute({ who, d }: { who: string; d: string }) {
  useVersion()
  const author = authorFromLink(who)
  const note = author ? noteOf(author, d) : undefined
  const [late, setLate] = useState(false)
  useEffect(() => { const t = setTimeout(() => setLate(true), 8000); return () => clearTimeout(t) }, [])
  useEffect(() => { if (note) location.replace('#/' + `c/${encodeURIComponent(note.h)}/note/${who}/${d}`) }, [note, who, d])
  const gone = !!author && noteDeleted(`30023:${author}:${d}`)
  return <div className="screen"><div className="nv-col"><p className="empty">{note ? 'Opening the note…' : gone ? 'This note was deleted.' : author === null || late ? 'This note isn’t here. It may have been deleted, or you can’t read it.' : 'Loading the note…'}</p></div></div>
}

/** A link to a note (the chat's, or one of its web addresses) at the end of a message: title and author, never the address. */
export function NoteLinkBox({ who, d }: { who: string; d: string }) {
  useVersion()
  const author = authorFromLink(who)
  const note = author ? noteOf(author, d) : undefined
  const [late, setLate] = useState(false)
  useEffect(() => { const t = setTimeout(() => setLate(true), 6000); return () => clearTimeout(t) }, [])
  if (!note) {
    const gone = !!author && noteDeleted(`30023:${author}:${d}`)
    return (
      <div className="note-link off" role="note">
        <span className="ni"><NoteIcon /></span>
        <span className="nb"><span className="s">Note</span><b>{gone ? 'A deleted note' : author === null || late ? 'A note you can’t open here' : 'Loading the note…'}</b></span>
      </div>
    )
  }
  return (
    <a className="note-link" href={'#/' + noteHash(note)} onClick={(e) => e.stopPropagation()}>
      <span className="ni"><NoteIcon /></span>
      <span className="nb"><span className="s">Note in {placeName(note.h)} · {displayName(note.author)}</span><b>{shownTitle(note.title)}</b><span className="l">{shownTitle(noteLead(note, 120))}</span></span>
    </a>
  )
}

export { NoteActions }
