// docs/encrypted.md §16.6: do the belfry's signed device lists prove that DEVICE was dropped from ACCOUNT? The lists held here and the
// one in the belfry's answer are judged as ONE chain: an older list names the device, the newest doesn't, no fork, nothing unreadable
// above. A list alone never clears anything: the belfry's own word that the person did it comes first (runtime.ts, closed.ts).
import * as E from './core'

export function proofOfDrop(held: unknown[], sent: unknown, belfry: string, account: string, device: string): { others: boolean } | null {
  if (!belfry) return null
  const c = E.chainOf([...held, ...(sent && typeof sent === 'object' ? [sent] : [])], belfry, account)
  if (!c || c.fork || c.invalidAbove || E.current(c).devices.includes(device) || !c.lists.some((l) => l.devices.includes(device))) return null
  return { others: E.current(c).devices.some((x) => x !== device) }
}
