// CH-133 for events (boards events/ev133-*, 23 Dec): the event's bar brings down the shared menu (DropMenu); what the
// old pulled-down header held is the top of the scroll (EventView's facts); on the day, a quiet green line once that
// top is out of view. Here: the menu, the line, and the small words the facts use.
import { peopleOnly } from './readline'
import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { MenuRow } from './DropMenu'
import { leftByMenu } from './ChannelHeader'
import { menuCounts } from './ChannelMenu'
import { NotifySheet, useNotifyRow } from './Follow'
import { Markdown } from './markdown'
import { go, Sheet } from './common'
import { eventEnd, eventLinkOf, eventStart } from '../core/events'
import { group, type CalEvent } from '../core/model'
import { isGuest } from '../core/invite'
import { me } from '../core/sync'
import { reading } from '../core/guestmode'
import { TagIcon, BellIcon, CalendarIcon, CheckCircleIcon, ChevronRightIcon, CloseIcon, FolderIcon, ImageIcon, PencilIcon, PeopleIcon, PersonMinusIcon, ScanIcon, SearchIcon, ShareIcon, TicketIcon, TodoIcon, TrashIcon } from './icons'

const DAY = 864e5
const day0 = (t: number) => new Date(t).setHours(0, 0, 0, 0)
/** Under the date: "in 3 days", "Today", "On now", "2 weeks ago". */
export function whenWords(e: CalEvent, now: number): string {
  const s = eventStart(e), end = eventEnd(e)
  if (now >= s && now < end) return 'On now'
  const d = Math.round((day0(s) - day0(now)) / DAY), n = Math.abs(d)
  if (d === 0) return now < s ? 'Today' : 'Earlier today'
  if (d === 1) return 'Tomorrow'
  if (d === -1) return 'Yesterday'
  const w = n < 14 ? `${n} days` : n < 60 ? `${Math.round(n / 7)} weeks` : `${Math.round(n / 30)} months`
  return d > 0 ? `in ${w}` : `${w} ago`
}
const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** ev133-going-on, -host-on: while it is on and TOP (the facts) has scrolled away: until when, and the one thing to do. */
export function OnNowLine({ e, now, top, onTicket, onCheckIn }: { e: CalEvent; now: number; top: RefObject<HTMLElement>; onTicket?: () => void; onCheckIn?: () => void }) {
  const on = now >= eventStart(e) && now < eventEnd(e) && e.status !== 'cancelled'
  const [away, setAway] = useState(false)
  useEffect(() => {
    const el = top.current
    if (!on || !el || typeof IntersectionObserver !== 'function') { setAway(false); return }
    const io = new IntersectionObserver((x) => setAway(!x[x.length - 1].isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [on, e.d, top])
  if (!on || !away) return null
  const act = onCheckIn ?? onTicket
  return (
    <div className="ev-onnow" role="status">
      <span className="dot" aria-hidden="true" /><b>On now{e.allDay ? '' : `, until ${hm(eventEnd(e))}`}</b>
      {act && <button type="button" onClick={act}>{onCheckIn ? <><ScanIcon /> Check people in</> : <><TicketIcon /> Show my ticket</>}</button>}
    </div>
  )
}

export type EventAct = 'edit' | 'qr' | 'cancel' | 'delete' | 'checkin' | 'myanswer' | 'leave' | 'reopen' | 'codes'
/** ev133-host-menu: the description and who reads the chat; Search, To-dos, Photos, Files, Guests, Notifications, Share;
 *  a host's Edit event and Check people in; someone going: Change my answer, Leave the event. A row with nothing
 *  behind it isn't shown. A host's Cancel / Reopen / Delete stay, last. */
export function EventMenu({ e, inside, host, mayCheck, answered, going, guests, asking, open, onPick }: {
  e: CalEvent; inside: boolean; host: boolean; mayCheck: boolean; answered: boolean; going: boolean; guests: number; asking: number
  open: (a: EventAct) => void; onPick: () => void
}) {
  const [sheet, setSheet] = useState<'' | 'notify' | 'who'>('')
  const notify = useNotifyRow(e.groupId)
  const g = group(e.groupId)
  const c = menuCounts(e.groupId)
  const here = 'events/' + encodeURIComponent(eventLinkOf(e)), chan = 'c/' + encodeURIComponent(e.groupId)
  const page = (path: string) => { leftByMenu(e.groupId, here); onPick(); go(path) }
  const act = (a: EventAct) => { onPick(); open(a) }
  const Row = (r: { k: string; icon: ReactNode; label: string; value?: ReactNode; chev?: boolean; danger?: boolean; on: () => void }) => <MenuRow className={'cmenu-row row-' + r.k} icon={r.icon} label={r.label} value={r.value} chev={r.chev} danger={r.danger} onClick={r.on} />
  const closed = !!g?.closed, own = peopleOnly(g) // closed: who writes; every member still reads it (belfry, 25 Dec)
  return (
    <div className="cmenu ev-menu">
      <div className="drop-top">
        {e.description && <Markdown className="drop-about" text={e.description} />}
        {g && <button type="button" className="drop-who" onClick={() => setSheet('who')}><span className="w"><span>{own ? 'Only the people going read this chat' : 'Members can read this chat'}</span></span><ChevronRightIcon /></button>}
      </div>
      {inside && <Row k="search" icon={<SearchIcon />} label="Search" chev on={() => { onPick(); go(`search/${encodeURIComponent(e.groupId)}`) }} />}
      {inside && c.f.todos.length > 0 && <Row k="todos" icon={<TodoIcon />} label="To-dos" value={c.f.todos.length} chev on={() => page(chan + '/todos')} />}
      {inside && <Row k="photos" icon={<ImageIcon />} label="Photos" value={c.photos || undefined} chev on={() => page(here + '/photos')} />}
      {inside && c.files > 0 && <Row k="files" icon={<FolderIcon />} label="Files" value={c.files} chev on={() => page(chan + '/files')} />}
      {inside && <Row k="guests" icon={<PeopleIcon />} label={e.meeting ? 'People' : 'Guests'} value={asking ? `${asking} asking` : guests || undefined} chev on={() => page(here + '/people')} />}
      {inside && !reading() && !isGuest(me()) && <Row k="notifications" icon={<BellIcon on={notify.value === 'Everything'} />} label="Notifications" value={notify.value} chev on={() => setSheet('notify')} />}
      <Row k="share" icon={<ShareIcon />} label="Share" on={() => act('qr')} />
      {host && e.isNew && <Row k="edit" icon={<PencilIcon />} label="Edit event" chev on={() => act('edit')} />}
      {host && e.isNew && !e.meeting && <Row k="codes" icon={<TagIcon />} label="Discount codes" chev on={() => act('codes')} />}
      {mayCheck && <Row k="checkin" icon={<ScanIcon />} label="Check people in" chev on={() => act('checkin')} />}
      {answered && <Row k="answer" icon={<CheckCircleIcon />} label="Change my answer" chev on={() => act('myanswer')} />}
      {going && !host && <Row k="leave" danger icon={<PersonMinusIcon />} label="Leave the event…" on={() => act('leave')} />}
      {host && e.isNew && (e.status === 'cancelled' ? <Row k="reopen" icon={<CalendarIcon />} label="Reopen the event" on={() => act('reopen')} /> : <Row k="cancel" danger icon={<CloseIcon />} label="Cancel the event…" on={() => act('cancel')} />)}
      {host && e.isNew && e.creator === me() && <Row k="delete" danger icon={<TrashIcon />} label="Delete the event…" on={() => act('delete')} />}
      {sheet === 'notify' && <NotifySheet channel={e.groupId} onClose={() => setSheet('')} />}
      {sheet === 'who' && <Sheet title="Who can read this chat" onClose={() => setSheet('')}>
        <div className="pull-vis"><p>{own ? 'The people going and the hosts read and write here. Nobody else sees it.' : closed ? 'Every member can read it. Only the people going and the hosts write here.' : 'Every member can read it. The people going and the hosts write here.'}</p></div>
      </Sheet>}
    </div>
  )
}
