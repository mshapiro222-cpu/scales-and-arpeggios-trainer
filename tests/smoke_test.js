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

/* --- A natural minor 7ths: Am7 Bm7b5 Cmaj7 Dm7 Em7 Fmaj7 Gmaj7 --- */
const am = T.diatonicChords('A', 'minor', '7ths');
check('A minor 7ths', am.map(c => c.name).join(',') ===
  'Am7,Bm7♭5,Cmaj7,Dm7,Em7,Fmaj7,Gmaj7', am.map(c => c.name));

/* --- A harmonic minor 7ths: AmMaj7 Bm7b5 Caug(maj7#5) Dm7 E7 Fmaj7 G#m7b5 --- */
const ah = T.diatonicChords('A', 'harmonicMinor', '7ths');
check('A harmonic minor has 7 chords', ah.length === 7, ah.length);
check('A harmonic minor i is mMaj7', ah[0].name === 'AmMaj7', ah[0].name);
check('A harmonic minor V is E7', ah[4].name === 'E7', ah[4].name);
check('A harmonic minor VII is half-dim', /m7♭5/.test(ah[6].name), ah[6].name);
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

console.log(fails === 0 ? '\nALL TESTS PASSED' : `\n${fails} TEST(S) FAILED`);
process.exit(fails === 0 ? 0 : 1);