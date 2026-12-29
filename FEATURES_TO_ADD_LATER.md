# Kakaslides Editor: features list and where each one stands

Updated Dec 29, 2026 (version 2.14.0, on Electron 45). The original list is built, and so is everything
the Dec 21 review turned up, except what is listed under "Still open".

## Still open

- **Testing with people.** The kit is in `docs/user-testing-kit.md`: 8 tasks, what to watch for, the SUS
  questionnaire and how to score it. Still the most useful thing left: everything so far was tested by
  automated runs, not by people.
- **Code signing.** The Windows installer is not signed, so Windows SmartScreen warns the first time
  someone runs it. Needs a code-signing certificate (bought, per year).
- **An address for the update check.** The check is built and tested, and stays off until `package.json`
  has `kakaslides.updateFeed` (see `docs/manual.md`): it needs a place on the web where new versions are put.
- **Installers for Mac and Linux have not been built**, and nobody has used the app on either.
- **Not yet tried on a real laptop**: a small screen at 125 to 150% scaling, a Windows user name with spaces
  or accented letters, and a laptop graphics chip (the fresh Windows test machines have none at all).
- **A licence.** The original Kakaslides has none and neither does this repository; the original author
  is credited in the README, the release page and the About box.
- **Faster GPU read-back for exports**: the one remaining slow step of an export. Left alone because it
  has to be measured on a graphics card to know it helped.
- **Sound is now the slow part of a very long export**: a one-hour video with a voiceover spends most of
  its extra time encoding the sound.
- **From the read-through of the whole codebase (Dec 27):** 44 smaller bugs are known and not fixed yet
  (wrong tooltips, small display glitches, undo quirks, edge cases in hand-edited project files); about
  70 lines of dead code could still be deleted (the rest went on Dec 27) and several duplicated pieces merged; a number of end-to-end
  checks are weaker than their names and the type check does not cover the test files.
- Ideas noticed while building 2.13: a pause-aware music check (how loud the music gets between
  sentences, where ducking lets go); in-and-out marks on the timeline as another way to pick an export
  range; a list of earlier versions inside the app instead of a file dialog.

## Done in 2.14.0 (Dec 29, 2026): the Cultivation Pack, themes, timeline and panels

- **Themes**: File → Theme offers Dark (unchanged, the default), Light and Rose (off-white panels, a
  lavender stage, violet for whatever is switched on). The slides and exports look the same in each.
- **348 lines of dead code deleted**, with no change in how the app behaves.
- **Cultivation pack, part one**: motion graphics for heavenly tribulation, breakthrough beam, formation
  array, flying swords and qi aura; an Everyday group (petals, leaves, rain, snow, fireflies, sky lanterns,
  steam, sunbeams); and six transitions (sword slash, ink bleed, lightning strike, mist, formation circle,
  talisman burn).
- **Cultivation pack, part two**: ten more motion graphics (sword-qi crescents, golden core, talisman
  flurry, lotus bloom, ink splash, spirit dragon, rising spirit qi, domain, sect emblem, map with a
  route), four transitions (qi shockwave, scroll unroll, mirror shatter, petal storm), five text
  animations (brush on, seal stamp, burn in, jade shimmer, qi pulse), two camera moves (impact zoom,
  heavenly descent), three looks (ink wash, scroll border, gold leaf) and five cards (technique,
  breakthrough, versus, sect emblem, map with a route), and six sounds from CC0 recordings (gong, temple
  bell, sword unsheathe, thunder, wind chimes, string pluck; the pluck stands in for a guqin, for which
  no CC0 recording was found).
- **Editor quality of life, batch 1**: track headers at the left of the timeline, drag across empty
  timeline to select slides, a right-click menu on slides, copy and paste, and the keys other editors use
  (Q and W, Ctrl+B, = - 0, N, Up and Down).
- **Inspector, Motion & sound tab**: transitions, text animations, camera moves and sounds are tiles in
  view; a transition tile plays when pointed at, a sound plays when chosen, and each group has a Reset.
- **Editor quality of life, batch 2**: Music and Voice rows always shown with drop targets; the lane
  speakers saved with the project and applied to exports; right-click menus on layers, music clips,
  markers and empty timeline; copy, cut, paste and duplicate for a layer or a music clip; double-click
  a slide to type its words; a number you can type beside every slider; fonts as tiles in their own
  face; ornament, jitter and vignette strength side by side.
  Next: selecting several layers or music clips at once, locking a lane, Alt-drag to start the band on
  a slide, and tiles for the rest of the Look tab (pattern, fit, blend, blur).

## Done in 2.13.5 (Dec 27, 2026): fixes

- **Fifteen bugs** found by reading the whole codebase, among them: music at full volume under speech in
  exports, character cards freezing early in exports, Script mode dropping sound files, a settings file
  being overwritten, Ctrl+S on the tier board, and file paths in the error log. See the changelog.
- **MP4 exports** stop encoding a picture again while it stands still (about 4 times faster for still
  cards on a computer with a graphics card, about 9 times without one).

## Done in 2.13.4 (Dec 26, 2026): faster

- **MOV exports** encode a picture once however long it is held (up to about 85 times faster for still cards).
- **Video backgrounds** are read in order during an export (about 7 times faster, and no more late frames).
- **The Export page's sound check** listens only to the parts it needs (about 14 times sooner on an hour).
- **The timeline** redraws only what changed (full-speed playback with 3,000 slides).
- **Voiceovers and songs** are measured while they are decoded, outside the window (no freeze, far less memory).
- **Speech-model downloads** continue after a dropped connection.

## Done in 2.13.2 and 2.13.3 (Dec 25, 2026): out in public

- **On GitHub**, with a release page that carries the Windows installer.
- **One-click Windows installer** (`Kakaslides-Editor-Setup-<version>.exe`): installs for the current user,
  adds Start menu and desktop shortcuts, starts the app. The app's own icon shows on the window, the
  taskbar, the shortcuts and the installer.
- **Nothing else to install**: the installer carries the Microsoft Visual C++ runtime the speech engine
  needs, so captions work on a computer that never had it.
- **Fresh Windows test** (GitHub Actions, on every push): two new Windows machines with no graphics card
  (the Windows 10 and Windows 11 generations) build the installer, install it, start the app, export a
  video and make captions, once more with the computer's own runtime hidden, then run 17 end-to-end suites.

## Done in 2.13.1 (Dec 23, 2026)

- **Nebula** motion effect (Add → Motion → Space): clouds of coloured gas drifting over a starfield, from
  two colours, an amount and a seed.

## Done in 2.13.0 (Dec 23, 2026): the review list

Problems found on Dec 21, all fixed:

1. **Exports were written to the system's temp folder, then copied.** Now built next to the destination
   and moved into place; free space is checked first; a full disk says so.
2. **A missing picture, video or song could only be fixed by hand.** File → Find missing files: one by
   one, or all at once from the folder they are in now.
3. **Export settings started over at every launch.** Remembered, with presets.
4. **One slot for unsaved work.** Recent projects on the start screen; the version before each save is
   kept (File → Open an earlier version).
5. **Shortcuts were only in the README.** In the app: File menu, start screen, `?`.
6. **No version number or update check.** About box; update check for builds given an address.

Features, in the order they were listed:

1. **Loudness**: the music measured against the voice, a warning on the Export page with a one-click
   fix, "Set from the voiceover" in the Music panel, "Even out the loudness for YouTube" (−14 LUFS).
   On a real 12-minute project it measures the music at 15 dB under the voice, which is what was heard as
   too loud, so the warning starts at 17.
2. **Missing files** and **Collect files into the project folder**.
3. **Start screen** with recent projects, templates, the sample and the shortcut list.
4. **Export presets and memory**, with an upper file size and a time estimate.
5. **Safer export files.**
6. **A vertical cut from a range**: Shape → 9:16 with Range → Selected slides.
7. **About box, version, update check.** (Code signing: see above.)
8. **Interface size** (100 / 115 / 130%) and **keyboard on the timeline** (move and trim the selected
   slide, one Tab stop, each slide described for a screen reader).
9. Smaller: **each song keeps its own tempo** for the BPM grid; **library files carry their pictures**;
   **shrink to fit** on any text layer.

## Done in 2.12.0 (Dec 21, 2026)

- **Export page** in place of the Export menu: preview of the frame, what will be written, settings in
  groups (Video file, Sound in the file, Queue, Pictures).
- **The editor locks while a video exports**: a dialog in front with percentage, time so far, time left
  and frame count; cancel asks first; the result stays up with "Show in folder". Progress on the taskbar
  button; closing the window during an export asks first.
- **Sound in the file**: untick Voiceover, Music or Sound effects for a version without it.
- **Small windows**: no overlap under the preview; the window fits a 614-pixel-high screen.

## Done in 2.11.0 (Dec 21, 2026)

- **13. Faster exports + export queue.** A 12-minute video at 1080p: about 12 min before, now
  2 min 32 s with the graphics card on Electron 45 (3 min 30 s with the software encoder on Electron 33).
  Works on any computer: hardware encoding is used only if a test encode works, with fallback to x264.
- **15. More than one music track.** Music clips on the timeline with trims, splits, fades and crossfade.
- **16. Simpler panels.** One list of panels on the Text tab.
- **5. Chapter cards from a list.**
- **8. Your own templates, saved looks and a brand kit.**
- **12. YouTube thumbnail** slide, sticker outline for cut-outs, 1280×720 JPG export.
- **17. Fix captions from your script.**
- **19. Error log in the app** and a way back from a broken screen or a dead window.
- **18. First-time-user walkthrough.** Run with `scripts/walkthrough/`; ten findings, the important ones fixed.
  The three left over were fixed after: click the empty scene on the preview to pick its picture, the
  thumbnail slide's block on the timeline shows its layers, and the file dialogs say what they are for.
- **Installer.** `npm run build:win` works on Electron 45. The installer went from 357 MB to 194 MB
  (564 MB installed instead of 1 GB) by leaving out build-only font packages, the browser copy of the
  speech engine, and the speech engine for other systems.
- **21. Rare Chromium crash.** Gone since Electron 45 (30 chaos runs of 250 actions, none crashed; it was
  about 1 in 10 on Electron 33).

## Done earlier

1 voiceover + auto-captions (2.2.0); 2 time slides to the narration (2.3.0); 3 transparent export (2.4.0);
editor redesign (2.5.0); 4 character cards and tier lists (2.6.0); 6, 7, 9, 10, 11, 14 layers, keyframes,
text styling, own sound effects, per-slide export, markers and J/K/L (2.7.0); motion graphics, calmer Add
drawer, resizable panels (2.10.0); chaos test and its 8 fixes (2.10.1).

## How it is tested

- Unit tests: 218.
- 23 end-to-end suites that drive the real UI and check the output files: export, captions, narration,
  transparent, cards, batch, queue, hwfallback, panels, extras, crashlog, music, brand, listen, exportui,
  files, startup, tempo, clips, held, themes, qol, effects. All but the listening test run on two fresh Windows machines on every push.
- Listening test (`npm run e2e:listen`): records the sound the preview really plays and measures it:
  no gap or click at a split, a smooth crossfade, clips starting and stopping on time, playhead in sync.
- Packaged-app check (`npm run smoke:packaged`): starts the built app as on a first launch (start
  screen), exports from the Export page, transcribes a recording, and checks the files. Passes on the
  2.13.0 installer build.
- Chaos test (`npm run chaos`): random use with invariant checks and a save → reopen comparison.
- Walkthrough driver (`scripts/walkthrough/`): use the app through screenshots, mouse and keyboard only.
