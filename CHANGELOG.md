# Changelog

## Unreleased

- **Six sounds for cultivation stories**: gong, temple bell (a struck singing bowl), sword unsheathe,
  thunder, wind chimes and a string pluck. Real CC0 recordings by Joseph Sardin (BigSoundBank.com), as
  the other built-in sounds are; see `scripts/sfx/CREDITS.md`. This finishes the cultivation pack.
- **Timeline, more of the small things.** The Music and Voice rows are always there; an empty one says
  what to drop on it, and a recording dropped on the empty Voice row becomes the voiceover. The speaker
  beside Music or Voice now switches the lane off for exports too, is saved with the project, and the
  Export page shows a lane that is off with a button to switch it back on. Right-click works everywhere
  on the timeline: layers, music clips, markers and empty timeline each have a menu. `Ctrl+C`, `Ctrl+X`,
  `Ctrl+V` and `Ctrl+D` work on the selected layer or music clip (a pasted one starts at the playhead).
  Double-click a slide to type its words.
- **Panels.** Click the number beside any slider to type an exact value (`↑`/`↓` step it, `Esc` leaves it
  alone). Fonts are tiles, each in its own face. Ornament, text jitter and vignette strength are choices
  side by side instead of drop-downs.
- Changed: a lane switched off with its speaker used to affect the preview only. It now also leaves the
  lane out of exported videos.
- **Cultivation pack, part two.** Ten more motion graphics in the Cultivation group: sword-qi crescents,
  golden core, talisman flurry, lotus bloom, ink splash, spirit dragon, rising spirit qi, domain (drains
  the colour outside a circle), sect emblem and a paper map with a route that inks itself from place to
  place. Four transitions: qi shockwave, scroll unroll, mirror shatter, petal storm. Five text animations:
  brush on, seal stamp, burn in, jade shimmer, qi pulse. Two camera moves: impact zoom and heavenly descent.
  Three looks on the Look tab: ink wash, scroll border, and gold leaf for *starred* words. Five cards under
  Templates: technique, breakthrough, versus, sect emblem, map with a route.
- A template can now bring a motion graphic with it; the slide and the graphic are one undo step.
- **The Motion & sound tab shows its choices instead of hiding them in drop-downs.** Transitions, text
  animations, camera moves and sounds are tiles. A transition tile shows a small picture drawn by the same
  code that draws it in the video, and plays when you point at it. Choosing a sound plays it. Each group
  has a Reset in its header while something is chosen.
- **Cultivation pack, part one.** Five motion graphics in a new **Cultivation** group (Add → Motion
  graphics): heavenly tribulation, breakthrough beam, formation array, flying swords and qi aura. Six
  transitions: sword slash, ink bleed, lightning strike, mist, formation circle and talisman burn
  (`tr:slash`, `ink`, `lightning`, `mist`, `formation`, `burn` in a script).
- **Everyday** motion graphics for quiet scenes: falling petals, falling leaves, rain, snow, fireflies,
  sky lanterns, steam and sunbeams.
- **Themes.** File menu → Theme: **Dark** (as before, and still the default), **Light** (neutral greys,
  near-black for selection) and **Rose** (off-white panels around a lavender stage, with violet for whatever is switched on). A theme colours the app around
  your slides only: the preview, the thumbnails and exported videos are the same in all three. The choice is
  remembered on this computer and the window opens in it from its first frame.
- Every interface colour that was written out in a component (waveforms, timeline clips, shadows, notices,
  hairlines) now comes from a named value in `assets/themes.css`, with the value it had, so Dark is unchanged.
- New checks: `npm run e2e:themes`, and unit tests that every piece of text in Light and Rose meets the
  WCAG AA contrast of 4.5 to 1 on the surfaces it sits on.
- **348 lines of dead code deleted** (unused icons, styles and helpers, two IPC handlers nothing called, a
  scratch script, guards that could not fire). Nothing behaves differently.
- **Timeline, the small things.** Each lane has its name at the left edge (Layers, Slides, Music, Voice,
  Captions): click a name to open its panel, and the speaker beside Music or Voice silences it while you
  edit (exports are not affected). Drag across an empty part of the Layers row to select every slide under
  the band, then Delete removes them in one undo step. Right-click a slide for a menu.
- **More shortcuts:** `↑`/`↓` previous or next slide (`Shift` grows the selection), `Shift+Home`/`End`
  select to the first or last slide, `Ctrl+C`/`X`/`V` copy, cut and paste slides, `Q`/`W` trim the slide to
  the playhead, `Ctrl+B` splits like `S`, `=`/`-`/`0` zoom the timeline, `N` toggles the beat magnet. Every
  timeline button's tooltip names its key. Double-click a slider to put it back to its usual value.

## 2.13.5: fifteen fixes, and faster MP4 exports

Fixed, each with a test that fails without the fix:

- **Music under the voice in exports.** With "duck music" on, the exported video played the music at full
  volume under the narration after any pause of about 0.5 to 0.7 s; the preview was right.
- **Character cards in exports** froze before their stat bars had finished, showing short bars and lower
  numbers than typed.
- **Word-by-word captions** were drawn many times too large when a caption started before its first word
  (after fixing captions from a script, or with imported subtitles).
- **A one-channel voiceover or song** came out 3 dB quieter in an export of three minutes or less than in
  a longer one. On Windows a one-channel WAV was also measured 3 dB low.
- **The thumbnail slide's look**, copied to slides made from narration, chapter cards or a saved look, made
  those slides thumbnails too, which left them out of the video.
- **Settings.** A settings file that could not be read or was damaged was overwritten at the next change,
  losing recent projects and your own export presets. A damaged file is now kept under another name.
- **Collect files** said the project was saved when the save had failed.
- **Script mode** dropped the file of every slide's own sound when an edit was applied.
- **Frame rate.** Changing it with "keep timing" left layers and markers on their old frame numbers.
- **Tier lists.** With an item selected, Ctrl+S moved it to tier S instead of saving.
- **Selecting several slides** kept a selected layer selected, so Delete removed the layer.
- **Chapter cards.** Titles such as "Child of Light" or "Epic Battle" were read as numbered chapters.
- **Captions.** Cancel did nothing while the speech model was downloading.
- **Error log.** It could record file paths, including your account name, from the buttons you clicked.
  Tooltips are no longer recorded, file paths in a label are left out, and your home folder is written
  as `~` in every entry.

Faster:

- **MP4 exports no longer encode a picture again while it stands still.** Measured on a computer with an
  NVIDIA graphics card, 1080p, two minutes: still cards 8.6 s before, 2.0 s now; cards with entrance
  animations and sounds 12.1 s before, 6.3 s now; with word-by-word captions and a voiceover about the same
  as before (13.7 s, 11.3 s); camera moves unchanged. On a computer without a graphics card the same
  exports went from about a minute to 6 s (still cards) and 28 s (captions). When most of a video stands
  still, this takes over from the graphics-card encoder; otherwise that encoder is used as before. The
  files were checked in Windows' and Apple's own decoders, on a graphics card, and on YouTube.

## 2.13.4: faster

Measured on a small computer with two processor cores and no graphics card; a faster computer gains less
in seconds, about the same in proportion.

- **MOV exports** encode each picture once, however long it stays on screen. Twenty seconds of still cards:
  62 s before, under 1 s now; with entrance animations and sounds, 62 s before, 8 s now. The file holds
  exactly the same data as before. Camera moves and grain change every frame and gain nothing.
- **Video backgrounds export about seven times faster** (five seconds of a 1080p clip: 74 s before, 10 s
  now). The clip is read once, in order, instead of being searched for every frame. This also fixes a
  stutter: about a third of the frames of a 30 fps clip in a 30 fps project used to be one frame late.
- **The Export page answers sooner on long videos.** The "music under your voice" line took 30 s to show
  on a one-hour project and takes 2 s now, with a quarter of the memory.
- **The timeline keeps up with very large projects.** With 3,000 slides, preview playback ran at 15 to 20
  frames a second and now runs at the full 30; typing and moving the playhead respond several times sooner.
  Opening a project with hundreds of large pictures no longer keeps the window busy for half a minute.
- **Long voiceovers and songs no longer freeze the window** while their waveform is made, and need about
  1.3 GB less memory for an hour of sound.
- **A dropped speech-model download continues where it stopped** instead of starting again, so the first
  transcription also finishes on a connection that keeps dropping.

## 2.13.3: nothing else to install

- **Captions work on a computer that has never had developer tools on it.** The speech-to-text engine
  needs Microsoft's Visual C++ runtime; the installer now carries it, so it no longer matters whether the
  computer already had it. (Before, making captions could fail on such a computer; everything else worked.)

## 2.13.2: installer and icon

- **Windows installer**: `Kakaslides-Editor-Setup-<version>.exe`. Double-click it: it installs for the
  current user without an administrator prompt, adds Start menu and desktop shortcuts, and starts the app.
  Uninstalling keeps your projects, settings and library.
- **The app's own icon everywhere**: the window, the taskbar button, the shortcuts and the installer. The
  window icon no longer falls back to the Electron logo when the app is started by a test script, and a
  pinned shortcut and the running app are one taskbar button.

## 2.13.1: nebula

- **Nebula** motion effect (Add → Motion → Space): clouds of coloured gas drifting over a starfield.
  The two colours set the cloud, Amount sets how much of the frame it fills, and Seed gives a
  different cloud. It covers the whole frame, so it works as a moving backdrop under text.

## 2.13.0: everything from the review

Around the project:

- **Start screen**: recent projects, a new project (blank or from a template), or the sample. Can be
  switched off; File → Start screen brings it back.
- **Earlier versions.** Each time you save over a project, the version before is put aside (at most one
  every five minutes, the newest twenty kept). File → Open an earlier version… opens one in place of the
  project; nothing on disk changes until you save.
- **Missing files.** A project whose pictures or sounds moved now offers **Find them…**: find each one, or
  choose the folder they are in now and they are matched by name, sub-folders included.
- **Collect files into the project folder**: copies everything the project uses into a `media` folder
  next to it and saves, so the folder can be moved or handed over as one piece.
- **Keyboard shortcuts in the app** (File menu, the start screen, `?` or `F1`).
- **About** with the version, and a **check for a newer version** for builds that are given an address
  to check (see the README). Nothing is contacted otherwise.
- **Interface size**: 100, 115 or 130% (File menu), remembered.

Export:

- **Presets** (YouTube 1080p, YouTube 4K, Shorts 9:16, Draft, Best quality, Transparent overlay, and your
  own), and the last settings are remembered between launches.
- **A vertical cut from part of the video**: Shape → Vertical 9:16 with Range → Selected slides
  (Shift-click a stretch of slides first). The slides are laid out again for the tall shape; the project
  is not changed. The page warns when a Short would be over 3 minutes.
- **Up to how big and about how long**, before you start.
- **Loudness.** The Export page measures the music against your voice and warns when it is less than
  17 dB under it, with one button that sets it 20 dB under. **Set from the voiceover** in the Music panel
  does the same. **Even out the loudness for YouTube** brings the whole mix to −14 LUFS (checked against
  FFmpeg's own meter).
- **Safer files.** An export is built next to its destination and moved into place, so a big one needs
  its size once and not on the system drive. Free space is checked first; a full disk says so.

Smaller:

- Each song keeps **its own tempo** for the steady BPM grid (two songs rarely share a speed).
- **Shrink to fit** is a checkbox on every text layer.
- An exported **library file carries its pictures inside**, and unpacks them on another computer.
- **Keyboard on the timeline**: Alt+←/→ moves the selected slide, Alt+Shift+←/→ trims it by a frame
  (ten with Ctrl/Cmd); the slide strip is one Tab stop and each slide says what it is to a screen reader.

Not done: code signing (needs a certificate) and faster GPU read-back for exports (needs measuring on a
graphics card; left on the list).

## 2.12.0: an Export page, and the editor locks while it renders

- **Export is a page now, not a small menu.** The Export button (or Ctrl/Cmd+E) opens a full-window page:
  the frame under the playhead as the export will draw it, what will be written (range, length, size,
  frame rate), and the settings in groups: Video file, Sound in the file, Queue, Pictures. Esc or
  "Back to editor" returns.
- **While a video exports, nothing else can be done.** A dialog stays in front with the percentage, the
  time so far, an estimate of the time left and the frame count. The editor behind it takes no clicks,
  no typing and no shortcuts. "Cancel export" asks before stopping. When the export ends the dialog
  stays up with where the file went ("Show in folder") until you close it; a failure says why.
- **Progress on the taskbar button**, so an export can be watched from another program, and the button
  flashes when it ends in the background. Closing the window during an export asks first.
- **Sound in the file.** Untick Voiceover, Music or Sound effects on the Export page for a version without
  it (the same video with no music, a voice-only cut…). The project is not changed, and the page says
  "No music" next to what will be written, so a quiet export is never a surprise.
- **Small windows.** The bar under the preview no longer overlaps its own buttons when the window is at
  its smallest (it drops the slide number, then the video's length, then Loop). The window can be as low
  as 600 pixels, so it fits a 1366×768 laptop at 125% scaling.

## 2.11.0: faster exports, a queue, and the rest of the list

### Faster exports (on any computer)

Measured on a 12-minute project at 1080p (RTX 4080 Super PC):

| | Before (2.10.1) | Now, software encoder | Now, graphics card |
| --- | --- | --- | --- |
| A 60-second stretch | 59 s | 16 s | 14 s |
| The whole 12 min 22 s video | about 12 min (estimated from the stretch above) | 3 min 30 s | 3 min 7 s |

Most of the gain does not need a graphics card for encoding:

- **Frames are converted to the video's colour format on the graphics chip** (a small WebGL shader, same
  BT.709 maths FFmpeg used), so 2.7× less data leaves the window. Works wherever WebGL 2 does; otherwise
  frames go as before.
- **Frames travel over a direct channel**, a few at a time, instead of one blocking call each. The old way
  spent more time copying each frame than drawing it.
- **The audio is mixed while the frames are drawn** and added at the end without re-encoding the picture. A
  short range decodes only its part of a long voiceover (FFmpeg does it), and decoded audio is kept for a
  minute and a half, so "each slide as its own file" no longer decodes the whole narration per slide.
- **Hardware encoding, when it works on that computer.** At start-up the app tries a tiny test encode with
  NVIDIA NVENC, AMD AMF and Intel Quick Sync (Apple VideoToolbox on a Mac) and offers the first that works
  under **Export → Encoder**. Otherwise it uses the software encoder (x264), which works everywhere. If a
  hardware encoder fails part-way, the export is redone with x264 to the same file. Archive quality always
  uses x264.
- The computer is kept awake while an export runs.

### Export queue

**Export → Add to queue…** asks where the file goes and keeps a copy of the project as it is at that moment.
Queue several (MP4 and GIF, one slide, another size), then **Run queue**; they export one after another
while you keep editing. Failed items stay listed with the reason; cancelling leaves the rest waiting.

### More than one music track

A 12-minute video needed three songs, which had to be joined outside the app. Music is now a lane of
clips on the timeline instead of one file.

- **Add music takes several songs at once** and puts them one after another (from the start of the video; later songs go at the playhead or after
  the last clip). Dropping audio files on the window does the same. A file
  that can't be read is named straight away, with what to do about it, instead of failing at export.
- **Music lane.** Every clip shows its waveform, file name, beats and fades. Drag a clip to move it (same
  snapping as layers: slide cuts, markers, the playhead, plus the other clips' edges; Shift = free). Drag an
  edge to trim; it stops at the start or end of the song. Click selects, Delete removes, **Split at
  playhead** (or `S` with a clip selected) cuts it in two. Overlapping clips get their own rows.
- **Crossfade.** Overlap two clips and press **Crossfade**: the earlier one fades out and the later one fades
  in over exactly the overlap (equal-power fades, so the loudness stays steady).
- **Per-clip settings** in the Music panel: clip volume, fade in, fade out, offset into the song. The
  panel's **Volume** is the overall music volume and **Fade out at the end of the video** works as before.
  **Replace file…** swaps a clip's song, or finds a file that was moved, and keeps its place and settings.
- **Preview** plays the right clips at the right offsets and volumes, including overlaps and fades, when
  playing, scrubbing, shuttling with J/K/L and looping. The preview now also plays the end-of-video fade.
- **Export** mixes all clips sample-accurately. Range exports (selected slide, from playhead, each slide)
  decode only the part of each song they need, and a clip outside the range is not read at all. Voice
  ducking applies to all the music.
- **Beats, the BPM grid and snap to beats** work per clip: each clip puts the beats of its part of the
  song where it sits on the timeline. "Detect" and "Put a beat on the playhead" use the clip under the
  playhead.
- **Older projects** (one music file with a skip) open as one clip from frame 0 that sounds exactly as
  before. The project format is now version 3 (`musicClips`, files saved relative to the project).
- Changing the frame rate keeps every clip as long in seconds.
- New: `npm run e2e:music`, unit tests in `tests/music.test.ts`, and the chaos test now adds, drags and
  trims music clips and checks they stay valid and survive save + reopen.

### Simpler panels (split layouts)

- **Layout** is now the first thing on the Text tab, with plain names (2 columns, 3 rows, Wall of text…).
- A split slide lists **every panel in one place**, named by where it sits (Left / Middle / Right, Top /
  Middle / Bottom), each with its text and a small line above and below. Before, the first panel was the
  slide's main text and the others were in a closed "Layout" section further down.
- Arrows swap a panel with its neighbour. Going from 3 panels to 2 keeps the third for when you switch back.
- Project files may list all panels under `blocks` (first to last); it is read into the stored form.

### Your own templates, saved looks and a brand kit

Set up your channel's style once and reuse it in every project.

- **Your own templates.** Select one or more slides and choose **Save as a template…** (in Add → Templates,
  on the slide's Look tab, or with several slides selected). They show up under **Your templates** at the
  top of the Templates menu with a small preview, and insert like the ready-made ones: after the selected
  slide, with new ids, as one undo step, adapted to the project's frame rate. Rename with the pencil;
  the bin asks before deleting.
- **Saved looks.** **Save this look…** keeps a slide's colours, fonts, sizes, position, effects and
  background treatment, without its words, length, sound or transition. Click a saved look to put it on
  the selected slide or slides in one undo step.
- **Brand kit.** A new **Brand** item on the tool rail: channel name, background / text / accent colours,
  title and small-text fonts, and a corner logo (corner, size, opacity), with a live preview.
  **Apply to all slides** or **to the selected slide** puts the colours and fonts on (and says how many
  slides changed). **Add logo** puts the logo over the whole video as an image layer; pressing it again
  updates that layer instead of adding another, and it keeps covering the video as slides are added or
  removed. **Use my brand for new slides** makes new blank slides start with your colours and fonts.
- **Kept for every project.** Templates, looks and the brand kit are stored in one file in the app's data
  folder, not in a project. Projects stay self-contained: applying a look or the brand copies plain
  values into the project.
- **Share them.** **Export…** writes everything to one `.kakalib` file; **Import…** merges such a file
  into yours. Importing the same file twice adds nothing, a taken name becomes "Name (2)", and a different
  brand kit is offered rather than replacing yours.
- **Safe with bad files.** A damaged library file never stops the app: it starts empty and the file is
  kept aside. Imported files are checked like project files (no web addresses, bad values dropped). If a
  picture a template or the logo needs is missing, the app says which file and keeps working.

For developers: `npm run e2e:brand` covers all of this through the real UI (77 checks), and
`tests/library.test.ts` covers the file format, merging, looks and brand rules. Automated tests keep the
library in a temp folder (`KAKA_LIBRARY_DIR`), never in the real data folder.

### Chapter cards from a list

**Add → Web-novel cards → Chapter cards from a list…**: paste chapter titles (or rows from a spreadsheet,
or open a .txt / .csv) and get one card per chapter, numbered as written or 1, 2, 3…, in the built-in
chapter look or the look of the selected slide.

### YouTube thumbnail

- **Add → YouTube thumbnail**: a slide at the end of the timeline with big outlined text, left out of the
  exported video. It stays last, and its layers move with it.
- **Image layers have an Outline and a Shadow.** The outline follows a cut-out's see-through edge, like a
  sticker.
- **Export → Save YouTube thumbnail (1280×720)**: a JPG under 2 MB.

### Fix captions from your script

**Captions → Fix names and spellings from your script**: paste the script the voice read; the captions keep
their lines and timings and take the script's spelling and punctuation. It shows what will change first,
never drops what was said, never adds what wasn't, and refuses a script for a different recording.

### Electron 45

The app now runs on Electron 45.8.2 (was 33, long out of support). The rare crash while typing that the
chaos test hit about once in ten runs on Electron 33 has not appeared since.

### From the first-time-user walkthrough

A tester who had never seen the app did four tasks using only screenshots, mouse and keyboard
(`scripts/walkthrough/`). Fixed from that run:

- **A voiceover longer than the video is no longer cut off silently.** Adding one says so and offers **Make
  the last slide longer**; the Export menu warns too, with the same button.
- **Scene asks for its picture straight away** instead of adding an empty slide and leaving you to find
  Look → Background layer.
- **Thumbnail text shrinks to fit** instead of running off the picture, and the character goes under the
  text, not over it.
- **The first song starts with the video**, not at the playhead.
- **Messages float over the top of the window** instead of pushing every button down as they appear.
- The player shows the video's length without the thumbnail slide (`0:04.27 + thumbnail`), and the timeline
  marks where the video ends when the music or voice runs longer.
- The Voice panel's hint now points to the Captions panel with a button; the two music volume sliders are
  called **All music** and **This clip**; "Fix names and spellings" says when the other changed captions
  only get capitals and punctuation; the caption list header no longer cuts off its text.

### When something goes wrong

- **Error log.** Errors and the last steps before them (button names and shortcuts, never typed text) go to
  a file on your computer; **File menu → Show the error log**. Native crashes keep a dump locally.
- **No more empty window.** If drawing the editor fails, a screen explains and **Reload the editor** brings
  it back; if the window process dies, a dialog reopens it. Autosave then offers to restore the work.
- A slide with a colour set the app doesn't know (a hand-edited file) is drawn as black instead of
  breaking the editor.

### Installer and last checks

- **The Windows installer builds on Electron 45 and is half the size**: 194 MB instead of 357 MB, 564 MB
  installed instead of 1 GB. It no longer carries the font packages (the fonts are already in the app), the
  browser copy of the speech engine, or the speech engine for Mac and Linux.
- **`npm run smoke:packaged`** starts the built app and checks that it exports and transcribes.
- **`npm run e2e:listen`** records what the music preview really plays and measures it: music starts within
  0.1 s of Play, no gap or click where a song is split, the crossfade is smooth, clips start and stop on
  time, and the playhead stays within 0.05 s of the sound.
- Click the empty scene on the preview to pick its picture. The thumbnail slide's block on the timeline
  shows its layers. File dialogs say what they are for (scene picture, character image, logo).

## 2.10.1: found by the chaos test

A new chaos test (`npm run chaos`) uses the app at random, like a careless user, and checks after every
action that nothing crashed, froze or got corrupted. It found these, now fixed:

- **Clearing a number box applied it at once.** Clearing the duration box to type a new number set the
  slide (or every selected slide) to 1 frame. The same happened in 10 other number boxes, and the layer
  Length box could trim a layer to 1 frame and lose its keyframes. Number boxes now keep what you type as a
  draft, apply only valid numbers, and show the real value again when you leave them (Esc also restores it).
- **The playhead could sit past the end** of the video after a trim, delete or undo made it shorter.
- **Slides could be longer than the 20-minute limit** (for example `[RED | 999999s]` in the script),
  and saving then silently cut them. The script now warns and uses the limit, and every edit keeps to it.
- **Saving and reopening on Windows changed file paths** (`C:\a\b` came back as `C:/a/b`, and the
  other way round). Paths now have one spelling, so a saved project reopens exactly as it was.
- **Very long captions were cut only when the project was reopened.** Imports and edits now use the same
  limits as loading.
- **A layer added at the very end of the video** could keep a fade longer than itself.
- **An empty "unranked" row in a tier list** disappeared on reopen.
- **Copy chapters failed with an error when the window wasn't focused.** It now copies through the system
  clipboard, which always works, and says "Copy failed" if it ever can't.

Was still open at the time: a rare crash inside Chromium (Electron 33.4.11) while text is being entered,
about 1 in 10 runs of 200 actions on Windows, always at the same place (`electron.exe+0x3d9eeb`). It has
not appeared since the move to Electron 45 in 2.11.0.

## 2.10.0: motion graphics

- **Resize every panel.** Drag the edge between the drawer and the preview, between the preview and the inspector,
  or the top edge of the timeline. The slide strip grows with the timeline, so thumbnails get bigger. Sizes are
  remembered; double-click an edge to put it back.
- **A calmer Add drawer.** The four slide types are one row of tiles. Motion graphics, Web-novel cards and
  Templates are each one row that opens a menu beside the drawer, so the drawer fits on screen without scrolling.

- **Motion graphics** (Add → Motion graphics): 27 animated layers drawn in code, in five groups:
  - Particles: embers, flames, falling ash.
  - Energy: orbs, pulled into orbit (with orbit rings), spark burst, shockwave rings, speed lines, burnt paths, distortion halo, pocket of space, aura bubble, energy tendrils, eye glint.
  - Space: starfield, stars blink out, planets destroyed.
  - Destruction: cracks, void, sky of blades, prison bars, floating shards, black fire orbs.
  - Diagrams: path to target, dominoes, ladder of levels, counter.

  Each has colours, amount, speed and size, plus a Shuffle button for a new random layout. They sit on
  the layer row, move and keyframe like text and image layers, and render the same in the preview and
  the export.
- **Open a project from outside the app.** Start Kakaslides with a project file (`electron . "my video.kaka.json"`,
  "Open with", or by dragging the file onto the app) and it opens straight away. In the installed app, opening a
  project while Kakaslides is already running sends it to the open window instead of starting a second copy.
- **`scripts/tools/transcribe.cjs`**: transcribes a voiceover with the app's local Whisper and saves the captions
  with word timings as JSON, for starting a project from a narration.
- **`scripts/tools/preview-project.cjs`**: opens a project and saves stills of the preview (the middle of every
  slide, or chosen times), for checking a project without clicking through it.

## 2.9.0: real sound effects

The synthesized sounds are gone. Every built-in effect is now a real recording with the mechanical, papery
character of Monogatari's cuts: camera shutters and flashes, a slide projector, a typewriter, bells, paper and a
clapperboard. All are by Joseph Sardin of BigSoundBank.com and released as **CC0 (public domain)**, so they're free
for any use and you never have to credit them in a video. Credits are in `scripts/sfx/CREDITS.md` anyway.

### The sounds
- **Camera shutter** (Nikon D70s), **Film camera** (1950s Kodak Brownie), **Flash** (old camera with a flash
  bulb), **Film wind** (Kodak Instamatic), **Burst** (six shots).
- **Slide change** (a slide projector advanced by hand), **Clapper** (one clap of a film clapperboard).
- **Typing**: eight real typewriter keystrokes, picked at random and following the typewriter animation.
- **Typewriter bell**, **Ding** (counter bell), **Small bell**.
- **Page turn**, **Paper tear**.
- **Whoosh** (rope) and **Swish** (bamboo). Both start a moment early so the rush lands on the cut.
- **Drum hit** (bass tom).

### Changes
- Snap, glitch, riser and the synthesized thud/boom/hit/flick were removed. Projects and scripts that use them
  load with the closest recording:
  - snap becomes Clapper,
  - thud, boom and hit become Drum hit,
  - flick becomes Page turn,
  - glitch becomes Burst,
  - riser becomes Whoosh.
- Templates use the new sounds: flash cuts get the shutter, heavy cards the drum.
- How the files are made:
  - The source recordings are in `scripts/sfx/source/`.
  - `make_sfx.py` cuts each to its hit, high-passes away rumble, fades the ends and matches loudness so no effect
    jumps out of the mix.
  - `npm run build:sfx` builds them into the app.

## 2.8.0: a look of its own

A visual pass on the whole app, following how pro editors and tools handle this. Linear's two rules were "don't
compete for attention you haven't earned" and "structure should be felt not seen". DaVinci Resolve offers a fully
neutral grey UI so the interface doesn't change how footage looks. Figma's UI3 puts the work in the middle. The
goal is a recognisable app where your slides stay the brightest thing on screen.

### Colour
- The interface is now **neutral grey**, with equal red, green and blue and no blue tint, so the only colour on
  screen comes from your cards.
- **Red has one job**: it marks "now", meaning the playhead (with a head on the ruler) and a keyframe sitting under
  the playhead.
- Selection and focus are near-white. The borrowed periwinkle blue is gone.
- **Export is the one bright button**: light fill with dark text. Secondary buttons in panels went back to plain.
- The timeline lost its rainbow:
  - layer clips, music, voice and caption blocks are all neutral,
  - beat lines and transition wedges are quiet,
  - markers keep the colours you give them.

### Type
- One bundled UI typeface, **IBM Plex Sans**, with fixed-width figures for every number and timecode. Small
  numbers no longer use a monospace font (the Script editor still does, because it's code).
- **Shippori Mincho**, the app's own card font, appears only in the wordmark, the Add swatches and the empty
  panel.

### Timeline
- **Clips show the real card**: each slide's finished frame, drawn by the same renderer as the preview and cached,
  instead of a flat colour with a text label.
- Small icons for text animation, camera move, video background and sound replace the `✦ ⤢ ▶ ♪` symbols.
- The ruler has proper tick marks, with the label above each tick.

### Panels
- The Add drawer is a calm list with swatches instead of a grid of boxed cards.
- Section labels are in sentence case, not tracked capitals. Dotted meta text ("16:9 · 30 fps") became plain
  wording.
- Far fewer borders: panels are separated by their surface tone. There are no cards inside cards, and the
  chevrons are icons.
- The empty slide panel says what to do next.

### App icon
- A real icon instead of Electron's default: the app's Shippori Mincho カ in white on a black rounded square,
  with the red playhead beside it. At 16–32 px it drops the playhead and fills the square with the glyph so it
  stays readable.
- It's used for the window and taskbar, the Windows installer (`build/icon.ico`, 16–256 px) and other builds
  (`build/icon.png`, 1024 px).
- Rebuild it with `npm run build:icon`.

### Also
- Text layers now size from the frame's short side, so the same layer keeps its proportions in 9:16.
- Tests find the Export button by a stable id instead of its label.

## 2.7.0: layers, keyframes, text effects, new sounds, per-slide export, markers

### Text and image layers (feature 6)
- **Add → On top of the slides → Text / Image** puts a layer at the playhead.
  - A new default layer is 3 s long and can run across any number of slides, cuts and transitions.
  - Layers are drawn above the slides and below the captions.
- **Layer lane** above the slides on the timeline.
  - Drag a layer to move it, or drag its edges to trim it. Edges snap to slide cuts, markers and the playhead
    (hold Shift for no snapping).
  - Layers that overlap in time get their own rows.
- **Text layers**: font, size, colour, outline, shadow and an optional box behind the text. Line breaks work.
- **Image layers**: PNG, JPG, WebP and so on, at any width. Transparent PNGs stay transparent.
- Every layer has fade in / fade out, "Match the slide under the playhead", and bring forward / send backward /
  duplicate / delete.
- Click a layer on the preview to select it. Esc goes back to the slide, and Delete removes the layer.
- Layer images are saved relative to the project, checked before export, and can't be web addresses.

### Keyframes (feature 7)
- **Drag on the preview:**
  - drag the box to move the layer (it snaps to the centre lines, Shift turns that off),
  - drag a corner to scale it,
  - drag the knob above it to rotate it (Shift: 15° steps).
  - Each drag is one undo step.
- **Keyframes work like CapCut's:**
  1. Press "Add keyframe" to remember the position, size, rotation and opacity at the playhead.
  2. Move the playhead and change anything, on the preview or with the sliders. A keyframe is set there by itself.
- Each keyframe sets how the move to the next one runs: Smooth, Linear, Speed up, Slow down or Jump.
- Keyframes show as diamonds on the layer lane (click one to go to it), with previous/next buttons in the panel.
- A layer moved on the timeline keeps its motion. Trimming its start keeps the keyframes where they are in time,
  and holds the in-between value at the cut so nothing jumps.

### Text styling (feature 9)
- **Outline** (width and colour) and **gradient fill** for slide text, in the Text tab under "Outline, gradient,
  highlight".
- **Highlighted words**: wrap words in `*stars*` to draw them in the highlight colour (gold by default).
- In the Script view: `outline:0.08 | outlinecolor:#000000 | grad:#FFB000 | hl:#FF3355`.

### Sound effects (feature 10)
- **New built-in sounds**:
  - re-made: whoosh, snap, thud, card flick, boom, glitch, bell and typing (five different key clicks),
  - new: **Riser**, which starts 1.5 s early so it peaks on the cut, and **Hit**.
  - The camera shutter is unchanged.
  - The sounds are rendered from `scripts/sfx/make_sfx.py` (`npm run build:sfx`) and built into the app.
- **Your own sound**: pick "Your own sound…" in a slide's Sound menu. The file is saved relative to the project,
  and a missing file stops the export with a clear message.
- **Per-slide volume (0–200 %) and timing** (up to 1.5 s before or after the cut).
  - Preview and export now play sounds that started earlier from the right point, for example a boom ringing
    into the next slide or a riser leading in.
  - In the Script view: `sfxvol:1.5 | sfxat:-0.25`.
- **Beats menu:**
  - a **sensitivity** slider (fewer ↔ more beats, with a live count),
  - a **steady BPM grid** with tempo detection, a BPM box and "Put a beat on the playhead".
  - The grid is used for snapping and for "Cut on every beat".

### Export every slide (feature 11)
- Export → Range → **Every slide as its own file**. You pick a folder and get numbered clips named after the
  slides ("01 Chapter 1.mp4", "02 嘘.mp4"…), each exactly its slide with its audio.
- **Save every slide as a PNG…** (the slide's last frame, layers included).
- The app only writes into the folder you picked.

### Markers, J/K/L, multi-select (feature 14)
- **Markers**: press M, or use the flag button on the timeline.
  - Drag a marker to move it. Click it to rename it, recolour it or delete it.
  - Press `[` / `]` to jump between markers.
  - **Copy chapters** puts YouTube chapter lines on the clipboard.
- **J / K / L**: play backwards, stop, play forwards. Press J or L again for 2×, 4× or 8×; the speed shows in
  the player bar. Loop moved to Shift+L.
- **Multi-select**: Ctrl-click or Shift-click slides, or press Ctrl+A to select all.
  - The panel then edits them all at once: duration, share the time equally, look presets, "Match the look of
    slide N", font, animation, transition and sound.
  - Delete removes them all, and Esc clears the selection.

### Checks
- `npm run e2e:batch` drives the real app through all six features. It covers text effects, markers and
  chapters, J/K/L, multi-edit, per-slide clips and PNGs, every sound's timing and the riser lead-in, own sound
  files, beat sensitivity and the BPM grid, and layers (add, type, drag, rotate, keyframes, export positions,
  save/load, lane drag, delete).
- There are 21 new unit tests (65 in all).

## 2.6.0: character cards and tier lists

### New
- **Character card**: Add → Web-novel cards → Character card. It's a new slide layout with:
  - a portrait in a frame with an accent outline,
  - the epithet in spaced capitals, the name (the slide's text) and a rank badge,
  - a short bio,
  - up to 8 stat bars, each with a value from 0 to 100 and optional text in place of the number ("SSS", "∞").

  Edit it all in the slide's **Text** tab, along with portrait side and accent colour. With a text animation set
  (Motion tab), the card builds in: the portrait, then the lines one after another, then the bars fill and the
  numbers count up. In 9:16 the portrait sits on top.
- **Tier list**: Add → Web-novel cards → Tier list. It's a new layout with coloured S/A/B/C/D tiers and an
  optional title.
  - Tiles are pictures (with a caption bar) or names, and wrap to the largest size that fits.
  - **Reveal** pops the items in one by one, from the top tier down, at three speeds. "Make the slide N s long"
    fits the slide to the reveal.
- **Tier board**: a wide drawer for ranking.
  - Drag pictures and names between tiers, or reorder them within a tier. You can also click an item and press a
    tier's letter (0 for unranked, Delete to remove).
  - Double-click an item to rename it.
  - Add pictures in bulk (named after their files) or type names separated by commas.
  - Rename, recolour, reorder, add or remove tiers. A removed tier's items go back to Unranked, which is never
    drawn in the video.
  - Every change can be undone.
- Both layouts are also in the Layout menu of any slide (More text options → Layout).
- Card and tier pictures are saved relative to the project like backgrounds, are checked before export, and are
  preloaded for smooth playback. Projects from other machines can't make the app fetch web images.
- The Script view keeps a slide's card or tier data when you apply the script (`layout:profile` /
  `layout:tierlist`). The card details themselves are edited in the Visual view.
- New checks: `npm run e2e:cards` covers adding both slide types, editing stats, dragging and keyboard ranking on
  the board, the reveal, save and load with relative paths, and an MP4 export. There are 5 new unit tests.

## 2.5.0: redesigned editor

The layout now follows the four-zone pattern used by CapCut, DaVinci Resolve's Cut page, Clipchamp and Final Cut:
tools on the left, the preview with its own transport in the middle, the selected slide's settings on the right,
and the timeline across the bottom.

### Layout
- **Slim top bar:**
  - The project name, with a dot when there are unsaved changes, doubles as the File menu (New, Open, Save,
    Save as).
  - Save, undo and redo are icons.
  - The Visual / Script switch sits in the centre, and the frame shape and fps sit beside Export, the only
    coloured button.
- **Tool rail on the left:** Add, Music, Voice and Captions. Each opens a drawer next to the preview, and clicking
  the same icon again closes it to give the preview more room. A green dot shows what's loaded. The drawer stays
  mounted, so a transcription keeps running when you close it.
  - **Add** holds the four slide types as cards, the slideshow builder and every template.
  - **Music** holds the music and sound-effect settings.
  - **Voice** holds the voiceover, ducking and "Time slides to the narration".
  - **Captions** holds import, export, transcription, style and the caption lines.
- **Player bar under the preview:**
  - The clock (current / total time).
  - Previous slide, frame back, play/pause, frame forward and next slide.
  - The slide number, loop and fullscreen.
- **Slide panel on the right:**
  - The header shows the slide number and a short description, with icon buttons to play from here, move,
    duplicate and delete.
  - Duration (frames, seconds and quick presets) is always visible.
  - **Text**, **Look** and **Motion & sound** tabs replace the long scrolling column. The panel remembers the
    tab you were on.
- **Timeline toolbar:** icon buttons for split, duplicate and delete, a magnet toggle for beat snapping, a Beats
  menu, the slide and frame count, and zoom − / slider / +.

### Look
- A new dark palette: layered grays that get lighter as surfaces come forward (no pure black), one softened blue
  accent used only for the main action, selection and focus, and quieter section headings (no more blue
  capitals).
- Labels sit beside their controls instead of above them, so more fits without scrolling.
- Position and alignment are segmented buttons instead of dropdowns.
- Sliders show their value inline, and colours show their hex code.
- One consistent icon set (Lucide-style line icons, built in, works offline). Buttons, menu items, tabs and fields
  have hover and focus states, and the scrollbars are thinner.

## 2.4.0: transparent export and a tidier editor

### New
- **Transparent backgrounds.** Tick **Transparent background** under Slide → Colours & effects. The slide's colour
  fill and pattern are left out; text, images, video, vignette and bars still show. The preview and the timeline
  show a checkerboard where the slide is see-through. In the Script view it's written as `transparent`.
- **MOV (ProRes 4444) and WebM (VP9) export with alpha**, next to MP4 and GIF in the Export menu.
  - **MOV** is for DaVinci Resolve and Premiere: lossless-quality ProRes 4444 with PCM audio, tagged Rec.709 so
    colours match.
  - **WebM** is much smaller, for the web and OBS, with Opus audio.
  - MP4 and GIF put black behind see-through slides, and the menu tells you when that will happen.
- **Transitions between see-through slides blend properly:** fades cross-fade the alpha too, and wipes, slices and
  glitch strips no longer let the old slide show through the new one.
- **Save this frame as PNG** is now in the Export menu and keeps transparency.

### Changed: a less cluttered editor
- **One toolbar instead of two:**
  - **File ▾** holds New, Open, Save and Save as. Save stays visible, and undo/redo are icons.
  - **+ Slide ▾** holds the four slide types and the slideshow builder.
  - **16:9 · 30 fps ▾** holds frame shape, frame rate and "keep timing".
  - **Export ▾** holds every format and the PNG frame.
- **Music and sound effects moved into the right panel**, which is now **Audio & captions**: music, sound effects,
  voiceover, captions, narration timing, caption style and caption lines. A green dot on the tab means audio is
  loaded.
- **Every section of the side panels folds open and closed** and remembers its state. A folded section shows a
  one-line summary ("fade · 6f", "rise · zoom-in"), so you can see what's set without opening it.
  - The Slide panel opens on Look, Duration and Text.
  - Text style, Card text (now including the corner subtext), Layout, Motion, Transition, Sound effect, Colours
    & effects and the layers are their own sections.
- **Simpler timeline toolbar:** ▶ Play, ‹ › frame steps, Loop, Split, and time plus slide count. "End on beat" and
  "Cut to beats" are now in one **Beats ▾** menu.
- Buttons and menu items highlight on hover.

### Checks
- New: `npm run e2e:transparent` makes see-through slides with a fade and a wipe, exports MOV, WebM, MP4 and PNG
  through the menus, and reads the alpha channel back pixel by pixel.

## 2.3.0: time slides to the narration

### New
- **Time slides to the narration** (Voice & captions tab). Once you have captions, from a transcription or an
  imported `.srt`/`.vtt`, the slides can follow the voice:
  - **Make new slides:** one slide per sentence, caption line or pause. Each slide cuts in just before its words
    are spoken and lasts until the next one; the last slide ends 0.6 s after the last word. The new slides copy
    the look of the first slide being replaced (font, colours, background, pattern, animation, transition). Its
    text, side lines and sound effect are left out. You choose whether the spoken words go on the slides. A
    background video keeps playing across the slides instead of restarting on each one.
  - **Fit my slides to the narration:** keeps your slides and their order and only changes their lengths.
    - A slide whose text is actually spoken (for example "Chapter 12") starts on those words.
    - Every other cut moves to the nearest sentence end, line end or pause, keeping roughly the old proportions.
    - Quick flash slides (under ½ s) keep their length and travel with the slide after them.
    - The last slide ends with the narration.
  - **Shortest slide:** very short pieces are joined to their neighbour. In pause mode you set how long a pause
    must be to start a new slide.
  - **Only from the selected slide on:** keeps intro slides as they are.
  - Everything is one undo step, and the button shows how many slides you'll get before you click.
- New check: `npm run e2e:narration` runs both buttons in the real app and exports the result. There are 9 new
  unit tests for splitting, merging, cut placement, text matching and fitting.

## 2.2.0: voiceover and auto-captions

### New
- **Voiceover track**, separate from the music. You can set its volume and where it starts on the timeline (or
  skip into the recording), and "Extend last slide to the end of the voiceover" makes the video as long as the
  narration.
- **Music ducking.** The music drops automatically while you speak and comes back up in the pauses, in both the
  preview and the export. You set how low it goes; the default is 30% (−10 dB). Speech is detected from the
  recording itself, so it works with or without captions.
- **Auto-captions with Whisper, running on your computer.** Click "✨ Transcribe voiceover". Nothing is uploaded.
  The model downloads once into the app's data folder. There are three model sizes: Fast (40 MB), Balanced
  (80 MB, the default) and Best (250 MB). You can pick the language or let it detect it. The transcription
  gives every word its own time, and the words are grouped into readable lines that break at sentence ends,
  pauses and commas.
- **Import captions** from `.srt` or `.vtt` files, including YouTube and Whisper word-timed VTT. You can also drop
  the file on the window.
- **Caption styles:** one word at a time (with a pop), karaoke (a group of words with the spoken word
  highlighted), or the whole line. You can choose the position, any of the editor's fonts, size, text and
  highlight colours, outline, a background box, and UPPERCASE.
- **Caption editor:** edit any line's text, delete lines, jump to a line, search, and shift everything earlier or
  later. The line being spoken is highlighted during playback. Caption edits can be undone.
- **Export `.srt`** for YouTube closed captions, timed to the timeline.
- The timeline shows the **voice waveform** (with the speaking parts shaded) and a lane of **caption blocks**;
  click one to jump to it.
- Captions are drawn by the same renderer as everything else, so they're identical in the preview, PNG, MP4 and
  GIF. Exports still skip re-rendering frames that don't change.
- New checks: `npm run e2e:captions` transcribes `tests/fixtures/speech.wav`, exports a captioned video and
  verifies it. There are 9 new unit tests for subtitle parsing, word timing, speech detection, ducking and line
  grouping.

### Notes
- The first transcription needs an internet connection to download the model; after that it works offline.
- New dependency: `@huggingface/transformers` (Whisper via onnxruntime). Run `npm install` after updating.

## 2.1.1: review fixes

An independent code review found 16 issues. All are fixed, and each fix has either a regression test or a check
in the running app.

### Bug fixes
- **Script-mode edits could be lost.** Typing in Script mode didn't count as unsaved work. Ctrl+S saved the old
  slides, closing the window didn't warn, and Export rendered the old timeline. Now pending script edits mark
  the project unsaved, and Save and Export apply them first.
- **Undo after changing fps (with "keep timing") left the wrong fps**, so the timeline played at double or half
  speed. Undo and redo now restore the fps together with the slides.
- **Transitions between two slides on the same video clip** showed one frame on both halves. Each half is now
  seeked and drawn in turn, and live preview no longer stutters.
- **Pressing Play or scrubbing during an export could put wrong frames into the file.** Exports now use their
  own video players, and Play is ignored while an export runs.
- **Crash-recovery backup was deleted about 1.5 seconds after launch** if you didn't click Restore straight
  away. It's now kept until you restore it or close that notice.
- **Reloading the window mid-export** left a dead export behind ("An export is already running" until restart)
  and a blocked FFmpeg process. Reloads and crashes now clean up the export. The packaged app also drops the
  hidden default menu (Ctrl+R / DevTools).
- **Long music could break the export.** The mixed audio is now uploaded to FFmpeg in 8 MB pieces instead of one
  giant message. The waveform analysis no longer makes a full extra copy of the song in memory.
- Splitting a slide kept a background video continuous only on Scene slides. It now works on every look.
- A video that failed to load once (for example, from an unplugged drive) stayed "broken" until restart. It's
  now retried.
- Big slideshows (more than about 50 images) re-read every image from disk on every keystroke. Images are now
  preloaded only when the set of files changes, and the cache is larger.
- Corner subtext could render in a fallback font on the first exported frame when the small-text font differs
  from the title font.
- Starting playback with music loaded could step back one frame and play a slide's SFX twice.
- "Selected slide only" and "From playhead" exports no longer fail because of a missing file somewhere else in
  the timeline.
- Applying a script no longer changes every slide's random patterns (glitch, shake, grain) or jumps the
  selection back to slide 1.
- Letter shortcuts (Ctrl+Z, Ctrl+S, S, F, L…) now follow the letter printed on the key, so AZERTY and Dvorak
  layouts work.

### Security
- The packaged app has a Content-Security-Policy that allows only bundled code and local media.
- Project files can no longer point media at remote web addresses.
- "Save" only overwrites `.json` project files.
- The renderer runs sandboxed.

## 2.1.0: everything from kakaslides.com

### New
- **Card text:** a top line, a line above the title, a caption below it, a one- or two-line footer, and vertical
  text along the left and right edges. Ornaments: ▼, — · ✦ · —, ── ◆ ──, a plain line, or dots. The small
  lines can use a different font from the title.
- **Layouts:** 2 or 3 columns, 2 or 3 rows (each panel has its own title, top line and bottom line, and the
  panels animate in one after another), plus a **paragraph** layout for a wall of small text. Tick Vertical for
  Japanese columns.
- **The kakaslides colour palette**, as one-click swatches.
- **Two image layers.** Background images and videos now work on any look, not just Scene. Both layers have a
  blend mode (all 16, from multiply to luminosity), opacity, X/Y offset, and fill / fit / tile (repeat). The
  background layer can be blurred (minimal / moderate / large), and **Swap** exchanges the two layers.
- **Pattern textures**, drawn in code so they're sharp at any size: fine lines, diagonal stripes, dots, grid,
  halftone, rings, stars, checker, and paper fibres. You can pick the pattern colour.
- **Background motion:** *Sliding* (an endless diagonal drift) or *Jitter* (a Shaft-style flicker).
- **Text jitter** (slow / fast) and **text glow**.
- **Vignette strength** (minimal / moderate / large). **Black bars** now have adjustable height and colour.
- **Shuffle / Reset alignments** randomises the text position, alignment, corner and ornament.
- **Fonts from kakaslides.com**, bundled so they work offline: Yuji Mai, Charm, Noto Serif Display, Silkscreen
  (pixel), and Handjet (dot matrix).
- **GIF export**: a looping GIF with its own palette and ordered dithering. *Smaller file* drops it to 15 fps and
  128 colours. Sizes now start at 360p and 480p.
- **Fullscreen preview** with the ⛶ button or `F`.
- **Templates** based on the site's Artist's Alley: Kakaslides card, Classic colour card, Colour roll,
  Character quote, Sliding pattern card, Pixel night sky, Three-panel compare, and Wall of text.
- The inspector's longer sections now collapse, and it remembers which ones you left open.

### Changed
- The vignette is drawn under the text, so titles stay crisp at "large" strength.
- A background image on a non-Scene slide isn't dimmed by default.

## 2.0.0: from title cards to a video editor

### New
- **Frame-based renderer.** The preview and the export share one renderer that draws any frame of the
  timeline, so slides can move.
  - Text animations: fade, typewriter, punch, rise, drop, shake, glitch, blur, letter spread (length is adjustable).
  - Camera moves: zoom in/out, pan left/right, drift, handheld shake.
  - Transitions: crossfade, white flash, dip to black, wipe ←/→, push ←/↑, zoom through, glitch, slice.
  - Overlays: vignette, letterbox (subtext sits in the bar), film grain.
  - Fonts: Mincho, Gothic, Impact, Mono. Text position top/centre/bottom. Basic kinsoku (no line starts with 、。！？ etc.).
  - Titles shrink a little before wrapping a line you typed, instead of leaving a lone word on its own line.
- **Video backgrounds** (mp4/webm/mov/m4v/mkv) with a clip start offset, looping, frame-exact export seeking,
  and smooth playback in the preview. Splitting a slide keeps the clip continuous.
- **Background fit modes:** fill, fit, and blur (a sharp copy over a blurred fill).
- **Aspect ratios** 16:9 / 9:16 (Shorts) / 1:1. Export sizes follow the aspect.
- **Streaming MP4 export.** Raw frames are piped to FFmpeg, identical frames are deduplicated and cached, and the
  output has exactly the right number of frames. Export ranges: whole timeline, selected slide, or from the playhead.
- **Templates** for web-novel videos: chapter card, novel quote, LitRPG system window, Shaft flash burst,
  title reveal, lower caption, tier card, countdown, glitch title.
- **Slideshow builder:** pick or drag in a batch of images/videos to get Ken Burns slides with crossfades.
- **Drag & drop** media, music, or a project file onto the window.
- **Beat tools:** *Cut to beats* re-times a run of slides onto every beat (or every 2/4/8 beats). The waveform now
  covers the whole song, beyond the end of the slides.
- **Music:** start offset, automatic fade-out at the end of the export.
- **New SFX:** whoosh, boom, glitch, ding, typing (clicks follow the typewriter reveal).
- **Loop playback** (`L`), "▶ play from just before this slide", "Use this transition on all slides".
- **New / Save As** (`Ctrl+N`, `Ctrl+Shift+S`), export menu (`Ctrl+E`), crash-safe autosave with a restore prompt.
- **PNG** saves the exact current frame (including mid-transition), through a proper save dialog.
- Timeline shows image thumbnails, transition wedges, and animation/camera/video badges.
- Scene slides with no background show an editor-only "pick an image / video" hint, which is never exported.
- `npm run e2e`: boots the real app, exports through the UI, and verifies the MP4 (frame count, codecs,
  moving video background).

### Bug fixes
- **Audio/video seeking didn't work.** `media://` answered Range requests with `200` and no `Content-Range`, so
  Chromium treated every file as unseekable. Pressing Play mid-timeline restarted the music from 0:00, and
  video seeks were ignored. The protocol now serves proper `206` byte ranges.
- Keyboard shortcuts stopped working after you touched any slider or checkbox, because every `<input>` counted
  as a text field. Now only text fields block shortcuts, and sliders keep only their arrow keys.
- Beat markers drifted later through long songs at 24/25/50 fps (44.1 kHz ÷ fps isn't an integer). Frame
  boundaries are now sample-exact.
- The waveform was limited to 1,200 points, so it looked blocky when zoomed in. Resolution now scales with song length.
- A slow trim drag created dozens of undo steps. Each drag is now exactly one undo step.
- Saved projects stored the music as an absolute path, so moving the project folder broke it. The path is now relative when possible.
- The export popover never closed on an outside click or Escape.
- The App re-rendered the whole UI 30–60× a second during playback; it no longer subscribes to the playhead.
- Exports now leave ~1.5 dB of audio headroom, so AAC encoding no longer produces peaks above 0 dBFS.
- Changing fps with "keep timing" now also rescales animation and transition lengths.
- Duplicate slide ids in a project file are regenerated instead of breaking selection.


## 1.1.0

### Bug fixes
- **Scene backgrounds could break MP4 export.** `media://` was not registered with `corsEnabled`, so images drawn with `crossOrigin="anonymous"` tainted the canvas and `toBlob()` threw. The protocol now sends CORS headers and forwards `Range` requests (proper `<audio>` seeking).
- **Canvas text ignored the title-card font.** Canvas never triggers `@font-face` loading, so the first render fell back to Georgia/Yu Mincho. Fonts are now bundled (`@fontsource/shippori-mincho`, no Google Fonts CDN) and the exact glyph slices are loaded with `document.fonts.load()` before drawing.
- **Red looked wrong in exports.** FFmpeg converted RGB→YUV with the BT.601 matrix. Export now uses BT.709 / limited range and tags the stream accordingly.
- **Scrubbing during playback snapped back.** The playback loop now re-anchors to the new playhead (and re-seeks the audio).
- **Dropped SFX on flash cuts.** SFX now fire for every slide boundary crossed in a frame, not just the last.
- **Timeline playhead drifted** from the slides because of `minWidth: 6` on tiny slides. Widths are now exactly proportional.
- **Script ↔ Visual round-trip lost data** (custom colours) and mangled subtext containing `|` or `]`. Both are now escaped/supported (`bgcolor:`, `fg:`). Relative `bg:` paths now resolve against the project folder (the README example previously never worked).
- **Leaving Script mode silently discarded edits.** Edits are now applied first (and the apply is undoable).
- Out-of-order async renders while scrubbing could paint an older slide over a newer one.
- Arrow keys while a `<select>` had focus stepped frames.
- Failed/cancelled exports no longer risk deleting a file you chose to overwrite (encodes to a temp file, copies on success).
- A background track that can't be decoded now fails the export with a clear message instead of silently exporting without music.
- FFmpeg spawn errors are handled (previously could hang).

### New
- **Undo / Redo** (Ctrl/Cmd+Z, Shift+Z / Y) with edit coalescing for typing and slider drags.
- **Timeline**: zoom, ruler, drag the right edge of a slide to trim (snaps to beats), drag slides to reorder, Split at playhead (`S`), click-drag scrubbing on ruler/waveform.
- **Slide actions**: duplicate, move earlier/later, custom background/text colours, new slides insert after the selection.
- **Export dialog**: 720p–4K, quality presets, phase-aware progress, **Cancel**, preflight check for missing scene images. Identical slides are rendered once, so repetitive flash sequences export faster.
- **Audio**: music volume slider, SFX volume slider, safety limiter on the export mix, 48 kHz output, deterministic SFX noise (preview == export), relative-threshold beat detection with peak alignment.
- **Auto-fit text** (horizontal and vertical) so long lines never run off the frame; proper vertical placement for `、。`.
- **Projects**: format v2 stores portable relative paths, validates/sanitises input, warns about missing media, atomic saves, unsaved-changes indicator and close guard. v1 projects still open.
- Keyboard: Home/End, PageUp/PageDown (prev/next slide), Shift+Arrows (±10 frames), Delete, Ctrl/Cmd+D/S/O.
- Frame rates 25 and 50; "keep timing" retimes slide lengths when you change fps.
- `npm run typecheck` now actually type-checks (the previous solution-style tsconfig checked nothing); `npm test` runs parser/validation tests.

### Security
- `media://` only serves absolute paths with image/audio extensions.
- Renderer can't navigate or open windows; external links open in the system browser.
- FFmpeg IPC validates size, fps, CRF and payload shape.
