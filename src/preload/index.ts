import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
import { themeOf, type ThemeName } from '../shared/theme'

export interface ExportBeginRequest {
  fps: number
  width: number
  height: number
  crf: number
  preset: 'veryfast' | 'fast' | 'medium' | 'slow'
  totalFrames: number
  mixedWavBytes?: Uint8Array
  audioId?: string
  suggestedName?: string
  format?: 'mp4' | 'gif' | 'mov' | 'webm'
  gifOptimize?: boolean
  targetDir?: string
  targetName?: string
  inputFormat?: 'rgba' | 'yuv420p'
  encoder?: 'auto' | 'software'
  retrySoftware?: boolean
  holds?: { real: number; keys: number[] }
  audioLater?: boolean
}

export interface ExportFrameChunk {
  data?: Uint8Array
  key?: string
  repeat: number
  drop?: string[]
}

export interface MediaSelection {
  filePath: string
  mediaUrl: string
}

contextBridge.exposeInMainWorld('videoApi', {
  beginExport: (
    payload: ExportBeginRequest
  ): Promise<{ filePath: string; encoder: string; inputFormat: 'rgba' | 'yuv420p'; holds: boolean } | null> =>
    ipcRenderer.invoke('video:begin', payload),
  /**
   * Opens a direct channel for export frames (much faster than invoke for megabytes per frame).
   * The page receives the port as a window "message" event with data 'kaka-frame-port'.
   */
  openFramePort: (): void => {
    const { port1, port2 } = new MessageChannel()
    ipcRenderer.postMessage('video:port', null, [port2])
    window.postMessage('kaka-frame-port', '*', [port1])
  },
  /** Hardware encoders that work on this computer, e.g. ['NVIDIA NVENC'] (probed once) */
  hardwareEncoders: (): Promise<string[]> => ipcRenderer.invoke('video:encoders'),
  beginAudio: (): Promise<string> => ipcRenderer.invoke('audio:begin'),
  appendAudio: (id: string, chunk: Uint8Array): Promise<void> => ipcRenderer.invoke('audio:append', id, chunk),
  /** Part of an audio file as interleaved stereo float32 samples */
  decodeAudioWindow: (src: string, startSec: number, durSec: number, sampleRate: number): Promise<Uint8Array> =>
    ipcRenderer.invoke('audio:decodeWindow', { src, startSec, durSec, sampleRate }),
  /** Loudness (20 ms windows) and waveform peaks of a whole recording, without unpacking it in the window */
  measureVoice: (src: string, peaksPerSecond: number): Promise<{ durationSec: number; rms: Float32Array; peaks: Float32Array }> =>
    ipcRenderer.invoke('audio:measureVoice', { src, peaksPerSecond }),
  /** Waveform peaks, loudness per video frame and onsets of a whole song; null when it is not mono or stereo */
  measureMusic: (src: string, fps: number, peaksPerSecond: number): Promise<{ durationSec: number; peaks: Float32Array; energy: Float32Array; onset: Float32Array } | null> =>
    ipcRenderer.invoke('audio:measureMusic', { src, fps, peaksPerSecond }),
  sendFrames: (chunks: ExportFrameChunk[]): Promise<{ written: number; missing?: string }> =>
    ipcRenderer.invoke('video:frames', chunks),
  finishExport: (audioId?: string): Promise<string> => ipcRenderer.invoke('video:finish', audioId),
  /** The pictures of a clip at startSec, startSec + 1/fps… in order; null when it is not a plain clip */
  openClip: (src: string, startSec: number, fps: number): Promise<{ id: number; width: number; height: number; matrix: string | null } | null> =>
    ipcRenderer.invoke('clip:open', { src, startSec, fps }),
  nextClipFrame: (id: number): Promise<Uint8Array | null> => ipcRenderer.invoke('clip:next', id),
  closeClip: (id: number): void => ipcRenderer.send('clip:close', id),
  cancelExport: (): Promise<void> => ipcRenderer.invoke('video:cancel'),
  savePng: (bytes: Uint8Array, suggestedName?: string): Promise<string | null> =>
    ipcRenderer.invoke('image:savePng', { bytes, suggestedName }),
  /** Save dialog for a still in the given format ('png' or 'jpg') */
  saveImage: (bytes: Uint8Array, ext: 'png' | 'jpg', suggestedName?: string): Promise<string | null> =>
    ipcRenderer.invoke('image:savePng', { bytes, suggestedName, ext }),
  /** Writes a PNG into a folder picked with pickExportFolder */
  savePngTo: (bytes: Uint8Array, targetDir: string, targetName: string): Promise<string | null> =>
    ipcRenderer.invoke('image:savePng', { bytes, targetDir, targetName }),
  pickExportFolder: (): Promise<string | null> => ipcRenderer.invoke('export:pickFolder'),
  /** Save dialog for a queued export; returns the folder and file name (no extension) */
  pickExportFile: (format: string, suggestedName?: string): Promise<{ dir: string; name: string } | null> =>
    ipcRenderer.invoke('export:pickFile', { format, suggestedName })
})

/** The user's own templates, saved looks and brand kit (one file in the app's data folder) */
contextBridge.exposeInMainWorld('libraryApi', {
  load: (): Promise<{ data: Record<string, unknown> | null; problem?: string; canSave: boolean }> => ipcRenderer.invoke('library:load'),
  save: (data: unknown): Promise<boolean> => ipcRenderer.invoke('library:save', data),
  /** Keeps a copy of the library file as it is now; resolves to the copy's file name (null = could not) */
  keepCopy: (): Promise<string | null> => ipcRenderer.invoke('library:keepCopy'),
  /** Save dialog, then writes the library to the file picked. Resolves to its path (null = cancelled) */
  exportFile: (data: unknown): Promise<{ filePath: string; embedded: number; left: number } | null> => ipcRenderer.invoke('library:export', data),
  /** Open dialog, then reads a library file. The content is untrusted: validate before use */
  importFile: (): Promise<{ filePath: string; data: Record<string, unknown> } | null> => ipcRenderer.invoke('library:import'),
  /** The paths (of the ones given) that are not on disk */
  missingFiles: (paths: string[]): Promise<string[]> => ipcRenderer.invoke('library:missingFiles', paths)
})

contextBridge.exposeInMainWorld('speechApi', {
  transcribe: (
    uploadId: string,
    size: 'tiny' | 'base' | 'small',
    language: string | null
  ): Promise<{ words: { text: string; start: number; end: number }[]; durationSec: number; model: string }> =>
    ipcRenderer.invoke('transcribe:start', { uploadId, size, language }),
  cancel: (): Promise<void> => ipcRenderer.invoke('transcribe:cancel'),
  onProgress: (cb: (p: { phase: 'download' | 'transcribe'; percent: number; mb?: number }) => void) => {
    const listener = (_: Electron.IpcRendererEvent, p: { phase: 'download' | 'transcribe'; percent: number; mb?: number }) => cb(p)
    ipcRenderer.on('transcribe:progress', listener)
    return () => ipcRenderer.removeListener('transcribe:progress', listener)
  }
})

contextBridge.exposeInMainWorld('projectApi', {
  saveProject: (data: unknown, existingPath?: string | null): Promise<string | null> =>
    ipcRenderer.invoke('project:save', { data, existingPath }),

  loadProject: (filePath?: string) => ipcRenderer.invoke('project:load', filePath ?? null),
  /** Recent projects, newest first */
  recent: (): Promise<{ path: string; name: string; folder: string; at: number; exists: boolean }[]> => ipcRenderer.invoke('project:recent'),
  forgetRecent: (filePath: string): Promise<void> => ipcRenderer.invoke('project:forgetRecent', filePath),
  /** Pick one of the copies kept before each save; it opens in place of the project */
  loadBackup: (projectPath: string) => ipcRenderer.invoke('project:loadBackup', projectPath),

  /** A project file to open, sent when the app is started with one (or one is opened while it runs) */
  onOpenRequest: (cb: (filePath: string) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, filePath: string) => cb(filePath)
    ipcRenderer.on('project:open-request', listener)
    return () => ipcRenderer.removeListener('project:open-request', listener)
  },

  pickImage: (purpose?: 'scene' | 'character' | 'logo'): Promise<MediaSelection | null> => ipcRenderer.invoke('media:pickImage', purpose),

  pickImages: (): Promise<MediaSelection[]> => ipcRenderer.invoke('media:pickImages'),

  pickAudio: (): Promise<MediaSelection | null> => ipcRenderer.invoke('media:pickAudio'),
  /** Several audio files at once (music clips) */
  pickAudios: (): Promise<MediaSelection[]> => ipcRenderer.invoke('media:pickAudios'),

  pickCaptions: (): Promise<{ filePath: string; text: string } | null> => ipcRenderer.invoke('captions:pick'),

  saveCaptions: (text: string, suggestedName?: string): Promise<string | null> =>
    ipcRenderer.invoke('captions:save', { text, suggestedName }),

  /** Absolute path of a File dropped from the OS (Electron 32+ removed File.path). */
  pathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  }
})

/**
 * The interface theme goes onto <html> as data-theme (see assets/themes.css). It is put there here,
 * before the page's own scripts and before anything is drawn, so the window never shows one
 * theme and then another.
 *
 * Which theme: the main process read the choice from the settings file before it made the window
 * and passed it on the command line (--kaka-theme=, see main/theme.ts). A theme chosen since then
 * is kept for this window in sessionStorage, so a reload of the page comes back in it too.
 */
const THEME_ARG = '--kaka-theme='
const THEME_KEY = 'kaka.theme'
function themeAtStart(): ThemeName {
  try {
    const chosen = window.sessionStorage.getItem(THEME_KEY)
    if (chosen) return themeOf(chosen)
  } catch {
    /* no storage for this page: the launch value */
  }
  return themeOf(process.argv.find((a) => a.startsWith(THEME_ARG))?.slice(THEME_ARG.length))
}
function showTheme(name: ThemeName): void {
  const put = (): boolean => {
    if (!document.documentElement) return false
    document.documentElement.dataset.theme = name
    return true
  }
  if (put()) return
  // This script runs before the page has its <html> element: wait for it, which is still before the first paint
  const seen = new MutationObserver(() => {
    if (put()) seen.disconnect()
  })
  seen.observe(document, { childList: true })
}
showTheme(themeAtStart())

contextBridge.exposeInMainWorld('appApi', {
  setDirty: (dirty: boolean): void => ipcRenderer.send('app:setDirty', dirty),
  /** Version numbers for the About box, and whether this build has an address to check for updates */
  info: (): Promise<{ version: string; electron: string; chrome: string; platform: string; updates: boolean }> => ipcRenderer.invoke('app:info'),
  checkUpdate: (): Promise<{ configured: boolean; current: string; latest?: string; newer?: boolean; url?: string; notes?: string; error?: string }> =>
    ipcRenderer.invoke('app:checkUpdate'),
  openExternal: (url: string): void => ipcRenderer.send('app:openExternal', url),
  /** Interface size: 1 = 100% */
  setZoom: (factor: number): void => webFrame.setZoomFactor(Math.max(0.8, Math.min(1.6, Number(factor) || 1))),
  /** Interface theme: changes the colours now, and tells the main process so the window behind the page matches */
  setTheme: (name: string): void => {
    const theme = themeOf(name)
    showTheme(theme)
    try {
      window.sessionStorage.setItem(THEME_KEY, theme)
    } catch {
      /* a reload would come back in the launch theme, then be corrected once the settings are read */
    }
    ipcRenderer.send('theme:set', theme)
  },
  /** A project's files on disk: which are there, finding moved ones, copying them next to the project */
  checkMedia: (paths: string[]): Promise<Record<string, boolean>> => ipcRenderer.invoke('media:check', paths),
  findMediaInFolder: (names: string[]): Promise<{ dir: string; found: Record<string, string> } | null> => ipcRenderer.invoke('media:findInFolder', names),
  pickReplacement: (name: string): Promise<string | null> => ipcRenderer.invoke('media:pickReplacement', name),
  collectProject: (projectPath: string, paths: string[]): Promise<{ dir: string; moved: Record<string, string>; missing: string[]; bytes: number }> =>
    ipcRenderer.invoke('project:collect', projectPath, paths),
  /** What the app remembers between launches on this computer (export settings, interface size…) */
  getSettings: (): Promise<Record<string, unknown>> => ipcRenderer.invoke('settings:get'),
  setSetting: (key: string, value: unknown): Promise<void> => ipcRenderer.invoke('settings:set', key, value),
  /** Export progress for the taskbar button; `ended` flashes it if the window is in the background */
  setExportState: (state: { active: boolean; fraction?: number | null; ended?: boolean }): void => ipcRenderer.send('app:exportState', state),
  /** Opens the file's folder with the file selected (or the folder itself) */
  showInFolder: (target: string): void => ipcRenderer.send('app:showInFolder', target),
  /** Copies text with the system clipboard (works even when the window isn't focused) */
  copyText: (text: string): Promise<void> => ipcRenderer.invoke('clipboard:writeText', text),
  /** Error log: what the user just did (button names and shortcuts, never typed text) */
  logCrumbs: (list: string[]): void => ipcRenderer.send('log:crumbs', list),
  logError: (payload: { kind?: string; message: string; stack?: string; where?: string }): void => ipcRenderer.send('log:error', payload),
  reload: (): void => ipcRenderer.send('app:reload'),
  /** Opens the folder with the error log and returns its path */
  showLog: (): Promise<string> => ipcRenderer.invoke('log:show'),
  logSummary: (): Promise<{ path: string; count: number; last: { time: string; kind: string; message: string } | null }> =>
    ipcRenderer.invoke('log:summary')
})
