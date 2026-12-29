# Development

How to run, build and test Kakaslides Editor. For using the app, see the [manual](manual.md).

## Run and build

```bash
npm install
npm run dev
```

Build an installer: `npm run build:win` (or `build:mac` / `build:linux`). The installer lands in `dist/`.
On Windows it is `Kakaslides-Editor-Setup-<version>.exe`: double-click it and it installs for the current
user, adds Start menu and desktop shortcuts, and starts the app. Uninstall it from Windows Settings → Apps;
your projects, settings and library are kept. Nothing else has to be installed first: the video encoder,
the speech engine and the Microsoft runtime it needs are all inside the installer. (To build the installer
yourself, the build computer needs the Microsoft Visual C++ Redistributable, x64.)
Check the built app before sharing it: `npm run smoke:packaged`.

If `build:win` stops at "Cannot create symbolic link … winCodeSign", Windows is refusing to unpack two Mac
files the build does not need. Either turn on Developer Mode (Settings → System → For developers) and build
again, or unpack the archive once without them, from `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign`:

```
<project>\node_modules\7zip-bin\win\x64\7za.exe x <number>.7z -owinCodeSign-2.6.0 -xr!darwin
```

The installer is not code-signed, so Windows SmartScreen warns on first run ("More info" → "Run anyway").

| Script | What it does |
| --- | --- |
| `npm run dev` | Run the editor with hot reload |
| `npm run typecheck` | Type-check main, preload and renderer |
| `npm test` | Unit tests (script parser, project validation, timeline, templates) |
| `npm run e2e` | Boots the real app, exports a test video through the UI, and checks the MP4 |
| `npm run e2e:captions` | Transcribes a test narration with Whisper, exports it with captions, and checks it |
| `npm run e2e:narration` | Makes and fits slides to a test narration through the UI, exports, and checks it |
| `npm run e2e:transparent` | Exports see-through slides as MOV, WebM, MP4 and PNG and checks the alpha channel |
| `npm run e2e:cards` | Builds a character card and a tier list through the UI (incl. drag-to-rank), saves, reloads and exports |
| `npm run e2e:batch` | Text effects, markers, J/K/L, multi-select, per-slide export, every sound effect, beats/BPM grid, and layers with keyframes, through the real UI |
| `npm run e2e:crashlog` | Causes an error, a broken screen and a dead window, and checks the error log (steps recorded, typed text never) and the way back |
| `npm run e2e:extras` | Chapter cards from a pasted list, the YouTube thumbnail slide and its 1280×720 JPG, and fixing captions from a script, through the real UI |
| `npm run e2e:panels` | Fills a 3-column slide through the Text tab, swaps panels, changes layout, and checks the store and the preview |
| `npm run e2e:queue` | Queues an MP4, a WebM of one slide and a GIF, edits the project, runs the queue and checks each file (incl. colours after the GPU conversion) |
| `npm run e2e:music` | Adds two songs through the UI, overlaps and crossfades them, trims, splits, saves and reopens, exports, and checks with FFmpeg which song is heard when (plus an older single-music project) |
| `npm run e2e:brand` | Saves a template and a look, fills in the brand kit with a logo, applies them, reloads, exports and imports the library file, and checks an exported MP4 for the logo and the brand colour |
| `npm run e2e:listen` | Records the sound the preview really plays (three test tones as music clips) and measures it with FFmpeg: no gap or click at a split, a smooth crossfade, clips that start and stop on time, playhead in sync with the sound |
| `npm run e2e:exportui` | The Export page and the export dialog: opens the page, exports, cancels and fails an export, and checks with real key presses and clicks that the editor is locked meanwhile; presets, a vertical cut of selected slides, size and time estimates; sound left out of the file; the music measured against the voice and the loudness of the file checked with FFmpeg |
| `npm run e2e:files` | Opens a project whose pictures and sounds moved, finds one by hand and the rest by folder, collects everything into the project folder, and opens a copy of that folder elsewhere |
| `npm run e2e:startup` | The start screen, recent projects, earlier versions kept at each save, the shortcut list, About and the update check (against a local test address), and the interface size |
| `npm run e2e:tempo` | Two songs at 120 and 150 BPM: the steady BPM grid measures each for itself and each keeps its own tempo |
| `npm run e2e:themes` | The three interface themes: the Theme row changes the colours at once, the choice is remembered, a reload and the next launch come up in it from the first frame, Dark is unchanged, and the preview is the same picture in each |
| `npm run e2e:effects` | The cultivation and everyday motion graphics, the ten fantasy transitions, the cultivation text animations, camera moves, looks and cards: each draws on the real preview, and a frame is the same picture when the playhead comes back to it |
| `npm run e2e:qol` | The timeline's small things, with real mouse and key input: the track headers stay level with their lanes and stay put when the timeline scrolls, the speaker beside Music silences it, dragging across empty timeline selects the slides under the band and Delete removes them as one undo step, the right-click menu, and the slide shortcuts; the empty Music and Voice rows, right-click menus on layers, music clips, markers and empty timeline, copy and paste of a layer and a music clip, double-click to type a slide's words, typing a number beside a slider, and the font tiles |
| `npm run smoke:packaged` | After `build:win` / `build:linux`: starts the packaged app, exports an MP4 from the Export page, transcribes a recording, and checks the result and the error log |
| `npm run e2e:hwfallback` | Pretends the graphics card's encoder breaks mid-export and checks the export is redone with the software encoder |
| `npm run chaos` | Uses the app at random for 10 minutes the way a careless user would, and reports anything that crashes, freezes or gets corrupted (see below) |
| `npm run build:sfx` | Rebuilds the built-in sound effects from the recordings in `scripts/sfx/source` (needs Python with numpy) |

## Chaos test

`npm run chaos` drives the real app with random real input: clicks, drags, trims, typing (including junk
text, emoji and other scripts), keyboard shortcuts, undo/redo spam, panel and window resizing, the
script editor, and imports of broken or odd files (corrupt images, an empty WAV, a 7000×7000 PNG,
backwards subtitles, half-written projects). System dialogs are answered automatically and
transcription is faked, so nothing is downloaded.

Typing comes in two kinds: real key presses, and whole strings committed at once the way
Japanese/Chinese input methods and emoji keyboards do. Each run uses its own browser profile.

After every action it checks that:
- nothing crashed, threw an error or froze;
- the project still makes sense (no slide shorter than a frame, playhead inside the video, no NaN,
  selection pointing at things that exist);
- the window isn't blank.

Every 60 actions it saves the project and opens it again, and the project must come back exactly
the same.

| Command | What it does |
| --- | --- |
| `npm run chaos -- --minutes 60` | Runs for an hour with new random seeds |
| `npm run chaos -- --seed 1234` | Runs one seed again to reproduce a failure |
| `npm run chaos -- --steps 800` | Uses longer runs (300 actions by default) |
| `npm run chaos -- --visible` | Shows the window (it stays off-screen otherwise) |

Each failure writes `<seed>.json` (what broke and every action taken, in order) and `<seed>.png` to
`%TEMP%\kakaslides-chaos`. On Windows it selects slide clips rather than dragging them: Windows'
drag-and-drop loop can only be ended by a real mouse, so dragging clips is covered by Linux runs.

## Walkthrough test (fresh eyes)

`scripts/walkthrough/walk.sh <session> '<action>' …` lets a tester who has never seen the code (a person
at a terminal, or an AI agent) use the real app with nothing but screenshots, mouse and keyboard: each
call replays the session, performs the new clicks, drags and typing, and saves a screenshot. File dialogs
are answered from a small folder of test files and reported in the output. `docs/user-testing-kit.md` is
the matching kit for sessions with real people (tasks, what to watch for, a short questionnaire).

Automated tests keep running when their window is covered by other windows, and `KAKA_TEST_QUIET=1`
keeps test windows off-screen (see `scripts/lib/test-env.cjs`).

`KAKA_NO_HW_ENCODE=1` skips the search for a graphics-card encoder, so every export uses the software
encoder (x264). Set it to compare the two encoders, or on a computer where the search itself misbehaves.
