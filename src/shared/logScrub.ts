/*
 * Keeps personal details out of the error log, which people are asked to attach to bug reports.
 */

const FILE_EXT = 'kaka\\.json|kakalib|json|png|jpe?g|webp|gif|bmp|svg|mp4|mov|webm|mkv|avi|m4v|mp3|wav|m4a|aac|ogg|flac|srt|vtt|txt|csv|ttf|otf'
const PATHS = [
  /[A-Za-z]:[\\/][^"<>|?*\n]*/g, // C:\Users\name\video.mp4
  /\\\\[^\s\\]+\\[^"<>|?*\n]*/g, // \\server\share\video.mp4
  /(?:~|\.{1,2})?\/(?:[^/\s"]+\/)+[^\s"]*/g, // /home/name/video.mp4, ~/clips/a.png
  /(?:~|\.{1,2})?\/[^/\s"]+\.[A-Za-z0-9]{2,8}\b/g // /video.mp4
]
const FILE_NAME = new RegExp(`[^\\s\\\\/"]+\\.(?:${FILE_EXT})(?![A-Za-z0-9])`, 'gi')

/** A short label (what a clicked button says) with any file path or file name in it replaced by a placeholder */
export function withoutFiles(label: string): string {
  let out = label
  for (const re of PATHS) out = out.replace(re, '(a file path)')
  return out.replace(FILE_NAME, '(a file)')
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Text with the home folder written as "~", so the account name in it does not travel with the log.
 * Catches the folder as it is, with forward slashes, as it looks inside JSON (backslashes doubled) and in a URL.
 */
export function withoutHome(text: string, home: string): string {
  if (home.replace(/[\\/]+$/, '').length < 4) return text
  const bare = home.replace(/[\\/]+$/, '')
  const slashed = bare.replace(/\\/g, '/')
  // …and as it looks in a file:// address (a space becomes %20)
  const forms = new Set([bare, slashed, bare.replace(/\\/g, '\\\\'), encodeURI(slashed)])
  let out = text
  for (const form of forms) out = out.replace(new RegExp(escapeRe(form), 'gi'), '~')
  return out
}
