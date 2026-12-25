// Draws the app icon in the renderer (run by make-icon.cjs). Black rounded square, the app's
// Shippori Mincho カ, and the red playhead, the one red element of the interface. Sizes of 32 px and
// below drop the playhead and fill the square with the glyph so it stays readable.
(async () => {
  await document.fonts.load('700 100px SM', 'カ'); await document.fonts.ready
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath() }
  function icon(S, { small }) {
    const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d')
    const pad = small ? 0 : 0.06, rad = small ? 0.18 : 0.2
    const p = S * pad, w = S - 2 * p
    rr(c, p, p, w, w, w * rad); c.fillStyle = '#111111'; c.fill()
    c.save(); rr(c, p, p, w, w, w * rad); c.clip()
    const size = small ? 0.86 : 0.54, dx = small ? 0 : -0.085
    c.fillStyle = '#f4f4f4'; c.font = `700 ${size * S}px SM`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'
    const m = c.measureText('カ'); const gh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
    const lx = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2 // centre the ink, not the advance box
    c.fillText('カ', S / 2 + lx + dx * S, S / 2 + gh / 2 - m.actualBoundingBoxDescent + (small ? 0.01 : 0.005) * S)
    if (!small) {
      // playhead: thin bar with a head, clear of the rounded corner
      const bx = 0.74 * S, top = p + S * 0.1, bot = p + w - S * 0.1, hw = S * 0.062
      c.fillStyle = '#e5322b'
      c.fillRect(bx - S * 0.016, top, S * 0.032, bot - top)
      c.beginPath(); c.moveTo(bx - hw, top); c.lineTo(bx + hw, top); c.lineTo(bx + hw, top + S * 0.045); c.lineTo(bx, top + S * 0.1); c.lineTo(bx - hw, top + S * 0.045); c.closePath(); c.fill()
    }
    c.restore()
    return cv
  }
  const out = {}
  for (const s of [1024, 512, 256, 128, 64, 48]) out['icon-' + s] = icon(s, { small: false }).toDataURL('image/png')
  for (const s of [32, 24, 16]) out['icon-' + s] = icon(s, { small: true }).toDataURL('image/png')
  return out
})()
