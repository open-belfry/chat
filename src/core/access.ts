import { closedHere } from './accounts'
import { appInFront } from './scope'
import { finalizeEvent, generateSecretKey, nip44, type NostrEvent } from 'nostr-tools'
import { wellKnown } from './wellknown'
import { setMailFrom } from './mailfrom'
import { BELFRY as BELFRY_WK, DISCOVERY_SET } from '../config'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { ACCESS, DISCOVERY, getBackend, PLACE, setCommunityRelay, setConsole, setDomains } from '../config'
import { kvGet, kvSet } from './db'
import { setBranding } from './branding'
import { all, touch, type Ev } from './store'
import { currentSigner, enqueue, me, publishNow, queryAuthed } from './sync'

// Who may use the village, as Nostr events (Belfry skill, section 11). No API to call:
// the read-only state comes from belfry.json, everything else is signed events on the
// groups relay. Requests are NIP-17 gift wraps to Belfry's service key.

export interface AccessInfo {
  relay: string
  service: string
  admins: string[]
  needs_admin: boolean
  synced: boolean
}

let info: AccessInfo | null = null
const listeners = new Set<() => void>()

export const accessInfo = () => info

export function onAccessInfo(l: () => void) {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** The read-only state; cached for offline use. */
export async function loadAccessInfo(): Promise<AccessInfo | null> {
  info ??= (await kvGet<AccessInfo>('access-info')) ?? null
  if (!belfryAdmins.length) belfryAdmins = (await kvGet<string[]>('belfry-admins')) ?? []
  if (!Object.keys(belfryAgents).length) belfryAgents = (await kvGet<Record<string, string>>('belfry-agents')) ?? {}
  if (!agentsRun.size) { const kept = await kvGet<string[]>('belfry-agents-run'); if (kept) { agentsRun = new Set(kept); agentsRunKnown = true } }
  if (!Object.keys(agentsModel).length) agentsModel = (await kvGet<Record<string, AgentModel>>('belfry-agents-model')) ?? {}
  threadApps ||= (await kvGet<boolean>('belfry-thread-apps').catch(() => false)) === true
  if (!handlerKeys.length) handlerKeys = (await kvGet<string[]>('belfry-handler-keys')) ?? []
  nostrKey ||= (await kvGet<string>('belfry-nostr-key')) ?? ''
  groupsPub ||= (await kvGet<string>('belfry-groups-key')) ?? ''
  if ((await kvGet<boolean>('belfry-enc-format3').catch(() => false))) setFormat(3) // an earlier build's memory of 3
  try {
    const res = DISCOVERY_SET ? await fetch(DISCOVERY, { cache: 'no-store' }) : await wellKnown(BELFRY_WK.domain, 'belfry.json', '', { cache: 'no-store' }) // SRV-129: the root, else belfry.<domain>
    const doc = (await res.json()) as { access?: AccessInfo; admins?: string[]; agents?: Record<string, string>; branding?: unknown; nostr?: { pubkey?: string }; groups_key?: { pubkey?: string }; encrypted?: { format?: unknown } }
    // the keys that answer presses on belfry: buttons (buttons.ts, docs/actions.md §3)
    const keys = [doc.nostr?.pubkey, doc.groups_key?.pubkey].filter((k): k is string => typeof k === 'string' && /^[0-9a-f]{64}$/.test(k))
    if (keys.length) { handlerKeys = keys; await kvSet('belfry-handler-keys', keys) }
    if (typeof doc.nostr?.pubkey === 'string' && /^[0-9a-f]{64}$/.test(doc.nostr.pubkey)) { nostrKey = doc.nostr.pubkey; if (!closedHere()) await kvSet('belfry-nostr-key', nostrKey) } // (a closed account's database stays as it closed)
    if (typeof doc.groups_key?.pubkey === 'string' && /^[0-9a-f]{64}$/.test(doc.groups_key.pubkey)) { groupsPub = doc.groups_key.pubkey; await kvSet('belfry-groups-key', groupsPub) }
    // the lead (23 Dec): a belfry.json read that names no groups key isn't silent (Diagnostics says so)
    if (res.ok) groupsKeySaid = typeof doc.groups_key?.pubkey === 'string' && /^[0-9a-f]{64}$/.test(doc.groups_key.pubkey)
    // encrypted conversations (docs/encrypted.md §12, §17.13): format 3 once seen is kept for good
    // a successful read decides the format: an explicit "encrypted" object, or none at all from a belfry
    // this device never saw one from (an older server: 1). Once seen, its absence decides nothing (the ruling)
    if (res.ok) {
      const enc = doc.encrypted
      if (enc && typeof enc === 'object') {
        try { localStorage.setItem('belfry-enc-seen', '1') } catch { /* private mode */ }
        if (enc.format === 3 || enc.format === 1) { setFormat(enc.format as 1 | 3); lastRead = Date.now() }
      } else if ((() => { try { return localStorage.getItem('belfry-enc-seen') !== '1' } catch { return true } })()) { setFormat(1); lastRead = Date.now() }
    }
    if (doc.access) {
      info = doc.access
      await kvSet('access-info', info)
    }
    if (Array.isArray(doc.admins)) {
      belfryAdmins = doc.admins.filter((k) => /^[0-9a-f]{64}$/.test(k))
      adminsFresh = res.ok
      await kvSet('belfry-admins', belfryAdmins)
    }
    if (res.ok) setMailFrom((doc as { mail?: unknown }).mail) // UI-91: where the codes come from
    if (res.ok) { // "Use another Nostr app" (docs/remote-apps.md): only where a bunker link can be made (server 663b3e3)
      const ra = (doc as { remote_apps?: { bunker?: unknown } }).remote_apps
      remoteBunker = !!ra && typeof ra === 'object' && ra.bunker === true
      try { localStorage.setItem(REMOTE_KEY, remoteBunker ? '1' : '0') } catch { /* private mode */ }
      // outside messages (docs/outside-messages.md §2): shown only where belfry.json says "outside": {"messages": true}
      const om = (doc as { outside?: { messages?: unknown } }).outside
      outsideMsgs = !!om && typeof om === 'object' && om.messages === true
      try { localStorage.setItem(OUTSIDE_KEY, outsideMsgs ? '1' : '0') } catch { /* private mode */ }
      // expenses (docs/expenses.md §5): offered only where belfry.json says "expenses": true
      expensesHere = (doc as { expenses?: unknown }).expenses === true
      try { localStorage.setItem(EXPENSES_KEY, expensesHere ? '1' : '0') } catch { /* private mode */ }
      // mail clients (docs/imap.md §4): only where belfry.json has an "imap" block
      const im = (doc as { imap?: unknown }).imap
      imapBelfry = !!im && typeof im === 'object'
      try { localStorage.setItem(IMAP_KEY, imapBelfry ? '1' : '0') } catch { /* private mode */ }
    }
    if (res.ok) setDomains((doc as { domains?: unknown }).domains) // the belfry's names: primary, also, redirects (config.ts)
    if (res.ok) setConsole((doc as { console?: unknown }).console) // the console's address (pass.<domain> retired)
    if (res.ok) setCommunityRelay((doc as { relays?: unknown }).relays) // the members-only relay (SRV-78; may reload once)
    if (res.ok) { // members' own agents: agent key → its member's key (absent when there are none)
      belfryAgents = doc.agents && typeof doc.agents === 'object' ? doc.agents : {}
      // the names their owners gave them (belfry.json "agent_names", the lead's server bed75f9)
      const an = (doc as { agent_names?: unknown }).agent_names
      agentNames = an && typeof an === 'object' ? Object.fromEntries(Object.entries(an as Record<string, unknown>).filter(([k, v]) => /^[0-9a-f]{64}$/.test(k) && typeof v === 'string' && v.trim()).map(([k, v]) => [k, (v as string).trim().slice(0, 60)])) : {}
      // SRV-142: the pictures members gave their agents run elsewhere (left out when none)
      agentPictures = pictureMap((doc as { agent_pictures?: unknown }).agent_pictures, agentPictures)
      await kvSet('belfry-agents', belfryAgents)
      // agents this belfry runs (docs/belfry-agents.md §13, encrypted.md §31): it holds their device key and
      // sends their conversations to the model provider: a single lock, never the double one
      const ar = (doc as { agents_run?: unknown }).agents_run
      agentsRun = new Set(Array.isArray(ar) ? ar.filter((k): k is string => typeof k === 'string' && /^[0-9a-f]{64}$/.test(k)) : [])
      agentsRunKnown = true
      await kvSet('belfry-agents-run', [...agentsRun])
      agentsModel = modelMap((doc as { agents_run_models?: unknown }).agents_run_models)
      await kvSet('belfry-agents-model', agentsModel)
      // applications with an encrypted thread (docs/event-applications.md, belfry 17 Dec): present = this belfry
      // takes POST /apply without a 9021 and the answers go in the thread; absent = the old path
      threadApps = (doc as { event_applications?: unknown }).event_applications === 'thread'
      await kvSet('belfry-thread-apps', threadApps)
      setBranding(doc.branding ?? {}) // the admins' logo, cover and colours (absent: none)
    }
  } catch { /* offline: the cached state */ }
  listeners.forEach((l) => l())
  return info
}

// The belfry's own key and its groups key (belfry.json "nostr" and "groups_key").
let handlerKeys: string[] = []
export const belfryHandlerKeys = () => handlerKeys
/** The belfry's own key from belfry.json ("nostr"): the only key whose seal is taken on its own
 *  mail (sealed.md §4), never a name looked up at the time. */
let nostrKey = ''
export const belfryNostrKey = () => nostrKey
/** belfry.json "encrypted": {"format": 3} (docs/encrypted.md §12): this device writes format 3 there,
 *  for good once seen (§17.13). Format 1 (the default): the version-1 ways. */
// the review's P1.2 (and its re-read): the format comes only from a successful read of belfry.json,
// cached for the device in localStorage 'belfry-enc-format' ('1' | '3': the belfry's, kept across
// accounts and sign-outs; not a secret). 3 is kept for good (§17.13). Until a read succeeded once
// it is unknown, and n: / m: messages are held (never the old way).
const cachedFormat = (): 1 | 3 | undefined => { try { const v = localStorage.getItem('belfry-enc-format'); return v === '3' ? 3 : v === '1' ? 1 : undefined } catch { return undefined } }
let format: 1 | 3 | undefined = cachedFormat()
let formatWaiters: (() => void)[] = []
function setFormat(f: 1 | 3) {
  if (format === 3) f = 3 // one way
  format = f
  try { localStorage.setItem('belfry-enc-format', String(f)) } catch { /* private mode: this page only */ }
  formatWaiters.forEach((w) => w()); formatWaiters = []
}
export const encryptedFormat = (): 1 | 3 | undefined => format
/** This device has seen an "encrypted" object in this belfry's belfry.json (then an unknown format holds). */
export const encSeen = () => { try { return localStorage.getItem('belfry-enc-seen') === '1' } catch { return false } }
// the third read: a format read more than 5 minutes ago may be stale (the belfry may have switched)
let lastRead = 0 // ms of the last successful belfry.json read in this page
/** belfry.json was read and decided the format on THIS page load (a kept 1 may be from before a switch to 3). */
export const readThisRun = () => lastRead > 0
/** The format to write now: 3 (kept for good), or 1 from a read in the last 5 minutes (read again
 *  first when older, at most MS); undefined: unknown or a stale 1 (the caller holds). */
export async function freshFormat(ms = 3000): Promise<1 | 3 | undefined> {
  if (format === 3) return 3
  if (Date.now() - lastRead < 5 * 60e3) return format
  await Promise.race([loadAccessInfo(), new Promise((r) => setTimeout(r, ms))])
  const now = format as 1 | 3 | undefined // (loadAccessInfo may have changed it)
  return now === 3 ? 3 : Date.now() - lastRead < 5 * 60e3 ? now : undefined
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (appInFront() && format !== 3 && Date.now() - lastRead > 5 * 60e3) void loadAccessInfo() })
/** Resolved once the format is known (a successful belfry.json read now or before), or after MS
 *  (then still unknown: the caller holds). */
export const formatReady = (ms = 5000) => format !== undefined ? Promise.resolve() : new Promise<void>((r) => { formatWaiters.push(r); setTimeout(r, ms) })
/** Tests only (a local relay): as if belfry.json said format 3. */
export const testFormat3 = () => setFormat(3)
/** The belfry's groups key (belfry.json "groups_key"): it signs the relay's group events. */
let groupsPub = ''
export const belfryGroupsKey = () => groupsPub
/** Whether the last belfry.json read named the groups key (undefined: not read on this page load). */
let groupsKeySaid: boolean | undefined
export const groupsKeyAnnounced = () => groupsKeySaid
/** Demo mode only (tests). */
export function demoSetGroupsKey(k: string) { groupsPub = k; listeners.forEach((l) => l()) }

// A member's own agent (belfry.json "agents", Belfry's agents.py): a member for as long as its
// member is one. Not a guest.
let belfryAgents: Record<string, string> = {}
/** Whose agent PUBKEY is, when it is a member's own agent. */
export const agentOwner = (pubkey: string): string | undefined => belfryAgents[pubkey]
let threadApps = false
/** belfry.json "event_applications": "thread": applications go with an encrypted thread (no 9021). */
export const threadedApplications = () => threadApps
/** a 422 private_answers from /apply: the belfry was updated while this tab was open */
export function learnThreadedApplications() { threadApps = true; void kvSet('belfry-thread-apps', true); listeners.forEach((l) => l()) }
/** Demo mode only (tests). */
export function demoSetThreadApps(on: boolean) { threadApps = on; listeners.forEach((l) => l()) }
let agentsRun = new Set<string>()
/** An agent this belfry runs (belfry.json "agents_run"): its conversations go through the belfry to the model provider. */
export const runByBelfry = (pubkey: string) => agentsRun.has(pubkey)
/** belfry.json has said which agents it runs (this time or before): until then nobody can tell. */
let agentsRunKnown = getBackend() === 'demo'
export const knowsAgentsRun = () => agentsRunKnown
/** What an agent the belfry runs answers with (belfry.json "agents_run_models"): the name people read, and through whom. */
export interface AgentModel { model: string; provider: string }
let agentsModel: Record<string, AgentModel> = {}
function modelMap(x: unknown): Record<string, AgentModel> {
  const out: Record<string, AgentModel> = {}, word = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '')
  if (x && typeof x === 'object') for (const [k, v] of Object.entries(x as Record<string, { model?: unknown; model_name?: unknown; provider?: unknown }>)) {
    const model = word(v?.model_name) || word(v?.model)
    if (/^[0-9a-f]{64}$/.test(k) && model) out[k] = { model, provider: word(v?.provider) }
  }
  return out
}
export const agentModel = (pubkey: string): AgentModel | undefined => agentsModel[pubkey]
/** Demo mode only (tests): the agents this belfry runs. */
export function demoSetAgentsRun(keys: string[], models?: unknown, known = true) { agentsRun = new Set(keys); agentsModel = modelMap(models); agentsRunKnown = known; listeners.forEach((l) => l()) }
/** Every member's own agent → its member (belfry.json "agents"). */
export const agentOwners = (): Record<string, string> => ({ ...belfryAgents })
const REMOTE_KEY = 'belfry-remote-apps'
let remoteBunker = (() => { try { return localStorage.getItem(REMOTE_KEY) === '1' } catch { return false } })()
/** belfry.json remote_apps.bunker: the belfry makes bunker links (Accounts › Use another Nostr app). */
export const remoteAppsOn = () => remoteBunker
const IMAP_KEY = 'belfry-imap'
let imapBelfry = (() => { try { return localStorage.getItem(IMAP_KEY) === '1' } catch { return false } })()
/** This belfry offers mail clients (belfry.json "imap"). */
export const mailClientsOn = () => imapBelfry
/** Tests and the demo only. */
export function demoSetRemoteApps(on: boolean) { remoteBunker = on }
const EXPENSES_KEY = 'belfry-expenses-here'
let expensesHere = (() => { try { return getBackend() === 'demo' || localStorage.getItem(EXPENSES_KEY) === '1' } catch { return false } })()
/** This belfry has expenses, as its belfry.json last said (never said: no). It guards only turning them on: a place that has them on keeps
 *  them whatever this says. */
export const expensesOffered = () => expensesHere
/** The demo only (its tests): a belfry without them. */
export function demoSetExpenses(on: boolean) { expensesHere = on; listeners.forEach((l) => l()) }
const OUTSIDE_KEY = 'belfry-outside-messages'
let outsideMsgs = (() => { try { return localStorage.getItem(OUTSIDE_KEY) === '1' } catch { return false } })()
/** belfry.json outside.messages: members can be written to from any Nostr app (off: nothing of it shows). */
export const outsideOn = () => outsideMsgs
/** Tests and the demo only: outside messages on, and the belfry's key (the demo's mail bridge). */
export function demoSetOutside(on: boolean, key?: string) { outsideMsgs = on; if (key) nostrKey = key; listeners.forEach((l) => l()) }
let agentNames: Record<string, string> = {}
/** The name an agent's owner gave it (shown before its own profile name), or undefined. */
export const agentGivenName = (pk: string): string | undefined => agentNames[pk]
/** After a rename here (the answer), until belfry.json is read again. */
export const setAgentGivenName = (pk: string, name: string) => { if (name) agentNames[pk] = name; else delete agentNames[pk] }

// SRV-142 (docs/agents.md "Description, picture and instructions"): for an agent run elsewhere, the picture
// and the description its member keeps at the belfry, shown before what the agent's own profile says.
// Pictures: belfry.json agent_pictures, whois agent_pictures; descriptions: whois agent_descriptions.
let agentPictures: Record<string, string> = {}
const agentDescriptions: Record<string, string> = {}
const HEX = /^[0-9a-f]{64}$/
const okPicture = (v: unknown): v is string => typeof v === 'string' && /^https:\/\/[^\s"'<>]+$/.test(v) && v.length < 600
function pictureMap(v: unknown, keep: Record<string, string>): Record<string, string> {
  if (!v || typeof v !== 'object') return v === undefined ? {} : keep
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k, x]) => HEX.test(k) && okPicture(x)) as [string, string][])
}
export const agentPicture = (pk: string): string | undefined => agentPictures[pk]
export const agentDescription = (pk: string): string | undefined => agentDescriptions[pk]
/** What a whois answered (agent_descriptions / agent_pictures, for the keys asked): KEYS absent from them have none. */
export function takeAgentCare(d: { agent_descriptions?: unknown; agent_pictures?: unknown } | null | undefined, keys: string[]) {
  if (!d) return
  const ds = (d.agent_descriptions && typeof d.agent_descriptions === 'object' ? d.agent_descriptions : null) as Record<string, unknown> | null
  const ps = (d.agent_pictures && typeof d.agent_pictures === 'object' ? d.agent_pictures : null) as Record<string, unknown> | null
  for (const k of keys) {
    if (ds) { const v = ds[k]; if (typeof v === 'string' && v.trim()) agentDescriptions[k] = v.slice(0, 500); else delete agentDescriptions[k] }
    if (ps) { const v = ps[k]; if (okPicture(v)) agentPictures[k] = v; else delete agentPictures[k] }
  }
  touch()
}
/** After a save here (the answer's kept values). */
export function setAgentCare(pk: string, v: { description?: string | null; picture?: string | null }) {
  if (v.description !== undefined) { if (v.description) agentDescriptions[pk] = v.description; else delete agentDescriptions[pk] }
  if (v.picture !== undefined) { if (v.picture && (okPicture(v.picture) || /^data:image\//.test(String(v.picture)))) agentPictures[pk] = v.picture; else delete agentPictures[pk] }
  touch()
}

// The community's admins (belfry.json "admins"): admins of every channel too, without being
// listed as its members (zooid patch 0003 lets the relay take their moderation).
let belfryAdmins: string[] = []
// read from belfry.json in this session (not only remembered from an earlier one)
let adminsFresh = false
/** The belfry's admins, only when read fresh this session (else undefined): who decides a belfry: action
 *  (docs/actions.md, MSG-113 "Waiting for a decision"). */
export const belfryAdminsKnown = (): string[] | undefined => (adminsFresh ? belfryAdmins : undefined)
export const belfryAdminKeys = () => belfryAdmins
/** Demo only (roles.ts): who the admins are, on this device. */
export function demoSetAdmins(keys: string[]) { belfryAdmins = keys; adminsFresh = true; listeners.forEach((l) => l()) }
/** Demo only: the members' own agents (agent key → member key), as belfry.json would say. */
export function demoSetAgents(map: Record<string, string>) { belfryAgents = map; listeners.forEach((l) => l()) }
export const isAdmin = () => !!info?.admins.includes(me()) || belfryAdmins.includes(me())
/** Is PK one of the belfry's stewards (its admins: belfry.json `admins`, or the access info's): CHG-12, one of them decides any proposal. */
export const isBelfryAdmin = (pk: string) => !!pk && (!!info?.admins.includes(pk) || belfryAdmins.includes(pk))
/** May I administer this channel: its own admins, and the community's; an event: its hosts only (EV-14). */
export const canAdmin = (g?: { admins: Set<string>; isEvent?: boolean }) => !!g && (g.admins.has(me()) || (!g.isEvent && isAdmin()))

// Who runs a closed group (docs/checkin.md "Who runs a closed group", MOD-9…11; boards groups/steward-*):
// a closed group (not an event's) is RUN (settings, requests, roles, inviting as steward, mail, card) only by
// its own stewards: its creator and its stewards by role (Group.stewards); never the 39001, never a belfry
// steward as such. KEEPING IT SAFE (delete a message, remove a person, archive, delete the group) stays with
// the belfry's stewards too. Open channels, open groups and events: as before (canAdmin).
type Runnable = { admins: Set<string>; stewards: Set<string>; isEvent?: boolean; closed?: boolean }
const closedGroup = (g: Runnable) => !!g.closed && !g.isEvent
/** May I run G (its settings, requests, roles, invites as steward, mail, card)? */
export const runsGroup = (g?: Runnable) => !!g && (closedGroup(g) ? g.stewards.has(me()) : canAdmin(g))
/** May I take G's safety actions (delete a message, remove a person, archive, delete it)? */
export const keepsSafe = (g?: Runnable) => !!g && (runsGroup(g) || (closedGroup(g) && isAdmin()))
/** A belfry steward in a closed group they don't run: the safety actions only, "As a steward of …". */
export const outsideSteward = (g?: Runnable) => !!g && closedGroup(g) && !runsGroup(g) && isAdmin()

/** Do I still have to ask to join G? Then I invite nobody into it either. */
export const mustAsk = (g?: { closed: boolean; members: Set<string>; admins: Set<string> }) => !!g?.closed && !g.members.has(me()) && !g.admins.has(me())

// ---- asking to get in -----------------------------------------------------------------

const TWO_DAYS = 2 * 24 * 3600
const past = () => Math.floor(Date.now() / 1000) - Math.floor(Math.random() * TWO_DAYS)

export const normalizeCode = (code: string) => code.trim().toUpperCase()

export interface RequestInput { note?: string; claim?: string; admin?: boolean; name?: string }

/** Send a request (kind 8537 rumor) to Belfry, gift-wrapped (NIP-59) so only Belfry reads it. */
export async function requestAccess(input: RequestInput) {
  const a = info ?? (await loadAccessInfo())
  if (!a) throw new Error(`Can't reach ${PLACE}. Check your connection and try again.`)
  const signer = currentSigner()
  const tags: string[][] = []
  if (input.claim) tags.push(['claim', normalizeCode(input.claim)])
  if (input.admin) tags.push(['role', 'admin'])
  if (input.name?.trim()) tags.push(['name', input.name.trim().slice(0, 80)])
  const rumor = { kind: ACCESS.request, created_at: Math.floor(Date.now() / 1000), tags, content: (input.note ?? '').trim(), pubkey: signer.pubkey }
  const seal = await signer.sign({ kind: 13, created_at: past(), tags: [], content: await signer.encrypt(a.service, JSON.stringify(rumor)) })
  const oneTime = generateSecretKey()
  const wrap = finalizeEvent({
    kind: 1059,
    created_at: past(),
    tags: [['p', a.service]],
    content: nip44.v2.encrypt(JSON.stringify(seal), nip44.v2.utils.getConversationKey(oneTime, a.service)),
  }, oneTime)
  await publishNow('groups', wrap)
  await kvSet('access-request', { at: Date.now(), kind: input.claim ? 'code' : input.admin ? 'admin' : 'request' })
  return wrap.id
}

export const lastRequest = () => kvGet<{ at: number; kind: 'code' | 'admin' | 'request' }>('access-request')

// ---- the state, replayed from the events (same rules as Belfry's access.py) ------------

const tag = (e: Ev, k: string) => e.tags.find((t) => t[0] === k)?.[1]
const etags = (e: Ev) => e.tags.filter((t) => t[0] === 'e').map((t) => ({ id: t[1], marker: t[3] ?? '' }))
const nowSec = () => Math.floor(Date.now() / 1000)

export interface Grant { pubkey: string; role: string; until?: number; by: string; at: number; id: string }
export interface Invite { id: string; role: string; days?: number; until?: number; max?: number; expires?: number; by: string; at: number; uses: number }
export interface PendingRequest { wrapId: string; pubkey: string; role?: string; at: number }

export function accessState() {
  const service = info?.service ?? ''
  const list = all(me()).filter((e) => e.kind >= ACCESS.grant && e.kind <= ACCESS.receipt).sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))
  // admins that hold no admin grant are stewards (admins by their pass)
  const granted = new Set(list.filter((e) => e.kind === ACCESS.grant && tag(e, 'role') === 'admin').map((e) => tag(e, 'p')))
  const stewards = (info?.admins ?? []).filter((p) => !granted.has(p))
  const grants = new Map<string, Grant>()
  const revoked = new Map<string, number>()
  const invites = new Map<string, Invite>()
  const requests = new Map<string, PendingRequest>()
  const handled = new Set<string>()
  const uses: string[] = []
  const admins = (at: number) => new Set([...stewards, ...[...grants.values()].filter((g) => g.role === 'admin' && (!g.until || g.until > at)).map((g) => g.pubkey)])
  for (const e of list) {
    const author = e.pubkey
    if (e.kind === ACCESS.receipt) {
      if (author !== service) continue
      for (const { id, marker } of etags(e)) {
        if (marker === 'approval') handled.add(id)
        else if (tag(e, 'p')) requests.set(id, { wrapId: id, pubkey: tag(e, 'p')!, role: tag(e, 'role'), at: e.created_at })
      }
      continue
    }
    if (author !== service && !admins(e.created_at).has(author)) continue
    if (e.kind === ACCESS.grant) {
      const p = tag(e, 'p')
      if (!p) continue
      grants.set(p, { pubkey: p, role: (tag(e, 'role') ?? 'member').toLowerCase(), until: Number(tag(e, 'until')) || undefined, by: author, at: e.created_at, id: e.id })
      for (const { id, marker } of etags(e)) {
        if (marker === 'request') handled.add(id)
        if (marker === 'invite' && author === service) uses.push(id)
      }
    } else if (e.kind === ACCESS.revoke) {
      const p = tag(e, 'p')
      if (p) { grants.delete(p); revoked.set(p, e.created_at) }
      for (const { id } of etags(e)) { invites.delete(id); handled.add(id) }
    } else if (e.kind === ACCESS.invite) {
      const n = (k: string) => Number(tag(e, k)) || undefined
      invites.set(e.id, { id: e.id, role: tag(e, 'role') ?? 'member', days: n('days'), until: n('until'), max: n('max'), expires: n('expires'), by: author, at: e.created_at, uses: 0 })
    }
  }
  for (const id of uses) { const i = invites.get(id); if (i) i.uses++ }
  const now = nowSec()
  const members = [...grants.values()].filter((g) => !g.until || g.until > now)
  const memberSet = new Set(members.map((g) => g.pubkey))
  const pending = [...requests.values()].filter((r) => {
    const later = Math.max(grants.get(r.pubkey)?.at ?? 0, revoked.get(r.pubkey) ?? 0)
    return !handled.has(r.wrapId) && !memberSet.has(r.pubkey) && later < r.at
  })
  return { members: members.sort((a, b) => b.at - a.at), invites: [...invites.values()].sort((a, b) => b.at - a.at), pending: pending.sort((a, b) => b.at - a.at) }
}

export const myGrant = () => accessState().members.find((g) => g.pubkey === me())

// ---- admin actions (signed by the admin: they count as the admin's own acts) ----------

const ROLE = /^[a-z0-9][a-z0-9_-]{0,31}$/

export function cleanRole(role: string) {
  const r = role.trim().toLowerCase() || 'member'
  if (!ROLE.test(r)) throw new Error('A role is one word: letters, digits, - or _.')
  return r
}

export async function grant(pubkey: string, role: string, days?: number, wrapId?: string) {
  const tags = [['p', pubkey], ['role', cleanRole(role)]]
  if (days) tags.push(['until', String(nowSec() + days * 86400)])
  if (wrapId) tags.push(['e', wrapId, '', 'request'])
  await enqueue('groups', { kind: ACCESS.grant, tags })
}

export async function revoke(pubkey: string, wrapId?: string) {
  const tags = [['p', pubkey]]
  if (wrapId) tags.push(['e', wrapId, '', 'request'])
  await enqueue('groups', { kind: ACCESS.revoke, tags, content: wrapId ? 'declined' : '' })
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export async function createInvite(role: string, days?: number, max?: number) {
  const r = crypto.getRandomValues(new Uint8Array(8))
  const raw = [...r].map((b) => ALPHABET[b % ALPHABET.length]).join('')
  const code = `OSV-${raw.slice(0, 4)}-${raw.slice(4)}`
  const tags = [['code', bytesToHex(sha256(normalizeCode(code)))], ['role', cleanRole(role)]]
  if (days) tags.push(['days', String(days)])
  if (max) tags.push(['max', String(max)])
  const localId = await enqueue('groups', { kind: ACCESS.invite, tags })
  // only the hash is published: keep the code on this device to show it again
  const codes = (await kvGet<Record<string, string>>('invite-codes')) ?? {}
  codes[localId] = code
  codes['hash:' + tags[0][1]] = code
  await kvSet('invite-codes', codes)
  return code
}

export async function inviteCode(e: Ev) {
  const codes = (await kvGet<Record<string, string>>('invite-codes')) ?? {}
  return codes['hash:' + tag(e, 'code')]
}

export async function withdrawInvite(id: string) {
  await enqueue('groups', { kind: ACCESS.revoke, tags: [['e', id, '', 'invite']] })
}

// ---- the requests' notes: in the DMs Belfry sent to this admin ------------------------

export interface RequestNote { requester: string; note: string; name?: string }

/** Unwraps this admin's gift wraps from Belfry until every wanted request has its note. */
export async function requestNotes(wanted: string[]): Promise<Map<string, RequestNote>> {
  const out = new Map<string, RequestNote>()
  const service = info?.service
  if (!service || !wanted.length) return out
  const cache = (await kvGet<Record<string, RequestNote>>('request-notes')) ?? {}
  for (const id of wanted) if (cache[id]) out.set(id, cache[id])
  if (wanted.every((id) => out.has(id))) return out
  const signer = currentSigner()
  const wraps = (await queryAuthed('groups', { kinds: [1059], '#p': [me()], limit: 200 })).sort((a, b) => b.created_at - a.created_at)
  const seen = (await kvGet<string[]>('wraps-seen')) ?? []
  for (const w of wraps) {
    if (wanted.every((id) => out.has(id))) break
    if (seen.includes(w.id)) continue
    seen.push(w.id)
    try {
      const seal = JSON.parse(await signer.decrypt(w.pubkey, w.content)) as NostrEvent
      if (seal.pubkey !== service) continue
      const rumor = JSON.parse(await signer.decrypt(service, seal.content)) as NostrEvent
      const t = (k: string) => rumor.tags.find((x) => x[0] === k)?.[1]
      const req = t('request')
      if (!req || !t('requester')) continue
      cache[req] = { requester: t('requester')!, note: t('note') ?? '', name: /^(.+) \(npub1/.exec(rumor.content.split('\n')[1] ?? '')?.[1] }
      out.set(req, cache[req])
    } catch { /* not for us or not readable */ }
  }
  await kvSet('request-notes', cache)
  await kvSet('wraps-seen', seen.slice(-500))
  return out
}
