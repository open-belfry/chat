// A new version of the app (as core/freshbuild.ts does for one community's chat): looked for when the page comes back and every
// 15 minutes; the page reloads on the next return, never while something is typed, in the shell or in a community's page.
const entry = (html: string) => /\/assets\/multi-[A-Za-z0-9_-]+\.js/.exec(html)?.[0]
/** Does somebody have something open or half written, a file on its way, a recording, here or in a community's page (doing.ts)? (the same
 *  origin: the shell may look) */
export function busy(): boolean {
  const docs = [document, ...[...document.querySelectorAll('iframe')].map((f) => { try { return f.contentDocument } catch { return null } })]
  const doing = [...document.querySelectorAll('iframe')].some((f) => { try { return !!(f.contentWindow as { __belfryDoing?: () => boolean } | null)?.__belfryDoing?.() } catch { return false } })
  return doing || docs.some((d) => !!d && (!!d.querySelector('dialog[open], .sheet') || [...d.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not([type]), input[type=text], input[type=search], input[type=email]')].some((x) => x.value.trim())))
}
const KEY = 'belfry-app:fresh'
/** none: nothing newer known. loading: a newer build is being fetched. ready: it is here; the next load of the page is it. */
export type Fresh = 'none' | 'loading' | 'ready'
let state: Fresh = 'none', touched = false, wanted = false
const hearing = new Set<() => void>()
export const freshNow = () => state
export const onFresh = (f: () => void) => { hearing.add(f); return () => { hearing.delete(f) } }
const set = (s: Fresh) => { if (s === state) return; state = s; for (const f of hearing) f(); if (s === 'ready') take() }
const mine = () => entry([...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((s) => new URL(s.src).pathname).join(' '))
/** Is there a newer build at the server? (a kept page: sw.js; a page without a service worker takes it from the network) */
export async function look(): Promise<Fresh> {
  if (state === 'ready' || !navigator.onLine) return state
  try {
    const r = await fetch('/?new=' + Date.now(), { cache: 'no-store' }) /* (this address is never among what is kept) */, now = r.ok ? entry(await r.text()) : undefined, me = mine()
    if (!me || !now || now === me) return state
    const reg = await navigator.serviceWorker?.getRegistration()
    if (!reg || !navigator.serviceWorker.controller) { set('ready'); return state }
    set('loading')
    await reg.update().catch(() => { /* offline: at the next look */ })
    const w = reg.installing ?? reg.waiting
    if (!w || w.state === 'activated') { if (await kept(now)) set('ready') } else w.addEventListener('statechange', () => { if (w.state === 'activated') set('ready'); if (w.state === 'redundant' && state === 'loading') set('none') })
  } catch { /* no connection: next time */ }
  return state
}
/** The page that opens next, from the device, is the build that starts with FILE. */
async function kept(file: string) { try { const r = await caches.match('/index.html'); return !!r && entry(await r.text()) === file } catch { return false } }
/** Asked for by the person (the app's settings): loaded, then opened. */
export async function update(): Promise<Fresh> { wanted = true; const s = await look(); if (s === 'ready') take(); else if (s === 'none') wanted = false; return s }
/** The new build takes over when that takes nothing from anybody: asked for, or before the first touch, or when the app comes back to the
 *  front. Never while something is typed. Once for each build. */
function take(back = false) {
  if (state !== 'ready' || !(wanted || back || !touched) || (!wanted && busy())) return
  void latest().then((id) => {
    try { if (!wanted && sessionStorage.getItem(KEY) === id) return; sessionStorage.setItem(KEY, id) } catch { if (!wanted) return }
    location.reload()
  })
}
const latest = async () => { try { const r = await caches.match('/index.html'); return (r && entry(await r.text())) ?? 'network' } catch { return 'network' } }
export function watch() {
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { touched = true }, { capture: true, once: true })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { take(true); void look() } })
  setInterval(() => void look(), 15 * 60e3)
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    // (it came by itself, without our asking: the browser looks for a new sw.js at each start)
    const had = !!navigator.serviceWorker.controller
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) void latest().then((f) => { if (f !== 'network' && f !== mine()) set('ready') }) })
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(() => look(), () => { /* it works, only not offline */ })
  }
}
