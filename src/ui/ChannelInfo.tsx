import { shownTitle } from '../core/model'
import { CommentShell } from './CommentMenu'
import { todoLink } from './links'
import { AliasFailed, channelAddress, checkAlias, mailOff, setAlias, setMailOn, type AliasCheck } from '../core/mailalias'
import { keptGet, keptNow, keptSet } from '../core/keep'
import { ArrowIcon, MoveColumn, MovedBar, MovedFoot, MovedHere } from './TodoMove'
import { groupVersion, movingTo } from '../core/todomove'
import { isRecord, readVersion, type Rumor } from '../core/expenses'
import { money, nameOf as recordName } from './expensewords'
import { ExpenseSettingRows, sameSetting, saveSetting, settingNow, type ExpSetting } from './ExpenseSettings'
import { ByDay, DueSheet, dueLong, dueWords, editWords, GiveSheet, GroupTodos, InPlace, MenuRow, TodoCtas, TodoDesc, TodoEditScreen, dueShort, TodoFiles, TodoWho, type WhoActs } from './TodoColumn'
import { TodoStateIcon } from './Activity'
import { acceptedHere } from '../core/requests'
import { DecisionMark } from './Pending'
import { TodoField, todoOver } from './TodoField'
import { isPicture, isPictureMedia, isVisual } from '../core/pictures'
import { roleBadge } from '../core/roles'
import { roleWord } from '../core/checkin'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { FORWARD_ERRORS, ForwardFailed, loadForward, onDemoForward, resendForward, setForward, type Forward } from '../core/mailforward'
import { extras, placeLabel } from '../core/people'
import { Linkify, Markdown } from './markdown'
import { Composer, eventTags, JoinBar } from './Chat'
import { readsOnly } from './readline'
import { RichText } from './Topics'
import { OgCard } from './LinkPreview'
import { shownFor } from '../core/linkpreview'

const MembersMap = lazy(() => import('./MembersMap'))
import { GROUP_TAGS_MAX, groupTagWord, setArchived, mayPickAddress, setInbox, setVisibility, setWebPage } from '../core/actions'
import { inboxKnown, isInbox, isPublicChannel, mailLocal, publicPeriods, slugify, webPage, WEB_RESERVED, type ChannelVisibility, EVERYBODY, type Group, type WebPage, nameOf, isAppGroupId , hashName } from '../core/model'
import { NAME, PRIMARY } from '../config'
import { addTask, admit, assignTask, editGroupTodo, giveTodo, commentTask, decline, DEFAULT_PROMPT, editChannel, editPod, joinGroup, leaveGroup, setMemberLabels, taskAction } from '../core/actions'
import { sizeLabel } from '../core/dmfiles'
import type { Media } from '../core/model'
import { parseMedia, mediaFrom, allGroups, archivable, authorOf, viaAirtable, followsIt, channelIcon, displayName, group, groups, guestJoins, memberLabels, messages, doneBy, doneToday, recentlyActive, tasklist, isWorking, workingSince, type Task } from '../core/model'
import { isGuest } from '../core/invite'
import { useVersion } from '../core/store'
import { privateHere } from '../core/enc/runtime'
import { InviteSheet } from './Invite'
import { canAdmin, mustAsk, runsGroup } from '../core/access'
import { me } from '../core/sync'
import { Avatar, listWhen, useMailAlias, useMediaUrl, back, devMode, fmtDay, fmtTime, go, Guard, MediaGrid, openProfile, Sheet, SheetOrPopover, Btn, Form, Tabs, useNow, WorkRing, type Anchor } from './common'
import { all, type Ev } from '../core/store'
import { isAdmin } from '../core/access'
import { GroupRequest } from './Requests'
import { groupRequestsFor, openApplications } from '../core/requests'
import { ArchiveIcon, CalendarIcon, LinkIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, GearIcon, PencilIcon, GlobeIcon, LockIcon, MoreIcon, ThreadIcon, TrashIcon } from './icons'
import { ArchivedBar } from './GroupPage'
import { CardSettings } from './Card'

type Tab = 'about' | 'tasks' | 'members' | 'files' | 'log'

export function ChannelInfo({ id, initial = 'about' }: { id: string; initial?: Tab }) {
  useVersion()
  const [tab, setTab] = useState<Tab>(initial)
  const [settings, setSettings] = useState(false)
  const g = group(id)
  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={() => back('c/' + id)}>‹</button>
        <h1>{channelIcon(g)} {nameOf(id)}</h1>
        {g && runsGroup(g) && !g.archived && <button className="icon-btn" aria-label="Settings" onClick={() => setSettings(true)}><GearIcon /></button>}
      </div>
      {g?.archived && <ArchivedBar g={g} />}
      {/* archived: what there is to read (no to-dos to tick) */}
      <ChannelInfoBody id={id} tab={g?.archived && tab === 'tasks' ? 'about' : tab} setTab={setTab} tabs={g?.archived ? [['about', 'About'], ['members', followsIt(g) ? 'Followers' : 'Members'], ['files', 'Files'], ['log', 'Log']] : undefined} />
      {settings && <ChannelSettingsSheet id={id} onClose={() => setSettings(false)} />}
    </div>
  )
}

/** The tabs and their content (also the pulled-down channel header's full view). */
export function ChannelInfoBody({ id, tab, setTab, tabs }: { id: string; tab: Tab; setTab: (t: Tab) => void; tabs?: [Tab, string][] }) {
  return (
    <>
      <Tabs tab={tab} setTab={setTab} tabs={tabs} />
      <div className="scroll">
        {tab !== 'about' && tab !== 'log' && <Summary id={id} tab={tab} open={setTab} />}
        {tab === 'about' && <About id={id} />}
        {tab === 'tasks' && <GroupTodos groupId={id} />}
        {tab === 'members' && <Members groupId={id} />}
        {tab === 'files' && <Files groupId={id} />}
        {tab === 'log' && <Log groupId={id} />}
      </div>
    </>
  )
}
export { Tabs }

/** About a channel (Xavier, 2026-11-12: no boxes): its description, "2/12 active members" with
 *  an invite link, the e-mail line, its web page. Settings: the gear in the header
 *  (ChannelSettingsSheet). COMPACT: under the pulled-down header, which shows the description,
 *  members and photos itself. */
export function About({ id, compact = false }: { id: string; compact?: boolean }) {
  useVersion()
  useMailAlias(id)
  const g = group(id)
  const [inviting, setInviting] = useState(false)
  const [settings, setSettings] = useState(false)
  if (!g) return null
  const active = recentlyActive(id)
  const parent = g.parent ? group(g.parent) : undefined
  // archived: its description and who was in it; nothing to invite to, join, leave or write to
  if (g.archived) return (
    <div className="pad about">
      {g.about ? <Markdown text={g.about} className="chead-about" /> : <p className="hint">No description yet.</p>}
      <div className="about-line">
        <button className="about-faces" onClick={() => go(`c/${encodeURIComponent(id)}/members`)} aria-label="See the members">
          {[...g.members].slice(0, 6).map((p) => <Avatar key={p} pubkey={p} size={24} />)}
          <span><b>{g.members.size}</b> {g.members.size === 1 ? 'member' : 'members'}</span>
        </button>
      </div>
      {g.isPod && parent && <p className="about-line">Group in <button className="link" onClick={() => go('c/' + encodeURIComponent(parent.id))}>{channelIcon(parent)} {parent.name}</button></p>}
      <p className="hint">{g.isPod ? 'Group' : 'Channel'} id <code>{g.id}</code></p>
    </div>
  )
  return (
    <div className="pad about">
      {!compact && (g.about ? <Markdown text={g.about} className="chead-about" /> : <p className="hint">No description yet.</p>)}
      {compact && g.about.trim().includes('\n') && <Markdown text={g.about} className="chead-about" />}
      {!compact && (
        <div className="about-line">
          <button className="about-faces" onClick={() => go(`c/${encodeURIComponent(id)}/members`)} aria-label="See the members">
            {active.slice(0, 6).map((a) => <Avatar key={a.pubkey} pubkey={a.pubkey} size={24} />)}
            <span><b>{active.length}/{g.members.size}</b> active members</span>
          </button>
          {!mustAsk(g) && <><span className="sep">·</span>
          <button className="link" onClick={() => setInviting(true)}>Invite</button></>}
        </div>
      )}
      {compact && <p className="about-line">{!mustAsk(g) && <button className="link" onClick={() => setInviting(true)}>Invite people</button>}{runsGroup(g) && <> · <button className="link" onClick={() => setSettings(true)}>Settings</button></>}</p>}
      {g.isPod && !compact && parent && (
        <p className="about-line">Group in <button className="link" onClick={() => go('c/' + encodeURIComponent(parent.id))}>{channelIcon(parent)} {parent.name}</button> · {g.inviteOnly ? 'private: its stewards add people' : g.closed ? (g.vouches > 0 ? `by request: ${g.vouches === 1 ? 'one vouch' : `${g.vouches} vouches`} or an admin lets people in` : 'by request: its admins let people in') : 'open: any member joins'} · <button className="link" onClick={() => go(`c/${encodeURIComponent(id)}/group`)}>Group page</button></p>
      )}
      {g.isPod && g.closed && !compact && <p className="hint" style={{ whiteSpace: 'pre-wrap' }}>Question: {g.prompt || '—'}</p>}
      {g.isPod && (g.members.has(me())
        ? <button className="btn ghost" style={{ marginBottom: 10 }} onClick={() => { if (confirm(`Leave ${g.name}?`)) void leaveGroup(id) }}>Leave group</button>
        : !g.closed && <Btn className="btn" style={{ marginBottom: 10 }} onClick={() => joinGroup(id)}>Join group</Btn>)}
      {!mailOff(id) && <p className="about-mail">✉️ {isInbox(g) ? <>Anyone can e-mail <b>{channelAddress(id, mailLocal(g))}</b>: mails land here as cards, and the channel's admins answer as the channel.</> : <>Members can e-mail <b>{channelAddress(id, mailLocal(g))}</b>: their mail shows as their message.</>}</p>}
      {webPage(g)?.on && <p className="hint web-page-link">{webPage(g)!.visibility === 'members' ? 'Members only' : 'Public'} · web page: <a href={`https://${PRIMARY}/${webPage(g)!.slug}`} target="_blank" rel="noreferrer">{PRIMARY}/{webPage(g)!.slug}</a></p>}
      <p className="hint">{g.isPod ? 'Group' : 'Channel'} id <code>{g.id}</code></p>
      {inviting && <InviteSheet id={id} onClose={() => setInviting(false)} />}
      {settings && <ChannelSettingsSheet id={id} onClose={() => setSettings(false)} />}
    </div>
  )
}

/** Moving channel G to public or members only (its admins, #issues 2026-11-13): what it changes,
 *  worked out from the channel as it is, then a confirmation. Never retroactive (setVisibility). */
export function VisibilitySheet({ g, to, onClose, onDone }: { g: Group; to: ChannelVisibility; onClose: () => void; onDone: (page: WebPage) => void }) {
  const n = messages(g.id).length
  const w = webPage(g)
  const slug = w?.slug || slugify(g.rawName)
  const wasPublic = publicPeriods(g).length > 0
  const where = <b>{PRIMARY}/{slug}</b>
  const mail = <b>{channelAddress(g.id, mailLocal(g))}</b>
  return (
    <Sheet title={to === 'public' ? `Make ${hashName(g)} public?` : `Make ${hashName(g)} members only?`} onClose={onClose}>
      <div className="pad vis-sheet">
        {to === 'public' ? <>
          <p>From now on, anyone on the web reads what is posted here, at {where}{isInbox(g) && !mailOff(g.id) ? <>, and anyone can write to {mail}</> : null}.</p>
          <p>{n ? <>Its <b>{n} message{n === 1 ? '' : 's'}</b> already here stay members only: only messages posted from now on are public.</> : 'It has no messages yet.'}</p>
        </> : <>
          <p>From now on, what is posted here is for members only. People from outside see only their own thread.</p>
          <p>{wasPublic && n ? <>What was posted while it was public stays public at {where}: only new messages are members only.</> : n ? 'Its messages were never public.' : 'It has no messages yet.'}</p>
        </>}
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <Btn className="btn" onClick={async () => onDone(await setVisibility(g.id, to))}>{to === 'public' ? 'Make it public' : 'Make it members only'}</Btn>
        </div>
      </div>
    </Sheet>
  )
}

/** A channel's settings (its admins) in a sheet. */
export function ChannelSettingsSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const g = group(id)
  if (!g || g.archived) return null
  return <Sheet title={`${g.isPod ? 'Group' : 'Channel'} settings`} onClose={onClose} column="side"><ChannelSettingsForm id={id} onDone={onClose} /></Sheet>
}

/** A channel's settings (its admins): name, description, visibility, posts, mail, its web page,
 *  archive. In a sheet, or as the channel's Settings screen (ChannelMenu.tsx). */
export function ChannelSettingsForm({ id, onDone }: { id: string; onDone: () => void }) {
  useVersion() // (somebody else may make it private meanwhile)
  const onClose = onDone
  const g = group(id)
  const [name, setName] = useState(g && !g.unnamed ? g.whole : '')
  const [about, setAbout] = useState(g?.about ?? '')
  const [tags, setTags] = useState<string[]>(g?.tags ?? [])
  const tagsOn = !!g?.isPod && !isAppGroupId(g.id) // CH-123: a group's own hashtags (an application's group keeps them off the wire)
  const [access, setAccess] = useState<{ closed: boolean; prompt: string; vouches?: number }>({ closed: !!g?.closed, prompt: g?.prompt ?? '', vouches: g?.vouches ?? 0 })
  const [openMail, setOpenMail] = useState(g ? isInbox(g) : false)
  // touched: Save sends it even when it matches the reading (a stale reading must be correctable, #hello 2026-11-22)
  const [mailTouched, setMailTouched] = useState(false)
  // not decided until the channel's 39001 (its admins) arrived: loading, then its reading
  const mailKnown = inboxKnown(g)
  useEffect(() => { if (mailKnown && !mailTouched && g) setOpenMail(isInbox(g)) }, [mailKnown]) // eslint-disable-line react-hooks/exhaustive-deps
  // CH-128: Reachable by e-mail (the belfry's answer; none: an older belfry, the settings as before)
  const ma = useMailAlias(id)
  const [mailOn, setMailOnState] = useState<boolean | undefined>(ma?.on)
  const mailOnTouched = useRef(false) // until touched, the switch follows the belfry's latest answer
  useEffect(() => { if (!mailOnTouched.current) setMailOnState(ma?.on) }, [ma?.on])
  const [alias, setAliasText] = useState(ma?.alias ?? '')
  useEffect(() => { if (!alias && ma?.alias) setAliasText(ma.alias) }, [ma?.alias]) // eslint-disable-line react-hooks/exhaustive-deps
  const [aliasState, setAliasState] = useState<AliasCheck | ''>('')
  const [mailError, setMailError] = useState('')
  useEffect(() => {
    if (!ma?.maySet || !alias || alias === ma.alias) { setAliasState(''); return }
    let on = true
    const t = setTimeout(() => { checkAlias(id, alias).then((r) => { if (on) setAliasState(r.state) }).catch(() => { if (on) setAliasState('') }) }, 350)
    return () => { on = false; clearTimeout(t) }
  }, [alias, ma?.alias, ma?.maySet]) // eslint-disable-line react-hooks/exhaustive-deps
  const [web, setWeb] = useState<WebPage>((g && webPage(g)) ?? { on: false, slug: mayPickAddress() ? slugify(g?.rawName ?? '') : (g?.id ?? ''), visibility: 'members' })
  const [webError, setWebError] = useState('')
  // who can read it, one choice of three (Xavier, 2026-11-18, canvas "Settings-A/B"): members only,
  // public (the belfry:web period, never retroactive) or closed (NIP-29 closed: people ask, a
  // steward lets them in). Public and closed exclude each other. Saved with the rest.
  const vis0: Vis = g ? visOf(g) : 'members'
  const [vis, setVis] = useState<Vis>(vis0)
  // ENC-114 (Xavier, 27 Dec: "Yes, always a new group"): a private group never becomes public again; the belfry refuses it too
  const isPriv = !!g?.isPod && (vis0 === 'private' || privateHere(id))
  const [askPublic, setAskPublic] = useState(false)
  const [exp, setExp] = useState<ExpSetting | null>(null) // null: untouched, it follows what others set
  const [archiving, setArchiving] = useState(false)
  const [archiveError, setArchiveError] = useState('')
  if (!g || g.archived) return null
  // going public: asked first, here in the app (Settings-B)
  if (askPublic) return (
      <div className="confirm-box vis-confirm" role="alertdialog" aria-label={`Make ${chanLabel(g)} public?`}>
        <b>Make {chanLabel(g)} public?</b>
        <p>From now on, anyone on the web can read what is posted here, with the names of the people who post. Earlier messages stay for members only.</p>
        <div className="row-btns two">
          <button type="button" className="btn ghost" onClick={() => setAskPublic(false)}>Keep it for members</button>
          <button type="button" className="btn" onClick={() => { setVis('public'); setAskPublic(false) }}>Make it public</button>
        </div>
      </div>
  )
  // archiving: asked here, in the app (never the browser's confirm)
  if (archiving) return (
      <div className="confirm-box" role="alertdialog" aria-label={`Archive ${g.name}`}>
        <b>Archive {g.name}?</b>
        <p>It leaves the channel list and nobody can post in it. You can unarchive it later.</p>
        {archiveError && <div className="error" role="alert">{archiveError}</div>}
        <div className="row-btns two">
          <button type="button" className="btn ghost" onClick={() => { setArchiving(false); setArchiveError('') }}>Keep it</button>
          <Btn className="btn danger" onClick={async () => { setArchiveError(''); try { await setArchived(id, true); onClose() } catch (e) { setArchiveError(e instanceof Error ? e.message : 'That did not work. Try again.') } }}>Archive</Btn>
        </div>
      </div>
  )
  return (
          <Form className="chan-settings-form" onSubmit={async (e) => {
            e.preventDefault()
            const closed = isPriv || vis === 'closed' || vis === 'private'
            if (g.isPod) await editPod(id, name.trim(), about.trim(), { ...access, closed, inviteOnly: isPriv || vis === 'private' }, undefined, tagsOn && tags.join('\n') !== g.tags.join('\n') ? tags : undefined)
            else if (closed !== !!g.closed) await editPod(id, name.trim(), about.trim(), { closed, prompt: g.prompt ?? '', vouches: 0 })
            else if (name.trim() !== g.whole || about.trim() !== g.about) await editChannel(id, name.trim(), about.trim())
            if (exp && !sameSetting(exp, settingNow({ groupId: id }))) await saveSetting({ groupId: id }, exp)
            // public from now on, or not any more (a period opens or closes; never retroactive)
            if ((vis === 'public') !== isPublicChannel(g)) {
              const page = await setVisibility(id, vis === 'public' ? 'public' : 'members')
              web.visibility = page.visibility; web.periods = page.periods
              if (page.visibility === 'public') { web.on = true; if (!web.slug) web.slug = page.slug }
            }
            if (web.on) {
              const slug = slugify(web.slug)
              if (slug.length < 2) { setWebError('Give the page an address: two letters or more.'); return }
              if (WEB_RESERVED.has(slug)) { setWebError(`${PRIMARY}/${slug} is taken by ${PRIMARY} itself: pick another address.`); return }
              const taken = groups().find((x) => x.id !== id && webPage(x)?.on && webPage(x)?.slug === slug)
              if (taken) { setWebError(`${PRIMARY}/${slug} is the page of #${taken.name}: pick another address.`); return }
              web.slug = slug
            }
            // CH-128: the switch first (turning on wakes the address), then the address, then who may write
            setMailError('')
            try {
              if (ma?.on !== undefined && mailOn !== undefined && mailOn !== ma.on) await setMailOn(id, mailOn)
              if (ma?.maySet && mailOn !== false && alias && alias !== ma.alias) {
                if (aliasState && aliasState !== 'available') throw new AliasFailed(aliasState)
                await setAlias(id, alias)
              }
            } catch (x) { setMailError(x instanceof Error ? x.message : 'That did not work. Try again.'); return }
            if (mailOn !== false && (mailTouched || (inboxKnown(g) && openMail !== isInbox(g)))) await setInbox(id, openMail)
            const was = webPage(group(id))
            if (was) { web.visibility = was.visibility; web.periods = was.periods; if (was.visibility === 'public') web.on = web.on || was.on }
            if (web.on !== !!was?.on || web.slug !== (was?.slug ?? web.slug) || web.visibility !== (was?.visibility ?? 'public') || (web.posts ?? '') !== (was?.posts ?? '') || (web.notes === false) !== (was?.notes === false)) await setWebPage(id, web)
            onClose()
          }}>
            <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field"><span>Description · Markdown works, links become clickable</span><textarea className="input" rows={4} value={about} onChange={(e) => setAbout(e.target.value)} /></label>
            {tagsOn && <TagsField tags={tags} set={setTags} />}
            <CardSettings group={g.id} word={g.isPod ? 'group' : 'topic'} />
            <div className="field who-reads"><span className="sec-title">{g.isPod ? 'Who can join' : 'Who can read it'}</span>
              <div className="act-group vis-rows" role="radiogroup" aria-label={g.isPod ? 'Who can join' : 'Who can read it'}>
                {(isPriv ? POD_VIS.filter(([v]) => v === 'private') : g.isPod ? POD_VIS : VIS.filter(([v]) => v !== 'closed' || g.id !== 'general')).map(([v, Icon, title, line]) => (
                  <button key={v} type="button" role="radio" aria-checked={isPriv || vis === v} className={'act vis-row' + (isPriv || vis === v ? ' on' : '')}
                    onClick={() => { if (v === vis) return; if (v === 'public') setAskPublic(true); else setVis(v) }}>
                    <span className="cmenu-ico"><Icon /></span>
                    <span className="t"><b>{title}</b><small>{line}</small></span>
                    {(isPriv || vis === v) && <CheckIcon />}
                  </button>
                ))}
              </div>
              {g.isPod && !isPriv && vis === 'private' && <small className="hint vis-foot" role="status">Once private, it stays private.</small>}
              {!g.isPod && <small className="hint vis-foot">A change counts from now on. Messages keep the visibility they were posted with.</small>}
            </div>
            {g.isPod && !isPriv && vis === 'closed' && <ClosedFields prompt={access.prompt} vouches={access.vouches} set={(a) => setAccess({ ...access, ...a })} />}
            {!g.isPod && <div className="field visibility"><span>Posts</span>
              {([['', 'Anything', 'messages, threads, events, proposals'], ['thread', 'Threads only', 'every post has a title; talk goes in its thread'], ['event', 'Events only', 'the composer becomes "New event"'], ['proposal', 'Proposals only', 'to discuss and vote on'],
                ...(web.posts === 'request' ? [['request', 'Requests', 'from the web; members turn them into proposals']] : [])] as [string, string, string][]).map(([v, label, hint]) => (
                <label key={v || 'any'} className="toggle"><input type="radio" name="posts" checked={(web.posts ?? '') === v} onChange={() => setWeb({ ...web, posts: (v || undefined) as WebPage['posts'] })} /> <span><b>{label}</b> · {hint}</span></label>
              ))}
              {/* CH-93: notes have a switch of their own ("notes": false next to the phones' accepts; notes/off-laptop) */}
              <label className="switch-row notes-switch">
                <span><b>Notes</b><small>Long texts with a title, in Markdown</small></span>
                <input type="checkbox" role="switch" checked={web.notes !== false} onChange={(e) => setWeb({ ...web, notes: e.target.checked ? undefined : false })} />
              </label>
            </div>}
            {!g.isEvent && !g.isProposal && <ExpenseSettingRows place={{ groupId: id }} value={exp ?? settingNow({ groupId: id })} onChange={setExp} />}
            {/* CH-128 (channels/settings-email-off, -on): one switch; on, and only then, the address and the rest */}
            <div className="field mail-settings"><span className="sec-title">E-mail</span>
              {mailOn !== undefined && (
                <label className="switch-row mail-on-switch">
                  <span><b>Reachable by e-mail</b><small>{mailOn ? 'People can write to this channel by e-mail' : 'Off: no e-mail address'}</small></span>
                  <input type="checkbox" role="switch" aria-label="Reachable by e-mail" checked={mailOn} disabled={!ma?.mayTurn}
                    onChange={(e) => { setMailError(''); mailOnTouched.current = true; setMailOnState(e.target.checked) }} />
                </label>
              )}
              {mailOn !== false && <>
                {ma && (
                  <div className="mail-address">
                    <span className="row" style={{ gap: 4, alignItems: 'center' }}>
                      {ma.maySet
                        ? <input className="input mail-alias" aria-label="The channel's address, before the @" value={alias} onChange={(e) => { setMailError(''); setAliasText(e.target.value.trim().toLowerCase()) }} />
                        : <b className="mail-alias-ro">{ma.alias}</b>}
                      <span className="hint" style={{ whiteSpace: 'nowrap' }}>@{ma.address.split('@')[1] ?? PRIMARY}</span>
                    </span>
                    {ma.maySet && alias !== ma.alias && aliasState && <small className={'alias-check ' + aliasState} role="status">{aliasState === 'available' ? '✓ Available' : aliasState === 'taken' ? 'Taken' : aliasState === 'reserved' ? 'Kept for the belfry' : 'Letters, digits, dots, dashes or underscores, 30 at most'}</small>}
                    <small className="hint">{ma.maySet ? 'Set automatically from the channel’s name. You can change the part before the @.' : 'Set automatically from the channel’s name. The belfry’s admins can change it.'}</small>
                  </div>
                )}
                <label className="switch-row">
                  <span><b>E-mails from anyone</b>{!mailKnown && <small className="mail-loading">Loading…</small>}<small>{mailOn === undefined ? <>Mail to {channelAddress(id, mailLocal(g))} from outside lands here as cards; admins answer as the channel. Off: only members' mail comes in.</> : 'Off: only members can e-mail it'}</small></span>
                  <input type="checkbox" role="switch" checked={openMail} disabled={!mailKnown} aria-busy={!mailKnown} onChange={(e) => { setOpenMail(e.target.checked); setMailTouched(true) }} />
                </label>
                <MailForwardRow id={g.id} />
              </>}
              {mailError && <p className="error" role="alert">{mailError}</p>}
            </div>
            <label className="switch-row">
              <span><b>Threads from the web</b><small>A public page at {PRIMARY}/{slugify(web.slug) || '…'} where anyone opens a thread: it lands here as a card, and members' replies are mailed back to its author.</small></span>
              <input type="checkbox" role="switch" checked={web.on} onChange={(e) => setWeb({ ...web, on: e.target.checked })} />
            </label>
            {web.on && (
              <div className="web-page-fields">
                <label className="field"><span>Address</span>
                  <span className="row" style={{ gap: 6, alignItems: 'center' }}><span className="hint" style={{ whiteSpace: 'nowrap' }}>{PRIMARY}/</span>
                    <input className="input" aria-label="Page address" value={web.slug} readOnly={!mayPickAddress()} onChange={(e) => { setWebError(''); setWeb({ ...web, slug: e.target.value.toLowerCase() }) }} /></span>
                </label>
                {!mayPickAddress() && <p className="hint">The channel's own address: the belfry's admins choose plain ones.</p>}
                {webError && <p className="error">{webError}</p>}
              </div>
            )}
            <button className="btn primary save-btn" disabled={!name.trim()}>Save</button>
            {/* a softer way to delete: out of the list and read only, until someone unarchives it */}
            {archivable(id) && (
              <div className="archive-under">
                <button type="button" className="link danger archive-link" onClick={() => setArchiving(true)}><ArchiveIcon /> Archive this {g.isPod ? 'group' : 'channel'}</button>
                <small>It leaves the channel list and becomes read only. You can unarchive it later.</small>
              </div>
            )}
            <p className="hint">{g.isPod ? 'Group' : 'Channel'} id <code>{g.id}</code></p>
          </Form>
  )
}

type Vis = 'members' | 'public' | 'closed' | 'private'
const visOf = (g: Group): Vis => (g.isPod ? (g.closed ? (g.inviteOnly ? 'private' : 'closed') : 'members') : isPublicChannel(g) ? 'public' : g.closed ? 'closed' : 'members')
const chanLabel = hashName
const VisAsk = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="4" /><path d="M2 21v-1a6 6 0 0 1 9.5-4.9M15 18l2 2 4-4" /></svg>
const CheckIcon = () => <svg className="vis-check" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Selected"><path d="M5 12l5 5 9-10" /></svg>
const VIS: [Vis, () => JSX.Element, string, string][] = [
  ['members', LockIcon, 'Members only', 'Everyone with a pass in this belfry'],
  ['public', GlobeIcon, 'Public', 'Anyone on the web can read it. Only members write.'],
  ['closed', VisAsk, 'Closed', 'Every member can read it. People ask to follow to write; a steward of this channel approves.'],
]
/** A group's Settings: the New group form's three choices (the lead, 2026-11-22, note n-groups-new) */
const POD_VIS: [Vis, () => JSX.Element, string, string][] = [
  ['members', GlobeIcon, 'Open', 'Any member can join'],
  ['closed', VisAsk, 'Closed', 'Members apply to join'],
  ['private', LockIcon, 'Private', 'Only invited people'],
]

/** A closed group's question and how requests are accepted (by its stewards, or by vouches). */
function ClosedFields({ prompt, vouches = 0, set }: { prompt: string; vouches?: number; set: (a: { prompt: string; vouches: number }) => void }) {
  return (
    <>
      <label className="field"><span>Question people answer when they ask</span>
        <textarea className="input" rows={2} placeholder={DEFAULT_PROMPT} value={prompt} onChange={(e) => set({ prompt: e.target.value, vouches })} /></label>
      <div className="field vouch-rule"><span>Requests are accepted</span>
        <div className="pick-group" role="radiogroup" aria-label="How requests are accepted">
          <button type="button" role="radio" aria-checked={!vouches} className={'pick-row' + (!vouches ? ' on' : '')} onClick={() => set({ prompt, vouches: 0 })}>
            <span className="radio" aria-hidden="true" /><span className="t"><b>By its stewards</b><small>A steward accepts or declines each request</small></span>
          </button>
          <button type="button" role="radio" aria-checked={!!vouches} className={'pick-row' + (vouches ? ' on' : '')} onClick={() => set({ prompt, vouches: vouches || 2 })}>
            <span className="radio" aria-hidden="true" /><span className="t"><b>When members vouch</b><small>Once enough of its members vouch, they’re in. Stewards can still answer.</small></span>
          </button>
        </div>
        {!!vouches && (
          <div className="seg small vouch-n" role="group" aria-label="How many vouches">
            {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={vouches === n ? 'on' : ''} aria-pressed={vouches === n} onClick={() => set({ prompt, vouches: n })}>{n}</button>)}
          </div>
        )}
        {!!vouches && <small className="hint">{vouches === 1 ? 'One vouch' : `${vouches} vouches`} from different members of the group (not guests, not agents).</small>}
      </div>
    </>
  )
}

/** "Forward all e-mails to" an outside address (Belfry mailforward.py): read from the belfry
 *  when the settings open, saved on its own (it waits for the outside address to confirm). */
function MailForwardRow({ id }: { id: string }) {
  const [loaded, setLoaded] = useState(false)
  const [fwd, setFwd] = useState<Forward | null>(null)
  const [on, setOn] = useState(false)
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const save = useRef<HTMLSpanElement>(null)
  const show = (f: Forward | null) => { setFwd(f); setOn(!!f); setAddress(f?.address ?? '') }
  const fail = (e: unknown) => setError(e instanceof ForwardFailed ? e.message : FORWARD_ERRORS.failed)
  useEffect(() => {
    let live = true
    // UI-72: what the belfry said last shows at once; no answer keeps it, quietly
    void keptGet<Forward | null>('forward:' + id).then((f) => { if (live && f !== undefined && !fresh) { show(f); setLoaded(true) } })
    let fresh = false
    const load = () => loadForward(id).then((f) => { fresh = true; keptSet('forward:' + id, f); if (live) { show(f); setLoaded(true) } }, (e) => { if (live) { if (keptNow('forward:' + id) === undefined) fail(e); setLoaded(true) } })
    void load()
    const off = onDemoForward(() => void load())
    return () => { live = false; off() }
  }, [id])
  const toggle = async (want: boolean) => {
    setError(''); setNote('')
    if (want || !fwd) { setOn(want); return }
    try { show(await setForward(id, null)); setNote('Forwarding is off.') } catch (e) { fail(e) }
  }
  const submit = async () => {
    setError(''); setNote('')
    try {
      const f = await setForward(id, address.trim())
      show(f)
      if (f?.state === 'pending') setNote('We sent a confirmation e-mail. Forwarding starts once it is confirmed.')
    } catch (e) { fail(e) }
  }
  const resend = async () => {
    setError(''); setNote('')
    try { show(await resendForward(id)); setNote('Sent again.') } catch (e) { fail(e) }
  }
  const dom = (fwd?.address ?? '').split('@')[1] ?? ''
  const same = !!fwd && address.trim().toLowerCase() === fwd.address.toLowerCase()
  return (
    <div className="mail-forward">
      <label className="switch-row">
        <span><b>Forward all e-mails to</b><small>E-mails still show up here. A copy goes to this address.</small></span>
        <input type="checkbox" role="switch" aria-label="Forward all e-mails" checked={on} disabled={!loaded} onChange={(e) => void toggle(e.target.checked)} />
      </label>
      {on && (
        <div className="mail-forward-fields">
          {fwd?.state === 'on' && <p className="fwd-state" role="status">Forwarding to <b>{fwd.address}</b></p>}
          {fwd?.state === 'pending' && <p className="fwd-state" role="status">Waiting for <b>{fwd.address}</b> to confirm · <Btn className="link" onClick={resend}>Send again</Btn></p>}
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <input className="input" type="email" inputMode="email" autoComplete="off" aria-label="Forward to address" placeholder="name@example.org" value={address}
              onChange={(e) => { setError(''); setNote(''); setAddress(e.target.value) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save.current?.querySelector('button')?.click() } }} />
            <span ref={save}><Btn className="btn small" disabled={!address.trim() || same} onClick={submit}>Save</Btn></span>
          </div>
          {fwd && fwd.sameDomainSkipped && dom && <p className="hint">E-mails sent from @{dom} addresses are not forwarded.</p>}
          {note && <p className="hint" role="status">{note}</p>}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}

// ---- tasks (tasklist.sh protocol) ---------------------------------------------------

/** A done row's line: who did it · when ("Emma Lind · 14:05"; you: "You · 14:05"). */
const doneLine = (t: Task) => { const d = doneBy(t); return d ? `${d.who === me() ? 'You' : displayName(d.who)} · ${fmtTime(d.at)}` : 'Done' }

/** The ring: a tap ticks it off (or back); it turns while someone is working on it now. */
function TaskRing({ t, groupId, now, ro }: { t: Task; groupId: string; now: number; /** nothing to tap */ ro?: boolean }) {
  const busy = isWorking(t, now)
  return (
    // CH-131 (the lead, 23 Dec): the same state ring as the timeline: orange part-ring while on it, grey when paused
    <button disabled={ro} className={'check st' + (t.done ? ' done' : t.assignee ? ' claimed' : '') + (busy ? ' working' : '')} aria-label={t.done ? 'Mark as not done' : 'Mark as done'}
      onClick={(e) => { e.stopPropagation(); void taskAction(groupId, t.id, t.done ? 'undone' : 'done') }}><TodoStateIcon state={t.done ? 'done' : busy ? 'on' : 'open'} /></button>
  )
}

/** #/c/<id>/todo/<taskId>: one to-do, as a conversation's (CH-113, todo-column/todo): the top bar says who
 *  is on it (a tap: the choices); its title, one quiet line Due · in, the description, pictures and files;
 *  ONE feed, by day: made, taken, given, started, done and the comments; the composer. No big header, no
 *  Assign buttons, no Done card (the feed's line says it). ⋯: Move to…, the message it came from, Delete. */
export function TodoScreen({ groupId, taskId }: { groupId: string; taskId: string }) {
  useVersion()
  const now = useNow()
  const [deleting, setDeleting] = useState(false)
  const [moving, setMoving] = useState(false)
  const [menu, setMenu] = useState<Anchor | null | undefined>(undefined)
  // todo-column/todo-details, todo-desc-edit (CH-106, CH-108): the Due · in line opens its details; the title and
  // the description edit in place; each saved change is a new version (1010) and a line in the feed
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<'' | 'title' | 'description'>('')
  const [editingAll, setEditingAll] = useState(false)
  const [copied, setCopied] = useState(false)
  const [sheet, setSheet] = useState<'' | 'status' | 'who' | 'due'>('')
  const g = group(groupId)
  const tl = tasklist(groupId), t = tl.tasks.find((x) => x.id === taskId) ?? tl.moved.find((x) => x.id === taskId)
  // (a name that starts with an emoji is its own mark: no '#' before it, which stood apart: "#⚓ Anchor team", Xavier 23 Dec)
  const where = g ? hashName(g) : ''
  const back1 = () => back(`c/${encodeURIComponent(groupId)}/todos`)
  if (!t) return <div className="screen todo-screen"><div className="topbar"><button className="icon-btn" aria-label="Back" onClick={back1}>‹</button><h1>To-do<small>{where}</small></h1></div><div className="empty">{tl.gone.has(taskId) ? 'This to-do was deleted.' : 'This to-do isn’t here (deleted, or still syncing).'}</div></div>
  const on = isWorking(t, now)
  const mine = t.assignee === me()
  // CH-109: moved away (or on its way): readable, nothing more
  const gone = !!t.moved || !!movingTo(t.id)
  const outside = readsOnly(g) // a closed group I'm not in: read as any member, Ask to join where the field would be
  const ro = !!g?.archived || gone || outside
  const extras = groupVersion(groupId, t.id)
  if (editingAll && !ro) return <TodoEditScreen t={t} description={extras.description} files={extras.files} due={extras.due} onCancel={() => setEditingAll(false)}
    onSave={async (v, add) => { await editGroupTodo(groupId, t, extras, { title: v.title, description: v.description, files: v.files, due: v.due }, add); setEditingAll(false) }} />
  if (moving && !ro) return <MoveColumn from={{ k: 'group', id: groupId }} t={{ ...t, ...extras }} onBack={() => setMoving(false)} onMoved={(path) => { setMoving(false); if (path) go(path) }} />
  const step = (a: 'claim' | 'unclaim' | 'working' | 'idle' | 'done' | 'undone') => taskAction(groupId, t.id, a)
  const edit = (v: { title?: string; due?: number | null; description?: string; files?: string[][] }, add: File[] = []) => editGroupTodo(groupId, t, extras, v, add)
  const myMark = !!t.everybody && t.marks?.has(me())
  const status = t.everybody ? (myMark ? 'Done for you' : 'Open for you') : on ? 'Working on it' : t.done ? 'Done' : t.assignee ? 'Up next' : 'Open'
  const acts: WhoActs = {
    take: () => step('claim'),
    give: (p) => giveTodo(groupId, t, p), // CH-117/118: someone, Unassigned or Everybody
    start: async () => { if (!mine && !t.everybody) await step('claim'); await step('working') }, // CH-132: never a claim on everybody's
    stop: () => step('idle'),
    done: () => step('done'),
    undone: () => step('undone'),
    nobody: () => (t.everybody ? giveTodo(groupId, t, 'nobody') : mine ? step('unclaim') : t.assignee ? assignTask(groupId, t.id, t.assignee, false) : Promise.resolve()),
  }
  const people = [me(), ...[...(g?.members ?? []), ...(g?.admins ?? [])].filter((k) => k !== me() && !isGuest(k))]
  const name = (k: string) => (k === me() ? 'You' : displayName(k))
  const feed: { at: number; key: string; node: JSX.Element }[] = []
  const line = (at: number, key: string, state: 'open' | 'on' | 'done', words: JSX.Element) =>
    feed.push({ at, key, node: <div className="tc-ev"><TodoStateIcon state={state} /><span><b>{words}</b><small>{fmtTime(at)}</small></span></div> })
  const prev = new Map<string, string>() // a working stretch is one line: its heartbeats are not steps
  let all = false // CH-118: while it is everybody's, a done is that person's own ("did it")
  for (const h of t.history) {
    const k = `h${h.at}${h.what}${h.who}${h.text ?? ''}`
    const beat = h.what === 'working' && prev.get(h.who) === 'working'
    prev.set(h.who, h.what)
    if (beat) continue
    if (h.what === 'assign' && h.text === EVERYBODY) { all = true; line(h.at, k, 'open', <>{name(h.who)} gave it to everybody</>); continue }
    if (h.what === 'unassign' && h.text === EVERYBODY) { if (all) line(h.at, k, 'open', <>{name(h.who)} took it off everybody</>); all = false; continue }
    if (h.what === 'claim' || (h.what === 'assign' && h.text)) all = false
    if (all && h.what === 'done') { line(h.at, k, 'done', <>{name(h.who)} did it</>); continue }
    if (all && h.what === 'undone') { line(h.at, k, 'open', <>{name(h.who)} took back their done</>); continue }
    if (h.what === 'created') line(h.at, k, 'open', <>{name(h.who)} made it</>)
    else if (h.what === 'edited') { if (!extras.edits.some((x) => x.e.at === h.at && x.e.who === h.who)) line(h.at, k, 'open', <>{name(h.who)} changed it</>) }
    else if (h.what === 'claim' || (h.what === 'assign' && h.text === h.who)) line(h.at, k, 'open', <>{name(h.who)} took it</>)
    else if (h.what === 'assign' && h.text) line(h.at, k, 'open', <>{name(h.who)} gave it to {name(h.text)}</>)
    else if (h.what === 'unclaim' || h.what === 'unassign') line(h.at, k, 'open', <>{name(h.who)} left it to nobody</>)
    else if (h.what === 'working') line(h.at, k, 'on', <>{name(h.who)} started it</>)
    else if (h.what === 'idle') line(h.at, k, 'open', <>{name(h.who)} paused it</>)
    else if (h.what === 'done') line(h.at, k, 'done', <>{name(h.who)} marked it done</>)
    else if (h.what === 'undone') line(h.at, k, 'open', <>{name(h.who)} opened it again</>)
  }
  if (!t.history.some((h) => h.what === 'created') && !t.movedFrom) line(t.at, 'made', 'open', <>{name(t.author)} made it</>)
  for (const { e, before, after } of extras.edits) for (const w of editWords(e, before, after)) feed.push({ at: e.at, key: `e${e.at}${e.who}${w}`, node: <div className="tc-ev edit"><PencilIcon /><span><b>{name(e.who)} {w}</b><small>{fmtTime(e.at)}</small></span></div> })
  t.comments.forEach((c, i) => feed.push({ at: c.at, key: 'c' + (c.ev?.id ?? i), node: <TodoComment c={c} groupId={groupId} taskId={taskId} off={ro || outside} /> }))
  feed.sort((a, b) => a.at - b.at)
  const quiet = <span>{extras.due ? <>Due <b>{dueWords(extras.due)}</b></> : 'No due date'} · in <b>{where}</b></span>
  const more = ro ? <span className="icon-btn" aria-hidden="true" /> : <button className="icon-btn" aria-label="More" aria-haspopup="menu" onClick={(e) => { const el = e.currentTarget; setMenu({ rect: () => el.getBoundingClientRect(), el }) }}><MoreIcon /></button>
  return (
    <div className={'screen todo-screen tc-todo' + (t.done ? ' todo-done' : '')}>
      <TodoWho t={t} on={on} place={where} people={people} acts={acts} ro={ro} onBack={back1} due={extras.due} groupId={groupId}
        top={(close) => <>
          <MenuRow icon={<PencilIcon />} label="Edit to-do" onClick={() => { close(); setEditingAll(true) }} />
        </>}
        more={(close) => <>
          <MenuRow icon={<ArrowIcon />} label="Move to…" onClick={() => { close(); setMoving(true) }} />
          <MenuRow icon={<LinkIcon />} label={copied ? 'Link copied' : 'Copy link'} onClick={() => { void navigator.clipboard?.writeText(todoLink(groupId, t.id)).then(() => { setCopied(true); setTimeout(() => { setCopied(false); close() }, 1200) }, () => close()) }} />
          {t.source && <MenuRow icon={<ThreadIcon />} label="Go to the message" chev onClick={() => { close(); go(`c/${encodeURIComponent(groupId)}/thread/${t.source}`) }} />}
          {t.author === me() && <MenuRow icon={<TrashIcon />} label="Delete…" danger onClick={() => { close(); setDeleting(true) }} />}
        </>} />
      <div className="scroll tc-sc">
        {/* CH-131: the title changes under Edit to-do */}
        <div className={'todo-head' + (gone || outside ? ' tm-ring-ro' : '')}><TaskRing t={t} groupId={groupId} now={now} ro={gone || outside} /><h2 className={t.done ? 'done' : ''}><Linkify text={t.title} /></h2></div>
        <MovedBar t={t} />
        {/* CH-130: who · due · where are the bar's second line now; no line for them under the title */}
        {open && !ro && <div className="tc-kv">
          <button type="button" onClick={() => setSheet('status')}><span>Status</span><b>{status}</b></button>
          <button type="button" onClick={() => setSheet('who')}><span>On it</span><b>{t.everybody ? 'Everybody' : t.assignee ? <><Avatar pubkey={t.assignee} size={20} />{displayName(t.assignee)}</> : 'Nobody yet'}</b></button>
          <button type="button" onClick={() => setSheet('due')}><span>Due</span><b>{extras.due ? dueLong(extras.due) : 'No due date'}</b></button>
          <button type="button" onClick={() => setMoving(true)}><span>In</span><b>{where}</b></button>
        </div>}
        {/* CH-131: the description as text (Show more when long); it and the files change under Edit to-do only */}
        <TodoDesc text={extras.description} />
        <TodoFiles title={t.title} files={extras.files} ro onAdd={(fs) => edit({}, fs)} onRemove={(m) => edit({ files: extras.files.filter((x) => x !== m) })} />
        <TodoCtas t={t} on={on} acts={acts} ro={ro} />
        <div className="tc-feed">{t.movedFrom && <MovedHere t={t} />}<ByDay items={feed} /></div>
      </div>
      {gone ? <MovedFoot /> : outside ? <JoinBar g={g!} /> : !ro && <TodoCommentBox groupId={groupId} taskId={t.id} />}
      {menu !== undefined && <SheetOrPopover title="To-do" anchor={menu} onClose={() => setMenu(undefined)}>
        <div className="home-card todo-acts">
          <button className="home-row" onClick={() => { setMenu(undefined); setMoving(true) }}><span className="row-ico"><ArrowIcon /></span><span className="t"><b>Move to…</b></span></button>
          {t.source && <button className="home-row" onClick={() => { setMenu(undefined); go(`c/${encodeURIComponent(groupId)}/thread/${t.source}`) }}>
            <span className="row-ico"><ThreadIcon /></span><span className="t"><b>Open the message it came from</b></span><ChevronRightIcon />
          </button>}
          {t.author === me() && <Btn className="home-row danger" onClick={() => { setMenu(undefined); setDeleting(true) }}>
            <span className="row-ico"><TrashIcon /></span><span className="t"><b>Delete the to-do</b></span>
          </Btn>}
        </div>
      </SheetOrPopover>}
      {deleting && <DeleteTodo t={t} groupId={groupId} onClose={() => setDeleting(false)} />}
      {sheet === 'status' && <Sheet title="Status" onClose={() => setSheet('')}>
        <div className="act-group">
          {t.everybody ? <>
            {/* CH-118: on an everybody's to-do, a status is my own mark */}
            <Btn className="act" onClick={async () => { if (myMark) await step('undone'); setSheet('') }}><span>Open for you<small>Not done yet</small></span></Btn>
            <Btn className="act" onClick={async () => { if (!myMark) await step('done'); setSheet('') }}><span>Done for you<small>The others still do it</small></span></Btn>
          </> : <>
            <Btn className="act" onClick={async () => { if (t.done) await step('undone'); else if (on) await step('idle'); setSheet('') }}><span>{t.assignee ? 'Up next' : 'Open'}<small>Not started</small></span></Btn>
            <Btn className="act" onClick={async () => { if (t.done) await step('undone'); if (!mine) await step('claim'); await step('working'); setSheet('') }}><span>Working on it<small>{t.assignee && !mine ? `You take it from ${displayName(t.assignee)}` : 'You are on it now'}</small></span></Btn>
            <Btn className="act" onClick={async () => { if (!t.done) await step('done'); setSheet('') }}><span>Done</span></Btn>
          </>}
        </div>
      </Sheet>}
      {sheet === 'who' && <GiveSheet people={people.filter((p) => p !== t.assignee)} place={tl.tasks} t={t} onClose={() => setSheet('')} onPick={async (p) => { await acts.give(p); setSheet('') }} />}
      {sheet === 'due' && <DueSheet due={extras.due} onClose={() => setSheet('')} onSave={async (d) => { await edit({ due: d }); setSheet('') }} />}
    </div>
  )
}

/** Delete a to-do: asked in the app, as deleting a message (never the browser's confirm()). */
function DeleteTodo({ t, groupId, onClose }: { t: Task; groupId: string; onClose: () => void }) {
  return (
    <Sheet title="Delete this to-do?" onClose={onClose}>
      <blockquote className="delete-preview"><b>To-do</b><span>{shownTitle(t.title).slice(0, 240)}</span></blockquote>
      <p className="hint">It disappears for everyone, with its discussion. This can't be undone.</p>
      <div className="row-btns">
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <Btn className="btn danger" onClick={async () => { await taskAction(groupId, t.id, 'delete'); onClose(); back(`c/${encodeURIComponent(groupId)}/todos`) }}>Delete</Btn>
      </div>
    </Sheet>
  )
}

// ---- members and their labels (NIP-32) ---------------------------------------------

export function Members({ groupId }: { groupId: string }) {
  useVersion()
  const g = group(groupId)
  const members = [...new Set([...(g?.members ?? []), ...(g?.isPod ? [] : [me()])])].filter(Boolean)
  // requests to join: its admins answer; while it accepts by vouches, its members vouch
  const reviewing = g && (g.isPod || g.closed) && !g.archived ? (runsGroup(g) ? openApplications(g) : groupRequestsFor(g)) : []
  // guest mode: people who opened an invite link and have not joined are a number, not members
  const readingN = g ? [...g.reading].filter((p) => p !== me()).length : 0
  // guests (people or agents) and who brought them in: whose agent it is
  const invited = new Map(guestJoins(groupId).filter((j) => !j.member).map((j) => [j.pubkey, j]))
  const ex = extras()
  const mapped = members.filter((p) => ex.get(p)?.place?.lat !== undefined)
  const isMember = !allGroups().flatMap((x) => guestJoins(x.id)).some((j) => j.pubkey === me() && !j.member)
  return (
    <div>
      {reviewing.length > 0 && <div className="section-title">{followsIt(g) ? 'Asking to follow' : 'Asking to join'} <span>{reviewing.length}</span></div>}
      {reviewing.map((a) => <GroupRequest key={a.ev.id} g={g!} a={a} />)}
      {reviewing.length > 0 && <div className="section-title">{followsIt(g) ? 'Followers' : 'Members'} <span>{g?.members.size}</span></div>}
      <Guard fallback={null}><Suspense fallback={<div className="members-map" />}>
        {/* no line when nobody shares their city (Xavier, 23 Nov): the map only when there is one */}
        {mapped.length > 0 && <MembersMap pubkeys={members} onOpen={openProfile} />}
      </Suspense></Guard>
      {/* a row: face, name, the role here when it isn't the default (no labels: docs/checkin.md §5);
          a tap opens the profile, which shows the role here and lets this channel's admins change it */}
      {/* accepted a moment ago (board groups/requests-accepted): in the list at once, "Accepted by you",
          with the decision's mark until the belfry's 9000 makes them a member here */}
      {acceptedHere(groupId).filter((a) => a.pubkey && !g?.members.has(a.pubkey)).map((a) => (
        <button key={a.key} className="member member-row" onClick={() => openProfile(a.pubkey!, groupId)} aria-label={`${a.name}: profile`}>
          <Avatar opens pubkey={a.pubkey!} />
          <span className="t"><b>{a.name}</b><small>Accepted by you</small></span>
          <DecisionMark k={a.key} what={`${a.name} accepted`} />
        </button>
      ))}
      {members.map((p) => {
        const role = roleWord(groupId, p) || roleBadge(p)
        const inv = invited.get(p)
        const sub = role || (inv ? `${inv.agent ? 'Agent' : inv.unsaved ? 'Guest · not saved' : 'Guest'}${inv.by ? ` · invited by ${displayName(inv.by)}` : ''}` : ex.get(p)?.place ? placeLabel(ex.get(p)!.place) : '')
        return (
          <button key={p} className="member member-row" onClick={() => openProfile(p, groupId)} aria-label={`${displayName(p)}: profile`}>
            <Avatar opens pubkey={p} />
            <span className="t"><b>{displayName(p)}</b>{sub && <small>{sub}</small>}</span>
          </button>
        )
      })}
      {readingN > 0 && <p className="hint pad-x guests-reading">{readingN === 1 ? '1 guest is reading' : `${readingN} guests are reading`}: they opened an invite link and have not joined yet.</p>}
    </div>
  )
}

// ---- log: everything that happened in the channel, newest first (Xavier, 2026-11-12) ----------
// One line per Nostr event in the group: who did what, an icon for the kind of thing, the time;
// a day per section, with the days as chips to jump. A tap shows more and a way to go there;
// admins in developer mode (Me) see the raw event. Heartbeats and "seen" markers are left out.

interface LogItem { ev: Ev; icon: string; text: string; detail?: string; go?: string }

const LABEL_WORDS: Record<string, string> = { steward: 'put someone on the door', none: 'changed someone’s role', 'checked-in': 'checked someone in', 'not-checked-in': 'undid a check-in', pinned: 'pinned a message', unpinned: 'unpinned a message', attended: 'checked someone in', absent: 'marked someone not there', saved: 'saved their account', member: 'became a member', cancelled: 'cancelled the event', scheduled: 'reopened the event', assigned: 'assigned a mail', done: 'closed a mail', open: 'reopened a mail' }
const TASK_WORDS: Record<string, string> = { assign: 'gave someone a to-do', unassign: 'took someone off a to-do', claim: 'took a to-do', unclaim: 'let go of a to-do', done: 'marked a to-do done', undone: 'reopened a to-do', idle: '', working: '', delete: 'deleted a to-do' }
const short = (t: string, n = 80) => { const x = t.replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x }

function logItem(e: Ev, groupId: string, titles: Map<string, string>): LogItem | null {
  const t = (k: string) => e.tags.find((x) => x[0] === k)?.[1]
  const at = (p: string) => `c/${encodeURIComponent(groupId)}/${p}`
  switch (e.kind) {
    case 9: {
      if (t('pod')) return { ev: e, icon: '⬡', text: 'created a group', detail: short(e.content, 200), go: at('m/' + e.id) }
      if (t('proposal')) return { ev: e, icon: '📄', text: 'made a proposal', detail: short(e.content, 200), go: at('m/' + e.id) }
      const media = e.tags.filter((x) => x[0] === 'imeta').map((x) => x.find((v) => v.startsWith('m '))?.slice(2) ?? '')
      if (media.some((m) => m.startsWith('audio/'))) return { ev: e, icon: '🎙', text: 'posted a recording', detail: short(e.content, 200), go: at('m/' + e.id) }
      if (media.some((m) => isPicture(m))) return { ev: e, icon: '🖼', text: media.length > 1 ? `posted ${media.length} photos` : 'posted a photo', detail: short(e.content, 200), go: at('m/' + e.id) }
      if (media.length) return { ev: e, icon: '📎', text: 'posted a file', detail: short(e.content, 200), go: at('m/' + e.id) }
      if (t('mail-from')) return { ev: e, icon: '✉️', text: 'an e-mail came in', detail: short(t('subject') || e.content, 200), go: at('m/' + e.id) }
      return { ev: e, icon: '💬', text: 'posted a message', detail: short(e.content, 200), go: at('m/' + e.id) }
    }
    case 1111: return { ev: e, icon: '↩️', text: 'replied in a thread', detail: short(e.content, 200), go: at('thread/' + (t('E') ?? e.id)) }
    case 2110: { const v = readVersion(e as Rumor, null); return typeof v === 'string' ? null : { ev: e, icon: '🧾', text: v.type === 'transfer' ? 'recorded a transfer' : v.type === 'income' ? 'added income' : 'added an expense', detail: `${recordName(v)} · ${money(v.amount, v.unit)}`, go: at('expense/' + e.id) } }
    case 1010: if (isRecord(e)) { const v = readVersion(e as Rumor, null); return typeof v === 'string' ? null : { ev: e, icon: '🧾', text: `${v.removed ? 'removed' : 'changed'} ${v.type === 'transfer' ? 'a transfer' : v.type === 'income' ? 'income' : 'an expense'}`, detail: `${recordName(v)} · ${money(v.amount, v.unit)}`, go: t('e') ? at('expense/' + t('e')) : undefined } }
      return { ev: e, icon: '✏️', text: 'edited a message', detail: short(e.content, 200), go: t('e') ? at('m/' + t('e')) : undefined }
    case 7: return { ev: e, icon: e.content && e.content.length <= 4 && e.content !== '+' ? e.content : '👍', text: 'reacted', go: t('e') ? at('m/' + t('e')) : undefined }
    case 5: case 9005: return { ev: e, icon: '🗑', text: t('k') === '7' ? 'took back a reaction' : 'deleted something' }
    case 2100: return { ev: e, icon: '☑️', text: 'made a to-do', detail: short(t('title') || e.content, 200), go: at('todos') }
    case 2101: { const w = TASK_WORDS[t('action') ?? ''] ; if (!w) return null; const title = titles.get(t('e') ?? ''); return { ev: e, icon: t('action') === 'done' ? '✅' : '☑️', text: w, detail: title, go: at('todos') } }
    case 2103: if (t('k') === '2110') return { ev: e, icon: '💬', text: 'commented on an expense', detail: short(e.content, 200), go: t('e') ? at('expense/' + t('e')) : at('expenses') }
      return { ev: e, icon: '💬', text: 'commented on a to-do', detail: short(e.content, 200), go: at('todos') }
    case 9000: return { ev: e, icon: '👋', text: e.tags.some((x) => x[0] === 'p' && x[2] === 'admin') ? 'made someone an admin' : 'added someone', detail: t('p') ? displayName(t('p')!) : undefined, go: at('members') }
    case 9001: return { ev: e, icon: '🚪', text: 'removed someone', detail: t('p') ? displayName(t('p')!) : undefined, go: at('members') }
    case 9021: return { ev: e, icon: '🙋', text: 'asked to join', detail: short(e.content, 200) }
    case 9022: return { ev: e, icon: '🚪', text: 'left' }
    case 9002: return { ev: e, icon: '⚙️', text: 'changed the channel', detail: [t('name'), t('about')].filter(Boolean).map((x) => short(x!, 120)).join(' · ') }
    case 9007: return { ev: e, icon: '✨', text: group(groupId)?.isPod ? 'created the group' : 'created the channel' }
    case 1985: {
      const l = e.tags.find((x) => x[0] === 'l')?.[1] ?? ''
      if (t('L') === '#t') return { ev: e, icon: '#', text: 'changed the pinned topics' }
      const who = t('p') ? displayName(t('p')!) : undefined
      return { ev: e, icon: l === 'pinned' || l === 'unpinned' ? '📌' : l === 'attended' ? '✅' : '🏷', text: LABEL_WORDS[l] ?? `labelled something ${l}`, detail: who, go: t('e') ? at('m/' + t('e')) : undefined }
    }
    case 30078: {
      const d = t('d') ?? ''
      if (d.startsWith('seen:') || d.startsWith('belfry:receipt')) return null
      return { ev: e, icon: '⚙️', text: 'changed a setting', detail: d }
    }
    case 31922: case 31923: return { ev: e, icon: e.tags.some((x) => x[0] === 't' && x[1] === 'meeting') ? '👥' : '📅', text: e.tags.some((x) => x[0] === 't' && x[1] === 'meeting') ? 'set the meeting' : 'set the event', detail: t('title') }
    case 31925: return { ev: e, icon: '📅', text: `answered ${t('status') === 'accepted' ? 'going' : t('status') === 'declined' ? "can't go" : 'maybe'}` }
    // receipts (38576, docs/receipts.md §2) and any kind this build doesn't know: never in the Log
    default: return null
  }
}

export function Log({ groupId }: { groupId: string }) {
  useVersion()
  const [open, setOpen] = useState<string | null>(null)
  const [raw, setRaw] = useState<Ev | null>(null)
  const g = group(groupId)
  const dev = devMode() && ((g && canAdmin(g)) || isAdmin())
  const evs = all(me()).filter((e) => e.tags.some((x) => x[0] === 'h' && x[1] === groupId))
  const titles = new Map(tasklist(groupId).tasks.map((t) => [t.id, shownTitle(t.title)]))
  // the relay signs joins and channel changes itself: say so instead of showing its key
  const relayKey = all(me()).find((e) => e.kind === 39000 && e.tags.some((x) => x[0] === 'd' && x[1] === groupId))?.pubkey
  const who = (pk: string) => (pk !== me() && pk === relayKey ? NAME : displayName(pk))
  const items = evs.sort((a, b) => b.created_at - a.created_at).map((e) => logItem(e, groupId, titles)).filter((x): x is LogItem => !!x).slice(0, 1000)
  if (!items.length) return <div className="empty">Nothing happened here yet.</div>
  const dayOf = (s: number) => new Date(s * 1000).toDateString()
  const days: [string, LogItem[]][] = []
  for (const it of items) { const d = dayOf(it.ev.created_at); const last = days.at(-1); if (last && last[0] === d) last[1].push(it); else days.push([d, [it]]) }
  const label = (d: string) => (d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - 86400e3).toDateString() ? 'Yesterday' : fmtDay(new Date(d)))
  return (
    <div className="log">
      <div className="log-days" role="navigation" aria-label="Days">
        {days.map(([d, l]) => <button key={d} className="chip" onClick={() => document.getElementById('log-' + d.replace(/\s/g, '-'))?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{label(d)} <small>{l.length}</small></button>)}
      </div>
      {days.map(([d, list]) => (
        <section key={d} id={'log-' + d.replace(/\s/g, '-')} className="log-day">
          <h3 className="log-date">{label(d)}</h3>
          {list.map((it) => (
            <div key={it.ev.id} className={'log-row' + (open === it.ev.id ? ' open' : '')}>
              <button className="log-main" onClick={() => setOpen(open === it.ev.id ? null : it.ev.id)} aria-expanded={open === it.ev.id}>
                <span className="log-ico" aria-hidden="true">{it.icon}</span>
                <span className="log-text"><b>{who(authorOf(it.ev))}{viaAirtable(it.ev) ? ' via Airtable' : ''}</b> {it.text}{it.detail && open !== it.ev.id ? <small>{short(it.detail, 60)}</small> : null}</span>
                <time className="hint">{fmtTime(it.ev.created_at)}</time>
              </button>
              {open === it.ev.id && (
                <div className="log-more">
                  {it.detail && <p>{it.detail}</p>}
                  <p className="hint">{new Date(it.ev.created_at * 1000).toLocaleString()}</p>
                  <div className="row" style={{ gap: 8 }}>
                    {it.go && <button className="btn small" onClick={() => go(it.go!)}>Go there</button>}
                    {dev && <button className="btn small ghost" onClick={() => setRaw(it.ev)}>Inspect the Nostr event</button>}
                  </div>
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
      {raw && (
        <Sheet title={`Nostr event · kind ${raw.kind}`} onClose={() => setRaw(null)}>
          <pre className="raw-event">{JSON.stringify({ id: raw.id, pubkey: raw.pubkey, created_at: raw.created_at, kind: raw.kind, tags: raw.tags, content: raw.content, sig: (raw as { sig?: string }).sig }, null, 2)}</pre>
          <button className="btn small ghost" onClick={() => void navigator.clipboard?.writeText(JSON.stringify(raw))}>Copy</button>
        </Sheet>
      )}
    </div>
  )
}

// ---- files: every photo and file posted in the channel --------------------------------

/** CH-127 (boards channels/files, files-list): Images · Files, no All; it opens on Images (on Files when
 *  there are files and no pictures). Images: square cells edge to edge with a hairline gap, newest first, a tap
 *  opens the viewer. Files: a row each, its kind, name and "who · size · when". A drop box link is made
 *  from the title bar's ⋯ (channels/files-more); no list of earlier links. */
export function Files({ groupId, start }: { groupId: string; start?: 'images' | 'files' }) {
  useVersion()
  const media = [...new Map(messages(groupId).flatMap((m) => mediaFrom(m, groupId)).map((x) => [x.url, x])).values()].reverse()
  const visual = media.filter(isVisual), files = media.filter((m) => !isVisual(m))
  const [kind, setKind] = useState<'images' | 'files'>(start ?? (files.length && !visual.length ? 'files' : 'images'))
  return (
    <div className="files-page">
      <div className="chips files-chips" role="tablist" aria-label="Show">
        {(['images', 'files'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={kind === k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{k === 'images' ? 'Images' : 'Files'}</button>
        ))}
      </div>
      {kind === 'images'
        ? visual.length ? <div className="files-images"><MediaGrid media={visual} gallery /></div> : <div className="empty">Pictures posted here show up here.</div>
        : files.length ? <div className="files-list">{files.map((m) => <FileRow key={m.url} m={m} />)}</div> : <div className="empty">Files posted here show up here.</div>}
    </div>
  )
}

function FileRow({ m }: { m: Media }) {
  const src = useMediaUrl(m.url)
  const name = m.name || decodeURIComponent(m.url.split('/').pop() || 'File')
  const ext = (name.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? '').toUpperCase()
  const badge = ({ XLSX: 'XLS', DOCX: 'DOC', PPTX: 'PPT', JPEG: 'JPG', MPEG: 'MP3' } as Record<string, string>)[ext] ?? (ext.slice(0, 4) || 'FILE')
  const bits = [src === '' ? 'Couldn’t be opened' : '', m.from ? displayName(m.from.pubkey) : '', m.size ? sizeLabel(m.size) : '', m.from ? listWhen(m.from.at) : ''].filter(Boolean)
  return (
    <a className="file-row" href={src || undefined} target="_blank" rel="noreferrer" download={m.name} aria-disabled={!src}>
      <span className="dm-filebadge" aria-hidden="true">{badge}</span>
      <span className="t"><b>{name}</b><small>{bits.join(' · ')}</small></span>
    </a>
  )
}

// ---- the top of each tab of the channel's page: a few lines that sum it up ----------------------

function Summary({ id, tab, open }: { id: string; tab: Tab; open: (t: Tab) => void }) {
  useVersion()
  const g = group(id)
  if (!g) return null
  const media = messages(id).flatMap((m) => m.media).reverse()
  const photos = media.filter(isPictureMedia)
  const files = media.length - photos.length
  const active = recentlyActive(id)
  const n = 14
  if (tab === 'about') return (
    <div className="summary pad-x">
      {g.about ? <Markdown text={g.about} className="chead-about" /> : <p className="hint chead-about">No description yet.</p>}
      {active.length > 0 && (
        <button className="chead-people" onClick={() => open('members')} aria-label={`${active.length} active this month: see the members`}>
          {active.slice(0, n).map((a) => <Avatar key={a.pubkey} pubkey={a.pubkey} size={28} />)}
          {active.length > n && <span className="more">+{active.length - n}</span>}
          <span className="hint" style={{ fontSize: 13, marginLeft: 8 }}>{active.length} active this month</span>
        </button>
      )}
    </div>
  )
  if (tab === 'members') {
    const all = [...g.members]
    return (
      <div className="summary pad-x">
        <div className="chead-people">
          {all.slice(0, n).map((p) => <button key={p} className="face" onClick={() => openProfile(p, id)} aria-label={displayName(p)}><Avatar opens pubkey={p} size={28} /></button>)}
          {all.length > n && <span className="more">+{all.length - n}</span>}
          <span className="hint" style={{ fontSize: 13, marginLeft: 8 }}>{all.length} {all.length === 1 ? 'member' : 'members'}</span>
        </div>
      </div>
    )
  }
  if (tab === 'files') return (
    <div className="summary pad-x">
      {media.length === 0 ? <p className="hint">No photos or files yet.</p> : (
        <div className="chead-media">
          {photos.slice(0, 12).map((m) => <span key={m.url} className="thumb"><img src={m.url} alt={m.name || 'Photo'} loading="lazy" /></span>)}
          <span className="chip">{photos.length} {photos.length === 1 ? 'photo' : 'photos'}{files ? ` · ${files} ${files === 1 ? 'file' : 'files'}` : ''}</span>
        </div>
      )}
    </div>
  )
  const { tasks } = tasklist(id)
  const todo = tasks.filter((t) => !t.done)
  return (
    <div className="summary pad-x">
      <p className="hint" style={{ margin: 0 }}>{todo.length} open · {tasks.length - todo.length} done</p>
    </div>
  )
}

/** A to-do comment as a channel message shows: names for mentions, #channels, its pictures and files, its link preview (CH-101). */
export function TodoComment({ c, groupId, taskId, off, expense }: { expense?: boolean; c: Task['comments'][number]; groupId: string; taskId: string; off?: boolean }) {
  const m = c.ev ? parseMedia(c.ev) : null
  const text = m ? m.text : c.text
  const og = c.ev ? shownFor(text, c.ev.tags) : null
  return (
    <CommentShell c={c} todo={taskId} expense={expense} place={{ groupId }} off={off} className="todo-comment">{(more) => <><Avatar pubkey={c.author} size={28} />
      <div className="b"><b>{displayName(c.author)}<small>{fmtTime(c.at)}</small>{more}</b>{text && <RichText text={text} groupId={groupId} />}{og && <OgCard shown={og} />}{m && m.media.length > 0 && <MediaGrid media={m.media} />}</div></>}
    </CommentShell>
  )
}

/** UI-84: the one composer (pictures and files, @ people, # channels, a draft per to-do, link previews, the outbox). */
function TodoCommentBox({ groupId, taskId }: { groupId: string; taskId: string }) {
  return (
    <div className="todo-cbar">
      <Composer groupId={groupId} draft={'todo:' + taskId} placeholder="Write a comment…" onSend={(text, files, _a, pv) => commentTask(groupId, taskId, text, files, [...eventTags(text), ...pv])} />
    </div>
  )
}

/** CH-123 (boards groups/settings-tags, -typing): the group's hashtags, one box of chips with "Add a tag" at their end;
 *  Return or a comma adds what is typed (as the belfry will keep it: "seed swap" → #seed-swap); at 10 the field goes. */
function TagsField({ tags, set }: { tags: string[]; set: (t: string[]) => void }) {
  const [typed, setTyped] = useState('')
  const add = () => { const w = groupTagWord(typed); if (w && !tags.includes(w) && tags.length < GROUP_TAGS_MAX) set([...tags, w]); setTyped('') }
  return (
    <div className="field group-tags"><span className="sec-title">Tags</span>
      <div className="tag-box">
        {tags.map((t) => <span key={t} className="chip tag on">#{t}<button type="button" aria-label={`Remove #${t}`} onClick={() => set(tags.filter((x) => x !== t))}>✕</button></span>)}
        {tags.length < GROUP_TAGS_MAX && <input className="tag-add" aria-label="Add a tag" placeholder="Add a tag" value={typed} maxLength={40}
          onChange={(e) => { const v = e.target.value; if (v.includes(',')) { const w = groupTagWord(v.replace(/,/g, ' ')); if (w && !tags.includes(w) && tags.length < GROUP_TAGS_MAX) set([...tags, w]); setTyped('') } else setTyped(v) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } else if (e.key === 'Backspace' && !typed && tags.length) set(tags.slice(0, -1)) }}
          onBlur={() => { if (typed.trim()) add() }} />}
      </div>
      <small className="hint">Every member can see these tags. Up to 10; they show as chips on Groups.</small>
    </div>
  )
}
