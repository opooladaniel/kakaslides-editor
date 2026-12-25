import { useEffect, useRef } from 'react'

/**
 * While a full-window page or dialog is up, nothing typed may reach the editor's shortcuts behind
 * it (Space would play the timeline, Delete would remove a slide nobody can see). Tab, Enter, Space
 * and the arrow keys still work on the dialog's own controls: those are default actions, which
 * stopping the event does not cancel. Escape is handed to `onEscape`.
 */
export function useModalKeys(onEscape?: () => void): void {
  const esc = useRef(onEscape)
  esc.current = onEscape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (e.type === 'keydown' && e.key === 'Escape') {
        e.preventDefault()
        esc.current?.()
      }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
    }
  }, [])
}
