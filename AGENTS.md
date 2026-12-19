# AGENTS.md — Scales & Arpeggios Practice Studio

Auto-loaded into every Hermes chat (and other agents) working in this folder.
This file is the durable rulebook; **STATUS.md is the live state** — read it
first and update it in the same commit as any ship.

## Orientation (do this first, every session)

1. Read `STATUS.md` — current version, in-flight work, known issues.
2. Run `git log --oneline -10` and `git status -sb` before touching anything.
3. If STATUS.md shows work "in flight" in another chat, do not duplicate it.

## Source of truth

- The repo is the single source of truth; chat transcripts are evidence, not records.
- External audit findings get IDs (e.g. `AG-2-03`); the fixing chat puts the ID
  in the commit message so "is it done?" = `git log --grep <ID>`.

## Ship discipline (per task)

1. Diagnose → fix in `src/` → add a regression check.
2. **Prove the regression check**: temp-revert the fix →
   `python3 build.py --skip-tests` → confirm the new check FAILS → restore →
   full gate green.
3. `python3 build.py --bump patch` (updates VERSION.txt, rebuilds, archives).
4. Commit + `git push origin main`.
5. Update STATUS.md (version, ship table, in-flight section).
6. Refresh the backup zip when a version ships; note its version in STATUS.md.

## Build & test

- `python3 build.py` — full 19-suite jsdom gate; any suite failure fails the build.
- `python3 build.py --skip-tests` — build only (used for revert proofs).
- `python3 build.py --bump patch|minor|major [--push]` — version bump + ship.
- `ONLY=<letter> node tests/unexplored_test.js` — run a single part (A–Z).
- In tests: `pump()` advances only the audio clock; real-time `setTimeout`
  behavior needs `wait(ms)`.

## Rules

- One task at a time. No parallel ships to `main` — sequential handoff, or
  separate branches merged one at a time.
- Never commit secrets; never force-push; never delete branches, tags, or releases.
- `tests/extract_backup_src.js` is a helper, not a suite (the gate has 19 suites).
- Release tagging is paused after v1.0.3 — ship commit+push only unless asked.

## Layout

- `src/` — app modules: app.js, theory.js, audio.js, bass.js, fretboard.js,
  styles.css, template.html
- `tests/` — 19 jsdom suites + `unexplored_test.js` (exploration, Parts A–Z)
- `build.py` — build gate · `archive/` — per-build snapshots (not backed up;
  git history covers them) · `Scales_and_Arpeggios.html` — built artifact
- Remote: `git@github.com:mshapiro222-cpu/scales-and-arpeggios-trainer.git`
- NAS mapping: `\\Mike-NAS\hermes-interactive\workspace` ↔ `/workspace`
