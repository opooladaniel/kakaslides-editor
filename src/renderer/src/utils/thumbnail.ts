import { Slide } from '../types/slide'
import { OverlayLayer, newImageLayer, newTextLayer } from '../types/layer'

/*
 * YouTube thumbnail: a slide parked at the end of the timeline (left out of the video) with big
 * outlined text over it, ready for a cut-out character. "Save YouTube thumbnail" on the Export page
 * writes it as a 1280×720 JPG.
 */

/** The thumbnail slide and its two text layers, for a timeline that is `startFrame` long */
export function buildThumbnail(fps: number, startFrame: number): { slide: Slide; layers: OverlayLayer[] } {
  const duration = Math.max(2, Math.round(fps * 2))
  const slide: Slide = {
    id: crypto.randomUUID(),
    preset: 'black',
    durationFrames: duration,
    text: '',
    thumbnail: true,
    vignette: true,
    customBgColor: '#16181D'
  }
  const still = { fadeIn: undefined, fadeOut: undefined }
  const headline: OverlayLayer = {
    ...newTextLayer(startFrame, duration, 'YOUR BIG\nHEADLINE'),
    ...still,
    x: 0.35,
    y: 0.38,
    rotation: -3,
    font: 'impact',
    size: 0.15,
    fitWidth: 0.58,
    color: '#FFFFFF',
    stroke: 0.09,
    strokeColor: '#000000',
    shadow: true
  }
  const accent: OverlayLayer = {
    ...newTextLayer(startFrame, duration, 'EXPLAINED'),
    ...still,
    x: 0.3,
    y: 0.72,
    rotation: -3,
    font: 'impact',
    size: 0.115,
    fitWidth: 0.5,
    color: '#FFD60A',
    stroke: 0.09,
    strokeColor: '#000000',
    shadow: true
  }
  return { slide, layers: [headline, accent] }
}

/** A character image for the thumbnail: right side, sticker outline and shadow */
export function buildCutoutLayer(startFrame: number, duration: number, src: string): OverlayLayer {
  return {
    ...newImageLayer(startFrame, duration, src),
    fadeIn: undefined,
    fadeOut: undefined,
    x: 0.76,
    y: 0.56,
    width: 0.42,
    stroke: 0.012,
    strokeColor: '#FFFFFF',
    shadow: true
  }
}
