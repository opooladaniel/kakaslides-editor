import { useEffect } from 'react'
import { useEditorStore, getSlideStartFrame } from '../store/useEditorStore'
import { copySelectedClip, cutSelectedClip, duplicateSelectedClip, heldClipKind, pasteClip } from '../utils/clipActions'
import { copySelectedSlides, cutSelectedSlides, pasteSlides, selectToEdge, stepSlide, trimSlideAtPlayhead } from '../utils/slideActions'

interface ShortcutHandlers {
  onSave: () => void
  onSaveAs: () => void
  onOpen: () => void
  onNew: () => void
  onExport: () => void
  onFullscreen: () => void
  /** The list of shortcuts (? or F1) */
  onShortcuts?: () => void
}

// Inputs where keys mean something to the control itself. Checkboxes, colour pickers and
// buttons are NOT here, so after clicking one, Space/arrows still drive the editor.
const TEXT_INPUT_TYPES = new Set(['text', 'number', 'search', 'email', 'url', 'tel', 'password'])

export function isTypingTarget(target: EventTarget | null, code: string): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) return true
  if (target instanceof HTMLSelectElement) return code !== 'Space'
  if (target instanceof HTMLInputElement) {
    if (TEXT_INPUT_TYPES.has(target.type)) return true
    // Range sliders keep their arrow keys; everything else is free
    if (target.type === 'range') return code.startsWith('Arrow') || code === 'Home' || code === 'End' || code.startsWith('Page')
    return false
  }
  return false
}

/** Global editor shortcuts. Ignored while typing in a field so native text undo keeps working. */
export function useShortcuts({ onSave, onSaveAs, onOpen, onNew, onExport, onFullscreen, onShortcuts }: ShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      // Letters by the character printed on the key (AZERTY, Dvorak…); fall back to the
      // physical key when a modifier produces something odd (e.g. non-Latin layouts)
      const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : ''
      const typing = isTypingTarget(e.target, e.code)
      const s = useEditorStore.getState()

      // File shortcuts work everywhere
      if (mod && letter === 's') {
        e.preventDefault()
        if (e.shiftKey) onSaveAs()
        else onSave()
        return
      }
      if (mod && letter === 'n') {
        e.preventDefault()
        onNew()
        return
      }
      if (mod && letter === 'e') {
        e.preventDefault()
        onExport()
        return
      }
      if (mod && letter === 'o') {
        e.preventDefault()
        onOpen()
        return
      }

      if (typing) return

      // Alt+arrows: the keyboard's way to do what dragging does on the timeline. Alt+Left/Right moves
      // the selected slide one place; with Shift it gets one frame shorter or longer (ten with Ctrl/Cmd).
      if (e.altKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
        const idx = s.slides.findIndex((x) => x.id === s.selectedSlideId)
        if (idx === -1) return
        e.preventDefault()
        const dir = e.code === 'ArrowRight' ? 1 : -1
        if (e.shiftKey) {
          const cur = Math.max(1, s.slides[idx].durationFrames)
          s.updateSlide(s.slides[idx].id, { durationFrames: Math.max(1, cur + dir * (mod ? 10 : 1)) })
        } else if (!mod) {
          const to = idx + dir
          if (to >= 0 && to < s.slides.length) {
            const id = s.slides[idx].id
            s.moveSlide(idx, to)
            s.selectSlide(id)
          }
        }
        return
      }

      if (mod && letter === 'z') {
        e.preventDefault()
        if (e.shiftKey) s.redo()
        else s.undo()
        return
      }
      if (mod && letter === 'y') {
        e.preventDefault()
        s.redo()
        return
      }
      if (mod && letter === 'd') {
        e.preventDefault()
        if (!duplicateSelectedClip()) s.duplicateSlide()
        return
      }
      if (mod && letter === 'a') {
        e.preventDefault()
        if (s.slides.length > 1) useEditorStore.setState({ selectedIds: s.slides.map((x) => x.id), selectedLayerId: null, selectedMusicId: null })
        return
      }
      // Copy, cut and paste work on the selected layer or music clip, otherwise on slides; paste gives
      // back whatever was copied last. With text on the page highlighted, Ctrl+C copies that text, as everywhere.
      if (mod && (letter === 'c' || letter === 'x' || letter === 'v') && !e.shiftKey && !e.altKey) {
        if (letter !== 'v' && window.getSelection()?.toString()) return
        e.preventDefault()
        const onClip = Boolean(s.selectedLayerId || s.selectedMusicId)
        if (letter === 'c') onClip ? copySelectedClip() : copySelectedSlides()
        else if (letter === 'x') onClip ? cutSelectedClip() : cutSelectedSlides()
        else if (heldClipKind()) pasteClip()
        else pasteSlides()
        return
      }
      if (mod && letter === 'b' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        if (!(s.selectedMusicId && s.splitMusicClipAtPlayhead(s.selectedMusicId))) s.splitSlideAtPlayhead()
        return
      }
      if (mod || e.altKey) return

      switch (letter ? `Key${letter.toUpperCase()}` : e.code) {
        case 'Space':
          e.preventDefault()
          // Blur buttons so Space doesn't also "click" whatever was last pressed
          if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body)
            document.activeElement.blur()
          s.togglePlay()
          break
        case 'KeyF':
          e.preventDefault()
          onFullscreen()
          break
        case 'F1':
          e.preventDefault()
          onShortcuts?.()
          break
        case 'Slash':
          if (e.shiftKey) {
            e.preventDefault()
            onShortcuts?.()
          }
          break
        case 'KeyJ':
          e.preventDefault()
          s.shuttle(-1)
          break
        case 'KeyK':
          e.preventDefault()
          s.shuttle(0)
          break
        case 'KeyL':
          e.preventDefault()
          if (e.shiftKey) s.setLoop(!s.loop)
          else s.shuttle(1)
          break
        case 'KeyM': {
          e.preventDefault()
          s.addMarker()
          break
        }
        case 'BracketLeft':
        case 'BracketRight': {
          e.preventDefault()
          const f = s.currentFrame
          const m =
            e.code === 'BracketRight' ? s.markers.find((x) => x.frame > f) : [...s.markers].reverse().find((x) => x.frame < f)
          if (m) {
            s.setIsPlaying(false)
            s.setCurrentFrame(m.frame)
          }
          break
        }
        case 'Escape':
          if (s.selectedLayerId) s.selectLayer(null)
          else if (s.selectedMusicId) s.selectMusicClip(null)
          else if (s.selectedIds.length) useEditorStore.setState({ selectedIds: [] })
          break
        case 'ArrowRight':
          e.preventDefault()
          s.stepFrame(e.shiftKey ? 10 : 1)
          break
        case 'ArrowLeft':
          e.preventDefault()
          s.stepFrame(e.shiftKey ? -10 : -1)
          break
        case 'ArrowUp':
        case 'ArrowDown':
          e.preventDefault()
          s.setIsPlaying(false)
          stepSlide(e.code === 'ArrowDown' ? 1 : -1, e.shiftKey)
          break
        case 'Home':
          e.preventDefault()
          s.setIsPlaying(false)
          if (e.shiftKey) selectToEdge('start')
          else s.setCurrentFrame(0)
          break
        case 'End':
          e.preventDefault()
          s.setIsPlaying(false)
          if (e.shiftKey) selectToEdge('end')
          else s.setCurrentFrame(Number.MAX_SAFE_INTEGER)
          break
        case 'KeyQ':
        case 'KeyW':
          e.preventDefault()
          trimSlideAtPlayhead(letter === 'q' ? 'before' : 'after')
          break
        case 'PageUp':
        case 'PageDown': {
          e.preventDefault()
          const idx = s.slides.findIndex((x) => x.id === s.selectedSlideId)
          const next = Math.max(0, Math.min(s.slides.length - 1, idx + (e.code === 'PageDown' ? 1 : -1)))
          if (next !== idx && s.slides[next]) {
            s.selectSlide(s.slides[next].id)
            s.setCurrentFrame(getSlideStartFrame(s.slides, next))
          }
          break
        }
        case 'Delete':
        case 'Backspace':
          if (s.selectedLayerId) {
            e.preventDefault()
            s.deleteLayer(s.selectedLayerId)
          } else if (s.selectedMusicId) {
            e.preventDefault()
            s.deleteMusicClip(s.selectedMusicId)
          } else if (s.selectedIds.length > 1) {
            e.preventDefault()
            s.deleteSlides(s.selectedIds)
          } else if (s.selectedSlideId) {
            e.preventDefault()
            s.deleteSlide(s.selectedSlideId)
          }
          break
        case 'KeyS':
          e.preventDefault()
          // A selected music clip under the playhead is what gets cut; otherwise the slide
          if (!(s.selectedMusicId && s.splitMusicClipAtPlayhead(s.selectedMusicId))) s.splitSlideAtPlayhead()
          break
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onSave, onSaveAs, onOpen, onNew, onExport, onFullscreen, onShortcuts])
}
