import { spawn } from 'child_process'

/*
 * Hardware video encoders.
 *
 * The bundled FFmpeg can drive NVIDIA (NVENC), AMD (AMF), Intel (Quick Sync) and Apple
 * (VideoToolbox) encoders, but whether one actually works depends on the computer: the chip,
 * the driver, and whether it's busy. So at the first export we try a tiny test encode with each
 * one that could exist on this OS and remember which succeeded. Exports then use the first
 * working one, and fall back to the software encoder (libx264, works everywhere) otherwise.
 */

export type HwEncoder = 'h264_nvenc' | 'h264_amf' | 'h264_qsv' | 'h264_videotoolbox'

export const ENCODER_LABELS: Record<HwEncoder | 'libx264', string> = {
  h264_nvenc: 'NVIDIA NVENC',
  h264_amf: 'AMD AMF',
  h264_qsv: 'Intel Quick Sync',
  h264_videotoolbox: 'Apple VideoToolbox',
  libx264: 'Software (x264)'
}

/** Encoders worth trying on this OS, fastest-and-most-reliable first */
function candidates(): HwEncoder[] {
  if (process.platform === 'darwin') return ['h264_videotoolbox']
  if (process.platform === 'win32') return ['h264_nvenc', 'h264_amf', 'h264_qsv']
  return ['h264_nvenc', 'h264_qsv']
}

/** Encodes a few frames of black with `encoder`; resolves true if FFmpeg exits cleanly */
function tryEncoder(ffmpeg: string, encoder: HwEncoder): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(ok)
    }
    let proc: ReturnType<typeof spawn>
    try {
      proc = spawn(
        ffmpeg,
        ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=30:d=0.2', '-pix_fmt', 'yuv420p', '-c:v', encoder, '-f', 'null', '-'],
        { windowsHide: true, stdio: 'ignore' }
      )
    } catch {
      return finish(false)
    }
    const timer = setTimeout(() => {
      proc.kill('SIGKILL')
      finish(false)
    }, 8000)
    proc.on('error', () => finish(false))
    proc.on('close', (code) => finish(code === 0))
  })
}

let probe: Promise<HwEncoder[]> | null = null

/** The hardware encoders that work on this computer (probed once, then cached) */
export function workingHwEncoders(ffmpeg: string): Promise<HwEncoder[]> {
  if (process.env['KAKA_NO_HW_ENCODE']) return Promise.resolve([])
  // Tests: pretend there is a hardware encoder that fails when used, to check the fallback
  if (process.env['KAKA_TEST_BROKEN_HW'] && !probe) probe = Promise.resolve([candidates()[0]])
  if (!probe) {
    probe = Promise.all(candidates().map(async (e) => ((await tryEncoder(ffmpeg, e)) ? e : null))).then((r) =>
      r.filter((e): e is HwEncoder => e !== null)
    )
  }
  return probe
}

/** Forget the probe result (after a hardware encoder failed mid-export, say) */
export function forgetHwEncoder(encoder: HwEncoder): void {
  if (!probe) return
  probe = probe.then((list) => list.filter((e) => e !== encoder))
}

type Preset = 'veryfast' | 'fast' | 'medium' | 'slow'

/**
 * FFmpeg video-codec arguments for an encoder at a quality level. `crf` and `preset` are the x264
 * values from the quality menu; the hardware settings are chosen to look about the same.
 */
export function videoCodecArgs(encoder: HwEncoder | 'libx264', crf: number, preset: Preset): string[] {
  if (process.env['KAKA_TEST_BROKEN_HW'] && encoder !== 'libx264') return ['-c:v', encoder, '-no-such-option-kaka', '1']
  switch (encoder) {
    case 'h264_nvenc':
      return [
        '-c:v', 'h264_nvenc',
        '-preset', { veryfast: 'p2', fast: 'p4', medium: 'p5', slow: 'p7' }[preset],
        '-tune', 'hq',
        '-rc', 'vbr', '-cq', String(Math.min(51, crf + 1)), '-b:v', '0',
        '-spatial-aq', '1',
        '-profile:v', 'high'
      ]
    case 'h264_amf':
      return [
        '-c:v', 'h264_amf',
        '-quality', { veryfast: 'speed', fast: 'balanced', medium: 'balanced', slow: 'quality' }[preset],
        '-rc', 'cqp',
        '-qp_i', String(crf), '-qp_p', String(Math.min(51, crf + 2)), '-qp_b', String(Math.min(51, crf + 4)),
        '-profile:v', 'high'
      ]
    case 'h264_qsv':
      return [
        '-c:v', 'h264_qsv',
        '-preset', { veryfast: 'veryfast', fast: 'faster', medium: 'medium', slow: 'slow' }[preset],
        '-global_quality', String(Math.min(51, crf + 2)),
        '-look_ahead', '0',
        '-profile:v', 'high'
      ]
    case 'h264_videotoolbox':
      // -q:v is 1..100, higher is better; crf 26 → 55, 20 → 67, 16 → 75, 12 → 83
      return ['-c:v', 'h264_videotoolbox', '-q:v', String(Math.max(1, Math.min(100, Math.round(107 - crf * 2)))), '-profile:v', 'high']
    default:
      return ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf)]
  }
}
