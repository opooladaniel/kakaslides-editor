import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withoutFiles, withoutHome } from '../src/shared/logScrub'

test('a clicked label never carries a file path or a file name into the error log', () => {
  const cases: [string, string][] = [
    ['C:\\Users\\Sam Lee\\Videos\\Ch 12\\story.kaka.json', '(a file path)'],
    ['Open D:/clips/intro take 2.mp4', 'Open (a file path)'],
    ['\\\\nas\\share\\logo.png', '(a file path)'],
    ['/home/sam/videos/story.kaka.json', '(a file path)'],
    ['~/Music/song.mp3', '(a file path)'],
    ['Find logo.png', 'Find (a file)'],
    ['voice-final.WAV was in Recordings', '(a file) was in Recordings'],
    ['Export', 'Export'],
    ['Slide 3 of 12', 'Slide 3 of 12'],
    ['9:16', '9:16'],
    ['Add / remove', 'Add / remove'],
    ['v2.13.4', 'v2.13.4']
  ]
  for (const [label, want] of cases) assert.equal(withoutFiles(label), want, label)
})

test('the home folder, and the account name in it, is written as ~ everywhere in a log line', () => {
  const home = 'C:\\Users\\Sam Lee'
  const entry = { message: "ENOENT: no such file or directory, open 'C:\\Users\\Sam Lee\\Videos\\a.png'", stack: 'at file:///C:/Users/Sam%20Lee/AppData/x.js:1\n    at c:\\users\\sam lee\\AppData\\Local\\Programs\\app\\out\\main.js:9:2', where: 'C:/Users/Sam Lee/x' }
  const line = withoutHome(JSON.stringify(entry), home)
  assert.ok(!/sam(?: |%20)lee/i.test(line), line)
  assert.match(line, /open '~\\\\Videos\\\\a\.png'/)
  assert.doesNotThrow(() => JSON.parse(line))
  assert.equal(withoutHome('/home/sam/x.png and /home/sam', '/home/sam/'), '~/x.png and ~')
  assert.equal(withoutHome('/a/b', '/'), '/a/b') // a home folder too short to be a name is left alone
})
