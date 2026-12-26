// app.<domain>, all communities in one app (server docs/multi-app.md): each community runs in a frame of its own with today's
// chat in it, /frame.html?in=<domain>. The frames share one origin, so one storage: here every name a frame's page uses there
// gets its community in front, before anything else of the app runs (the first import of main.tsx and of config.ts). The rest
// of the app, its account slots and its sign-out guards included, knows nothing of it.
// This keeps our own code apart, no more: a frame of the same origin could reach another. It is NOT a border against bad code.
const DOMAIN = /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/
const MULTI = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_MULTI === '1'
const asked = MULTI && typeof location !== 'undefined' && /\/frame\.html$/.test(location.pathname) ? (new URLSearchParams(location.search).get('in') ?? '').toLowerCase() : null
// a frame without its community, or opened outside our own shell, runs nothing
if (asked !== null && (!DOMAIN.test(asked) || window.parent === window)) { location.replace('/'); throw new Error('not in its app') }
/** The community this page is for, when it is one of several in the app; '' in a community's own chat. */
export const HERE = asked ?? ''
/** What its names begin with. No domain has a slash: one community's names never begin another's. */
export const prefixOf = (domain: string) => `@${domain}/`

/** The names in STORE that are this page's (never Object.keys: that one sees every community's). */
export function keysOf(store: Storage): string[] {
  const out: string[] = []
  for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k !== null) out.push(k) }
  return out
}

if (HERE) {
  const P = prefixOf(HERE), S = Storage.prototype
  const get = S.getItem, set = S.setItem, del = S.removeItem, key = S.key, size = Object.getOwnPropertyDescriptor(S, 'length')!.get!
  const mine = (s: Storage) => { const out: string[] = []; for (let i = 0, n = size.call(s) as number; i < n; i++) { const k = key.call(s, i); if (k?.startsWith(P)) out.push(k) } return out }
  S.getItem = function (k) { return get.call(this, P + k) }
  S.setItem = function (k, v) { set.call(this, P + k, v) }
  S.removeItem = function (k) { del.call(this, P + k) }
  S.key = function (i) { return mine(this)[i]?.slice(P.length) ?? null }
  S.clear = function () { for (const k of mine(this)) del.call(this, k) }
  Object.defineProperty(S, 'length', { configurable: true, get(this: Storage) { return mine(this).length } })
  // another tab's change: ours by its own name, another community's not at all
  addEventListener('storage', (e) => {
    if (!e.isTrusted || e.key === null) return
    e.stopImmediatePropagation()
    if (e.key.startsWith(P)) dispatchEvent(new StorageEvent('storage', { key: e.key.slice(P.length), oldValue: e.oldValue, newValue: e.newValue, storageArea: e.storageArea, url: e.url }))
  }, true)

  const F = IDBFactory.prototype, open = F.open, gone = F.deleteDatabase, dbs = F.databases as F['databases'] | undefined
  F.open = function (n, v) { return v === undefined ? open.call(this, P + n) : open.call(this, P + n, v) }
  F.deleteDatabase = function (n) { return gone.call(this, P + n) }
  if (dbs) F.databases = async function () { return (await dbs.call(this)).filter((d) => d.name?.startsWith(P)).map((d) => ({ ...d, name: d.name!.slice(P.length) })) }

  if (typeof BroadcastChannel !== 'undefined') { const B = BroadcastChannel; window.BroadcastChannel = class extends B { constructor(n: string) { super(P + n) } } }
  if (typeof LockManager !== 'undefined') { const L = LockManager.prototype, ask = L.request as (...a: unknown[]) => Promise<unknown>; L.request = function (this: LockManager, n: string, ...a: unknown[]) { return ask.call(this, P + n, ...a) } as typeof L.request }

  // a page in a frame never leaves: other sites refuse to be shown in one (and it would lose its community). Such a link opens a tab
  addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (a && /^https?:$/.test(a.protocol) && a.origin !== location.origin && a.target !== '_blank') { a.target = '_blank'; a.rel = 'noopener noreferrer' }
  }, true)
  // the join cookie is written by a community's own chat host; here every community would share one
  Object.defineProperty(document, 'cookie', { configurable: true, get: () => '', set: () => { /* none */ } })
  // a page that isn't on show is hidden, whatever the tab is: what arrives behind another community stays unread, and no receipt
  // says somebody saw it (belfry-encryption, 26 Dec)
  const D = Document.prototype, state = Object.getOwnPropertyDescriptor(D, 'visibilityState')!.get!, focus = D.hasFocus
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (onShow ? state.call(document) : 'hidden') })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => document.visibilityState !== 'visible' })
  document.hasFocus = () => onShow && focus.call(document)
}
/** Is the app itself in front (its tab), whichever community is on show? For keeping connections and lists fresh; whether somebody
 *  SEES this page is document.visibilityState. */
const realState = typeof Document === 'undefined' ? undefined : Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState')?.get
export const appInFront = () => typeof document === 'undefined' || !realState || realState.call(document) === 'visible'
let onShow = false // until the shell says so
/** The shell shows this page, or something else in its place. */
export function setOnShow(on: boolean) { if (!HERE || on === onShow) return; onShow = on; document.dispatchEvent(new Event('visibilitychange')) }
type F = IDBFactory
