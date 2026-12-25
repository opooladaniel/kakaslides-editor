import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isNewerVersion } from '../src/shared/version'

test('update check: newer means a higher number, part by part', () => {
  assert.equal(isNewerVersion('2.13.1', '2.13.0'), true)
  assert.equal(isNewerVersion('2.14.0', '2.13.9'), true)
  assert.equal(isNewerVersion('3.0', '2.99.99'), true)
  assert.equal(isNewerVersion('2.10.0', '2.9.0'), true, 'numbers, not text')
  assert.equal(isNewerVersion('v2.13.1', '2.13.0'), true)
  assert.equal(isNewerVersion('2.13.0', '2.13.0'), false)
  assert.equal(isNewerVersion('2.13', '2.13.0'), false)
  assert.equal(isNewerVersion('2.12.9', '2.13.0'), false)
  assert.equal(isNewerVersion('2.13.1-beta', '2.13.1'), false)
  assert.equal(isNewerVersion('latest', '2.13.0'), false, 'nonsense is never "newer"')
  assert.equal(isNewerVersion('', '2.13.0'), false)
})
