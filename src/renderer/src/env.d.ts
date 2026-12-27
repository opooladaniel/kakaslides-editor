/// <reference types="vite/client" />

interface LoadedProject {
  filePath: string
  data: {
    version: number
    fps: number
    /** Projects from before music clips: the one music file */
    audioPath: string | null
    musicClips?: unknown[]
    sfxEnabled?: boolean
    sfxVolume?: number
    bgmVolume?: number
    aspect?: string
    bgmStartSec?: number
    bgmFadeOut?: boolean
    voicePath?: string | null
    voiceVolume?: number
    voiceOffsetSec?: number
    duckMusic?: boolean
    duckAmount?: number
    captions?: unknown[]
    markers?: unknown[]
    layers?: unknown[]
    captionStyle?: unknown
    slides: unknown[]
  }
  audioMediaUrl: string | null
  voiceMediaUrl: string | null
  missingFiles: string[]
}

interface MediaSelection {
  filePath: string
  mediaUrl: string
}

/** The user's own templates, saved looks and brand kit (src/main/userLibrary.ts) */
interface Window {
  libraryApi: {
    load: () => Promise<{ data: Record<string, unknown> | null; problem?: string; canSave: boolean }>
    save: (data: unknown) => Promise<boolean>
    keepCopy: () => Promise<string | null>
    exportFile: (data: unknown) => Promise<{ filePath: string; embedded: number; left: number } | null>
    importFile: () => Promise<{ filePath: string; data: Record<string, unknown> } | null>
    missingFiles: (paths: string[]) => Promise<string[]>
  }
}

interface Window {
  speechApi: {
    transcribe: (
      uploadId: string,
      size: 'tiny' | 'base' | 'small',
      language: string | null
    ) => Promise<{ words: { text: string; start: number; end: number }[]; durationSec: number; model: string }>
    cancel: () => Promise<void>
    onProgress: (cb: (p: { phase: 'download' | 'transcribe'; percent: number; mb?: number }) => void) => () => void
  }
  appApi: {
    setDirty: (dirty: boolean) => void
    info?: () => Promise<{ version: string; electron: string; chrome: string; platform: string; updates: boolean }>
    checkUpdate?: () => Promise<{ configured: boolean; current: string; latest?: string; newer?: boolean; url?: string; notes?: string; error?: string }>
    openExternal?: (url: string) => void
    setZoom?: (factor: number) => void
    setTheme?: (name: string) => void
    checkMedia?: (paths: string[]) => Promise<Record<string, boolean>>
    findMediaInFolder?: (names: string[]) => Promise<{ dir: string; found: Record<string, string> } | null>
    pickReplacement?: (name: string) => Promise<string | null>
    collectProject?: (projectPath: string, paths: string[]) => Promise<{ dir: string; moved: Record<string, string>; missing: string[]; bytes: number }>
    getSettings?: () => Promise<Record<string, unknown>>
    setSetting?: (key: string, value: unknown) => Promise<void>
    setExportState?: (state: { active: boolean; fraction?: number | null; ended?: boolean }) => void
    showInFolder?: (target: string) => void
    copyText: (text: string) => Promise<void>
    logCrumbs?: (list: string[]) => void
    logError?: (payload: { kind?: string; message: string; stack?: string; where?: string }) => void
    reload?: () => void
    showLog?: () => Promise<string>
    logSummary?: () => Promise<{ path: string; count: number; last: { time: string; kind: string; message: string } | null }>
  }
  projectApi: {
    saveProject: (data: unknown, existingPath?: string | null) => Promise<string | null>
    loadProject: (filePath?: string) => Promise<LoadedProject | null>
    recent?: () => Promise<{ path: string; name: string; folder: string; at: number; exists: boolean }[]>
    forgetRecent?: (filePath: string) => Promise<void>
    loadBackup?: (projectPath: string) => Promise<(LoadedProject & { backupName: string }) | { none: true } | null>
    onOpenRequest: (cb: (filePath: string) => void) => () => void
    pickImage: (purpose?: 'scene' | 'character' | 'logo') => Promise<MediaSelection | null>
    pickImages: () => Promise<MediaSelection[]>
    pickAudio: () => Promise<MediaSelection | null>
    pickAudios: () => Promise<MediaSelection[]>
    pickCaptions: () => Promise<{ filePath: string; text: string } | null>
    saveCaptions: (text: string, suggestedName?: string) => Promise<string | null>
    pathForFile: (file: File) => string
  }
  videoApi: {
    beginExport: (payload: {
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
    }) => Promise<{ filePath: string; encoder: string; inputFormat: 'rgba' | 'yuv420p'; holds: boolean } | null>
    hardwareEncoders: () => Promise<string[]>
    openFramePort?: () => void
    beginAudio: () => Promise<string>
    appendAudio: (id: string, chunk: Uint8Array) => Promise<void>
    decodeAudioWindow?: (src: string, startSec: number, durSec: number, sampleRate: number) => Promise<Uint8Array>
    measureVoice?: (src: string, peaksPerSecond: number) => Promise<{ durationSec: number; rms: Float32Array; peaks: Float32Array }>
    measureMusic?: (src: string, fps: number, peaksPerSecond: number) => Promise<{ durationSec: number; peaks: Float32Array; energy: Float32Array; onset: Float32Array } | null>
    sendFrames: (
      chunks: { data?: Uint8Array; key?: string; repeat: number; drop?: string[] }[]
    ) => Promise<{ written: number; missing?: string }>
    openClip?: (src: string, startSec: number, fps: number) => Promise<{ id: number; width: number; height: number; matrix: string | null } | null>
    nextClipFrame?: (id: number) => Promise<Uint8Array | null>
    closeClip?: (id: number) => void
    finishExport: (audioId?: string) => Promise<string>
    cancelExport: () => Promise<void>
    savePng: (bytes: Uint8Array, suggestedName?: string) => Promise<string | null>
    saveImage: (bytes: Uint8Array, ext: 'png' | 'jpg', suggestedName?: string) => Promise<string | null>
    savePngTo: (bytes: Uint8Array, targetDir: string, targetName: string) => Promise<string | null>
    pickExportFolder: () => Promise<string | null>
    pickExportFile: (format: string, suggestedName?: string) => Promise<{ dir: string; name: string } | null>
  }
}
