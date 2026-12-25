import { useEffect, useState } from 'react'
import { renderFrame, renderSlideToCanvas, slideRenderKey } from '../renderer/renderSlide'
import { useEditorStore, getSlideStartFrame } from '../store/useEditorStore'
import { layersAt } from '../types/layer'
import { AspectRatio, Slide, frameSize, isVideoSrc } from '../types/slide'

/*
 * Timeline thumbnails: each slide's settled frame, drawn once by the real renderer and cached by
 * how the slide looks (not by id), so the timeline shows your actual cards. Renders run one at a
 * time after the current frame so scrubbing and playback never wait on them.
 */

const MAX_CACHED = 400
const cache = new Map<string, string>()
const listeners = new Map<string, Set<(url: string) => void>>()
const queued = new Set<string>()
let chain: Promise<void> = Promise.resolve()

function keyOf(slide: Slide, aspect: AspectRatio, h: number): string {
  return `${aspect}|${h}|${slideRenderKey(slide)}`
}

function request(slide: Slide, aspect: AspectRatio, h: number, key: string): void {
  if (cache.has(key) || queued.has(key)) return
  queued.add(key)
  chain = chain.then(async () => {
    // Let the preview paint first
    await new Promise((r) => setTimeout(r, 16))
    try {
      const short = Math.round(h * 2) // 2× for sharp text on high-DPI screens
      const size = frameSize(aspect, short)
      const scale = (h * 2) / size.height
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(size.width * scale))
      canvas.height = Math.max(1, Math.round(size.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const st = useEditorStore.getState()
      const index = slide.thumbnail ? st.slides.findIndex((s) => s.id === slide.id) : -1
      if (index !== -1) {
        // The thumbnail slide is its layers (the big text, the character): draw the whole frame
        const frame = getSlideStartFrame(st.slides, index) + slide.durationFrames - 1
        await renderFrame(ctx, st.slides, frame, st.fps, { mode: 'exact', layers: st.layers })
      } else await renderSlideToCanvas(ctx, slide)
      const url = slide.transparentBg ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.82)
      cache.set(key, url)
      if (cache.size > MAX_CACHED) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) cache.delete(oldest)
      }
      listeners.get(key)?.forEach((fn) => fn(url))
    } catch {
      /* a missing image: the clip just shows its colour */
    } finally {
      queued.delete(key)
    }
  })
}

export function SlideThumb({ slide, aspect, height }: { slide: Slide; aspect: AspectRatio; height: number }): JSX.Element | null {
  // Video backgrounds would fight the preview for the same player; those clips show their colour
  const skip = Boolean(slide.bgImageSrc && isVideoSrc(slide.bgImageSrc))
  // Rendered in 40 px steps and scaled to fit, so resizing the timeline doesn't re-render every frame
  const renderH = Math.min(240, Math.max(40, Math.ceil(height / 40) * 40))
  // A thumbnail slide's picture depends on the layers over it
  const layerKey = useEditorStore((s) => {
    if (!slide.thumbnail) return ''
    const index = s.slides.findIndex((x) => x.id === slide.id)
    if (index === -1) return ''
    return JSON.stringify(layersAt(s.layers, getSlideStartFrame(s.slides, index) + slide.durationFrames - 1))
  })
  const key = skip ? '' : keyOf(slide, aspect, renderH) + (layerKey ? `|${layerKey}` : '')
  const [url, setUrl] = useState<string | null>(() => (key ? cache.get(key) ?? null : null))

  useEffect(() => {
    if (!key) {
      setUrl(null)
      return
    }
    const hit = cache.get(key)
    // Keep showing the previous picture until the new one is ready (no flicker while resizing)
    if (hit) {
      setUrl(hit)
      return
    }
    const fn = (u: string) => setUrl(u)
    let set = listeners.get(key)
    if (!set) listeners.set(key, (set = new Set()))
    set.add(fn)
    // Wait for typing to settle before re-rendering a changed slide
    const t = setTimeout(() => request(slide, aspect, renderH, key), 250)
    return () => {
      clearTimeout(t)
      set?.delete(fn)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!url) return null
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      style={{ position: 'absolute', left: 0, top: 0, height, width: 'auto', display: 'block', pointerEvents: 'none' }}
    />
  )
}
