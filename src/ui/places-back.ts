// UI-108 (the lead, 23 Dec): going back shows a screen where it was left: Messages, Groups, a channel's feed, To-dos, any
// list on a phone. Phone.tsx notes the place as a screen goes (the page still holds it then) and puts it back when one
// returns to it. A chat left at its newest message has no place: it opens at the newest again, with what came since.
import { wentBack } from './common'

const kept = new Map<string, (number | undefined)[]>()
const MOST = 40

const scrollers = (screen: Element | null) => [...(screen?.querySelectorAll<HTMLElement>('.scroll') ?? [])]

/** The places of SCREEN, the one shown at route AT, as it leaves. */
export function keepPlaces(at: string, screen: Element | null) {
  if (!screen) return
  kept.delete(at)
  kept.set(at, scrollers(screen).map((el) => (el.dataset.chat && el.scrollHeight - el.scrollTop - el.clientHeight < 80 ? undefined : el.scrollTop)))
  if (kept.size > MOST) kept.delete(kept.keys().next().value!)
}

/** Back on route AT: its places again. What a list still loads may make it tall enough only a frame later. */
export function putPlaces(at: string, screen: Element | null) {
  const places = wentBack() ? kept.get(at) : undefined
  if (!places) return
  const put = () => scrollers(screen).forEach((el, i) => { const p = places[i]; if (p !== undefined && Math.abs(el.scrollTop - p) > 1) el.scrollTop = p })
  put()
  requestAnimationFrame(put)
}

/** Back at the address on show, and it was left at its end (a chat at its newest message). */
export const leftAtEnd = () => {
  const at = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent).join('/')
  const p = kept.get(at)
  return wentBack() && !!p?.length && p.every((x) => x === undefined)
}

/** A chat about to mount at the address on show: whether it comes back to a place above its newest message
 *  (it must not count as read to the end). */
export const comesBackUp = () => {
  const at = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent).join('/')
  return wentBack() && matchMedia('(max-width: 899px)').matches && kept.get(at)?.some((p) => p !== undefined) === true
}
