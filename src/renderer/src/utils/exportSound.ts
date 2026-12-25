/** Which of the project's sounds go into the exported file */
export interface ExportSound {
  voice: boolean
  music: boolean
  sfx: boolean
}

/** "no music", "voice only", "no sound"… or '' when everything the project has is included */
export function soundLabel(sound: ExportSound, has: ExportSound): string {
  const keys = ['voice', 'music', 'sfx'] as const
  const name = { voice: 'voice', music: 'music', sfx: 'sound effects' }
  const kept = keys.filter((k) => has[k] && sound[k])
  const left = keys.filter((k) => has[k] && !sound[k])
  if (!left.length) return ''
  if (!kept.length) return 'no sound'
  if (kept.length === 1 && left.length > 1) return `${name[kept[0]]} only`
  return `no ${left.map((k) => name[k]).join(' or ')}`
}
