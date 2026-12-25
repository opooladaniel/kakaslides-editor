# Kakaslides Editor

A local desktop video editor for animated title cards, transition sequences, and web-novel
slideshows, built for YouTube commentary. It is built on
[Kakaslides](https://github.com/branlok/kakaslides) by [branlok](https://github.com/branlok), the web
app for Monogatari / Shaft-style cards, and now renders real motion: text animations, camera moves, transitions, and image and video
backgrounds, exported frame by frame to MP4 with music and sound effects.

![Editor](docs/screenshots/editor.png)

## Quick start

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
| `npm run smoke:packaged` | After `build:win` / `build:linux`: starts the packaged app, exports an MP4 from the Export page, transcribes a recording, and checks the result and the error log |
| `npm run e2e:hwfallback` | Pretends the graphics card's encoder breaks mid-export and checks the export is redone with the software encoder |
| `npm run chaos` | Uses the app at random for 10 minutes the way a careless user would, and reports anything that crashes, freezes or gets corrupted (see below) |
| `npm run build:sfx` | Rebuilds the built-in sound effects from the recordings in `scripts/sfx/source` (needs Python with numpy) |

### Chaos test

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

## What you can make

- **Text animations** (per slide, with a length you choose): fade, typewriter, punch-in, rise,
  drop (bounce), shake, glitch, blur-in, letter spread.
- **Camera moves** across the whole slide: slow zoom in/out, pan left/right, drift, handheld shake.
- **Transitions** into a slide: cut, crossfade, white flash, dip to black, wipe, push, zoom
  through, glitch, slice.
- **Backgrounds**: images *or video clips* (mp4/webm/mov/m4v/mkv). Fit modes: fill, fit, or
  blur, which puts a sharp copy over a blurred fill and suits portrait book covers in a 16:9 frame.
  Video clips have a start offset, loop if they're shorter than the slide, and stay continuous
  when you split a slide.
- **Style**: Mincho / Gothic / Impact / Mono fonts, text at top / centre / bottom, custom
  colours, vignette, cinematic letterbox, film grain, corner subtext, vertical Japanese (tategaki).
- **Aspect ratios**: 16:9 (YouTube), 9:16 (Shorts / TikTok), 1:1. Export at 720p, 1080p,
  1440p or 4K.
- **Text effects**: outline (width and colour), gradient fill, and `*highlighted*` words in a colour
  of your own.
- **Layers**: text and images on their own lane above the slides, across any number of cuts. Drag,
  scale and rotate them on the preview, and animate them with **keyframes** (position, scale,
  rotation, opacity, with easing). See "Layers and keyframes" below.
- **Sound**: music as clips on the timeline (as many songs as you need, with trims, per-clip volume, fades and crossfades) plus a sound on any
  cut. The sounds are real recordings, all CC0 (see `scripts/sfx/CREDITS.md`):
  - camera shutter, film camera, flash, film wind and burst,
  - slide change and clapper,
  - typing (typewriter keys that follow the typewriter animation), typewriter bell, ding and small bell,
  - page turn, paper tear, whoosh, swish and drum hit,
  - or **your own audio file**.
  - Each slide has its own volume and timing (up to 1.5 s before or after the cut).
- **Beat sync**: the waveform shows the beats.
  - Under Beats you can set how sensitive the detection is, or switch to a **steady BPM grid**
    (detected or typed in, lined up with "Put a beat on the playhead").
  - *Beat snap* snaps trims to the beats, and *End on beat* re-times one slide.
  - *Cut to beats* re-times every slide from the selected one onward so each cut lands on a beat
    (or every 2nd, 4th, or 8th beat).
- **Markers**: press M to drop a marker, then drag, rename and colour it. *Copy chapters* turns the
  markers into YouTube chapter lines.
- **Export pieces**: every slide as its own numbered clip or PNG, for cutting in another editor.

### Layers and keyframes

1. **Add → On top of the slides → Text** (or **Image**) puts a 3-second layer at the playhead. It
   gets its own row on the timeline above the slides.
   - Drag the row to move the layer, or its edges to trim it. Edges snap to cuts, markers and the
     playhead; hold Shift to turn that off.
2. On the preview, drag the box to move the layer (it snaps to the centre lines), drag a corner to
   scale it, or drag the knob above it to rotate it (Shift: 15° steps).
   - Click a layer on the preview to select it. Esc goes back to the slide; Delete removes the
     layer.
3. To animate a layer:
   1. Press **Add keyframe**.
   2. Move the playhead.
   3. Drag or change a slider. A second keyframe is set there by itself.
   - Keyframes show as diamonds on the layer's row. "To next key" picks the motion: Smooth,
     Linear, Speed up, Slow down or Jump.
   - Moving the layer on the timeline keeps its motion.

### Motion graphics

**Add → Motion graphics ›** opens the list of effects; picking one puts an animated layer at the playhead. It goes on the layer row like text
and images, and can run across several slides.

| Group | Effects |
| --- | --- |
| Particles | Embers, Flames, Falling ash |
| Energy | Glowing orbs, Pulled into orbit, Spark burst, Shockwave rings, Speed lines, Burnt paths, Distortion halo, Pocket of space, Aura bubble, Energy tendrils, Eye glint |
| Space | Starfield, Stars blink out, Planets destroyed |
| Destruction | Cracks, Void, Sky of blades, Prison bars, Floating shards, Black fire orbs |
| Diagrams | Path to target, Dominoes, Ladder of levels, Counter |

- In the layer panel you can change the colours, **Amount**, **Speed** and **Size**. **Shuffle**
  gives the same effect a different random layout.
- The Ladder takes one label per line (bottom step first) and a step to highlight. The Counter
  counts up to a number and shows a label. Path to target takes two labels.
- Position, scale, rotation, opacity and keyframes work as on any layer. Effects that cover the whole
  frame (embers, stars, blades…) are selected on the timeline instead of the preview.
- Every frame is worked out from the time alone, so scrubbing, the preview and the export always
  match.

### Music clips

Use **Music** in the left rail. A video can have as many songs as it needs.

- **Add music…** takes one or more files (or drop audio files on the window). The first songs go under
  the video from its start, one after another. Songs added later go at the playhead when that is past all
  the music already there, otherwise right after the last clip.
- **On the timeline**, each clip shows its waveform, file name, beats and fades. Drag a clip to move
  it (it sticks to slide cuts, markers, the playhead and other clips; hold `Shift` for free movement).
  Drag its edges to trim it; an edge stops at the start or end of the song. Click a clip to select
  it and put the playhead there.
- **Split at playhead** (or `S` with a clip selected) cuts the selected clip in two. **Delete**
  removes it. Everything can be undone.
- **Crossfade:** drag one clip so it overlaps the end of another (overlapping clips sit on two rows),
  then press **Crossfade**. The earlier song fades out while the later one fades in over exactly the
  part they share. Fades are drawn on the clips.
- **The selected clip** has its own volume, fade in, fade out and offset into the song in the Music
  panel. **Volume** at the top of the panel is for all the music, and **Fade out at the end of the
  video** fades whatever is playing at the very end.
  **Replace file…** swaps the song (or finds one that was moved) without losing the clip's place.
- **Lower the music while I'm speaking** (Voice panel) lowers every clip, and the beat tools use the
  beats of each clip where it sits on the timeline. The steady BPM grid has one tempo for the whole
  project; if your songs have different tempos, leave it off and use the detected beats.
- The preview and the export play the same thing. Exports of a range ("Selected slide only", "From
  playhead", "Each slide as its own file") contain exactly the music that plays there.
- Projects saved by older versions (one music file) open as one clip that starts with the video and
  sounds as before. Saving writes the new format (version 3), which older versions open without music.

### Voiceover and captions

Use **Voice** and **Captions** in the left rail.

- **Add your narration** as its own track. You can set its volume and where it starts.
  **Lower the music while I'm speaking** ducks the music under your voice automatically.
- **✨ Transcribe voiceover** makes word-timed captions with Whisper, running locally on your computer.
  Alternatively, **import an `.srt`/`.vtt`** or drop it on the window.
- **Caption styles:** one word at a time, karaoke highlight, or whole lines. You can change the font, colours,
  outline, background box and position. Edit any line in the list, then **Export `.srt`** for YouTube.
- **Fix names and spellings from your script** (Captions): speech recognition gets the timing right but
  misspells names. Paste the script the voice read, press **Compare** to see what would change
  ("Chin Row Wen → Qin Rowen"), then **Fix**. Captions keep their lines and timings and take the
  script's spelling and punctuation. What was said but isn't in the script stays as transcribed, script
  passages that were never spoken aren't added, and a script for a different recording is refused.

![Captions](docs/screenshots/captions-export.png)

### The editor

- **Top bar:** the project name (it's also the File menu), save / undo / redo, Visual or Script, frame shape and
  fps, and **Export**.
- **Left rail:** **Add** (slides, templates, a slideshow from files), **Music**, **Voice** and **Captions**. Each
  opens a drawer, and clicking the icon again closes it.
- **Middle:** the preview, with play controls under it.
- **Right:** the selected slide, with **Text**, **Look** and **Motion & sound** tabs.
- **Bottom:** the timeline (split, duplicate, delete, beat snapping, zoom).

![The editor](docs/screenshots/ui-editor.png)

- **Start screen**: recent projects, a new project (blank or from a template), or a look at the sample.
  Switch it off with the box at the bottom; **File → Start screen** brings it back.
- **File menu** (the project name): **Open an earlier version…** (each time you save over a project, the
  version before is put aside, at most one every five minutes, the newest twenty kept); **Find missing
  files…** (when pictures or sounds moved: find them one by one, or point at the folder they are in now and
  they are matched by name); **Collect files into the project folder…** (copies everything the project
  uses into a `media` folder next to it, so the folder can be moved, backed up or handed to someone);
  **Keyboard shortcuts** (also `?`); **About** (version, and a check for a newer one); **Interface size**
  (100 / 115 / 130%).

- **Resize the panels**: drag the edge between the drawer and the preview, between the preview and the
  inspector, or the top of the timeline. A taller timeline gives bigger slide thumbnails. Sizes are remembered;
  double-click an edge to reset it.

### Character cards and tier lists

**Add → Web-novel cards** has slide types made for web-novel videos:

- **Character card**: a portrait, epithet, name, rank badge, bio and up to 8 stat bars that fill as the card
  builds in. Fill it in on the slide's **Text** tab.
- **Tier list**: S to D tiers of pictures or names. Rank them on the **tier board**: drag them, or click one
  and press a tier letter. Optionally, reveal them one by one.

- **Chapter cards from a list…**: paste the chapter titles, one per line (`Chapter 1: The Awakening`,
  `2. A Debt Repaid`, a bare title, or rows copied from a spreadsheet), or open a `.txt` / `.csv`. You see
  how many cards it found, then **Make N cards** adds one per chapter after the selected slide, with the
  chapter number as a small line over the title. They can copy the look of the selected slide. One undo
  removes them all.

![Character card](docs/screenshots/card-editor.png)
![Tier board](docs/screenshots/tier-board.png)

### YouTube thumbnail

1. **Add → YouTube thumbnail** puts a thumbnail slide at the end of the timeline, with two big outlined
   text layers. The slide is marked on the timeline and is **left out of the exported video**; it always
   stays last, and its text and pictures move with it when the video gets longer.
2. Click the text on the preview to change it. **Add character image…** (on the message that appears, or
   **Add → Image** while the playhead is on the thumbnail) adds your character. A PNG with a see-through
   background works best: image layers have an **Outline** that follows the cut-out's shape like a
   sticker, and a **Shadow**.
3. **Export → Save YouTube thumbnail (1280×720)** writes a JPG under 2 MB, the size YouTube asks for.
   Without a thumbnail slide it saves the frame under the playhead instead. A vertical or square project
   is centred over a blurred copy of itself.

### Transparent export (for DaVinci Resolve / Premiere)

Tick **Transparent background** on a slide (the slide's **Look** tab) and export as **MOV** (ProRes 4444) or
**WebM** (VP9). The colour fill is left out and everything else (text, images, video, transitions) keeps its
transparency, so title cards and transitions drop straight onto a track above your footage. The preview shows a
checkerboard where the slide is see-through.

![Transparent slide in the editor](docs/screenshots/transparent-preview.png)

### Time slides to the narration

With captions loaded, **Time slides to the narration** (in the Voice drawer) does the timing for you:

- **Make new slides:** one slide per sentence, caption line or pause. Each one starts as its words are spoken,
  in the look of your current slide, with or without the words on it.
- **Fit my slides to the narration:** keeps your slides. A slide whose text is spoken starts on those words,
  the other cuts snap to pauses, and quick flash slides keep their length. Tick **Only from the selected slide
  on** to leave an intro alone.

![Slides timed to the narration](docs/screenshots/narration-make.png)

### From kakaslides.com

Everything the web version does is here too, and it's all animatable:

- **Card text**: top line, a line above and below the title, a footer, vertical side text, and ornaments (▼ ✦ ◆).
- **Layouts**: pick 2 or 3 columns or rows (or a wall of text) with **Layout** at the top of the Text tab.
  The tab then lists every panel by where it sits (Left / Middle / Right, or Top / Middle / Bottom), each with
  its own text and a small line above and below. The arrows swap a panel with its neighbour. Going from 3
  panels to 2 keeps the third in case you switch back.
- **The kakaslides palette** as one-click swatches.
- **Two image layers** (background and top) with 16 blend modes, opacity, X/Y offset, fill / fit / tile,
  background blur, and **Swap**.
- **Pattern textures** (lines, stripes, dots, rings, stars…), plus *Sliding* or *Jitter* background motion.
- **Text jitter** and **glow**, vignette strength, and black-bar height and colour.
- **Shuffle / Reset** alignments.
- Fonts: **Yuji Mai, Charm, Noto Serif Display, Silkscreen, Handjet**, Shippori Mincho, and system Gothic/Impact/Mono.
- Export as **PNG**, **GIF** (with a *smaller file* option) or **MP4**, in landscape, portrait or square.
- **Fullscreen** preview (`F`).

![kakaslides features](docs/screenshots/kakaslides-features.png)

### Your templates, looks and brand kit

Three things you set up once and then reuse in every project. They belong to you, not to a project:
they are kept in one file (`library.json`) in the app's data folder, and using one copies plain values
into the project, so a project never needs the library to open or export.

- **Your own templates.** Select one or more slides and choose **Save as a template…** (Add → Templates,
  the slide's Look tab, or the panel you get with several slides selected). The slides are copied whole:
  words, timing, look and sound. They appear in **Add → Templates → Your templates**, above the ready-made
  ones, each with a small preview. Click one to insert it after the selected slide (one undo step). The
  pencil renames it; the bin asks first, then deletes it.
- **Saved looks.** **Save this look…** on a slide's Look tab keeps how it looks: colours, fonts, sizes,
  position, effects and how the background is treated. Not its words, length, sound, transition, layout
  or its own picture. Select other slides and click the look to give it to them (one undo step).
- **Brand kit** (**Brand** on the left tool rail). Your channel name, three colours (background, text,
  accent), a title font and a small-text font, and a corner logo with its corner, size and opacity. A
  small preview shows the result as you change it. Then:
  - **Apply to all slides** / **Apply to the selected slide** puts the colours and fonts on the slides
    and tells you how many changed. Words, timing and effects stay.
  - **Add logo** puts the logo in its corner for the whole video as an image layer. Pressing it again
    (**Update logo**) moves that same layer instead of adding a second one; **Remove logo** takes it out.
    The logo keeps covering the whole video when you add or remove slides.
  - **Use my brand for new slides** makes new Black, White and Scene slides start with your colours
    and fonts (a red flash stays red).
  - The name can also be written along the left or right edge of each slide (**On slides**).
- **Share.** **Export…** saves your templates, looks and brand kit as one `.kakalib` file. **Import…**
  adds such a file to what you have: entries you already have are skipped, an entry with a name that is
  taken is kept under a new name ("Intro (2)"), and a different brand kit is offered, never swapped in
  silently. Pictures and sounds are not inside the file; they are referenced by where they are on disk,
  so send them along. If a file is missing, the entry is marked with its name and everything else keeps
  working.

If the library file is damaged, the app starts with an empty library and keeps the old file next to it
(`library.damaged-….json`).

### Templates (Templates ▾)

Kakaslides card · Classic colour card · Colour roll · Character quote · Sliding pattern card ·
Pixel night sky · Three-panel compare · Wall of text · Chapter card · Novel quote (typewriter + typing SFX) ·
System window (LitRPG skill pop-up) · Shaft flash burst · Title reveal · Lower caption · Tier / rank card ·
Countdown 3-2-1 · Glitch title.
Each inserts after the selected slide and adapts to the project frame rate.

![Templates in 9:16](docs/screenshots/templates-vertical.png)

### Fast ways to build a sequence

- **+ Slideshow…** or **drag images/videos onto the window** creates one scene slide per file,
  with Ken Burns motion and crossfades. Dropping audio files adds them as music clips, and dropping a `.json`
  project opens it.
- **Script mode** lets you type the whole sequence as text, as in the example below.
- **Export range**: export the whole timeline, only the selected slide, or from the playhead on.
  This is handy for rendering one transition to drop into your main editor.

## Script syntax

```text
# Comments start with # or //
[BLACK | 6f | sub:SCENE 01 | sfx:shutter] 黒
[RED | 4f | v | sfx:clapper] 嘘
[WHITE | 1.5s | anim:typewriter/1s | sfx:typing | tr:flash/4f]
That is not
what happened.
[SCENE | 3s | bg:cover.jpg | fit:blur | dim:0.4 | cam:zoom-in | anim:spread | letterbox | sfx:drum] Novel Title
[SCENE | 4s | bg:clips/fight.mp4 | start:12.5s | font:gothic | at:bottom | anim:rise | tr:push-left/8f] The MC finally snaps
[RED | 1s | font:impact | scale:1.8 | anim:punch | cam:shake | sfx:drum] S-TIER
```

| Token | Meaning |
| --- | --- |
| `BLACK` `RED` `WHITE` `SCENE` | Look |
| `6f` `1.5s` `250ms` | Duration |
| `v` | Vertical Japanese text |
| `sub:TEXT` `pos:top-left` | Corner subtext and its corner |
| `anim:NAME[/len]` | Text animation: `fade typewriter punch rise drop shake glitch blur spread` |
| `tr:NAME[/len]` | Transition in: `fade flash dip wipe-left wipe-right push-left push-up zoom glitch slice` |
| `cam:NAME` | Camera: `zoom-in zoom-out pan-left pan-right drift shake` |
| `bg:FILE` `fit:cover\|contain\|blur` `dim:0.4` `start:12s` | Background image/video, fit, dim, clip start |
| `font:mincho\|gothic\|impact\|mono` `at:top\|center\|bottom` `scale:0.9` | Typography |
| `bgcolor:#hex` `fg:#hex` | Custom colours |
| `vignette` `vignette:large` `letterbox` `letterbox:0.1` `barcolor:#hex` `grain` `glow` `jitter:slow\|fast` | Looks |
| `top:` `above:` `below:` `footer:` `left:` `right:` | Card text (`\n` for a new line in the footer) |
| `orn:arrow\|sparkle\|diamond\|line\|dots` `smallfont:charm` `align:left\|right` | Card styling |
| `layout:cols-2\|cols-3\|rows-2\|rows-3\|paragraph` `panel:Title::top::bottom` | Layouts. The slide's own text (with `above:` / `below:`) is the first panel; each `panel:` adds the next one |
| `blend:multiply` `opacity:0.6` `bgx:0.3` `bgy:0.5` `fit:tile` `blur:moderate` `bgmove:slide\|jitter` | Background layer |
| `pattern:rings` `patcolor:#hex` | Pattern texture |
| `overlay:FILE` `oblend:screen` `oopacity:0.8` `ofit:contain` `ox:1` `oy:0` | Top image layer |
| `sfx:NAME` `sfxvol:1.5` `sfxat:-0.25` | Sound: `shutter film flash wind burst slide clapper typing tbell ding bell page tear whoosh swish drum`, its volume (0–2) and timing in seconds |
| `outline:0.08` `outlinecolor:#hex` `grad:#hex` `hl:#hex` | Text outline, gradient fill, highlight colour (wrap words in `*stars*`) |

`bg:` paths are resolved relative to the saved project file (or absolute). Inside values, write
`|` as `\|` and `]` as `\]`.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / pause |
| `J` / `K` / `L` | Play backwards / stop / play forwards (press J or L again for 2×, 4×, 8×) |
| `Shift + L` | Toggle loop |
| `M` | Add a marker at the playhead |
| `[` / `]` | Previous / next marker |
| `←` / `→` (`Shift` = ×10) | Step frames |
| `Home` / `End` | Jump to start / end |
| `PageUp` / `PageDown` | Previous / next slide |
| `S` | Split the slide at the playhead (or the selected music clip, when the playhead is inside it) |
| `F` | Fullscreen preview |
| `Delete` | Delete the selected layer, music clip, slide, or slides |
| `Ctrl/Cmd + click`, `Shift + click` | Select several slides (the panel then edits them all) |
| `Ctrl/Cmd + A` | Select every slide |
| `Esc` | Leave the selected layer / clear a multi-selection |
| `Ctrl/Cmd + D` | Duplicate slide |
| `Alt + ←` / `→` | Move the selected slide one place earlier / later |
| `Alt + Shift + ←` / `→` | Make the selected slide one frame shorter / longer (`Ctrl/Cmd` = ten) |
| `?` or `F1` | The shortcut list, in the app |
| `Ctrl/Cmd + Z` / `Shift+Z` / `Y` | Undo / redo |
| `Ctrl/Cmd + S` / `Shift+S` | Save / save as |
| `Ctrl/Cmd + O` / `N` | Open / new project |
| `Ctrl/Cmd + E` | Export page |

Timeline: drag a slide's right edge to trim it (snaps to beats), drag slides to reorder, drag on
the ruler or waveform to scrub, and use Zoom for frame-level work. Yellow wedges show transitions,
✦ marks a text animation, ⤢ a camera move, ▶ a video background.

If the app closes with unsaved work (a crash, or "Discard changes"), the next launch offers to
restore it.

### Walkthrough test (fresh eyes)

`scripts/walkthrough/walk.sh <session> '<action>' …` lets a tester who has never seen the code (a person
at a terminal, or an AI agent) use the real app with nothing but screenshots, mouse and keyboard: each
call replays the session, performs the new clicks, drags and typing, and saves a screenshot. File dialogs
are answered from a small folder of test files and reported in the output. `docs/user-testing-kit.md` is
the matching kit for sessions with real people (tasks, what to watch for, a short questionnaire).

Automated tests keep running when their window is covered by other windows, and `KAKA_TEST_QUIET=1`
keeps test windows off-screen (see `scripts/lib/test-env.cjs`).

## What the app keeps on this computer

Next to the error log, in the app's data folder (`%APPDATA%\kakaslides-editor` on Windows):

- `settings.json`: the last export settings, your own export presets, the interface size, the recent
  projects, whether the start screen shows. Delete it to go back to the defaults.
- `backups\<project>-<id>\`: the earlier versions of each saved project, named by when they were saved.
- `library.json` and `library-media\`: your templates, looks and brand kit, and the pictures unpacked
  from library files you imported (an exported `.kakalib` now carries its pictures inside).

**Updates.** The app only looks for a newer version when it has been given an address: put
`"kakaslides": { "updateFeed": "https://…/latest.json" }` in `package.json` before building, and host a
small file there such as `{ "version": "2.14.0", "url": "https://…/download", "notes": "What is new" }`.
The app then checks once a day and says when a newer version is out, with a button that opens the
download page. Nothing is downloaded or installed by the app itself. Without the address nothing is
contacted, and About says so.

## When something goes wrong

- **Error log.** Errors, and the last steps before each one (which button, which shortcut; never what you
  typed, and no file contents), are written to a small file on your computer. **File menu → Show the error
  log** opens its folder. Nothing is sent anywhere; attach the file when you report a problem. Native
  crashes also leave a dump in Electron's crash folder.
- **If the editor's screen breaks**, a page says so and **Reload the editor** brings it back; if the window
  itself dies, a dialog offers to reopen it. Either way, choose **Restore it** on the message at the top:
  work is autosaved every few seconds.

## How export works

Every frame is drawn by the same renderer the preview uses, so what you scrub is what you get.
Output is H.264 (BT.709, yuv420p, faststart) plus AAC 48 kHz. The music, voice and SFX are mixed
offline with a safety limiter, so the audio is sample-accurate with the video.

Exports are built to be fast on any computer, not just ones with a big graphics card:

- **The picture is converted on the graphics chip.** For MP4, each frame is turned into YUV 4:2:0
  (the format H.264 stores) by a small WebGL shader, so 2.7× less data leaves the window and FFmpeg
  has nothing to convert. Any computer with WebGL 2 does this; without it, frames go as RGBA as before.
- **Frames go to FFmpeg over a direct channel** (a MessagePort), with a few in flight at once, so the
  next frame is drawn while the last one is being encoded.
- **The audio is mixed while the frames are drawn**, and added to the finished picture at the end
  without re-encoding it. A short range decodes only its part of a long voiceover.
- **Hardware encoding when it works.** At start-up Kakaslides tries a tiny test encode with each
  graphics-card encoder FFmpeg knows for this system (NVIDIA NVENC, AMD AMF, Intel Quick Sync, Apple
  VideoToolbox) and offers the first one that works under Export → Encoder. Everything else uses the
  software encoder (x264), which works everywhere. If a hardware encoder fails part-way, the export is
  redone with x264, to the same file, and that encoder isn't used again until the app restarts.
  Archive quality always uses x264.
- **Static stretches are sent once and repeated**, and identical cards are cached, so long holds and
  flash sequences cost almost nothing.

**The file is built next to where it will go.** The export works in a folder beside the destination and
moves the finished file into place in one step, so a big export needs its size once, on the drive you
picked, and a failed or stopped export never damages a file you chose to overwrite. Before it starts,
the free space is checked against a generous estimate, and a full disk is reported as a full disk.

**The Export page** (the Export button, or `Ctrl/Cmd + E`) shows the frame under the playhead as it will
be written, and what the file will be: range, length, size, an upper figure for the file size and, once
you have exported something similar, about how long it will take.

- **Presets**: YouTube 1080p, YouTube 4K, Shorts / Reels / TikTok (9:16), Draft, Best quality, Transparent
  overlay, and your own (**Save these settings as a preset…**). The last settings are remembered.
- **Shape**: export in another shape than the project's, for this export only. With **Selected slides**
  under Range (Shift-click a stretch of slides on the timeline first), that is a vertical Short cut from
  part of a wide video, without rebuilding anything.
- **Sound in the file**: untick Voiceover, Music or Sound effects for a version without it. When the
  project has both a voiceover and music, the page measures them and warns when the music is less than
  17 dB under the voice, with one button that sets it 20 dB under (the usual place for music under
  narration; **Set from the voiceover** in the Music panel does the same). **Even out the loudness for
  YouTube** turns the whole mix up or down to −14 LUFS, the level YouTube plays at, without squashing it.
- While a video exports the editor is locked and a progress window stays in front (percentage, time so
  far, time left). The taskbar button shows the progress too.

**Export queue.** Set up an export and press **Add to queue…** instead: you choose where the file goes,
and Kakaslides keeps a copy of the project as it is right then. Queue as many as you like (other formats,
sizes, selected slides, from the playhead), then **Run queue** exports them one after another. Failed
items stay in the list with the reason; cancelling keeps the rest waiting.

## Credits

- **Kakaslides, the original project: [branlok/kakaslides](https://github.com/branlok/kakaslides) by
  [branlok](https://github.com/branlok).** This editor started from that code and its card style. The
  idea, the look of the cards and the name are branlok's; the video editing built on top is this
  repository's.
- **Sound effects**: recordings by Joseph Sardin, [BigSoundBank.com](https://bigsoundbank.com), CC0. The
  full list is in [`scripts/sfx/CREDITS.md`](scripts/sfx/CREDITS.md).
- **Fonts**, bundled through [Fontsource](https://fontsource.org): IBM Plex Sans, Shippori Mincho, Yuji Mai,
  Noto Serif Display, Charm, Handjet and Silkscreen, each under its own open font licence.
- **Engines**: [Electron](https://www.electronjs.org), [FFmpeg](https://ffmpeg.org) for encoding and
  [Whisper](https://github.com/openai/whisper) for speech-to-text, run on your own computer.
