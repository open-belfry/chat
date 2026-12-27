// Expenses of one place (a channel, a group, a private conversation), the same words for all of them: what is there, who is in it, who may
// add, and sending (docs/expenses.md; the rules themselves are expenses.ts). Everything goes through the outbox: on this device at once.
import { agentOwner, expensesOffered, isAdmin, runsGroup } from './access'
import { isGuest } from './invite'
import { mentionTags, setGroupExpenses } from './actions'
import { EDIT_KIND, group, groupExpenses, profiles, type Group } from './model'
import { CheckFailed, groupRole } from './checkin'
import { reading } from './guestmode'
import { suggestions } from './meetings'
import { dmExpenses, dmRumorWaits, dmSettings, peers, sealTodoFiles, sendConvTodo, type Conv } from './dm'
import { enqueue, me, onOutbox, sendStep } from './sync'
import { all, dropOutbox, outboxItem } from './store'
import { AHEAD_MAX, balances, editAt, EXPENSE, EXPENSE_COMMENT, isMarked, mayAdd, mayBecome, mayChange, maySettle, SETTING_D, settingOf, versionTags, type Draft, type Expense, type Rumor, type Setting } from './expenses'

export type ExpPlace = { groupId: string } | { conv: Conv }
const inGroup = (p: ExpPlace): p is { groupId: string } => 'groupId' in p
const enc = encodeURIComponent
export const placeKey = (p: ExpPlace) => (inGroup(p) ? 'c:' + p.groupId : 'd:' + p.conv)
/** the place's own address, its Expenses, and one of them */
export const placePath = (p: ExpPlace) => (inGroup(p) ? 'c/' + enc(p.groupId) : 'dm/' + enc(p.conv))
export const listPath = (p: ExpPlace) => placePath(p) + '/expenses'
export const recordPath = (p: ExpPlace, id: string) => (inGroup(p) ? `c/${enc(p.groupId)}/expense/${enc(id)}` : `dm/${enc(p.conv)}/expenses/${enc(id)}`)

/** Every record, removed ones too. */
export const records = (p: ExpPlace): Expense[] => (inGroup(p) ? groupExpenses(p.groupId) : dmExpenses(p.conv).list)
export const counted = (p: ExpPlace) => records(p).filter((x) => !x.now.removed)
export const setting = (p: ExpPlace): Setting | null => (inGroup(p) ? group(p.groupId)?.expenses ?? null : dmExpenses(p.conv).setting)

// a record of a group has its own id only once it is out: a screen open on the one it had before finds it
const sentAs = new Map<string, string>()
onOutbox((item, ev) => { if (item.kind === EXPENSE && ev?.id) sentAs.set(item.localId, ev.id) }, () => {})
export const record = (p: ExpPlace, id: string) => { const l = records(p); return l.find((x) => x.id === id) ?? l.find((x) => x.id === sentAs.get(id)) }

// ---- who ---------------------------------------------------------------------------------------------
const openChannel = (g: Group) => !g.isPod && !g.closed && !g.isEvent && !g.isProposal
/** Somebody of this place: a conversation's people, a group's members; in an open channel every member of the belfry (§4). */
export function isHere(p: ExpPlace, k: string): boolean {
  if (!inGroup(p)) return k === me() || peers(p.conv).includes(k)
  const g = group(p.groupId)
  return !!g && (g.members.has(k) || (openChannel(g) && (k === me() ? !reading() : profiles().has(k) && !isGuest(k))))
}
const FACES = 12
/** The faces to tap: me, then who writes here most lately; `more`: there are others, the + finds them. */
export function facesHere(p: ExpPlace): { faces: string[]; more: boolean } {
  if (!inGroup(p)) return { faces: [me(), ...peers(p.conv)], more: false }
  const g = group(p.groupId)
  const l = [...new Set([me(), ...suggestions(p.groupId), ...(g?.members ?? [])])].filter((k) => isHere(p, k))
  return { faces: l.slice(0, FACES), more: l.length > FACES || (!!g && openChannel(g)) }
}
/** People of this place whose name matches Q (NAME: how somebody is called). Never anybody else (EXP-22). */
export function findHere(p: ExpPlace, q: string, name: (k: string) => string, limit = 6): string[] {
  const s = q.trim().toLowerCase(), g = inGroup(p) ? group(p.groupId) : undefined
  if (!s || !g) return []
  return [...new Set([...g.members, ...(openChannel(g) ? profiles().keys() : [])])].filter((k) => isHere(p, k) && name(k).toLowerCase().includes(s)).slice(0, limit)
}
const steward = (g: Group) => runsGroup(g) || (!(g.closed && !g.isEvent) && groupRole(g.id, me()) === 'admin')
/** I may add, change and remove here. An agent may what its person may, in a place it is in itself. */
export const mayAddHere = (p: ExpPlace): boolean => canWriteHere(p) && mayAdd(setting(p), stewardHere(p))
/** Not somebody only looking, in the place, and it isn't archived: whoever may do anything here at all. */
function canWriteHere(p: ExpPlace): boolean {
  if (reading()) return false
  if (!inGroup(p)) return true
  const g = group(p.groupId)
  return !!g && !g.archived && isHere(p, me())
}
/** I run this place, or the person whose agent I am does (a private conversation has no stewards: everybody of it may). */
function stewardHere(p: ExpPlace): boolean {
  if (!inGroup(p)) return true
  const g = group(p.groupId), owner = agentOwner(me())
  return !!g && (steward(g) || (!!owner && (g.admins.has(owner) || g.stewards.has(owner))))
}
/** One person as the keys that act for them: a key, and its person's when it is an agent's (§5, "One's own repayment"). */
const whose = (k: string): string[] => { const o = agentOwner(k); return o ? [k, o] : [k] }
/** Settle is offered on this payment: to who pays and who is paid, a steward or not. */
export const maySettleHere = (p: ExpPlace, pay: { from: string; to: string }) => canWriteHere(p) && maySettle(setting(p), pay, whose(me()))
const mineOf = (x: Expense) => (agentOwner(x.author) === me() ? [...whose(me()), x.author] : whose(me()))
/** Changing X, removing it or putting it back is offered: to whoever may add, else for the repayment I recorded myself (or my agent did). */
export const mayChangeHere = (p: ExpPlace, x: Expense) => canWriteHere(p) && mayChange(setting(p), stewardHere(p), x, mineOf(x))
/** …and what I may make of it: my own repayment stays one between the same two people. */
export const mayBecomeHere = (p: ExpPlace, x: Expense, d: Draft) => canWriteHere(p) && mayBecome(setting(p), stewardHere(p), x, d, mineOf(x))
/** EXP-35: added while only stewards could, by somebody who isn't one (nor the agent of one): it counts, marked, unless it is their own
 *  repayment. The setting is the one
 *  that stood when it was added; anybody who ever was a steward here is left alone (their time as one isn't known for sure). */
export function notBySteward(p: ExpPlace, x: Expense): boolean {
  if (!inGroup(p)) return false
  const g = group(p.groupId)
  if (!g) return false
  const s = settingOf((g.expensesLog ?? []).filter((e) => e.created_at <= x.at) as unknown as Rumor[], null)
  if (!s?.on || s.who !== 'stewards') return false // (nothing to look up)
  const runs = (k: string) => g.admins.has(k) || g.stewards.has(k) || groupRole(g.id, k) === 'admin' || (k === me() && isAdmin())
    || all(me()).some((e) => (e.kind === 9002 && e.pubkey === k && e.tags.some((t) => t[0] === 'h' && t[1] === g.id)) || (e.kind === 9000 && e.tags.some((t) => t[0] === 'h' && t[1] === g.id) && e.tags.some((t) => t[0] === 'p' && t[1] === k && t[2] === 'admin')))
  const author = whose(x.author)
  return isMarked(s, author.some(runs), x, author)
}

// ---- where it stands ---------------------------------------------------------------------------------
export type Waits = '' | 'waits' | 'failed'
/** An event of mine that isn't out yet: a record, one of its versions. */
export function waitsOf(p: ExpPlace, id: string): Waits {
  if (!inGroup(p)) return dmRumorWaits(id) ? 'waits' : ''
  const o = outboxItem(id)
  return !o ? '' : o.status === 'failed' ? 'failed' : 'waits'
}
/** My balance in each currency, those at zero left out. */
export const mine = (p: ExpPlace): [string, number][] => Object.entries(balances(counted(p))).flatMap(([u, b]): [string, number][] => (b[me()] ? [[u, b[me()]]] : []))

// ---- sending -----------------------------------------------------------------------------------------
const BEING_SENT = 'This one is still being sent. Try again when it is out.'
export async function addExpense(p: ExpPlace, d: Draft, files: File[] = [], step?: (s: string) => void): Promise<void> {
  if (inGroup(p)) { await enqueue('groups', { kind: EXPENSE, content: d.title, tags: [['h', p.groupId], ...versionTags(d)] }, files); return }
  const more = files.length ? await sealTodoFiles(files, step) : []
  await sendConvTodo(p.conv, EXPENSE, versionTags({ ...d, files: [...(d.files ?? []), ...more] }), d.title)
}
/** A photo without what the camera wrote in it (the place, the time): drawn again, at most 2400 px (§7). */
export async function withoutPlace(f: File): Promise<File> {
  let img: ImageBitmap
  try { img = await createImageBitmap(f) } catch { throw new Error('This picture can’t be read here. Try a JPEG or a PNG.') }
  const k = Math.min(1, 2400 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  const x = c.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); img.close()
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88))
  if (!b) throw new Error('This picture can’t be read here. Try a JPEG or a PNG.')
  return new File([b], 'receipt.jpg', { type: 'image/jpeg' })
}
const AHEAD = 'It was last changed on a device whose clock is ahead. Try again in a few minutes.'
/** What changes the thing dated LAST has to be dated after it, and never more than 300 s ahead of when it is sent (§2). */
const notAhead = (last: number) => { if (last + 1 > Math.floor(Date.now() / 1000) + AHEAD_MAX - 20) throw new Error(AHEAD) }
/** The whole new version D of X (a removal and a restore too). */
export async function changeExpense(p: ExpPlace, x: Expense, d: Draft, files: File[] = [], step?: (s: string) => void): Promise<void> {
  notAhead(x.now.at)
  if (!inGroup(p)) {
    const more = files.length ? await sealTodoFiles(files, step) : []
    await sendConvTodo(p.conv, EDIT_KIND, [['e', x.id], ['k', String(EXPENSE)], ...versionTags({ ...d, files: [...(d.files ?? []), ...more] })], d.title)
    return
  }
  // not out yet: it has no id others could know. One that never started to go is written anew; one that may have reached the relay is
  // changed by its id; anything in between waits (two records of one dinner would be worse)
  const o = outboxItem(x.id), id = o ? o.signedOnce?.id : x.id
  if (o && !id) {
    if (sendStep(o.localId) || o.tries > 0) throw new Error(BEING_SENT)
    if (d.removed) { await dropOutbox(o.localId); return }
    const kept = o.attachments.length ? await blobsOf(o.attachments) : []
    await dropOutbox(o.localId)
    await addExpense(p, d, [...kept, ...files])
    return
  }
  await enqueue('groups', { kind: EDIT_KIND, content: d.title, tags: [['h', p.groupId], ['e', id!], ['k', String(EXPENSE)], ...versionTags(d)], created_at: editAt(Math.floor(Date.now() / 1000), x) }, files)
}
async function blobsOf(l: { blobKey: string; name: string; mime: string }[]): Promise<File[]> {
  const { db } = await import('./db'), d = await db(), out: File[] = []
  for (const a of l) { const b = await d.get('blobs', a.blobKey) as Blob | undefined; if (b) out.push(new File([b], a.name, { type: a.mime })) }
  return out
}
export const draftOf = (x: Expense): Draft => { const { type, title, amount, unit, date, payers, shares, split, files } = x.now; return { type, title, amount, unit, date, payers, shares, split, files } }
export const removeExpense = (p: ExpPlace, x: Expense) => changeExpense(p, x, { ...draftOf(x), removed: true })
export const restoreExpense = (p: ExpPlace, x: Expense) => changeExpense(p, x, draftOf(x))
/** A comment, as on a to-do (CH-101): files and mentions as in a message; in a conversation its files are sealed first. */
export async function commentExpense(p: ExpPlace, x: Expense, text: string, files: File[] = [], extra: string[][] = [], step?: (s: string) => void): Promise<void> {
  const k = ['k', String(EXPENSE)]
  if (!inGroup(p)) { await sendConvTodo(p.conv, EXPENSE_COMMENT, [['e', x.id], k, ...(files.length ? await sealTodoFiles(files, step) : [])], text); return }
  const o = outboxItem(x.id), id = o ? o.signedOnce?.id : x.id
  if (!id) throw new Error('You can comment on it once it is sent.')
  await enqueue('groups', { kind: EXPENSE_COMMENT, content: text.slice(0, 2000), tags: [['h', p.groupId], ['e', id], k, ...mentionTags(text), ...extra] }, files)
}
/** The switch is offered here: this belfry has expenses, or they are on in this place already (then it can be turned off). */
export const offersSwitch = (p: ExpPlace) => expensesOffered() || !!setting(p)?.on
export async function setExpenses(p: ExpPlace, who: 'stewards' | 'everyone' | 'off', unit: string): Promise<void> {
  if (who !== 'off' && !offersSwitch(p)) throw new CheckFailed('expenses_off')
  if (inGroup(p)) { await setGroupExpenses(p.groupId, who, unit); return }
  notAhead(dmSettings(p.conv).at(-1)?.e.created_at ?? 0)
  await sendConvTodo(p.conv, 30078, [['d', SETTING_D], ['expenses', who === 'off' ? 'off' : 'everyone', unit]])
}
