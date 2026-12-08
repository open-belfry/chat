// Writes vectors/typing-encrypted.json (docs/typing.md §7: typing in encrypted conversations, kind
// 28572): every key, nonce and date fixed, so the file is the same on every run. The same accounts,
// devices and lists as vectors/encrypted.json (sha256("belfry-vector:" + name)): Sam (devices d1, d2;
// d1 dropped by list 3 at 3000; the agent a reader of list 3), Lina (c1), the agent (its own key as
// "self"). Apps check their reading against it (tools/vectors/check.mjs for the web); the expected
// values come from src/core/enc/core.ts at the time of writing, then reviewed by hand.
//   node tools/vectors/gen-typing-encrypted.mjs
import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const out = path.join(root, 'tools/vectors/.enc.mjs')
await build({ entryPoints: [path.join(root, 'src/core/enc/core.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const E = await import(out + '?' + Date.now())
const S = await (async () => { const o = path.join(root, 'tools/vectors/.sc.mjs'); await build({ stdin: { contents: "export { signWith } from './src/core/sealedcore'", resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: o, logLevel: 'error' }); return import(o + '?' + Date.now()) })()
const { getPublicKey } = await import('nostr-tools')

const h = (s) => createHash('sha256').update(s).digest()
const sk = (name) => new Uint8Array(h('belfry-vector:' + name))
const hex = (u) => Buffer.from(u).toString('hex')
const pub = (name) => getPublicKey(sk(name))
const nonce = (label) => (i) => new Uint8Array(h(`nonce:${label}:${i}`))
const aux = new Uint8Array(32)
// a typing event's seal is dated as its outer event (now)
const fixed = (label, at) => ({ at, sealAt: at, oneTime: sk('once:' + label), nonce: nonce(label), aux })
const signed = (name, t) => S.signWith(sk(name), t, aux)

const B = 'belfry'
const keys = { belfry: pub(B), sam: pub('sam'), lina: pub('lina'), agent: pub('agent'), d1: pub('d1'), d2: pub('d2'), c1: pub('c1'), other: pub('other') }
const list = (account, n, prev, devices, at, readers = [], self = false) =>
  signed(B, { kind: 8570, created_at: at, tags: [['p', account], ['n', String(n)], ...(prev ? [['prev', prev]] : []), ...[...devices].sort().map((d) => ['device', d]), ...(self ? [['device', account, 'self']] : []), ...readers.map((r) => ['device', r, 'reader'])], content: '' })
const L1 = list(keys.sam, 1, null, [keys.d1], 1000)
const L2 = list(keys.sam, 2, L1.id, [keys.d1, keys.d2], 2000)
const L3 = list(keys.sam, 3, L2.id, [keys.d2], 3000, [keys.agent])
const LC1 = list(keys.lina, 1, null, [keys.c1], 1500)
const LA1 = list(keys.agent, 1, null, [], 1200, [], true)
const lists = [L1, L2, L3, LC1, LA1]
const chains = (a) => (a === keys.belfry ? E.SERVICE : E.chainOf(lists, keys.belfry, a) ?? undefined)
const AT = 3300

// ---- people: a key for Sam, Lina and the agent ---------------------------------------------------
const kp = E.newKey(sk('typing-conv-key'))
const people3 = [keys.agent, keys.lina, keys.sam]
const keyPeople = E.peopleId(people3)
// Sam's d2 types: the rumor names every other person; one copy per OTHER person (none to Sam)
const r = (author, ps, at = AT, stop = false, kind) => { const x = E.typingRumor(author, ps.map((p) => ['p', p]), at, stop); return kind ? E.withId({ ...x, kind }) : x }
const sent = E.peopleTyping(sk('d2'), r(keys.sam, [keys.agent, keys.lina]), kp.K, people3, keys.sam, fixed('t1', AT))
const toLina = sent.find((e) => e.tags[0][1] === keys.lina)
const one = (dev, rumor, label, at = AT) => E.peopleTyping(sk(dev), rumor, kp.K, [keys.lina], keys.sam, fixed(label, at))[0]
const pcase = (name, message, me, now, k = kp.k) => ({ name, message, k, me, now, expect: E.readPeopleTyping(message, k, keyPeople, chains, me, now) })
const stopMsg = one('d2', r(keys.sam, [keys.agent, keys.lina], AT, true), 't2')
const msgKind = E.peopleMessage(sk('d2'), E.withId({ kind: 14, pubkey: keys.sam, created_at: AT, tags: [['p', keys.lina]], content: 'hi' }), kp.K, [keys.lina], keys.sam, fixed('t9', AT))[0]
const people = {
  K: kp.K, k: kp.k, people: people3, key_people: keyPeople,
  send: {
    about: 'Sam (device d2) typing to Lina and the agent: one 28572 per other person, none to Sam; p, then d = alias(K, that person); each by its own one-time key (here one fixed key, nonces 100 + i)',
    rumor: r(keys.sam, [keys.agent, keys.lina]), events: sent,
    expect_count: sent.length, expect_tags: sent.map((e) => e.tags), expect_aliases: people3.filter((a) => a !== keys.sam).map((a) => ({ account: a, alias: E.alias(kp.K, a) })),
  },
  read: [
    pcase('Lina reads Sam typing: ok (peers: Sam and the agent, Lina left out)', toLina, keys.lina, AT + 2),
    pcase('exactly 10 s after the rumor: ok', toLina, keys.lina, AT + 10),
    pcase('11 s after the rumor: dropped', toLina, keys.lina, AT + 11),
    pcase('11 s before the rumor (from the future): dropped', toLina, keys.lina, AT - 11),
    pcase('read with another key: dropped', toLina, keys.lina, AT + 2, E.newKey(sk('typing-wrong')).k),
    pcase('Lina’s copy read by Sam, who holds K too (his own typing): dropped', toLina, keys.sam, AT + 2),
    pcase('a stop: ok, stop true', stopMsg, keys.lina, AT + 2),
    pcase('the seal by the agent (a reader of Sam, not his device) as Sam: dropped', one('agent', r(keys.sam, [keys.agent, keys.lina]), 't4'), keys.lina, AT + 2),
    pcase('d1 (dropped by list 3 at 3000) typing at 3700, after the grace: dropped', one('d1', r(keys.sam, [keys.agent, keys.lina], 3700), 't5', 3700), keys.lina, 3702),
    pcase('Lina’s account key (not her device) signs the seal: dropped', E.peopleTyping(sk('lina'), r(keys.lina, [keys.agent, keys.sam]), kp.K, [keys.sam], keys.lina, fixed('t6', AT))[0], keys.sam, AT + 2),
    pcase('a rumor naming other people than the key’s: dropped', one('d2', r(keys.sam, [keys.other]), 't7'), keys.lina, AT + 2),
    pcase('a kind 14 inside a 28572: dropped (only 20100 there)', one('d2', r(keys.sam, [keys.agent, keys.lina], AT, false, 14), 't10'), keys.lina, AT + 2),
    pcase('an 8572 (a message) handed to the typing reader: dropped', msgKind, keys.lina, AT + 2),
  ],
}

// ---- a private group --------------------------------------------------------------------------------
const G = 'pod-garden-7f3a'
const gk = E.newKey(sk('typing-group-key'))
const gr = (author, tags, at = AT, stop = false) => E.typingRumor(author, tags, at, stop)
const gsend = (account, dev, rumor, label, at = AT) => signed(account, E.groupTyping(sk(dev), rumor, gk.K, G, fixed(label, at)))
const ok = gsend('sam', 'd2', gr(keys.sam, [['h', G]]), 'g1')
const gcase = (name, message, me, now, k = gk.k) => ({ name, message, k, me, now, expect: E.readGroupTyping(message, k, G, chains, me, now) })
const group = {
  group: G, K: gk.K, k: gk.k,
  send: { about: 'Sam (device d2) typing in the group: one 28572 by his account, tags h then d = K, content the seal JSON', event: ok, expect_tags: ok.tags },
  read: [
    gcase('Lina reads Sam typing: ok', ok, keys.lina, AT + 2),
    gcase('in a thread (e = its root): ok, root given', gsend('sam', 'd2', gr(keys.sam, [['h', G], ['e', 'f'.repeat(64)]]), 'g2'), keys.lina, AT + 2),
    gcase('a stop: ok, stop true', gsend('sam', 'd2', gr(keys.sam, [['h', G]], AT, true), 'g3'), keys.lina, AT + 2),
    gcase('11 s after the rumor: dropped', ok, keys.lina, AT + 11),
    gcase('read as Sam (my own typing): dropped', ok, keys.sam, AT + 2),
    gcase('read with another key: dropped', ok, keys.lina, AT + 2, E.newKey(sk('typing-wrong')).k),
    gcase('the outer event by Lina for a rumor by Sam: dropped', gsend('lina', 'd2', gr(keys.sam, [['h', G]]), 'g4'), keys.agent, AT + 2),
    gcase('Lina (a plain member) signs the outer and the seal with her account key, no device: dropped', gsend('lina', 'lina', gr(keys.lina, [['h', G]]), 'g5'), keys.sam, AT + 2),
    gcase('a rumor for another group: dropped', gsend('sam', 'd2', gr(keys.sam, [['h', 'pod-other']]), 'g6'), keys.lina, AT + 2),
  ],
}

const doc = {
  about: 'docs/typing.md §7 (collective-belfry): typing in an encrypted conversation is a kind 20100 rumor framed exactly as an 8572 (docs/encrypted.md), outer kind 28572 (ephemeral), dated now. People: one copy per OTHER person, by a one-time key, tags p + d = alias(K, person). Private group: one event by the account, tags h + d = K, content the seal. A reader opens it with a key it already holds, accepts it as it would a message (acceptPeopleMessage / acceptGroupMessage === ok), the rumor a 20100 not by the reader, |rumor.created_at - now| <= 10; anything else is dropped (expect null). The lists below are those of vectors/encrypted.json. Every secret is a test key (sha256 of "belfry-vector:" + name).',
  keys, belfry: keys.belfry, lists, skew: E.TYPING_SKEW,
  people, group,
}
const text = JSON.stringify(doc, null, 1) + '\n'
writeFileSync(path.join(root, 'vectors/typing-encrypted.json'), text)
console.log('vectors/typing-encrypted.json', createHash('sha256').update(text).digest('hex'))
