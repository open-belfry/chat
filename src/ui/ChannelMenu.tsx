// A channel's header, simplified (the owner, 2026-11-17, after the iPhone app's Square):
//  - under the name, one short subtitle: 🔒 (members only) or 🌐 (public) · "6 active" · photos ·
//    groups (each pair only when there are some). No other words.
//  - the line under the header only when it must catch the eye (ChannelLine.SummaryLine).
//  - pulled down: the description (and who reads it, its address), a pinned message not hidden yet,
//    then a menu: Pinned, Events, To decide, To-dos, Photos, Files, Groups, Topics, Members,
//    Notifications, Settings. Each row opens its own screen (c/<id>/<page>), which slides in from
//    the right on a phone; ‹ goes back up (never pushes). Members holds Invite. Settings: those
//    who may edit the channel. The others show when they hold at least one thing.
// "Channel info" is gone; its parts live here (old links c/<id>/info… land on these screens).
import { openApplications } from '../core/requests'
import { replaceHash } from '../core/nav'
import { isVisual } from '../core/pictures'
import { useMemo, useState, type ReactNode } from 'react'
import { useTyping, writingWords } from './Typing'
import { outsideSteward, mustAsk, runsGroup } from '../core/access'
import { CHECK_ERRORS, CheckFailed, channelIsEmpty, deleteChannel, forgetPowers, groupPowers, groupRole, setGroupRole } from '../core/checkin'
import { reading } from '../core/guestmode'
import { isGuest } from '../core/invite'
import { NAME, PRIMARY } from '../config'
import { eventLinkOf } from '../core/events'
import { calendar, todoParts, mediaFrom, todoPartsText, channelIcon, displayName, dropLinks, group, isPublicChannel, webPage, messages, recentlyActive, topics, ANNOUNCE, isAnnouncement, type Group, followsIt, hashName } from '../core/model'
import { leaveGroup, setArchived } from '../core/actions'
import { useVersion } from '../core/store'
import { me } from '../core/sync'
import { Avatar, useMailAlias, Btn, fmtDay, go, MediaGrid, Sheet, SheetOrPopover, up, useWide, type Anchor } from './common'
import { useCommunityName } from './community'
import { channelFacts, hiddenPins, hidePin, mayPin } from './ChannelLine'
import { leftByMenu, visibilityText } from './ChannelHeader'
import { MenuRow } from './DropMenu'
import { LockPathScreen } from './LockPath'
import { ReadLock } from './Sealed'
import { groupLock, peopleOnly, readByGroup } from './readline'
import { encOn, isPrivateGroup } from '../core/enc/runtime'
import { ChannelSettingsForm, Files, Log, Members } from './ChannelInfo'
import { NewDropLink } from './Drop'
import { GroupTodos } from './TodoColumn'
import { ExpenseMenuRow } from './ExpenseBits'
import { NotifyOptions, NotifySheet, useNotifyRow } from './Follow'
import { InviteSheet } from './Invite'
import { Markdown } from './markdown'
import { RichText, TopicsBar } from './Topics'
import { FoldHead, FoldRule, useFold } from './Fold'
import { ArchiveIcon, PersonMinusIcon, TrashIcon, BellIcon, CalendarIcon, ChevronRightIcon, DocIcon, GearIcon, HashIcon, ImageIcon, MoreIcon, PeopleIcon, PersonPlusIcon, PlusIcon, PodShape, PushPinIcon, TodoIcon, ClockIcon, MailIcon, SearchIcon, FolderIcon, GlobeIcon, LockIcon } from './icons'
import { stateLabel } from './Calendar'
import { seesUnverified, UnverifiedList, unverifiedThreads } from './Unverified'

/** May edit the channel: its admins, admins by role, the belfry's admins. */
export const mayEdit = (g?: Group) => !!g && (runsGroup(g) || (!(g.closed && !g.isEvent) && groupRole(g.id, me()) === 'admin'))

/** The pages a channel's menu opens (c/<id>/<page>). */
export const CHANNEL_PAGES = new Set(['pinned', 'proposals', 'todos', 'photos', 'files', 'groups', 'topics', 'members', 'notifications', 'settings', 'log', 'unverified'])

/** What each row counts. */
export function menuCounts(id: string) {
  const f = channelFacts(id)
  const media = [...new Map(messages(id).flatMap((m) => mediaFrom(m, id)).map((x) => [x.url, x])).values()]
  const files = media.filter((m) => !isVisual(m)).length + dropLinks(id).length
  const g = f.g
  const tops = topics(id).filter((t) => t !== ANNOUNCE).length + (messages(id).some((m) => isAnnouncement(m, g)) ? 1 : 0)
  const visual = media.filter(isVisual).length
  return { f, files, topics: tops, photos: visual, active: recentlyActive(id).length }
}

type Row = { page: string; icon: ReactNode; title: string; n?: number | string; hint?: string }

/** CH-133 (23 Dec): what comes down from a channel's or a group's bar (DropMenu, the open to-do's menu):
 *  the description, then a quiet line "who can read · address ›" (what the lock opened), then rows in
 *  this order: Search, To-dos, Pinned, Files, the place's other contents (Events, Groups, To decide,
 *  Topics, Unverified senders), Notifications (its value), Members or Followers, Invite people
 *  (stewards), Activity log, Settings; a belfry steward outside a closed group: "No steward left" on
 *  top, its safety rows after; Leave… in red last for a member. A row with nothing behind it is not
 *  shown; Search, To-dos, Notifications, the people and Activity log always are. The pinned message's
 *  preview left the menu: it is in Pinned (Got it, hide) and on the line under the bar. */
export function ChannelMenu({ id, onPick }: { id: string; onPick: () => void }) {
  useVersion()
  const community = useCommunityName('')
  useMailAlias(id) // CH-128: no address while e-mail is off
  const [sheet, setSheet] = useState<'' | 'notify' | 'invite' | 'who' | 'lock'>('')
  const [leaving, setLeaving] = useState(false)
  const notifyRow = useNotifyRow(id)
  const c = menuCounts(id)
  const f = c.f
  const g = f.g
  if (!g) return null
  const parent = g.parent ? group(g.parent) : undefined
  const guestish = reading() || isGuest(me())
  const outside = outsideSteward(g) && !g.members.has(me()) // groups/steward-outside: no Notifications, no Settings
  const page = (r: Row) => { leftByMenu(id); onPick(); go(`c/${encodeURIComponent(id)}/${r.page}`) }
  const row = (r: Row) => <MenuRow key={r.page} className={'cmenu-row row-' + r.page} icon={r.icon} label={r.title} value={r.n === 0 ? undefined : r.n} chev onClick={() => page(r)} />
  const content: Row[] = [
    { page: 'events', icon: <CalendarIcon />, title: 'Events', n: f.events.length },
    { page: 'groups', icon: <PodShape members={6} size={20} />, title: 'Groups', n: f.pods.length },
    { page: 'proposals', icon: <DocIcon />, title: 'To decide', n: f.proposals.length },
    { page: 'topics', icon: <HashIcon />, title: 'Topics', n: c.topics },
    // CH-96: e-mails from unverified senders (stewards and belfry admins only, not at zero)
    { page: 'unverified', icon: <MailIcon />, title: 'Unverified senders', n: seesUnverified(id) ? unverifiedThreads(id).length : 0 },
  ].filter((r) => (r.n as number) > 0)
  const asking = g.isPod && runsGroup(g) ? openApplications(g).length : 0
  const mayInvite = mayEdit(g) && !g.archived && !guestish
  // the quiet line: who can read it; tapped, what the lock opened
  const sealed = isPrivateGroup(id) && encOn(), lock = groupLock(id)
  const v = g.isProposal || g.isEvent ? null : visibilityText(g, community)
  // the page's address when it is on the website; never the e-mail address: that lives in Settings → E-mail only (Xavier, 22 Nov, docs/one-shape.md)
  const web = v && isPublicChannel(g) && webPage(g)?.on ? `${PRIMARY}/${webPage(g)!.slug}` : ''
  const whoText = sealed ? readByGroup(id) : v ? v.title.replace(/^\S+\s/, '') : ''
  return (
    <div className="cmenu">
      {outside && !g.archived && <StewardNone g={g} />}
      {(g.about || ((g.isPod || g.isProposal) && parent)) && <div className="drop-top">
        {g.about && <Markdown className="drop-about" text={g.about} />}
        {(g.isPod || g.isProposal) && parent && <button type="button" className="drop-who drop-parent" onClick={() => { onPick(); go('c/' + encodeURIComponent(parent.id)) }}>
          <span className="w"><span>{g.isProposal ? 'Proposal' : 'Group'} in {hashName(parent)}{g.isPod ? (g.inviteOnly ? ' · private' : g.closed ? ' · by request' : ' · open') : ''}</span></span><ChevronRightIcon />
        </button>}
      </div>}
      {/* who can read it: a row as the others, its lock in their icon column (Xavier, 25 Dec) */}
      {whoText && <MenuRow className="cmenu-row row-who" icon={sealed ? (lock.kind === 'unknown' ? <PeopleIcon /> : <ReadLock kind={lock.kind} size={20} />) : isPublicChannel(g) ? <GlobeIcon /> : peopleOnly(g) ? <LockIcon /> : <PeopleIcon />} label={whoText} sub={web || undefined} chev onClick={() => { leftByMenu(id); onPick(); go(`c/${encodeURIComponent(id)}/read`) }} />}
      {/* a belfry steward outside a closed group (MOD-9, ch133/group-menu-belfry-steward): Members, Activity log, then its safety rows */}
      {!outside && <MenuRow className="cmenu-row row-search" icon={<SearchIcon />} label="Search" chev onClick={() => { onPick(); go(`search/${encodeURIComponent(id)}`) }} />}
      {!outside && row({ page: 'todos', icon: <TodoIcon />, title: 'To-dos', n: f.todos.length })}
      {!outside && <ExpenseMenuRow place={{ groupId: id }} onPick={() => { leftByMenu(id); onPick() }} />}
      {f.pins.length > 0 && row({ page: 'pinned', icon: <PushPinIcon />, title: 'Pinned', n: f.pins.length })}
      {c.photos + c.files > 0 && row({ page: 'files', icon: <FolderIcon />, title: 'Files', n: c.photos + c.files })}
      {content.map(row)}
      {!guestish && !outside && <MenuRow className="cmenu-row row-notifications" icon={<BellIcon on={notifyRow.value === 'Everything'} />} label="Notifications" value={notifyRow.value} chev onClick={() => { leftByMenu(id); onPick(); go(`c/${encodeURIComponent(id)}/notifications`) }} />}
      {/* a channel's people are its followers (Xavier, 23 Nov); a group keeps its members */}
      {row({ page: 'members', icon: <PeopleIcon />, title: followsIt(g) ? 'Followers' : 'Members', n: asking ? `${asking} asking to join` : g.members.size })}
      {mayInvite && <MenuRow className="cmenu-row row-invite" icon={<PersonPlusIcon />} label="Invite people" chev onClick={() => setSheet('invite')} />}
      {row({ page: 'log', icon: <ClockIcon />, title: 'Activity log' })}
      {mayEdit(g) && !g.archived && row({ page: 'settings', icon: <GearIcon />, title: 'Settings' })}
      {outside && !g.archived && <StewardOutside g={g} onPick={onPick} />}
      {g.isPod && g.members.has(me()) && <MenuRow className="cmenu-row row-leave" danger icon={<PersonMinusIcon />} label={`Leave ${g.name}…`} onClick={() => setLeaving(true)} />}
      {leaving && <div className="confirm-box" role="alertdialog" aria-label={`Leave ${g.name}?`}>
        <b>Leave {g.name}?</b>
        <div className="row-btns two">
          <button type="button" className="btn ghost" onClick={() => setLeaving(false)}>Stay</button>
          <Btn className="btn danger" onClick={async () => { await leaveGroup(g.id); setLeaving(false); onPick() }}>Leave</Btn>
        </div>
      </div>}
      {sheet === 'invite' && <InviteSheet id={id} onClose={() => setSheet('')} />}
    </div>
  )
}

/** Who can read a channel or a group (its menu's first row): the path of a private one, words for any other. */
export function ChannelReadScreen({ id }: { id: string }) {
  useVersion()
  const community = useCommunityName('')
  const g = group(id), parent = 'c/' + encodeURIComponent(id)
  if (g && isPrivateGroup(id) && encOn()) return <LockPathScreen {...groupLock(id)} many={groupLock(id).kind === 'agent'} what="group" who={readByGroup(id)} parent={parent} onWho={() => go(parent + '/who')} />
  const v = g && visibilityText(g, community)
  return (
    <div className="screen">
      <div className="topbar"><button className="icon-btn" aria-label="Back" onClick={() => up(parent)}>‹</button><h1>Who can read this<small>{g ? hashName(g) : ''}</small></h1></div>
      <div className="scroll pad">{v && <><h2 className="read-title">{v.title.replace(/^\S+\s/, '')}</h2><div className="pull-vis">{v.lines.map((l) => <p key={l}>{l}</p>)}</div></>}</div>
    </div>
  )
}

/** Board groups/steward-none (MOD-11): a closed group with no steward left: on top of the menu for a belfry
 *  steward (belfry, 23 Dec: "the one thing that needs doing there"); Appoint a steward (one of its
 *  members, POST /group-roles admin). */
function StewardNone({ g }: { g: Group }) {
  const powers = groupPowers(g.id)
  const [appointing, setAppointing] = useState(false)
  const [err, setErr] = useState('')
  if (!powers?.appoint) return null
  return <>
    <div className="card steward-none" role="region" aria-label="No steward left">
      <b>No steward left</b>
      <p className="hint">{g.name} has nobody to run it. Pick one of its members.</p>
      <button type="button" className="btn small" onClick={() => setAppointing(true)}>Appoint a steward</button>
    </div>
    {appointing && <Sheet title="Appoint a steward" onClose={() => setAppointing(false)}>
      <p className="hint">{g.name}’s new steward runs it: settings, requests to join and invites.</p>
      {g.members.size === 0 && <div className="empty">Nobody is in {g.name}.</div>}
      <div className="act-group appoint-list">
        {[...g.members].map((k) => (
          <Btn key={k} className="act appoint-row" onClick={async () => { setErr(''); try { await setGroupRole(g.id, k, 'admin'); forgetPowers(g.id); setAppointing(false) } catch (x) { setErr(x instanceof CheckFailed ? x.message : CHECK_ERRORS.failed) } }}>
            <Avatar pubkey={k} size={32} /><span className="t"><b>{displayName(k)}</b></span>
          </Btn>
        ))}
      </div>
      {err && <div className="error" role="alert">{err}</div>}
    </Sheet>}
  </>
}

/** Boards groups/steward-outside, groups/steward-none (MOD-9…11): a belfry steward in a closed group they
 *  don't run gets only the safety rows, under "As a steward of <community>": Remove someone ›, Archive
 *  this group, Delete this group (red; only while nobody wrote in it, else archive). A quiet line names
 *  the group's own stewards. With no steward left (the belfry's /group-powers says `appoint`): the card
 *  "No steward left" and Appoint a steward (one of its members, POST /group-roles admin). */
function StewardOutside({ g, onPick }: { g: Group; onPick: () => void }) {
  const community = useCommunityName(NAME)
  const powers = groupPowers(g.id)
  const [ask, setAsk] = useState<'' | 'archive' | 'delete'>('')
  const [err, setErr] = useState('')
  // who runs it: the belfry's list when it answered (it knows who still has a pass), else the group's own
  const names = (powers?.stewards.length ? powers.stewards : [...g.stewards]).map((k) => displayName(k))
  const fail = (x: unknown) => setErr(x instanceof CheckFailed ? x.message : CHECK_ERRORS.failed)
  return <>
    <div className="section-title steward-outside-title"><span className="lbl">As a steward of {community}</span></div>
    <div className="steward-outside" role="group" aria-label={`As a steward of ${community}`}>
      <MenuRow className="cmenu-row row-remove" icon={<PersonMinusIcon />} label="Remove someone" chev onClick={() => { onPick(); go(`c/${encodeURIComponent(g.id)}/members`) }} />
      <MenuRow className="cmenu-row row-archive" icon={<ArchiveIcon />} label="Archive this group" onClick={() => { setErr(''); setAsk('archive') }} />
      <MenuRow className="cmenu-row row-delete" danger icon={<TrashIcon />} label="Delete this group" onClick={() => { setErr(''); setAsk('delete') }} />
    </div>
    {ask === 'archive' && <div className="confirm-box" role="alertdialog" aria-label={`Archive ${g.name}?`}>
      <b>Archive {g.name}?</b>
      <p>It leaves the lists and nobody can post in it. Its stewards can unarchive it.</p>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="row-btns two">
        <button type="button" className="btn ghost" onClick={() => setAsk('')}>Keep it</button>
        <Btn className="btn danger" onClick={async () => { setErr(''); try { await setArchived(g.id, true, true); setAsk('') } catch (x) { setErr(x instanceof Error ? x.message : CHECK_ERRORS.failed) } }}>Archive</Btn>
      </div>
    </div>}
    {ask === 'delete' && <div className="confirm-box" role="alertdialog" aria-label={`Delete ${g.name}?`}>
      <b>Delete {g.name}?</b>
      <p>Only a group nobody wrote in can be deleted; otherwise archive it.</p>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="row-btns two">
        <button type="button" className="btn ghost" onClick={() => setAsk('')}>Keep it</button>
        <Btn className="btn danger" onClick={async () => {
          setErr('')
          const empty = await channelIsEmpty(g.id)
          if (empty === false) { setErr('People wrote in this group: archive it instead.'); return }
          try { await deleteChannel(g.id); onPick(); go('groups') } catch (x) { fail(x) }
        }}>Delete</Btn>
      </div>
    </div>}
    <p className="hint steward-outside-foot">{powers?.appoint ? 'Once appointed, the new steward runs the group: settings, requests to join and invites.'
      : names.length ? `Settings, requests to join and invites are up to the group’s ${names.length === 1 ? 'steward' : 'stewards'}: ${names.join(', ')}.` : 'Settings, requests to join and invites are up to the group’s stewards.'}</p>
  </>
}

const TITLES: Record<string, string> = { pinned: 'Pinned', proposals: 'To decide', todos: 'To-dos', photos: 'Files', files: 'Files', groups: 'Groups', topics: 'Topics', members: 'Members', notifications: 'Notifications', settings: 'Settings', log: 'Activity log', unverified: 'Unverified senders' }

/** c/<id>/<page>: one of the menu's screens. */
export function ChannelPage({ id, page, pane = false }: { id: string; page: string; /** a column right of the conversation (wide-form-settings): ✕ closes it */ pane?: boolean }) {
  useVersion()
  const wide = useWide()
  const g = group(id)
  const [inviting, setInviting] = useState(false)
  const [more, setMore] = useState<Anchor | undefined>(undefined)
  const [dropping, setDropping] = useState(false)
  const ev = g?.isEvent ? calendar().find((e) => e.groupId === id) : undefined // an event's chat: back is the event
  const parent = ev ? 'events/' + encodeURIComponent(eventLinkOf(ev)) : 'c/' + encodeURIComponent(id)
  const name = g ? `${channelIcon(g)}${g.isPod || g.isProposal ? ' ' : ''}${g.name}` : id
  const mayInvite = !!g && !g.archived && !reading() && !mustAsk(g) && !(outsideSteward(g) && !g.members.has(me()))
  const f = channelFacts(id)
  let body: ReactNode = null
  if (!g) body = <div className="empty">This channel isn’t on this device.</div>
  else if (page === 'pinned') body = <Pinned id={id} />
  else if (page === 'proposals') body = (
    <div className="act-group page-rows">
      {f.proposals.length === 0 && <div className="empty">Nothing to decide right now.</div>}
      {f.proposals.map((p) => (
        <button key={p.groupId} className="act page-row" onClick={() => go('c/' + encodeURIComponent(p.groupId))}>
          <DocIcon /><span className="t"><b>{p.title}</b><small>{p.status[0].toUpperCase() + p.status.slice(1)} · version {p.version}</small></span>
          {f.needsVote(p) ? <span className="line-pill ask">Vote</span> : p.poll?.votes.get(me()) && p.status === 'voting' ? <span className="line-pill">Voted</span> : null}
          <ChevronRightIcon />
        </button>
      ))}
    </div>
  )
  else if (page === 'todos') body = <GroupTodos groupId={id} />
  else if (page === 'photos' || page === 'files') body = <Files groupId={id} start={page === 'photos' ? 'images' : undefined} />
  else if (page === 'groups') body = (
    <div className="act-group page-rows">
      {f.pods.length === 0 && <div className="empty">No groups in this channel yet.</div>}
      {f.pods.map((p) => (
        <button key={p.id} className="act page-row" onClick={() => go(p.members.has(me()) ? 'c/' + encodeURIComponent(p.id) : `c/${encodeURIComponent(p.id)}/group`)}>
          <PodShape members={p.members.size} size={20} /><span className="t"><b>{p.name}</b><small>{p.members.size} {p.members.size === 1 ? 'member' : 'members'} · {p.inviteOnly ? 'private' : p.closed ? 'by request' : 'open'}{p.members.has(me()) ? ' · you’re in' : ''}</small></span><ChevronRightIcon />
        </button>
      ))}
    </div>
  )
  else if (page === 'topics') body = <div className="pad pull-topics"><TopicsBar groupId={id} onOpen={(t) => replaceHash('#/' + parent + (t ? '/t/' + encodeURIComponent(t) : ''))} /></div>
  else if (page === 'members') body = <><ActiveLine id={id} /><Members groupId={id} /></>
  else if (page === 'notifications') body = <div className="pad"><NotifyOptions channel={id} /></div>
  else if (page === 'settings') body = mayEdit(g) && !g.archived ? <div className="pad"><ChannelSettingsForm key={id} id={id} onDone={() => up(parent)} /></div> : <div className="empty">Only the channel’s admins change its settings.</div>
  else if (page === 'log') body = <Log groupId={id} />
  else if (page === 'unverified') body = <UnverifiedList groupId={id} />
  return (
    <div className="screen chan-page">
      <div className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={() => up(parent)}>‹</button>
        <h1>{page === 'members' && followsIt(g) ? 'Followers' : TITLES[page] ?? page}<small>{name}</small></h1>
        {/* "add one" is an icon top right, like Groups' + (Xavier, 2026-11-22; canvas v185) */}
        {page === 'members' && mayInvite && <button className="icon-btn round invite-btn" aria-label="Invite someone" title="Invite someone" onClick={() => setInviting(true)}><PlusIcon /></button>}
        {/* CH-127: the Files screen's ⋯ holds New drop box link (channels/files-more) */}
        {(page === 'files' || page === 'photos') && g && !g.archived && !reading() && (
          <button className="icon-btn" aria-label="More" aria-haspopup="menu" onClick={(e) => { const el = e.currentTarget; setMore({ rect: () => el.getBoundingClientRect(), el }) }}><MoreIcon /></button>
        )}
      </div>
      <div className="scroll">{body}</div>
      {inviting && <InviteSheet id={id} onClose={() => setInviting(false)} />}
      {dropping && <NewDropLink groupId={id} onClose={() => setDropping(false)} />}
      {more !== undefined && <SheetOrPopover title="Files" anchor={more} onClose={() => setMore(undefined)}>
        <div className="home-card files-acts">
          <button className="home-row" onClick={() => { setMore(undefined); setDropping(true) }}><span className="row-ico"><PlusIcon /></span><span className="t"><b>New drop box link</b><small>Anyone with it can add photos and files</small></span></button>
        </div>
      </SheetOrPopover>}
    </div>
  )
}

/** Who opened or wrote here in the last 30 days, on top of Members. */
function ActiveLine({ id }: { id: string }) {
  const active = recentlyActive(id)
  if (!active.length) return null
  return (
    <div className="chead-people pad-x active-line" aria-label={`${active.length} active this month`}>
      {active.slice(0, 12).map((a) => <Avatar key={a.pubkey} pubkey={a.pubkey} size={28} />)}
      {active.length > 12 && <span className="more">+{active.length - 12}</span>}
      <span className="hint" style={{ fontSize: 13, marginLeft: 8 }}>{active.length} active in the last 30 days</span>
    </div>
  )
}

/** MSG-111 (Xavier 23 Dec): a pinned message with a `---` line folds there too, Show more under it (search keeps the whole text) */
function PinText({ text, groupId }: { text: string; groupId: string }) {
  const f = useFold(text)
  if (!f) return <RichText text={text} groupId={groupId} />
  return <>
    <FoldHead f={f}><RichText text={f.head} groupId={groupId} /></FoldHead>
    {f.open && f.rest && <><FoldRule /><RichText text={f.rest} groupId={groupId} /></>}
    {f.more}
  </>
}
function Pinned({ id }: { id: string }) {
  const [, redraw] = useState(0)
  const g = group(id)
  const pins = channelFacts(id).pins
  const hidden = hiddenPins()
  void mayPin(g)
  if (!pins.length) return <div className="empty">Nothing pinned.</div>
  return (
    <div className="pad">
      {pins.map((m) => (
        <div key={m.ev.id} className="pull-pin">
          <PushPinIcon />
          <div>
            <PinText text={m.text} groupId={id} />
            <small>{displayName(m.ev.pubkey)} · {fmtDay(new Date(m.ev.created_at * 1000))} · <button className="link" onClick={() => go(`c/${encodeURIComponent(id)}/m/${m.ev.id}`)}>Show in the channel</button>
              {!hidden.includes(m.ev.id) && <> · <button className="link" onClick={() => { hidePin(m.ev.id); redraw((x) => x + 1) }}>Got it, hide</button></>}</small>
          </div>
        </div>
      ))}
    </div>
  )
}

