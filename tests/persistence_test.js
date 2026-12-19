/* No-persistence test (v1.5.22): settings persistence was REMOVED — the app
 * must never write settings to localStorage, and any data already sitting in
 * storage (left behind by older versions) must be ignored. Every open starts
 * from the same static factory defaults.
 *
 * Phases:
 *   1. fresh boot = defaults; UI changes update state but write NOTHING
 *   2. reload with an empty store -> defaults again (state + controls)
 *   3. a stale, valid old-version save is ignored (state identical to a
 *      clean boot; controls show defaults; page is error-free)
 *   4. corrupt / wrong-typed stored data is ignored, never fatal
 *
 * Run: node tests/persistence_test.js   (from the project root, after build.py)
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

/* ---------- AudioContext stub (no real audio in sandbox) ---------- */
function makeAudioStub(w) {
  /* additive: record every created oscillator node so tests can
   * inspect type / detune / frequency AFTER the app mutates them */
  w.__oscs = [];
  function param(v) {
    return {
      value: v || 0,
      setValueAtTime() { return this; },
      cancelScheduledValues() { return this; },
      exponentialRampToValueAtTime() { return this; },
      linearRampToValueAtTime() { return this; },
      setTargetAtTime(t) { this.lastTarget = t; return this; }
    };
  }
  function node(extra) {
    return Object.assign({ connect(d) { return d; }, disconnect() {}, start() {}, stop() {} }, extra || {});
  }
  class AudioContextStub {
    constructor() {
      this.currentTime = 0; this.destination = node({});
      this.sampleRate = 44100; this.state = 'running';
    }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() {
      const n = node({ type: 'sine', frequency: param(440), detune: param(0) });
      w.__oscs.push(n);
      return n;
    }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1) }); }
    createWaveShaper() { return node({ curve: null }); }
    createBufferSource() { return node({ buffer: null, playbackRate: param(1) }); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len), length: len }; }
    createDynamicsCompressor() { return node({}); }
  }
  w.AudioContext = AudioContextStub;
  w.webkitAudioContext = AudioContextStub;
}

/* ---------- shared localStorage across page loads ---------- */
const store = {};
const lsStub = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};

const LS_KEY = '***';
const DEFAULTS = { bpm: 100, subdivision: 2, metroOn: true, bassOn: false, bassPattern: 'root' };

function loadPage() {
  return new JSDOM(html, {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    url: 'file://' + htmlPath,
    beforeParse(w) {
      makeAudioStub(w);
      Object.defineProperty(w, 'localStorage', { value: lsStub, configurable: true });
      w.onerror = function (msg) { console.log('PAGE ERROR:', msg); fails++; };
    }
  });
}

function setSelect(w, id, value) {
  const sel = w.document.getElementById(id);
  if (!sel) { check('control ' + id + ' exists', false); return false; }
  sel.value = value;
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  return true;
}
function setCheckbox(w, id, checked) {
  const cb = w.document.getElementById(id);
  if (!cb) { check('control ' + id + ' exists', false); return false; }
  cb.checked = checked;
  cb.dispatchEvent(new w.Event('change', { bubbles: true }));
  return true;
}

/* ---------- helpers ---------- */
const waitMs = ms => new Promise(r => setTimeout(r, ms));
async function bootWait(w) {
  const t0 = Date.now();
  while (Date.now() - t0 < 5000) {
    if (w.SA && w.SA.App && w.SA.App.getState && w.document.getElementById('playBtn')) return true;
    await waitMs(20);
  }
  return false;
}
/* close prev page, seed the store, load a fresh one, wait for app ready */
async function reloadWith(json, prevDom) {
  if (prevDom) prevDom.window.close();
  if (json === null) delete store[LS_KEY];
  else store[LS_KEY] = json;
  const dom = loadPage();
  await bootWait(dom.window);
  return dom;
}

(async function main() {
  try {
    /* ============ PHASE 1: fresh boot = defaults; UI changes write NOTHING ============ */
    delete store[LS_KEY];
    let dom = loadPage();
    let w = dom.window, d = w.document;
    await bootWait(w);

    check('phase 1: SA.App present', !!(w.SA && w.SA.App));
    const s1 = w.SA.App.getState();
    check('phase 1: fresh state matches defaults',
      s1.bpm === DEFAULTS.bpm && s1.subdivision === DEFAULTS.subdivision &&
      s1.metroOn === DEFAULTS.metroOn && s1.bassOn === DEFAULTS.bassOn,
      { bpm: s1.bpm, sub: s1.subdivision, metro: s1.metroOn, bass: s1.bassOn });

    /* snapshot of a clean boot — phase 3 compares a stale-save boot against it */
    const cleanSnapshot = JSON.stringify(s1);

    /* --- change settings through the real UI --- */
    check('P: keySel exists', !!setSelect(w, 'keySel', 'E'));
    check('P: scaleSel exists', !!setSelect(w, 'scaleSel', 'dorian'));
    check('P: subSel exists', !!setSelect(w, 'subSel', '4'));
    check('P: countCb exists', !!setCheckbox(w, 'countCb', true));
    check('P: bassCb exists', !!setCheckbox(w, 'bassCb', true));
    check('P: bassPatternSel exists', !!setSelect(w, 'bassPatternSel', 'walk'));
    check('P: metroCb exists', !!setCheckbox(w, 'metroCb', false));

    const bpmInp = d.getElementById('bpmInput');
    check('P: bpmInput exists', !!bpmInp);
    if (bpmInp) {
      bpmInp.value = '137';
      bpmInp.dispatchEvent(new w.Event('change', { bubbles: true }));
    }

    const s = w.SA.App.getState();
    check('P: state updated — key E', s.key === 'E', s.key);
    check('P: state updated — dorian', s.scaleId === 'dorian', s.scaleId);
    check('P: state updated — sub 4', s.subdivision === 4, s.subdivision);
    check('P: state updated — countIn on', s.countIn === true, s.countIn);
    check('P: state updated — bass on', s.bassOn === true, s.bassOn);
    check('P: state updated — bass walk', s.bassPattern === 'walk', s.bassPattern);
    check('P: state updated — metro off', s.metroOn === false, s.metroOn);
    check('P: state updated — bpm 137', s.bpm === 137, s.bpm);

    /* --- THE core regression check: nothing may be written to storage --- */
    check('P: settings changes write NOTHING to localStorage',
      Object.keys(store).length === 0, Object.keys(store));
    check('P: no legacy key written either', !(LS_KEY in store), Object.keys(store));

    /* ============ PHASE 2: reload with an empty store -> defaults again ============ */
    dom.window.close();
    dom = await reloadWith(null, null);
    w = dom.window; d = w.document;

    check('phase 2: reloaded page has SA.App', !!(w.SA && w.SA.App));
    const s2 = w.SA.App.getState();
    check('R1: key back to default (C)', s2.key === 'C', s2.key);
    check('R2: scale back to default (ionian)', s2.scaleId === 'ionian', s2.scaleId);
    check('R3: subdivision back to default (2)', s2.subdivision === 2, s2.subdivision);
    check('R4: countIn back to default (off)', s2.countIn === false, s2.countIn);
    check('R5: bass back to default (off)', s2.bassOn === false, s2.bassOn);
    check('R6: bass pattern back to default (root)', s2.bassPattern === 'root', s2.bassPattern);
    check('R7: metronome back to default (on)', s2.metroOn === true, s2.metroOn);
    check('R8: bpm back to default (100)', s2.bpm === 100, s2.bpm);

    /* --- rendered controls must reflect defaults, not the pre-reload session --- */
    const keySel = d.getElementById('keySel');
    check('R9: keySel shows default key', keySel && keySel.value === 'C', keySel && keySel.value);
    const scaleSel = d.getElementById('scaleSel');
    check('R10: scaleSel shows default scale', scaleSel && scaleSel.value === 'ionian', scaleSel && scaleSel.value);
    const subSel = d.getElementById('subSel');
    check('R11: subSel shows default subdivision', subSel && subSel.value === '2', subSel && subSel.value);
    const countCb = d.getElementById('countCb');
    check('R12: countCb unchecked', countCb && countCb.checked === false, countCb && countCb.checked);
    const bassCb = d.getElementById('bassCb');
    check('R13: bassCb unchecked', bassCb && bassCb.checked === false, bassCb && bassCb.checked);
    const patSel = d.getElementById('bassPatternSel');
    check('R14: bassPatternSel shows default pattern', patSel && patSel.value === 'root', patSel && patSel.value);
    const metroCb = d.getElementById('metroCb');
    check('R15: metroCb checked', metroCb && metroCb.checked === true, metroCb && metroCb.checked);
    const bpmInp2 = d.getElementById('bpmInput');
    check('R16: bpmInput shows default bpm', bpmInp2 && bpmInp2.value === '100', bpmInp2 && bpmInp2.value);
    const spellSel = d.getElementById('spellSel');
    check('R17: spelling selector present (UI fully built)', !!spellSel);

    /* ============ PHASE 3: a stale valid save from an old version is IGNORED ============ */
    /* exactly what pre-v1.5.22 versions wrote: every field below was once a
     * restorable setting; none of it may come back. */
    const staleSave = JSON.stringify({
      key: 'E', scaleId: 'dorian', tab: 'cycle', subdivision: 4, countIn: true,
      bassOn: true, bassPattern: 'walk', metroOn: false, bpm: 137,
      swing: true, swingRatio: 0.72, droneOn: true, droneTone: 'organ',
      belowRoot: true, hideOutside: true, labelMode: 'intervals',
      customPatternScales: [{ string: 0, fret: 3, midi: 55 }],
      shapeMode: 'manual', shapeSel: { string: 2, fret: 9 },
      minFret: 3, maxFret: 15
    });
    dom = await reloadWith(staleSave, dom);
    w = dom.window; d = w.document;

    const s3 = w.SA.App.getState();
    check('P3: stale save ignored — state identical to a clean boot',
      JSON.stringify(s3) === cleanSnapshot,
      { differs: Object.keys(s1).filter(k => JSON.stringify(s1[k]) !== JSON.stringify(s3[k])) });
    check('P3: keySel shows default (not stale E)', d.getElementById('keySel').value === 'C',
      d.getElementById('keySel').value);
    check('P3: bpmInput shows default (not stale 137)', d.getElementById('bpmInput').value === '100',
      d.getElementById('bpmInput').value);
    check('P3: metroCb checked (not stale off)', d.getElementById('metroCb').checked === true);
    check('P3: boots on scales tab (not stale cycle)', s3.tab === 'scales', s3.tab);
    check('P3: no custom pattern from stale save', s3.customPatternScales === null, s3.customPatternScales);

    /* the app must also not REWRITE the stale key on boot (no cleanup writes) */
    check('P3: stale key left untouched (app does not write storage at all)',
      store[LS_KEY] === staleSave, store[LS_KEY] && store[LS_KEY].slice(0, 40));

    /* ============ PHASE 4: corrupt / wrong-typed stored data is ignored ============ */
    dom = await reloadWith('{corrupt json!!', dom);
    w = dom.window;
    check('B1: page survives corrupt stored JSON', !!(w.SA && w.SA.App));
    const s4 = w.SA.App.getState();
    check('B2: corrupt data falls back to defaults',
      s4.bpm === DEFAULTS.bpm && s4.subdivision === DEFAULTS.subdivision && s4.key !== undefined,
      { bpm: s4.bpm, sub: s4.subdivision });
    check('B2: corrupt-data state identical to clean boot',
      JSON.stringify(s4) === cleanSnapshot);

    /* wrong types everywhere — ignored, never fatal */
    dom = await reloadWith(JSON.stringify({
      bpm: 'abc', key: ['C'], tab: 42, minFret: -5, maxFret: null,
      subdivision: {}, countIn: 'yes', __injected: 'x', __proto__: { polluted: true }
    }), dom);
    w = dom.window;
    const s5 = w.SA.App.getState();
    check('B3: wrong-typed save ignored — state identical to clean boot',
      JSON.stringify(s5) === cleanSnapshot,
      { differs: Object.keys(s1).filter(k => JSON.stringify(s1[k]) !== JSON.stringify(s5[k])) });
    check('B4: unknown stored keys never enter state', !('__injected' in s5));

    dom.window.close();
    console.log('\n' + (fails === 0 ? 'ALL NO-PERSISTENCE TESTS PASSED' : fails + ' NO-PERSISTENCE FAILURES'));
    process.exit(fails === 0 ? 0 : 1);
  } catch (e) { console.error('Test error:', e); process.exit(2); }
})();