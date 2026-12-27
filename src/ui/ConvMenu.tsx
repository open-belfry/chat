// CH-133 (23 Dec): what comes down from a conversation's bar and from Notes to myself (DropMenu, the
// open to-do's menu). Only what works today (belfry, 23 Dec: "no row that leads nowhere"): a quiet
// line who can read it › (what the lock by the name opened: the end-to-end sketch and Encryption, or
// Through your belfry for an agent the belfry runs), To-dos, and in a one-to-one the person's
// profile; Photos and Files when there are any (Xavier, 25 Dec). Search, Pinned and notifications for conversations wait for Xavier (ch133-*-more).
import { isNotes, peers, personalTodoRumors, type Conv } from '../core/dm'
import { personalTasks } from '../core/model'
import { isSealed } from '../core/sealed'
import { Avatar, go } from './common'
import { MenuRow } from './DropMenu'
import { dmTasks } from './DmTodos'
import { offersSwitch } from '../core/expensebook'
import { ExpenseMenuRow } from './ExpenseBits'
import { FolderIcon, GearIcon, ImageIcon, PeopleIcon, TodoIcon } from './icons'
import { convMedia } from './ConvFiles'
import { firstName } from './firstname'
import { openProfile } from './Profile'
import { convLock, READ_BELFRY, readByConv } from './readline'
import { ReadLock } from './Sealed'

export function ConvMenu({ conv, onPick }: { conv: Conv; onPick: () => void }) {
  const notes = isNotes(conv)
  const ps = peers(conv)
  const { kind } = convLock(conv), agent = kind === 'agent'
  const sealed = isSealed(conv)
  const who = agent ? READ_BELFRY : sealed ? readByConv(conv) : ''
  const open = notes ? personalTasks(personalTodoRumors()).filter((t) => !t.done).length : dmTasks(conv).filter((t) => !t.done).length
  const enc = encodeURIComponent(conv)
  const first = ps.length === 1 ? firstName(ps[0], true) : '', media = convMedia(conv)
  return (
    <div className="cmenu conv-menu">
      {who && <MenuRow className="cmenu-row row-who" icon={kind === 'unknown' ? <PeopleIcon /> : <ReadLock kind={kind} size={20} />} label={who} chev onClick={() => { onPick(); go('dm/' + enc + '/read') }} />}
      {/* Notes to myself: my own to-dos are in To-dos (Mine); a conversation: its To-dos column */}
      <MenuRow className="cmenu-row row-todos" icon={<TodoIcon />} label="To-dos" value={open || undefined} chev onClick={() => { onPick(); go(notes ? 'todos' : 'dm/' + enc + '/todos') }} />
      {!notes && <ExpenseMenuRow place={{ conv }} onPick={onPick} />}
      {media.photos.length > 0 && <MenuRow className="cmenu-row row-photos" icon={<ImageIcon />} label="Photos" value={media.photos.length} chev onClick={() => { onPick(); go('dm/' + enc + '/photos') }} />}
      {media.files.length > 0 && <MenuRow className="cmenu-row row-files" icon={<FolderIcon />} label="Files" value={media.files.length} chev onClick={() => { onPick(); go('dm/' + enc + '/files') }} />}
      {ps.length === 1 && !notes && <MenuRow className="cmenu-row row-profile" icon={<Avatar pubkey={ps[0]} size={22} />} label={`${first}’s profile`} chev onClick={() => { onPick(); openProfile(ps[0]) }} />}
      {/* (its Settings holds only the expenses' switch so far) */}
      {!notes && ps.length > 0 && offersSwitch({ conv }) && <MenuRow className="cmenu-row row-settings" icon={<GearIcon />} label="Settings" chev onClick={() => { onPick(); go('dm/' + enc + '/settings') }} />}
    </div>
  )
}
