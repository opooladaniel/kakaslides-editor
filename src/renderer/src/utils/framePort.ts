/*
 * A MessagePort straight to the main process for export frames. ipcRenderer.invoke copies each
 * argument twice on the way out (across the preload bridge, then into the IPC message), which costs
 * ~8 ms for a 3 MB frame and blocks drawing; a port copies once. Falls back to invoke if the port
 * can't be opened.
 */

type Chunk = { data?: Uint8Array; key?: string; repeat: number; drop?: string[] }
type Result = { written: number; missing?: string }

let portReady: Promise<MessagePort | null> | null = null
let nextId = 1
const pending = new Map<number, { resolve: (r: Result) => void; reject: (e: Error) => void }>()

function openPort(): Promise<MessagePort | null> {
  const open = window.videoApi?.openFramePort
  if (!open) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage)
      resolve(null)
    }, 2000)
    function onMessage(e: MessageEvent) {
      if (e.source !== window || e.data !== 'kaka-frame-port' || !e.ports[0]) return
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      const port = e.ports[0]
      port.onmessage = (m: MessageEvent<{ id: number; res?: Result; error?: string }>) => {
        const p = pending.get(m.data.id)
        if (!p) return
        pending.delete(m.data.id)
        if (m.data.error !== undefined) p.reject(new Error(m.data.error))
        else p.resolve(m.data.res as Result)
      }
      port.start()
      resolve(port)
    }
    window.addEventListener('message', onMessage)
    open()
  })
}

/** Sends frame chunks to the running export, over the port when there is one */
export async function sendFrameChunks(chunks: Chunk[]): Promise<Result> {
  portReady ??= openPort()
  const port = await portReady
  if (!port) return window.videoApi.sendFrames(chunks)
  const id = nextId++
  return new Promise<Result>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    port.postMessage({ id, chunks })
  })
}

/** Opens the port ahead of the first frame, so its setup isn't timed as frame sending */
export function prepareFramePort(): Promise<unknown> {
  portReady ??= openPort()
  return portReady
}
