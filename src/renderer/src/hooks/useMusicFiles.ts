import { useSyncExternalStore } from 'react'
import { musicFilesVersion, subscribeMusicFiles } from '../utils/musicAnalysis'

/** Re-renders the component whenever the length of another music file becomes known */
export function useMusicFilesVersion(): number {
  return useSyncExternalStore(subscribeMusicFiles, musicFilesVersion)
}
