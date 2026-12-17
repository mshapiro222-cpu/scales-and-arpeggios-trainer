/* Scheduler stress test: drives the built app's transport through real UI
 * controls while the fake audio clock runs, asserting the scheduler never
 * throws, scheduling keeps producing notes, and mid-playback changes
 * (tempo, subdivision, pattern, play/stop spam) leave the app consistent.
 *
 * Run: node tests/scheduler_stress_test.js   (from the project root, after build.py)
 */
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

/* ---------- AudioContext stub that records scheduled notes ---------- */
function makeAudioStub(w) {
  const oscs = [];
  w.__oscs = oscs;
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
      connect(d) { return d; },
      disconnect() {},
      start(when) { n._started = true; n._startAt = when; oscs.push(n); },
      stop(when) { n._stopAt = when; }
    }, extra || {});
    return n;
  }
  class AudioContextStub {
    constructor() {
      this.currentTime = 0; this.destination = node({});
      this.sampleRate = 44100; this.state = 'running';
      w.__ctx = this;
    }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() { return node({ type: 'sine', frequency: param(440), detune: param(0) }); }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); }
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
  resources: 'usable',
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
    /* surface scheduler exceptions instead of letting them vanish into the timer */
    process.on('uncaughtException', e => { console.log('UNCAUGHT:', e.message); fails++; });
  }
});

const w = dom.window, d = w.document;
const tr = () => w.SA.Audio.transport;

/* advance the fake audio clock; real setInterval scheduler ticks run between */
function run(seconds, step) {
  return new Promise(resolve => {
    let el = 0;
    const iv = setInterval(() => {
      try {
        if (w.__ctx) w.__ctx.currentTime += step;
      } catch (e) { console.log('CLOCK ERROR:', e.message); fails++; }
      el += step;
      if (el >= seconds) { clearInterval(iv); resolve(); }
    }, 2);
  });
}

/* Robust variant: the virtual clock runs ~20x faster than real time here, so
 * the app's 25ms scheduler fires only rarely per virtual second. Instead of a
 * fixed window, pump the clock until `cond` holds, bounded by a REAL-time
 * budget (so the scheduler gets plenty of ticks). Returns cond's last value. */
async function pumpUntil(cond, budgetMs) {
  const startReal = Date.now();
  return new Promise(resolve => {
    const iv = setInterval(() => {
      let ok = false;
      try {
        if (w.__ctx) w.__ctx.currentTime += 0.02;
        ok = !!cond();
      } catch (e) { console.log('CLOCK ERROR:', e.message); fails++; }
      if (ok || Date.now() - startReal > budgetMs) {
        clearInterval(iv);
        resolve(ok);
      }
    }, 1);
  });
}

/* Pump for a real-time budget while advancing the clock (for absence checks:
 * more scheduler ticks = more chances to catch spurious scheduling). */
function pumpReal(ms) {
  return new Promise(resolve => {
    const start = Date.now();
    const iv = setInterval(() => {
      try {
        if (w.__ctx) w.__ctx.currentTime += 0.05;
      } catch (e) { console.log('CLOCK ERROR:', e.message); fails++; }
      if (Date.now() - start > ms) { clearInterval(iv); resolve(); }
    }, 2);
  });
}

function click(id) {
  const b = d.getElementById(id);
  if (!b) { check('button ' + id + ' exists', false); return; }
  b.click();
}
function setSel(id, v) {
  const s = d.getElementById(id);
  if (!s) { check('select ' + id + ' exists', false); return; }
  s.value = v;
  s.dispatchEvent(new w.Event('change', { bubbles: true }));
}
function setCb(id, v) {
  const c = d.getElementById(id);
  if (!c) { check('checkbox ' + id + ' exists', false); return; }
  c.checked = v;
  c.dispatchEvent(new w.Event('change', { bubbles: true }));
}
function setBpmInput(v) {
  const i = d.getElementById('bpmInput');
  if (!i) { check('bpmInput exists', false); return; }
  i.value = String(v);
  i.dispatchEvent(new w.Event('change', { bubbles: true }));
}

async function main() {
  await run(0.1, 0.05); /* let page init */
  check('SA.App present', !!(w.SA && w.SA.App));

  /* ---- S1: baseline playback schedules notes ---- */
  setCb('bassCb', true);           /* bass on so event lists are non-trivial */
  click('playBtn');
  const s1ok = await pumpUntil(() => w.__oscs.length > 0, 500);
  check('S1: transport running', tr().running === true);
  const n1 = w.__oscs.length;
  check('S1: notes scheduled', s1ok && n1 > 0, n1);

  /* ---- S2: tempo change mid-playback (40 -> 240 -> 120) ----
   * The virtual clock runs ~20x faster than real time, so "scheduling
   * continues" is checked with pumpUntil (real-time bounded) rather than a
   * fixed virtual window — otherwise scheduler-tick alignment is luck. */
  setBpmInput(40);
  const s2ok = await pumpUntil(() => w.__oscs.length > n1, 500);
  const n2 = w.__oscs.length;
  check('S2: still scheduling at 40 BPM', s2ok, { before: n1, after: n2 });
  check('S2: transport bpm applied', tr().bpm === 40, tr().bpm);
  setBpmInput(240);
  const s3ok = await pumpUntil(() => w.__oscs.length > n2, 500);
  const n3 = w.__oscs.length;
  check('S3: still scheduling at 240 BPM', s3ok, { before: n2, after: n3 });
  check('S3: transport bpm applied', tr().bpm === 240, tr().bpm);
  setBpmInput(120);
  await pumpUntil(() => w.__oscs.length > n3, 400);

  /* ---- S4: subdivision switch mid-playback (2 -> 4 -> 3 -> 1) ---- */
  let nPrev = w.__oscs.length;
  for (const sub of ['4', '3', '1']) {
    setSel('subSel', sub);
    const ok = await pumpUntil(() => w.__oscs.length > nPrev, 500);
    check('S4: scheduling after subdivision -> ' + sub, ok, { sub, before: nPrev, after: w.__oscs.length });
    check('S4: transport subdivision = ' + sub, tr().subdivision === +sub, tr().subdivision);
    nPrev = w.__oscs.length;
  }
  setSel('subSel', '2');
  await pumpUntil(() => w.__oscs.length > nPrev, 400);

  /* ---- S5: bass pattern swap mid-playback (scheduler must survive and
   * keep producing notes — compared against the count before EACH swap) ---- */
  for (const p of ['walk', 'funk', 'pedal', 'root']) {
    const nBefore = w.__oscs.length;
    setSel('bassPatternSel', p);
    const ok = await pumpUntil(() => w.__oscs.length > nBefore, 500);
    check('S5: scheduling continues after pattern -> ' + p, ok,
      { before: nBefore, after: w.__oscs.length });
  }

  /* ---- S6: play/stop spam (10 rapid toggles from a RUNNING state:
   * even number of toggles returns to the original running state) ---- */
  const beforeSpam = tr().running;
  for (let i = 0; i < 10; i++) click('playBtn');
  check('S6: transport state consistent after even spam count',
    tr().running === beforeSpam, { running: tr().running, beforeSpam });
  const nSpam = w.__oscs.length;
  if (tr().running) {
    const ok = await pumpUntil(() => w.__oscs.length > nSpam, 500);
    check('S6: still scheduling while running after spam', ok,
      { before: nSpam, after: w.__oscs.length });
  }

  /* ---- S7: force a clean stop, then restart ---- */
  if (tr().running) click('playBtn');
  check('S7: stopped before restart', tr().running === false, tr().running);
  const nStop = w.__oscs.length;
  await pumpReal(350); /* real-time budget: many scheduler ticks, zero notes allowed */
  check('S7: no notes scheduled while stopped', w.__oscs.length === nStop,
    { before: nStop, after: w.__oscs.length });
  click('playBtn');
  const s7ok = await pumpUntil(() => w.__oscs.length > nStop, 500);
  check('S7: restart after spam runs and schedules',
    tr().running === true && s7ok,
    { running: tr().running, oscs: w.__oscs.length - nStop });

  /* ---- S8: extreme tempo spam (NaN / empty / out-of-range) ---- */
  const nS8 = w.__oscs.length;
  const bpmInp = d.getElementById('bpmInput');
  for (const v of ['', 'abc', '-50', '9999', '0']) {
    bpmInp.value = v;
    bpmInp.dispatchEvent(new w.Event('change', { bubbles: true }));
  }
  const bpmNow = tr().bpm;
  check('S8: bpm clamped to valid range after junk input',
    Number.isFinite(bpmNow) && bpmNow >= 40 && bpmNow <= 240, bpmNow);
  const s8ok = await pumpUntil(() => w.__oscs.length > nS8, 500);
  check('S8: still scheduling after junk bpm', s8ok,
    { before: nS8, after: w.__oscs.length });

  /* ---- S9: count-in toggle mid-playback ---- */
  setCb('countCb', true);
  click('playBtn'); /* stop */
  click('playBtn'); /* start with count-in */
  await pumpReal(500);
  check('S9: count-in playback runs without errors', tr().running === true);
  setCb('countCb', false);

  /* ---- S10: stop leaves app clean ---- */
  click('playBtn');
  check('S10: stopped cleanly', tr().running === false);
  const nEnd = w.__oscs.length;
  await pumpReal(350);
  check('S10: no scheduling after stop', w.__oscs.length === nEnd,
    { before: nEnd, after: w.__oscs.length });

  /* ---- S11: event grid tracks the subdivision (stale-cache regression).
   * Measured invariant: the drill's note count (seqLen) is constant across
   * subdivisions, and the loop is the MINIMAL whole-bar cover:
   *     seqLen <= grid < seqLen + 4*sub,  grid = loopBeats * sub
   * A stale event cache (refreshEvents not clearing _eventsForLoop) keeps the
   * OLD loopBeats, which breaks the cover bound in one direction or the other
   * (verified: sub2->4 stale gives grid 32 >= 12+16; sub4->1 stale gives
   * grid 4 < seqLen 12; sub1->3 stale gives grid 36 >= 12+12).
   * Bass must be OFF here: getEvents merges lead+bass, and the cover
   * invariant is about the LEAD sequence. ---- */
  setCb('bassCb', false);
  click('playBtn'); /* start */
  await pumpReal(120);
  const evs0 = tr().getEvents(0);
  const seqLen = evs0 ? evs0.length : 0;
  check('S11: drill sequence observable', seqLen > 0, seqLen);
  for (const sub of ['2', '4', '1', '3']) {
    setSel('subSel', sub);
    await pumpReal(80);
    const evs = tr().getEvents ? tr().getEvents(0) : null;
    const s = +sub;
    const grid = tr().loopBeats * s;
    check('S11: sub ' + sub + ' — events generated', !!(evs && evs.length), evs ? evs.length : -1);
    if (evs && evs.length) {
      check('S11: sub ' + sub + ' — transport subdivision updated',
        tr().subdivision === s, tr().subdivision);
      check('S11: sub ' + sub + ' — minimal whole-bar cover (' + seqLen +
        ' <= ' + grid + ' < ' + (seqLen + 4 * s) + ')',
        grid >= seqLen && grid < seqLen + 4 * s,
        { grid, seqLen, loopBeats: tr().loopBeats });
      check('S11: sub ' + sub + ' — every event inside the fresh grid',
        evs.every(e => e.step >= 0 && e.step < grid),
        { maxStep: Math.max(...evs.map(e => e.step)), grid });
      check('S11: sub ' + sub + ' — grid is whole bars at sub ' + sub,
        grid % (4 * s) === 0, { grid, s });
    }
  }
  click('playBtn'); /* stop */
  await pumpReal(60);

  console.log('\n' + (fails === 0 ? 'ALL SCHEDULER STRESS TESTS PASSED' : fails + ' SCHEDULER STRESS FAILURES'));
  process.exit(fails === 0 ? 0 : 1);
}

setTimeout(() => {
  main().catch(e => { console.error('Stress test error:', e); process.exit(2); });
}, 100);