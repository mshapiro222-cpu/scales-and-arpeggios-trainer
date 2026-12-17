/* tuning_table_test.js — regression test for the v1.1.2 pitch-class bug.
 *
 * Bug: TUNINGS.pcs was hand-maintained alongside TUNINGS.midis and had
 * drifted 2 semitones low on the D/G/high-E strings of every tuning.
 * Effects: fretboard dots were mislabeled (G-string fret 7 shown as "C",
 * actually D4), scale shapes contained wrong notes (F#/B in a C-major-
 * pentatonic shape) and missed correct ones (G, C), so runs sounded like
 * "repeated tones" at positions that should differ.
 *
 * This test NEVER derives expectations from theory.js's own tables — every
 * expected value below is hardcoded from real guitar knowledge. */
'use strict';
const fs = require('fs');
const path = require('path');
const THEORY_PATH = process.env.THEORY_PATH || path.join(__dirname, '..', 'src', 'theory.js');
global.window = {};
eval(fs.readFileSync(THEORY_PATH, 'utf8'));
const T = window.SA.Theory;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; console.log('  FAIL: ' + name + (detail ? ' — ' + detail : '')); }
}

/* ---- ground truth, hardcoded (NOT read from the app) ---- */
const GT_MIDI = {
  standard: [40, 45, 50, 55, 59, 64],   /* E2 A2 D3 G3 B3 E4 */
  eb:       [39, 44, 49, 54, 58, 63],   /* Eb2 Ab2 Db3 Gb3 Bb3 Eb4 */
  dropd:    [38, 45, 50, 55, 59, 64],   /* D2 A2 D3 G3 B3 E4 */
  bass:     [28, 33, 38, 43]            /* E1 A1 D2 G2 */
};
const GT_PCS = {
  standard: [4, 9, 2, 7, 11, 4],
  eb:       [3, 8, 1, 6, 10, 3],
  dropd:    [2, 9, 2, 7, 11, 4],
  bass:     [4, 9, 2, 7]
};
const PC_NAMES_SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

/* 1. table integrity: pcs must equal midis % 12 for every string */
console.log('1. TUNINGS table integrity (pcs derived from midis)');
Object.keys(GT_MIDI).forEach(id => {
  const t = T.TUNINGS[id];
  check(id + ' exists', !!t);
  if (!t) return;
  check(id + ' midis match ground truth',
    JSON.stringify(t.midis) === JSON.stringify(GT_MIDI[id]),
    'got ' + JSON.stringify(t.midis));
  check(id + ' pcs match ground truth',
    JSON.stringify(t.pcs) === JSON.stringify(GT_PCS[id]),
    'got ' + JSON.stringify(t.pcs));
  t.midis.forEach((m, i) => {
    check(id + ' string ' + i + ' pcs[i] === midis[i] % 12',
      t.pcs[i] === ((m % 12) + 12) % 12,
      'pcs=' + t.pcs[i] + ' midis=' + m);
  });
});

/* 2. positionsForPc ground truth: C on the G string of standard = fret 5
 *    (the old bug said fret 7, which is actually D4) */
console.log('2. positionsForPc ground truth');
const cPositions = T.positionsForPc('standard', 0, 12); /* pc 0 = C */
const gStringC = cPositions.filter(p => p.string === 3);
check('C on G string found at fret 5', gStringC.some(p => p.fret === 5),
  'G-string C positions: ' + JSON.stringify(gStringC));
check('C on G string NOT at fret 7 (that is D4)', !gStringC.some(p => p.fret === 7));
check('C on G string fret 5 has midi 60 (C4)',
  T.midiForPosition('standard', 3, 5) === 60);
const dPositions = T.positionsForPc('standard', 2, 12); /* pc 2 = D */
check('D on B string at fret 3 (midi 62)',
  dPositions.some(p => p.string === 4 && p.fret === 3) && T.midiForPosition('standard', 4, 3) === 62);
check('D on G string at fret 7 (midi 62) — same pitch as B-string fret 3',
  dPositions.some(p => p.string === 3 && p.fret === 7) && T.midiForPosition('standard', 3, 7) === 62);

/* 3. THE USER SCENARIO: C major pentatonic, standard, shape anchored
 *    A-string fret 3, span 5 (frets 3–7). Expected positions, computed
 *    here from hardcoded ground-truth midis + scale pcs {C,D,E,G,A}:
 *    v1.1.2 also skips duplicate-pitch unisons (B-str f3 = D4 duplicates
 *    G-str f7 = D4; the lower-string position is kept). */
console.log('3. user scenario: C maj pent, anchor A-str f3, frets 3-7');
const PENT_C = [0, 2, 4, 7, 9]; /* C D E G A */
const expected = [];
for (let s = 1; s <= 5; s++) {          /* low E excluded: A-anchor rule drops
                                           its sub-root window notes (G2/A2) */
  for (let f = 3; f <= 7; f++) {
    const midi = GT_MIDI.standard[s] + f;
    if (PENT_C.indexOf(((midi % 12) + 12) % 12) >= 0) expected.push({ string: s, fret: f, midi: midi });
  }
}
/* dedup duplicate pitches: anchor first, then ascending; first position per
 * pitch wins (s3f7 D4=62 kept, s4f3 dropped; a low-E duplicate of the root
 * pitch would be dropped in favor of the anchor) */
const expectedDedup = [];
const seenPitch = {};
expected.sort((a, b) => a.midi - b.midi || a.string - b.string);
for (const p of expected) {
  if (seenPitch[p.midi]) continue;
  seenPitch[p.midi] = true;
  expectedDedup.push(p);
}
/* expected: s1: C3(48) D3(50) E3(52) | s2: G3(55) A3(57) | s3: C4(60) D4(62)
 *           | s4: E4(64) | s5: G4(67) A4(69)  => 10 positions */
check('expected set has 10 positions after dedup', expectedDedup.length === 10, 'got ' + expectedDedup.length);

const shapes = T.scaleShapes('standard', 0, T.SCALE_BY_ID['maj_pent'].semis, 5);
const target = shapes.find(sh => sh.anchorString === 1 && sh.anchorFret === 3);
check('shape anchored A-string fret 3 exists', !!target);
if (target) {
  const got = target.positions.map(p => p.string + ':' + p.fret).sort();
  const want = expectedDedup.map(p => p.string + ':' + p.fret).sort();
  check('shape positions match ground truth exactly',
    JSON.stringify(got) === JSON.stringify(want),
    'got ' + got.join(' ') + '\n       want ' + want.join(' '));
  target.positions.forEach(p => {
    check('position s' + p.string + 'f' + p.fret + ' midi consistent',
      p.midi === GT_MIDI.standard[p.string] + p.fret,
      'midi=' + p.midi);
    check('position s' + p.string + 'f' + p.fret + ' is a C-pentatonic tone',
      PENT_C.indexOf(((p.midi % 12) + 12) % 12) >= 0,
      PC_NAMES_SHARP[((p.midi % 12) + 12) % 12] + ' is not in C D E G A');
  });
  const midis = target.positions.map(p => p.midi);
  [54, 59, 71].forEach(bad => check('shape excludes midi ' + bad + ' (' + PC_NAMES_SHARP[bad % 12] + ')',
    midis.indexOf(bad) < 0));
  [55, 60, 67].forEach(g => check('shape includes midi ' + g + ' (' + PC_NAMES_SHARP[g % 12] + ')',
    midis.indexOf(g) >= 0));
  check('root first (C3=48)', target.positions[0].midi === 48);
  const sorted = target.positions.slice(1).every((p, i) => p.midi >= target.positions[i].midi);
  check('ascending after root', sorted);
  /* v1.1.2: no repeated pitch anywhere in the run */
  let dup = 0;
  for (let i = 1; i < target.positions.length; i++) {
    if (target.positions[i].midi === target.positions[i - 1].midi) dup++;
  }
  check('no repeated tone in the run (v1.1.2 unison skip)', dup === 0, dup + ' duplicates');
  check('B-str f3 (D4 unison) skipped, G-str f7 (D4) kept',
    !target.positions.some(p => p.string === 4 && p.fret === 3) &&
    target.positions.some(p => p.string === 3 && p.fret === 7));
}

/* 4. sweep: every key × scale × span × anchor on standard tuning —
 *    every position must be a true scale tone with consistent midi */
console.log('4. full sweep integrity');
let sweepBad = 0, sweepTotal = 0;
const SEMIS = T.SCALES.map(s => s.semis);
for (let rootPc = 0; rootPc < 12; rootPc++) {
  SEMIS.forEach(semis => {
    [5, 7].forEach(span => {
      T.scaleShapes('standard', rootPc, semis, span).forEach(sh => {
        const pcSet = {};
        semis.forEach(s => { pcSet[(rootPc + s) % 12] = true; });
        sh.positions.forEach(p => {
          sweepTotal++;
          const midiOk = p.midi === GT_MIDI.standard[p.string] + p.fret;
          const pcOk = pcSet[((p.midi % 12) + 12) % 12] === true;
          const fretOk = p.fret >= sh.minFret && p.fret <= sh.maxFret;
          if (!midiOk || !pcOk || !fretOk) {
            sweepBad++;
            if (sweepBad <= 5) console.log('  BAD: root=' + rootPc + ' shape ' + sh.shortName +
              ' s' + p.string + 'f' + p.fret + ' midi=' + p.midi +
              (midiOk ? '' : ' MIDI-MISMATCH') + (pcOk ? '' : ' WRONG-PC') + (fretOk ? '' : ' OUT-OF-WINDOW'));
          }
        });
      });
    });
  });
}
check('sweep: all positions are true scale tones with consistent midi',
  sweepBad === 0, sweepBad + ' bad of ' + sweepTotal);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);