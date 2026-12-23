// CH-133 (23 Dec): what comes down from a conversation's bar and from Notes to myself (DropMenu, the
// open to-do's menu). Only what works today (belfry, 23 Dec: "no row that leads nowhere"): a quiet
// line who can read it › (what the lock by the name opened: the end-to-end sketch and Encryption, or
// Through your belfry for an agent the belfry runs), To-dos, and in a one-to-one the person's
// profile. Search, Files, Pinned and notifications for conversations wait for Xavier (ch133-*-more).
import { useState } from 'react'
import { isNotes, peers, personalTodoRumors, type Conv } from '../core/dm'
import { displayName, personalTasks, realName } from '../core/model'
import { isSealed } from '../core/sealed'
import { runByBelfry } from '../core/access'
import { Avatar, go } from './common'
import { MenuRow } from './DropMenu'
import { dmTasks } from './DmTodos'
import { ChevronRightIcon, LockIcon, TodoIcon } from './icons'
import { LockPathSheet } from './LockPath'
import { openProfile } from './Profile'
import { READ_BELFRY, readByConv } from './readline'
import { DoubleLock } from './Sealed'
import { BelfryLock } from './Outside'

export function ConvMenu({ conv, onPick }: { conv: Conv; onPick: () => void }) {
  const [sheet, setSheet] = useState(false)
  const notes = isNotes(conv)
  const ps = peers(conv)
  const agent = ps.length === 1 && runByBelfry(ps[0])
  const sealed = isSealed(conv)
  const who = agent ? READ_BELFRY : sealed ? readByConv(conv) : ''
  const open = notes ? personalTasks(personalTodoRumors()).filter((t) => !t.done).length : dmTasks(conv).filter((t) => !t.done).length
  const enc = encodeURIComponent(conv)
  const first = ps.length === 1 ? (realName(ps[0]) || displayName(ps[0])).split(' ')[0] : ''
  return (
    <div className="cmenu conv-menu">
      {who && <div className="drop-top">
        <button type="button" className="drop-who" onClick={() => setSheet(true)}>
          <span className="w">{agent ? <BelfryLock size={13} /> : sealed ? <DoubleLock size={13} /> : <LockIcon />}<span>{who}</span></span><ChevronRightIcon />
        </button>
      </div>}
      {/* Notes to myself: my own to-dos are in To-dos (Mine); a conversation: its To-dos column */}
      <MenuRow className="cmenu-row row-todos" icon={<TodoIcon />} label="To-dos" value={open || undefined} chev onClick={() => { onPick(); go(notes ? 'todos' : 'dm/' + enc + '/todos') }} />
      {ps.length === 1 && !notes && <MenuRow className="cmenu-row row-profile" icon={<Avatar pubkey={ps[0]} size={22} />} label={`${first}’s profile`} chev onClick={() => { onPick(); openProfile(ps[0]) }} />}
      {sheet && (agent ? <LockPathSheet kind="agent" onClose={() => setSheet(false)} />
        : <LockPathSheet kind="e2e" who={readByConv(conv)} onClose={() => setSheet(false)} onWho={() => { setSheet(false); onPick(); go('dm/' + enc + '/lock') }} />)}
    </div>
  )
}
