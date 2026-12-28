// New message over all communities (Xavier, 28 Dec; boards multi/new-message …, new-group …): the contacts of every community with a
// search; somebody else by e-mail or Nostr address. One chosen: the conversation. Several of one community: a group there. The shell
// asks each community's page only about its own people and addresses (wire.ts 'who', 'group').
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckIcon, ChevronDownIcon, GlobeIcon, HandIcon, LockIcon, MailIcon } from '../ui/icons'
import { hasWords } from '../ui/PullSearch'
import { cleanWho, type Community } from './places'
import type { Face, Feed, Join, Told, Who } from './wire'

type Ask = (domain: string, m: { t: 'who'; a: string } | { t: 'group'; name: string; join: Join; people: string[] }, ms?: number) => Promise<Told & { t: 'answer' } | null>
interface Pick { key: string; kind: 'member' | 'outside' | 'mail'; of: Community; /** a key, or an e-mail address */ id: string; name: string; face?: Face; guest?: boolean; /** under the name, instead of the community's */ line?: string }
const FROM = 'belfry-app:from'
const NPUB = /^npub1[02-9ac-hj-np-z]{58}$/, MAIL = /^[^@\s]+@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})$/i, HOSTNAME = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i
const first = (n: string) => (MAIL.test(n) ? n : n.split(/\s+/)[0])
const and = (l: string[]) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l.at(-1))

export function NewMessage({ inside, feeds, ask, open, onClose, FaceOf, Mark }: { inside: Community[]; feeds: Map<string, Feed>; ask: Ask; open: (domain: string, to: string, say?: string) => void; onClose: () => void
  FaceOf: (p: { f?: Face; size?: number }) => ReactNode; Mark: (p: { c: Community; size?: number }) => ReactNode }) {
  const [q, setQ] = useState(''), [picks, setPicks] = useState<Pick[]>([]), [naming, setNaming] = useState(false)
  const field = useRef<HTMLInputElement>(null), box = useRef<HTMLDialogElement>(null)
  useEffect(() => { box.current?.showModal(); field.current?.focus(); return () => box.current?.close() }, [])
  // a phone's keyboard covers the page's lower part (iOS doesn't make the page shorter): the sheet ends above it, Create too
  useEffect(() => {
    const v = window.visualViewport
    if (!v) return
    const fit = () => { const d = box.current; if (d) { const covered = innerHeight - v.height - v.offsetTop; d.style.height = covered > 80 && innerWidth < 900 ? `${Math.round(v.height + v.offsetTop - 24)}px` : '' } }
    v.addEventListener('resize', fit); v.addEventListener('scroll', fit)
    return () => { v.removeEventListener('resize', fit); v.removeEventListener('scroll', fit) }
  }, [])
  const contacts = useMemo(() => inside.flatMap((of) => (feeds.get(of.domain)?.rows.members ?? []).filter((r) => !r.me).map((r): Pick => ({ key: of.domain + ' ' + r.id, kind: 'member', of, id: r.id, name: r.title, face: r.face, guest: r.guest }))).sort((a, b) => a.name.localeCompare(b.name) || a.of.name.localeCompare(b.of.name)), [inside, feeds])
  const recent = useMemo(() => inside.flatMap((of) => (feeds.get(of.domain)?.rows.dm ?? []).filter((r) => /^n:[0-9a-f]{64}$/.test(r.id) && r.face?.icon !== 'note').map((r) => ({ at: r.at ?? 0, p: { key: of.domain + ' ' + r.id.slice(2), kind: 'member', of, id: r.id.slice(2), name: r.title, face: r.face, guest: r.guest } as Pick }))).sort((a, b) => b.at - a.at).slice(0, 3).map((x) => x.p), [inside, feeds])

  // ---- an address: who it is, asked of the community it names when that is one of mine, else of the one I write from
  const a = q.trim().toLowerCase(), isMail = MAIL.test(a), isAddress = isMail || NPUB.test(a) || HOSTNAME.test(a)
  const mine = inside.filter((c) => feeds.get(c.domain)?.mail)
  const [fromAt, setFromAt] = useState(() => { try { return localStorage.getItem(FROM) ?? '' } catch { return '' } })
  const from = mine.find((c) => c.domain === fromAt) ?? mine[0] ?? inside[0]
  const setFrom = (d: string) => { setFromAt(d); try { localStorage.setItem(FROM, d) } catch { /* private mode */ } }
  const home = isMail ? inside.find((c) => c.domain === MAIL.exec(a)![1]) : undefined, asked = home ?? from
  const [round, setRound] = useState(0), [got, setGot] = useState<{ q: string; who: Who } | null>(null), [asMail, setAsMail] = useState('')
  useEffect(() => {
    if (!isAddress || !asked) return
    let live = true
    setGot(null)
    const t = setTimeout(() => void ask(asked.domain, { t: 'who', a }, 15_000).then((r) => { if (live) setGot({ q: a + asked.domain, who: r?.who ? cleanWho(r.who) : { is: 'failed' } }) }), 450)
    return () => { live = false; clearTimeout(t) }
  }, [a, isAddress, asked?.domain, round]) // eslint-disable-line react-hooks/exhaustive-deps
  const who = isAddress && asked && got?.q === a + asked.domain ? got.who : undefined
  const letter: Pick | undefined = isMail && from && mine.includes(from) ? { key: 'mail ' + a, kind: 'mail', of: from, id: a, name: a, line: 'An e-mail conversation' } : undefined
  // an e-mail only when nobody answers to it, or when the person says so: never because an answer didn't come
  const mailOk = !!letter && (who?.is === 'nobody' || (who?.is === 'off' && isMail) || asMail === a)
  const found: Pick | undefined = who?.is === 'member' || who?.is === 'outside' ? { key: asked!.domain + ' ' + who.pk, kind: who.is, of: asked!, id: who.pk, name: who.name || who.nip05 || a, face: who.face, guest: who.guest, line: who.nip05 || (who.is === 'outside' ? 'On Nostr' : undefined) } : undefined
  const one = asMail === a ? letter : found ?? (mailOk ? letter : undefined) // what the typed address stands for

  const has = (p: Pick) => picks.some((x) => x.key === p.key)
  const toggle = (p: Pick) => { setPicks((l) => (l.some((x) => x.key === p.key) ? l.filter((x) => x.key !== p.key) : [...l, p])); setQ(''); setAsMail(''); field.current?.focus() }
  const chosen = one && !has(one) ? [...picks, one] : picks // (an address typed and known counts without a tap)

  // ---- can these write together?
  const homes = [...new Map(chosen.map((p) => [p.of.domain, p.of])).values()]
  let stop: ReactNode = null
  if (chosen.length > 1) {
    const alone = chosen.find((p) => p.kind !== 'member')
    if (alone) stop = alone.kind === 'mail' ? 'An e-mail address can’t be added to a group yet.' : `${first(alone.name)} is outside your communities and can’t be added to a group yet.`
    else if (homes.length > 1) {
      const by = homes.map((c) => { const l = chosen.filter((p) => p.of.domain === c.domain); return `${and(l.map((p) => first(p.name)))} ${l.length > 1 ? 'are' : 'is'} in ${c.name}` })
      // the same name in one of those communities: maybe the one that was meant
      const swap = homes.flatMap((c) => chosen.filter((p) => p.of.domain !== c.domain).flatMap((p) => contacts.filter((x) => x.of.domain === c.domain && x.name === p.name && !has(x)).slice(0, 1).map((x) => ({ p, x }))))[0]
      stop = <>{by.join(', ')}. A group across communities isn’t possible yet.{swap && <button type="button" className="link" onClick={() => setPicks((l) => l.map((y) => (y.key === swap.p.key ? swap.x : y)))}>There is also a {swap.x.name} in {swap.x.of.name} · Use</button>}</>
    } else if (!feeds.get(homes[0].domain)?.makes) stop = `You are a guest in ${homes[0].name} and can’t make a group there.`
  }
  const ready = chosen.length > 0 && !stop
  const next = () => {
    if (!ready) return
    if (chosen.length > 1) { setPicks(chosen); setQ(''); setNaming(true); return }
    const p = chosen[0]
    open(p.of.domain, 'dm/' + encodeURIComponent((p.kind === 'mail' ? 'm:' : p.kind === 'outside' ? 'x:' : 'n:') + p.id))
  }
  const row = (p: Pick, on = has(p)) => (
    <button key={p.key} type="button" role="checkbox" aria-checked={on} className="mn-row" onClick={() => toggle(p)}>
      {p.kind === 'mail' ? <span className="mn-mail"><MailIcon /></span> : <FaceOf f={p.face ?? { name: p.name }} size={34} />}
      <span className="t"><b>{p.name}</b><small>{p.kind !== 'mail' && <Mark c={p.of} size={14} />}{p.line ?? p.of.name}{p.guest ? ' · guest' : ''}</small></span>
      <span className={'mn-tick' + (on ? ' on' : '')} aria-hidden="true">{on && <CheckIcon />}</span>
    </button>)
  const list = q.trim() && !isAddress ? contacts.filter((p) => hasWords(p.name, q)) : contacts
  const [many, setMany] = useState(60)
  const notes = isAddress && who && (
    who.is === 'failed' && asMail !== a ? <div className="mn-note" role="status">{a} couldn’t be checked just now.<span><button type="button" className="link" onClick={() => setRound((n) => n + 1)}>Try again</button>{letter && <> · <button type="button" className="link" onClick={() => setAsMail(a)}>Send as e-mail</button></>}</span></div>
    : who.is === 'nobody' && !isMail ? <p className="hint mn-none" role="status">{NPUB.test(a) ? 'Nobody found for this address.' : `Nobody answers at ${a}.`}</p>
    : who.is === 'off' && !isMail ? <div className="mn-note" role="status">Messages to other Nostr addresses are off in {asked!.name}.</div>
    : (who.is === 'nobody' || who.is === 'off') && isMail && !letter ? <p className="hint mn-none" role="status">None of your communities gives you an e-mail address to write from.</p> : null)

  return (
    <dialog ref={box} className="mu-new" aria-labelledby="mn-title" onCancel={(e) => { e.preventDefault(); if (naming) setNaming(false); else onClose() }}>
      {naming ? <NewGroup people={chosen} of={homes[0]} me={feeds.get(homes[0].domain)?.me} ask={ask} open={open} back={() => setNaming(false)} FaceOf={FaceOf} Mark={Mark} /> : <>
        <div className="mn-bar"><button type="button" className="link" onClick={onClose}>Cancel</button><h1 id="mn-title">New message</h1><button type="button" className="link strong" disabled={!ready} onClick={next}>Next</button></div>
        <div className="mn-to" onClick={() => field.current?.focus()}>
          {picks.map((p) => <button key={p.key} type="button" className="mn-chip" aria-label={`Remove ${p.name}`} onClick={() => toggle(p)}>{p.kind === 'mail' ? <MailIcon /> : <FaceOf f={p.face ?? { name: p.name }} size={22} />}<span>{first(p.name)}</span> ×</button>)}
          <input ref={field} type="text" inputMode="email" aria-label="Search, or type an address or an e-mail" placeholder={picks.length ? '' : 'Search, or type an address or an e-mail'} autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} value={q}
            onChange={(e) => { setQ(e.target.value); setMany(60) }} onKeyDown={(e) => { if (e.key === 'Backspace' && !q && picks.length) setPicks((l) => l.slice(0, -1)); if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (q.trim() && !isAddress && list.length === 1) { if (!has(list[0])) toggle(list[0]) } else next() } }} />
        </div>
        <div className="scroll" onScroll={(e) => { const el = e.currentTarget; if (list.length > many && el.scrollHeight - el.scrollTop - el.clientHeight < 900) setMany((n) => n + 60) }}>
          {stop && <div className="mn-note" role="status">{stop}</div>}
          {isAddress ? <>
            {one ? <div className="mn-card">{row(one, true)}</div> : !who && <p className="hint mn-none" role="status"><i className="spinner small" /> Looking for {a}…</p>}
            {notes}
            {one && one.of === from && one.kind !== 'member' && <label className="mn-from"><span>From</span>{mine.length > 1 ? <><select aria-label="From" value={from.domain} onChange={(e) => setFrom(e.target.value)}>{mine.map((c) => <option key={c.domain} value={c.domain}>{feeds.get(c.domain)!.mail}</option>)}</select><ChevronDownIcon /></> : <span className="v">{feeds.get(from.domain)?.mail ?? from.name}</span>}</label>}
          </> : <>
            {!q.trim() && !picks.length && recent.length > 0 && <><h2>Recent</h2><div className="mn-card">{recent.map((p) => row(p))}</div></>}
            {list.length > 0 ? <><h2>Contacts</h2><div className="mn-card">{list.slice(0, many).map((p) => row(p))}</div></> : <p className="hint mn-none" role="status">{q.trim() ? `Nobody found for “${q.trim()}”.` : inside.some((c) => !feeds.has(c.domain)) ? 'Loading…' : 'No contacts yet. Type an e-mail address.'}</p>}
          </>}
        </div>
      </>}
    </dialog>
  )
}

const JOIN: [Join, string, string, ReactNode][] = [['private', 'Private', 'Only invited people', <LockIcon />], ['closed', 'Closed', 'Members apply to join', <HandIcon />], ['open', 'Open', 'Any member can join', <GlobeIcon />]]
function NewGroup({ people, of, me, ask, open, back, FaceOf, Mark }: { people: Pick[]; of: Community; me?: Face; ask: Ask; open: (domain: string, to: string, say?: string) => void; back: () => void; FaceOf: (p: { f?: Face; size?: number }) => ReactNode; Mark: (p: { c: Community; size?: number }) => ReactNode }) {
  const [name, setName] = useState(''), [join, setJoin] = useState<Join>(people.some((p) => p.guest) ? 'open' : 'private'), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const guests = people.some((p) => p.guest) // (they can't read an encrypted group: private ones today, closed ones soon)
  const field = useRef<HTMLInputElement>(null), going = useRef(false)
  useEffect(() => { field.current?.focus() }, [])
  const create = async () => {
    if (!name.trim() || going.current) return // (two quick taps: one group)
    going.current = true; setBusy(true); setError('')
    const r = await ask(of.domain, { t: 'group', name: name.trim(), join, people: people.map((p) => p.id) }, 30_000), g = r?.group
    if (!g?.to || !/^c\/[^/?#\s]{1,300}$/.test(g.to)) { going.current = false; setBusy(false); setError(r ? 'The group couldn’t be made. Try again.' : `No answer from ${of.name}. Look in Messages before you try again.`); return }
    open(of.domain, g.to, g.left > 0 ? `${g.left === 1 ? '1 person' : `${Math.round(g.left)} people`} couldn’t be added to ${name.trim()}. Add them from its menu.` : undefined)
  }
  return <form onSubmit={(e) => { e.preventDefault(); void create() }}>
    <div className="mn-bar"><button type="button" className="link" disabled={busy} onClick={back}>‹ Back</button><h1 id="mn-title">New group</h1><span /></div>
    <div className="scroll">
      <div className="mn-faces">{people.map((p) => <span key={p.key}><FaceOf f={p.face ?? { name: p.name }} size={52} /><small>{first(p.name)}{p.guest ? ' (guest)' : ''}</small></span>)}<span><FaceOf f={me ? { ...me, name: me.name || 'You' } : { name: 'You' }} size={52} /><small>You</small></span></div>
      <input ref={field} className="mn-name" aria-label="A name for the group" placeholder="A name for the group" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      <h2 id="mn-join">Who can join</h2>
      <div className="mn-card" role="radiogroup" aria-labelledby="mn-join">{JOIN.map(([k, title, line, icon]) => <button key={k} type="button" role="radio" aria-checked={join === k} disabled={guests && k !== 'open'} className="mn-row" onClick={() => setJoin(k)}><span className="mn-ico">{icon}</span><span className="t"><b>{title}</b><small>{guests && k !== 'open' ? 'Not with a guest in the group' : line}</small></span>{join === k && <span className="mn-on"><CheckIcon /></span>}</button>)}</div>
      <p className="hint" role="status">{join === 'private' ? 'Only the people in it can read it.' : `Every member of ${of.name} can read it.`}</p>
      <h2>Lives in</h2>
      <div className="mn-card"><div className="mn-row"><Mark c={of} size={22} /><span className="t"><b>{of.name}</b></span></div></div>
      <p className="hint">Everyone picked is in {of.name}, so the group lives there.</p>
      {error && <div className="error" role="alert">{error}</div>}
    </div>
    <div className="mn-go"><button className="btn" disabled={!name.trim() || busy} aria-busy={busy || undefined}>{busy ? 'Creating…' : 'Create'}</button></div>
  </form>
}
