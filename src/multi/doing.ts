// What a community's page is in the middle of, for the app's shell: a new version never reloads the app under it (fresh.ts; the lead, 28
// Dec). Typed words and open sheets the shell sees by itself; this is the rest. Choosing or taking a photo puts the app in the back on a
// phone, and coming back is just when a new version would take over.
import { HERE } from '../core/scope'

const PICK_MS = 5 * 60e3, SETTLE_MS = 3000
let picking = 0 // until when a file may still come
const recorders = new Set<MediaRecorder>(), uploads = new Set<XMLHttpRequest>()
/** Files chosen and not sent yet (in a composer, an expense, a note), a file being chosen, a recording (paused too), an upload under way. */
export const doing = () => Date.now() < picking || [...recorders].some((r) => r.state !== 'inactive') || uploads.size > 0 || !!document.querySelector('.previews, .comp-files, .exp-files, .ne-pics')

if (HERE) {
  // (a hidden field opened by a button gets its click too)
  addEventListener('click', (e) => { const i = e.target as HTMLInputElement | null; if (i?.tagName === 'INPUT' && i.type === 'file' && !i.disabled) picking = Date.now() + PICK_MS }, true)
  // answered: a moment for it to stand in the composer
  addEventListener('change', (e) => { if ((e.target as HTMLInputElement | null)?.type === 'file') picking = Date.now() + SETTLE_MS }, true)
  addEventListener('cancel', (e) => { if ((e.target as HTMLInputElement | null)?.type === 'file') picking = 0 }, true)
  if (typeof MediaRecorder !== 'undefined') { const P = MediaRecorder.prototype, start = P.start; P.start = function (ms) { recorders.add(this); this.addEventListener('stop', () => setTimeout(() => recorders.delete(this), SETTLE_MS), { once: true }); start.call(this, ms) } }
  // (every file goes up by XMLHttpRequest, core/sync.ts upload(): nothing else uses one)
  const X = XMLHttpRequest.prototype, go = X.send
  X.send = function (b) { uploads.add(this); this.addEventListener('loadend', () => uploads.delete(this), { once: true }); try { go.call(this, b) } catch (x) { uploads.delete(this); throw x } }
  ;(window as unknown as { __belfryDoing?: () => boolean }).__belfryDoing = doing
}
