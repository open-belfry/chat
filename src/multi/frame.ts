// The community's page inside the app for all communities (scope.ts HERE): what it tells the shell, and what the shell asks.
// Loaded in every build and idle everywhere else.
import { useEffect, useState } from 'react'
import { appInFront, HERE, setOnShow } from '../core/scope'
import { mentions, isNew, preview } from '../ui/Mentions'
import { amGuest, comingUp, groupsUnread, homeCount, invitedNew, isTownChannel, lastLine, myTodos, todoDone, todoPath, todoPlace } from '../ui/Places'
import { eventPath, stateLabel, upcoming, when } from '../ui/Calendar'
import { faceOf, go } from '../ui/common'
import { replaceHash } from '../core/nav'
import { communityNow } from '../ui/community'
import { branding } from '../core/branding'
import { address, convName, dmsOpening, isMail, isNotes, isOutside, peers, previewOf, threadName, threads, unreadTotal } from '../core/dm'
import { directory, loadDirectory, requestCount } from '../core/requests'
import { displayName, group, groups, hashName, hashtags, hiddenFromMe, messages, plainRefs, authorOf, profiles, reactions, shownTitle, threadReplies, threadsOf, type Group, type Message } from '../core/model'
import { react } from '../core/actions'
import { runsGroup } from '../core/access'
import { OnShow } from '../core/onshow'
import { readTown } from '../ui/townread'
import { makeGroup, mayMake, whoIs } from './begin'
import './doing'
import { foldAt, isLong } from '../lib/fold'
import { hashtagRoute } from '../ui/HashWord'
import { isAgent, isGuest } from '../core/invite'
import { isCardLine, replyText } from '../ui/Chat'
import { channelUnread } from '../core/unread'
import { status, tag, useVersion } from '../core/store'
import { me, newestHere } from '../core/sync'
import { latestActs } from '../ui/Activity'
import { belfryFetch, onAppOff } from '../core/net'
import { waits } from '../core/waits'
import { onlyDevice } from '../core/sealed'
import { reading } from '../core/guestmode'
import { charter, toAgree } from '../core/charter'
import { nip19 } from 'nostr-tools'
import { BELFRY, NAME, PRIMARY } from '../config'
import { closedHere } from '../core/accounts'
import { checkRemoved, closeNow } from '../core/enc/runtime'
import { TABS, type Asked, type Feed, type Row, type Said, type Tab, type Told, type Who } from './wire'

const tell = (m: Told) => { if (HERE) window.parent.postMessage(m, location.origin) }
let mode: 'whole' | 'part' | 'away' = 'away'
/** Only the thing asked for is on show: the shell has the list it was opened from. */
export const part = () => !!HERE && mode !== 'whole'
const redraw = new Set<() => void>()
let called = ''
/** The community's name as the shell shows it; '' : its own. */
export const calledHere = () => called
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

/** May I react in G? (not in an archived one, nor in a closed one I am not in) */
const mayReact = (g?: Group) => !!g && !g.archived && !reading() && (!g.closed || g.members.has(me()) || runsGroup(g))
/** A town's message as the shell draws it: what its own town square shows, in words. */
function saidOf(g: Group, m: Message): Said {
  const fold = foldAt(m.text), whole = plainRefs(fold?.head ?? m.text).replace(/\n{3,}/g, '\n\n').trim()
  let text = whole
  if (isLong(whole)) { text = whole.split('\n').slice(0, 12).join('\n'); if (text.length > 600) text = text.slice(0, 600).replace(/\s+\S*$/, ''); text += '…' }
  const pics = m.media.filter((x) => x.mime.startsWith('image/') && /^https:/.test(x.url)), other = m.media.filter((x) => !x.mime.startsWith('image/'))
  const t = threadsOf(g.id).get(m.ev.id), last = t?.count ? threadReplies(g.id, m.ev.id).at(-1) : undefined
  const tags: Record<string, string> = {}
  for (const w of hashtags(whole)) { const to = hashtagRoute(w); if (to) tags[w] = to.route }
  return { by: displayName(authorOf(m.ev)), where: hashName(g), ch: g.id, text, more: !!fold || text !== whole, tags, still: !!m.ev.pending || !mayReact(g),
    pics: pics.slice(0, 10).map((x) => ({ u: x.url, r: x.w && x.h ? x.w / x.h : undefined })),
    files: !other.length ? '' : other.length > 1 ? `${other.length} files` : other[0].mime.startsWith('video/') ? 'Video' : other[0].mime.startsWith('audio/') ? 'Voice message' : other[0].name || 'File',
    rx: (reactions(g.id).get(m.ev.id) ?? []).map((r) => ({ e: r.emoji, n: r.at.size, mine: !!r.mine, who: [...r.at.keys()].slice(0, 12).map((k) => displayName(k)).join(', ') })),
    replies: t?.count ? { n: t.count, faces: t.who.slice(0, 3).map(faceOf), line: last ? `${displayName(last.ev.pubkey)}: ${replyText(last).slice(0, 120) || (last.media.length ? 'a photo' : '')}` : '' } : undefined }
}
export function rows(): Feed['rows'] {
  const mineIn = (g: { members: Set<string>; admins: Set<string> }) => g.members.has(me()) || g.admins.has(me())
  const dm: Row[] = threads().map((t): Row => ({ id: t.conv, to: 'dm/' + encodeURIComponent(t.conv), title: isNotes(t.conv) ? 'Notes to myself' : isMail(t.conv) ? threadName(t.conv) : convName(t.conv), at: t.last.at, n: t.unread,
    line: `${isMail(t.conv) ? convName(t.conv) + ' · ' : ''}${t.last.mine && !isNotes(t.conv) ? 'You: ' : ''}${one(previewOf(t.last))}`,
    kind: !isMail(t.conv) && !isOutside(t.conv) && peers(t.conv).some((k) => k !== me() && isAgent(k)) ? 'agents' : 'direct',
    guest: peers(t.conv).some(isGuest), face: isNotes(t.conv) ? { name: 'Notes', icon: 'note' } : isMail(t.conv) || isOutside(t.conv) ? { name: convName(t.conv) } : faceOf(peers(t.conv).find((k) => k !== me()) ?? me()) }))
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
  if (!amGuest()) for (const a of latestActs(12)) home.push({ id: 'act:' + a.id, to: a.to, part: 'act', title: a.title, line: a.line, at: a.at, face: faceOf(a.who) })

  const calendar: Row[] = upcoming().map((e) => ({ id: e.coord, to: eventPath(e), title: e.title, line: [when(e), e.location, stateLabel(e)].filter(Boolean).join(' · '), at: +e.start / 1000, allDay: e.allDay }))
  const ps = profiles()
  const members: Row[] = (directory() ?? []).map((m) => ({ id: m.pubkey, to: 'u/' + nip19.npubEncode(m.pubkey), title: ps.get(m.pubkey)?.name || m.name || displayName(m.pubkey), line: '', face: faceOf(m.pubkey), me: m.pubkey === me() }))
  const town: Row[] = [], of = new Map<string, { g: Group; m: Message }>()
  for (const g of groups()) {
    if (!isTownChannel(g.id) || g.archived) continue
    const l = messages(g.id)
    for (let i = l.length - 1, n = 0; i >= 0 && n < 40; i--) { const m = l[i]; if (isCardLine(m)) continue; n++; const by = authorOf(m.ev); town.push({ id: m.ev.id, to: `${c(g.id)}/thread/${m.ev.id}`, title: `${displayName(by)} · ${hashName(g)}`, line: one(m.text) || (m.media.length ? 'Photo' : ''), at: m.ev.created_at, face: faceOf(by) }); of.set(m.ev.id, { g, m }) }
  }
  town.sort((a, b) => b.at! - a.at!); town.length = Math.min(town.length, 60)
  for (const r of town) { const x = of.get(r.id)!; r.said = saidOf(x.g, x.m) }
  return { home, calendar, members, dm, town }
}
const none = <T,>(v: () => T): Record<'home' | 'calendar' | 'members' | 'dm' | 'town', T> => ({ home: v(), calendar: v(), members: v(), dm: v(), town: v() })
const brandBits = () => ({ name: communityNow() || NAME || PRIMARY, logo: branding().logo || undefined, primary: branding().primary || undefined })

/** The community accepts this app no more: this page asks, sends and keeps up nothing further; what it holds stays until it is taken off. */
let off = false
function goQuiet() { if (off) return; off = true; tell({ t: 'off' }); if (me()) closeNow('app_off') }
const askApi = () => void belfryFetch(`${BELFRY.api}/charter`).catch(() => { /* no answer */ })
if (HERE) {
  onAppOff(goQuiet)
  // closed because the community turned the app off: is it still off? (its 403 tells the shell why, else it is an ordinary "signed out")
  // (asked three times: the belfry's answers may lag some seconds behind the end of the sessions; votc, 26 Dec)
  if (closedHere()?.why === 'app_off') for (const ms of [300, 8000, 20_000]) setTimeout(() => { if (!off) askApi() }, ms)
}
let last = ''
/** Asked before this page has its own lists (the shell shows what it kept, so a tap can come first): answered right after they are there. */
let fed = false
const early: Asked[] = []
const send = (feed: Feed) => { const s = JSON.stringify(feed); if (s !== last) { last = s; tell({ t: 'feed', feed }) }; if (feed.signedIn && !fed) { fed = true; for (const m of early.splice(0)) setTimeout(() => asked(m), 0) } }
/** Nobody is signed in on this page. */
export function useSignedOut(out: boolean) { useEffect(() => { if (HERE && out) send({ signedIn: false, kept: !!closedHere(), ...brandBits(), counts: none(() => 0), dots: none(() => false), rows: none(() => []) }) }, [out]) }

// ---- still loading? Each part once: until the first whole answer of this page's life. An empty list looked finished (Xavier, 27 Dec)
const REACH_MS = 25_000,  came = new Set<Tab>()
// (from when the app was last brought to the front: a phone that slept in between had asked nobody)
let began = performance.now()
if (HERE) { let front = appInFront(); parent.document.addEventListener('visibilitychange', () => { const now = appInFront(); if (now && !front) began = performance.now(); front = now }) }
let listAsked = false // the member list was asked for, and came or didn't
function stillLoading(): { still: Tab[]; away: boolean; noList: boolean } {
  const newest = newestHere(), guest = amGuest()
  if (newest) for (const t of ['calendar', 'town'] as Tab[]) came.add(t)
  if (newest && !dmsOpening()) for (const t of ['dm', 'home'] as Tab[]) came.add(t)
  if (guest || directory() || listAsked) came.add('members')
  // no answer from its relays: said, instead of a sign that turns for ever; it goes on trying, and an answer takes the word back
  const away = !came.has('town') && (!status.online || performance.now() - began > REACH_MS)
  return { still: away ? [] : TABS.filter((t) => !came.has(t)), away, noList: !guest && listAsked && !directory() }
}
let stillNow = HERE ? TABS.length : 0
/** For the title of a place when this community is on show whole (Under.tsx). */
export const isStill = () => stillNow > 0
let awayNow = false
/** …and no answer from its relays. */
export const isAway = () => awayNow

/** Signed in: the shell gets this community's rows, a moment after anything changed, only when they did. */
export function FrameFeed() {
  useVersion()
  const may = HERE && !reading() && !amGuest() // (a guest may not ask who the members are: the app would answer with its Join sheet)
  useEffect(() => { if (may) void loadDirectory().catch(() => { /* said by noList */ }).finally(() => { listAsked = true }) }, [may])
  const [, look] = useState(0)
  useEffect(() => {
    if (!HERE) return
    const f = () => {
      const guest = amGuest(), town = groups().some((g) => isTownChannel(g.id) && channelUnread(g.id) > 0)
      const load = stillLoading(), was = stillNow
      stillNow = load.still.length
      if (awayNow !== load.away) { awayNow = load.away; for (const r of redraw) r() }
      if (!was !== !stillNow) for (const r of redraw) r()
      if (came.size < TABS.length) again = setTimeout(() => look((n) => n + 1), 700) // (not everything that ends tells it)
      send({ signedIn: true, who: me() || undefined, mail: guest ? undefined : address() || undefined, makes: mayMake(), ...load, ...brandBits(), me: { ...faceOf(me()), name: profiles().get(me())?.name || profiles().get(me())?.nip05 || '' }, rows: rows(),
        counts: { home: homeCount(), calendar: 0, members: guest ? 0 : requestCount(), dm: guest ? 0 : unreadTotal() + groupsUnread(), town: 0 },
        dots: { ...none(() => false), calendar: invitedNew() > 0, town } })
    }
    let again: ReturnType<typeof setTimeout> | undefined
    const t = setTimeout(f, 200)
    return () => { clearTimeout(t); clearTimeout(again) }
  })
  useEffect(() => { const t = setInterval(() => dispatchEvent(new Event('belfry-frame-minute')), 60_000); return () => clearInterval(t) }, [])
  return null
}

if (HERE) tell({ t: 'hello' }) // (its listener below is set in this same step)
let leaveHere: (() => Promise<boolean>) | null = null
/** App.tsx: how this page signs out, everything asked already. */
export const setLeave = (f: (() => Promise<boolean>) | null) => { leaveHere = f }
/** What was seen of this town in the shell's list of all communities: the shell says which, what is read by it is settled here. */
const seenTown = new OnShow()
const townSays = () => groups().filter((g) => isTownChannel(g.id) && !g.archived).flatMap((g) => messages(g.id).map((x) => ({ id: x.ev.id, channel: g.id, at: x.ev.created_at })))
const MAKE = { dm: '[aria-label="New message"]', calendar: '[aria-label="New event"]', town: '.town-square .composer textarea', out: '.sign-out:not(.forget-device)' }
if (HERE) addEventListener('message', (e: MessageEvent<Asked>) => { if (e.origin === location.origin && e.source === window.parent && e.data && typeof e.data === 'object') asked(e.data) })
function asked(m: Asked) {
  if (!fed && ['done', 'react', 'seen', 'who', 'group'].includes(m.t)) { if (early.length < 500) early.push(m); return }
  if (m.t === 'make') { const s = Object.hasOwn(MAKE, m.what) ? MAKE[m.what] : ''; const el = s ? document.querySelector<HTMLElement>(s) : null; if (m.what === 'town') el?.focus(); else el?.click(); return }
  if (m.t === 'react') {
    const g = isTownChannel(m.ch) ? group(m.ch) : undefined, x = g && messages(g.id).find((y) => y.ev.id === m.id), emoji = String(m.emoji).slice(0, 16)
    if (x && !x.ev.pending && emoji && mayReact(g)) void react(g!.id, x.ev, emoji, reactions(g!.id).get(x.ev.id)?.find((r) => r.emoji === emoji)?.mine)
    return
  }
  if (m.t === 'who') { void whoIs(m.a).catch((): Who => ({ is: 'failed' })).then((who) => tell({ t: 'answer', n: m.n, who })); return }
  if (m.t === 'group') { void makeGroup(m.n, m.name, m.join, m.people).catch(() => ({ to: undefined, left: 0 })).then((group) => tell({ t: 'answer', n: m.n, group })); return }
  if (m.t === 'seen') {
    for (const x of Array.isArray(m.l) ? m.l.slice(0, 200) : []) if (townSays().some((y) => y.id === x?.id && y.channel === x.ch)) seenTown.seen.add(x.id)
    readTown(seenTown, townSays()); return
  }
  if (m.t === 'done') { const x = myTodos().mine.find((t) => t.id === m.id); if (x) void Promise.resolve(todoDone(x)).catch(() => tell({ t: 'undone', id: m.id })); else tell({ t: 'undone', id: m.id }); return }
  // belfry.json may lack the field for a moment (a service starting, a kept copy): it never closes anything. The API's own word does:
  // 403 app_off (core/net.ts → goQuiet), or a removal with that reason. No clear answer: everything goes on
  if (m.t === 'look') { askApi(); void checkRemoved(); return }
  if (m.t === 'ask') { void waits().then((w) => tell({ t: 'leaving', waits: closedHere()?.waits ?? w, only: closedHere()?.only ?? onlyDevice() })); return }
  if (m.t === 'leave') { if (leaveHere) void leaveHere().then((told) => tell({ t: 'left', told }), () => tell({ t: 'left', told: false })); else tell({ t: 'left', told: true }); return }
  if (m.t !== 'show') return
  const was = mode, wasCalled = called
  mode = m.mode
  if (m.as !== undefined) called = String(m.as).slice(0, 400)
  const root = document.documentElement
  root.dataset.shown = mode
  root.toggleAttribute('data-beside', !!m.beside)
  // under the name of what is open: whose it is (UI-117: said before one writes). A CSS string: every sign as its number
  root.style.setProperty('--whose', '"' + [...(called || communityNow() || PRIMARY)].map((x) => '\\' + x.codePointAt(0)!.toString(16) + ' ').join('') + '"')
  if (m.to !== undefined) {
    const to = '#/' + m.to
    // one thing alone: under it in this page's history lies a place, so the browser's Back ends there: the shell's list
    if (m.push && location.hash !== to) { coming = performance.now() + 1500; replaceHash('#/home'); single = true; go(m.to) } else { replaceHash(to); dispatchEvent(new HashChangeEvent('hashchange')) }
  }
  setOnShow(mode !== 'away')
  if (mode === 'away' && seenTown.seen.size) readTown(seenTown, townSays()) // a mention that held newer ones back may have been read in its own place
  if (was !== mode || wasCalled !== called) for (const f of redraw) f()
}
