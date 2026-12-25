import { test } from 'node:test'
import assert from 'node:assert/strict'
import { estimateExportBytes, formatBytes } from '../src/shared/exportEstimate'

const hd = { width: 1920, height: 1080, fps: 30 }

test('export size estimate: a 12-minute 1080p MP4 at Standard is on the large side of the real file', () => {
  // A real export (12 min 22 s, 1080p30, Standard) is 817 MB
  const bytes = estimateExportBytes({ ...hd, format: 'mp4', frames: 22275, crf: 20 })
  assert.ok(bytes > 817e6 * 0.9 && bytes < 817e6 * 1.6, `${Math.round(bytes / 1e6)} MB`)
})

test('export size estimate: quality, size and format move it the right way', () => {
  const at = (o: object) => estimateExportBytes({ ...hd, format: 'mp4', frames: 900, crf: 20, ...o })
  assert.ok(at({ crf: 26 }) < at({}) && at({}) < at({ crf: 16 }) && at({ crf: 16 }) < at({ crf: 12 }))
  assert.ok(at({ width: 1280, height: 720 }) < at({}))
  assert.ok(at({ format: 'mov' }) > at({}) * 10, 'ProRes is far bigger than H.264')
  assert.ok(at({ format: 'gif', gifOptimize: true }) < at({ format: 'gif', gifOptimize: false }))
  assert.ok(at({ frames: 1800 }) > at({}) * 1.9)
})

test('formatBytes reads like a file manager', () => {
  assert.equal(formatBytes(500), '1 KB')
  assert.equal(formatBytes(3.5 * 1024 * 1024), '3.5 MB')
  assert.equal(formatBytes(42 * 1024 * 1024), '42 MB')
  assert.equal(formatBytes(817 * 1024 * 1024), '820 MB')
  assert.equal(formatBytes(1.26 * 1024 ** 3), '1.3 GB')
  assert.equal(formatBytes(24 * 1024 ** 3), '24 GB')
})
