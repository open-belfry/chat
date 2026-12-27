// The app's own mark (UI-124, D4: three bell towers, no shield), drawn as belfry-canvas's gens/gen_icon_towers.py does, into src/multi/icons.
//   node tools/icons/app-towers.mjs <a chromium> <a working folder it can read>
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
const FG = '#FAFAFA', BG = '#0A0A0A', OUT = new URL('../../src/multi/icons/', import.meta.url).pathname
const BT = 'M-6,0V-24h-1v-5h3v2.5h2v-2.5h4v2.5h2v-2.5h3v5h-1V0Z', BELL = 'M-2.2,-14v-4.5a2.2,2.2 0 0 1 4.4,0v4.5Z', DOOR = 'M-2,0v-4.5a2,2 0 0 1 4,0v4.5Z'
const towers = (doors) => [[17.5, 0.88], [32, 1.12], [46.5, 0.88]].map(([x, s]) => `<g transform="translate(${32 + (x - 32) * 1.2},50) scale(${s * 1.2})"><path fill="${FG}" d="${BT}"/><path fill="${BG}" d="${BELL}"/>${doors ? `<path fill="${BG}" d="${DOOR}"/>` : ''}</g>`).join('')
const wave = `<path fill="none" stroke="${FG}" stroke-width="2.4" stroke-linecap="round" d="M10,57q5.5,-3 11,0t11,0t11,0t11,0"/>`
// a home screen's: the whole square, as on the board (a sixth of it free all round: inside a mask's safe circle too)
const whole = (n) => { const p = n * 0.16, k = (n - 2 * p) / 70; return `<rect width="${n}" height="${n}" fill="${BG}"/><g transform="translate(${n / 2 - 32 * k},${p}) scale(${k})">${towers(true)}${wave}</g>` }
// a tab's: the towers fill the tile, no doors nor water (nothing of them is left at 16 px)
const tab = (n) => { const k = (n * 0.86) / 50; return `<rect width="${n}" height="${n}" rx="${n * 0.2}" fill="${BG}"/><g transform="translate(${n / 2 - 32 * k},${n / 2 - 30.5 * k}) scale(${k})">${towers(false)}</g>` }
const files = { 'towers-180': [180, whole], 'towers-192': [192, whole], 'towers-512': [512, whole], 'towers-mask-512': [512, whole], 'towers-32': [32, tab], 'towers-16': [16, tab] }
// a PNG of three colours, no transparency at all (a home screen fills what is transparent with black)
const part = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(t)); return Buffer.concat([n, t, c]) }
function rgb(px, n) {
  const rows = Buffer.alloc(n * (1 + 3 * n)), head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]); head.writeUInt32BE(n, 0); head.writeUInt32BE(n, 4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = 4 * (y * n + x); if (px[i + 3] !== 255) throw new Error('not opaque'); px.copy(rows, y * (1 + 3 * n) + 1 + 3 * x, i, i + 3) }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(rows, { level: 9 })), part('IEND', Buffer.alloc(0))])
}
const dir = path.resolve(process.argv[3])
const list = Object.entries(files).map(([name, [n, f]]) => [name, n, f === whole, `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}">${f(n)}</svg>`])
writeFileSync(path.join(dir, 'p.html'), `<body><script>(async () => { for (const [name, n, solid, svg] of ${JSON.stringify(list).replaceAll('</', '<\\/')}) { const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(svg); await i.decode(); const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const p = document.createElement('pre'); p.textContent = name + ' ' + (solid ? 'rgba:' + n + ':' + btoa(Array.from(x.getImageData(0, 0, n, n).data, (v) => String.fromCharCode(v)).join('')) : c.toDataURL('image/png').split(',')[1]); document.body.append(p) } })()</script>`)
const r = spawnSync(process.argv[2], ['--headless=new', '--disable-gpu', '--user-data-dir=' + path.join(dir, 'prof'), '--virtual-time-budget=5000', '--dump-dom', 'file://' + path.join(dir, 'p.html')], { encoding: 'utf8', maxBuffer: 1e8 })
for (const m of r.stdout.matchAll(/<pre>(\S+) (?:rgba:(\d+):)?([A-Za-z0-9+/=]+)<\/pre>/g)) { const raw = Buffer.from(m[3], 'base64'), b = m[2] ? rgb(raw, Number(m[2])) : raw; writeFileSync(OUT + m[1] + '.png', b); console.log(m[1], b.readUInt32BE(16) + 'x' + b.readUInt32BE(20), b[25] === 2 ? 'no transparency' : 'colour type ' + b[25], b.length, 'bytes') }
