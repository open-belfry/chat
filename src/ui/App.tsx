import { setLeave, useSignedOut } from '../multi/frame'
import { startGroupEntry } from '../core/groupentry'
import { startPrivReceipts } from '../core/privsend'
import { startSettings } from '../core/settings'
import { notice, dismissNotice, notices } from '../core/notice'
import { plainError } from '../core/net'
import { startReceipts } from '../core/receipts'
import { onMember, refreshMyRole } from '../core/myrole'
import { loadRelaySelf, relaySelf } from '../core/relayself'
import { startNames } from '../core/names'
import { typingStats, watchDms } from '../core/typing'
import { replaceHash } from '../core/nav'
import { appGroupPath, startAppGroups } from '../core/appgroups'
import { lazy, Suspense, useEffect, useState } from 'react'
import { belfrySignOut, endSession, logoutIfDue, logoutLater, revokeWith, clearSession, demoSession, finishSignIn, openAfterSignIn, pendingInvite, setOpenAfterSignIn, setPendingInvite, startSignIn, takeInviteFromUrl, loadSession, makeSigner, signerCalls, signerCallsIn, setGuestInfo, guestInfo, type Session } from '../core/auth'
import { closeJoin, openingNow, reading, setOpening, useGuestMode } from '../core/guestmode'
import { GuestJoinHost, MemberInviteScreen, MemberNameScreen, OpeningScreen } from './GuestJoin'
import { nameNext } from '../core/guestjoin'
import { SIGNED_IN_AS, startAt, takeSignedInAs } from '../core/signedin'
import { releaseApplicantKey } from '../core/direct'
import type { SignedIn } from '../core/guestjoin'
import { CheckIcon } from './icons'
import { loadAccessInfo, onAccessInfo } from '../core/access'
import { waitingItems, wipe } from '../core/db'
import { claimDatabase } from '../core/owner'
import { endHere } from '../core/signout'
import { accounts, activeId, discardActiveFor, dropSlot, keysOnlyIn, leave, markIn, noteAccount, sweep, takenHere, unmark, outboxCountOf, readOf, slotAge, takeAlready } from '../core/accounts'
import { roleBadge } from '../core/roles'
import { displayName, profiles, nameOf, eventByCoord, eventOfGroup, setEncryptedHere } from '../core/model'
import { createChannel, createPod } from '../core/actions'
import { hasEvent, loadAll, outboxItems, status, useVersion } from '../core/store'
import { all as allEvents } from '../core/store'
import { testAllowHttpFiles } from '../core/convtodos'
import { allowTestFiles } from '../core/expenses'
import { enqueue, isLocalOnly, isUnsent, joinWithAccount, me, start, stop } from '../core/sync'
import { BELFRY, PLACE, TEST_RELAYS, THEME, getBackend, PRIMARY, ownOrigin, ownPath } from '../config'
import { startRequests } from '../core/requests'
import { loadRoles } from '../core/roles'
import { addedNotices as sealedNotices, askNow, testSignRoster, chainOf, deviceIn, devicePub, expectSealed, freshStart, keyCount, isSealedConv, readyChain, setSealedUsername, startSealed, takeLinkSecret } from '../core/sealedrt'
import { itWasMe } from '../core/sealed'
import { eventLinkFromUrl, pendingApplication, setPendingApplication, ticketLinkFromUrl, sendUnsentApplication, takeWelcomeBack, unsentApplication } from '../core/events'
import { groupsKey, setMyAddress, startDms } from '../core/dm'
import { startReadState } from '../core/readstate'
import { fmtDay, fmtTime, go, useRoute } from './common'
import { Logo, dropCode, OpenInvite, MembershipScreen, WelcomeScreen } from './Login'
import { placesOn } from './Places'
import { cardNow, hashtagSlug, setDemoMake, takeCardFromUrl } from '../core/cards'
import { deviceSecret, encLastKeys, knownBelfryKey, onClosing, encProbe, encTest, encWhy, typingWhy, onRemoved, removedNow, shareWith, startEnc } from '../core/enc/runtime'
import { testFormat3 } from '../core/access'
import { UndoBar } from './Requests'
import { AllowPrompt, FreshElsewherePrompt } from './Sealed'
import { CardScreen } from './Card'
import { Shell } from './panes/Shell'
import { welcomeDue } from './Charter'
import { askWhileClosed, closedAtStart, closeHere, forgetRemoved, noteRemoved, takeRemoved, takeSeat } from '../core/closed'
import { waits } from '../core/waits'
import { onlyDevice } from '../core/sealed'
import { appInFront, HERE } from '../core/scope'

const EventJoinScreen = lazy(() => import('./Events').then((m) => ({ default: m.EventJoinScreen })))
const EventWaitScreen = lazy(() => import('./Events').then((m) => ({ default: m.EventWaitScreen })))
const eventPath = (e: { d: string; slug?: string }) => 'events/' + encodeURIComponent(e.slug || e.d)

// demo: a card's claim makes its group or topic here, as the belfry's groups key would
// (as the cards server does, Belfry 7bfa781: a topic's name is its hashtag, about "<topic> · <description>",
// and it is announced in general with ["t","new-topic"], ["channel", <hashtag>])
if (getBackend() === 'demo') setDemoMake(async (kind, f) => {
  if (kind !== 'topic') return createPod(f.title.trim(), f.about.trim(), 'general', { closed: false, prompt: '' })
  const tag = hashtagSlug(f.hashtag), about = f.about.trim() // (Cards v87: the hashtag is the name, the description the about)
  const id = await createChannel(tag, about, tag)
  await enqueue('groups', { kind: 9, tags: [['h', 'general'], ['t', 'new-topic'], ['channel', tag]], content: `# New topic: #${tag} · ${about}\n${ownOrigin()}${ownPath()}#/c/${tag}` })
  return id
})

type Phase = { p: 'loading' } | { p: 'slow' } | { p: 'out'; error?: string } | { p: 'in'; s: Session }

/** encrypted/removed-device: one full screen; this device's messages and keys are already gone. */
function RemovedScreen({ r }: { r: { at: number; by?: string; others?: boolean } }) {
  const when = r.at ? `${fmtDay(new Date(r.at * 1000)).toLowerCase()} at ${fmtTime(r.at)}` : ''
  return (
    <div className="screen login removed-device" role="alert">
      <h2>This device was removed</h2>
      <p>{r.by ? `${r.by} removed it` : 'Another of your devices removed it'}{when ? ` ${when}` : ''}. Your messages were deleted from this device.{r.others ? ' They’re still on your other devices.' : ''}</p>
      <button className="btn" onClick={() => { forgetRemoved(); location.hash = ''; location.reload() }}>Sign in again</button>
    </div>
  )
}

export function App() {
  const [phase, setPhase] = useState<Phase>({ p: 'loading' })
  // another of my devices removed this one (§16.6): its data goes at once, then one screen
  const [removedHere, setRemovedHere] = useState(() => removedNow() ?? (takenHere() ? null : takeRemoved()))
  // another account of this browser cleared itself, and the one signed in opened: a line over it, not the whole screen, which would read as
  // if THIS one had been removed
  useEffect(() => { if (takenHere() && takeRemoved()) { forgetRemoved(); notice('Another account was removed from this browser: its messages here were deleted.') } }, [])
  useEffect(() => onRemoved(() => void (async () => {
    const r = removedNow(); if (r) noteRemoved(r) // (said also when the page starts again meanwhile)
    await endHere(undefined, true) // (the belfry knows: another device removed this one)
    document.documentElement.classList.remove('signing-out')
    setRemovedHere(removedNow())
  })()), [])
  // a closed account asks one thing: did its owner remove this device after all?
  useEffect(() => {
    const ask = () => { if (appInFront()) void askWhileClosed() }
    const t = setTimeout(ask, 800), every = setInterval(ask, 5 * 60e3)
    document.addEventListener('visibilitychange', ask); addEventListener('online', ask)
    return () => { clearTimeout(t); clearInterval(every); document.removeEventListener('visibilitychange', ask); removeEventListener('online', ask) }
  }, [])
  // signed out from elsewhere, but not removed by the person: closed, nothing cleared (core/closed.ts)
  useEffect(() => onClosing((why, at) => void (async () => {
    const pk = me()
    if (!pk) return
    const w = await Promise.race([waits(), new Promise<string[]>((r) => setTimeout(() => r([]), 2000))]).catch(() => []), only = onlyDevice() || encLastKeys()
    stop()
    await closeHere({ pk, why, at, waits: w.slice(0, 50), only, name: profiles().get(pk)?.name }, deviceSecret(), knownBelfryKey())
  })()), [])
  useSignedOut(phase.p === 'out' || !!removedHere)
  const backend = getBackend()
  const [signInFirst, setSignInFirst] = useState(false)
  const [, setCardTick] = useState(0)

  useEffect(() => {
    void (async () => {
      takeCardFromUrl() // a printed card (#/g/<id>): kept until it is dealt with
      takeInviteFromUrl() // a guest link (#/join/<token>): kept until it is used
      takeLinkSecret() // Link a phone (sealed.md §5.2): #l=<secret>, kept until this device has asked
      // back from the village sign-in page?
      try {
        const fresh = await finishSignIn()
        if (fresh) {
          if (!await makeRoom(fresh)) return
          return setPhase({ p: 'in', s: fresh })
        }
      } catch (e) {
        return setPhase({ p: 'out', error: plainError(e) })
      }
      // Offline first: a stored session opens straight into the app, from cache.
      // (a database that doesn't answer in 2 s, held by another page, never leaves the page blank: nobody known on this
      // slot, the start screen; somebody known, a line that says it is opening)
      let answered = true
      const slow = setTimeout(() => setPhase(takenHere() ? { p: 'slow' } : { p: 'out' }), 2000)
      let s = await loadSession().catch(() => { answered = false; return undefined }) // (no database at all: a private window of an old browser)
      clearTimeout(slow)
      if (s && !takenHere()) markIn() // (signed in before the slots knew it)
      if (s && s.backend !== backend && s.backend !== 'demo') {
        // an address with ?backend=demo opened where a real account is signed in: a link never costs anybody anything. As it was
        try { localStorage.setItem('osv-backend', 'belfry') } catch { /* private mode */ }
        const q = new URLSearchParams(location.search); q.delete('backend')
        location.replace(location.pathname + (String(q) ? '?' + q : '') + location.hash)
        return
      }
      if (s && s.backend !== backend) {
        // from the demo to the belfry: the demo's own things go (never mix the two event logs)
        await clearSession()
        await wipe()
        s = undefined
      }
      // a guest link and nobody signed in: the loading screen from here until its channel is drawn
      if (!s && answered && !(await closedAtStart().catch(() => undefined))) unmark() // the database is the truth: a mark without a session never keeps anybody out
      if (!s && backend === 'belfry' && logoutIfDue()) return // signed out without a connection last time
      sweep() // databases of accounts signed out before, that another page still had open then
      if (!s && pendingInvite()) setOpening({})
      setPhase(s ? { p: 'in', s } : { p: 'out' })
    })()
  }, [])
  useGuestMode()

  /** Somebody signs in on this page: the slot is theirs from here on (accounts.ts), with nothing of another account in it.
   *  False: another tab signed somebody in on it meanwhile; this page starts again as the browser stands. */
  const makeRoom = async (s: Session): Promise<boolean> => {
    const seat = await takeSeat(s, async () => s.pubkey ?? (await makeSigner(s, false)).pubkey)
    if (seat === 'no') { await revokeWith(s); leave() } // the session just made would stay a device nobody uses
    return seat === 'here' // ('moved': this page is starting again on the account's own slot)
  }
  const enter = async (s: Session) => { if (await makeRoom(s)) setPhase({ p: 'in', s }) }
  // a start screen, and in another tab somebody signs in here: this tab opens as they
  useEffect(() => {
    if (phase.p !== 'out') return
    const before = takenHere() // (a database that couldn't be read says nothing about a mark that was there already)
    const look = () => { if (!before && takenHere()) leave() }
    addEventListener('storage', look); addEventListener('focus', look); document.addEventListener('visibilitychange', look)
    return () => { removeEventListener('storage', look); removeEventListener('focus', look); document.removeEventListener('visibilitychange', look) }
  }, [phase.p])

  // signed in from the start screen (Log in, or this browser's application accepted): in the
  // chat at once, no reload; "Signed in as <address>" for 3 s
  const directIn = async (r: SignedIn) => {
    try { sessionStorage.setItem(SIGNED_IN_AS, r.address) } catch { /* private mode */ }
    if (location.pathname === '/apply') history.replaceState(history.state, '', '/' + location.search + location.hash)
    // Preserve an existing deep link (#/c/<id>/m/…, #/dm/…, #/events/…, #/u/…) when signing in from a notification/email link
    const deep = /^#\/(c|dm|events|u|cal)\//.test(location.hash)
    if (!pendingInvite() && !deep) replaceHash(r.open ? `#/c/${encodeURIComponent(r.open)}` : '#/c/general')
    await enter(r.session)
  }

  const signOut = async () => {
    const waits = (await Promise.race([waitingItems(), new Promise<null>((r) => setTimeout(() => r(null), 1500))]).catch(() => null) ?? outboxItems()).filter(isUnsent).length
    if (waits && !confirm(`${waits === 1 ? '1 message is' : `${waits} messages are`} not sent yet and will be lost. Sign out anyway?`)) return
    const s = phase.p === 'in' ? phase.s : undefined
    // this device's session ends in the signer too (its key can sign nothing any more); then nothing of the account stays on the
    // device, in any tab (signout.ts), and the next sign-in starts from a new key
    const { told, another } = await endHere(() => s ? endSession(s) : Promise.resolve(true))
    location.hash = ''
    if (s?.backend === 'belfry' && !another && !HERE) { if (told && navigator.onLine) return belfrySignOut(s); logoutLater() }
    location.reload()
  }

  // taken off the app for all communities: asked there already (multi/Shell.tsx)
  setLeave(phase.p === 'in' ? () => endHere(() => endSession(phase.s), true).then((r) => r.told) : null)

  // An address proven in guest mode had an account that holds its own key (409 taken): this
  // guest session goes, and the person signs in; the channel opens after.
  const signInInstead = async (channel: string, moved: boolean) => {
    const s = phase.p === 'in' ? phase.s : undefined
    closeJoin()
    await endHere(s && !moved ? () => endSession(s) : undefined, true) // (moved: the belfry closed the guest account itself)
    if (s?.backend === 'demo') { location.hash = ''; return location.reload() }
    setOpenAfterSignIn(channel)
    if (HERE) { location.hash = ''; return location.reload() } // its start screen: Log in, by code
    await startSignIn()
    await new Promise(() => { /* the page is leaving: the button stays busy */ })
  }

  // The loading screen of a guest link stays mounted from the link to the channel (the same
  // element over whatever comes under it), so nothing blinks in between.
  const op = openingNow()
  const veil = op ? <OpeningScreen name={op.name} /> : null
  if (removedHere) return <RemovedScreen r={removedHere} />
  if (phase.p === 'loading') return veil
  if (phase.p === 'slow') return <div className="screen login" role="status"><Logo /><p>Opening your chat…</p><p className="hint">This takes longer than it should. If the chat is open in another tab, close that tab.</p></div>
  // a printed card opened by someone who isn't signed in: start its group, or its guest link
  if (phase.p === 'out' && cardNow() && !signInFirst && !phase.error)
    return <Suspense fallback={<div className="screen" />}><CardScreen id={cardNow()} onIn={directIn} onStarted={() => {}} onClose={() => setCardTick((n) => n + 1)}
      onInvite={() => { setOpening({}); setCardTick((n) => n + 1) }} /></Suspense>
  if (phase.p === 'out' && pendingInvite() && !signInFirst && !phase.error)
    return <>{veil}<OpenInvite token={pendingInvite()} backend={backend} onSignIn={() => setSignInFirst(true)}
      onJoined={enter} /></>
  // a ticket's QR opened by someone who isn't signed in: the event's public page
  if (phase.p === 'out' && !HERE && ticketLinkFromUrl()) {
    location.replace(`https://${BELFRY.domain}/events/${encodeURIComponent(ticketLinkFromUrl())}`)
    return null
  }
  // an event's URL opened in the chat by someone with no account: the event, RSVP or apply
  if (phase.p === 'out' && eventLinkFromUrl() && !signInFirst && !phase.error)
    return <Suspense fallback={<div className="screen" />}><EventJoinScreen link={eventLinkFromUrl()} backend={backend} onSignIn={() => { setPendingEvent(eventLinkFromUrl()); startAt('login'); setSignInFirst(true) }}
      onApply={() => { setPendingEvent(eventLinkFromUrl()); startAt('apply'); setSignInFirst(true) }}
      onJoined={enter}
      onDemo={(name) => void enter(demoSession(`${name.toLowerCase().replace(/[^a-z0-9]+/g, '.') || 'guest'}@example.org`))} /></Suspense>
  if (phase.p === 'out') return <WelcomeScreen invited={!!pendingInvite()} backend={backend} error={phase.error} onDemo={(email) => enter(demoSession(email))} onIn={directIn} />
  return <>{veil}<Village key={phase.s.bunkerUrl ?? phase.s.email} session={phase.s} onSignOut={signOut} onSignIn={signInInstead} /></>
}

function Village({ session, onSignOut, onSignIn }: { session: Session; onSignOut: () => void; onSignIn: (channel: string, moved: boolean) => Promise<void> }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [, setTick] = useState(0)
  useEffect(() => onAccessInfo(() => setTick((t) => t + 1)), [])
  // the groups relay's own key (metadata pinned to it): once the sync has started (before that it counts as local),
  // and again later if still unknown
  useEffect(() => {
    const t1 = setTimeout(() => void loadRelaySelf(), 1200)
    const t2 = setTimeout(() => { if (!relaySelf()) void loadRelaySelf() }, 10_000)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [session])
  // my role from the belfry (whois), at start and back in the app: never the guest view for a member (myrole.ts)
  useEffect(() => {
    const ask = () => { if (appInFront()) void refreshMyRole() } // (also behind another community: who I am decides how I write there)
    const t = setTimeout(ask, 1500)
    document.addEventListener('visibilitychange', ask)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', ask) }
  }, [session])
  useEffect(() => {
    let cancelled = false, lists = false, offMember = () => {}
    void (async () => {
      try {
        const signer = await makeSigner(session)
        if (cancelled) return
        await claimDatabase(signer.pubkey) // whose it is, before anything of it is shown, signed or sent (owner.ts)
        if (cancelled) return
        await loadAll()
        if (cancelled) return
        await start(signer, { localOnly: session.backend === 'demo' && !TEST_RELAYS })
        // signed in from the start screen: the applicant key leaves its slot once the saved
        // session has signed (a dead tab before this is still let in by /apply/status)
        void signer.sign({ kind: 27235, content: '', created_at: Math.floor(Date.now() / 1000), tags: [['u', 'belfry:session-check']] }).then(() => releaseApplicantKey(session.clientSecret), () => {})
        // direct messages and e-mail (dm.ts); my address is my name@domain
        setMyAddress(session.membership.nip05 ?? profiles().get(signer.pubkey)?.nip05 ?? (session.backend === 'demo' ? `${(session.email ?? 'me').split('@')[0]}@${PRIMARY}` : undefined))
        void startReadState() // what I read, shared across my devices (before startDms: it reads the marks)
        void startReceipts() // group receipts (docs/receipts.md §2): the ticks under my channel messages
        void startSettings() // my settings across my devices (belfry:settings: read receipts, §5)
        void startPrivReceipts() // private receipts, sending (§3): my 8576 in people conversations and private groups
        // sealed conversations (docs/sealed.md): this sign-in's device key is the session's client
        // key; members and admins only, never a guest session (§5.1). Sends wait until it has loaded.
        // encrypted conversations, format 3 (docs/encrypted.md): every chat session is a device, a
        // guest's too (the lead's ruling, the review's P1.1); read always, written when belfry.json says 3
        // (never for a guest's session: guests aren't on the community relay's whitelist; the lead, 2026-11-23)
        // Both at the start, or at the moment a guest becomes a member (myrole.ts onMember), once.
        const mayRun = () => (session.backend === 'belfry' || TEST_RELAYS) && !!session.clientSecret && !guestInfo()
        let runs = false
        const runEnc = () => {
          runs = true
          // a guest's "nothing is encrypted here" ends now, before the keys of this device are read: a group seen private here must not get a
          // plain message in between (belfry-encryption, 27 Dec). A member who becomes a guest keeps this running: only ever more encrypted
          setEncryptedHere(undefined)
          void startEnc(session.clientSecret!)
          if (TEST_RELAYS) { testAllowHttpFiles(); allowTestFiles() }
          if (TEST_RELAYS) Object.assign(window, { __log: () => allEvents(me()), __send: (kind: number, content: string, tags: string[][]) => enqueue('groups', { kind, content, tags }), __enc: { state: encTest, format3: testFormat3, why: encWhy, probe: encProbe, relaySelf, typing: typingWhy, typingStats, share: (k: string) => shareWith({ device: k, at: 0, reader: false }, () => {}).then(() => 'shared', (e) => String((e as Error).message)) } })
          expectSealed()
        }
        const runSealed = () => {
          setSealedUsername((session.membership.nip05 ?? profiles().get(signer.pubkey)?.nip05 ?? '').split('@')[0])
          void startSealed(session.clientSecret!)
          // tests against a local relay only (sealedwire.cjs): public facts, never a secret
          if (TEST_RELAYS) Object.assign(window, { __sealed: { device: devicePub, inHead: deviceIn, ready: readyChain, sealed: isSealedConv, keys: keyCount, askNow, signRoster: testSignRoster, signerIn: signerCallsIn, signerCalls: () => signerCalls.map((c) => c.method), has: hasEvent, root: (pk: string) => chainOf(pk)?.rosters[0].id ?? '', fresh: (pk: string) => !!freshStart(pk), notices: () => sealedNotices().map((n) => n.device), itWasMe: (dev: string) => itWasMe(dev) } })
        }
        if (mayRun()) runEnc()
        else setEncryptedHere(() => false) // no runtime here (a guest, no device key): no key ever seen, nothing waits for it
        startDms()
        if (runs) runSealed()
        offMember = onMember(() => {
          if (cancelled || !mayRun()) return
          if (!runs) { runEnc(); runSealed() }
          if (THEME === 'belfry' && !reading() && !lists) { lists = true; void loadRoles(); startRequests() }
        })
        watchDms() // others typing to me (typing.ts): one live subscription on the community relay
        startGroupEntry() // a closed or private group I come into: read from its beginning
        startNames() // names never known: asked for, never a shortened npub
        startAppGroups() // EV-94: the names, faces and tags of applications' groups, worked out on this device
        void groupsKey()
        if (session.backend === 'demo') await import('../core/demo-setup').then((m) => m.installDemo())
        setReady(true)
        // the village's read-only state (admins, whether it needs a first admin)
        if (session.backend === 'belfry') void loadAccessInfo()
        // members' roles (roles.ts): shown next to names; not asked in guest mode
        // requests waiting for me (Requests.tsx) and the Membership settings
        if (THEME === 'belfry' && !reading() && !lists) { lists = true; void loadRoles(); startRequests() }
      } catch (e) {
        setOpening(null)
        setError(plainError(e))
      }
    })()
    return () => { cancelled = true; offMember(); stop() }
  }, [session.bunkerUrl, session.demoSecret])
  // this account's row in Accounts (who it is, its role); the same person signed in twice in two
  // slots: this new slot goes (its session ended) and the older one opens
  useVersion()
  const meP = ready ? profiles().get(me()) : undefined
  const badge = ready ? roleBadge(me()) : ''
  useEffect(() => {
    if (!ready) return
    const dups = noteAccount({ pubkey: me(), email: session.email, name: meP?.name, picture: meP?.picture, label: guestInfo() ? 'Guest' : badge || 'Member' })
    if (!dups.length) return
    // the slot that was there first stays; every other slot of the same person goes, its session ended
    const all = [...dups, accounts().find((a) => a.id === activeId())!].filter(Boolean)
    const keep = all.reduce((a, b) => (slotAge(a.id) <= slotAge(b.id) ? a : b))
    void (async () => {
      // a slot with unsent writes stays until they went out (a merge never loses a message)
      for (const d of dups) if (d.id !== keep.id && !(await outboxCountOf(d)) && !(await keysOnlyIn(d, keep))) { const s = await readOf<Session>(d, 'session'); if (s) await revokeWith(s); await dropSlot(d.id) }
      if (keep.id === activeId() || await keysOnlyIn(accounts().find((a) => a.id === activeId())!, keep)) return
      if (session.backend === 'belfry') await endSession(session)
      discardActiveFor(keep.id, keep.name || keep.email || meP?.name || 'this account')
    })()
  }, [ready, meP?.name, meP?.picture, badge]) // eslint-disable-line react-hooks/exhaustive-deps
  // A guest link just used: the loading screen stays until the channel can be drawn in full (the
  // relay let this key in and sent what it has, or said no), at most 10 s more.
  useGuestMode()
  const opening = !!openingNow()
  useEffect(() => {
    if (!opening || !ready) return
    if (isLocalOnly() || status.access !== 'unknown') return setOpening(null)
    const t = setTimeout(() => setOpening(null), 10_000)
    return () => clearTimeout(t)
  }, [opening, ready, status.access])

  const route = useRoute()
  const [card, setCard] = useState(cardNow)
  // a card's address opened while the app runs (a link in a message, the address bar)
  useEffect(() => { if (route[0] === 'g' && route[1]) { const c = takeCardFromUrl(); if (c) setCard(c) } }, [route[0], route[1]])
  // EV-94: an application's group opens as the application, from anywhere (never the plain group)
  const appPath = (route[0] ?? 'c') === 'c' && route[1] && !route[2] ? appGroupPath(route[1]) : undefined
  useEffect(() => { if (appPath) replaceHash('#/' + appPath) }, [appPath])
  // an event's chat has the event's own address: its slug when it has one (Xavier, 2026-11-18:
  // "Always use the custom slug if one is set as a general rule"), never #/c/ev-<d>
  // (older events too, lead 2026-11-20); an old #/cal/<coord> address moves to the event's link
  const evRoute = route[0] === 'c' && route[1] && /^(ev|ws)-/.test(route[1]) && (!route[2] || route[2] === 'm') ? eventOfGroup(route[1])
    : route[0] === 'cal' && route[1] ? eventByCoord(route[1]) : undefined
  useEffect(() => {
    if (evRoute) replaceHash('#/' + eventPath(evRoute) + (route[0] === 'c' && route[2] === 'm' && route[3] ? '/m/' + route[3] : ''))
  }, [evRoute?.coord, evRoute?.slug, route[0], route[2], route[3]]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (status.access === 'ok') dropCode() }, [status.access]) // in: a saved code is spent
  // a guest link opened while signed in (or kept while signing in): this account gets the channel
  const [joined, setJoined] = useState('')
  useEffect(() => {
    if (!ready) return
    const token = takeInviteFromUrl() || pendingInvite()
    if (!token) return
    setPendingInvite('')
    if (session.backend === 'demo') { setJoined('You joined # general'); go('c/general'); return }
    joinWithAccount(token).then(
      ({ channel, already }) => { go('c/' + encodeURIComponent(channel)); setJoined(already ? '' : `You joined # ${nameOf(channel)}`) },
      (e) => setJoined(plainError(e)),
    )
  }, [ready, route.join('/')])
  useEffect(() => { if (!joined) return; const t = setTimeout(() => setJoined(''), 6000); return () => clearTimeout(t) }, [joined])
  // just signed in by a guest's code: "Signed in as <address>" for 3 s (said once)
  const [signedAs, setSignedAs] = useState(takeSignedInAs)
  // a second sign-in of the same person opened the account already here (accounts.ts)
  useEffect(() => { const a = takeAlready(); if (a) setJoined(`You’re already signed in as ${a}.`) }, [])
  // read on each render: a member link sets it while the app runs (the demo doesn't reload)
  const [, nameTick] = useState(0)
  const askName = session.backend === 'demo' || session.bunkerUrl ? nameNext() : null
  useEffect(() => { if (!signedAs) return; const t = setTimeout(() => setSignedAs(''), 3000); return () => clearTimeout(t) }, [signedAs])
  // signed in from an event's page: back to it; an application that got a place: done waiting
  useEffect(() => {
    if (!ready) return
    const link = pendingEvent()
    if (link) { setPendingEvent(''); go('events/' + encodeURIComponent(link)) }
    // signed in after guest mode said "you have an account": the channel they were reading
    const ch = openAfterSignIn()
    if (ch) { setOpenAfterSignIn(''); go('c/' + encodeURIComponent(ch)) }
  }, [ready])
  useEffect(() => { if (status.access === 'ok' && pendingApplication()) setPendingApplication(null) }, [status.access])
  // EV-70: the request of someone new (after their code) goes at once and is tried again until the
  // belfry has it (core/events.ts sendUnsentApplication); "Welcome back" when the code found an account
  useEffect(() => {
    if (!ready) return
    const w = takeWelcomeBack()
    if (w) setJoined(`Welcome back${w.name ? `, ${w.name}` : ''}. You are signed in with ${w.email}.`)
    let gone = false
    const tryNow = async () => { if (!gone && unsentApplication() && !unsentApplication()?.refused) await sendUnsentApplication() }
    void tryNow()
    const iv = setInterval(() => void tryNow(), 30_000)
    window.addEventListener('online', tryNow)
    return () => { gone = true; clearInterval(iv); window.removeEventListener('online', tryNow) }
  }, [ready])
  const toast = <>{joined ? <div className="toast" role="status"><span>{joined}</span><button onClick={() => setJoined('')}>OK</button></div> : null}{notices().slice(-1).map((t) => <div key={t} className="toast" role="alert"><span>{t}</span><button onClick={() => dismissNotice(t)}>OK</button></div>)}{signedAs ? <div className="toast signed-as" role="status"><CheckIcon /><span>Signed in as {signedAs}</span></div> : null}<GuestJoinHost onSignIn={onSignIn} /><UndoBar /></>
  if (opening) return null // under the guest link's loading screen: nothing else is drawn
  if (error)
    return (
      <div className="screen login">
        <h2>{THEME === 'belfry' ? "Can't reach your key" : "Can't reach your village key"}</h2>
        <p>{error}</p>
        <button className="btn" onClick={() => location.reload()}>Try again</button>
        <div style={{ height: 12 }} />
        <button className="btn ghost" onClick={onSignOut}>Sign out</button>
      </div>
    )
  if (!ready) return <div className="screen login"><p>Opening {PLACE}…</p></div>
  // someone who applied to an event before having anything here: the relay doesn't know them yet
  if (status.access === 'denied' && pendingApplication())
    return <Suspense fallback={<div className="screen" />}><EventWaitScreen title={pendingApplication()!.title} welcome={pendingApplication()!.welcome} onSignOut={onSignOut} /></Suspense>
  if (status.access === 'denied')
    return <MembershipScreen session={session} reason={status.accessReason} onSignOut={onSignOut} />

  // a member link, not used yet: log in or sign up, no channel behind it (#issues 2026-11-18)
  if (reading() && guestInfo()?.member) return <>{toast}<MemberInviteScreen /></>

  // the places (Places.tsx): the app starts on Home; #/town opens the town channel I was in
  const places = placesOn()
  // chat.<domain>/login/<username> opened while signed in: nothing to do, stay where I was
  if (route[0] === 'login') { replaceHash('#/home'); return null }
  // a member link just used: their name and username first (board onboarding/member-link-name)
  if (places && askName && !reading()) return <MemberNameScreen email={askName.email} onDone={() => nameTick((x) => x + 1)} />
  if (places && welcomeDue() && route[0] !== 'welcome' && !card) { replaceHash('#/welcome'); return null }
  if (card) return <>{toast}<Suspense fallback={<div className="screen" />}><CardScreen id={card} signedIn={profiles().get(me())?.name || session.email || displayName(me())} signedEmail={session.email || profiles().get(me())?.nip05 || undefined} onSignOut={onSignOut} onIn={() => {}}
    onInvite={(g) => { setCard(''); go('c/' + encodeURIComponent(g)) }} onStarted={(g) => { setCard(''); go('c/' + encodeURIComponent(g)) }} onClose={() => setCard('')} /></Suspense></>
  return (
    <Shell session={session} onSignOut={onSignOut}>
      {toast}
      <AllowPrompt />
      <FreshElsewherePrompt email={session.email} />
    </Shell>
  )
}

const EVENT_KEY = 'belfry-event-open'
const pendingEvent = () => { try { return localStorage.getItem(EVENT_KEY) ?? '' } catch { return '' } }
const setPendingEvent = (link: string) => { try { if (link) localStorage.setItem(EVENT_KEY, link); else localStorage.removeItem(EVENT_KEY) } catch { /* private mode */ } }
