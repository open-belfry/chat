// Stand-ins for the browser modules core/model.ts reads, so it runs in Node against the vectors.
const g = globalThis as unknown as { __EVENTS: unknown[]; __ME: string }
export const all = () => g.__EVENTS
export const heldEvent = (id: string) => (g.__EVENTS as Ev[]).find((e) => e.id === id)
export const tag = (e: { tags: string[][] }, k: string) => e.tags.find((t) => t[0] === k)?.[1]
export const nowS = () => Math.floor(Date.now() / 1000)
export const touch = () => {}
export const useVersion = () => 0
export type Ev = { id: string; pubkey: string; kind: number; created_at: number; tags: string[][]; content: string; sig: string; pending?: unknown }
export const me = () => g.__ME
export const setWriteGuard = () => {}
export const belfryAdminKeys = (): string[] => []
export const belfryGroupsKey = (): string => ''
export const isAdmin = () => false
export const isBelfryAdmin = (_pk: string) => false
export const accessInfo = () => null
export const agentOwner = (_: string): string | undefined => undefined
export const queryOnce = async () => []
export const isLocalOnly = () => true
export const BELFRY = { groupsRelay: 'wss://groups-relay.example.org', mainRelay: 'wss://relay.example.org', domain: 'example.org' }
export const LABEL_NS = 'osv/member-label'
// config.ts's names (a belfry's domains, 9691505): one name, the page's
export const PRIMARY = 'example.org'
export const OWN = ['example.org']
export const THEME = 'osv'
export const getBackend = () => 'demo'
export const TZ = 'UTC'
// guestjoin.ts (guest-signin.json)
export const replaceHash = () => {}
export const guestInfo = () => null
export const setGuestInfo = () => {}
export const demoSession = (email: string) => ({ backend: 'demo', email, clientSecret: '', membership: { status: 'active' } })
export const guestChanged = () => {}
export const addEvents = () => {}
export const flushWritesNow = async () => {}
export const signedFetch = async () => { throw new Error('no network') }
export const demoRoles = () => {}
export const setDemoRole = () => {}
// format 3 (enc): what model.ts asks of sync / access
export const groupWrapReady = () => false
export const setPrivateVerdict = (_f: unknown) => {}
export const encryptedFormat = (): 1 | 3 | undefined => 1
export const encSeen = () => false
export const roleOf = (_pk: string): undefined => undefined // (vectors: the history decides)
export const agentGivenName = (_pk: string): string | undefined => undefined
export const queryComplete = async (..._a: unknown[]): Promise<null> => null
export const relaySelf = (): string | undefined => undefined
export const metadataPinned = () => true

// Auto-added (23 Dec): names the stubbed modules (store, sync, access, myrole, relayself, config) export that the
// vectors never reach; each one does nothing (a function returning undefined, an empty object for a constant).
const nothing = () => undefined
export const ACCESS = { grant: 8534, revoke: 8535, invite: 8536, request: 8537, receipt: 8538 } // config.ts's value
export const ACCESS_KINDS = [8534, 8535, 8536, 8538] // config.ts's value
export const agentOwners = nothing as any
export const apiAnswer = nothing as any
export const belfryNostrKey = nothing as any
export const canAdmin = nothing as any
export const CLIENT_TAG = ['client', 'osv-village'] // config.ts's value
export const connectionOf = nothing as any
export const countManualTry = nothing as any
export const currentSigner = nothing as any
export const demoReorderOutbox = nothing as any
export const demoSetAgents = nothing as any
export const demoSetOutside = nothing as any
export const DISCOVERY = '' // config.ts's value
export const DISCOVERY_SET = false // config.ts's value
export const dropOutbox = nothing as any
export const enqueue = nothing as any
export const enqueueApi = nothing as any
export const enqueueSigned = nothing as any
export const flush = nothing as any
export const formatReady = nothing as any
export const freshFormat = nothing as any
export const hasEvent = nothing as any
export const isOwnDomain = nothing as any
export const latestCreatedAt = nothing as any
export const learnThreadedApplications = nothing as any
export const loadAccessInfo = nothing as any
export const myProfile = nothing as any
export const myRole = nothing as any
export const newId = nothing as any
export const nextOutboxSeq = nothing as any
export const onAccessInfo = nothing as any
export const onEose = nothing as any
export const onOutbox = nothing as any
export const outboxItem = nothing as any
export const outboxItems = nothing as any
export const outboxSent = nothing as any
export const outsideOn = nothing as any
export const PLACE = 'example.org' // config.ts's value
export const publishNow = nothing as any
export const putOutbox = nothing as any
export const queryAuthed = nothing as any
export const queryPaged = nothing as any
export const readThisRun = nothing as any
export const relayAuthed = nothing as any
export const replayWraps = nothing as any
export const retryNow = nothing as any
export const sendStep = nothing as any
export const setAgentGivenName = nothing as any
export const setApiErrors = nothing as any
export const setBeforeFlush = nothing as any
export const setCommunityRelay = nothing as any
export const setConsole = nothing as any
export const setDomains = nothing as any
export const setExtraMainFilters = nothing as any
export const setHoldBack = nothing as any
export const setPagedMainFilters = nothing as any
export const setRelay = nothing as any
export const setStatus = nothing as any
export const SIGNIN = '' // config.ts's value
export const status = nothing as any
export const subscribe = nothing as any
export const TEST_RELAYS = false // config.ts's value
export const threadedApplications = nothing as any
export const uploadBlob = nothing as any
export const uploadCipher = nothing as any
export const setOutboxOwner = () => {}
export const askRoles = nothing as any
export const roleNone = () => false
export const roleSaid = () => true
export const setSendGuard = nothing as any
export const expensesOffered = nothing as any
