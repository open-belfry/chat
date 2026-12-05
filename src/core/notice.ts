// A refusal that comes back after its screen is gone (a queued username or event address the belfry
// refused, UI-73): said once, as a toast with OK, until the Local first canvas gives it its own place.
import { touch } from './store'

let shown: string[] = []
export const notices = () => shown
export function notice(text: string) { shown = [...shown.filter((t) => t !== text), text].slice(-3); touch() }
export function dismissNotice(text: string) { shown = shown.filter((t) => t !== text); touch() }
