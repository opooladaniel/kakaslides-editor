import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { resumingFetch } from '../src/main/resumingFetch'

const FILE = Buffer.from(Uint8Array.from({ length: 300_000 }, (_, i) => (i * 31 + (i >> 8)) & 255))

interface Behaviour {
  /** Cut the connection after this many bytes, for the first `drops` requests */
  cutAfter?: number
  drops?: number
  /** Stop sending instead of cutting */
  stall?: boolean
  ranges?: boolean
  /** The file is replaced by another after the first request */
  changes?: boolean
}

async function withServer(b: Behaviour, run: (url: string, seen: { ranges: (string | undefined)[]; sent: number }) => Promise<void>): Promise<void> {
  const seen = { ranges: [] as (string | undefined)[], sent: 0 }
  const server = http.createServer((req, res) => {
    const n = seen.ranges.push(req.headers.range)
    const etag = b.changes && n > 1 ? '"new"' : '"one"'
    const asked = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
    const from = asked && b.ranges !== false && (!req.headers['if-range'] || req.headers['if-range'] === etag) ? Number(asked[1]) : 0
    res.writeHead(from ? 206 : 200, { 'content-length': FILE.length - from, etag, ...(from ? { 'content-range': `bytes ${from}-${FILE.length - 1}/${FILE.length}` } : {}) })
    const cut = n <= (b.drops ?? 0) ? from + b.cutAfter! : FILE.length
    seen.sent += Math.min(cut, FILE.length) - from
    res.write(FILE.subarray(from, cut), () => {
      if (cut >= FILE.length) res.end()
      else if (!b.stall) setTimeout(() => res.destroy(), 20)
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/model.onnx`, seen)
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

const get = async (url: string, opts = {}): Promise<Buffer> => Buffer.from(await (await resumingFetch(fetch, { waits: [5, 5, 5], ...opts })(url)).arrayBuffer())

test('an undisturbed download is one plain request', () =>
  withServer({}, async (url, seen) => {
    assert.ok((await get(url)).equals(FILE))
    assert.deepEqual(seen.ranges, [undefined])
  }))

test('a dropped download goes on from where it stopped', () =>
  withServer({ cutAfter: 40_000, drops: 6 }, async (url, seen) => {
    assert.ok((await get(url)).equals(FILE))
    assert.equal(seen.ranges.length, 7) // more drops than tries in a row: each one got further
    assert.equal(seen.ranges[1], 'bytes=40000-')
    assert.equal(seen.sent, FILE.length) // nothing twice
  }))

test('a connection that goes quiet counts as dropped', () =>
  withServer({ cutAfter: 100_000, drops: 1, stall: true }, async (url, seen) => {
    assert.ok((await get(url, { idleMs: 80 })).equals(FILE))
    assert.equal(seen.ranges.length, 2)
  }))

test('never joins two different files, or bytes from a server that cannot continue', async () => {
  await withServer({ cutAfter: 50_000, drops: 1, changes: true }, async (url) => void (await assert.rejects(get(url), /could not continue/)))
  await withServer({ cutAfter: 50_000, drops: 1, ranges: false }, async (url) => void (await assert.rejects(get(url), /could not continue/)))
})

test('gives up when nothing more comes, and at once when stopped', async () => {
  await withServer({ cutAfter: 0, drops: 99 }, async (url, seen) => {
    await assert.rejects(get(url))
    assert.equal(seen.ranges.length, 4)
  })
  await withServer({ cutAfter: 1000, drops: 99 }, async (url, seen) => {
    await assert.rejects(get(url, { stopped: () => true }))
    assert.equal(seen.ranges.length, 1)
  })
})

test('Cancel stops a download that is going well, without waiting for the end', async () => {
  const pieces = 10
  let served = 0
  let cancelled = false
  const base = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(out) {
          out.enqueue(new Uint8Array(100))
          if (++served === pieces) out.close()
        },
        cancel() {
          cancelled = true
        }
      }),
      { status: 200, headers: { 'content-length': String(pieces * 100) } }
    )) as typeof fetch
  let stop = false
  const reader = (await resumingFetch(base, { stopped: () => stop })('http://model.test/file')).body!.getReader()
  let got = 0
  await assert.rejects(async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      got += value.length
      if (got >= 200) stop = true
    }
  }, /stopped/)
  assert.ok(got < pieces * 100, `read ${got} of ${pieces * 100} bytes after Cancel`)
  assert.equal(cancelled, true) // the connection underneath was let go
})

test('small answers and errors pass through untouched', () =>
  withServer({}, async (url) => {
    const res = await resumingFetch(fetch)(url, { method: 'HEAD' })
    assert.equal(res.headers.get('content-length'), String(FILE.length))
  }))
