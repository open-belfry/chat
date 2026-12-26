// The community's page inside the app for all communities (scope.ts HERE): what it tells the shell, and what the shell asks.
// Loaded in every build and idle everywhere else.
import { useEffect, useState } from 'react'
import { HERE, setOnShow } from '../core/scope'
import { mentions, isNew, preview } from '../ui/Mentions'
import { amGuest, comingUp, groupsUnread, homeCount, invitedNew, isTownChannel, lastLine, myTodos, todoDone, todoPath, todoPlace } from '../ui/Places'
import { eventPath, stateLabel, upcoming, when } from '../ui/Calendar'
import { faceOf, go } from '../ui/common'
import { replaceHash } from '../core/nav'
import { communityNow } from '../ui/community'
import { branding } from '../core/branding'
import { convName, isMail, isNotes, isOutside, isHeld, peers, previewOf, thread, threadName, threads, unreadTotal } from '../core/dm'
import { directory, loadDirectory, requestCount } from '../core/requests'
import { displayName, group, groups, hashName, hiddenFromMe, messages, plainRefs, authorOf, profiles, shownTitle } from '../core/model'
import { isAgent } from '../core/invite'
import { isCardLine } from '../ui/Chat'
import { channelUnread } from '../core/unread'
import { tag, useVersion } from '../core/store'
import { isUnsent, me, stop } from '../core/sync'
import { onAppOff } from '../core/net'
import { waitingItems } from '../core/db'
import { onlyDevice } from '../core/sealed'
import { reading } from '../core/guestmode'
import { charter, toAgree } from '../core/charter'
import { nip19 } from 'nostr-tools'
import { BELFRY, NAME, PRIMARY } from '../config'
import { wellKnown } from '../core/wellknown'
import { encLastKeys, setEndedByApp } from '../core/enc/runtime'
import type { Asked, Feed, Row, Told } from './wire'

const tell = (m: Told) => { if (HERE) window.parent.postMessage(m, location.origin) }
let mode: 'whole' | 'part' | 'away' = 'away'
/** Only the thing asked for is on show: the shell has the list it was opened from. */
export const part = () => !!HERE && mode !== 'whole'
const redraw = new Set<() => void>()
/** For the app's outer part: re-rendering when the shell shows this page another way. */
export function useMode() { const [, set] = useState(0); useEffect(() => { const f = () => set((n) => n + 1); redraw.add(f); return () => { redraw.delete(f) } }, []); return mode }
/** ‹ on the first pane: the shell's list again. */
export const closePart = () => { if (!part()) return false; tell({ t: 'close' }); return true }
export const askChoice = (el: Element) => { const r = el.getBoundingClientRect(); tell({ t: 'choose', x: r.left, y: r.bottom }) }
let single = false
/** Opened from the shell's list: that thing alone, not what it belongs to under it (‹ leads back to the list). Said once. */
export const takeSingle = () => { const s = single; single = false; return s }
let coming = 0 // something is about to open: the place laid under it is not told
export const tellAt = (to: string, root: boolean) => { if (root && performance.now() < coming) return; if (!root) coming = 0; tell({ t: 'at', to, root }) }
export const tellTyping = (on: boolean) => tell({ t: 'typing', on })

const c = (id: string) => 'c/' + encodeURIComponent(id)
const one = (s: string) => plainRefs(s).replace(/\s+/g, ' ').trim().slice(0, 200)

export function rows(): Feed['rows'] {
  const mineIn = (g: { members: Set<string>; admins: Set<string> }) => g.members.has(me()) || g.admins.has(me())
  const dm: Row[] = threads().map((t): Row => ({ id: t.conv, to: 'dm/' + encodeURIComponent(t.conv), title: isNotes(t.conv) ? 'Notes to myself' : isMail(t.conv) ? threadName(t.conv) : convName(t.conv), at: t.last.at, n: t.unread,
    line: `${isMail(t.conv) ? convName(t.conv) + ' · ' : ''}${t.last.mine && !isNotes(t.conv) ? 'You: ' : ''}${one(previewOf(t.last))}`,
    kind: !isMail(t.conv) && !isOutside(t.conv) && peers(t.conv).some((k) => k !== me() && isAgent(k)) ? 'agents' : 'direct',
    face: isNotes(t.conv) ? { name: 'Notes', icon: 'note' } : isMail(t.conv) || isOutside(t.conv) ? { name: convName(t.conv) } : faceOf(peers(t.conv).find((k) => k !== me()) ?? me()) }))
  const pods = groups().filter((g) => g.isPod && !hiddenFromMe(g) && mineIn(g))
  for (const g of pods) { const l = lastLine(g.id); dm.push({ id: g.id, to: c(g.id), title: g.name || g.id, line: l?.text ?? `${g.members.size} members`, at: l?.at ?? g.lastActivity, n: channelUnread(g.id), kind: 'groups', face: { name: g.name || g.id, pic: g.picture, icon: 'group' } }) }

  const home: Row[] = []
  if (requestCount()) home.push({ id: 'asks', to: 'requests', part: 'wait', title: `${requestCount()} asking to join`, line: '', n: requestCount(), face: { name: '', icon: 'people' } })
  const rules = charter().length ? toAgree() : []
  if (rules.length) home.push({ id: 'rules', to: 'charter', part: 'wait', title: rules.length === 1 ? '1 new agreement to read' : `${rules.length} new agreements to read`, line: rules[0].title, face: { name: '', icon: 'doc' } })
  for (const x of myTodos().mine) home.push({ id: x.id, to: todoPath(x), part: 'todo', title: shownTitle(x.title), line: todoPlace(x), face: { name: '', icon: 'todo' } })
  const soon = comingUp().filter((e) => +e.start < Date.now() || e.start.toDateString() === new Date().toDateString())
  for (const e of soon) home.push({ id: e.coord, to: eventPath(e), part: 'today', title: e.title, line: [when(e), e.location].filter(Boolean).join(' · '), at: +e.start / 1000 })
  const named = new Set<string>()
  for (const e of mentions(99).filter((x) => isNew(x))) { const h = tag(e, 'h')!; named.add(h); home.push({ id: e.id, to: e.kind === 1111 ? `${c(h)}/thread/${tag(e, 'E') || tag(e, 'e')}` : `${c(h)}/m/${e.id}`, part: 'new', title: `${displayName(e.pubkey)} · ${group(h)?.name ?? h}`, line: preview(e.content), at: e.created_at, face: faceOf(e.pubkey) }) }
  for (const r of dm) if (r.n && !named.has(r.id)) home.push({ ...r, part: 'new' })

  const calendar: Row[] = upcoming().map((e) => ({ id: e.coord, to: eventPath(e), title: e.title, line: [when(e), e.location, stateLabel(e)].filter(Boolean).join(' · '), at: +e.start / 1000, allDay: e.allDay }))
  const ps = profiles()
  const members: Row[] = (directory() ?? []).map((m) => ({ id: m.pubkey, to: 'u/' + nip19.npubEncode(m.pubkey), title: ps.get(m.pubkey)?.name || m.name || displayName(m.pubkey), line: '', face: faceOf(m.pubkey) }))
  const town: Row[] = []
  for (const g of groups()) {
    if (!isTownChannel(g.id) || g.archived) continue
    const l = messages(g.id)
    for (let i = l.length - 1, n = 0; i >= 0 && n < 40; i--) { const m = l[i]; if (isCardLine(m)) continue; n++; const by = authorOf(m.ev); town.push({ id: m.ev.id, to: `${c(g.id)}/thread/${m.ev.id}`, title: `${displayName(by)} · ${hashName(g)}`, line: one(m.text) || (m.media.length ? 'Photo' : ''), at: m.ev.created_at, face: faceOf(by) }) }
  }
  town.sort((a, b) => b.at! - a.at!); town.length = Math.min(town.length, 60)
  return { home, calendar, members, dm, town }
}
const none = <T,>(v: () => T): Record<'home' | 'calendar' | 'members' | 'dm' | 'town', T> => ({ home: v(), calendar: v(), members: v(), dm: v(), town: v() })
const brandBits = () => ({ name: communityNow() || NAME || PRIMARY, logo: branding().logo || undefined, primary: branding().primary || undefined })

/** The community accepts this app no more: this page asks, sends and keeps up nothing further; what it holds stays until it is taken off. */
let off = false, wasOnly = false, wasMe = ''
function goQuiet(say: boolean) { if (off) return; off = true; wasMe = me(); wasOnly = onlyDevice() || encLastKeys(); stop(); if (say) tell({ t: 'off' }) }
if (HERE) onAppOff(() => goQuiet(true))
/** Before this device clears itself: does the community still accept the app? Its answers may lag behind the end of the sessions, so it
 *  is asked for 20 seconds. A removal with a name was made by one of my devices: no question. */
if (HERE) setEndedByApp(async (d) => {
  if (off || (d as { why?: unknown }).why === 'app_off') { goQuiet(true); return true }
  if (typeof d.by_name === 'string' && d.by_name.trim()) return false
  for (const wait of [0, 4000, 6000, 10_000]) {
    await new Promise((r) => setTimeout(r, wait))
    if (off) return true
    const j = await wellKnown(BELFRY.domain, 'belfry.json', '', { cache: 'no-store' }).then((r) => r.json() as Promise<{ relays?: unknown; multi_app?: unknown }>, () => null)
    if (j?.relays && j.multi_app !== location.origin) { goQuiet(true); return true }
  }
  return false
})
let last = ''
const send = (feed: Feed) => { if (off) return; const s = JSON.stringify(feed); if (s !== last) { last = s; tell({ t: 'feed', feed }) } }
/** Nobody is signed in on this page. */
export function useSignedOut(out: boolean) { useEffect(() => { if (HERE && out) send({ signedIn: false, ...brandBits(), counts: none(() => 0), dots: none(() => false), rows: none(() => []) }) }, [out]) }

/** Signed in: the shell gets this community's rows, a moment after anything changed, only when they did. */
export function FrameFeed() {
  useVersion()
  const may = HERE && !reading() && !amGuest() // (a guest may not ask who the members are: the app would answer with its Join sheet)
  useEffect(() => { if (may) void loadDirectory() }, [may])
  useEffect(() => {
    if (!HERE) return
    const f = () => {
      const guest = amGuest(), town = groups().some((g) => isTownChannel(g.id) && channelUnread(g.id) > 0)
      send({ signedIn: true, ...brandBits(), me: { ...faceOf(me()), name: profiles().get(me())?.name || profiles().get(me())?.nip05 || '' }, rows: rows(),
        counts: { home: homeCount(), calendar: 0, members: guest ? 0 : requestCount(), dm: guest ? 0 : unreadTotal() + groupsUnread(), town: 0 },
        dots: { ...none(() => false), calendar: invitedNew() > 0, town } })
    }
    const t = setTimeout(f, 200)
    return () => clearTimeout(t)
  })
  useEffect(() => { const t = setInterval(() => dispatchEvent(new Event('belfry-frame-minute')), 60_000); return () => clearInterval(t) }, [])
  return null
}

if (HERE) tell({ t: 'hello' }) // (its listener below is set in this same step)
let leaveHere: (() => Promise<boolean>) | null = null
/** App.tsx: how this page signs out, everything asked already. */
export const setLeave = (f: (() => Promise<boolean>) | null) => { leaveHere = f }
/** What is still to be sent, each in a few words: "to Lina Moreau", "in # general". */
async function waits(): Promise<string[]> {
  const out = threads().flatMap((t) => thread(t.conv).filter((d) => d.mine && (d.pending || isHeld(d.rid))).map(() => 'to ' + (t.conv === 'n:' + (wasMe || me()) ? 'yourself' : convName(t.conv))))
  const l = await waitingItems().catch(() => [])
  for (const o of l) if (isUnsent(o) && o.kind === 9) { const h = o.tags.find((x) => x[0] === 'h')?.[1] ?? ''; out.push('in ' + (group(h) ? hashName(group(h)!) : 'a channel')) }
  return out
}
const MAKE = { dm: '[aria-label="New message"]', calendar: '[aria-label="New event"]', town: '.town-square .composer textarea', out: '.sign-out:not(.forget-device)' }
if (HERE) addEventListener('message', (e: MessageEvent<Asked>) => {
  if (e.origin !== location.origin || e.source !== window.parent || !e.data || typeof e.data !== 'object') return
  const m = e.data
  if (m.t === 'make') { const s = Object.hasOwn(MAKE, m.what) ? MAKE[m.what] : ''; const el = s ? document.querySelector<HTMLElement>(s) : null; if (m.what === 'town') el?.focus(); else el?.click(); return }
  if (m.t === 'done') { const x = myTodos().mine.find((t) => t.id === m.id); if (x) void Promise.resolve(todoDone(x)).catch(() => tell({ t: 'undone', id: m.id })); return }
  if (m.t === 'off') { goQuiet(false); return }
  if (m.t === 'ask') { void waits().then((w) => tell({ t: 'leaving', waits: w, only: off ? wasOnly : onlyDevice() })); return }
  if (m.t === 'leave') { if (leaveHere) void leaveHere().then((told) => tell({ t: 'left', told }), () => tell({ t: 'left', told: false })); else tell({ t: 'left', told: true }); return }
  if (m.t !== 'show') return
  const was = mode
  mode = m.mode
  const root = document.documentElement
  root.dataset.shown = mode
  root.toggleAttribute('data-beside', !!m.beside)
  // under the name of what is open: whose it is (UI-117: said before one writes). A CSS string: every sign as its number
  root.style.setProperty('--whose', '"' + [...(communityNow() || PRIMARY)].map((x) => '\\' + x.codePointAt(0)!.toString(16) + ' ').join('') + '"')
  if (m.to !== undefined) {
    const to = '#/' + m.to
    // one thing alone: under it in this page's history lies a place, so the browser's Back ends there: the shell's list
    if (m.push && location.hash !== to) { coming = performance.now() + 1500; replaceHash('#/home'); single = true; go(m.to) } else { replaceHash(to); dispatchEvent(new HashChangeEvent('hashchange')) }
  }
  setOnShow(mode !== 'away')
  if (was !== mode) for (const f of redraw) f()
})
