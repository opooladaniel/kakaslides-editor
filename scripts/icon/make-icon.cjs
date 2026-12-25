/*
 * Builds the app icon from the bundled Shippori Mincho font.
 *
 *   npm run build:icon
 *
 * Writes build/icon.png (1024, electron-builder), build/icon.ico (16–256, Windows),
 * resources/icon.png (512, the window and taskbar icon) and src/renderer/public/favicon.png.
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { app, BrowserWindow } = require('electron')

const ROOT = path.join(__dirname, '..', '..')
const FONTS = path.join(ROOT, 'node_modules/@fontsource/shippori-mincho/files')

/** ICO file with PNG-compressed entries (supported by every Windows since Vista) */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngs.length, 4)
  let offset = header.length
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + i * 16
    header.writeUInt8(size >= 256 ? 0 : size, e)
    header.writeUInt8(size >= 256 ? 0 : size, e + 1)
    header.writeUInt8(0, e + 2)
    header.writeUInt8(0, e + 3)
    header.writeUInt16LE(1, e + 4)
    header.writeUInt16LE(32, e + 6)
    header.writeUInt32LE(data.length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...pngs.map((p) => p.data)])
}

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kaka-icon-'))
  const url = (f) => 'file://' + path.join(FONTS, f).replace(/\\/g, '/')
  fs.writeFileSync(
    path.join(tmp, 'icon.html'),
    `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:SM;font-weight:700;src:url("${url('shippori-mincho-japanese-700-normal.woff2')}") format("woff2")}
</style><span style="font-family:SM;font-weight:700">カ</span>`
  )
  const win = new BrowserWindow({ show: false, width: 300, height: 200, webPreferences: { offscreen: true } })
  await win.loadFile(path.join(tmp, 'icon.html'))
  const res = await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, 'draw.js'), 'utf8'), true)
  const png = (s) => Buffer.from(res['icon-' + s].split(',')[1], 'base64')

  for (const d of ['build', 'resources', 'src/renderer/public']) fs.mkdirSync(path.join(ROOT, d), { recursive: true })
  fs.writeFileSync(path.join(ROOT, 'build/icon.png'), png(1024))
  fs.writeFileSync(path.join(ROOT, 'build/icon.ico'), ico([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, data: png(size) }))))
  fs.writeFileSync(path.join(ROOT, 'resources/icon.png'), png(512))
  fs.writeFileSync(path.join(ROOT, 'src/renderer/public/favicon.png'), png(32))
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log('icon: build/icon.png, build/icon.ico, resources/icon.png, src/renderer/public/favicon.png')
  app.exit(0)
})
