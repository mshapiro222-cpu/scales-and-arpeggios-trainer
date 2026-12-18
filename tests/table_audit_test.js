/* table_audit_test.js — issue #2: audit every hand-maintained table in
 * theory.js against INDEPENDENT hardcoded music theory.
 *
 * The v1.1.1 bug (TUNINGS.pcs drifted 2 semitones low on D/G/high-E) hid
 * because every oracle reused the app's own computed values. This suite
 * breaks that pattern: every expectation below is written from music
 * knowledge, never read back from theory.js.
 *
 * Run: node tests/table_audit_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const THEORY_PATH = process.env.THEORY_PATH || path.join(__dirname, '..', 'src', 'theory.js');
global.window = {};
eval(fs.readFileSync(THEORY_PATH, 'utf8'));
const T = window.SA.Theory;

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) pass++;
  else { fail++; failures.push(name + (detail ? ' — ' + detail : '')); }
}
function eq(name, got, want) {
  check(name, JSON.stringify(got) === JSON.stringify(want), 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));
}

/* ================= hardcoded ground truth ================= */

const GT_KEY_ROOTPC = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };

/* major-scale pitch classes per root: root + [0,2,4,5,7,9,11] */
const MAJOR_IV = [0, 2, 4, 5, 7, 9, 11];

const GT_SCALES = {
  ionian:      [0, 2, 4, 5, 7, 9, 11],
  dorian:      [0, 2, 3, 5, 7, 9, 10],
  phrygian:    [0, 1, 3, 5, 7, 8, 10],
  lydian:      [0, 2, 4, 6, 7, 9, 11],
  mixolydian:  [0, 2, 4, 5, 7, 9, 10],
  aeolian:     [0, 2, 3, 5, 7, 8, 10],
  locrian:     [0, 1, 3, 5, 6, 8, 10],
  harmonic:    [0, 2, 3, 5, 7, 8, 11],
  melodic:     [0, 2, 3, 5, 7, 9, 11],
  phryg_dom:   [0, 1, 4, 5, 7, 8, 10],
  lydian_dom:  [0, 2, 4, 6, 7, 9, 10],
  altered:     [0, 1, 3, 4, 6, 8, 10],
  maj_pent:    [0, 2, 4, 7, 9],
  min_pent:    [0, 3, 5, 7, 10],
  min_blues:   [0, 3, 5, 6, 7, 10],
  maj_blues:   [0, 2, 3, 4, 7, 9],
  whole_tone:  [0, 2, 4, 6, 8, 10],
  dim_hw:      [0, 1, 3, 4, 6, 7, 9, 10],
  dim_wh:      [0, 2, 3, 5, 6, 8, 9, 11],
  chromatic:   [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
};

const GT_ARPS = {
  maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7],
  maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], dom7: [0, 4, 7, 10], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10],
  mMaj7: [0, 3, 7, 11], aug7: [0, 4, 8, 10], maj7s5: [0, 4, 8, 11], dom7b5: [0, 4, 6, 10],
  '6': [0, 4, 7, 9], min6: [0, 3, 7, 9],
  maj9: [0, 4, 7, 11, 14], min9: [0, 3, 7, 10, 14], dom9: [0, 4, 7, 10, 14],
  dom7s9: [0, 4, 7, 10, 15], dom7b9: [0, 4, 7, 10, 13], dom7alt: [0, 4, 8, 10, 15], dom13: [0, 4, 7, 10, 21]
};

/* diatonic 7th chords: [sym, semis] per degree, from music theory */
const GT_DIATONIC_7 = {
  major:         [['maj7', [0, 4, 7, 11]], ['min7', [0, 3, 7, 10]], ['min7', [0, 3, 7, 10]], ['maj7', [0, 4, 7, 11]], ['dom7', [0, 4, 7, 10]], ['min7', [0, 3, 7, 10]], ['m7b5', [0, 3, 6, 10]]],
  /* VII in natural minor is a DOMINANT 7th (G7 in A minor: G-B-D-F).
   * maj7 [0,4,7,11] would need F♯ — outside the parent scale. */
  minor:         [['min7', [0, 3, 7, 10]], ['m7b5', [0, 3, 6, 10]], ['maj7', [0, 4, 7, 11]], ['min7', [0, 3, 7, 10]], ['min7', [0, 3, 7, 10]], ['maj7', [0, 4, 7, 11]], ['dom7', [0, 4, 7, 10]]],
  /* VII in harmonic minor is a FULLY DIMINISHED 7th (G♯dim7 in A harmonic
   * minor: G♯-B-D-F). m7b5 [0,3,6,10] would need F♯ — outside the parent. */
  harmonicMinor: [['minMaj7', [0, 3, 7, 11]], ['m7b5', [0, 3, 6, 10]], ['maj7s5', [0, 4, 8, 11]], ['min7', [0, 3, 7, 10]], ['dom7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['dim7', [0, 3, 6, 9]]]
};
const GT_DIATONIC_TRI = {
  major:         [['maj', [0, 4, 7]], ['min', [0, 3, 7]], ['min', [0, 3, 7]], ['maj', [0, 4, 7]], ['maj', [0, 4, 7]], ['min', [0, 3, 7]], ['dim', [0, 3, 6]]],
  minor:         [['min', [0, 3, 7]], ['dim', [0, 3, 6]], ['maj', [0, 4, 7]], ['min', [0, 3, 7]], ['min', [0, 3, 7]], ['maj', [0, 4, 7]], ['maj', [0, 4, 7]]],
  harmonicMinor: [['min', [0, 3, 7]], ['dim', [0, 3, 6]], ['aug', [0, 4, 8]], ['min', [0, 3, 7]], ['maj', [0, 4, 7]], ['maj', [0, 4, 7]], ['dim', [0, 3, 6]]]
};

/* Full chromatic spelling per key root, for 'auto' mode — composition rule:
 * diatonic tones keep their key-signature names (hardcoded below); the five
 * passing tones come from the standard chromatic table indexed by absolute
 * pitch class (flats for flat keys, sharps otherwise — music-theory
 * convention). Keys whose auto spelling uses flats: F Bb Eb Ab Db Gb. */
const GT_KEY_AUTO = {
  C:  ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
  Db: ['D♭', 'E♭', 'F', 'G♭', 'A♭', 'B♭', 'C'],
  D:  ['D', 'E', 'F♯', 'G', 'A', 'B', 'C♯'],
  Eb: ['E♭', 'F', 'G', 'A♭', 'B♭', 'C', 'D'],
  E:  ['E', 'F♯', 'G♯', 'A', 'B', 'C♯', 'D♯'],
  F:  ['F', 'G', 'A', 'B♭', 'C', 'D', 'E'],
  Gb: ['G♭', 'A♭', 'B♭', 'C♭', 'D♭', 'E♭', 'F'],
  G:  ['G', 'A', 'B', 'C', 'D', 'E', 'F♯'],
  Ab: ['A♭', 'B♭', 'C', 'D♭', 'E♭', 'F', 'G'],
  A:  ['A', 'B', 'C♯', 'D', 'E', 'F♯', 'G♯'],
  Bb: ['B♭', 'C', 'D', 'E♭', 'F', 'G', 'A'],
  B:  ['B', 'C♯', 'D♯', 'E', 'F♯', 'G♯', 'A♯']
};
const GT_KEY_SHARP = {
  C:  ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
  Db: ['C♯', 'D♯', 'E♯', 'F♯', 'G♯', 'A♯', 'B♯'],
  D:  ['D', 'E', 'F♯', 'G', 'A', 'B', 'C♯'],
  Eb: ['D♯', 'E♯', 'F♯♯', 'G♯', 'A♯', 'B♯', 'C♯♯'],
  E:  ['E', 'F♯', 'G♯', 'A', 'B', 'C♯', 'D♯'],
  F:  ['F', 'G', 'A', 'B♭', 'C', 'D', 'E'],
  Gb: ['F♯', 'G♯', 'A♯', 'B', 'C♯', 'D♯', 'E♯'],
  G:  ['G', 'A', 'B', 'C', 'D', 'E', 'F♯'],
  Ab: ['G♯', 'A♯', 'B♯', 'C♯', 'D♯', 'E♯', 'F♯♯'],
  A:  ['A', 'B', 'C♯', 'D', 'E', 'F♯', 'G♯'],
  Bb: ['A♯', 'B♯', 'C♯♯', 'D♯', 'E♯', 'F♯♯', 'G♯♯'],
  B:  ['B', 'C♯', 'D♯', 'E', 'F♯', 'G♯', 'A♯']
};
const GT_KEY_FLAT = {
  C:  ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
  Db: ['D♭', 'E♭', 'F', 'G♭', 'A♭', 'B♭', 'C'],
  D:  ['D', 'E', 'F♯', 'G', 'A', 'B', 'C♯'],
  Eb: ['E♭', 'F', 'G', 'A♭', 'B♭', 'C', 'D'],
  E:  ['E', 'F♯', 'G♯', 'A', 'B', 'C♯', 'D♯'],
  F:  ['F', 'G', 'A', 'B♭', 'C', 'D', 'E'],
  Gb: ['G♭', 'A♭', 'B♭', 'C♭', 'D♭', 'E♭', 'F'],
  G:  ['G', 'A', 'B', 'C', 'D', 'E', 'F♯'],
  Ab: ['A♭', 'B♭', 'C', 'D♭', 'E♭', 'F', 'G'],
  A:  ['A', 'B', 'C♯', 'D', 'E', 'F♯', 'G♯'],
  Bb: ['B♭', 'C', 'D', 'E♭', 'F', 'G', 'A'],
  B:  ['C♭', 'D♭', 'E♭', 'F♭', 'G♭', 'A♭', 'B♭']
};
const GT_FLAT_KEYS = ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb'];
function isFlatKeyId(id) { return GT_FLAT_KEYS.indexOf(id) >= 0; }

/* ================= 1. letter / pitch-class helpers ================= */
console.log('1. letter & pitch-class helpers');
eq('LETTERS', T.LETTERS, ['C', 'D', 'E', 'F', 'G', 'A', 'B']);
const GT_PC_OF_NAME = {
  'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11,
  'C♯': 1, 'D♯': 3, 'F♯': 6, 'G♯': 8, 'A♯': 10,
  'D♭': 1, 'E♭': 3, 'G♭': 6, 'A♭': 8, 'B♭': 10,
  'B♯': 0, 'C♭': 11, 'E♯': 5, 'F♭': 4,
  'F♯♯': 7, 'B♭♭': 9, 'C♯♯': 2
};
Object.keys(GT_PC_OF_NAME).forEach(name => {
  check('pcOfName(' + name + ') === ' + GT_PC_OF_NAME[name],
    T.pcOfName(name) === GT_PC_OF_NAME[name], 'got ' + T.pcOfName(name));
});

/* ================= 2. KEYS table ================= */
console.log('2. KEYS table');
check('12 keys', T.KEYS.length === 12, 'got ' + T.KEYS.length);
T.KEYS.forEach(k => {
  check('key ' + k.id + ' rootPc correct', k.rootPc === GT_KEY_ROOTPC[k.id],
    'got ' + k.rootPc + ' want ' + GT_KEY_ROOTPC[k.id]);
  check('key ' + k.id + ' first auto name is the root',
    T.pcOfName(k.auto[0]) === k.rootPc, 'auto[0]=' + k.auto[0]);
  ['auto', 'sharp', 'flat'].forEach(mode => {
    const pcs = k[mode].map(T.pcOfName);
    const distinct = new Set(pcs);
    check('key ' + k.id + ' ' + mode + ': 7 distinct pitch classes', distinct.size === 7,
      'pcs=' + pcs.join(','));
    const wantPcs = MAJOR_IV.map(iv => (k.rootPc + iv) % 12).sort((a, b) => a - b);
    eq('key ' + k.id + ' ' + mode + ': pcs are a major scale on rootPc',
      pcs.slice().sort((a, b) => a - b), wantPcs);
  });
});
/* specific known spellings (enharmonic correctness) */
T.KEYS.forEach(k => {
  eq('key ' + k.id + ' auto names', k.auto, GT_KEY_AUTO[k.id]);
  eq('key ' + k.id + ' sharp names', k.sharp, GT_KEY_SHARP[k.id]);
  eq('key ' + k.id + ' flat names', k.flat, GT_KEY_FLAT[k.id]);
});

/* ================= 3. SCALES table ================= */
console.log('3. SCALES table');
check('20 scales', T.SCALES.length === 20, 'got ' + T.SCALES.length);
Object.keys(GT_SCALES).forEach(id => {
  const s = T.SCALE_BY_ID[id];
  check('scale ' + id + ' exists', !!s);
  if (s) eq('scale ' + id + ' semitones', s.semis, GT_SCALES[id]);
});
T.SCALES.forEach(s => {
  check('scale ' + s.id + ' starts on 0', s.semis[0] === 0);
  const sorted = s.semis.every((v, i) => i === 0 || v > s.semis[i - 1]);
  check('scale ' + s.id + ' strictly ascending', sorted);
});

/* ================= 4. ARPEGGIOS table ================= */
console.log('4. ARPEGGIOS table');
Object.keys(GT_ARPS).forEach(id => {
  const a = T.ARP_BY_ID[id];
  check('arp ' + id + ' exists', !!a);
  if (a) {
    eq('arp ' + id + ' semitones', a.semis, GT_ARPS[id]);
    check('arp ' + id + ' tones length matches', a.tones.length === a.semis.length,
      a.tones.length + ' vs ' + a.semis.length);
    check('arp ' + id + ' first tone is R', a.tones[0] === 'R', a.tones[0]);
  }
});

/* ================= 5. DIATONIC table ================= */
console.log('5. DIATONIC chord table');
['major', 'minor', 'harmonicMinor'].forEach(parent => {
  const d = T.DIATONIC[parent];
  check(parent + ' exists', !!d);
  if (!d) return;
  check(parent + ' has 7 seventh chords', d.chords7.length === 7);
  check(parent + ' has 7 triads', d.chords3 && d.chords3.length === 7);
  d.chords7.forEach((c, i) => {
    const [sym, semis] = GT_DIATONIC_7[parent][i];
    check(parent + ' deg ' + i + ' 7th sym ' + sym, c.sym === sym, 'got ' + c.sym);
    eq(parent + ' deg ' + i + ' 7th semis', c.semis, semis);
    check(parent + ' deg ' + i + ' 7th root pc 0 offset', c.deg === i);
  });
  d.chords3.forEach((c, i) => {
    const [sym, semis] = GT_DIATONIC_TRI[parent][i];
    check(parent + ' deg ' + i + ' triad sym ' + sym, c.sym === sym, 'got ' + c.sym);
    eq(parent + ' deg ' + i + ' triad semis', c.semis, semis);
  });
});

/* ---- 5b. STRUCTURAL invariant: diatonic chords are stacks of thirds
 * THROUGH THE PARENT SCALE. Chord tone k sits two scale steps above tone
 * k−1, so for every parent harmony, degree d and chord tone k:
 *     (scale[d] + semi) % 12  ===  scale[(d + 2k) % 7]
 * This is independent of the hardcoded GT tables above: it catches ANY
 * chord whose semis contain a note outside the parent scale — e.g. the old
 * natural-minor VII = maj7 [0,4,7,11] (Gmaj7 in A minor needs F♯, which is
 * not in A Aeolian) and the old harmonic-minor VII = m7b5 [0,3,6,10]
 * (G♯m7♭5 needs F♯, not in A harmonic minor). */
const STACK_PARENTS = { major: 'ionian', minor: 'aeolian', harmonicMinor: 'harmonic' };
Object.keys(STACK_PARENTS).forEach(parent => {
  const scale = GT_SCALES[STACK_PARENTS[parent]];
  const d = T.DIATONIC[parent];
  if (!scale || !d) { check(parent + ' stack invariant inputs', false, 'missing scale or table'); return; }
  [['chords3', 3], ['chords7', 4]].forEach(([depth, tones]) => {
    d[depth].forEach((c, deg) => {
      for (let k = 0; k < tones; k++) {
        const tonePc = (scale[deg] + c.semis[k]) % 12;
        const wantPc = scale[(deg + 2 * k) % 7];
        check('stacked-thirds ' + parent + ' ' + depth + ' deg ' + deg + ' tone ' + k,
          tonePc === wantPc,
          'tone pc ' + tonePc + ' != scale-step pc ' + wantPc);
      }
    });
  });
});

/* ================= 6. chromaticNames (spelling) ================= */
console.log('6. chromaticNames spelling');
T.KEYS.forEach(k => {
  ['auto', 'sharp', 'flat'].forEach(mode => {
    const names = T.chromaticNames(k.id, mode);
    check(k.id + '/' + mode + ' returns 12 names', names && names.length === 12);
    if (!names) return;
    /* rotating by root: names[i] is the name for pc (rootPc + i) % 12 */
    const byPc = {};
    names.forEach((n, i) => { byPc[(k.rootPc + i) % 12] = n; });
    const pcs = Object.keys(byPc).map(Number);
    check(k.id + '/' + mode + ' covers all 12 pcs distinctly', new Set(pcs).size === 12);
    /* diatonic positions must carry the key's spelling array */
    k[mode].forEach((n, i) => {
      const pc = (k.rootPc + MAJOR_IV[i]) % 12;
      check(k.id + '/' + mode + ' degree ' + i + ' spelled ' + n,
        byPc[pc] === n, 'got ' + byPc[pc]);
    });
  });
  /* auto-mode full chromatic vs composition rule: diatonic positions carry
   * the hardcoded key-signature names; passing tones come from the standard
   * chromatic table (absolute pc index) in the key's conventional direction */
  const useFlats = isFlatKeyId(k.id);
  const table = useFlats
    ? ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']
    : ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const autoNames = GT_KEY_AUTO[k.id];
  const want = new Array(12).fill(null);
  MAJOR_IV.forEach((iv, deg) => { want[(k.rootPc + iv) % 12] = autoNames[deg]; });
  for (let pc = 0; pc < 12; pc++) if (want[pc] === null) want[pc] = table[pc];
  const names = T.chromaticNames(k.id, 'auto');
  const byPc = {};
  names.forEach((n, i) => { byPc[(k.rootPc + i) % 12] = n; });
  let mism = [];
  for (let pc = 0; pc < 12; pc++) if (byPc[pc] !== want[pc]) mism.push('pc' + pc + ': got ' + byPc[pc] + ' want ' + want[pc]);
  check(k.id + '/auto chromatic spelling matches composition rule', mism.length === 0, mism.join('; '));
});
/* known spot checks */
eq('C auto chromatic', T.chromaticNames('C', 'auto'),
  ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']);
/* F major auto chromatic: chromaticNames returns the 12-tone chromatic scale
 * rooted at the key root, so index i is pc (rootPc + i) % 12. For F (root 5):
 * diatonic F G A B♭ C D E keep key-signature names; passing tones come from
 * the flat table (F is a flat key): pc6=G♭, pc8=A♭, pc11=B, pc1=D♭. */
eq('F auto chromatic', T.chromaticNames('F', 'auto'),
  ['F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B', 'C', 'D♭', 'D', 'E♭', 'E']);
/* the 4th degree (B♭) sits at chromatic index 5 (pc 10) */
check('F auto: B♭ present at pc 10', T.chromaticNames('F', 'auto')[5] === 'B♭');
/* Eb/Ab/Bb sharp respellings must be the all-sharp major scales on
 * D♯/G♯/A♯ respectively (music theory: enharmonic major scales) */
eq('Eb sharp = D# major', T.KEY_BY_ID['Eb'].sharp, ['D♯', 'E♯', 'F♯♯', 'G♯', 'A♯', 'B♯', 'C♯♯']);
eq('Ab sharp = G# major', T.KEY_BY_ID['Ab'].sharp, ['G♯', 'A♯', 'B♯', 'C♯', 'D♯', 'E♯', 'F♯♯']);
eq('Bb sharp = A# major', T.KEY_BY_ID['Bb'].sharp, ['A♯', 'B♯', 'C♯♯', 'D♯', 'E♯', 'F♯♯', 'G♯♯']);
eq('Db sharp = C# major', T.KEY_BY_ID['Db'].sharp, ['C♯', 'D♯', 'E♯', 'F♯', 'G♯', 'A♯', 'B♯']);
eq('Gb sharp = F# major', T.KEY_BY_ID['Gb'].sharp, ['F♯', 'G♯', 'A♯', 'B', 'C♯', 'D♯', 'E♯']);

/* ================= 7. degreeNames ================= */
console.log('7. degreeNames');
T.KEYS.forEach(k => {
  const names = T.degreeNames(k.id, 'auto');
  check(k.id + ' degreeNames length 7', names && names.length === 7);
  if (!names) return;
  const letters = names.map(n => n.charAt(0).toUpperCase());
  const distinctLetters = new Set(letters);
  check(k.id + ' degreeNames: 7 distinct letters', distinctLetters.size === 7, letters.join(''));
  check(k.id + ' degreeNames: first letter is root letter',
    T.pcOfName(names[0]) === k.rootPc, names[0]);
});
eq('C degreeNames auto', T.degreeNames('C', 'auto'), ['C', 'D', 'E', 'F', 'G', 'A', 'B']);
eq('F degreeNames auto', T.degreeNames('F', 'auto'), ['F', 'G', 'A', 'B♭', 'C', 'D', 'E']);

/* ================= 8. relatives ================= */
console.log('8. relatives');
T.KEYS.forEach(k => {
  const r = T.relatives(k.id);
  check('relatives(' + k.id + ') non-null', !!r);
  if (!r) return;
  /* keyLabelForPc table (hardcoded): pc -> conventional label */
  const GT_LABELS = ['C', 'C♯/D♭', 'D', 'E♭', 'E', 'F', 'F♯/G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  eq('relatives(' + k.id + ').major label', r.major, GT_LABELS[k.rootPc]);
  eq('relatives(' + k.id + ').minor label (root + 9 semitones)', r.minor, GT_LABELS[(k.rootPc + 9) % 12]);
});
/* concrete spot checks */
eq('relatives(C)', T.relatives('C'), { major: 'C', minor: 'A' });
eq('relatives(Eb)', T.relatives('Eb'), { major: 'E♭', minor: 'C' });
eq('relatives(A)', T.relatives('A'), { major: 'A', minor: 'F♯/G♭' });
eq('relatives(Bb)', T.relatives('Bb'), { major: 'B♭', minor: 'G' });

/* ================= 9. scaleNotes / arpeggioNotes / diatonicChords ================= */
console.log('9. note-name generation');
function noteNames(arr) { return (arr || []).map(n => n.name); }
eq('C maj pent note names', noteNames(T.scaleNotes('C', 'maj_pent')), ['C', 'D', 'E', 'G', 'A']);
eq('F major note names', noteNames(T.scaleNotes('F', 'ionian')), ['F', 'G', 'A', 'B♭', 'C', 'D', 'E']);
eq('E major note names', noteNames(T.scaleNotes('E', 'ionian')), ['E', 'F♯', 'G♯', 'A', 'B', 'C♯', 'D♯']);
eq('Bb major note names', noteNames(T.scaleNotes('Bb', 'ionian')), ['B♭', 'C', 'D', 'E♭', 'F', 'G', 'A']);
/* every scale note's pc matches root + semis */
T.KEYS.forEach(k => {
  T.SCALES.forEach(s => {
    const notes = T.scaleNotes(k.id, s.id);
    if (!notes || !notes.length) return;
    let ok = notes.length === s.semis.length;
    s.semis.forEach((semi, i) => {
      if (notes[i] && notes[i].pc !== (k.rootPc + semi) % 12) ok = false;
    });
    check('scaleNotes(' + k.id + ',' + s.id + ') pcs match formula', ok,
      noteNames(notes).join(','));
  });
});
eq('C maj7 note names', noteNames(T.arpeggioNotes('C', 'maj7')), ['C', 'E', 'G', 'B']);
eq('A min7 note names', noteNames(T.arpeggioNotes('A', 'min7')), ['A', 'C', 'E', 'G']);
T.KEYS.forEach(k => {
  Object.keys(GT_ARPS).forEach(id => {
    const notes = T.arpeggioNotes(k.id, id);
    if (!notes || !notes.length) return;
    let ok = notes.length === GT_ARPS[id].length;
    GT_ARPS[id].forEach((semi, i) => {
      if (notes[i] && notes[i].pc !== (k.rootPc + semi) % 12) ok = false;
    });
    check('arpeggioNotes(' + k.id + ',' + id + ') pcs match formula', ok, noteNames(notes).join(','));
  });
});
/* diatonic chords of C major: hardcoded roots + qualities */
const dc = T.diatonicChords('C', 'major');
check('diatonicChords(C, major) returns 7', dc && dc.length === 7);
if (dc) {
  const GT_DC = [
    { rootName: 'C', sym: 'maj7' }, { rootName: 'D', sym: 'min7' }, { rootName: 'E', sym: 'min7' },
    { rootName: 'F', sym: 'maj7' }, { rootName: 'G', sym: 'dom7' }, { rootName: 'A', sym: 'min7' },
    { rootName: 'B', sym: 'm7b5' }
  ];
  dc.forEach((ch, i) => {
    check('diatonic chord ' + i + ' rootName ' + GT_DC[i].rootName, ch.rootName === GT_DC[i].rootName, ch.rootName);
    check('diatonic chord ' + i + ' sym ' + GT_DC[i].sym, ch.sym === GT_DC[i].sym, ch.sym);
    check('diatonic chord ' + i + ' rootPc', ch.rootPc === GT_PC_OF_NAME[GT_DC[i].rootName], String(ch.rootPc));
  });
}
/* diatonic chords of A minor should spell from A-minor letters (Am7 ... Gmaj7) */
const dcAm = T.diatonicChords('A', 'minor');
if (dcAm && dcAm.length === 7) {
  eq('A minor diatonic rootNames', dcAm.map(c => c.rootName), ['A', 'B', 'C', 'D', 'E', 'F', 'G']);
}

/* ================= 10. midi helpers ================= */
console.log('10. midi helpers');
check('midiToFreq(69) === 440', Math.abs(T.midiToFreq(69) - 440) < 1e-9);
check('midiToFreq(60) ≈ 261.626', Math.abs(T.midiToFreq(60) - 261.6256) < 0.001, String(T.midiToFreq(60)));
check('midiToFreq(48) ≈ 130.813', Math.abs(T.midiToFreq(48) - 130.8128) < 0.001, String(T.midiToFreq(48)));
check('midiForPosition(standard,0,0) === 40 (E2)', T.midiForPosition('standard', 0, 0) === 40);
check('midiForPosition(standard,5,0) === 64 (E4)', T.midiForPosition('standard', 5, 0) === 64);
check('midiForPosition(bass,0,0) === 28 (E1)', T.midiForPosition('bass', 0, 0) === 28);

/* ================= result ================= */
if (failures.length) {
  console.log('\nFAILURES (' + fail + '):');
  failures.slice(0, 30).forEach(f => console.log('  - ' + f));
  if (failures.length > 30) console.log('  ... and ' + (failures.length - 30) + ' more');
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);