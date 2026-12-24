// What is left of the wide screen's stage: the menu folded to its icons, remembered on this device.
import { useState } from 'react'

/** The left bar folded to a 40 px rail of icons (WEB-36, branding/rail, rail-hover): « in its header folds it,
 *  » at its foot unfolds it; hovering the rail shows the whole bar over the page. Remembered on this device. */
const RAIL_KEY = 'belfry-rail'
export function useRail(): [boolean, (on: boolean) => void] {
  const [on, set] = useState(() => { try { return localStorage.getItem(RAIL_KEY) === '1' } catch { return false } })
  return [on, (v: boolean) => { try { localStorage.setItem(RAIL_KEY, v ? '1' : '0') } catch { /* private mode */ } set(v) }]
}
