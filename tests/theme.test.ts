import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import { THEMES, themeOf, themeWindowBg } from '../src/shared/theme'

const css = (name: string): string => fs.readFileSync(path.join(__dirname, '../src/renderer/src/assets', name), 'utf8')

/** The custom properties of one rule, e.g. ":root" or ":root[data-theme='light']" */
function vars(text: string, selector: string): Record<string, string> {
  const at = text.indexOf(`\n${selector} {`)
  assert.ok(at >= 0, `no rule for ${selector}`)
  const body = text.slice(at, text.indexOf('\n}', at))
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) out[m[1]] = m[2].trim()
  return out
}

const main = vars(css('main.css'), ':root')
const named = vars(css('themes.css'), ':root')
const themed = (id: string): Record<string, string> => ({ ...main, ...named, ...(id === 'dark' ? {} : vars(css('themes.css'), `:root[data-theme='${id}']`)) })

function luminance(hex: string): number {
  assert.match(hex, /^#[0-9a-f]{6}$/i, `${hex} is not a six-digit colour`)
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('an unknown or missing theme is the dark one', () => {
  assert.equal(themeOf('light'), 'light')
  assert.equal(themeOf('blue'), 'blue')
  for (const v of [undefined, null, '', 'Light', 'sepia', 3, {}]) assert.equal(themeOf(v), 'dark')
})

test('the window is created in the colour of the theme it is about to show', () => {
  for (const t of THEMES) assert.equal(themeWindowBg(t.id), themed(t.id)['--bg-0'], `${t.id}: windowBg in shared/theme.ts and --bg-0 in the stylesheet`)
})

test('Dark has the colours it had before themes existed', () => {
  // main.css as released in 2.13.5
  const before: Record<string, string> = {
    '--bg-0': '#161616', '--bg-1': '#1e1e1e', '--bg-2': '#262626', '--bg-3': '#2f2f2f', '--bg-4': '#3a3a3a',
    '--line': '#292929', '--line-2': '#383838', '--text': '#e8e8e8', '--text-2': '#a3a3a3', '--text-3': '#7c7c7c',
    '--accent': '#e8e8e8', '--accent-weak': 'rgba(255, 255, 255, 0.09)', '--now': '#e5322b',
    '--danger': '#ef7a72', '--danger-weak': 'rgba(239, 122, 114, 0.12)', '--warn': '#d8b26a', '--warn-weak': 'rgba(216, 178, 106, 0.12)'
  }
  for (const [k, v] of Object.entries(before)) assert.equal(main[k], v, k)
  // The colours that were written out in components, under the names they have now
  const written: Record<string, string> = {
    '--tint': '255, 255, 255', '--on-accent': '#161616', '--primary-hover': '#ffffff', '--focus-line': '#8c8c8c', '--check': '#d6d6d6',
    '--scroll': '#333', '--scroll-hover': '#474747', '--shadow-k': '1', '--scrim': 'rgba(8, 8, 8, 0.72)', '--drop-scrim': 'rgba(10, 10, 12, 0.78)',
    '--warn-bg': '#2a2619', '--warn-text': '#e6d3a6', '--danger-bg': '#2e1c1b', '--danger-text': '#f0b8b2',
    '--script-warn-bg': '#2a2416', '--script-warn-text': '#f1d39b',
    '--clip-music': '#232323', '--clip-music-on': '#333333', '--clip-layer': '#2c2c2c', '--clip-layer-on': '#3d3d3d', '--key': '#d8d8d8',
    '--wave-voice': 'rgba(225, 225, 225, 0.62)', '--wave-music': 'rgba(190, 190, 190, 0.36)', '--fade-shade': 'rgba(0, 0, 0, 0.45)',
    '--pill-bg': 'rgba(0, 0, 0, 0.62)', '--pill-text': '#e8e8e8',
    '--clip-ring': 'inset 0 0 0 2px var(--accent)', '--clip-ring-also': 'inset 0 0 0 2px rgba(255, 255, 255, 0.45)', '--on-slide': '#e8e8e8'
  }
  assert.deepEqual(named, written)
})

test('Light and Blue give every colour a theme can change', () => {
  // --shadow-k and --on-slide may be left as they are; everything else must be answered by each theme
  const must = [...Object.keys(named).filter((k) => k !== '--shadow-k' && k !== '--on-slide'), '--bg-0', '--bg-1', '--bg-2', '--bg-3', '--bg-4', '--line', '--line-2', '--text', '--text-2', '--text-3', '--accent', '--accent-weak', '--now', '--danger', '--danger-weak', '--warn', '--warn-weak']
  for (const id of ['light', 'blue']) {
    const own = vars(css('themes.css'), `:root[data-theme='${id}']`)
    for (const k of must) assert.ok(k in own, `${id} has no ${k}`)
    assert.equal(own['--on-slide'], undefined, `${id}: what is drawn over the slide stays the same in every theme`)
  }
})

test('Light and Blue: text can be read (WCAG AA) on every surface it sits on', () => {
  for (const id of ['light', 'blue']) {
    const t = themed(id)
    for (const bg of ['--bg-0', '--bg-1', '--bg-2', '--bg-3']) {
      for (const fg of ['--text', '--text-2', '--text-3']) assert.ok(contrast(t[fg], t[bg]) >= 4.5, `${id}: ${fg} on ${bg} is ${contrast(t[fg], t[bg]).toFixed(2)}`)
      for (const fg of ['--danger', '--warn']) assert.ok(contrast(t[fg], t[bg]) >= 4.5, `${id}: ${fg} on ${bg} is ${contrast(t[fg], t[bg]).toFixed(2)}`)
    }
    // a selected row in a list is the selection wash over a field: its small print must still be readable
    const wash = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(t['--accent-weak'])
    assert.ok(wash, `${id}: --accent-weak is an rgba colour`)
    const under = [1, 3, 5].map((i) => parseInt(t['--bg-2'].slice(i, i + 2), 16))
    const row = '#' + under.map((c, i) => Math.round(Number(wash[i + 1]) * Number(wash[4]) + c * (1 - Number(wash[4]))).toString(16).padStart(2, '0')).join('')
    for (const fg of ['--text', '--text-2', '--text-3']) assert.ok(contrast(t[fg], row) >= 4.5, `${id}: ${fg} on a selected row (${row}) is ${contrast(t[fg], row).toFixed(2)}`)
    // pressed and selected controls carry the main text colour
    assert.ok(contrast(t['--text'], t['--bg-4']) >= 4.5, `${id}: text on a selected control`)
    assert.ok(contrast(t['--on-accent'], t['--accent']) >= 4.5, `${id}: the bright button`)
    assert.ok(contrast(t['--on-accent'], t['--primary-hover']) >= 4.5, `${id}: the bright button under the mouse`)
    assert.ok(contrast(t['--accent-ink'], t['--accent']) >= 4.5, `${id}: the thumbnail tag`)
    assert.ok(contrast(t['--warn-text'], t['--warn-bg']) >= 4.5, `${id}: a warning message`)
    assert.ok(contrast(t['--danger-text'], t['--danger-bg']) >= 4.5, `${id}: an error message`)
    assert.ok(contrast(t['--script-warn-text'], t['--script-warn-bg']) >= 4.5, `${id}: script warnings`)
    // the playhead is a mark, not text: 3 to 1 against the lanes and the ruler it crosses
    for (const bg of ['--bg-0', '--bg-1']) assert.ok(contrast(t['--now'], t[bg]) >= 3, `${id}: the playhead on ${bg} is ${contrast(t['--now'], t[bg]).toFixed(2)}`)
  }
})
