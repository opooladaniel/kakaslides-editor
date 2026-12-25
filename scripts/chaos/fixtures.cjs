/*
 * Test files for the chaos test: good ones, odd ones and broken ones. Made once with the app's own
 * ffmpeg (no other tools needed) and reused.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { execFileSync } = require('child_process')

function makeFixtures(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const ffmpeg = require('ffmpeg-static')
  const ff = (name, args) => {
    const out = path.join(dir, name)
    if (fs.existsSync(out)) return
    try {
      execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args, out], { stdio: 'pipe' })
    } catch (e) {
      console.log(`fixture ${name} not made: ${e.message.split('\n')[0]}`)
    }
  }
  const raw = (name, data) => {
    const out = path.join(dir, name)
    if (!fs.existsSync(out)) fs.writeFileSync(out, data)
  }
  // good
  ff('ok-red.png', ['-f', 'lavfi', '-i', 'color=c=0xC8282A:s=640x360', '-frames:v', '1'])
  ff('ok-portrait.jpg', ['-f', 'lavfi', '-i', 'testsrc=s=1080x1920', '-frames:v', '1', '-q:v', '6'])
  ff('ok-transparent.png', ['-f', 'lavfi', '-i', 'color=c=black@0.0:s=400x400,format=rgba', '-frames:v', '1'])
  ff('ok-tone.mp3', ['-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', '-b:a', '64k'])
  ff('ok-blip.wav', ['-f', 'lavfi', '-i', 'sine=frequency=500:duration=0.05'])
  ff('ok-clip.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast'])
  raw('ok.srt', '1\n00:00:00,500 --> 00:00:02,000\nHello 🌸 world\n\n2\n00:00:02,100 --> 00:00:04,000\n漢字 and émoji 👹\n\n')
  // odd
  ff('huge-7000.png', ['-f', 'lavfi', '-i', 'color=c=0x101010:s=7000x7000', '-frames:v', '1'])
  ff('tiny-1px.png', ['-f', 'lavfi', '-i', 'color=c=white:s=16x16', '-vf', 'scale=1:1', '-frames:v', '1'])
  ff('banner-100to1.webp', ['-f', 'lavfi', '-i', 'color=c=0x0078FF:s=4000x40', '-frames:v', '1'])
  raw('weird.vtt', 'WEBVTT\n\n00:00.000 --> 99:59:59.999\n' + 'x'.repeat(5000) + '\n')
  raw('huge-line.srt', '1\n00:00:00,000 --> 00:00:03,000\n' + '長い'.repeat(3000) + '\n')
  raw('weird-project.kaka.json', JSON.stringify({ version: 2, fps: 30, slides: [{ id: 'x', preset: 'black', durationFrames: 0, text: null }, { preset: 'nope' }, {}], layers: [{ kind: 'motion', fx: 'void', start: -5, duration: 1e12 }], markers: [{ frame: 'a' }], captions: 'nope' }))
  // broken
  raw('corrupt.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(3000)]))
  raw('empty.jpg', '')
  raw('text-renamed.png', 'this is not an image')
  raw('corrupt.mp3', Buffer.concat([Buffer.from('ID3'), crypto.randomBytes(5000)]))
  raw('empty.wav', '')
  raw('garbage.srt', '1\nnot a time --> also not\nhello\n\n2\n00:00:99,999 --> 00:00:01,000\nbackwards\n\n')
  raw('broken-project.kaka.json', '{"version": 2, "slides": [')
  const clip = path.join(dir, 'ok-clip.mp4')
  if (fs.existsSync(clip) && !fs.existsSync(path.join(dir, 'truncated.mp4'))) fs.writeFileSync(path.join(dir, 'truncated.mp4'), fs.readFileSync(clip).subarray(0, 3000))
  return fs.readdirSync(dir).map((f) => path.join(dir, f))
}

module.exports = { makeFixtures }
