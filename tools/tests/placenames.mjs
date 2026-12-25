// The shared vector placenames.json (belfry-ios vectors/) against src/core/places.ts: node tools/tests/placenames.mjs [vector file]
import { buildSync } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const out = buildSync({ entryPoints: [new URL('../../src/core/places.ts', import.meta.url).pathname], bundle: true, format: 'esm', write: false, define: { 'import.meta.env': JSON.stringify({ VITE_THEME: 'belfry' }) }, banner: { js: 'globalThis.location ??= { hostname: "chat.example.org", search: "", hash: "", pathname: "/" }; globalThis.localStorage ??= { getItem: () => null, setItem() {} }; globalThis.sessionStorage ??= globalThis.localStorage;' } })
const p = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
let bad = 0, n = 0
const check = (what, got, want) => { n++; if (got !== want) { bad++; console.log('FAIL', what, JSON.stringify(got), 'expected', JSON.stringify(want)) } }
if (process.argv[2]) {
  const raw = readFileSync(process.argv[2]), v = JSON.parse(raw)
  console.log('sha256', createHash('sha256').update(raw).digest('hex'))
  for (const x of v.display) check(`display ${x.id} "${x.name}"`, p.placeName(x.id, x.name) ?? null, x.expected)
  for (const x of v.wire) check(`wire ${x.id} "${x.name}"`, p.wireName(x.id, x.name), x.expected)
} else {
  for (const s of ['', 'general', '#general', '  GENERAL ', 'Townsquare', 'townsquare']) check(`display "${s}"`, p.placeName('general', s), 'Town square')
  for (const s of ['Square', 'The hall', 'Welcome']) check(`display "${s}"`, p.placeName('general', s), undefined)
  for (const s of ['Town square', 'Townsquare']) check(`wire "${s}"`, p.wireName('general', s), 'general')
  check('wire a chosen name', p.wireName('general', 'The hall'), 'The hall'); check('another channel', p.placeName('events', 'Townsquare'), undefined)
}
console.log(`placenames: ${n - bad} ok, ${bad} failed`); process.exit(bad ? 1 : 0)
