# STATUS — Scales & Arpeggios Practice Studio

> **Orientation file.** Any chat or agent working on this repo should READ this
> first and UPDATE it in the same commit as any ship. The repo is the single
> source of truth; chat transcripts are evidence, not records.

**Last updated:** 2026-12-19 (independent audit: dead-code cleanup)
**Current version:** v1.5.23 (`157c706`)
**Tree:** clean · **GitHub:** `origin/main` in sync · **Gate:** 19/19 suites green
**Backup:** `/workspace/Scales & Arpeggios BACKUP v1.5.23.zip` (8.9 MB, 578 files at creation, integrity-verified; excludes `node_modules` + `archive/`, includes `.git`)

---

## In flight

**(none)**

## Known issues / deferred

- Release **tagging** was abandoned after `v1.0.3` (~60 releases shipped
  commit+push only). Intentional; resume only on request.
- No CHANGELOG.md by design — `git log` + this file carry the history.
- `unexplored_test.js` now spans Parts A–Z (26 parts, **697 checks**). The
  `ONLY=<letter>` env var runs a single part; `pump()` advances only the audio
  clock — real-time `setTimeout` waits need `wait(ms)`.

## Working agreements (how this project ships)

1. **One task at a time, with an ID.** External audit findings get IDs
   (e.g. `AG-2-03`); one prompt per finding; the fixing chat puts the ID in
   the commit message. "Is it done?" = `git log --grep <ID>`.
2. **No parallel ships to `main`.** Sequential handoff between chats, or
   separate branches merged one at a time.
3. **Ship discipline per task:** diagnose → fix in `src/` → regression check
   proven by temp-revert (revert → rebuild `--skip-tests` → confirm FAIL →
   restore → full gate green) → `python3 build.py --bump patch` → commit →
   push → **update this file**.
4. **Backup refresh** whenever a version ships; note the backup's version
   here so staleness is obvious.

---

## Recently shipped (newest first)

| Version | Commit | Date (UTC) | Chat | What |
|---|---|---|---|---|
| v1.5.23 | `157c706` | 12-19 | CHAT F | **Independent audit — dead-code cleanup, no behavior change**: removed never-called `letterIndex`/`spellWithLetter`/`chordPositions`/`nearestScaleTone`, unused `DEGREE_NUMS`/`DEGREE_LOWER`, `cagedSpans`, the ignored `span` param of `scaleShapes`, the no-op `saveSettings` + 47 call sites, legacy `state.shapeSpan`; unexported `applyMixer`/`isRunning`/`bassMidiForPc`/`INTERVAL_COLORS`; test call sites + stale comments updated. No runtime bugs found (scheduler/bass/reset paths reviewed) |
| v1.5.22 | `27ddd01` | 12-19 | CHAT F | **Settings persistence removed** (user request): app always boots from factory defaults; `saveSettings()` is now a no-op; persistence_test.js rewritten as a no-persistence suite; unexplored Parts A/J2/L/T2/D-7/W3/X reworked off storage seeds |
| v1.5.21 | `6a0b239` | 12-19 | CHAT C | Cycle banner restart/loop-boundary desync fixes; in-scale Bass 'follow' on Scales tab; custom-pattern MIDI re-sort on tuning change; all-board highlight timer clearing (Part Z, 34 checks) |
| v1.5.20 | `d26e20b` | 12-19 | CHAT B | Settings sanitization hardened: prototype-chain keys, array coercion, off-board frets; `clampBpm` API coercion; `generateBar` own-property guard |
| v1.5.19 | `c54ef0b` | 12-19 | CHAT B | Scheduler catch-up storm guard; WebAudio ensureContext/resume hardening; per-board highlight timers; onStep beatPos units; button-focus shortcuts |
| v1.5.18 | `bfcd4a0` | 12-19 | CHAT B | swing/droneTone persistence desyncs; 'strings' drone ensemble; metro noise truncation; Stop drone sync |
| v1.5.17 | `f5ead3b` | 12-18 | CHAT B | Fretboard focusRect 1-fret shift; tuning-accurate open-string labels; dynamic custom-pattern MIDI |
| v1.5.16 | `9a8b389` | 12-18 | CHAT A | Count-in fixed so multi-bar loops play every bar of loop 0 (Part D) |
| v1.5.15 | `6ffbe7c` | 12-18 | CHAT A | Diatonic VII chords; fretboard spelling alignment; bb7 colour |
| v1.5.14 | `77ebb72` | 12-18 | CHAT A | Cycle banner position derived from transport clock |
| v1.5.13 | `55e3f4a` | 12-18 | CHAT A | Three Diatonic Cycle defects + Part T regression |
| v1.5.12 | `c09dc06` | 12-18 | CHAT E* | hideOutside differential rendering oracle (Part S) |
| v1.5.11 | `d4b0f45` | 12-18 | CHAT E* | belowRoot round-trip identity (Part R) |
| v1.5.10 | `ef956fd` | 12-18 | CHAT E* | Live display surfaces: legends, info strips, swingWrap (Part Q) |
| v1.5.9 | `31eed19` | 12-18 | CHAT E* | Fix stale cycle banner on order/bars change mid-play (Part P) |
| v1.5.8 | `da36f8f` | 12-18 | CHAT E* | Fix stale clamp sliders across tabs (`clampUI` registry + `syncClampUI`); arpeggio pattern editing (Part O) |
| v1.5.7 | `6118b22` | 12-18 | CHAT E* | Fretboard audition clicks + bass board clicks (Part N) |
| v1.5.6 | `26d941a` | 12-18 | CHAT E* | Drone retune live on key change (Part M) |
| v1.5.5 | `27639ee` | 12-18 | CHAT E* | Tuning sanitizer rejects 'bass'; unified shape-picker predicate (Part L) |
| v1.5.4 | `3dfcab3` | 12-18 | CHAT E* | Shape-selector dead-end fix (`shapesForUI`) (Part K) |
| v1.5.3 | `9b635d3` | 12-18 | CHAT E* | Clamp sliders, bass board, slider BPM, edit-mode boot (Part J) |

\* CHAT E = the original exploration chat (Parts A–S); its own transcript is
not exported — the version/commit trail above is authoritative.

## Earlier history (abridged)

- **v1.5.0–v1.5.2** (`cb17ab8`→`cbe5e40`): settings sanitizer, speed-trainer
  ceiling feedback, cycle-banner boot fix, random-order reshuffle, keyboard
  shortcut guards, mixer mute sync.
- **v1.4.x**: drone tones, Shape/Position customization, rhythm chaos harness.
- **v1.3.x**: C-shape region, full 5-shape CAGED parity.
- **v1.0.x–v1.2.x**: initial build, CAGED system, adversarial review fixes
  (D1–D11), spelling/respelling fixes, open-string pitch fixes.

## Source-of-truth pointers

- **Rules:** `AGENTS.md` (auto-loaded into every chat in this project).
- Build: `python3 build.py` (19-suite gate) · `--bump patch|minor|major` ·
  `--push` · `--skip-tests`
- Remote: `git@github.com:mshapiro222-cpu/scales-and-arpeggios-trainer.git`
- Tests live in `tests/`; built artifact is `Scales_and_Arpeggios.html`;
  per-build snapshots in `archive/` (not backed up — git history covers them).
- NAS mapping: `\\Mike-NAS\hermes-interactive\workspace` ↔ `/workspace`.
