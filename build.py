#!/usr/bin/env python3
"""
Ultimate Guitar Scale & Arpeggio Practice Studio — build & release script.

Usage:
  python build.py                 Build Scales_and_Arpeggios.html (v from VERSION.txt)
  python build.py --bump patch   Bump VERSION.txt (patch|minor|major), then build
  python build.py --push         Build, archive old HTML, git commit + push to main

Build inlines src/styles.css and src/*.js into src/template.html, producing a
single self-contained Scales_and_Arpeggios.html that runs from file:// with no
server or internet connection. Prior compiled versions are archived automatically
into archive/Scales_and_Arpeggios_v<old>_<YYYYMMDD_HHMMSS>.html.
"""

import argparse
import datetime as _dt
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")
TEMPLATE = os.path.join(SRC, "template.html")
VERSION_FILE = os.path.join(ROOT, "VERSION.txt")
OUTPUT = os.path.join(ROOT, "Scales_and_Arpeggios.html")
ARCHIVE = os.path.join(ROOT, "archive")

PLACEHOLDERS = {
    "/*__CSS__*/": os.path.join(SRC, "styles.css"),
    "/*__THEORY_JS__*/": os.path.join(SRC, "theory.js"),
    "/*__BASS_JS__*/": os.path.join(SRC, "bass.js"),
    "/*__AUDIO_JS__*/": os.path.join(SRC, "audio.js"),
    "/*__FRETBOARD_JS__*/": os.path.join(SRC, "fretboard.js"),
    "/*__APP_JS__*/": os.path.join(SRC, "app.js"),
    "/*__VERSION__*/": None,    # stamped from VERSION.txt
    "/*__BUILDDATE__*/": None,  # stamped at build time
}


def read_version():
    with open(VERSION_FILE, "r", encoding="utf-8") as f:
        return f.read().strip()


def write_version(v):
    with open(VERSION_FILE, "w", encoding="utf-8") as f:
        f.write(v + "\n")


def bump_version(v, kind):
    m = re.match(r"^(\d+)\.(\d+)\.(\d+)$", v)
    if not m:
        sys.exit(f"VERSION.txt does not contain a semver triple: {v!r}")
    major, minor, patch = (int(x) for x in m.groups())
    if kind == "major":
        major, minor, patch = major + 1, 0, 0
    elif kind == "minor":
        minor, patch = minor + 1, 0
    elif kind == "patch":
        patch += 1
    else:
        sys.exit(f"Unknown bump kind: {kind}")
    return f"{major}.{minor}.{patch}"


def archive_previous(old_version=None):
    """Copy the existing compiled HTML into archive/ before overwriting.

    old_version: the version the EXISTING OUTPUT was built with. Callers
    that bump VERSION.txt first must pass the pre-bump version here —
    reading VERSION.txt afterwards would label the archive with the new
    version while it contains the old build (observed: a v1.0.3 build
    archived as "v1.0.4", breaking rollback provenance)."""
    if not os.path.exists(OUTPUT):
        return None
    if old_version is None:
        old_version = read_version()
    os.makedirs(ARCHIVE, exist_ok=True)
    stamp = _dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = os.path.join(ARCHIVE, f"Scales_and_Arpeggios_v{old_version}_{stamp}.html")
    shutil.copy2(OUTPUT, dest)
    return dest


def build():
    version = read_version()
    build_date = _dt.datetime.now().strftime("%Y-%m-%d %H:%M")

    with open(TEMPLATE, "r", encoding="utf-8") as f:
        html = f.read()

    for placeholder, path in PLACEHOLDERS.items():
        if path is None:
            value = version if "VERSION" in placeholder else build_date
        else:
            with open(path, "r", encoding="utf-8") as f:
                value = f.read()
        if placeholder not in html:
            sys.exit(f"Template is missing placeholder {placeholder}")
        html = html.replace(placeholder, value)

    # Sanity: no unresolved placeholders remain.
    leftover = re.findall(r"/\*__[A-Z_]+__\*/", html)
    if leftover:
        sys.exit(f"Unresolved placeholders after inlining: {leftover}")

    with open(OUTPUT, "w", encoding="utf-8") as f:
        f.write(html)

    size_kb = os.path.getsize(OUTPUT) / 1024
    print(f"Built Scales_and_Arpeggios.html  (v{version}, {build_date}, {size_kb:.1f} KB)")
    return version


def git(*args, check=True):
    result = subprocess.run(
        ["git"] + list(args), cwd=ROOT, capture_output=True, text=True
    )
    if check and result.returncode != 0:
        sys.exit(f"git {' '.join(args)} failed:\n{result.stderr.strip()}")
    return result


# Regression suites run against the freshly built HTML (and, where noted,
# the src/ tree). Order: fast source-level checks first, slow stress tests
# last. Each suite exits non-zero on any failed check.
TEST_SUITE = [
    "tests/smoke_test.js",
    "tests/probe_spelling.js",
    "tests/dom_test.js",
    "tests/pattern_audit.js",
    "tests/regression_adversarial.js",
    "tests/exhaustive_shapes_test.js",
    "tests/tuning_table_test.js",
    "tests/table_audit_test.js",
    "tests/render_audio_consistency_test.js",
    "tests/bass_wiring_test.js",
    "tests/persistence_test.js",
    "tests/random_pattern_test.js",
    "tests/live_switch_test.js",
    "tests/scheduler_stress_test.js",
    "tests/cycle_and_labels_test.js",
    "tests/subdivision_timing_test.js",
    "tests/custom_pattern_test.js",
    "tests/rhythm_chaos_test.js",
    "tests/unexplored_test.js",
]


def run_tests():
    """Run the regression suite; returns a list of (suite, last-line) failures."""
    node = shutil.which("node")
    if not node:
        sys.exit("node not found on PATH — cannot run the test suite "
                 "(use --skip-tests to override)")
    failures = []
    for t in TEST_SUITE:
        path = os.path.join(ROOT, t)
        if not os.path.exists(path):
            print(f"  [FAIL] {t}: missing test file")
            failures.append((t, "missing test file"))
            continue
        result = subprocess.run([node, path], cwd=ROOT,
                                capture_output=True, text=True)
        lines = (result.stdout or "").strip().splitlines()
        last = lines[-1] if lines else "(no output)"
        if result.returncode == 0:
            print(f"  [PASS] {t}: {last}")
        else:
            print(f"  [FAIL] {t}: {last}")
            failures.append((t, last))
    return failures


def push(version):
    """Archive old HTML (done in build flow), commit and push to main."""
    # Ensure repo initialized with the expected remote.
    if not os.path.exists(os.path.join(ROOT, ".git")):
        git("init", "-b", "main")
        git("remote", "add", "origin",
            "https://github.com/mshapiro222-cpu/scales-and-arpeggios-trainer.git")
    else:
        remotes = git("remote", check=False).stdout.split()
        if "origin" not in remotes:
            git("remote", "add", "origin",
                "https://github.com/mshapiro222-cpu/scales-and-arpeggios-trainer.git")

    git("add", "-A")
    status = git("status", "--porcelain").stdout.strip()
    if status:
        git("commit", "-m", f"v{version}: update Scale & Arpeggio Practice Studio")
    else:
        print("Nothing to commit.")
    branch = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    print(f"Pushing {branch} to origin...")
    git("push", "-u", "origin", branch)
    print("Pushed.")


def main():
    parser = argparse.ArgumentParser(description="Build & release the practice studio.")
    parser.add_argument("--bump", choices=["patch", "minor", "major"],
                        help="Bump VERSION.txt before building")
    parser.add_argument("--push", action="store_true",
                        help="Archive old HTML, build, commit and push to GitHub main")
    parser.add_argument("--skip-tests", action="store_true",
                        help="Do not run the regression suite after building")
    args = parser.parse_args()

    if args.bump:
        old = read_version()
        new = bump_version(old, args.bump)
        write_version(new)
        print(f"VERSION.txt: {old} -> {new}")

    archived = archive_previous(old if args.bump else None)
    if archived:
        print(f"Archived previous build -> {os.path.relpath(archived, ROOT)}")

    version = build()

    if not args.skip_tests:
        print(f"Running regression suite ({len(TEST_SUITE)} suites)...")
        failures = run_tests()
        if failures:
            print(f"\nTEST SUITE FAILED ({len(failures)} of {len(TEST_SUITE)} suites):")
            for t, last in failures:
                print(f"  - {t}: {last}")
            sys.exit("Build rejected: fix the failing tests before releasing. "
                     "The previous build is preserved in archive/. "
                     "(--skip-tests overrides)")
        print("Test suite passed.")
    else:
        print("Tests skipped (--skip-tests).")

    if args.push:
        push(version)


if __name__ == "__main__":
    main()