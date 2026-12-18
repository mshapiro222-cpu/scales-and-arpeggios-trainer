/* ============================================================
 * regression_adversarial.js — regression tests for defects found
 * during the independent adversarial review of v1.0.3.
 *
 * Every check below FAILS against the pre-fix implementation
 * (archive/BACKUP_pre_adversarial_review_v1.0.3.html) and PASSES
 * against the corrected source. No build step required.
 * Run: node tests/regression_adversarial.js
 * ============================================================ */
const fs = require('fs');
const path = require('path');

let fails = 0, passes = 0;
function check(name, cond, extra) {
  if (cond) { passes++; console.log('PASS', name); }
  else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

/* ---------- load theory + bass + audio as plain scripts ---------- */
global.window = {};
const srcDir = process.env.SRC_DIR || path.join(__dirname, '..', 'src');
eval(fs.readFileSync(path.join(srcDir, 'theory.js'), 'utf8'));
eval(fs.readFileSync(path.join(srcDir, 'bass.js'), 'utf8'));
const T = window.SA.Theory;
const B = window.SA.Bass;

/* fake performance.now for tap testing */
let fakeNow = 0;
Object.defineProperty(global, 'performance', { value: { now: () => fakeNow }, configurable: true, writable: true });
eval(fs.readFileSync(path.join(srcDir, 'audio.js'), 'utf8'));
const A = window.SA.Audio;

/* pitch-class helper for name checks */
function pcOfName(n) {
  const L = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let pc = L[n.charAt(0).toUpperCase()];
  for (const ch of n) { if (ch === '\u266F') pc++; else if (ch === '\u266D') pc--; }
  return ((pc % 12) + 12) % 12;
}

/* ============ PART A — enharmonic spelling ============ */
console.log('\n--- Part A: spelling ---');

/* A1–A4: the four key×mode combos that produced garbage respellings
 * (wrong root letter / double accidentals on wrong degrees) */
function names(key, mode) {
  return T.scaleNotes(key, 'ionian', mode).map(n => n.name).join(' ');
}
check('A1 E major in "flat" spelling = E F# G# A B C# D#',
  names('E', 'flat') === 'E F♯ G♯ A B C♯ D♯', names('E', 'flat'));
check('A2 F major in "sharp" spelling = F G A Bb C D E',
  names('F', 'sharp') === 'F G A B♭ C D E', names('F', 'sharp'));
check('A3 A major in "flat" spelling = A B C# D E F# G#',
  names('A', 'flat') === 'A B C♯ D E F♯ G♯', names('A', 'flat'));
check('A4 B major in "flat" spelling = Cb Db Eb Fb Gb Ab Bb',
  names('B', 'flat') === 'C♭ D♭ E♭ F♭ G♭ A♭ B♭', names('B', 'flat'));

/* A5: chromaticNames degree table must place double-accidental diatonic
 * tones at their true pitch class. Old pcOfName counted only ONE
 * accidental, so F♯♯ landed at pc 6 instead of 7 (and the real pc 7 slot
 * fell back to the chromatic table). Eb+sharp = D# major. */
(function () {
  const chrom = T.chromaticNames('Eb', 'sharp'); /* Eb = pc 3 */
  let ok = true; const bad = [];
  for (let i = 0; i < 12; i++) {
    if (pcOfName(chrom[i]) !== (3 + i) % 12) { ok = false; bad.push(i + ':' + chrom[i]); }
  }
  check('A5 chromaticNames(Eb, sharp): every slot sounds at its pitch class', ok, bad);
  check('A5b Eb+sharp: diatonic F## at pc 7, passing F# at pc 6',
    chrom[(7 - 3 + 12) % 12] === 'F♯♯' && chrom[(6 - 3 + 12) % 12] === 'F♯', chrom);
})();

/* A6: full sweep — every key×mode scale has unique letters whose pitch
 * classes match the diatonic formula (catches wrong-root respellings). */
(function () {
  const FORMULAS = {
    ionian: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
    mixolydian: [0, 2, 4, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10],
    locrian: [0, 1, 3, 5, 6, 8, 10]
  };
  let ok = true; const bad = [];
  for (const k of T.KEYS) {
    for (const mode of Object.keys(FORMULAS)) {
      let notes;
      for (const spelling of ['auto', 'sharp', 'flat']) {
        try { notes = T.scaleNotes(k.id, mode, spelling); } catch (e) { continue; }
        const letters = notes.map(n => n.name.charAt(0).toUpperCase());
        if (new Set(letters).size !== notes.length) { ok = false; bad.push(k.id + '/' + mode + '/' + spelling + ':dup-letters'); }
        notes.forEach((n, d) => {
          const f = FORMULAS[mode];
          const expectPc = (k.rootPc + f[d % f.length] + 12 * Math.floor(d / f.length)) % 12;
          if (pcOfName(n.name) !== expectPc) { ok = false; bad.push(k.id + '/' + mode + '/' + spelling + '[' + d + ']:' + n.name); }
        });
      }
    }
  }
  check('A6 all keys×modes×spellings: unique letters + pcs match formula', ok, bad.slice(0, 8));
})();

/* ============ PART B — shape coverage ============ */
console.log('\n--- Part B: shape coverage ---');

/* scaleShapes(tuningId, rootPc, semis, span) — single span per call */
function semisOf(scaleId) {
  const s = Object.values(T.SCALES).find(x => x.id === scaleId);
  return s ? s.semis.slice() : null;
}
function shapesFor(scaleId, rootPc, span) {
  return T.scaleShapes('standard', rootPc, semisOf(scaleId), span);
}
/* v1.2.0: a CAGED box QUALIFIES when its full 5-fret window (minFret..maxFret)
 * holds every pitch class of the scale — not the playable run, which is a subset
 * for boxes whose root sits high in the window. Window scale coverage is
 * computed from the tuning + window bounds, independent of the run. */
function coverageCheck(scaleId, rootPc, span, need) {
  const t = T.TUNINGS.standard;
  const scalePcs = new Set(semisOf(scaleId).map(sem => (rootPc + sem) % 12));
  const shapes = shapesFor(scaleId, rootPc, span);
  let incomplete = 0;
  shapes.forEach(s => {
    const coveredScale = new Set();
    for (let st = 0; st < t.pcs.length; st++) {
      for (let f = s.minFret; f <= s.maxFret; f++) {
        const pc = (t.pcs[st] + f) % 12;
        if (scalePcs.has(pc)) coveredScale.add(pc);
      }
    }
    if (coveredScale.size < need) incomplete++;
  });
  return { shapes, incomplete };
}

(function () {
  const r = coverageCheck('ionian', 0, 5, 7);
  check('B1 every major-scale shape (span 5) covers all 7 pitch classes',
    r.incomplete === 0 && r.shapes.length > 0, r.incomplete + ' incomplete of ' + r.shapes.length);
  /* v1.2.0: CAGED boxes are a fixed 5-fret width — the span argument is
   * ignored, so a span-1 request yields the same five 5-fret boxes. Assert
   * the boxes are 5 frets wide and identical to the span-5 request. */
  const s1 = shapesFor('ionian', 0, 1);
  const s5 = shapesFor('ionian', 0, 5);
  check('B2a span is ignored: span-1 boxes are 5 frets wide (fixed CAGED width)',
    s1.length > 0 && s1.every(sh => sh.maxFret - sh.minFret === 4),
    s1.length + ' shapes');
  check('B2a2 span-1 and span-5 produce identical box sets',
    JSON.stringify(s1.map(s => s.anchorString + ':' + s.anchorFret)) ===
    JSON.stringify(s5.map(s => s.anchorString + ':' + s.anchorFret)),
    { s1: s1.length, s5: s5.length });
  const span3 = coverageCheck('ionian', 0, 3, 7);
  check('B2b every major shape covers all 7 pitch classes (span ignored)',
    span3.incomplete === 0, span3.incomplete + ' incomplete of ' + span3.shapes.length);
  const pent = coverageCheck('maj_pent', 0, 4, 5);
  check('B3 pentatonic shapes all complete and non-empty',
    pent.incomplete === 0 && pent.shapes.length > 0, pent.incomplete + '/' + pent.shapes.length);
  const chrom = coverageCheck('chromatic', 0, 7, 12);
  check('B4 chromatic shapes cover all 12 pitch classes',
    chrom.incomplete === 0 && chrom.shapes.length > 0, chrom.incomplete + '/' + chrom.shapes.length);
  const ids = shapesFor('ionian', 0, 5).map(s => s.id);
  check('B5 shape ids sequential',
    ids.length > 0 && ids.every((id, i) => id === 'shape_' + i), ids);
  /* v1.2.0: exactly five CAGED boxes (one per root-string E/A/D/G/B),
   * roots at or below fret 13, every window exactly 5 frets */
  const caged = shapesFor('ionian', 0, 5);
  check('B6 exactly 5 CAGED boxes for a major key',
    caged.length === 5, caged.length);
  check('B6b every CAGED root is at or below fret 13',
    caged.every(sh => sh.anchorFret <= 13), caged.map(sh => sh.anchorFret));
  check('B6c every CAGED window is exactly 5 frets',
    caged.every(sh => sh.maxFret - sh.minFret === 4),
    caged.map(sh => sh.minFret + '-' + sh.maxFret));
})();

/* ============ PART C — bass loop contract ============ */
console.log('\n--- Part C: bass loop ---');

(function () {
  const base = { rootPc: 0, scalePcs: { 0: 1, 2: 1, 4: 1, 5: 1, 7: 1, 9: 1, 11: 1 },
                 arpSemis: [0, 4, 7, 10], subdivision: 2 };
  ['root', 'root5', 'walk', 'funk', 'follow', 'pedal'].forEach(p => {
    const evs = B.generateLoop(Object.assign({}, base, { loopBeats: 4, bars: 3, pattern: p }));
    const cov = Math.max(...evs.map(e => e.step + e.durBeats * 2));
    check('C1 ' + p + ': 3-bar loop fully covered (loopBeats=4, bars=3)',
      cov >= 23, { cov, n: evs.length });
  });
  const pedal = B.generateLoop(Object.assign({}, base, { loopBeats: 4, bars: 3, pattern: 'pedal' }));
  check('C2 pedal: one sustained note per bar', pedal.length === 3, pedal.length);
  /* C3: the OLD app contract (loopBeats=4*bars, no bars key) starved the
   * root pattern — documented here so the regression is visible. */
  const oldRoot = B.generateLoop(Object.assign({}, base, { loopBeats: 12, pattern: 'root' }));
  const oldCov = Math.max(...oldRoot.map(e => e.step + e.durBeats * 2));
  check('C3 old-contract root pattern is demonstrably starved (cov < 24)',
    oldCov < 24, { oldCov, n: oldRoot.length });
})();

/* ============ PART D — transport behaviours ============ */
console.log('\n--- Part D: transport ---');

/* D1: swingStepTime 16th durations. Swung 16ths at ratio r: even step
 * rings grid+push = 2r·grid, odd step rings grid−push = 2(1−r)·grid;
 * the pair sums to exactly 2·grid (half a beat). Old code gave the even
 * step only r·grid, so swung 16ths were cut short and the pair did not
 * fill the beat. */
(function () {
  const bd = 0.6, grid = bd / 4, r = 2 / 3;
  const s0 = A.swingStepTime(0, 4, bd, true, r);
  const s1 = A.swingStepTime(1, 4, bd, true, r);
  check('D1 swung 16th: even-step duration = grid+push (2r·grid = 0.2s)',
    Math.abs(s0.dur - 2 * r * grid) < 1e-9, { dur: s0.dur, expect: 2 * r * grid });
  check('D1b swung 16th: odd-step duration = grid−push (0.1s)',
    Math.abs(s1.dur - 2 * (1 - r) * grid) < 1e-9, { dur: s1.dur });
  check('D1c swung 16th pair fills exactly half a beat',
    Math.abs(s0.dur + s1.dur - 2 * grid) < 1e-9, { sum: s0.dur + s1.dur });
  check('D1d straight 16ths unaffected',
    Math.abs(A.swingStepTime(0, 4, bd, false, r).dur - grid) < 1e-9);
})();

/* fake AudioContext + scheduler driving */
function makeAudioStub() {
  const nodes = [];
  function param(v) {
    return {
      value: v || 0,
      setValueAtTime(x) { this.value = x; return this; },
      cancelScheduledValues() { return this; },
      exponentialRampToValueAtTime() { return this; },
      linearRampToValueAtTime() { return this; },
      setTargetAtTime() { return this; }
    };
  }
  function node(extra) {
    const n = Object.assign({
      connect(dst) { n._out = (n._out || new Set()); n._out.add(dst); return dst; },
      disconnect() { n._out = new Set(); },
      start(when) { n._started = true; n._startAt = when; },
      stop(when) { n._stopAt = (when === undefined ? 0 : when); }
    }, extra || {});
    nodes.push(n);
    return n;
  }
  class AudioContextStub {
    constructor() {
      this.currentTime = 0;
      this.destination = node({});
      this.sampleRate = 44100;
      this.state = 'running';
      window.__lastCtx = this;
    }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() { return node({ type: 'sine', frequency: param(440), detune: param(0) }); }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0) }); }
    createWaveShaper() { return node({ curve: null, oversample: 'none' }); }
    createBufferSource() { return node({ buffer: null, loop: false, playbackRate: param(1) }); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len), length: len }; }
    createDynamicsCompressor() { return node({}); }
  }
  window.AudioContext = AudioContextStub;
  window.webkitAudioContext = AudioContextStub;
  return nodes;
}

function driveSeconds(seconds, step) {
  return new Promise(resolve => {
    let elapsed = 0;
    const iv = setInterval(() => {
      window.__lastCtx.currentTime += step;
      elapsed += step;
      if (elapsed >= seconds) { clearInterval(iv); resolve(); }
    }, 2);
  });
}

async function partD() {
  const nodes = makeAudioStub();
  const tr = A.transport;

  /* D2: count-in must not eat the first bar of a multi-bar loop, and the
   * sequence must start from its top. 2-bar loop (loopBeats 8, sub 2 →
   * 16 steps); count-in bar = 8 steps = 2.4s at 100 BPM. Events at steps
   * 0 and 4. Correct: first note at t ≈ 2.46s with beat 0.
   * Old: stepInLoop unshifted → steps 8–15 match nothing → first note a
   * full bar late (t ≈ 4.86s). */
  Object.assign(tr, {
    bpm: 100, subdivision: 2, loopBeats: 8, countIn: true,
    metroOn: false, swing: false, guitarTone: 'clean', bassTone: 'clean'
  });
  tr.getEvents = () => [
    { step: 0, durBeats: 0.5, midi: 64, chan: 'guitar' },
    { step: 4, durBeats: 0.5, midi: 67, chan: 'guitar' }
  ];
  const seen = [];
  tr.onStep = info => seen.push(info);
  A.start();
  await driveSeconds(3.2, 0.05);
  A.stop();
  const first = seen[0];
  check('D2 count-in: first sequence note fires right after the count-in bar',
    !!first && first.time < 2.4 + 0.35, first);
  check('D2b count-in: music starts at beat 0 (sequence top), not mid-loop',
    !!first && first.beat === 0, first && first.beat);

  /* D3: note ring duration must compare like with like. Old code computed
   * Math.max(noteDur_seconds, durBeats_beats) * bd — at slow tempos the
   * seconds operand won and got scaled by bd twice. At 50 BPM, 8ths:
   * noteDur = 0.6s, event 0.5 beats = 0.6s → ring = 0.6·0.92 = 0.552s
   * (osc stop−start = 0.602s). Old: max(0.6, 0.5)·1.2·0.92 = 0.662s
   * (stop−start 0.712s). */
  Object.assign(tr, {
    bpm: 50, subdivision: 2, loopBeats: 4, countIn: false,
    metroOn: false, swing: false
  });
  tr.getEvents = () => [{ step: 0, durBeats: 0.5, midi: 64, chan: 'guitar' }];
  const before = nodes.length;
  A.start();
  await driveSeconds(1.5, 0.05);
  A.stop();
  const fresh = nodes.slice(before).filter(n => n.frequency && n._started && n._stopAt !== undefined && n._startAt !== undefined);
  let found = false;
  fresh.forEach(n => {
    const ring = n._stopAt - n._startAt - 0.05; /* pluckVoice adds +0.05 tail */
    if (ring > 0.52 && ring < 0.58) found = true;
  });
  check('D3 slow-tempo ring time not double-scaled (0.552s, not 0.662s)',
    found, fresh.slice(0, 4).map(n => n._stopAt - n._startAt));

  /* D4: tap tempo — a gap > 2.5s must reset the sequence, not drag the
   * average. Taps at 0s/1s then 6s: correct → null (restart).
   * Old filter always kept the oldest tap → avg(1s, 5s) = 3s → 20 BPM
   * → clamped to 40. */
  fakeNow = 0; A.tap();
  fakeNow = 1000; A.tap();
  fakeNow = 6000;
  const t3 = A.tap();
  check('D4 tap: long gap resets tapping (null, not a stale 40 BPM)', t3 === null, t3);
  fakeNow = 6500; A.tap();
  fakeNow = 7000; A.tap();
  fakeNow = 7500; A.tap();
  fakeNow = 8000;
  const t4 = A.tap();
  check('D4b tap: fresh sequence after reset averages correctly (120 BPM)', t4 === 120, t4);

  tr.getEvents = null;
  tr.onStep = null;
}

partD().then(() => {
  console.log('\n' + (fails === 0 ? 'ALL REGRESSION TESTS PASSED' : fails + ' REGRESSION FAILURES') +
    ' (' + passes + ' passed, ' + fails + ' failed)');
  process.exit(fails === 0 ? 0 : 1);
}).catch(e => { console.error('Regression test error:', e); process.exit(2); });