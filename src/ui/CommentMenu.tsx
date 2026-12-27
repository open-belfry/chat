// A comment on a to-do, reacted to and linked like any message (CH-134, CH-135): the chips and the add button under it, ⋯ (also a hold or a
// right-click) with the emojis, Copy text and Copy link. The same in a channel's to-do and a private conversation's.
import { useRef, useState, type ReactNode } from 'react'
import { react } from '../core/actions'
import { dmReactions, reactDm, type Conv } from '../core/dm'
import { reactions, type Task } from '../core/model'
import { CopyIcon, LinkIcon, MoreIcon } from './icons'
import { dmExpenseLink, dmTodoLink, expenseLink, todoLink } from './links'
import { EmojiSheet, ReactionChips, type Chip } from './Reactions'

/** Copy text · Copy link, in a message's menu. */
export function CopyItems({ text, link, onDone }: { text?: string; link: string; onDone: () => void }) {
  const [said, setSaid] = useState('')
  const copy = async (k: string, t: string) => { try { await navigator.clipboard.writeText(t); setSaid(k); setTimeout(onDone, 600) } catch { setSaid('') } }
  return (
    <div className="act-group">
      {text && <button className="act" onClick={() => void copy('text', text)}><CopyIcon /><span>{said === 'text' ? 'Copied' : 'Copy text'}</span></button>}
      <button className="act" onClick={() => void copy('link', link)}><LinkIcon /><span>{said === 'link' ? 'Copied' : 'Copy link'}</span></button>
    </div>
  )
}

type Place = { groupId: string } | { conv: Conv }
/** C of the to-do TODO in PLACE. OFF: read only here. CHILDREN gets the ⋯ button; the rest goes under. */
export function CommentShell({ c, todo, expense = false, place, off = false, className, children }: { /** TODO is an expense's id */ expense?: boolean; c: Task['comments'][number]; todo: string; place: Place; off?: boolean; className: string; children: (more: ReactNode) => ReactNode }) {
  const [menu, setMenu] = useState<'' | 'menu' | 'emoji'>('')
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clear = () => { if (t.current) clearTimeout(t.current); t.current = null }
  const id = c.ev?.id
  if (!id) return <div className={className}>{children(null)}</div>
  const waits = !!c.ev!.pending
  const rx = 'conv' in place ? dmReactions(id).map((r) => ({ emoji: r.emoji, who: r.who, mine: r.mine })) : (reactions(place.groupId).get(id) ?? []).map((r) => ({ emoji: r.emoji, who: r.at, mine: r.mine }))
  const toggle = (emoji: string) => {
    if (off || waits) return
    if ('conv' in place) void reactDm({ rid: id, conv: place.conv, from: c.author, kind: 2103 }, emoji, dmReactions(id).find((r) => r.emoji === emoji)?.mine)
    else void react(place.groupId, { id, pubkey: c.author, kind: 2103 }, emoji, reactions(place.groupId).get(id)?.find((r) => r.emoji === emoji)?.mine)
  }
  const chips: Chip[] = rx.map((r) => ({ emoji: r.emoji, who: r.who, mine: !!r.mine }))
  const link = 'conv' in place ? (expense ? dmExpenseLink : dmTodoLink)(todo, id) : (expense ? expenseLink : todoLink)(place.groupId, todo, id)
  return (
    <div className={className} data-item={id}
      onPointerDown={(e) => { if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('a, button')) return; clear(); t.current = setTimeout(() => setMenu('menu'), 500) }}
      onPointerUp={clear} onPointerCancel={clear} onPointerLeave={clear} onPointerMove={(e) => { if (Math.abs(e.movementY) > 4) clear() }}
      onContextMenu={(e) => { if ((e.target as HTMLElement).closest('a')) return; e.preventDefault(); clear(); setMenu('menu') }}>
      {/* read only (moved away, or not my group): no button; a hold or a right-click still has Copy link */}
      {children(off ? null : <button type="button" className="cm-more" aria-label="More" title="More" onClick={() => setMenu('menu')}><MoreIcon /></button>)}
      <ReactionChips chips={chips} disabled={off || waits} onToggle={toggle} onAdd={off || waits ? undefined : () => setMenu('emoji')} />
      {menu && <EmojiSheet title={menu === 'menu' ? 'Comment' : undefined} emojis={!off && !waits} onClose={() => setMenu('')} isOn={(e) => chips.some((r) => r.emoji === e && r.mine)} onPick={toggle}>
        {menu === 'menu' && <CopyItems text={c.text} link={link} onDone={() => setMenu('')} />}
      </EmojiSheet>}
    </div>
  )
}
