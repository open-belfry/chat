// Writes vectors/expenses.json: the shared cases of docs/expenses.md. Fixed keys and dates, the same file on
// every run; the values come from src/core/expenses.ts, and the server's tests work every one out again in
// Python on their own (services/onboarding/tests/test_expenses.py).
//   node --experimental-strip-types tools/vectors/gen-expenses.mjs
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import * as X from '../../src/core/expenses.ts'

// the public keys of the secret keys 01…01, 02…02, 03…03 and 04…04 bytes, as in dm-todos.json, in key order
const ana = '1b84c5567b126440995d3ed5aaba0565d71e1834604819ff9c17f5e9d5dd078f', ben = '4d4b6cd1361032ca9bd2aeb9d900aa4d45d9ead80ac9423374c451a7254d0766'
const chloe = '531fe6068134503d2723133227c867ac8fa6c83c537e9a44c3c5bdbdcb1fe337', out = '462779ad4aad39514614751a71085f2f10e1c7a593e4e030efb5b8721ce55b0b'
const P = [ana, ben, chloe], T = 1798360000
const ev = (pubkey, created_at, kind, tags, content = '') => ({ id: createHash('sha256').update(JSON.stringify([0, pubkey, created_at, kind, tags, content])).digest('hex'), pubkey, created_at, kind, tags, content })
const G = [['h', 'kitchen']], C = P.map((p) => ['p', p])
const eq = (amount, who, first) => X.splitEqually(amount, who, first)
const dinner = { type: 'expense', title: '🍕 Dinner', amount: 4250, unit: 'eur', date: '2026-12-27', payers: [{ who: ana, amount: 4250 }], shares: eq(4250, P, ana), split: 'equal' }
const rec = (by, at, d, place = G) => ev(by, at, 2110, [...X.versionTags(d), ...place], d.title)
const edit = (by, at, id, d, place = G) => ev(by, at, 1010, [['e', id], ...X.versionTags(d), ...place], d.title)
const swap = (r, f) => { const tags = f(r.tags.map((t) => [...t])); return ev(r.pubkey, r.created_at, r.kind, tags, r.content) }
const set = (k, ...v) => (l) => l.map((t) => (t[0] === k ? [k, ...v] : t))
const without = (k) => (l) => l.filter((t) => t[0] !== k)

// one that came inside an 8572 dated AT
const inside = (r, at) => ({ ...r, outer: at })

// ---- which records count
const d1 = rec(ana, T, dinner), c1 = rec(ana, T, dinner, C)
const back = { type: 'transfer', title: '', amount: 2000, unit: 'eur', date: '2026-12-25', payers: [{ who: ben, amount: 2000 }], shares: [{ who: ana, amount: 2000 }], split: 'amounts' }
const read = [
  ['an equal expense', d1, null], ['the same in a private conversation', c1, P],
  ['two payers', rec(ana, T, { ...dinner, payers: [{ who: ana, amount: 4000 }, { who: ben, amount: 250 }] }), null],
  ['a transfer without a title', rec(ben, T, back), null],
  ['an income', rec(ana, T, { ...dinner, type: 'income', title: 'Soup tickets' }), null],
  ['yen: no decimals', rec(ana, T, { ...dinner, unit: 'jpy' }), null],
  ['no split tag: amounts', swap(d1, without('split')), null],
  ['parts with a weight missing: amounts, the money counts', swap(d1, (l) => set('split', 'parts')(l).map((t, i) => (t[0] === 'share' && t[1] === ben ? t.slice(0, 3) : t))), null],
  ['29 February of a leap year', swap(d1, set('date', '2028-02-29')), null],
  ['inside an 8572 of the same time', inside(c1, T), P], ['five minutes ahead of its 8572: still counts', inside(c1, T - 300), P],
  ['written offline, sent two days later', inside(c1, T + 172800), P], ['dated ahead of its 8572', inside(c1, T - 301), P], ['a private group: dated ahead of its 8572', inside(d1, T - 301), null],
  ['no type', swap(d1, without('type')), null], ['an unknown type', swap(d1, set('type', 'gift')), null], ['two types', swap(d1, (l) => [...l, ['type', 'income']]), null],
  ['a decimal amount', swap(d1, set('amount', '42.50')), null], ['a zero in front', swap(d1, set('amount', '04250')), null], ['nothing', swap(d1, set('amount', '0')), null], ['minus', swap(d1, set('amount', '-4250')), null], ['13 digits', swap(d1, set('amount', '1000000000000')), null],
  ['a capital unit', swap(d1, set('unit', 'EUR')), null], ['an unknown unit', swap(d1, set('unit', 'zzz')), null],
  ['30 February', swap(d1, set('date', '2026-02-30')), null], ['29 February of an ordinary year', swap(d1, set('date', '2026-02-29')), null], ['a date in seconds', swap(d1, set('date', '1798360000')), null],
  ['no payer', swap(d1, without('payer')), null], ['the payers one cent short', swap(d1, set('payer', ana, '4249')), null],
  ['the shares one cent over', swap(d1, (l) => l.map((t) => (t[0] === 'share' && t[1] === ben ? [...t.slice(0, 2), '1418', '1'] : t))), null],
  ['somebody twice among the shares', swap(d1, (l) => l.map((t) => (t[0] === 'share' && t[1] === ben ? ['share', ana, ...t.slice(2)] : t))), null],
  ['a share of nothing', swap(d1, (l) => [...l, ['share', out, '0', '1']]), null],
  ['a transfer to oneself', rec(ben, T, { ...back, shares: [{ who: ben, amount: 2000 }] }), null], ['a transfer to two people', rec(ben, T, { ...back, shares: eq(2000, [ana, chloe], ana) }), null],
  ['no place', swap(d1, without('h')), null], ['a conversation: an h tag', d1, P], ['a conversation: its p lack somebody', swap(c1, (l) => l.filter((t) => !(t[0] === 'p' && t[1] === chloe))), P],
  ['a conversation: written by somebody outside', rec(out, T, dinner, C), P],
  ['a conversation: a share for somebody outside', rec(ana, T, { ...dinner, shares: eq(4250, [ana, ben, out], ana) }, C), P],
].map(([name, event, people]) => { const v = X.readVersion(event, people); return typeof v === 'string' ? { name, event, people, dropped: v } : { name, event, people, version: v } })

// ---- which version counts
const more = { ...dinner, amount: 4000, payers: [{ who: ana, amount: 4000 }], shares: eq(4000, P, ana) }
const e1 = edit(ben, T + 60, d1.id, more), e2 = edit(chloe, T + 120, d1.id, { ...dinner, title: '🍝 Dinner' })
const s1 = edit(ben, T + 60, d1.id, { ...dinner, title: 'One' }), s2 = edit(chloe, T + 60, d1.id, { ...dinner, title: 'Two' })
const gone = edit(ben, T + 200, d1.id, { ...dinner, removed: true }), again = edit(ana, T + 300, d1.id, dinner)
const say = (by, at, id, text) => ev(by, at, 2103, [['e', id], ['k', '2110'], ...G], text)
const histories = [
  ['edited by somebody else', [d1, e1]], ['two edits, received in the wrong order', [e2, d1, e1]],
  ['two edits in the same second: the lowest id counts', [d1, s1, s2]],
  ['an edit older than the record changes nothing', [d1, edit(ben, T - 5, d1.id, more)]],
  ['an edit in the same second as the record counts', [d1, edit(ben, T, d1.id, more)]],
  ['an edit that does not add up is ignored', [d1, swap(e1, set('amount', '4100'))]],
  ['an edit dated years ahead of its 8572 is ignored', [inside(d1, T), inside(edit(ben, T + 126144000, d1.id, more), T + 60), inside(edit(chloe, T + 120, d1.id, { ...dinner, title: '🍝 Dinner' }), T + 120)]],
  ['removed', [d1, gone]], ['removed, then restored', [d1, gone, again]], ['removed, an older edit arrives late', [d1, gone, e1]],
  ['a new record cannot come removed', [rec(ana, T, { ...dinner, removed: true })]],
  ['an edit of something else', [d1, edit(ben, T + 60, 'ab'.repeat(32), more)]],
  ['comments; an empty one is dropped', [d1, say(ben, T + 9, d1.id, 'The receipt says 42.50.'), say(ben, T + 10, d1.id, '  ')]],
  ['the same event twice', [d1, d1, e1, e1]],
].map(([name, events]) => ({ name, events, records: X.expensesOf(events, null).map((x) => ({ id: x.id, author: x.author, now: x.now, versions: x.versions.map((v) => v.id), history: x.versions.slice(1).map((v, i) => X.changed(x.versions[i], v)), comments: x.comments.map((c) => c.text) })) }))

// ---- splits
const w = (...l) => l.map(([who, weight]) => ({ who, weight }))
const splits = [
  ['€42.50 by three: the payer covers the odd cent first', 4250, w([ana, 1], [ben, 1], [chloe, 1]), ana], ['the payer comes last by key', 4250, w([ana, 1], [ben, 1], [chloe, 1]), chloe],
  ['the payer is not in the split', 1000, w([ana, 1], [ben, 1], [chloe, 1]), out], ['the order picked does not matter', 1000, w([chloe, 1], [ben, 1], [ana, 1]), out],
  ['one cent over, the payer only', 100, w([ana, 1], [ben, 1], [chloe, 1]), ben], ['a couple counts twice', 4250, w([ana, 2], [ben, 1], [chloe, 1]), ana],
  ['the largest remainder before the payer', 1000, w([ana, 1], [ben, 2], [chloe, 4]), ana], ['the largest amount and weights', 999999999999, w([ana, 999], [ben, 998], [chloe, 1]), ana],
  ['one person', 1, w([ben, 1]), ana], ['two cents by three: somebody would get nothing', 2, w([ana, 1], [ben, 1], [chloe, 1]), ana], ['nobody', 100, [], ana], ['a weight of nothing', 100, w([ana, 0], [ben, 1]), ana],
].map(([name, amount, people, first]) => ({ name, amount, people, first, shares: X.splitParts(amount, people, first) }))

// ---- balances and settling
const soup = { type: 'income', title: 'Soup tickets', amount: 6000, unit: 'eur', date: '2026-12-25', payers: [{ who: ana, amount: 6000 }], shares: eq(6000, P, ana), split: 'equal' }
const taxi = { ...dinner, title: 'Taxi', unit: 'gbp', amount: 900, payers: [{ who: chloe, amount: 900 }], shares: eq(900, P, chloe) }
const accounts = [
  ['one dinner', [d1]], ['an income turns the signs around', [rec(ana, T, soup)]], ['a transfer lowers what is owed', [d1, rec(ben, T + 1, { ...back, amount: 1417, payers: [{ who: ben, amount: 1417 }], shares: [{ who: ana, amount: 1417 }] })]],
  ['dinner, soup and two currencies', [d1, rec(ana, T + 1, soup), rec(chloe, T + 2, taxi)]], ['a removed record counts for nothing', [d1, gone, rec(chloe, T + 2, taxi)]], ['a repayment recorded by the agent of who was paid counts for its person', [d1, rec(ben, T + 1, { ...back, amount: 1416, payers: [{ who: chloe, amount: 1416 }], shares: [{ who: ana, amount: 1416 }] })]], ['nothing', []],
].map(([name, events]) => { const b = X.balances(X.expensesOf(events, null)); return { name, events, balances: b, settle: Object.fromEntries(Object.entries(b).map(([u, x]) => [u, X.settle(x)])) } })
const settles = [
  ['equal debts: by key', { [ana]: 200, [chloe]: -100, [ben]: -100 }], ['equal credits: by key', { [chloe]: 100, [ben]: 100, [ana]: -200 }],
  ['the largest pays the largest', { [ana]: 500, [ben]: -300, [chloe]: 100, [out]: -300 }], ['everybody is even', {}],
].map(([name, b]) => ({ name, balances: b, payments: X.settle(b) }))

// ---- the setting
const meta = (at, kind, ...tags) => ev(ana, at, kind, [[kind === 39000 ? 'd' : 'h', 'kitchen'], ['name', 'Kitchen'], ...tags])
const sw = (by, at, ...v) => ev(by, at, 30078, [['d', 'belfry:expenses'], ['expenses', ...v], ...C])
const settings = [
  ['never set: off', [meta(T, 9007)], null], ['on, stewards', [meta(T, 9007), meta(T + 5, 9002, ['expenses', 'stewards', 'eur'])], null],
  ['a later change that does not say it changes nothing', [meta(T + 5, 9002, ['expenses', 'everyone', 'gbp']), meta(T + 9, 9002)], null],
  ['an older app renames the channel without the tag, and the relay copies that: still on', [meta(T + 5, 9002, ['expenses', 'everyone', 'gbp']), meta(T + 5, 39000, ['expenses', 'everyone', 'gbp']), meta(T + 9, 9002, ['about', 'New']), meta(T + 9, 39000, ['about', 'New'])], null],
  ['turned off, the currency kept', [meta(T + 5, 9002, ['expenses', 'everyone', 'gbp']), meta(T + 9, 39000, ['expenses', 'off', 'gbp'])], null],
  ['no currency: not a setting', [meta(T + 5, 9002, ['expenses', 'everyone'])], null],
  ['a conversation: anybody of it, the newest', [sw(ana, T, 'everyone', 'eur'), sw(ben, T + 5, 'off', 'eur'), sw(chloe, T + 9, 'everyone', 'chf')], P],
  ['a conversation: somebody outside', [sw(out, T, 'everyone', 'eur')], P], ['a conversation: a switch dated ahead of its 8572', [inside(sw(ana, T, 'everyone', 'eur'), T), inside(sw(ben, T + 126144000, 'off', 'eur'), T + 5)], P],
  ['a conversation has no stewards', [sw(ana, T, 'stewards', 'eur')], P],
].map(([name, events, people]) => ({ name, events, people, setting: X.settingOf(events, people) }))

// ---- where only stewards add: one's own repayment
const ST = { on: true, who: 'stewards', unit: 'eur' }, ALL = { ...ST, who: 'everyone' }, OFF = { ...ST, on: false }
const agent = ben, anas = [agent, ana] // (Ben's key as the agent of Ana, in the cases that say so)
const offers = [
  ['only stewards add: who pays', ST, ben, ana, [ben]], ['only stewards add: who is paid', ST, ben, ana, [ana]], ['only stewards add: somebody else', ST, ben, ana, [chloe]],
  ['only stewards add: the agent of who pays', ST, ana, chloe, anas], ['everyone adds: who pays', ALL, ben, ana, [ben]], ['everyone adds: somebody else', ALL, ben, ana, [chloe]], ['expenses are off', OFF, ben, ana, [ben]], ['never set', null, ben, ana, [ben]],
].map(([name, setting, from, to, who]) => ({ name, setting, payment: { from, to }, who, settle: X.maySettle(setting, { from, to }, who) }))
const paid = rec(ben, T, back), got = rec(ana, T, back), others = rec(chloe, T, back), agents = rec(agent, T, { ...back, payers: [{ who: chloe, amount: 2000 }] })
const took = (by) => edit(by, T + 60, paid.id, { ...back, removed: true })
// the viewer; the author is a steward or not
const rights = [
  ['paid by its author, who isn\'t a steward: not marked; they may change and remove it', [paid], ST, [ben], false, [ben], false],
  ['received by its author, who isn\'t a steward', [got], ST, [ana], false, [ana], false],
  ['the other side of it, not a steward', [paid], ST, [ben], false, [ana], false], ['a steward looks at it', [paid], ST, [ben], false, [chloe], true],
  ['a transfer between two others: marked', [others], ST, [chloe], false, [chloe], false], ['an expense: marked, a steward may remove it', [d1], ST, [ana], false, [chloe], true],
  ['an expense: marked, its author may not change it', [d1], ST, [ana], false, [ana], false], ['an expense by a steward', [d1], ST, [ana], true, [ben], false],
  ['by the agent of who was paid', [agents], ST, anas, false, anas, false], ['recorded by an agent, its person looks at it', [agents], ST, anas, false, [ana, agent], false], ['recorded by the person, their agent looks at it', [got], ST, [ana], false, anas, false],
  ['removed by the agent that recorded it: its person may put it back', [agents, edit(agent, T + 60, agents.id, { ...back, payers: [{ who: chloe, amount: 2000 }], removed: true })], ST, anas, false, [ana, agent], false],
  ['recorded by an agent, who paid looks at it', [agents], ST, anas, false, [chloe], false], ['by the agent of nobody in it', [others], ST, [chloe, out], false, [chloe, out], false],
  ['removed by its author: they may put it back', [paid, took(ben)], ST, [ben], false, [ben], false], ['removed by a steward: its author may not put it back', [paid, took(chloe)], ST, [ben], false, [ben], false],
  ['a repayment changed into an expense: marked', [paid, edit(ben, T + 60, paid.id, dinner)], ST, [ben], false, [ben], false],
  ['an expense changed into a repayment: marked', [d1, edit(ana, T + 60, d1.id, back)], ST, [ana], false, [ana], false],
  ['its amount changed: still their own', [paid, edit(chloe, T + 60, paid.id, { ...back, amount: 1500, payers: [{ who: ben, amount: 1500 }], shares: [{ who: ana, amount: 1500 }] })], ST, [ben], false, [ben], false],
  ['everyone adds: nothing is marked', [d1], ALL, [ana], false, [ben], false], ['expenses are off: nobody changes anything', [paid], OFF, [ben], false, [ben], true],
].map(([name, events, setting, author, authorSteward, who, steward]) => { const x = X.expensesOf(events, null)[0]
  return { name, events, setting, author: { who: author, steward: authorSteward }, viewer: { who, steward }, marked: X.isMarked(setting, authorSteward, x, author), change: X.mayChange(setting, steward, x, who) } })
const changes = [
  ['another amount, day and title', ST, false, { ...back, title: 'Half of it', amount: 1000, date: '2026-12-26', payers: [{ who: ben, amount: 1000 }], shares: [{ who: ana, amount: 1000 }] }],
  ['the other one of the two paid', ST, false, { ...back, payers: [{ who: ana, amount: 2000 }], shares: [{ who: ben, amount: 2000 }] }],
  ['with somebody else: a steward\'s', ST, false, { ...back, shares: [{ who: chloe, amount: 2000 }] }], ['into an expense: a steward\'s', ST, false, dinner],
  ['into an expense between the same two: a steward\'s', ST, false, { ...back, type: 'expense' }],
  ['a steward changes it into an expense', ST, true, dinner], ['everyone adds: into an expense', ALL, false, dinner], ['expenses are off', OFF, true, back],
  ['an agent corrects the amount it recorded for its person', ST, false, { ...back, amount: 1500, payers: [{ who: chloe, amount: 1500 }], shares: [{ who: ana, amount: 1500 }] }, agents, anas],
  ['an agent puts itself in it: a steward\'s', ST, false, { ...back, payers: [{ who: chloe, amount: 2000 }], shares: [{ who: agent, amount: 2000 }] }, agents, anas],
].map(([name, setting, steward, draft, was = paid, who = [ben]]) => ({ name, events: [was], setting, viewer: { who, steward }, draft, allowed: X.mayBecome(setting, steward, X.expensesOf([was], null)[0], draft, who) }))

const two = rec(ana, T, { ...dinner, shares: eq(4250, [ana, ben], ana) }, C)
const silent = [['a new record: only the others who are in it are told', two], ['an edit: nobody', edit(ben, T + 60, two.id, dinner, C)], ['the setting: nobody', sw(ana, T, 'everyone', 'eur')]]
  .map(([name, event]) => ({ name, event, copies: Object.fromEntries(P.map((p) => [p, X.expenseCopyIsSilent(event, p)])) }))
const write = [['equal', dinner], ['parts', { ...dinner, split: 'parts', shares: X.splitParts(4250, w([ana, 2], [ben, 1], [chloe, 1]), ana) }], ['amounts, dinars', { ...dinner, unit: 'kwd', split: 'amounts' }], ['yen, five', { ...dinner, unit: 'jpy', amount: 5, payers: [{ who: ana, amount: 5 }], shares: [{ who: ana, amount: 5 }] }], ['five cents', { ...dinner, amount: 5, payers: [{ who: ana, amount: 5 }], shares: [{ who: ben, amount: 5 }] }], ['a transfer without a title', back], ['removed', { ...dinner, removed: true }]]
  .map(([name, draft]) => ({ name, draft, content: draft.title, tags: X.versionTags(draft) }))

const doc = { about: 'Expenses (open-belfry/server docs/expenses.md). read: which events count and what they say; the word in `dropped` is for people, compare only dropped or not. histories: the records of a group from its events. splits: shares null = Add stays locked. accounts and settles: amounts in minor units, + is owed, − owes. people null = a channel or group, else a private conversation. An event with `outer` came inside an 8572 of that date (docs/expenses.md §2, dates). offers: whether Settle is offered on a payment. rights: one record in a place with this setting (the one that stood when it was added too); author and viewer: the keys that act for them (an agent with its person) and whether they are a steward; marked: \"Added by someone who isn\'t a steward\"; change: changing, removing or putting back is offered to the viewer. changes: whether the viewer may make the draft of that record. Made by tools/vectors/gen-expenses.mjs in open-belfry/chat.', units: X.UNITS, read, histories, splits, accounts, settles, settings, silent, write, offers, rights, changes }
const path = process.argv[2] ?? new URL('../../vectors/expenses.json', import.meta.url).pathname
writeFileSync(path, JSON.stringify(doc, null, 1) + '\n')
const n = [read, histories, splits, accounts, settles, settings, silent, write, offers, rights, changes].map((l) => l.length)
console.log(n.join('+'), '=', n.reduce((a, b) => a + b), createHash('sha256').update(JSON.stringify(doc, null, 1) + '\n').digest('hex'))
