// The address of a file in a message is written by its sender. Fetching it from anywhere else than this community's own file server would
// tell a stranger's server the reader's address and when they are here (the lead, 27 Dec). So: ours, or the same file from ours by its hash.
import { BELFRY, OWN } from '../config'
import { bytesAt, NotThere } from './mailfetch'

const FILE = /^\/(?:blossom\/)?([0-9a-f]{64})(?:\.[a-z0-9]{1,8})?$/
/** The file named by URL (and X, its hash, when the message says it) on this community's own server; undefined: no such address. FOREIGN:
 *  the message named another place. */
export function ownFileUrl(url: string | undefined, x?: string): { url: string; /** the same file at the server's name of now */ now?: string; foreign: boolean } | undefined {
  const base = BELFRY.blossom.replace(/\/+$/, '')
  let u: URL | undefined
  try { u = new URL(url ?? '') } catch { /* none */ }
  const hash = u && !u.search ? FILE.exec(u.pathname)?.[1] : undefined
  if (u && hash && !u.username && !u.password) {
    const host = u.hostname.toLowerCase(), plain = !u.pathname.startsWith('/blossom/')
    if (u.protocol === 'https:' && !u.port && OWN.some((n) => host === (plain ? 'blossom.' + n : n))) return { url: u.href.replace(/#.*/, ''), now: `${base}/${hash}`, foreign: false }
    if (plain && u.origin === new URL(base).origin) return { url: u.href.replace(/#.*/, ''), foreign: false } // (tests: a local file server)
  }
  const h = x && /^[0-9a-f]{64}$/.test(x) ? x : hash
  return h ? { url: `${base}/${h}`, foreign: true } : undefined
}

/** The bytes of a file a message names, from our own server only, whatever address it gives. Throws NotThere when we don't have it. */
export async function ownFileBytes(url: string | undefined, x?: string, /** at most this long in all */ total?: number): Promise<Uint8Array> {
  const at = ownFileUrl(url, x)
  if (!at) throw new NotThere('no address of ours', true)
  return bytesAt(at.url, total).catch((e: unknown) => {
    if (at.now && at.now !== at.url && !(e instanceof DOMException)) return bytesAt(at.now, total) // (an old name of ours that only leads on)
    throw at.foreign && e instanceof NotThere ? new NotThere('not with us', true) : e
  })
}
