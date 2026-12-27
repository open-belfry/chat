// Links to one thing inside a screen (CH-135): a message of a private conversation, a to-do there, a comment on a to-do. The address says
// what, by the inner ids every participant has; never the conversation's own address (it names the other people by their keys). Opened, it
// becomes the address of the screen that has it, and the thing itself is brought into view and flashes once.
import { useEffect, useState } from 'react'
import { dmFind, dmsReady } from '../core/dm'
import { ownOrigin, ownPath } from '../config'
import { replaceHash } from '../core/nav'
import { useVersion } from '../core/store'
import { back } from './common'

const HEX = /^[0-9a-f]{64}$/
const at = (hash: string) => `${ownOrigin()}${ownPath()}#/${hash}`
const enc = encodeURIComponent
export const dmMessageLink = (rid: string) => at('dm/m/' + rid)
export const dmTodoLink = (id: string, comment?: string) => at('dm/todo/' + id + (comment ? '/c/' + comment : ''))
/** the same for an expense (docs/expenses.md §2) */
export const dmExpenseLink = (id: string, comment?: string) => at('dm/expense/' + id + (comment ? '/c/' + comment : ''))
export const expenseLink = (groupId: string, id: string, comment?: string) => at(`c/${enc(groupId)}/expense/${enc(id)}` + (comment ? '/c/' + comment : ''))
export const todoLink = (groupId: string, id: string, comment?: string) => at(`c/${enc(groupId)}/todo/${enc(id)}` + (comment ? '/c/' + comment : ''))

let run = 0
/** Brings ITEM (data-item, one of its ids) into view and flashes it, as soon as it is drawn; a list that still moves is followed for a moment. */
export function showItem(item: string) {
  const mine = ++run, until = performance.now() + 10_000
  let found = 0
  const look = () => {
    if (mine !== run || performance.now() > until) return
    const el = [...document.querySelectorAll<HTMLElement>(`[data-item~="${CSS.escape(item)}"]`)].find((e) => e.offsetParent && !e.closest('[inert]'))
    if (el) {
      el.scrollIntoView({ block: 'center' })
      if (!found) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2300) }
      if (++found >= 4) return
    }
    setTimeout(look, 200)
  }
  look()
}

/** Is R (an address's parts) one of these links? */
export const isItemLink = (r: string[]) => (r[0] === 'dm' && (r[1] === 'm' || r[1] === 'todo' || r[1] === 'expense') && HEX.test(r[2] ?? '')) || (r[0] === 'c' && (r[2] === 'todo' || r[2] === 'expense') && r[4] === 'c' && HEX.test(r[5] ?? ''))

export const NOT_HERE = 'This link opens only for the people in that conversation. If you are one of them, the message may not have reached this device yet.'
/** The screen such an address opens for a moment: it moves on to the thing, or says the one sentence (the same for everybody). */
export function ItemLink({ r }: { r: string[] }) {
  useVersion()
  const [waited, setWaited] = useState(false)
  useEffect(() => { const t = setTimeout(() => setWaited(true), 8000); return () => clearTimeout(t) }, [])
  const inTown = r[0] === 'c', found = inTown ? undefined : dmFind(r[2])
  const comment = inTown ? r[5] : r[1] !== 'm' && r[3] === 'c' && HEX.test(r[4] ?? '') ? r[4] : undefined
  const to = inTown ? r.slice(0, 4).map((x) => enc(x)).join('/')
    : !found || r[1] !== (found.todo ? 'todo' : found.expense ? 'expense' : 'm') ? undefined
    : 'dm/' + enc(found.conv) + (found.expense ? '/expenses/' + r[2] : found.todo && !found.notes ? '/todos/' + r[2] : '')
  useEffect(() => { if (to) { replaceHash('#/' + to); showItem(comment ?? (inTown ? '' : r[2])) } }, [to]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="screen">
      <div className="topbar"><button className="icon-btn" aria-label="Back" onClick={() => back('dm')}>‹</button><h1>Messages</h1></div>
      {!to && (dmsReady() || waited ? <div className="empty item-link-off">{NOT_HERE}</div> : <div className="empty" role="status"><span className="spinner" aria-hidden="true" /></div>)}
    </div>
  )
}
