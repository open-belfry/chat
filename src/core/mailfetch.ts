// A large e-mail's body lies on the file server. When it can't be fetched the e-mail shows without it and is fetched again: later each
// time, at once when the connection is back or the person opens it. A body that isn't there (404, 410), or that comes but isn't the
// e-mail, may still come right: a few tries over days, then only by hand. (The lead, 27 Dec: one failed fetch left the sentence for good.)
export interface Unfetched { /** tries so far */ n: number; /** when the next is due (ms) */ at: number; /** tries that found nothing there */ gone?: number; /** no more by itself */ stopped?: boolean }

/** More than any e-mail the belfry takes. */
const MOST = 60_000_000
const MIN = 60_000, HOUR = 60 * MIN
const LATER = [MIN, 5 * MIN, 30 * MIN, 2 * HOUR, 6 * HOUR, 12 * HOUR], GONE = [HOUR, 24 * HOUR, 72 * HOUR]
/** The file server answered, and it isn't there; or what is there isn't this e-mail. FINAL: it named no address of ours, no use to wait. */
export class NotThere extends Error { constructor(why: string, public final = false) { super(why) } }

/** What stands in lists and previews in the body's place. */
const NOT_YET = '(This e-mail couldn’t be loaded yet.)', NO_MORE = '(This e-mail isn’t available any more.)'
export const placeText = (u: Unfetched) => (u.stopped ? NO_MORE : NOT_YET)
/** …and what builds before this one left there for good. */
export const OLD_WORDS = '(This e-mail is stored on the file server and could not be fetched.)'

export function afterFail(was: Unfetched | undefined, err: unknown, now = Date.now()): Unfetched {
  const n = (was?.n ?? 0) + 1, gone = (was?.gone ?? 0) + (err instanceof NotThere ? 1 : 0)
  if (err instanceof NotThere) return err.final || gone > GONE.length ? { n, gone, at: Infinity, stopped: true } : { n, gone, at: now + GONE[gone - 1] }
  return { n, at: now + LATER[Math.min(n - 1, LATER.length - 1)], ...(gone ? { gone } : {}) }
}

/** The bytes at URL, or why not: from there and nowhere else (no redirect), never longer than a minute (it used to hold up every other
 *  private message), never more than MOST. */
export async function bytesAt(url: string, ms = 60_000, most = MOST): Promise<Uint8Array> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (r.status === 404 || r.status === 410) throw new NotThere('not there')
  if (!r.ok) throw new Error('the file server answered ' + r.status)
  const tooBig = () => new NotThere('too large', true)
  if (Number(r.headers.get('content-length')) > most) { void r.body?.cancel().catch(() => {}); throw tooBig() }
  if (!r.body) return new Uint8Array(await r.arrayBuffer())
  const parts: Uint8Array[] = [], from = r.body.getReader()
  let n = 0
  for (;;) {
    const { done, value } = await from.read()
    if (done) break
    n += value.length
    if (n > most) { void from.cancel().catch(() => {}); throw tooBig() }
    parts.push(value)
  }
  const all = new Uint8Array(n)
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.length }
  return all
}
