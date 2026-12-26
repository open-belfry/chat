// Signing out, in one place (26 Dec: a second tab stayed signed in, and its things could reach the next person). Sign out, Forget this
// device, a device removed by another one, and leaving a guest's session for one's own account all go this way:
//   1. the browser moves to another slot (accounts.ts moveOut): every other tab stops, clears its memory and starts again;
//   2. the belfry ends the session (5 s at most; when it can't be told, the person reads that it is still among their devices);
//   3. this account's database is emptied, then deleted. If a page still has it open, the deletion waits by itself; nobody else does.
import { emptyDb, forgetAll, moveOut, sweep } from './accounts'
import { holdDb } from './db'
import { stop } from './sync'

/** sessionStorage: said once on the start screen after a sign-out the belfry couldn't be told of (not a belfry- key) */
const STILL_LISTED = 'signed-out-still-listed'
export function takeStillListed(): boolean { try { const v = sessionStorage.getItem(STILL_LISTED); sessionStorage.removeItem(STILL_LISTED); return v === '1' } catch { return false } }

/** TELL: ends the session at the belfry; false when it couldn't. FRESH: onto an empty slot, whatever other accounts there are. */
export async function endHere(tell?: () => Promise<boolean>, fresh = false): Promise<{ told: boolean; another: boolean }> {
  const own = await holdDb()
  document.documentElement.classList.add('signing-out') // nothing of the account stays on screen while the belfry is told
  const { another } = moveOut(fresh)
  const told = tell ? await tell().catch(() => false) : true
  stop()
  await own.empty()
  sweep()
  if (!told) try { sessionStorage.setItem(STILL_LISTED, '1') } catch { /* private mode */ }
  return { told, another }
}

/** Forget this device: every account, every key. TELL ends each account's session. */
export async function forgetEverything(tell: () => Promise<boolean>) {
  const own = await holdDb()
  document.documentElement.classList.add('signing-out')
  const dbs = forgetAll()
  const told = await tell().catch(() => false)
  stop()
  await own.empty()
  for (const d of dbs) await Promise.race([emptyDb(d), new Promise((r) => setTimeout(r, 1500))]).catch(() => { /* deleted by the sweep */ })
  sweep()
  if (!told) try { sessionStorage.setItem(STILL_LISTED, '1') } catch { /* private mode */ }
}
