/*
 * A `fetch` for big downloads: when the connection drops part-way, the rest is asked for from where
 * it stopped, instead of the whole file again. Whoever reads the response notices only a pause.
 */

export interface ResumeOptions {
  /** Waits before each new try, in ms. After the last one without a single new byte it gives up. */
  waits?: number[]
  /** A connection that sends nothing for this long counts as dropped */
  idleMs?: number
  /** Stop trying (the person pressed Cancel) */
  stopped?: () => boolean
}

const WAITS = [500, 1000, 2000, 4000, 8000, 15000, 15000]

export function resumingFetch(base: typeof fetch, opts: ResumeOptions = {}): typeof fetch {
  const waits = opts.waits ?? WAITS
  const idleMs = opts.idleMs ?? 30_000

  return async (input, init) => {
    const first = await base(input, init)
    const total = Number(first.headers.get('content-length'))
    const method = (init?.method ?? 'GET').toUpperCase()
    // Only a plain, whole file of a known size can be picked up again
    if (method !== 'GET' || first.status !== 200 || !first.body || !(total > 0) || first.headers.get('content-encoding') || new Headers(init?.headers).has('range')) return first

    const etag = first.headers.get('etag')
    let reader = first.body.getReader()
    let have = 0

    /** Asks for the bytes after `have`; throws when that did not work this time */
    const reopen = async (): Promise<void> => {
      const headers = new Headers(init?.headers)
      headers.set('Range', `bytes=${have}-`)
      // "Only if it is still the same file": otherwise the whole new file comes back
      if (etag && !etag.startsWith('W/')) headers.set('If-Range', etag)
      const res = await base(input, { ...init, headers })
      // Nothing had arrived yet: the whole file from the start is just as good
      if (have === 0 && res.status === 200 && res.body && Number(res.headers.get('content-length')) === total && res.headers.get('etag') === etag) {
        reader = res.body.getReader()
        return
      }
      const from = /^bytes (\d+)-\d+\/(\d+)$/.exec(res.headers.get('content-range') ?? '')
      if (res.status !== 206 || !res.body || Number(from?.[1]) !== have || Number(from?.[2]) !== total) {
        await res.body?.cancel().catch(() => {})
        // The server cannot continue, or the file changed: joining the two would make a broken file
        if (res.status === 200 || res.status === 206 || res.status === 416) throw new CannotResume()
        throw new Error(`HTTP ${res.status}`)
      }
      reader = res.body.getReader()
    }

    const read = async (): Promise<Uint8Array> => {
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('The connection went quiet')), idleMs)
          })
        ])
        if (done || !value) throw new Error('The connection closed early')
        return value
      } finally {
        clearTimeout(timer)
      }
    }

    let failures = 0
    const body = new ReadableStream<Uint8Array>({
      async pull(out) {
        if (opts.stopped?.()) {
          // Cancel was pressed while the file was still coming in: stop here, do not wait for the end
          void reader.cancel().catch(() => {})
          throw new Error('The download was stopped.')
        }
        for (let broken = false; ; ) {
          try {
            if (broken) await reopen()
            const chunk = await read()
            have += chunk.length
            failures = 0
            out.enqueue(chunk)
            if (have >= total) {
              out.close()
              void reader.cancel().catch(() => {})
            }
            return
          } catch (err) {
            void reader.cancel().catch(() => {})
            if (err instanceof CannotResume || failures >= waits.length || opts.stopped?.()) throw err
            broken = true
            await new Promise((r) => setTimeout(r, waits[failures++]))
            if (opts.stopped?.()) throw err
          }
        }
      },
      cancel: (reason) => reader.cancel(reason)
    })
    return new Response(body, { status: 200, statusText: first.statusText, headers: first.headers })
  }
}

class CannotResume extends Error {
  constructor() {
    super('The download was interrupted and the server could not continue it. Try again.')
  }
}
