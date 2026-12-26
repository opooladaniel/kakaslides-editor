// node scripts/decoders/compare.mjs expected.txt got.txt
import fs from 'node:fs'
const [want, got] = process.argv.slice(2, 4).map((f) => fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean))
const wrong = want.map((w, i) => (w === got[i] ? -1 : i)).filter((i) => i >= 0)
console.log(`${got.length} frames, ${want.length} expected, ${wrong.length} different${wrong.length ? `: ${wrong.slice(0, 20)}` : ''}`)
if (got.length !== want.length || wrong.length) process.exit(1)
console.log('PASS  every frame is exactly what FFmpeg decodes')
