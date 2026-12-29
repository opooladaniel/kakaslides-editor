# Kakaslides Editor

A desktop video editor for animated title cards, transitions and web-novel slideshows, made for YouTube commentary.

**[Download for Windows](https://github.com/opooladaniel/kakaslides-editor/releases/latest)** · [Manual](docs/manual.md) · [Changelog](CHANGELOG.md)

![The editor playing five animated title cards, with the playhead moving along the timeline](docs/screenshots/demo.gif)

Built on [Kakaslides](https://github.com/branlok/kakaslides) by [branlok](https://github.com/branlok), the web app for Monogatari / Shaft-style cards.

## New in 2.14: the Cultivation Pack

![The Cultivation Pack title, then a formation array, a golden core, a domain, a mirror-shatter transition, a technique card and a breakthrough card](docs/screenshots/cultivation-pack.gif)

Built in for cultivation and fantasy web-novel videos:

- **15 motion graphics:** tribulation lightning, formation array, flying swords, golden core, spirit dragon, lotus bloom, a domain that drains the colour around it, a sect emblem, a map with a route that inks itself, and more.
- **10 transitions:** sword slash, ink bleed, lightning strike, mist, talisman burn, qi shockwave, scroll unroll, mirror shatter, petal storm, formation circle.
- **5 text animations, 2 camera moves and 3 looks:** brush on, seal stamp, impact zoom, ink wash, gold leaf and others.
- **5 cards:** technique, breakthrough, versus, sect emblem, map with a route.
- **6 sounds:** gong, temple bell, sword unsheathe, thunder, wind chimes, string pluck.

**[Watch the 43-second trailer](https://github.com/opooladaniel/kakaslides-editor/releases/download/v2.14.0/Cultivation-Pack-Trailer.mp4)** (made in the app).

Also in 2.14: Light and Rose themes, named lanes on the timeline, right-click menus, drag to select, and numbers you can type beside every slider. See the [changelog](CHANGELOG.md).

## Highlights

- **Animated cards:** text animations, camera moves, transitions and 51 motion graphics, from embers and nebulas to tribulation lightning and falling petals.
- **Layers and keyframes:** put text, images and effects over any number of cuts, then move, scale, rotate and fade them.
- **Sound that lines up:** crossfade songs, snap cuts to the beat and lower the music while you speak.
- **Captions on your own computer:** Whisper makes word-timed captions from your voiceover, and can time slides to it.
- **Web-novel tools:** character cards, tier lists, chapter cards from a list and YouTube thumbnails.
- **Export:** MP4, GIF, PNG, or transparent MOV and WebM for DaVinci Resolve and Premiere. Up to 4K, in 16:9, 9:16 or 1:1.

| Card styles | Tier lists |
|---|---|
| ![Twelve card styles, from colour cards to vertical Japanese text](docs/screenshots/kakaslides-features.png) | ![Ranking characters from S to D on the tier board](docs/screenshots/tier-board.png) |

## Install

**Windows 10 or 11 (64-bit):** download the installer from the [latest release](https://github.com/opooladaniel/kakaslides-editor/releases/latest) and double-click it. It isn't code-signed, so Windows may warn you the first time: click **More info**, then **Run anyway**.

**Mac and Linux:** there's no installer yet, so run it from source.

## Run from source

You need [Node.js](https://nodejs.org) 22.

```bash
git clone https://github.com/opooladaniel/kakaslides-editor.git
cd kakaslides-editor
npm install
npm run dev
```

Build scripts, tests and the chaos test are in [docs/development.md](docs/development.md).

**Built with** Electron, React, TypeScript, Vite, Zustand, FFmpeg and Whisper.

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
