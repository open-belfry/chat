// A new version of the app (as core/freshbuild.ts does for one community's chat): looked for when the page comes back and every
// 15 minutes; the page reloads on the next return, never while something is typed, in the shell or in a community's page.
const entry = (html: string) => /\/assets\/multi-[A-Za-z0-9_-]+\.js/.exec(html)?.[0]
/** Does somebody have something open or half written, here or in a community's page? (the same origin: the shell may look) */
export function busy(): boolean {
  const docs = [document, ...[...document.querySelectorAll('iframe')].map((f) => { try { return f.contentDocument } catch { return null } })]
  return docs.some((d) => !!d && (!!d.querySelector('dialog[open], .sheet') || [...d.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not([type]), input[type=text], input[type=search], input[type=email]')].some((x) => x.value.trim())))
}
let pending = '', hidden = 0
export async function look(): Promise<string> {
  if (pending || !navigator.onLine) return pending
  const mine = entry([...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((s) => new URL(s.src).pathname).join(' '))
  try { const r = await fetch('/', { cache: 'no-store' }); const now = r.ok ? entry(await r.text()) : undefined; if (mine && now && now !== mine) pending = now } catch { /* offline: next time */ }
  return pending
}
const KEY = 'belfry-app:fresh'
function reload() {
  if (!pending || busy()) return
  try { if (sessionStorage.getItem(KEY) === pending) return; sessionStorage.setItem(KEY, pending) } catch { /* once per page anyway */ }
  location.reload()
}
export function watch() {
  document.addEventListener('visibilitychange', () => { if (document.hidden) { hidden = Date.now(); return } const long = Date.now() - hidden > 30e3; void look().then(() => { if (long) reload() }) })
  setInterval(() => void look(), 15 * 60e3)
  setTimeout(() => void look(), 5e3) // (the page itself comes from what is kept: sw.js)
  if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js').catch(() => { /* it works, only not offline */ })
}
