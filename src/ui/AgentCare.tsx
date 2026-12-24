// SRV-142 (boards home/agent-care-edit, -picture, -description, -instructions; Home canvas, note n-srv142;
// server docs/agents.md "Description, picture and instructions"): my agent that runs elsewhere, on its
// edit page: its picture on top (Change picture: Choose a picture · Take a photo · Remove picture), then
// Name ›, Description ›, Instructions ›. Description and Instructions are their own screens (Save top
// right); an unsaved text stays while this page is open (in memory: instructions never on the device).
// The stewards' read-only page is AgentStewardRead.tsx (to be confirmed by Xavier: it can go alone).
import { useEffect, useState } from 'react'
import { nip19 } from 'nostr-tools'
import { useVersion } from '../core/store'
import { agentDescription, agentGivenName, agentOwner, agentPicture } from '../core/access'
import { displayName } from '../core/model'
import { me } from '../core/sync'
import {
  DESC_MAX, cachedInstructions, draftOf, failWords, getInstructions, oneParagraph, saveAgentCare, saveInstructions, setAgentPicture, setDraft,
  type Instructions,
} from '../core/agentcare'
import { usePaneTurn, Avatar, SheetOrPopover, back, go, takeAnchor, type Anchor } from './common'
import { RenameSheet } from './AgentPrompt'
import { CameraIcon, ChevronRightIcon, ImageIcon, PencilIcon, TrashIcon } from './icons'
import { StewardInstructions, STEWARDS_READ } from './AgentStewardRead'

const nameOf = (pk: string) => agentGivenName(pk) || displayName(pk)
export const pkOf = (id: string) => { try { const d = nip19.decode(id); return d.type === 'npub' ? d.data : /^[0-9a-f]{64}$/.test(id) ? id : '' } catch { return /^[0-9a-f]{64}$/.test(id) ? id : '' } }
const count = (n: number, max: number) => `${n.toLocaleString('en')} / ${max.toLocaleString('en')}`

/** Its instructions, asked once per page view (kept in memory only). */
export function useInstructions(pk: string): [Instructions | 'here' | 'none' | 'error' | null, (v: Instructions) => void] {
  const [st, setSt] = useState<Instructions | 'here' | 'none' | 'error' | null>(cachedInstructions(pk) ?? null)
  const turn = usePaneTurn()
  useEffect(() => { if (!pk) return; let on = true; getInstructions(pk).then((r) => { if (on) setSt(r) }, () => { if (on && !cachedInstructions(pk)) setSt('error') }); return () => { on = false } }, [pk, turn])
  return [st, setSt]
}

/** home/agent-care-edit: the picture, Name ›, Description ›, Instructions ›, for my agent run elsewhere. */
export function AgentCareCard({ pk }: { pk: string }) {
  useVersion()
  const [renaming, setRenaming] = useState(false)
  const [menu, setMenu] = useState<Anchor | null | undefined>(undefined)
  const [pic, setPic] = useState('')
  const [st] = useInstructions(pk)
  const npub = nip19.npubEncode(pk)
  const desc = agentDescription(pk)
  const instr = typeof st === 'object' && st ? (draftOf(pk) ?? st.text) : ''
  const picked = async (f: File | undefined) => {
    setMenu(undefined)
    if (!f) return
    setPic('Uploading…')
    try { await setAgentPicture(pk, f); setPic('') } catch (e) { setPic(failWords(e)) }
  }
  const remove = async () => { setMenu(undefined); setPic('Removing…'); try { await saveAgentCare(pk, { picture: null }); setPic('') } catch (e) { setPic(failWords(e)) } }
  return <>
    <div className="ac-head">
      <button type="button" className="ac-face" aria-label="Change picture" onClick={() => setMenu(takeAnchor())}>
        <Avatar pubkey={pk} size={96} /><span className="ac-badge" aria-hidden="true"><ImageIcon /></span>
      </button>
      <button type="button" className="link ac-change" onClick={() => setMenu(takeAnchor())}>Change picture</button>
      {pic && <p className={'hint ac-pic' + (/…$/.test(pic) ? '' : ' error')} role="status">{pic}</p>}
    </div>
    <section className="card ac-card" aria-label={nameOf(pk)}>
      <button type="button" className="ac-row" onClick={() => setRenaming(true)}><span className="l">Name</span><span className="v">{nameOf(pk)}</span><PencilIcon /></button>
      <button type="button" className="ac-row tall" onClick={() => go(`u/${npub}/description`)}>
        <span className="t"><span className="l">Description</span><span className={'s' + (desc ? '' : ' ph')}>{desc || `Say in a few words what ${nameOf(pk)} does.`}</span></span><ChevronRightIcon />
      </button>
      <button type="button" className="ac-row tall" onClick={() => go(`u/${npub}/instructions`)}>
        <span className="t"><span className="l">Instructions</span><span className={'s two' + (instr.trim() ? '' : ' ph')}>{st === null ? '…' : st === 'error' ? 'They open when the belfry is reachable.' : instr.trim() || `Tell ${nameOf(pk)} what to do and how.`}</span></span><ChevronRightIcon />
      </button>
    </section>
    <p className="hint ac-foot">{nameOf(pk)} reads its instructions from the belfry.{STEWARDS_READ ? ' The stewards can read them too.' : ''}</p>
    {renaming && <RenameSheet pk={pk} onClose={() => setRenaming(false)} />}
    {menu !== undefined && <SheetOrPopover title="Picture" anchor={menu} onClose={() => setMenu(undefined)}>
      <div className="home-card ac-picmenu">
        <label className="home-row"><span className="row-ico"><ImageIcon /></span><span className="t"><b>Choose a picture</b></span>
          <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void picked(f) }} /></label>
        <label className="home-row"><span className="row-ico"><CameraIcon /></span><span className="t"><b>Take a photo</b></span>
          <input type="file" accept="image/*" capture="user" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void picked(f) }} /></label>
        {agentPicture(pk) && <button type="button" className="home-row danger" onClick={() => void remove()}><span className="row-ico"><TrashIcon /></span><span className="t"><b>Remove picture</b></span></button>}
      </div>
    </SheetOrPopover>}
  </>
}

/** A screen with ‹, a title and Save top right; ‹ keeps an unsaved text (in memory) for next time. */
function EditScreen({ title, onBack, save, can, saving, children }: { title: string; onBack: () => void; save?: () => void; can: boolean; saving: boolean; children: React.ReactNode }) {
  return (
    <div className="screen ap-screen ac-screen">
      <div className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={onBack}>‹</button>
        <h1>{title}</h1>
        {save && <button className="btn small ap-save" disabled={!can || saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>}
      </div>
      <div className="scroll pad">{children}</div>
    </div>
  )
}

/** #/u/<npub>/description (home/agent-care-description): one paragraph, 500 characters. */
const descDrafts = new Map<string, string>()
export function AgentDescriptionScreen({ id }: { id: string }) {
  useVersion()
  const pk = pkOf(id)
  const mine = !!pk && agentOwner(pk) === me() && pk !== me()
  const saved = agentDescription(pk) ?? ''
  const [text, setText] = useState(descDrafts.get(pk) ?? saved)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const t = oneParagraph(text).trim()
  const leave = () => back(`u/${nip19.npubEncode(pk)}/edit`)
  const can = mine && t !== saved && t.length <= DESC_MAX
  const save = async () => {
    if (!can || saving) return
    setErr(''); setSaving(true)
    try { await saveAgentCare(pk, { description: t || null }); descDrafts.delete(pk); leave() } catch (e) { setErr(failWords(e)); setSaving(false) }
  }
  return (
    <EditScreen title="Description" onBack={() => { if (t !== saved) descDrafts.set(pk, text); else descDrafts.delete(pk); leave() }} save={mine ? () => void save() : undefined} can={can} saving={saving}>
      {!mine ? <div className="empty">Only its member can change this agent.</div> : <>
        <textarea className="input ap-text ac-desc" aria-label="Description" rows={5} autoFocus readOnly={saving} value={text}
          placeholder={`What does ${nameOf(pk)} do? For example: keeps the garden rota and posts a reminder the evening before each shift.`}
          onChange={(e) => setText(oneParagraph(e.target.value))} />
        {err && <p className="error" role="alert">{err}</p>}
        <p className={'hint ap-foot' + (t.length > DESC_MAX ? ' over' : '')}>
          {t.length > DESC_MAX ? <span className="error">{(t.length - DESC_MAX).toLocaleString('en')} {t.length - DESC_MAX === 1 ? 'character' : 'characters'} too many.</span>
            : <span>One paragraph. It shows on {nameOf(pk)}’s profile and wherever people look {nameOf(pk)} up.</span>}
          <span className="ap-count">{count(t.length, DESC_MAX)}</span>
        </p>
      </>}
    </EditScreen>
  )
}

/** #/u/<npub>/instructions (home/agent-care-instructions): its member edits (20,000 characters); a
 *  steward reads (AgentStewardRead.tsx). */
export function AgentInstructionsScreen({ id }: { id: string }) {
  useVersion()
  const pk = pkOf(id)
  const [st, setSt] = useInstructions(pk)
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const saved = typeof st === 'object' && st ? st : null
  useEffect(() => { if (saved && saved.mayEdit && text === null) setText(draftOf(pk) ?? saved.text) }, [saved, text, pk])
  const npub = pk ? nip19.npubEncode(pk) : ''
  if (saved && !saved.mayEdit) return <StewardInstructions pk={pk} st={saved} />
  const cur = text ?? ''
  const changed = !!saved && cur.trim() !== saved.text.trim()
  const fits = !!saved && cur.trim().length <= saved.max
  const leave = () => back(`u/${npub}/edit`)
  const save = async () => {
    if (!saved || !changed || !fits || saving) return
    setErr(''); setSaving(true)
    try { setSt(await saveInstructions(pk, cur)); leave() } catch (e) { setErr(failWords(e)); setSaving(false) }
  }
  return (
    <EditScreen title="Instructions" onBack={() => { setDraft(pk, changed ? cur : undefined); leave() }} save={saved ? () => void save() : undefined} can={changed && fits} saving={saving}>
      {st === null && <div className="spinner" aria-label="Loading" />}
      {st === 'error' && <div className="empty">No connection to the belfry: the instructions open as soon as it is back.</div>}
      {(st === 'none' || st === 'here') && <div className="empty">{st === 'here' ? 'The belfry runs this agent: its instructions are on its page.' : 'Only its member and the stewards read these instructions.'}</div>}
      {saved && <>
        <textarea className="input ap-text ap-full ac-instr" aria-label="Instructions" autoFocus readOnly={saving} value={cur} onChange={(e) => setText(e.target.value)}
          placeholder={`What should ${nameOf(pk)} do, and how? For example: keep the garden rota and post a reminder the evening before each shift.`} />
        {err && <p className="error" role="alert">{err}</p>}
        <p className={'hint ap-foot' + (cur.trim().length > saved.max ? ' over' : '')}>
          {cur.trim().length > saved.max ? <span className="error">{(cur.trim().length - saved.max).toLocaleString('en')} characters too many.</span>
            : <span>{nameOf(pk)} reads these from the belfry. Only you edit them{STEWARDS_READ ? '; the stewards can read them' : ''}.</span>}
          <span className="ap-count">{count(cur.trim().length, saved.max)}</span>
        </p>
      </>}
    </EditScreen>
  )
}
