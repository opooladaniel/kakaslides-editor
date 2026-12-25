/**
 * A rough upper size for an export, used for "up to about 1.2 GB" on the Export page and for the
 * free-space check before an export starts. It errs on the large side: slideshows with still
 * slides come out much smaller, because the encoder spends almost nothing on a frame that did
 * not change. ProRes (MOV) is close to constant, so its figure is close to the real one.
 */
export interface ExportEstimateInput {
  format: 'mp4' | 'mov' | 'webm' | 'gif' | string
  width: number
  height: number
  fps: number
  frames: number
  /** MP4 / WebM quality (lower = better, bigger) */
  crf?: number
  /** GIF: 15 fps / 128 colours */
  gifOptimize?: boolean
}

export function estimateExportBytes(o: ExportEstimateInput): number {
  const px = Math.max(1, o.width * o.height)
  const frames = Math.max(1, o.frames)
  const sec = frames / Math.max(1, o.fps)
  const crf = Number.isFinite(o.crf) ? (o.crf as number) : 20
  // bits per pixel per frame; +6 crf halves it
  const byCrf = 2 ** ((20 - crf) / 6)
  let videoBits: number
  let audioBitsPerSec: number
  if (o.format === 'mov') {
    videoBits = px * frames * 6 // ProRes 4444 with alpha
    audioBitsPerSec = 1_536_000
  } else if (o.format === 'webm') {
    videoBits = px * frames * 0.1 * byCrf
    audioBitsPerSec = 160_000
  } else if (o.format === 'gif') {
    const gifFrames = o.gifOptimize ? sec * Math.min(15, o.fps) : frames
    videoBits = px * gifFrames * (o.gifOptimize ? 1.2 : 2.4)
    audioBitsPerSec = 0
  } else {
    videoBits = px * frames * 0.14 * byCrf
    audioBitsPerSec = 192_000
  }
  return Math.round((videoBits + audioBitsPerSec * sec) / 8)
}

/** 1536 → "1.5 KB", 1_300_000_000 → "1.2 GB" */
export function formatBytes(n: number): string {
  if (!(n > 0)) return '0 MB'
  const mb = n / 1024 / 1024
  if (mb < 1) return `${Math.max(1, Math.round(n / 1024))} KB`
  if (mb < 10) return `${mb.toFixed(1)} MB`
  if (mb < 1000) return `${Math.round(mb / (mb < 100 ? 1 : 10)) * (mb < 100 ? 1 : 10)} MB`
  const gb = mb / 1024
  return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`
}
