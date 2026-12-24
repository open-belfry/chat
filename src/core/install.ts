// Install the chat as an app (Xavier, 2026-12-12: "make sure we can install the webapp as a PWA and
// put it in the docks on laptop"). Chrome and Edge hand us their install prompt
// (beforeinstallprompt, kept here: it fires once per page load, before anyone opens Accounts);
// Safari and Firefox have none, so the row tells where their menu has it.

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallPrompt | null = null
let installed = false
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPrompt; tell() })
addEventListener('appinstalled', () => { installed = true; deferred = null; tell() })

export function onInstallChange(f: () => void): () => void { subs.add(f); return () => { subs.delete(f) } }

/** Already opened as the installed app (its own window, the dock icon). */
export function runsInstalled(): boolean {
  return installed || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** The browser's own install prompt is ready (Chrome, Edge, Brave… on a laptop or Android). */
export const canPrompt = () => !!deferred

/** Show the browser's prompt; true when the person installed it. */
export async function promptInstall(): Promise<boolean> {
  const d = deferred
  if (!d) return false
  deferred = null
  await d.prompt()
  const { outcome } = await d.userChoice
  tell()
  return outcome === 'accepted'
}

/** Whose phone or computer this is, for what only one of them can open. */
export function madeBy(): 'apple' | 'android' | 'other' {
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod|Macintosh/.test(ua) ? 'apple' : /Android/.test(ua) ? 'android' : 'other'
}

export type Where = 'safari-mac' | 'ios' | 'firefox' | 'chromium' | 'other'
/** Which browser's menu to point to when there is no prompt. */
export function browserKind(): Where {
  const ua = navigator.userAgent
  const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1 // an iPad asks for a desktop site
  if (/iPhone|iPad|iPod/.test(ua) || touchMac) return 'ios'
  if (/Firefox\//.test(ua)) return 'firefox'
  if (/Chrome\/|Chromium\/|Edg\//.test(ua)) return 'chromium'
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return 'safari-mac'
  return 'other'
}
