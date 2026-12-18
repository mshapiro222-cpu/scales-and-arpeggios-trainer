/* Rhythm/subdivision timing suite — asserts the step clock stays on the grid
 * when settings change ON THE FLY (while playing).
 *
 * Bug family this guards (found 2026-12-18):
 *  1. subdivision switch mid-play left the old grid's phase in _nextStepTime
 *     while _stepIndex kept counting -> notes landed off-grid (fixed: rephase).
 *  2. loopBeats changes mid-play (pattern / shape / clamp / key / tab /
 *     cycle-bars) re-mapped the global step counter via stepsPerBar() without
 *     re-anchoring -> notes skipped/repeated and _loopIndex drifted
 *     (fixed: refreshEvents rephases when loopBeats changes).
 *  3. setBpm swapped beatDur() without re-anchoring _startTime, so every
 *     (_startTime, bd) reader — beat-position display, cycle banner, and
 *     rephase() itself — jumped by the tempo delta, and the NEXT re-phase
 *     snapped the sequence to the wrong beat (fixed: setTempo re-anchor).
 *  4. swing toggle / ratio change moved step placements mid-beat without a
 *     snap -> one stumbled step on the old grid (fixed: rephase).
 *
 * Oracle: after each change, every recorded onset must sit on the current
 * grid — offsets from the transport's own _startTime, in units of the current
 * step duration (60/bpm/subdivision), must be within EPS of an integer
 * (straight) or of {0, ratio} mod 1 (swung 8ths). EPS = 0.02 steps.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const htmlPath = process.env.HTML_PATH || path.join(__dirname, '..', 'Scales_and_Arpeggios.html');
const html = fs.readFileSync(htmlPath, 'utf8');

const EPS = 0.02;          /* steps */
const LOOKAHEAD = 0.12;    /* SCHEDULE_AHEAD in audio.js */
const MARGIN = 0.03;       /* extra safety past the lookahead */

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.log('  FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); }
}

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
      n.start = function (when) { origStart.call(n, when); events.push({ time: when, kind: 'osc' }); };
      return n;
    }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); }
    createWaveShaper() { return node({ curve: null }); }
    createBufferSource() {
      const n = node({ buffer: null, playbackRate: param(1) });
      const origStart = n.start;
      n.start = function (when) { origStart.call(n, when); events.push({ time: when, kind: 'buf' }); };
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

/* advance the fake clock in small ticks so the 25ms scheduler fires often */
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
  s.value = v;
  s.dispatchEvent(new w.Event('change', { bubbles: true }));
}
function setBpmVal(v) {
  const inp = $('bpmInput');
  inp.value = String(v);
  inp.dispatchEvent(new w.Event('change', { bubbles: true }));
}
function clickTab(name) {
  const b = d.querySelector('[data-tab="' + name + '"]');
  if (b) b.click();
}
function play() { $('playBtn').click(); }

/* ---------- grid oracle ---------- */
/* Target phases (in fractional-step units) of each step-within-beat under the
 * swing spec: 8ths -> off-beat pushed to ratio*beat; 16ths -> odd 16ths pushed
 * toward the next even 16th; triplets/quarters -> straight. */
function swingTargets(sub, r) {
  const targets = [];
  for (let j = 0; j < sub; j++) {
    let t; /* fraction of a beat */
    if (sub === 2) t = j === 0 ? 0 : r;
    else if (sub === 4) {
      const grid = 0.25, push = (r - 0.5) * grid * 2;
      t = j % 2 === 0 ? j * grid : j * grid + push;
    } else t = j / sub;
    targets.push(((t * sub) % 1 + 1) % 1);
  }
  return targets;
}

/* Collect onsets after `since` (audio-clock seconds) and measure how far each
 * lands from the current grid. Offsets are in STEP units. */
function gridOffsets(since) {
  const t = tr();
  const evs = w.__events.filter(e => e.time > since && e.time > 0);
  if (!evs.length) return { n: 0, maxOff: 0, worst: 0 };
  const stepDur = 60 / t.bpm / t.subdivision;
  const times = [...new Set(evs.map(e => Math.round(e.time * 1e6) / 1e6))].sort((a, b) => a - b);
  const targets = (t.swing && t.subdivision >= 2) ? swingTargets(t.subdivision, t.swingRatio) : null;
  let maxOff = 0, worst = 0;
  for (const tm of times) {
    const pos = (tm - t._startTime) / stepDur;    /* position in steps */
    let off;
    if (targets) {
      const m = ((pos % 1) + 1) % 1;
      off = 1;
      for (const tg of targets) {
        let dd = Math.abs(m - tg);
        dd = Math.min(dd, 1 - dd);                /* circular distance */
        if (dd < off) off = dd;
      }
    } else {
      off = Math.abs(pos - Math.round(pos));
    }
    if (off > maxOff) { maxOff = off; worst = tm; }
  }
  return { n: times.length, maxOff, worst };
}

function assertGrid(label, since) {
  const g = gridOffsets(since);
  check(label + ': onsets on grid', g.n > 0 && g.maxOff <= EPS,
    g.n === 0 ? 'no onsets recorded' : 'max offset ' + g.maxOff.toFixed(4) + ' steps (' +
    (g.maxOff * (60 / tr().bpm / tr().subdivision) * 1000).toFixed(1) + ' ms) at t=' + g.worst.toFixed(3));
  return g;
}

/* internal clock invariants that must hold right after a re-anchoring change */
function assertClockInvariants(label) {
  const t = tr();
  check(label + ': step index beat-aligned', t._stepIndex % t.subdivision === 0,
    '_stepIndex=' + t._stepIndex + ' sub=' + t.subdivision);
  const expectLoop = Math.floor((t._stepIndex / t.subdivision) / t.loopBeats);
  check(label + ': loop index consistent', t._loopIndex === expectLoop,
    '_loopIndex=' + t._loopIndex + ' expected=' + expectLoop);
  check(label + ': next step not in the past', t._nextStepTime >= w.__ctx.currentTime - 1e-9,
    '_nextStepTime=' + t._nextStepTime.toFixed(3) + ' now=' + w.__ctx.currentTime.toFixed(3));
}

/* After a TEMPO change the run keeps its current phase and simply re-spaces at
 * the new step duration (a tempo change must not gap or jump). So the oracle
 * here is uniform spacing: every onset-to-onset gap must be an exact multiple
 * of the NEW step duration — off-grid or mis-tempoed steps show up as
 * non-multiples. (Absolute grid alignment is asserted after the next re-phase
 * in scenario 3.) */
function assertUniformSpacing(label, since) {
  const t = tr();
  const evs = w.__events.filter(e => e.time > since && e.time > 0);
  if (!evs.length) { check(label + ': uniform spacing', false, 'no onsets recorded'); return; }
  const step = 60 / t.bpm / t.subdivision;
  const times = [...new Set(evs.map(e => Math.round(e.time * 1e6) / 1e6))].sort((a, b) => a - b);
  let maxDev = 0, worstGap = 0;
  for (let i = 1; i < times.length; i++) {
    const k = (times[i] - times[i - 1]) / step;
    const dev = Math.abs(k - Math.round(k));
    if (dev > maxDev) { maxDev = dev; worstGap = times[i] - times[i - 1]; }
  }
  check(label + ': gaps are exact multiples of the new step', maxDev <= EPS,
    'max deviation ' + maxDev.toFixed(4) + ' steps (gap ' + worstGap.toFixed(4) + 's, step ' + step.toFixed(4) + 's)');
}

async function main() {
  await pump(0.05);

  /* ============ 1. baseline: fresh start at sub=2 ============ */
  console.log('\n[1] baseline fresh start (sub=2)');
  play();
  await pump(2.0);
  assertGrid('baseline', -1);
  play(); /* stop */
  await pump(0.1);

  /* ============ 2. subdivision switches mid-play ============ */
  console.log('\n[2] subdivision 2->4->2->1->3 mid-play');
  play();
  await pump(0.6);
  let mark = w.__ctx.currentTime;
  setSel('subSel', '4');
  assertClockInvariants('sub=4');
  await pump(1.2);
  assertGrid('after 2->4', mark + LOOKAHEAD + MARGIN);

  mark = w.__ctx.currentTime;
  setSel('subSel', '2');           /* the original bug: 16ths -> 8ths */
  assertClockInvariants('sub=2');
  await pump(1.5);
  assertGrid('after 4->2', mark + LOOKAHEAD + MARGIN);

  mark = w.__ctx.currentTime;
  setSel('subSel', '1');
  assertClockInvariants('sub=1');
  await pump(1.2);
  assertGrid('after 2->1', mark + LOOKAHEAD + MARGIN);

  mark = w.__ctx.currentTime;
  setSel('subSel', '3');           /* triplets: no swing applied */
  assertClockInvariants('sub=3');
  await pump(1.2);
  assertGrid('after 1->3', mark + LOOKAHEAD + MARGIN);
  play(); /* stop */
  await pump(0.1);

  /* ============ 3. tempo change mid-play ============ */
  console.log('\n[3] BPM 100->140->90 mid-play, then subdivision');
  setSel('subSel', '2');
  play();
  await pump(0.8);
  let mark2 = w.__ctx.currentTime;
  setBpmVal(140);
  await pump(1.2);
  check('bpm applied', tr().bpm === 140, 'bpm=' + tr().bpm);
  assertUniformSpacing('after 100->140', mark2 + LOOKAHEAD + MARGIN);

  mark2 = w.__ctx.currentTime;
  setBpmVal(90);
  await pump(1.2);
  check('bpm applied', tr().bpm === 90, 'bpm=' + tr().bpm);
  assertUniformSpacing('after 140->90', mark2 + LOOKAHEAD + MARGIN);

  /* tempo change THEN grid change — rephase must anchor on the NEW tempo */
  mark2 = w.__ctx.currentTime;
  setSel('subSel', '4');
  assertClockInvariants('sub=4 @90bpm');
  await pump(1.2);
  assertGrid('after bpm-then-sub change', mark2 + LOOKAHEAD + MARGIN);
  play(); /* stop */
  await pump(0.1);

  /* ============ 4. pattern change that alters loop length ============ */
  console.log('\n[4] pattern up->updown mid-play (loopBeats change)');
  setSel('subSel', '2');
  play();
  await pump(0.8);
  const lbBefore = tr().loopBeats;
  mark2 = w.__ctx.currentTime;
  setSel('patternSel', 'updown');
  const lbAfter = tr().loopBeats;
  check('loopBeats recomputed after pattern change', lbAfter > 0,
    'before=' + lbBefore + ' after=' + lbAfter);
  console.log('        (loopBeats ' + lbBefore + ' -> ' + lbAfter + ')');
  await pump(2.5);
  assertGrid('after pattern change', mark2 + LOOKAHEAD + MARGIN);
  play(); /* stop */
  await pump(0.1);

  /* ============ 5. swing toggle mid-play ============ */
  console.log('\n[5] swing on/off mid-play (sub=2)');
  play();
  await pump(0.8);
  mark2 = w.__ctx.currentTime;
  $('feelBtn').click();            /* swing ON */
  assertClockInvariants('swing on');
  await pump(1.5);
  assertGrid('swung 8ths on {0, r} grid', mark2 + LOOKAHEAD + MARGIN);
  mark2 = w.__ctx.currentTime;
  $('feelBtn').click();            /* swing OFF */
  assertClockInvariants('swing off');
  await pump(1.5);
  assertGrid('after swing off (straight)', mark2 + LOOKAHEAD + MARGIN);
  play(); /* stop */
  await pump(0.1);

  /* ============ 6. tab switch + cycle bars mid-play ============ */
  console.log('\n[6] cycle tab, cycleBars 1->2 mid-play');
  clickTab('cycle');
  await pump(0.2);
  play();
  await pump(1.0);
  check('cycle loopBeats=28', tr().loopBeats === 28, 'loopBeats=' + tr().loopBeats);
  mark2 = w.__ctx.currentTime;
  setSel('cycleBarsSel', '2');
  check('cycle loopBeats=56 after bars change', tr().loopBeats === 56, 'loopBeats=' + tr().loopBeats);
  assertClockInvariants('cycleBars=2');
  await pump(2.5);
  assertGrid('after cycleBars 1->2', mark2 + LOOKAHEAD + MARGIN);
  play(); /* stop */
  clickTab('scales');
  await pump(0.2);

  /* ============ 7. key change mid-play (event swap, same grid) ============ */
  console.log('\n[7] key change mid-play');
  play();
  await pump(0.8);
  mark2 = w.__ctx.currentTime;
  setSel('keySel', 'G');
  await pump(1.5);
  assertGrid('after key change', mark2 + LOOKAHEAD + MARGIN);
  play(); /* stop */
  await pump(0.1);

  /* ============ 8. changes while stopped, then play ============ */
  console.log('\n[8] change-while-stopped then play');
  setSel('subSel', '4');
  setSel('patternSel', 'up');
  setBpmVal(120);
  await pump(0.1);
  mark2 = w.__ctx.currentTime;
  play();
  await pump(2.0);
  assertGrid('fresh start @120bpm sub=4', mark2);
  play(); /* stop */

  /* ============ summary ============ */
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('TIMING TESTS FAILED'); dom.window.close(); process.exit(1); }
  console.log('ALL RHYTHM/TIMING TESTS PASSED');
  dom.window.close();
  process.exit(0);
}

setTimeout(() => { main().catch(e => { console.error('ERR', e); process.exit(2); }); }, 150);