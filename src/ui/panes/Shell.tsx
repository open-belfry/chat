// The app around the panes: the menu on the left of a wide screen (its icons alone when folded), a glass bar at the bottom of
// a phone. The same places in both; Groups has its own only on a wide screen (a phone finds them in Messages).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { BELFRY, NAME, THEME } from '../../config'
import { useBranding } from '../../core/branding'
import { isBelfryAdmin } from '../../core/people'
import { reading } from '../../core/guestmode'
import { requestCount } from '../../core/requests'
import { groups } from '../../core/model'
import { channelUnread } from '../../core/unread'
import { unreadTotal } from '../../core/dm'
import { useVersion } from '../../core/store'
import { me } from '../../core/sync'
import type { Session } from '../../core/auth'
import { SideUser } from '../Chat'
import { goTab, useWide } from '../common'
import { useCommunityName } from '../community'
import { CalendarIcon, FoldLeftIcon, FoldRightIcon, GearIcon, GlobeIcon, HomeIcon, MessageIcon, PeopleIcon, PodShape, SearchIcon, TownIcon } from '../icons'
import { amGuest, groupsUnread, homeCount, invitedNew, isTownChannel, noteRecent, placesOn, useTyping } from '../Places'
import { Screen } from '../Screen'
import { useRail } from '../Stage'
import { go } from '../common'
import { goPlace, PaneStage } from './Panes'
import type { Route } from './routes'
import { HERE } from '../../core/scope'
import { FrameFeed, tellTyping, useMode } from '../../multi/frame'

type Item = { to: string; label: string; icon: ReactNode; n?: number; dot?: boolean; wideOnly?: boolean }
export const townUnread = () => groups().filter((g) => isTownChannel(g.id) && channelUnread(g.id) > 0).length
function items(): Item[] {
  const guest = amGuest()
  return [
    { to: 'home', label: 'Today', icon: <HomeIcon />, n: homeCount() },
    { to: 'calendar', label: 'Calendar', icon: <CalendarIcon />, dot: invitedNew() > 0 },
    ...(guest ? [] : [{ to: 'members', label: 'Contacts', icon: <PeopleIcon />, n: requestCount() }]),
    ...(guest ? [] : [{ to: 'dm', label: 'Messages', icon: <MessageIcon />, n: unreadTotal() },
      { to: 'groups', label: 'Groups', icon: <PodShape members={6} size={20} />, n: groupsUnread(), wideOnly: true }]),
    { to: 'town', label: 'Town', icon: <TownIcon />, dot: townUnread() > 0 },
  ]
}
const badge = (x: Item) => (x.n ? <i className="pm-n" aria-label={`${x.n} waiting`}>{x.n > 99 ? '99+' : x.n}</i> : x.dot ? <i className="pm-dot" aria-label="something new" /> : null)

export function Shell({ session, onSignOut, children }: { session: Session; onSignOut: () => void | Promise<void>; children?: ReactNode }) {
  useVersion()
  const wide = useWide()
  const [folded, setFolded] = useRail()
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [at, setAt] = useState<{ n: number; place: string }>({ n: 1, place: 'home' })
  const typing = useTyping()
  const community = useCommunityName(NAME), brand = useBranding()
  const places = placesOn() && !reading()
  const onDepth = useCallback((n: number, place: Route) => setAt((x) => (x.n === n && x.place === place[0] ? x : { n, place: place[0] })), [])
  useEffect(() => { const f = () => noteRecent(location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)); f(); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const render = useCallback((r: Route, next?: Route) => <Screen route={r} next={next} session={session} onSignOut={onSignOut} />, [session]) // eslint-disable-line react-hooks/exhaustive-deps
  const mode = useMode() // one of several in the app: the shell has the menu and the bar
  useEffect(() => { if (HERE) tellTyping(typing) }, [typing])
  const list = places ? items() : []
  const steward = THEME === 'belfry' && isBelfryAdmin(me())
  const root = !wide && at.n <= 1
  return (
    <div className={'pane-shell' + (wide && folded ? ' folded' : '') + (wide ? ' wide' : ' phone') + (root && places && !(HERE && mode !== 'whole') ? ' at-root' : '') + (typing ? ' typing' : '')}>
      {/* the menu is there before the panes: they come out from under it */}
      <nav ref={setMenu} className="pane-menu" aria-label="Places" hidden={!wide || !places || !!HERE}>
        <div className="pm-head">
          <button type="button" className="icon-btn" aria-label={folded ? 'Unfold the menu' : 'Fold the menu'} title={folded ? 'Unfold the menu' : 'Fold the menu'} aria-expanded={!folded} onClick={() => setFolded(!folded)}>{folded ? <FoldRightIcon /> : <FoldLeftIcon />}</button>
          {brand.logo && <img className="brand-logo" src={brand.logo} alt="" />}<b className="pm-name">{community}</b>
        </div>
        {list.map((x) => (
          <button key={x.to} type="button" className="pm-item" title={x.label} aria-current={at.place === x.to ? 'page' : undefined} onClick={() => goPlace([x.to])}>{x.icon}<span>{x.label}</span>{badge(x)}</button>
        ))}
        <button type="button" className="pm-item" title="Search" onClick={() => go('search')}><SearchIcon /><span>Search</span></button>
        {steward && <>
          <span className="pm-g">The belfry</span>
          <a className="pm-item" title="Website" href={`https://belfry.${BELFRY.domain}/website`} target="_blank" rel="noopener"><GlobeIcon /><span>Website</span></a>
          <button type="button" className="pm-item" title="Settings" onClick={() => go('settings')}><GearIcon /><span>Settings</span></button>
        </>}
        <div className="pm-fill" />
        <SideUser />
      </nav>
      {menu && <PaneStage render={render} menu={wide && places && !HERE ? menu : null} folded={folded} onDepth={onDepth} key={wide ? 'wide' : 'phone'} />}
      {HERE && <FrameFeed />}
      {!wide && places && !HERE && <TabBar items={list.filter((x) => !x.wideOnly)} at={at.place === 'groups' ? 'dm' : at.place} away={!root || typing} />}
      {children}
    </div>
  )
}

/** A phone's bar: glass over the list, a lens under the place on show. It sinks away once something opened over the place. */
function TabBar({ items: l, at, away }: { items: Item[]; at: string; away: boolean }) {
  const bar = useRef<HTMLElement>(null), lens = useRef<HTMLSpanElement>(null)
  useEffect(() => { if (bar.current) bar.current.inert = away }, [away])
  useLayoutEffect(() => {
    const put = () => { const b = bar.current?.querySelector<HTMLElement>('[aria-current]'), i = lens.current; if (!i) return; i.style.opacity = b ? '1' : '0'; if (b) { i.style.width = b.offsetWidth + 'px'; i.style.transform = `translate3d(${b.offsetLeft}px,0,0)` } }
    put()
    addEventListener('resize', put)
    return () => removeEventListener('resize', put)
  }, [at, l.length])
  return (
    <nav ref={bar} className={'pane-tabs' + (away ? ' away' : '')} aria-label="Places">
      <span ref={lens} className="pt-lens" aria-hidden="true" />
      {l.map((x) => <button key={x.to} type="button" aria-current={at === x.to ? 'page' : undefined} onClick={() => { if (at !== x.to) goTab(x.to) }}><span className="pt-i">{x.icon}{badge(x)}</span><span>{x.label}</span></button>)}
    </nav>
  )
}
