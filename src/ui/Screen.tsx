import { OutsidePrivacy, RequestsScreen } from './Outside'
import { outsideHere } from '../core/outside'
import { readReceipts, setReadReceipts } from '../core/settings'
import { BelfryRow } from './BelfryEvents'
import { isItemLink, ItemLink } from './links'
import { MyFace } from './Pending'
import { plainError } from '../core/net'
import { setShowMyTyping, showMyTyping } from '../core/typing'
import { lazy, useState, type ComponentType, type ReactNode } from 'react'
import { logoutLater, revokeWith, guestInfo, type Session } from '../core/auth'
import { forgetEverything } from '../core/signout'
import { accessState, agentOwner, isAdmin, myGrant, remoteAppsOn, mailClientsOn } from '../core/access'
import { isAgent, isGuest } from '../core/invite'
import { accounts, activeId, allAccounts, readOf } from '../core/accounts'
import { replyRoot, deletedGroup, group, groups, profiles, eventOfGroup } from '../core/model'
import { status, useVersion } from '../core/store'
import { me, setAvatar, stop } from '../core/sync'
import { BELFRY, NAME, THEME } from '../config'
import { useGroupState } from '../core/groupstate'
import { onlyDevice } from '../core/sealed'
import { isBelfryAdmin } from '../core/people'
import { ChannelList, ChannelView, ThreadView } from './Chat'
import { back, Btn, devMode, go, openProfile, setDevMode, SwitchRow, Topbar, useWide } from './common'
import { ApplyScreen, CalendarPlace, GroupsScreen, TodosScreen, placesOn } from './Places'
import { messageIdFor } from '../core/enc/runtime'
import { RequestScreen } from './Requests'
import { DevicesScreen, EncryptionScreen, OnlyDeviceAlert, ShowHowScreen } from './Sealed'
import { EventsScreen } from './Calendar'
import { ArchivedScreen, DeletedGroup, GroupPage } from './GroupPage'
import { MentionsScreen } from './Mentions'
import { UnverifiedRoute } from './Unverified'
import { GroupWho } from './WhoCanRead'
import { CharterScreen, WelcomeFlow } from './Charter'

import { TownSquare } from './TownSquare'
import { TodayScreen } from './Today'
import type { Route } from './panes/routes'

// Route-level code splitting: secondary screens load on demand instead of inflating the initial bundle.
const lazyOf = <K extends string, M extends Record<K, ComponentType<any>>>(load: () => Promise<M>, k: K) =>
  lazy(() => load().then((m) => ({ default: m[k] })))

const Admin = lazyOf(() => import('./Admin'), 'Admin')
const AboutBelfry = lazyOf(() => import('./Accounts'), 'AboutBelfry')
const AccountsScreen = lazyOf(() => import('./Accounts'), 'AccountsScreen')
const Diagnostics = lazyOf(() => import('./Accounts'), 'Diagnostics')
const RemoteAppsScreen = lazyOf(() => import('./RemoteApps'), 'RemoteAppsScreen')
const MailClientScreen = lazyOf(() => import('./MailClient'), 'MailClientScreen')
const AgentPromptScreen = lazyOf(() => import('./AgentPrompt'), 'AgentPromptScreen')
const AgentEditScreen = lazyOf(() => import('./AgentPrompt'), 'AgentEditScreen')
const AgentDescriptionScreen = lazyOf(() => import('./AgentCare'), 'AgentDescriptionScreen')
const AgentInstructionsScreen = lazyOf(() => import('./AgentCare'), 'AgentInstructionsScreen')
const NoteView = lazyOf(() => import('./Notes'), 'NoteView')
const NoteRoute = lazyOf(() => import('./Notes'), 'NoteRoute')
const ConvTodosColumn = lazyOf(() => import('./TodoColumn'), 'ConvTodosColumn')
const ConvFilesScreen = lazyOf(() => import('./ConvFiles'), 'ConvFilesScreen')
const ConvReadScreen = lazyOf(() => import('./ConvFiles'), 'ConvReadScreen')
const ChannelReadScreen = lazyOf(() => import('./ChannelMenu'), 'ChannelReadScreen')
const PersonTodosColumn = lazyOf(() => import('./TodoColumn'), 'PersonTodosColumn')
const BelfryEventsScreen = lazyOf(() => import('./BelfryEvents'), 'BelfryEventsScreen')
const BelfryEventPane = lazyOf(() => import('./BelfryEvents'), 'BelfryEventPane')
const BrandingScreen = lazyOf(() => import('./Branding'), 'BrandingScreen')
const ChannelInfo = lazyOf(() => import('./ChannelInfo'), 'ChannelInfo')
const ExpensesScreen = lazyOf(() => import('./Expenses'), 'ExpensesScreen')
const ExpenseScreen = lazyOf(() => import('./Expenses'), 'ExpenseScreen')
const ConvSettingsScreen = lazyOf(() => import('./ExpenseSettings'), 'ConvSettingsScreen')
const TodoScreen = lazyOf(() => import('./ChannelInfo'), 'TodoScreen')
const ChannelPage = lazyOf(() => import('./ChannelMenu'), 'ChannelPage')
const Connections = lazyOf(() => import('./Connections'), 'Connections')
const MembersDirectory = lazyOf(() => import('./Directory'), 'MembersDirectory')
const EventJoinScreen = lazyOf(() => import('./Events'), 'EventJoinScreen')
const EventScreen = lazyOf(() => import('./Events'), 'EventScreen')
const EventWaitScreen = lazyOf(() => import('./Events'), 'EventWaitScreen')
const MessagesList = lazyOf(() => import('./Messages'), 'MessagesList')
const MessageThread = lazyOf(() => import('./Messages'), 'MessageThread')
const ProfileView = lazyOf(() => import('./Profile'), 'ProfileView')
const SearchView = lazyOf(() => import('./Search'), 'SearchView')
const SettingsScreen = lazyOf(() => import('./Settings'), 'SettingsScreen')
const SignInMethods = lazyOf(() => import('./SignInMethods'), 'SignInMethods')

const CHANNEL_PAGES = new Set(['pinned', 'proposals', 'todos', 'photos', 'files', 'groups', 'topics', 'members', 'notifications', 'settings', 'log', 'unverified'])
/** c/<id>/members, /photos, /files, /todos, /log: a channel's full lists (Xavier, 2026-11-12). */
/** What of an archived group's pages stays open: reading. */
const ARCHIVED_READS = new Set(['info', 'about', 'members', 'images', 'photos', 'files', 'log'])
const OLD_PAGES: Record<string, string> = { images: 'photos' }
const INFO_PAGES: Record<string, 'members' | 'files' | 'tasks' | 'log' | 'about'> = { members: 'members', images: 'files', photos: 'files', files: 'files', todos: 'tasks', log: 'log', about: 'about' }


/** The thread open right of a channel or an event: its message is marked there. */
const threadOf = (next?: Route) => (next?.[0] === 'c' && next[2] === 'thread' ? next[3] : undefined)

/** What one pane shows, by its address (panes/routes.ts); NEXT is the pane open right of it. */
export function Screen({ route, next, session, onSignOut }: { route: Route; next?: Route; session: Session; onSignOut: () => void | Promise<void> }) {
  const places = placesOn(), wide = useWide()
  const [section = places ? 'home' : 'c', a, b, c, d, e] = route
  const chanId = (section === 'c' && a) || lastChannel() || groups()[0]?.id || 'general'
  const chanState = useGroupState(section === 'c' && a ? chanId : undefined)
  let view: ReactNode
  if (places && section === 'home') view = <TodayScreen />
  else if (places && section === 'calendar') view = <CalendarPlace />
  else if (places && section === 'groups') view = <GroupsScreen />
  else if (places && section === 'todos') view = <TodosScreen />
  else if (places && section === 'apply') view = <ApplyScreen />
  else if (section === 'charter') view = <CharterScreen sub={a} id={b} />
  else if (section === 'welcome') view = <WelcomeFlow />
  else if (section === 'channels' || (section === 'town' && a === 'channels')) view = <ChannelList />
  else if (section === 'town') view = <TownSquare channel={a} />
  else if (isItemLink(route)) view = <ItemLink key={route.join('/')} r={route} />
  else if (section === 'dm' && a === 'unlock') view = <ShowHowScreen />
  else if (section === 'dm' && a === 'requests') view = <RequestsScreen />
  else if (section === 'dm' && a && b === 'lock') view = <EncryptionScreen conv={a} />
  else if (section === 'dm' && a && b === 'u' && c && d === 'todos') { // its To-dos (todo-column/one-person): in the profile's place, ‹ back to it
    const col = <PersonTodosColumn key={c} id={c} backTo={'dm/' + encodeURIComponent(a) + '/u/' + c} />
    view = col
  }
  else if (section === 'dm' && a && b === 'u' && c) { // a profile opened from the conversation: a column right of it with room (openProfile)
    view = <ProfileView key={c + (d === 'in' ? e : '')} id={c} inGroup={d === 'in' ? e : undefined} pane={'dm/' + encodeURIComponent(a)} />
  }
  else if (section === 'dm' && a && b === 'todos') { // CH-103: the conversation's To-dos column (todo-column/*): right of it with room, else its own screen; /todos/<id>: one to-do in its place
    const col = <ConvTodosColumn key={a + (c ?? '')} conv={a} todo={c} />
    view = col
  }
  else if (section === 'dm' && a && b === 'expenses') view = c ? <ExpenseScreen key={a + c} place={{ conv: a }} id={c} /> : <ExpensesScreen key={a} place={{ conv: a }} />
  else if (section === 'dm' && a && b === 'settings') view = <ConvSettingsScreen key={a} conv={a} />
  else if (section === 'dm' && a && b === 'read') view = <ConvReadScreen conv={a} />
  else if (section === 'dm' && a && (b === 'photos' || b === 'files')) view = <ConvFilesScreen key={a + b} conv={a} kind={b} />
  else if (section === 'dm' && a) view = <MessageThread conv={a} />
  else if (section === 'dm') view = <MessagesList />
  else if (section === 'mentions') view = <MentionsScreen />
  else if (section === 'events' && a) view = <EventScreen activeThread={threadOf(next)} key={a + (b === 'app' && c ? '/' + c : '')} link={a} page={b === 'people' || b === 'photos' ? b : undefined} focus={b === 'm' && c ? c : undefined} ticket={b === 't' ? c : undefined} app={b === 'app' && c && /^pod-apply-[a-z0-9-]{1,80}$/.test(c) ? c : undefined} />
  else if (section === 'events' || section === 'cal' && !a) view = <EventsScreen />
  else if (section === 'cal' && a) view = <EventScreen key={a} coord={a} />
  else if (section === 'me' && a === 'connections') view = <Connections session={session} />
  else if (section === 'me' && a === 'devices') view = <DevicesScreen />
  else if (section === 'me' && a === 'signin') view = <SignInMethods />
  else if (section === 'me' && a === 'privacy') view = <Privacy />
  else if (section === 'me' && a === 'mail' && mailClientsOn() && !isGuest(me()) && !agentOwner(me()) && !isAgent(me())) view = <MailClientScreen />
  else if (section === 'me' && a === 'branding' && THEME === 'belfry') view = <BrandingScreen />
  else if (section === 'me') view = <Me session={session} onSignOut={onSignOut} />
  else if (section === 'accounts' && a === 'apps' && remoteAppsOn() && !isGuest(me()) && !agentOwner(me())) view = <RemoteAppsScreen key={b ?? ''} id={b ? decodeURIComponent(b) : undefined} />
  else if (section === 'accounts') view = <AccountsScreen link={a === 'link'} />
  else if (section === 'about' && a === 'diagnostics') view = <Diagnostics />
  else if (section === 'about') view = <AboutBelfry />
  else if (section === 'settings' && THEME === 'belfry') view = <SettingsScreen section={a} id={b} />
  else if (section === 'archived') view = <ArchivedScreen />
  else if (section === 'requests') view = <MembersDirectory key="requests" pending />
  else if (section === 'belfry') { // its list is a column; an event's steps and payload open right of it, on a click (Stage.tsx: the column framework)
    view = a ? <BelfryEventPane key={a} id={a} /> : <BelfryEventsScreen id={a ?? (next?.[0] === 'belfry' ? next[1] : undefined)} />
  }
  else if (section === 'request' && a) view = <RequestScreen key={a} route={(() => { try { return decodeURIComponent(a) } catch { return a } })()} />
  else if (section === 'members') view = <MembersDirectory />
  else if (section === 'admin') view = <Admin sub={a} id={b} />
  else if (section === 'search') view = <SearchView channel={a} />
  else if (section === 'note' && a && b) view = <NoteRoute key={a + '/' + b} who={a} d={b} /> // CH-93: a link without the channel
  else if (section === 'u' && a && b === 'prompt') view = <AgentPromptScreen key={a} id={a} />
  else if (section === 'u' && a && b === 'edit') view = <AgentEditScreen key={a} id={a} />
  else if (section === 'u' && a && b === 'description') view = <AgentDescriptionScreen key={a} id={a} />
  else if (section === 'u' && a && b === 'instructions') view = <AgentInstructionsScreen key={a} id={a} />
  else if (section === 'u' && a && b === 'todos') view = <PersonTodosColumn key={a} id={a} backTo={'u/' + a} />
  else if (section === 'u') view = <ProfileView key={a + (b === 'in' ? c : '')} id={a} inGroup={b === 'in' ? c : undefined} />
  else if (chanState === 'deleted' && !eventOfGroup(chanId)) view = <DeletedGroup /> // whatever the link was to: its chat, page, a thread, a message
  else {
    const id = chanId
    const evOf = eventOfGroup(id) // an event's chat opens as the event
    if (b === 'u' && c && d === 'todos') { // a person's To-dos from their profile beside the channel
      const col = <PersonTodosColumn key={c} id={c} backTo={'c/' + encodeURIComponent(id) + '/u/' + c} />
      view = col
    } else if (b === 'u' && c) { // a profile opened from the channel: a column right of it with room (openProfile)
      view = <ProfileView key={c + (d === 'in' ? e : '')} id={c} inGroup={d === 'in' ? e : undefined} pane={'c/' + encodeURIComponent(id)} />
    } else if (b === 'expenses') view = <ExpensesScreen key={id} place={{ groupId: id }} /> // (an archived one's too: reading)
    else if (b === 'expense' && c) view = <ExpenseScreen key={c} place={{ groupId: id }} id={c} />
    else if (group(id)?.archived && b && ARCHIVED_READS.has(b)) view = <ChannelInfo key={b} id={id} initial={b === 'info' ? (c === 'members' ? 'members' : 'about') : INFO_PAGES[b] === 'tasks' ? 'about' : INFO_PAGES[b]} />
    else if (b === 'todo' && c) view = <TodoScreen key={c} groupId={id} taskId={c} />
    // CH-93: a note's reading view covers its channel (focus mode); ‹ goes back to it
    else if (b === 'note' && c && d) view = <NoteView key={c + '/' + d} groupId={id} who={c} d={d} />
    else if (group(id)?.archived && b && b !== 'm' && b !== 't' && b !== 'thread' && b !== 'group' && b !== 'read') view = <ChannelView id={id} /> // its to-dos, its events: the channel itself, read only
    else if (evOf && (!b || b === 'm')) view = <EventScreen key={id} coord={evOf.coord} focus={b === 'm' ? c : undefined} activeThread={threadOf(next)} />
    else view = b === 'group' ? <GroupPage key={id} id={id} />
      // the header's menu (ChannelMenu.tsx); old links to the channel's info land on its screens
      : (b === 'info' || b === 'about') && c !== 'members' ? <ChannelView id={id} menu />
      // the first open from a card: half pulled down (cards canvas; not linked from anywhere yet)
      : b === 'mid' ? <ChannelView id={id} mid />
      // a private group's lock (encrypted/group-who)
      : b === 'who' ? <GroupWho id={id} />
      : b === 'read' ? <ChannelReadScreen id={id} />
      : b === 'info' ? <ChannelPage key="members" id={id} page="members" />
      : b && OLD_PAGES[b] ? <ChannelPage key={OLD_PAGES[b]} id={id} page={OLD_PAGES[b]} />
      : b === 'unverified' && c ? <UnverifiedRoute key={c} groupId={id} id={c} />
      : b && CHANNEL_PAGES.has(b) ? <ChannelPage key={b} id={id} page={b} />
      : b === 'events' ? <EventsScreen channel={id} /> : b === 'thread' && c ? <ThreadView key={c} groupId={id} rootId={messageIdFor(c)} pane={wide} replying={d === 'reply'} focus={d === 'm' && e ? messageIdFor(e) : undefined} />
      : <ChannelView id={id} topic={b === 't' ? c : undefined} focus={b === 'm' && c && !replyRoot(id, messageIdFor(c)) ? c : undefined} activeThread={threadOf(next)} />
  }
  return <>{view}</>
}

/** Me → Privacy (canvas v110 messages/typing-setting): this browser's own settings. */
function Privacy() {
  useVersion()
  const [on, setOn] = useState(showMyTyping())
  return (
    <div className="screen privacy">
      <Topbar onBack={() => back('me')} title="Privacy" />
      <div className="scroll" style={{ padding: 16 }}>
        {/* docs/receipts.md §5 (PRIV-37): kept on all my devices (a guest: this browser only) */}
        <SwitchRow title="Read receipts" style={{ width: '100%' }} checked={readReceipts()} onChange={(v) => void setReadReceipts(v)} />
        <p className="hint">{readReceipts()
          ? 'People see when you have read their messages, and your e-mails tell you when they were opened. You see the same for your own messages.'
          : 'Nobody sees when you have read their messages, and you don’t see when yours were read: your messages stop at two grey ticks.'} This applies on all your devices.</p>
        <h3 className="privacy-sec">This browser</h3>
        <SwitchRow title="Show others when I'm typing" style={{ width: '100%' }} checked={on} onChange={(v) => { setShowMyTyping(v); setOn(v) }} />
        <p className="hint">When this is off, this browser doesn't tell anyone you're typing. You still see when others are.</p>
        {outsideHere() && <OutsidePrivacy />}
      </div>
    </div>
  )
}

/** Admins: show the raw Nostr events (a channel's Log links to them). */
function DevModeRow() {
  const [on, setOn] = useState(devMode())
  return <SwitchRow title="Developer mode" sub="A channel's Log links each item to its Nostr event" style={{ width: '100%' }} checked={on} onChange={(v) => { setDevMode(v); setOn(v) }} />
}

function lastChannel() {
  const m = /#\/c\/([^/]+)/.exec(sessionStorage.getItem('osv-last-channel') ?? '')
  const id = m ? decodeURIComponent(m[1]) : undefined
  // the app opens where you were, unless that was deleted or archived since
  return id && (deletedGroup(id) || group(id)?.archived) ? undefined : id
}
addEventListener('hashchange', () => {
  if (location.hash.startsWith('#/c/')) try { sessionStorage.setItem('osv-last-channel', location.hash) } catch { /* ignore */ }
})

function Me({ session, onSignOut }: { session: Session; onSignOut: () => void | Promise<void> }) {
  // canvas v117: this browser is the only device for sealed conversations: asked first
  const [onlyAsk, setOnlyAsk] = useState<'sign out' | 'forget' | null>(null)
  const m = session.membership
  const g = myGrant()
  const waiting = isAdmin() ? accessState().pending.length : 0
  const p = profiles().get(me())
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState('')
  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={() => back('c')}>‹</button>
        <h1>Settings</h1>
      </div>
      <div className="scroll pad">
        <div className="card row" style={{ gap: 12 }}>
          <label className="avatar-edit" aria-label="Change your picture">
            <MyFace size={56} />
            <span className="avatar-badge" aria-hidden="true">{avatarBusy ? '…' : '✎'}</span>
            <input type="file" accept="image/*" hidden disabled={avatarBusy} onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              setAvatarBusy(true); setAvatarError('')
              try { await setAvatar(f) } catch (x) { setAvatarError(plainError(x)) } finally { setAvatarBusy(false) }
            }} />
          </label>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 650 }}>{p?.name ?? session.email ?? (THEME === 'belfry' ? 'Member' : 'Villager')}</div>
            <div className="hint" style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{m.nip05 ?? p?.nip05 ?? ''}</div>
            {avatarError && <div className="error" style={{ margin: '4px 0 0' }}>{avatarError}</div>}
          </div>
          <button className="btn small ghost" onClick={() => openProfile(me())}>Your profile</button>
        </div>
        <button className="card row" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => go('accounts')}>
          <div>
            <div style={{ fontWeight: 600 }}>Accounts</div>
            <div className="hint" style={{ fontSize: 14 }}>Switch, add one, other belfries, this app</div>
          </div>
          <span className="hint" aria-hidden="true">›</span>
        </button>
        {THEME !== 'belfry' && (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <div className="hint">{g ? 'Access' : 'Pass'}</div>
              <div style={{ fontWeight: 600 }}>
                {g ? `${g.role}${g.until ? ' · until ' + new Date(g.until * 1000).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''}` : m.pass ?? NAME}
              </div>
            </div>
            <span className="badge lime">{status.access === 'ok' || m.status === 'active' ? 'Active' : 'Checking…'}</span>
          </div>
          {!g && <a className="btn ghost" style={{ marginTop: 12, textDecoration: 'none' }} href={`${BELFRY.pass}/me`} target="_blank" rel="noreferrer">Show my pass at the door</a>}
        </div>
        )}
        {isAdmin() && (
          <button className="card row" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => go('admin')}>
            <div>
              <div style={{ fontWeight: 600 }}>Admin</div>
              <div className="hint" style={{ fontSize: 14 }}>Requests, members and invite codes</div>
            </div>
            {waiting > 0 && <span className="badge orange">{waiting} waiting</span>}
          </button>
        )}
        {THEME === 'belfry' && isBelfryAdmin(me()) && (
          <button className="card row" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => go('settings')}>
            <div>
              <div style={{ fontWeight: 600 }}>Settings of the belfry</div>
              <div className="hint" style={{ fontSize: 14 }}>Branding, roles, members, e-mail and more</div>
            </div>
            <span className="hint" aria-hidden="true">›</span>
          </button>
        )}
        {(isAdmin() || (THEME === 'belfry' && isBelfryAdmin(me()))) && <DevModeRow />}
        {!guestInfo() && <button className="card row" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => go('me/signin')}>
          <div>
            <div style={{ fontWeight: 600 }}>Sign-in methods</div>
            <div className="hint" style={{ fontSize: 14 }}>E-mail code and passkeys</div>
          </div>
          <span className="hint" aria-hidden="true">›</span>
        </button>}
        {/* canvas v88: always (every member has a list of where they're signed in) */}
        {<button className="card row me-devices" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => go('me/devices')}>
          <div>
            <div style={{ fontWeight: 600 }}>Devices</div>
            <div className="hint" style={{ fontSize: 14 }}>Where you’re signed in</div>
          </div>
          <span className="hint" aria-hidden="true">›</span>
        </button>}
        {/* board home/mail-client-account: members only, where the belfry offers mail clients (belfry.json "imap") */}
        {mailClientsOn() && !guestInfo() && !isGuest(me()) && !agentOwner(me()) && !isAgent(me()) && <button className="card row me-mail" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => go('me/mail')}>
          <div>
            <div style={{ fontWeight: 600 }}>Mail client</div>
            <div className="hint" style={{ fontSize: 14 }}>Thunderbird, Apple Mail, Outlook…</div>
          </div>
          <span className="hint" aria-hidden="true">›</span>
        </button>}
        <button className="card row" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => go('me/privacy')}>
          <div>
            <div style={{ fontWeight: 600 }}>Privacy</div>
            <div className="hint" style={{ fontSize: 14 }}>What this browser tells others</div>
          </div>
          <span className="hint" aria-hidden="true">›</span>
        </button>
        <button className="card row" style={{ width: '100%', textAlign: 'left', justifyContent: 'space-between' }} onClick={() => go('me/connections')}>
          <div>
            <div style={{ fontWeight: 600 }}>Connections</div>
            <div className="hint" style={{ fontSize: 14 }}>Your key and the apps signed in as you</div>
          </div>
          <span className="hint" aria-hidden="true">›</span>
        </button>
        {/* UI-114: what this device sent, and what was refused */}
        <BelfryRow />
        <button className="link sign-out" onClick={() => (onlyDevice() ? setOnlyAsk('sign out') : void onSignOut())}>Sign out{accounts().filter((a) => a.pubkey).length > 1 ? ' of this account' : ''}</button>
        <Btn className="link sign-out forget-device" onClick={async () => {
          if (onlyDevice()) { setOnlyAsk('forget'); return }
          if (!confirm('Sign out of every account on this browser and forget them all?')) return
          await forgetDeviceNow(session)
        }}>Forget this device</Btn>
        {onlyAsk && <OnlyDeviceAlert verb={onlyAsk} onClose={() => setOnlyAsk(null)} onGo={async () => { if (onlyAsk === 'forget') await forgetDeviceNow(session); else await onSignOut() }} />}
      </div>
    </div>
  )
}

/** Forget this device: every account's session ends in the signer, each signed with its own key,
 *  then everything goes (the letterbox keys too). */
async function forgetDeviceNow(session: Session) {
  const all = await Promise.all(allAccounts().map(async (a) => a.id === activeId() ? session : await readOf<Session>(a, 'session')))
  await forgetEverything(async () => { let ok = true; for (const s of all) if (s && !(await revokeWith(s))) ok = false; return ok })
  if (session.backend === 'belfry' && !navigator.onLine) logoutLater()
  location.hash = ''
  location.reload()
}
