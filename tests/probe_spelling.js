/* Adversarial probe: spelling system ground truth.
 * Checks, for every key x mode:
 *  - scaleNotes: pc correctness, letter uniqueness (7-degree scales), double accidentals
 *  - chromaticNames: 12 distinct pcs, no duplicate names
 *  - diatonicChords root names: letters consistent with parent scale
 * Run: node tests/probe_spelling.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
global.window = {};
eval(fs.readFileSync(path.join(__dirname, '..', 'src', 'theory.js'), 'utf8'));
const T = window.SA.Theory;

const SHARP = '\u266F', FLAT = '\u266D';
const LETTERS = ['C','D','E','F','G','A','B'];

function bare(n) { return n.charAt(0).toUpperCase(); }
function accidentals(n) { return (n.match(/\u266F|\u266D/g) || []).length; }
function accType(n) {
  const s = (n.match(/\u266F|\u266D/g) || []).join('');
  return s;
}

let issues = 0;
function report(tag, msg) { issues++; console.log('ISSUE [' + tag + '] ' + msg); }

/* Reference major-scale LETTER sequences per key per mode (music-theoretic):
 * sharp/flat = enharmonic respelling where one exists, else same as auto. */
const LETTER_REFS = {
  C:  { auto:'CDEFGAB', sharp:'CDEFGAB', flat:'CDEFGAB' },
  Db: { auto:'DEFGABC', sharp:'CDEFGAB', flat:'DEFGABC' },  /* sharp -> C# major */
  D:  { auto:'DEFGABC', sharp:'DEFGABC', flat:'DEFGABC' },
  Eb: { auto:'EFGABCD', sharp:'DEFGABC', flat:'EFGABCD' },  /* sharp -> D# major */
  E:  { auto:'EFGABCD', sharp:'EFGABCD', flat:'EFGABCD' },
  F:  { auto:'FGABCDE', sharp:'FGABCDE', flat:'FGABCDE' },
  Gb: { auto:'GABCDEF', sharp:'FGABCDE', flat:'GABCDEF' }, /* sharp -> F# major */
  G:  { auto:'GABCDEF', sharp:'GABCDEF', flat:'GABCDEF' },
  Ab: { auto:'ABCDEFG', sharp:'GABCDEF', flat:'ABCDEFG' },  /* sharp -> G# major */
  A:  { auto:'ABCDEFG', sharp:'ABCDEFG', flat:'ABCDEFG' },
  Bb: { auto:'BCDEFGA', sharp:'ABCDEFG', flat:'BCDEFGA' },  /* sharp -> A# major */
  B:  { auto:'BCDEFGA', sharp:'BCDEFGA', flat:'CDEFGAB' }   /* flat -> Cb major */
};

console.log('=== scaleNotes checks (all 7 scales x 12 keys x 3 modes) ===');
T.KEYS.forEach(k => {
  ['auto','sharp','flat'].forEach(mode => {
    const refEntry = LETTER_REFS[k.id];
    const refLetters = (typeof refEntry === 'string') ? refEntry : refEntry[mode];
    T.SCALES.forEach(s => {
      if (!s.degrees) return; /* skip non-degree scales */
      const notes = T.scaleNotes(k.id, s.id, mode);
      /* pc check */
      notes.forEach((n, i) => {
        const want = (k.rootPc + s.semis[i]) % 12;
        if (n.pc !== want) report('pc', `${k.id}/${mode}/${s.id}: note ${i} pc ${n.pc} != ${want}`);
      });
      /* letter uniqueness for 7-note scales */
      if (s.semis.length === 7) {
        const letters = notes.map(n => bare(n.name));
        const uniq = new Set(letters);
        if (uniq.size !== 7) {
          report('dupLetter', `${k.id}/${mode}/${s.id}: letters ${letters.join(' ')} (${uniq.size} unique)`);
        }
        /* letters must match the reference respelling for the key */
        if (refLetters && letters.join('') !== refLetters) {
          report('refLetters', `${k.id}/${mode}/${s.id}: got ${letters.join('')} want ${refLetters}`);
        }
        /* double accidentals: flag (informational — some are legitimate) */
        const dbl = notes.filter(n => accType(n.name).length === 2);
        if (dbl.length) console.log(`  note: ${k.id}/${mode}/${s.id} has double accidentals: ${dbl.map(n=>n.name).join(' ')}`);
      }
    });
  });
});

console.log('\n=== chromaticNames checks ===');
T.KEYS.forEach(k => {
  ['auto','sharp','flat'].forEach(mode => {
    const names = T.chromaticNames(k.id, mode);
    const pcs = names.map((n, i) => (k.rootPc + i) % 12);
    /* verify each name's pitch matches its slot pc */
    names.forEach((n, i) => {
      /* compute pc from name: letter + accidentals */
      const L = bare(n);
      const li = LETTERS.indexOf(L);
      if (li < 0) { report('chrom', `${k.id}/${mode}: bad letter in ${n}`); return; }
      const base = [0,2,4,5,7,9,11][li];
      let adj = 0;
      for (const ch of n) { if (ch === SHARP) adj++; if (ch === FLAT) adj--; }
      const got = ((base + adj) % 12 + 12) % 12;
      if (got !== pcs[i]) report('chromPc', `${k.id}/${mode}[${i}]: ${n} sounds as pc ${got}, slot wants ${pcs[i]}`);
    });
    const uniqNames = new Set(names);
    if (uniqNames.size !== 12) report('chromDup', `${k.id}/${mode}: duplicate names ${names.join(' ')}`);
  });
});

console.log('\n=== arpeggioNotes pc checks ===');
T.KEYS.forEach(k => {
  ['auto','sharp','flat'].forEach(mode => {
    T.ARPEGGIOS.forEach(a => {
      const notes = T.arpeggioNotes(k.id, a.id, mode);
      notes.forEach((n, i) => {
        const want = (k.rootPc + a.semis[i]) % 12;
        if (n.pc !== want) report('arpPc', `${k.id}/${mode}/${a.id}: ${i} pc ${n.pc} != ${want}`);
      });
    });
  });
});

console.log('\n=== diatonicChords root-name checks ===');
T.KEYS.forEach(k => {
  ['major','minor','harmonic'].forEach(parent => {
    const chords = T.diatonicChords(k.id, parent, 'sevenths');
    chords.forEach((c, i) => {
      const L = bare(c.rootName);
      if (LETTERS.indexOf(L) < 0) report('chord', `${k.id}/${parent}: bad root letter ${c.rootName}`);
    });
  });
});

console.log('\n' + (issues ? `TOTAL ISSUES: ${issues}` : 'NO ISSUES FOUND'));
process.exit(issues ? 1 : 0);