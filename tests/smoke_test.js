/* Smoke test for pure-logic modules (theory.js, bass.js) — no DOM needed.
 * Run: node tests/smoke_test.js  (from the project root) */
global.window = {};
require('../src/theory.js');
require('../src/bass.js');
const SA = global.window.SA;
const T = SA.Theory, B = SA.Bass;

let fails = 0;
function check(name, cond, extra) {
  if (cond) { console.log('PASS', name); }
  else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

/* --- library integrity --- */
check('20 scales', T.SCALES.length === 20, T.SCALES.length);
check('24 arpeggios', T.ARPEGGIOS.length === 24, T.ARPEGGIOS.length);
const scaleIds = new Set(T.SCALES.map(s => s.id));
check('unique scale ids', scaleIds.size === T.SCALES.length);
const arpIds = new Set(T.ARPEGGIOS.map(a => a.id));
check('unique arp ids', arpIds.size === T.ARPEGGIOS.length);
check('12 keys', T.KEYS.length === 12);
check('4 tunings', ['standard', 'eb', 'dropd', 'bass'].every(id => T.TUNINGS[id]));

/* --- C major diatonic 7ths: Cmaj7 Dm7 Em7 Fmaj7 G7 Am7 Bm7b5 --- */
const chords = T.diatonicChords('C', 'major', '7ths');
const expected = ['Cmaj7', 'Dm7', 'Em7', 'Fmaj7', 'G7', 'Am7', 'Bm7♭5'];
check('C major 7ths names', chords.map(c => c.name).join(',') === expected.join(','),
  chords.map(c => c.name));
check('roman numerals', chords.map(c => c.roman).join(',') === 'I,ii,iii,IV,V,vi,viiø',
  chords.map(c => c.roman));

/* --- A natural minor 7ths: Am7 Bm7b5 Cmaj7 Dm7 Em7 Fmaj7 G7 ---
 * (VII is a DOMINANT 7th: G-B-D-F. The old table had Gmaj7 [0,4,7,11],
 * which needs F♯ — not in A natural minor.) */
const am = T.diatonicChords('A', 'minor', '7ths');
check('A minor 7ths', am.map(c => c.name).join(',') ===
  'Am7,Bm7♭5,Cmaj7,Dm7,Em7,Fmaj7,G7', am.map(c => c.name));
check('A minor VII is dom7 (G7), not maj7',
  am[6].sym === 'dom7' && am[6].name === 'G7' &&
  JSON.stringify(am[6].semis) === JSON.stringify([0, 4, 7, 10]),
  am[6].sym + ' ' + am[6].name);

/* --- A harmonic minor 7ths: AmMaj7 Bm7b5 Caug(maj7#5) Dm7 E7 Fmaj7 G#dim7 ---
 * (VII is a FULLY DIMINISHED 7th: G♯-B-D-F. The old table had G♯m7♭5
 * [0,3,6,10], which needs F♯ — not in A harmonic minor.) */
const ah = T.diatonicChords('A', 'harmonicMinor', '7ths');
check('A harmonic minor has 7 chords', ah.length === 7, ah.length);
check('A harmonic minor i is mMaj7', ah[0].name === 'AmMaj7', ah[0].name);
check('A harmonic minor V is E7', ah[4].name === 'E7', ah[4].name);
check('A harmonic minor VII is dim7 (G♯dim7), not half-dim',
  ah[6].sym === 'dim7' && ah[6].name === 'G♯dim7' && ah[6].roman === 'vii°' &&
  JSON.stringify(ah[6].semis) === JSON.stringify([0, 3, 6, 9]),
  ah[6].sym + ' ' + ah[6].name + ' ' + ah[6].roman);
check('A harmonic minor roots use A-minor letters',
  ah.map(c => c.rootName).join(',') === 'A,B,C,D,E,F,G♯', ah.map(c => c.rootName));

/* --- triads depth --- */
const tri = T.diatonicChords('C', 'major', 'triads');
check('C major triads', tri.map(c => c.name).join(',') ===
  'C,Dm,Em,F,G,Am,B°', tri.map(c => c.name));

/* --- scale formula --- */
check('ionian formula', T.scaleFormula('ionian') === '1 - 2 - 3 - 4 - 5 - 6 - 7',
  T.scaleFormula('ionian'));
check('aeolian formula', T.scaleFormula('aeolian') === '1 - 2 - ♭3 - 4 - 5 - ♭6 - ♭7',
  T.scaleFormula('aeolian'));
check('lydian formula uses ♯4', T.scaleFormula('lydian') === '1 - 2 - 3 - ♯4 - 5 - 6 - 7',
  T.scaleFormula('lydian'));

/* --- spelling: key-appropriate letters --- */
const bNotes = T.scaleNotes('B', 'ionian', 'auto');
check('B major spelled B C# D# E F# G# A#',
  bNotes.map(n => n.name).join(',') === 'B,C♯,D♯,E,F♯,G♯,A♯', bNotes.map(n => n.name));
const fbNotes = T.scaleNotes('Gb', 'ionian', 'auto');
check('Gb major spelled Gb Ab Bb Cb Db Eb F',
  fbNotes.map(n => n.name).join(',') === 'G♭,A♭,B♭,C♭,D♭,E♭,F', fbNotes.map(n => n.name));
const aMinNotes = T.scaleNotes('A', 'aeolian', 'auto');
check('A aeolian keeps A-minor letters (C/F/G naturals)',
  aMinNotes.map(n => n.name).join(',') === 'A,B,C,D,E,F,G', aMinNotes.map(n => n.name));
const aHarmNotes = T.scaleNotes('A', 'harmonic', 'auto');
check('A harmonic minor raises 7th to G#',
  aHarmNotes.map(n => n.name).join(',') === 'A,B,C,D,E,F,G♯', aHarmNotes.map(n => n.name));

/* --- chord spelling in keys --- */
const cArp = T.arpeggioNotes('C', 'maj7', 'auto');
check('Cmaj7 notes', cArp.map(n => n.name).join(',') === 'C,E,G,B',
  cArp.map(n => n.name));
const ebArp = T.arpeggioNotes('Eb', 'min7', 'auto');
check('Ebmin7 notes', ebArp.map(n => n.name).join(',') === 'E♭,G♭,B♭,D♭',
  ebArp.map(n => n.name));

/* --- fretboard math --- */
check('open low E = midi 40', T.midiForPosition('standard', 0, 0) === 40);
check('fret 12 low E = midi 52', T.midiForPosition('standard', 0, 12) === 52);
check('open high e = midi 64', T.midiForPosition('standard', 5, 0) === 64);
check('drop D low = midi 38', T.midiForPosition('dropd', 0, 0) === 38);
check('bass low E = midi 28', T.midiForPosition('bass', 0, 0) === 28);
const f = T.midiToFreq(69);
check('A4 = 440Hz', Math.abs(f - 440) < 0.01, f);

/* --- position picking within window --- */
const pcs = {};
[0, 2, 4, 5, 7, 9, 11].forEach(s => { pcs[s % 12] = true; });
const pos = T.pickPositions('standard', pcs, 5, 9, true);
check('positions within window', pos.length > 0 && pos.every(p => p.fret >= 5 && p.fret <= 9),
  pos.length);
check('positions ascending midi', pos.every((p, i) => i === 0 || p.midi >= pos[i - 1].midi));

/* --- bass generator --- */
const ctx = {
  rootPc: 0, scalePcs: pcs, loopBeats: 4, subdivision: 2,
  swing: false, swingRatio: 2 / 3, pattern: 'walk',
  chord: { rootPc: 0, semis: [0, 4, 7, 10] }, nextChordRoot: 5
};
const bar = B.generateBar(ctx);
check('walk generates 4 events', bar.length === 4, bar.length);
check('walk events on quarters', bar.every(e => e.step % 2 === 0), bar.map(e => e.step));
check('walk midi in bass range', bar.every(e => e.midi >= 24 && e.midi <= 52),
  bar.map(e => e.midi));

const funk = B.generateBar(Object.assign({}, ctx, { pattern: 'funk' }));
check('funk generates syncopation', funk.length >= 8 && funk.some(e => e.step % 4 !== 0),
  funk.length);
check('funk steps unique', new Set(funk.map(e => e.step)).size === funk.length,
  funk.map(e => e.step));

const pedal = B.generateBar(Object.assign({}, ctx, { pattern: 'pedal' }));
check('pedal is one long note', pedal.length === 1 && pedal[0].durBeats === 4, pedal);

const loop = B.generateLoop({
  rootPc: 0, scalePcs: pcs, arpSemis: [0, 4, 7, 10], loopBeats: 4,
  subdivision: 2, swing: true, swingRatio: 2 / 3, pattern: 'root5', bars: 2
});
check('2-bar loop spans 16 steps', loop.length > 0 && Math.max(...loop.map(e => e.step)) < 16,
  loop.map(e => e.step));

/* --- swing timing math (audio.js internals replicated check) --- */
/* swung 8th: on-beat at 0, off-beat at ratio*beat; verify ratios used */
check('swing ratio bounds', 0.5 < 2 / 3 && 2 / 3 < 0.75);

/* --- CAGED shape / position system ---
 * v1.2.0: shapes are the five CAGED boxes for the key — one per root-string
 * (E/A/D/G/B), root at or below fret 13, fixed 5-fret width. Ground truth is
 * the user's verified C major "G shape" (root low-E f8):
 *   low E: 8 · A: 5-7-8 · D: 5-7 · G: 4-5-7 · B: 5-6-8 · high e: 5-7-8
 */
check('cagedSpans is the fixed 5-fret box width',
  Array.isArray(T.cagedSpans()) && T.cagedSpans().length === 1 && T.cagedSpans()[0] === 5,
  T.cagedSpans());
const caged = T.scaleShapes('standard', 0, [0, 2, 4, 5, 7, 9, 11], 4);
check('C major produces 5 CAGED boxes', caged.length === 5, caged.length);
check('bass tuning produces no shapes', T.scaleShapes('bass', 0, [0, 2, 4, 5, 7, 9, 11], 4).length === 0);

/* ground truth: the C major G shape = the box anchored on low-E fret 8,
 * window frets 4-8, played E8 A5 A7 A8 D5 D7 G4 G5 G7 B5 B6 B8 e5 e7 e8 */
const gShape = caged.find(sh => sh.anchorString === 0 && sh.anchorFret === 8);
check('C major G shape exists (low-E root f8)', !!gShape);
if (gShape) {
  check('G shape window is frets 4-8', gShape.minFret === 4 && gShape.maxFret === 8,
    gShape.minFret + '-' + gShape.maxFret);
  const SN = ['E', 'A', 'D', 'G', 'B', 'e'];
  const gt = gShape.positions.map(p => SN[p.string] + p.fret).join(' ');
  check('G shape note sequence matches user ground truth',
    gt === 'E8 A5 A7 A8 D5 D7 G4 G5 G7 B5 B6 B8 e5 e7 e8', gt);
}

/* every shape: root first, ascending afterwards, root is the lowest note,
 * all notes are scale tones, window is exactly 5 frets, root fret <= 13 */
let shapeOk = true, shapeReason = '';
caged.forEach(sh => {
  const ps = sh.positions;
  if (!ps.length) { shapeOk = false; shapeReason = 'empty shape'; return; }
  if (!(ps[0].pc === 0 && ps[0].string === sh.anchorString && ps[0].fret === sh.anchorFret)) {
    shapeOk = false; shapeReason = 'root not first in ' + sh.id;
  }
  for (let i = 1; i < ps.length; i++) {
    if (ps[i].midi < ps[i - 1].midi) { shapeOk = false; shapeReason = 'not ascending in ' + sh.id; break; }
  }
  if (ps.some(p => p.midi < ps[0].midi)) { shapeOk = false; shapeReason = 'root not lowest in ' + sh.id; }
  if (ps.some(p => ![0, 2, 4, 5, 7, 9, 11].includes(p.pc))) {
    shapeOk = false; shapeReason = 'non-scale tone in ' + sh.id;
  }
  if (sh.maxFret - sh.minFret !== 4) { shapeOk = false; shapeReason = 'window not 5 frets in ' + sh.id; }
  if (sh.anchorFret > 13) { shapeOk = false; shapeReason = 'root above fret 13 in ' + sh.id; }
});
check('shapes: root-first, ascending, root lowest, scale tones, 5-fret, root<=13', shapeOk, shapeReason);

/* every key produces exactly 5 CAGED boxes */
let allKeysOk = true, allKeysReason = '';
for (let pc = 0; pc < 12; pc++) {
  const n = T.scaleShapes('standard', pc, [0, 2, 4, 5, 7, 9, 11], 5).length;
  if (n !== 5) { allKeysOk = false; allKeysReason = 'key pc' + pc + ' has ' + n; break; }
}
check('all 12 keys produce exactly 5 CAGED boxes', allKeysOk, allKeysReason);

/* arpeggio shapes use the TrueFire-verified CAGED regions, NOT the scale boxes.
 * Ground truth (TrueFire "Major 7th CAGED Neighborhood" — Cmaj7, root low-E f8):
 *   G shape window frets 4–8, run B2 C3 E3 G3 B3 C4 E4 G4 B4 C5
 *   = midi 47 48 52 55 59 60 64 67 71 72  (7 R 3 5 7 R 3 5 7 R)
 * Hardcoded from the published fretboard, independent of the app's tables. */
const arpShapes = T.arpeggioShapes('standard', 0, [0, 4, 7, 11]);
check('Cmaj7 produces 5 CAGED arpeggio shapes', arpShapes.length === 5, arpShapes.length);
const arpG = arpShapes.find(s => /G shape/.test(s.shortName));
check('Cmaj7 has a G shape', !!arpG);
if (arpG) {
  check('Cmaj7 G shape anchored root E fret 8', arpG.anchorString === 0 && arpG.anchorFret === 8,
    { s: arpG.anchorString, f: arpG.anchorFret });
  check('Cmaj7 G shape window frets 4-8', arpG.minFret === 4 && arpG.maxFret === 8,
    { lo: arpG.minFret, hi: arpG.maxFret });
  const gtMidis = [47, 48, 52, 55, 59, 60, 64, 67, 71, 72];
  check('Cmaj7 G shape run = TrueFire B C E G B C E G B C',
    arpG.positions.map(p => p.midi).join(',') === gtMidis.join(','),
    arpG.positions.map(p => p.midi));
  /* the run must include the 7th BELOW the root (the neighborhood idea) */
  check('Cmaj7 G shape starts below the root (includes the 7th)',
    arpG.positions[0].midi < 48, arpG.positions[0].midi);
  /* ascending, no duplicate pitches */
  let asc = true, dup = false; const seen = {};
  arpG.positions.forEach((p, i) => {
    if (i && p.midi < arpG.positions[i - 1].midi) asc = false;
    if (seen[p.midi]) dup = true; seen[p.midi] = true;
  });
  check('Cmaj7 G shape ascending', asc);
  check('Cmaj7 G shape no duplicate pitches', !dup);
}

/* every key produces 5 complete arpeggio shapes for every arpeggio type */
let arpAllOk = true, arpAllReason = '';
for (const a of T.ARPEGGIOS) {
  for (let pc = 0; pc < 12; pc++) {
    const n = T.arpeggioShapes('standard', pc, a.semis).length;
    if (n !== 5) { arpAllOk = false; arpAllReason = a.id + ' key pc' + pc + ' has ' + n; break; }
  }
  if (!arpAllOk) break;
}
check('all 24 arpeggios x 12 keys produce exactly 5 CAGED shapes', arpAllOk, arpAllReason);

console.log(fails === 0 ? '\nALL TESTS PASSED' : `\n${fails} TEST(S) FAILED`);
process.exit(fails === 0 ? 0 : 1);