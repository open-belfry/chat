// My settings kept across my devices (docs/receipts.md §5, PRIV-37): one replaceable kind 30078 on the
// community relay, d = belfry:settings, content = NIP-44 to my own account key through the signer, as
// belfry:read. {"v": 1, "read_receipts": true | false}; keys this build doesn't know are kept on rewrite.
// Read receipts, on by default. Off works both ways: my devices send read "off" (delivered still goes),
// my e-mails carry ["receipts","off"] (no picture), and I see no blue on my own messages. Guests keep
// the setting on this device only.
import { kvGet, kvSet } from './db'
import { isGuest } from './invite'
import { reading } from './guestmode'
import { all, dropOutbox, outboxItems, subscribe, touch } from './store'
import { currentSigner, enqueue, isLocalOnly, me, onEose } from './sync'

export const SETTINGS_D = 'belfry:settings'
const KV = 'belfry-settings'

interface Kept { at: number; id: string; raw: Record<string, unknown> }
let kept: Kept = { at: 0, id: '', raw: {} }
let owner = ''
const done = new Set<string>()

/** Read receipts (default on). */
export const readReceipts = (): boolean => kept.raw.read_receipts !== false
export const readReceiptsOff = () => !readReceipts()

const shared = () => !reading() && !isGuest(me())
const dOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'd')?.[1]

/** Change read receipts: kept here at once, then my settings event goes out (the outbox). */
export async function setReadReceipts(on: boolean) {
  const raw = { ...kept.raw, v: 1, read_receipts: on } // unknown keys kept
  kept = { ...kept, raw, at: Math.floor(Date.now() / 1000) }
  touch()
  void kvSet(KV, kept)
  if (!shared() || !me()) return // a guest: this device only
  let content: string
  try { content = await currentSigner().encrypt(me(), JSON.stringify(raw)) } catch { return } // the signer away: kept here, written next change
  for (const o of outboxItems()) if (o.kind === 30078 && o.status === 'queued' && !o.tries && o.tags.some((t) => t[0] === 'd' && t[1] === SETTINGS_D)) await dropOutbox(o.localId)
  try { await enqueue('main', { kind: 30078, content, tags: [['d', SETTINGS_D]] }) } catch { /* guest mode: this device only */ }
}

let scanning = false
async function scan() {
  if (scanning) return
  scanning = true
  try {
    const mine = me()
    if (!mine) return
    for (const e of all(mine)) {
      if (e.kind !== 30078 || e.pubkey !== mine || e.pending || done.has(e.id) || dOf(e) !== SETTINGS_D) continue
      done.add(e.id)
      if (e.created_at < kept.at || (e.created_at === kept.at && e.id >= kept.id && kept.id)) continue // an older copy
      let raw: unknown
      try { raw = JSON.parse(await currentSigner().decrypt(mine, e.content)) } catch { continue }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
      kept = { at: e.created_at, id: e.id, raw: raw as Record<string, unknown> }
      void kvSet(KV, kept)
      touch()
    }
  } finally { scanning = false }
}

let listening = false
export async function startSettings() {
  if (owner === me()) return
  owner = me(); kept = { at: 0, id: '', raw: {} }; done.clear()
  if (!listening) {
    listening = true
    onEose((t) => { if (t === 'main') void scan() })
    let t: ReturnType<typeof setTimeout> | null = null
    subscribe(() => { t ??= setTimeout(() => { t = null; void scan() }, 400) })
  }
  const k = await kvGet<Kept>(KV).catch(() => undefined)
  if (k && typeof k === 'object' && k.raw) { kept = k; touch() }
  if (isLocalOnly()) return
  void scan()
}

/** demo tests */
export const settingsNow = () => kept.raw
