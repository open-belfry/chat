// vectors/notes.json against src/core/notescore.ts (CH-93).   node tools/tests/notesvectors.mjs
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const out = path.join(root, 'tools/tests/.notescore.mjs')
await build({ entryPoints: [path.join(root, 'src/core/notescore.ts')], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' })
const N = await import(out + '?' + Date.now())
const V = JSON.parse(readFileSync(path.join(root, 'vectors/notes.json'), 'utf8'))
let bad = 0, n = 0
const check = (name, ok, got) => { n++; if (!ok) bad++; if (!ok) console.log('FAIL ' + name + ' ' + JSON.stringify(got).slice(0, 300)) }
for (const c of V.slug.cases) { const got = N.freeSlug(c.title, new Set(c.taken)); check('slug: ' + c.name, got === c.expect, got) }
for (const c of V.is_note.cases) { const got = N.isNoteEvent(c.event); check('is_note: ' + c.name, got === c.expect, got) }
for (const c of V.resolve.cases) {
  const { notes, deleted } = N.resolveNotes(c.events)
  for (const [addr, want] of Object.entries(c.expect)) {
    const got = notes.get(addr)
    if (want === null) { check(`resolve: ${c.name} (${addr.slice(-20)} none)`, !got, got && got.ev.id); continue }
    if (!got) { check(`resolve: ${c.name} (${addr.slice(-20)})`, false, 'missing'); continue }
    const view = { id: got.ev.id, title: got.title, h: got.h, published: got.published, edited: got.edited, public: got.public, body: got.body, summary: got.summary }
    for (const [k, v] of Object.entries(want)) check(`resolve: ${c.name}: ${k}`, view[k] === v, view[k])
  }
  if (c.deleted) check(`resolve: ${c.name}: deleted`, JSON.stringify([...deleted.keys()].sort()) === JSON.stringify([...c.deleted].sort()), [...deleted.keys()])
}
for (const c of V.addresses.cases) { const got = N.addressesFor(c.audience, c.username ?? undefined, c.d, c.public, V.addresses.domain); check('addresses: ' + c.name, JSON.stringify(got) === JSON.stringify(c.expect), got) }
console.log(`${n - bad}/${n} ok`)
process.exit(bad ? 1 : 0)
