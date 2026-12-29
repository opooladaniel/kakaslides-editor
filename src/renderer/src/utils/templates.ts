import { MotionFx, OverlayLayer, newMotionLayer } from '../types/layer'
import { CameraMove, Slide } from '../types/slide'

/**
 * Ready-made sequences for web-novel commentary videos. Durations are authored at 30 fps and
 * rescaled to the project frame rate when inserted.
 */
export interface Template {
  id: string
  label: string
  description: string
  slides: Omit<Slide, 'id'>[]
  /** Motion graphics laid over one of the slides, for as long as that slide lasts */
  motion?: { slide: number; fx: MotionFx; patch?: Partial<OverlayLayer> }[]
}

/** kakaslides.com "message" colour cards: colour + kanji + romaji + number */
const COLOUR_CARDS: [string, string, string, string][] = [
  ['#DD0A0A', '赤 齣', 'aka.', '(135)'],
  ['#413424', '黒 齣', 'kuro.', '(629)'],
  ['#F28F18', '黄 齣', 'ki.', '(0303)'],
  ['#62608F', '楝 齣', 'ouchi.', '(6969)'],
  ['#FD7A71', '桃 齣', 'momo.', '(372)'],
  ['#9EC044', '萌 緑 齣', 'moegi.', '(469)'],
  ['#811477', '紫 齣', 'murasaki.', '(039)'],
  ['#F9F4F8', '白', 'shiro.', '(4646)']
]

export const TEMPLATES: Template[] = [
  {
    id: 'kaka-welcome',
    label: 'Kakaslides card',
    description: 'The full kakaslides.com card: top line, title, caption, footer, side text',
    slides: [
      {
        preset: 'black',
        durationFrames: 90,
        text: '- Create -',
        aboveText: 'Welcome to the channel',
        belowText: '(this week’s web novel)',
        topText: '(12012026)',
        ornament: 'arrow',
        footerText: 'READ | WATCH\nweb novels / reviews / rankings',
        sideLeftText: '@yourchannel',
        sideRightText: 'kakaslides',
        customBgColor: '#D2D68A',
        customTextColor: '#FFFFFF',
        font: 'yuji',
        smallFont: 'charm',
        textGlow: true,
        letterbox: true,
        letterboxSize: 0.1,
        animation: 'fade',
        animationFrames: 12,
        transition: 'fade',
        transitionFrames: 8,
        sfx: 'ding'
      }
    ]
  },
  {
    id: 'kaka-classic',
    label: 'Classic colour card',
    description: 'kakaslides “Classic”: 赤 齣 / aka. / (135) with jittering text',
    slides: [
      {
        preset: 'red',
        durationFrames: 60,
        text: '赤 齣',
        belowText: 'aka.',
        footerText: '(135)',
        customBgColor: '#DD0A0A',
        customTextColor: '#FFFFFF',
        font: 'gothic',
        smallFont: 'charm',
        pattern: 'lines',
        textJitter: 'slow',
        textGlow: true,
        letterbox: true,
        sfx: 'shutter'
      }
    ]
  },
  {
    id: 'colour-roll',
    label: 'Colour roll',
    description: 'Eight kakaslides colour cards, 6 frames each',
    slides: COLOUR_CARDS.map(([bg, kanji, romaji, num]) => ({
      preset: 'black' as const,
      durationFrames: 6,
      text: kanji,
      belowText: romaji,
      footerText: num,
      customBgColor: bg,
      customTextColor: bg === '#F9F4F8' ? '#1A1A1A' : '#FFFFFF',
      font: 'gothic' as const,
      smallFont: 'charm' as const,
      pattern: 'lines' as const,
      letterbox: true,
      sfx: 'shutter' as const
    }))
  },
  {
    id: 'kaka-quote',
    label: 'Character quote',
    description: 'kakaslides “Kanbaru”: name, quote, translation, ornaments, jitter',
    slides: [
      {
        preset: 'red',
        durationFrames: 120,
        text: 'I start chasing every rabbit I see,\nand end up catching none.',
        aboveText: 'Character Name',
        belowText: 'I want everything, only to lose it all',
        footerText: '動書番戦 無シ',
        ornament: 'sparkle',
        customBgColor: '#C3110F',
        customTextColor: '#FFFFFF',
        font: 'yuji',
        smallFont: 'charm',
        fontSizeScale: 0.7,
        pattern: 'diagonal',
        bgMotion: 'jitter',
        textJitter: 'slow',
        letterbox: true,
        animation: 'fade',
        animationFrames: 10,
        transition: 'flash',
        transitionFrames: 4,
        sfx: 'drum'
      }
    ]
  },
  {
    id: 'kaka-pattern',
    label: 'Sliding pattern card',
    description: 'kakaslides “Mister Donut”-style: rings sliding behind a title',
    slides: [
      {
        preset: 'red',
        durationFrames: 90,
        text: 'Side Story',
        aboveText: 'おまけ',
        topText: '- ✦ -',
        footerText: '動書番戦 無シ',
        ornament: 'diamond',
        customBgColor: '#B8232F',
        customTextColor: '#FFFFFF',
        font: 'yuji',
        smallFont: 'charm',
        pattern: 'rings',
        patternColor: '#F2B66D',
        bgMotion: 'slide',
        sideLeftText: '@yourchannel',
        letterbox: true,
        animation: 'spread',
        animationFrames: 18,
        transition: 'dip',
        transitionFrames: 8,
        sfx: 'ding'
      }
    ]
  },
  {
    id: 'kaka-night',
    label: 'Pixel night sky',
    description: 'kakaslides “Yay, peace”-style: pixel font over drifting stars',
    slides: [
      {
        preset: 'black',
        durationFrames: 90,
        text: 'Yay, peace peace~',
        aboveText: 'Chapter 7',
        belowText: 'I said, with a poised look.',
        topText: 'Web Novel',
        footerText: 'art by you',
        customBgColor: '#14146B',
        customTextColor: '#FFFFFF',
        font: 'pixel',
        smallFont: 'display',
        pattern: 'stars',
        bgMotion: 'slide',
        textGlow: true,
        letterbox: true,
        animation: 'typewriter',
        animationFrames: 24,
        sfx: 'typing'
      }
    ]
  },
  {
    id: 'kaka-split',
    label: 'Three-panel compare',
    description: 'Split into 3 columns — compare characters, arcs or power levels',
    slides: [
      {
        preset: 'black',
        durationFrames: 90,
        layout: 'cols-3',
        text: 'Power',
        aboveText: 'MC',
        belowText: 'S-rank',
        panels: [
          { text: 'Speed', top: 'Rival', bottom: 'A-rank' },
          { text: 'Wits', top: 'Mentor', bottom: '???' }
        ],
        customBgColor: '#62608F',
        customTextColor: '#FFFFFF',
        font: 'yuji',
        smallFont: 'charm',
        textGlow: true,
        letterbox: true,
        animation: 'rise',
        animationFrames: 9,
        sfx: 'shutter'
      }
    ]
  },
  {
    id: 'kaka-paragraph',
    label: 'Wall of text',
    description: 'kakaslides paragraph screen — a novel excerpt filling the frame',
    slides: [
      {
        preset: 'black',
        durationFrames: 150,
        layout: 'paragraph',
        text:
          'Paste a passage from the chapter here. The paragraph layout sets it in small type that fills the whole frame, the way the anime flashes a page of narration for a split second. Long passages shrink to fit; tick Vertical for Japanese columns.',
        customBgColor: '#F9F4F8',
        customTextColor: '#1A1A1A',
        font: 'mincho',
        pattern: 'paper',
        textAlign: 'left',
        letterbox: true,
        animation: 'typewriter',
        animationFrames: 90,
        sfx: 'typing'
      }
    ]
  },
  {
    id: 'chapter',
    label: 'Chapter card',
    description: 'Big chapter number with a soft bell',
    slides: [
      {
        preset: 'black',
        durationFrames: 66,
        text: 'CHAPTER 1\nThe Awakening',
        subtext: 'WEB NOVEL',
        subtextPosition: 'top-left',
        animation: 'rise',
        animationFrames: 16,
        transition: 'dip',
        transitionFrames: 10,
        camera: 'zoom-in',
        sfx: 'ding',
        vignette: true
      }
    ]
  },
  {
    id: 'quote',
    label: 'Novel quote',
    description: 'Typewriter quote with typing clicks',
    slides: [
      {
        preset: 'black',
        durationFrames: 105,
        text: '“I refuse to die\nin this world, too.”',
        subtext: '— Chapter 112',
        animation: 'typewriter',
        animationFrames: 54,
        transition: 'fade',
        transitionFrames: 8,
        sfx: 'typing',
        vignette: true,
        grain: true
      }
    ]
  },
  {
    id: 'system',
    label: 'System window',
    description: 'LitRPG status / skill pop-up',
    slides: [
      {
        preset: 'black',
        durationFrames: 84,
        text: '[ SKILL ACQUIRED ]\nShadow Step — Lv. 1',
        subtext: 'SYSTEM',
        subtextPosition: 'top-left',
        customBgColor: '#06121f',
        customTextColor: '#7fd8ff',
        font: 'mono',
        fontSizeScale: 0.8,
        animation: 'typewriter',
        animationFrames: 30,
        transition: 'glitch',
        transitionFrames: 6,
        sfx: 'ding',
        grain: true,
        vignette: true
      }
    ]
  },
  {
    id: 'burst',
    label: 'Shaft flash burst',
    description: 'Three 3–4 frame cuts into a title',
    slides: [
      { preset: 'red', durationFrames: 3, text: '嘘', vertical: true, sfx: 'shutter' },
      { preset: 'black', durationFrames: 3, text: '真', vertical: true, sfx: 'shutter' },
      { preset: 'white', durationFrames: 4, text: '実', vertical: true, sfx: 'page' },
      {
        preset: 'black',
        durationFrames: 45,
        text: 'Title Here',
        subtext: 'EPISODE 01',
        animation: 'punch',
        animationFrames: 8,
        camera: 'shake',
        sfx: 'drum'
      }
    ]
  },
  {
    id: 'reveal',
    label: 'Title reveal',
    description: 'Cinematic title over an image/video',
    slides: [
      {
        preset: 'scene',
        durationFrames: 105,
        text: 'Novel Title',
        subtext: 'by Author',
        bgFit: 'blur',
        bgDim: 0.45,
        animation: 'spread',
        animationFrames: 30,
        camera: 'zoom-in',
        transition: 'flash',
        transitionFrames: 6,
        sfx: 'drum',
        letterbox: true,
        vignette: true
      }
    ]
  },
  {
    id: 'caption',
    label: 'Lower caption',
    description: 'Text at the bottom over footage',
    slides: [
      {
        preset: 'scene',
        durationFrames: 90,
        text: 'The MC finally snaps',
        font: 'gothic',
        fontSizeScale: 0.7,
        textPosition: 'bottom',
        bgDim: 0.15,
        animation: 'rise',
        animationFrames: 10,
        camera: 'drift',
        transition: 'fade',
        transitionFrames: 8
      }
    ]
  },
  {
    id: 'tier',
    label: 'Tier / rank card',
    description: 'Hard-hitting rating slam',
    slides: [
      {
        preset: 'red',
        durationFrames: 36,
        text: 'S-TIER',
        font: 'impact',
        fontSizeScale: 1.8,
        animation: 'punch',
        animationFrames: 6,
        camera: 'shake',
        transition: 'flash',
        transitionFrames: 4,
        sfx: 'drum'
      }
    ]
  },
  {
    id: 'countdown',
    label: 'Countdown 3-2-1',
    description: 'Top-list countdown beats',
    slides: ['3', '2', '1'].map((n, i) => ({
      preset: (i % 2 ? 'red' : 'black') as Slide['preset'],
      durationFrames: 15,
      text: n,
      font: 'impact' as const,
      fontSizeScale: 2.2,
      animation: 'punch' as const,
      animationFrames: 5,
      sfx: 'shutter' as const
    }))
  },
  {
    id: 'glitch',
    label: 'Glitch title',
    description: 'Corrupted title for twists & reveals',
    slides: [
      {
        preset: 'black',
        durationFrames: 60,
        text: 'PLOT TWIST',
        font: 'gothic',
        fontSizeScale: 1.3,
        animation: 'glitch',
        animationFrames: 18,
        transition: 'glitch',
        transitionFrames: 6,
        sfx: 'burst',
        grain: true
      }
    ]
  },
  {
    id: 'technique',
    label: 'Technique card',
    description: 'A technique\'s name in gold leaf on a hanging scroll, brushed on',
    slides: [
      {
        preset: 'black',
        durationFrames: 105,
        text: '*Nine Suns Sword Art*',
        aboveText: 'Heaven-grade technique',
        belowText: 'Third form: Sunfall',
        customBgColor: '#15110D',
        customTextColor: '#F3E9D2',
        font: 'yuji',
        smallFont: 'charm',
        goldLeaf: true,
        scrollBorder: true,
        vignette: true,
        animation: 'brush',
        animationFrames: 24,
        transition: 'scroll',
        transitionFrames: 18,
        sfx: 'page'
      }
    ]
  },
  {
    id: 'breakthrough',
    label: 'Breakthrough card',
    description: 'The old realm, then the new one arriving on a shockwave',
    slides: [
      {
        preset: 'black',
        durationFrames: 45,
        text: 'Foundation Establishment',
        aboveText: 'Realm',
        customBgColor: '#0E1320',
        customTextColor: '#9FB3D1',
        font: 'yuji',
        smallFont: 'charm',
        animation: 'fade',
        animationFrames: 9
      },
      {
        preset: 'black',
        durationFrames: 90,
        text: '*Golden Core*',
        aboveText: 'Breakthrough',
        customBgColor: '#1A1206',
        customTextColor: '#FFF6DC',
        font: 'yuji',
        smallFont: 'charm',
        goldLeaf: true,
        textGlow: true,
        vignette: true,
        animation: 'pulse',
        animationFrames: 24,
        camera: 'slam',
        transition: 'shockwave',
        transitionFrames: 15,
        sfx: 'drum'
      }
    ]
  },
  {
    id: 'versus',
    label: 'Versus card',
    description: 'Two names facing off across a slash, each with a rank beneath',
    slides: [
      {
        preset: 'black',
        durationFrames: 90,
        layout: 'cols-3',
        text: 'Li Yun',
        aboveText: 'Outer disciple',
        belowText: 'Qi Condensation',
        panels: [
          { text: '*VS*', top: '', bottom: '' },
          { text: 'Elder Mo', top: 'Black Wind Sect', bottom: 'Core Formation' }
        ],
        customBgColor: '#170B0B',
        customTextColor: '#FFFFFF',
        font: 'yuji',
        smallFont: 'charm',
        highlightColor: '#E5322B',
        vignette: true,
        letterbox: true,
        animation: 'stamp',
        animationFrames: 14,
        camera: 'slam',
        transition: 'slash',
        transitionFrames: 10,
        sfx: 'burst'
      }
    ]
  },
  {
    id: 'sect',
    label: 'Sect emblem',
    description: 'A sect\'s mark drawing itself, its name beneath (edit both on the layer)',
    slides: [
      {
        preset: 'black',
        durationFrames: 120,
        text: '',
        customBgColor: '#0F1A1C',
        vignette: true,
        transition: 'mist',
        transitionFrames: 18,
        sfx: 'ding'
      }
    ],
    motion: [{ slide: 0, fx: 'emblem', patch: { y: 0.46 } }]
  },
  {
    id: 'journey',
    label: 'Map with a route',
    description: 'A paper map with the road inking itself between places (edit the places on the layer)',
    slides: [
      {
        preset: 'black',
        durationFrames: 150,
        text: '',
        customBgColor: '#1B1510',
        vignette: true,
        camera: 'zoom-in',
        transition: 'ink',
        transitionFrames: 15,
        sfx: 'page'
      }
    ],
    motion: [{ slide: 0, fx: 'route' }]
  }
]

function rescale(n: number | undefined, fps: number): number | undefined {
  return n === undefined ? undefined : Math.max(1, Math.round((n * fps) / 30))
}

/** Fresh slides (new ids, frame counts at the project rate) for a template. */
export function buildTemplate(id: string, fps: number): Slide[] {
  const t = TEMPLATES.find((x) => x.id === id)
  if (!t) return []
  return t.slides.map((s) => {
    const slide: Slide = {
      ...s,
      id: crypto.randomUUID(),
      durationFrames: rescale(s.durationFrames, fps) ?? 30
    }
    if (s.animationFrames !== undefined) slide.animationFrames = rescale(s.animationFrames, fps)
    if (s.transitionFrames !== undefined) slide.transitionFrames = rescale(s.transitionFrames, fps)
    return slide
  })
}

/** The motion graphics a template lays over its slides; `firstFrame` is where `built` starts in the video */
export function buildTemplateLayers(id: string, built: Slide[], firstFrame: number): OverlayLayer[] {
  const t = TEMPLATES.find((x) => x.id === id)
  if (!t?.motion) return []
  return t.motion.flatMap((mo) => {
    const slide = built[mo.slide]
    if (!slide) return []
    const start = firstFrame + built.slice(0, mo.slide).reduce((n, s) => n + s.durationFrames, 0)
    return [{ ...newMotionLayer(start, slide.durationFrames, mo.fx), ...mo.patch }]
  })
}

const SLIDESHOW_MOVES: CameraMove[] = ['zoom-in', 'pan-left', 'zoom-out', 'pan-right', 'drift']

/** One scene slide per image/video, with gentle Ken Burns motion and crossfades. */
export function buildSlideshow(mediaUrls: string[], fps: number, secondsEach = 2.5): Slide[] {
  return mediaUrls.map((url, i) => ({
    id: crypto.randomUUID(),
    preset: 'scene',
    durationFrames: Math.max(1, Math.round(secondsEach * fps)),
    text: '',
    bgImageSrc: url,
    bgFit: 'blur',
    bgDim: 0.1,
    camera: SLIDESHOW_MOVES[i % SLIDESHOW_MOVES.length],
    transition: i === 0 ? undefined : 'fade',
    transitionFrames: i === 0 ? undefined : Math.max(1, Math.round(fps / 4))
  }))
}
