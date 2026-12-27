import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { readSettings, writeSetting } from '../src/main/settings'

/** A fresh settings folder; the module reloads whenever the folder changes */
function freshDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaka-settings-'))
  process.env['KAKA_SETTINGS_DIR'] = dir
  return dir
}
const fileIn = (dir: string): string => path.join(dir, 'settings.json')

test('settings: a first run starts empty and remembers what is written', async () => {
  const dir = freshDir()
  assert.deepEqual(await readSettings(), {})
  await writeSetting('uiScale', 1.15)
  assert.deepEqual(JSON.parse(fs.readFileSync(fileIn(dir), 'utf-8')), { uiScale: 1.15 })
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']) // no temp file left behind
})

test('settings: a damaged file is kept under another name, never written over', async () => {
  const dir = freshDir()
  const damaged = '{"recent":[{"path":"/videos/one.kaka.json","at":1}],"exportPresets":[{"name":"Mine"'
  fs.writeFileSync(fileIn(dir), damaged)
  assert.deepEqual(await readSettings(), {})
  await writeSetting('showStart', false)
  assert.deepEqual(JSON.parse(fs.readFileSync(fileIn(dir), 'utf-8')), { showStart: false })
  const kept = fs.readdirSync(dir).filter((f) => f.startsWith('settings.unreadable-'))
  assert.equal(kept.length, 1)
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf-8'), damaged)
})

test('settings: a file that cannot be read this time is left alone', async () => {
  const dir = freshDir()
  fs.mkdirSync(fileIn(dir)) // reading it fails with something other than "not there"
  fs.writeFileSync(path.join(fileIn(dir), 'inside'), 'still here')
  assert.deepEqual(await readSettings(), {})
  await writeSetting('showStart', false) // remembered for this session only
  assert.deepEqual(await readSettings(), { showStart: false })
  assert.equal(fs.readFileSync(path.join(fileIn(dir), 'inside'), 'utf-8'), 'still here')
  assert.deepEqual(fs.readdirSync(dir), ['settings.json'])
})

test('settings: a value refused for size leaves the old value in place', async () => {
  const dir = freshDir()
  await writeSetting('note', 'short')
  await assert.rejects(writeSetting('note', 'x'.repeat(300 * 1024)), /Too much/)
  assert.equal((await readSettings())['note'], 'short')
  await writeSetting('other', 1)
  assert.deepEqual(JSON.parse(fs.readFileSync(fileIn(dir), 'utf-8')), { note: 'short', other: 1 })
  await assert.rejects(writeSetting('fresh', 'x'.repeat(300 * 1024)), /Too much/)
  assert.equal(Object.hasOwn(await readSettings(), 'fresh'), false)
})
