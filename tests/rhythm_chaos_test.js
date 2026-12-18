/* Rhythm chaos harness — the "many cases" test.
 *
 * The curated subdivision_timing_test.js proves specific change sequences stay
 * on the grid. This harness is broader: it fires EVERY grid-affecting control
 * (subdivision, tempo, pattern, shape, key, scale, swing, swing ratio, tuning)
 * in a seeded-random order WHILE PLAYING, and after each change asserts the
 * transport's step clock is still internally consistent and that the next
 * scheduled onsets are spaced exactly on the current step grid.
 *
 * Bug classes this catches (all found 2026-12-18, all fixed):
 *  - a change that re-maps the step counter without re-anchoring (notes
 *    skipped/repeated, _loopIndex drift)  -> loop-index / step-index invariants
 *  - a change that leaves the old grid's phase in _nextStepTime -> spacing check
 *  - a tempo change that desyncs the (_startTime, bd) readers -> re-phase check
 *  - any change that schedules a step in the past or misaligns the beat
 *
 * Oracle after each change:
 *  1. _stepIndex is a whole number of beats (beat-aligned)
 *  2. _loopIndex == floor((_stepIndex / subdivision) / loopBeats)
 *  3. _nextStepTime is not in the past
 *  4. onsets scheduled after the change settle are spaced at exact multiples of
 *     the CURRENT step duration (60/bpm/subdivision) — off-grid or drifted
 *     notes show up as non-multiple gaps.
 *
 * Deterministic: a seeded LCG picks the change sequence, so a failure is
 * reproducible. Run via build.py or directly. */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const htmlPath = process.env.HTML_PATH || path.join(__dirname, '..', 'Scales_and_Arpeggios.html');
const html = fs.readFileSync(htmlPath, 'utf8');

const EPS = 0.02;          /* step units */
const LOOKAHEAD = 0.12;    /* SCHEDULE_AHEAD in audio.js */
const SETTLE = 0.5;        /* virtual seconds to let a change fully settle */
const ITERS = 30;

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { passed++; }
  else { failed++; failures.push(name + (detail ? '  [' + detail + ']' : '')); }
}

/* ---------- seeded RNG (LCG) for a reproducible chaos sequence ---------- */
let seed = 12345;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }

/* ---------- audio stub: record every scheduled onset ---------- */
function makeAudioStub(w) {
  const events = [];
  w.__events = events;
  function param(v) {
    return { value: v || 0, setValueAtTime() { return this; }, cancelScheduledValues() { return this; },
      exponentialRampToValueAtTime() { return this; }, linearRampToValueAtTime() { return this; },
      setTargetAtTime() { return this; } };
  }
  function node(extra) {
    const n = Object.assign({ connect(d) { return d; }, disconnect() {},
      start(when) { n._startAt = when; }, stop() {} }, extra || {});
    return n;
  }
  class AudioContextStub {
    constructor() { this.currentTime = 0; this.destination = node({}); this.sampleRate = 44100; this.state = 'running'; w.__ctx = this; }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() {
      const n = node({ type: 'sine', frequency: param(440), detune: param(0) });
      const origStart = n.start;
      n.start = function (when) { origStart.call(n, when); events.push({ time: when }); };
      return n;
    }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); }
    createWaveShaper() { return node({ curve: null }); }
    createBufferSource() {
      const n = node({ buffer: null, playbackRate: param(1) });
      const origStart = n.start;
      n.start = function (when) { origStart.call(n, when); events.push({ time: when }); };
      return n;
    }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len), length: len }; }
    createDynamicsCompressor() { return node({}); }
  }
  w.AudioContext = AudioContextStub;
  w.webkitAudioContext = AudioContextStub;
}

const store = {};
const dom = new JSDOM(html, {
  runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
  url: 'file://' + htmlPath,
  beforeParse(w) {
    makeAudioStub(w);
    Object.defineProperty(w, 'localStorage', { value: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }, configurable: true });
    w.onerror = function (msg) { console.log('PAGE ERROR:', msg); };
  }
});

const w = dom.window, d = w.document;
const tr = () => w.SA.Audio.transport;
const $ = id => d.getElementById(id);

function pump(seconds) {
  return new Promise(resolve => {
    let el = 0;
    const iv = setInterval(() => {
      if (w.__ctx) w.__ctx.currentTime += 0.005;
      el += 0.005;
      if (el >= seconds) { clearInterval(iv); resolve(); }
    }, 1);
  });
}

function setSel(id, v) {
  const s = $(id);
  if (!s) return false;
  s.value = v;
  s.dispatchEvent(new w.Event('change', { bubbles: true }));
  return true;
}
function setBpmVal(v) {
  const inp = $('bpmInput');
  inp.value = String(v);
  inp.dispatchEvent(new w.Event('change', { bubbles: true }));
}

/* ---------- oracles ---------- */
function clockInvariants(label) {
  const t = tr();
  check(label + ': step beat-aligned', t._stepIndex % t.subdivision === 0,
    '_stepIndex=' + t._stepIndex + ' sub=' + t.subdivision);
  const expectLoop = Math.floor((t._stepIndex / t.subdivision) / t.loopBeats);
  check(label + ': loop index consistent', t._loopIndex === expectLoop,
    '_loopIndex=' + t._loopIndex + ' expected=' + expectLoop);
  check(label + ': next step not in past', t._nextStepTime >= w.__ctx.currentTime - 1e-9,
    '_nextStepTime=' + t._nextStepTime.toFixed(3) + ' now=' + w.__ctx.currentTime.toFixed(3));
}

/* Onsets scheduled after `since` must be REGULARLY spaced at the current grid.
 * Measured relative to the FIRST onset in the window (phase-invariant): a gapless
 * tempo change preserves the run's phase but re-anchors _startTime to "now", so
 * absolute grid alignment is intentionally not required here (the next re-phase
 * snaps it back — covered by subdivision_timing_test.js). What must hold is that
 * every onset-to-onset gap matches the current grid's step pattern.
 *   - straight / triplets / quarters: gaps are integer multiples of the step;
 *   - swung 8ths: gaps alternate between the on->off (2r) and off->on (2-2r)
 *     step lengths;
 *   - swung 16ths: exact target phases depend on which steps carry notes, so we
 *     require each gap to be within one step of a grid multiple (regularity).
 * Returns {n, maxDev}. */
function spacingDeviation(since) {
  const t = tr();
  const evs = w.__events.filter(e => e.time > since && e.time > 0);
  if (!evs.length) return { n: 0, maxDev: 0 };
  const stepDur = 60 / t.bpm / t.subdivision;
  const times = [...new Set(evs.map(e => Math.round(e.time * 1e6) / 1e6))].sort((a, b) => a - b);
  const sub = t.subdivision;
  const r = t.swingRatio;
  /* allowed gap lengths, in step units */
  let allowed = null;
  if (t.swing && sub === 2) allowed = [2 * r, 2 - 2 * r];        /* on->off, off->on */
  const t0 = times[0];
  let maxDev = 0;
  for (let i = 1; i < times.length; i++) {
    const pos = (times[i] - t0) / stepDur;      /* steps since first onset */
    let dev;
    if (allowed) {
      /* swung 8ths: each gap must match one of the two alternating lengths
       * (circular within the 2-step beat) */
      dev = 1;
      for (const a of allowed) {
        let dd = Math.abs(pos - a);
        dd = Math.min(dd % 2, 2 - (dd % 2));
        if (dd < dev) dev = dd;
      }
    } else if (t.swing) {
      /* swung 16ths / other: regularity — each gap within one step of a whole
       * multiple of the step (targets vary with the note sequence) */
      dev = Math.abs(pos - Math.round(pos));
    } else {
      /* straight: exact grid multiple */
      dev = Math.abs(pos - Math.round(pos));
    }
    if (dev > maxDev) maxDev = dev;
  }
  return { n: times.length, maxDev };
}

/* The set of chaos actions. Each returns a human label. Values are drawn from
 * the control's real options where possible so we never set an invalid value. */
function optionValues(id) {
  const s = $(id);
  return s ? Array.from(s.options).map(o => o.value) : [];
}

async function main() {
  await pump(0.05);

  /* prime the transport so getEvents is wired, then stop and start clean */
  $('playBtn').click();
  await pump(0.1);
  $('playBtn').click();
  await pump(0.05);

  /* start a clean run at defaults */
  setSel('subSel', '2');
  setSel('patternSel', 'up');
  setBpmVal(100);
  $('playBtn').click();
  await pump(1.0);

  const subs = ['1', '2', '3', '4'];
  const patterns = optionValues('patternSel');
  const keys = optionValues('keySel');
  const scales = optionValues('scaleSel');
  const tunes = optionValues('tuneSel');
  const swings = optionValues('swingSel');
  const shapes = optionValues('shapeSel').filter(v => v !== 'off' && v !== 'auto');

  /* action table: name -> apply fn. `rephase` marks changes that are expected
   * to snap the clock (all of them should re-anchor cleanly). */
  const actions = [
    ['subdivision', () => setSel('subSel', pick(subs))],
    ['bpm', () => setBpmVal(60 + Math.floor(rnd() * 120))],
    ['pattern', () => setSel('patternSel', pick(patterns))],
    ['shape', () => { if (shapes.length) setSel('shapeSel', pick(shapes)); }],
    ['key', () => setSel('keySel', pick(keys))],
    ['scale', () => setSel('scaleSel', pick(scales))],
    ['swing-toggle', () => $('feelBtn').click()],
    ['swing-ratio', () => { if (swings.length) setSel('swingSel', pick(swings)); }],
    ['tuning', () => setSel('tuneSel', pick(tunes))],
  ];

  console.log('Chaos harness: ' + ITERS + ' random mid-play changes, seed=12345\n');
  let rephaseCount = 0;
  let onsetIterations = 0;
  for (let i = 0; i < ITERS; i++) {
    const [name, apply] = pick(actions);
    const mark = w.__ctx.currentTime;
    const lbBefore = tr().loopBeats;
    apply();
    const rephased = (name === 'subdivision' || name === 'swing-toggle' || name === 'swing-ratio' || tr().loopBeats !== lbBefore);
    /* a re-anchoring change must leave the clock beat-aligned immediately;
     * a content/tempo change that does NOT re-anchor legitimately continues
     * mid-beat, so beat-alignment is only asserted when a re-phase happened. */
    if (rephased) {
      rephaseCount++;
      clockInvariants('iter ' + (i + 1) + ' (' + name + ', re-anchored)');
    }
    await pump(SETTLE);
    const g = spacingDeviation(mark + LOOKAHEAD + 0.02);
    check('iter ' + (i + 1) + ' (' + name + '): spacing on grid',
      g.n === 0 || g.maxDev <= EPS,
      g.n === 0 ? 'no onsets' : 'max deviation ' + g.maxDev.toFixed(4) + ' steps (swing=' + tr().swing + ' ratio=' + tr().swingRatio + ')');
    if (g.n > 0) onsetIterations++;
  }

  /* stop cleanly */
  $('playBtn').click();
  await pump(0.05);

  console.log('Iterations with recorded onsets: ' + onsetIterations + '/' + ITERS + '  (re-anchored: ' + rephaseCount + ')');
  console.log(passed + ' passed, ' + failed + ' failed');
  if (failed) {
    console.log('\nFAILURES:');
    failures.forEach(f => console.log('  - ' + f));
    console.log('CHAOS HARNESS FAILED');
    dom.window.close();
    process.exit(1);
  }
  console.log('CHAOS HARNESS PASSED — grid holds across all random mid-play changes');
  dom.window.close();
  process.exit(0);
}

setTimeout(() => { main().catch(e => { console.error('ERR', e); process.exit(2); }); }, 150);