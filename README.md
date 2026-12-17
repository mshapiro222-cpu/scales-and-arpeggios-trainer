# Ultimate Guitar Scale & Arpeggio Practice Studio

A fully offline, single-file practice studio for guitar and bass: scale and
arpeggio library, diatonic "Key Walkthrough" mode, SVG fretboard with
interval color-coding and live note lighting, a Web Audio engine with
straight/swing timing, a bassline player, drone, metronome and a per-channel
mixer. No dependencies, no internet — open the built HTML and play.

## Open the app

Open `Scales_and_Arpeggios.html` in any modern browser (double-click it, or
drag it into a browser window). It runs entirely from `file://`.

> Audio starts on the first click/keypress (browser autoplay policy). Hit
> **▶ Play** or press **Space**.

## What's inside

- **Scales tab** — 20 scales across 4 groups (Major & Modes, Minor & Jazz
  Minor, Pentatonic & Blues, Symmetrical & Exotic) with formula + note list.
- **Arpeggios tab** — 24 arpeggios: triads, 7th chords, extended & altered,
  with chord-tone breakdown.
- **CAGED shapes** — scales and arpeggios are divided into playable
  positions within a selectable fret window (3–6 frets). Pick a shape or let
  Auto choose the one closest to the middle of the neck; drills run
  root-first from the low strings up to the high e and back. Notes outside
  the active shape are dimmed on the fretboard.
- **Diatonic Cycle tab** — pick a key, harmony (Major / Natural Minor /
  Harmonic Minor) and depth (7ths / Triads); the app walks all 7 diatonic
  arpeggios with a large NOW PLAYING / UP NEXT banner, beat progress bar,
  progression strip, and ascending / descending / circle-of-4ths / random
  orders at 1, 2 or 4 bars per chord.
- **Fretboards** — 6-string guitar (E Standard, Eb Standard, Drop D; frets
  0–22) and optional 4-string bass fretboard (0–20), drawn in standard tab
  orientation (highest string on top). Interval color legend,
  Note Names / Intervals label toggle, click any fret to hear it, glowing
  active-note pulses synced to playback, and a neck-focus clamp (sliders +
  presets) that also restricts the playback engine to the visible window.
- **Rhythm engine** — 40–240 BPM (slider, numeric entry, tap tempo),
  Straight/Swing toggle with 58% / 66.7% / 72% swing ratios, quarter/8th/
  triplet/16th subdivisions (swing applies correctly to 8ths and 16ths),
  optional 1-bar count-in, and seven playback patterns (ascending,
  descending, up & down, 3-note and 4-note sequences, random, and CAGED
  shape drills).
- **Band** — five guitar tones, six bassline patterns (Root, Root–5th,
  Walking, Funk/Syncopated, Arpeggio Follow, Pedal) locked to the same swing
  grid and following chord changes in Diatonic mode, three bass tones,
  root/power/pad drone with fade in/out, five metronome tones with all-beats
  or 2&4 backbeat feel, and a full mixer (Master, Guitar, Bass, Drone,
  Metronome — volume + mute for each).
- **Speed Trainer** — optional auto BPM ramp (+2 or +5 every N loops).

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Stop |
| `S` | Toggle Straight / Swing |
| `M` | Toggle metronome |
| `D` | Toggle drone |
| `B` | Toggle bass player |
| `G` | Mute / unmute guitar channel |
| `↑` / `↓` | +5 / −5 BPM |

Settings persist in `localStorage` between sessions.

## Source layout

```
src/
  theory.js      scales, arpeggios, diatonic tables, spelling, fret math
  audio.js       Web Audio engine: lookahead scheduler, swing math, tones,
                 drone, metronome, mixer
  bass.js        bassline pattern generator (root, walking, funk, ...)
  fretboard.js   SVG guitar + bass renderers, color coding, note lighting
  app.js         state, UI, sequencer, diatonic cycle, shortcuts, persistence
  styles.css     dark high-contrast studio UI
  template.html  HTML shell with /*__CSS__*/ style placeholders
build.py         build / archive / version / push script
tests/
  smoke_test.js    theory + engine unit tests (run with plain node)
  dom_test.js      jsdom integration test of the built HTML (needs jsdom)
  pattern_audit.js all-pattern sequencing audit (gapless runs, sustains)
archive/         prior compiled HTML versions (automatic)
VERSION.txt      semantic version
```

## Build & release

```bash
python build.py                # build Scales_and_Arpeggios.html from src/
python build.py --bump patch   # bump VERSION.txt (patch|minor|major), then build
python build.py --push         # archive old HTML, build, git commit, push to main
```

The build inlines all CSS/JS into one self-contained HTML file, stamps the
version and build date into the page, and moves any previous compiled HTML
into `archive/Scales_and_Arpeggios_v<old>_<timestamp>.html` before
overwriting. `--push` commits with the version message and pushes to
`git@github.com:mshapiro222-cpu/scales-and-arpeggios-trainer.git` (SSH).

## Verification

```bash
node --check src/theory.js && node --check src/audio.js && \
node --check src/bass.js && node --check src/fretboard.js && node --check src/app.js
python build.py
node tests/smoke_test.js     # theory/engine unit tests (48 checks)
node tests/dom_test.js       # jsdom integration: UI wiring, sequencer, audio graph (47 checks)
node tests/pattern_audit.js  # every pattern gapless + sustains (20 checks)
```

`dom_test.js` loads the built HTML in jsdom with a stubbed AudioContext and
verifies end-to-end behavior: selectors, fretboard orientation, event
generation (steady 8th-note runs, shape-drill ordering), keyboard shortcuts,
and that every scheduled note is wired to the audio destination.