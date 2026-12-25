// vectors/new-device.json (belfry-android; docs/encrypted.md §28) against the web's own enc/runtime.ts, whole: only the relay, the store,
// the device's store and the clock are played. A message from a device added since its author's lists were read waits for a fresh read.
//   node tools/vectors/new-device.mjs
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), out = path.join(root, 'tools/vectors/.newdevice.mjs')
const vec = JSON.parse(readFileSync(path.join(root, 'vectors/new-device.json'), 'utf8'))
const stub = `
const W = globalThis.__W
export const belfryFetch = async () => { throw new Error('offline') }
export const PRIV_RECEIPT_KIND = 8576, takeGroupReceipt = () => {}
export const metadataPinned = () => true
export const BELFRY = { api: 'https://belfry.example/api/v1', mainRelay: 'wss://main' }
export const belfryNostrKey = () => W.belfry, belfryGroupsKey = () => '', encryptedFormat = () => 3, loadAccessInfo = async () => {}, onAccessInfo = () => {}
export const kvGet = async () => undefined, kvSet = async () => {}
export const all = () => W.list, addEvents = (l) => W.add(l), latestCreatedAt = () => 0, outboxItems = () => [], recheck = () => {}, setRefuse = () => {}, subscribe = (f) => { W.subs.push(f) }
export const allGroups = () => W.groups, group = (h) => W.groups.find((g) => g.id === h), setEncryptedHere = () => {}
export const connectionOf = () => 1, enqueueSigned = async () => {}, me = () => W.me, onEose = () => {}, onOutbox = () => {}, setEncryptsFiles = () => {}, setExtraGroupsFilters = () => {}, setExtraMainFilters = () => {}, setGroupWrap = () => {}, setPagedMainFilters = () => {}, setStreams = () => {}, syncMark = () => 1
export const queryPaged = (t, f) => (f[0].kinds.length === 1 && f[0].kinds[0] === 8570 ? W.read(f[0]['#p']) : new Promise(() => {}))
export const isKeyedGroup = () => false, openKeyed = () => 'no', startThreads = () => {}, threadsMaybeChanged = () => {}, keyedStill = () => true, wrapKeyed = async () => null
export const ensureMyHostsGroups = () => {}
`
await build({ entryPoints: [path.join(root, 'src/core/enc/runtime.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'played', setup(b) {
    b.onResolve({ filter: /^(\.\.\/(net|privreceipts|relayself|access|db|store|model|sync|applications)|\.\.\/\.\.\/config|\.\/threads)$/ }, () => ({ path: 'played', namespace: 'played' }))
    b.onLoad({ filter: /.*/, namespace: 'played' }, () => ({ contents: stub, loader: 'js' }))
  } }] })
const code = readFileSync(out, 'utf8'), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), eq = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
globalThis.document = { addEventListener() {}, visibilityState: 'visible' }
const RealDate = Date, from = performance.now()
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [Date.now()])) } static now() { return vec.now * 1000 + Math.floor(performance.now() - from) } }
let bad = 0
const run = async (c, n) => {
  const W = globalThis.__W = { me: vec.reader.account, belfry: vec.belfry, list: [], subs: [], reads: [], shown: new Set(), groups: [{ id: vec.group, isPod: true, closed: true, inviteOnly: true, members: new Set(vec.members), admins: new Set() }], byHook: false,
    add(l) { const fresh = l.filter((e) => !this.list.some((x) => x.id === e.id)); if (!fresh.length) return; for (const e of fresh) if (!e.sig) this.shown.add(e.id); this.list = [...this.list, ...fresh]; for (const f of this.subs) f() },
    read(accounts) { return new Promise((done) => this.reads.push({ accounts, done, own: !this.byHook, begun: this.byHook, at: performance.now() })) } }
  const file = out.replace('.mjs', `.${n}.mjs`); writeFileSync(file, code)
  const R = await import(file); (await import('node:fs')).unlinkSync(file)
  W.add(c.held); await R.startEnc(vec.reader.device_secret)
  const msgs = [], state = new Map(), judge = async () => { if (c.place === 'group') return; for (const e of msgs) if (state.get(e.id) !== 'refused' && state.get(e.id) !== 'shown') { const o = await R.openEnc(e); if (o.ok) W.shown.add(o.rumor.id); state.set(e.id, o.ok ? 'shown' : o.retry ? 'waiting' : 'refused') } }
  R.onEncKeys(() => void judge())
  let since = 0
  for (const [i, s] of c.steps.entries()) {
    const say = (what, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok   ' : 'FAIL '}${c.name} · step ${i + 1}: ${what}${ok ? '' : ' ' + JSON.stringify(got)}`) }
    if (s.do === 'arrives') { since = performance.now(); W.add(s.events); msgs.push(...s.events.filter((e) => e.kind === 8572)); await sleep(20); await judge(); await sleep(450) }
    else if (s.do === 'read_begins') { // one the app began by itself since, else one that begins now
      await sleep(1100)
      const own = W.reads.find((r) => !r.begun && !r.over && s.accounts.every((a) => r.accounts.includes(a)))
      if (own) own.begun = true; else { W.byHook = true; void R.testReadLists(s.accounts, 5000); W.byHook = false; await sleep(5) }
    } else if (s.do === 'read_ends' || s.do === 'read_fails') {
      const r = W.reads.find((x) => x.begun && !x.over); if (!r) { say('a read to end', false, W.reads.length); continue }
      r.over = true; r.done(s.do === 'read_fails' ? null : s.lists); await sleep(500); await judge()
      for (const f of W.subs) f() // (anything else that comes in: groups are judged at a change, or at the app's own timer)
      await sleep(450)
    } else {
      await judge(); const waits = R.encTest().waits, people = c.place !== 'group'
      const is = (id) => (people ? state.get(id) : waits ? 'waiting' : 'refused') // a group's message says nothing itself: not shown and nothing waited for = refused
      say('shown', eq(W.shown, s.shown), [...W.shown])
      for (const id of s.waiting) say('it waits', is(id) === 'waiting', is(id))
      for (const id of s.refused) say('it is refused', is(id) === 'refused', is(id))
      if (s.asks?.length) { for (let k = 0; k < 30 && !s.asks.every((a) => W.reads.some((r) => r.own && r.at >= since && r.accounts.includes(a))); k++) await sleep(100); say('its author’s lists were asked for', s.asks.every((a) => W.reads.some((r) => r.own && r.at >= since && r.accounts.includes(a))), W.reads.length) }
    }
  }
}
for (const [n, c] of vec.cases.entries()) await run(c, n)
console.log(bad ? `new-device: ${bad} FAIL` : `new-device: ${vec.cases.length} cases, all ok`); process.exit(bad ? 1 : 0)
