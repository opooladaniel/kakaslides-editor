/*
 * Runs the chaos test over and over with new seeds.
 *
 *   npm run chaos                      10 minutes
 *   npm run chaos -- --minutes 60      an hour
 *   npm run chaos -- --seed 1234       one seed again (to reproduce a failure)
 *   npm run chaos -- --steps 800       longer runs
 *   npm run chaos -- --visible         watch it (the window is kept off-screen otherwise)
 *   CHAOS_WEIGHTS="type via an input method=20" npm run chaos   lean on some actions
 *
 * Reports land in <tmp>/kakaslides-chaos (or --out): <seed>.json + <seed>.png per failure.
 */
const path = require('path')
const os = require('os')
const fs = require('fs')
const { spawnSync } = require('child_process')

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : dflt
}
const minutes = Number(arg('minutes', 10))
const steps = arg('steps', '400')
const fixedSeed = arg('seed', null)
const out = arg('out', path.join(os.tmpdir(), 'kakaslides-chaos'))
fs.mkdirSync(out, { recursive: true })
const electron = process.env.CHAOS_ELECTRON || require('electron')
const extra = process.env.CHAOS_ELECTRON_ARGS ? process.env.CHAOS_ELECTRON_ARGS.split(' ') : []
const script = path.join(__dirname, 'chaos.cjs')

const end = Date.now() + minutes * 60_000
let runs = 0
let failures = 0
let seed = fixedSeed ? Number(fixedSeed) : Math.floor(Math.random() * 1e9)
do {
  runs++
  const r = spawnSync(electron, [...extra, script], {
    env: { ...process.env, CHAOS_SEED: String(seed), CHAOS_STEPS: steps, CHAOS_OUT: out, CHAOS_OFFSCREEN: process.argv.includes('--visible') ? '' : '1' },
    encoding: 'utf8',
    // A run that never finishes is a hang (the app's main process stopped answering)
    timeout: Math.max(180_000, Number(steps) * 2500)
  })
  const lines = `${r.stdout || ''}`.split('\n').filter((l) => /^(PASS|FAIL|  console:)/.test(l))
  const hung = r.error && /ETIMEDOUT/.test(r.error.code || r.error.message)
  if (hung) fs.writeFileSync(path.join(out, `${seed}-hang.txt`), `${r.stdout || ''}\n${r.stderr || ''}`)
  console.log(lines.join('\n') || (hung ? `HANG seed ${seed}: no answer within the time limit (output in ${seed}-hang.txt)` : `seed ${seed}: no result (exit ${r.status}${r.error ? `, ${r.error.message}` : ''})`))
  if (r.status !== 0) failures++
  seed = Math.floor(Math.random() * 1e9)
} while (!fixedSeed && Date.now() < end)
console.log(`\n${runs} run${runs === 1 ? '' : 's'}, ${failures} with problems. Reports: ${out}`)
process.exit(failures ? 1 : 0)
