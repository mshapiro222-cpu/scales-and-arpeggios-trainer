/* cycle_and_labels_test.js — regression tests for the v1.1.4 fixes:
 *
 *  (A) Fretboard interval-label vocabulary. intervalLabelForSemi() used to
 *      return chord-extension labels ('b9','9','11') for 1/2/5 semitones,
 *      which contradicted the scale-degree formula shown in the info strip
 *      (theory.js SEMI_SYMBOL: 1 ♭2 2 ♭3 3 4 ♭5 5 ♭6 6 ♭7 7). The fix makes
 *      the fretboard speak the same scale-degree vocabulary (R b2 2 b3 3 4
 *      b5 5 b6 6 b7 7). intervalCategory() already accepted both vocabularies,
 *      so colours are unchanged — this test locks that in too.
 *
 *  (B) Cycle-tab arpeggio cramming. On the Cycle tab a full-neck diatonic 7th
 *      chord yields 16 positions, but a 1-bar segment only has 8 steps
 *      (cycleBars * 4 * subdivision). buildGuitarEvents(..., {spread:true})
 *      used to stack TWO notes on every step (a double-stop wash). The fix
 *      keeps the first `steps` notes (pitch-class-complete for ordered
 *      patterns) so each note lands on its own step. This test plays the
 *      default cycle and asserts exactly one guitar note per step.
 *
 * Runs against the built HTML (HTML_PATH override for variant testing).
 * Virtual audio clock + the app's real 25ms scheduler (live_switch_test.js
 * harness approach).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const htmlPath = process.env.HTML_PATH || path.join(__dirname, '..', 'Scales_and_Arpeggios.html');
if (!fs.existsSync(htmlPath)) {
  console.error('Built HTML not found — run python3 build.py first.');
  process.exit(1);
}
const html = fs.readFileSync(htmlPath, 'utf8');

let fails = 0;
function check(name, cond, extra) {
  if (cond) { console.log('PASS', name); }
  else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

/* ---------- audio stub (clock driven manually) ---------- */
function makeAudioStub(w) {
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
    return Object.assign({ connect(dd) { return dd; }, disconnect() {}, start() {}, stop() {} }, extra || {});
  }
  class AudioContextStub {
    constructor() {
      this.currentTime = 0; this.destination = node({});
      this.sampleRate = 44100; this.state = 'running';
      w.__ctx = this;
    }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() { return node({ type: 'sine', frequency: param(440) }); }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0) }); }
    createWaveShaper() { return node({ curve: null }); }
    createBufferSource() { return node({ buffer: null, playbackRate: param(1) }); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len), length: len }; }
    createDynamicsCompressor() { return node({}); }
  }
  w.AudioContext = AudioContextStub;
  w.webkitAudioContext = AudioContextStub;
}

const store = {};
const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  url: 'file://' + htmlPath,
  beforeParse(w) {
    makeAudioStub(w);
    Object.defineProperty(w, 'localStorage', {
      value: {
        getItem: k => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: k => { delete store[k]; }
      }, configurable: true
    });
    w.onerror = function (msg) { console.log('PAGE ERROR:', msg); fails++; };
    process.on('uncaughtException', e => { console.log('UNCAUGHT:', e.message); fails++; });
  }
});

const w = dom.window, d = w.document;
const FB = () => w.SA.Fretboard;
const tr = () => w.SA.Audio.transport;
const state = () => w.SA.App.getState();

/* ---------- clock pumps ---------- */
function pumpUntil(cond, budgetMs, step) {
  step = step || 0.02;
  const startReal = Date.now();
  return new Promise(resolve => {
    const iv = setInterval(() => {
      let ok = false;
      try { if (w.__ctx) w.__ctx.currentTime += step; ok = !!cond(); }
      catch (e) { console.log('CLOCK ERROR:', e.message); fails++; }
      if (ok || Date.now() - startReal > budgetMs) { clearInterval(iv); resolve(ok); }
    }, 1);
  });
}
function run(seconds, step) {
  return new Promise(resolve => {
    let el = 0;
    const iv = setInterval(() => {
      try { if (w.__ctx) w.__ctx.currentTime += step; } catch (e) { /* ignore */ }
      el += step;
      if (el >= seconds) { clearInterval(iv); resolve(); }
    }, 2);
  });
}

/* ---------- helpers ---------- */
function setCb(id, v) {
  const c = d.getElementById(id);
  if (!c) { check('checkbox ' + id + ' exists', false); return; }
  c.checked = v;
  c.dispatchEvent(new w.Event('change', { bubbles: true }));
}
function click(id) {
  const b = d.getElementById(id);
  if (!b) { check('button ' + id + ' exists', false); return; }
  b.click();
}
function stopIfRunning() { if (tr().running) click('playBtn'); }

async function main() {
  await run(0.1, 0.05); /* page init */
  check('SA.Fretboard present', !!(w.SA && w.SA.Fretboard));
  check('SA.App present', !!(w.SA && w.SA.App));

  /* ============ PART A: interval-label vocabulary ============ */
  /* Hardcoded ground truth: scale-degree labels, root 'R', ASCII flat 'b'.
   * Matches theory.js SEMI_SYMBOL (1 ♭2 2 ♭3 3 4 ♭5 5 ♭6 6 ♭7 7) in degree
   * vocabulary — the whole point of the fix is that the two now agree. */
  const GT_LABELS = ['R', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];
  for (let s = 0; s < 12; s++) {
    check('A: intervalLabelForSemi(' + s + ') === ' + GT_LABELS[s],
      FB().intervalLabelForSemi(s) === GT_LABELS[s], FB().intervalLabelForSemi(s));
  }
  /* The three specific semitones the bug touched (old: b9 / 9 / 11). */
  check('A: semitone 1 is b2 (NOT b9)', FB().intervalLabelForSemi(1) === 'b2', FB().intervalLabelForSemi(1));
  check('A: semitone 2 is 2 (NOT 9)', FB().intervalLabelForSemi(2) === '2', FB().intervalLabelForSemi(2));
  check('A: semitone 5 is 4 (NOT 11)', FB().intervalLabelForSemi(5) === '4', FB().intervalLabelForSemi(5));
  /* Octave wrapping + negative offsets. */
  check('A: wraps at octave (12 -> R)', FB().intervalLabelForSemi(12) === 'R', FB().intervalLabelForSemi(12));
  check('A: wraps negative (-1 -> 7)', FB().intervalLabelForSemi(-1) === '7', FB().intervalLabelForSemi(-1));
  check('A: wraps negative (-11 -> b2)', FB().intervalLabelForSemi(-11) === 'b2', FB().intervalLabelForSemi(-11));

  /* intervalCategory must still classify the new labels (colours unchanged). */
  const GT_CAT = {
    'R': 'root', 'b3': 'third', '3': 'third', 'b5': 'fifth', '5': 'fifth',
    'b7': 'seventh', '7': 'seventh', 'b2': 'second', '2': 'second',
    '4': 'fourth', 'b6': 'sixth', '6': 'sixth'
  };
  for (const label in GT_CAT) {
    const semi = GT_LABELS.indexOf(label);
    if (semi < 0) { check('A: category lookup for ' + label, false, 'label not in GT'); continue; }
    check('A: intervalCategory(' + label + ') === ' + GT_CAT[label],
      FB().intervalCategory(label) === GT_CAT[label], FB().intervalCategory(label));
  }

  /* ============ PART B: cycle-tab arpeggio fits the bar segment ============ */
  /* Default cycle state: 7ths, ascending, 1 bar/chord, full neck 0-22,
   * pattern 'up'. Each diatonic 7th chord has 16 positions over 0-22 but a
   * 1-bar segment has only 8 steps -> the cramming scenario. */
  stopIfRunning();
  setCb('metroCb', false);  /* isolate guitar events */
  setCb('bassCb', false);   /* bass off (default) — guitar only */
  d.querySelector('[data-tab="cycle"]').click();
  const stB = state();
  check('B: on cycle tab with default cycle settings',
    stB.tab === 'cycle' && stB.cycleDepth === '7ths' && stB.cycleOrder === 'asc' &&
    stB.cycleBars === 1 && stB.pattern === 'up' && stB.minFret === 0 && stB.maxFret === 22,
    { tab: stB.tab, depth: stB.cycleDepth, bars: stB.cycleBars, pattern: stB.pattern });

  click('playBtn');
  const okB = await pumpUntil(() => !!tr()._eventsForLoop, 800);
  check('B: playback produced an event cache', okB, tr()._eventsForLoop ? tr()._eventsForLoop.length : null);

  const guitar = (tr()._eventsForLoop || []).filter(e => e.chan === 'guitar');
  /* Count guitar notes per step. */
  const perStep = {};
  guitar.forEach(e => { perStep[e.step] = (perStep[e.step] || 0) + 1; });
  const maxPerStep = Math.max(0, ...Object.values(perStep));
  const stepsWithMultiple = Object.keys(perStep).filter(k => perStep[k] > 1);
  check('B: at most ONE guitar note per step (no double-stop wash)',
    maxPerStep === 1, { maxPerStep, doubled: stepsWithMultiple.slice(0, 8) });

  /* Loop length = 7 chords * 1 bar * 4 beats = 28 beats; at subdivision 2 the
   * transport schedules 28*2 = 56 steps. With the fix every step carries
   * exactly one guitar note, so the guitar count equals the step count. */
  const expectedSteps = tr().loopBeats * tr().subdivision;
  check('B: guitar note count === scheduled steps (' + expectedSteps + ')',
    guitar.length === expectedSteps, { guitar: guitar.length, expectedSteps });

  /* Pitch-class completeness: the fix keeps a pitch-class-complete prefix, so
   * every chord tone still sounds. C-major 7ths use pcs {C,E,G,B} plus the
   * diatonic substitutions; assert the played set covers at least 4 distinct
   * pitch classes (a chord) rather than collapsing. */
  const distinctPcs = new Set(guitar.map(e => ((e.midi % 12) + 12) % 12));
  check('B: arpeggio still covers multiple chord tones (>=4 distinct pcs)',
    distinctPcs.size >= 4, [...distinctPcs].sort());

  stopIfRunning();
  check('B: transport stopped cleanly', tr().running === false);

  console.log('\n' + (fails === 0 ? 'ALL CHECKS PASSED' : fails + ' CHECK(S) FAILED'));
  process.exit(fails === 0 ? 0 : 1);
}

main().catch(e => { console.error('TEST ERROR', e); process.exit(2); });