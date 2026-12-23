// UI-110 (Xavier, 23 Dec: "The list of groups should look like the list of threads"): one row for both lists, Messages
// and Groups: the face (or the group's shape or picture), the name (bold when something is unread, a lock when it is
// private), the last message on up to two lines, then its time over the number unread. No card, no third line.
import { type ReactNode } from 'react'
import { go, isOpen, listWhen } from './common'
import { LockIcon } from './icons'

export function ListRow({ path, under, face, name, lock, line, at, unread }: {
  path: string; /** the address whose screens select it, when it isn't PATH */ under?: string
  face: ReactNode; name: ReactNode; lock?: boolean; line?: ReactNode; at?: number; unread: number
}) {
  const sel = isOpen(under ?? path)
  return (
    <button type="button" className={'chan dm-row list-row' + (unread ? ' unread' : '') + (sel ? ' sel' : '')} aria-current={sel ? 'page' : undefined} onClick={() => go(path)}>
      <span className="lr-face">{face}</span>
      <span className="t">
        <b><span className="lr-name">{name}</span>{lock && <span className="lr-lock" role="img" aria-label="Private"><LockIcon /></span>}</b>
        {line}
      </span>
      <span className="dm-meta">
        {at !== undefined && <time>{listWhen(at)}</time>}
        {unread > 0 && <span className="badge lime unread-n">{unread > 99 ? '99+' : unread}</span>}
      </span>
    </button>
  )
}
