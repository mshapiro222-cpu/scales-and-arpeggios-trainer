/* Persistence round-trip test: verifies the app's localStorage save/restore
 * cycle end-to-end in jsdom — change settings through the real UI, destroy
 * the page, reload it with the stored data, and assert state AND the rendered
 * controls both come back.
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
  /* v1.5.18 additive: record every created oscillator node so tests can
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

const LS_KEY = 'sa_studio_settings_v1';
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

/* ---------- v1.5.18 helpers: async reload-with-saved-settings ---------- */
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

/* ================= PHASE 1: fresh page, change settings through the UI ==== */
const dom1 = loadPage();
const w1 = dom1.window, d1 = w1.document;

setTimeout(() => {
  try {
    check('phase 1: SA.App present', !!(w1.SA && w1.SA.App));
    const s1 = w1.SA.App.getState();
    check('phase 1: fresh state matches defaults',
      s1.bpm === DEFAULTS.bpm && s1.subdivision === DEFAULTS.subdivision &&
      s1.metroOn === DEFAULTS.metroOn && s1.bassOn === DEFAULTS.bassOn,
      { bpm: s1.bpm, sub: s1.subdivision, metro: s1.metroOn, bass: s1.bassOn });

    /* --- change settings through the real UI --- */
    check('P: keySel exists', !!setSelect(w1, 'keySel', 'E'));
    check('P: scaleSel exists', !!setSelect(w1, 'scaleSel', 'dorian'));
    check('P: subSel exists', !!setSelect(w1, 'subSel', '4'));
    check('P: countCb exists', !!setCheckbox(w1, 'countCb', true));
    check('P: bassCb exists', !!setCheckbox(w1, 'bassCb', true));
    check('P: bassPatternSel exists', !!setSelect(w1, 'bassPatternSel', 'walk'));
    check('P: metroCb exists', !!setCheckbox(w1, 'metroCb', false));

    const bpmInp = d1.getElementById('bpmInput');
    check('P: bpmInput exists', !!bpmInp);
    if (bpmInp) {
      bpmInp.value = '137';
      bpmInp.dispatchEvent(new w1.Event('change', { bubbles: true }));
    }

    const s = w1.SA.App.getState();
    check('P: state updated — key E', s.key === 'E', s.key);
    check('P: state updated — dorian', s.scaleId === 'dorian', s.scaleId);
    check('P: state updated — sub 4', s.subdivision === 4, s.subdivision);
    check('P: state updated — countIn on', s.countIn === true, s.countIn);
    check('P: state updated — bass on', s.bassOn === true, s.bassOn);
    check('P: state updated — bass walk', s.bassPattern === 'walk', s.bassPattern);
    check('P: state updated — metro off', s.metroOn === false, s.metroOn);
    check('P: state updated — bpm 137', s.bpm === 137, s.bpm);

    /* --- persistence written to localStorage --- */
    const raw = store[LS_KEY];
    check('P: settings written to localStorage under ' + LS_KEY, !!raw);
    let saved = null;
    try { saved = raw ? JSON.parse(raw) : null; } catch (e) {}
    check('P: stored JSON parses and carries the changes',
      !!saved && saved.key === 'E' && saved.scaleId === 'dorian' && saved.subdivision === 4 &&
      saved.countIn === true && saved.bassOn === true && saved.bassPattern === 'walk' &&
      saved.metroOn === false && saved.bpm === 137,
      saved ? { key: saved.key, sub: saved.subdivision, bpm: saved.bpm, bass: saved.bassPattern } : null);

    /* ================= PHASE 2: destroy page, reload with stored data ==== */
    dom1.window.close();
    const dom2 = loadPage();
    const w2 = dom2.window, d2 = w2.document;

    setTimeout(() => {
      try {
        check('phase 2: reloaded page has SA.App', !!(w2.SA && w2.SA.App));
        const s2 = w2.SA.App.getState();
        check('R1: key restored (E)', s2.key === 'E', s2.key);
        check('R2: scale restored (dorian)', s2.scaleId === 'dorian', s2.scaleId);
        check('R3: subdivision restored (4)', s2.subdivision === 4, s2.subdivision);
        check('R4: countIn restored (on)', s2.countIn === true, s2.countIn);
        check('R5: bass restored (on)', s2.bassOn === true, s2.bassOn);
        check('R6: bass pattern restored (walk)', s2.bassPattern === 'walk', s2.bassPattern);
        check('R7: metronome restored (off)', s2.metroOn === false, s2.metroOn);
        check('R8: bpm restored (137)', s2.bpm === 137, s2.bpm);

        /* --- rendered controls must reflect restored state, not defaults --- */
        const keySel = d2.getElementById('keySel');
        check('R9: keySel shows restored key', keySel && keySel.value === 'E', keySel && keySel.value);
        const scaleSel = d2.getElementById('scaleSel');
        check('R10: scaleSel shows restored scale', scaleSel && scaleSel.value === 'dorian', scaleSel && scaleSel.value);
        const subSel = d2.getElementById('subSel');
        check('R11: subSel shows restored subdivision', subSel && subSel.value === '4', subSel && subSel.value);
        const countCb = d2.getElementById('countCb');
        check('R12: countCb shows restored state', countCb && countCb.checked === true, countCb && countCb.checked);
        const bassCb = d2.getElementById('bassCb');
        check('R13: bassCb shows restored state', bassCb && bassCb.checked === true, bassCb && bassCb.checked);
        const patSel = d2.getElementById('bassPatternSel');
        check('R14: bassPatternSel shows restored pattern', patSel && patSel.value === 'walk', patSel && patSel.value);
        const metroCb = d2.getElementById('metroCb');
        check('R15: metroCb shows restored state', metroCb && metroCb.checked === false, metroCb && metroCb.checked);
        const bpmInp2 = d2.getElementById('bpmInput');
        check('R16: bpmInput shows restored bpm', bpmInp2 && bpmInp2.value === '137', bpmInp2 && bpmInp2.value);

        /* --- theory-dependent UI must rebuild from restored key/scale --- */
        const spellSel = d2.getElementById('spellSel');
        check('R17: spelling selector present after restore', !!spellSel);

        /* ================= PHASE 3: robustness ================= */
        /* corrupt data must not break the page */
        store[LS_KEY] = '{corrupt json!!';
        dom2.window.close();
        const dom3 = loadPage();
        const w3 = dom3.window;
        setTimeout(() => {
          try {
            check('B1: page survives corrupt stored JSON', !!(w3.SA && w3.SA.App));
            const s3 = w3.SA.App.getState();
            check('B2: corrupt data falls back to defaults',
              s3.bpm === DEFAULTS.bpm && s3.subdivision === DEFAULTS.subdivision && s3.key !== undefined,
              { bpm: s3.bpm, sub: s3.subdivision });

            /* unknown keys in stored JSON must be ignored, not injected */
            store[LS_KEY] = JSON.stringify(Object.assign({}, s3, { __injected: 'x', bpm: 175 }));
            dom3.window.close();
            const dom4 = loadPage();
            const w4 = dom4.window;
            setTimeout(() => {
              try {
                const s4 = w4.SA.App.getState();
                check('B3: valid stored bpm restored over corrupt-file run', s4.bpm === 175, s4.bpm);
                check('B4: unknown stored keys ignored (no __injected in state)',
                  !('__injected' in s4), Object.keys(s4).filter(k => k === '__injected'));

                /* ============ PHASE 4: v1.5.18 round-trip desync fixes ============ */
                (async function phase4() {
                  try {
                    /* (a) fresh defaults: swingRatio 2/3 must still map cleanly
                     *     onto the '0.667' option (nearest-value restore) */
                    let dom = await reloadWith(null, dom4);
                    let w = dom.window, d = w.document;
                    let sel = d.getElementById('swingSel');
                    check('P4a: default swingRatio 2/3 restores to #swingSel "0.667"',
                      Math.abs(w.SA.App.getState().swingRatio - 2 / 3) < 1e-9 && sel.value === '0.667',
                      { state: w.SA.App.getState().swingRatio, sel: sel.value });

                    /* (b) saved 0.72 / 0.58 restore to their OWN options — the
                     *     old hardcoded '0.667' left the select desynced from
                     *     state (and the next user change silently overwrote
                     *     the saved ratio) */
                    for (const ratio of [0.72, 0.58]) {
                      dom = await reloadWith(JSON.stringify({ swingRatio: ratio, swing: true }), dom);
                      w = dom.window; d = w.document;
                      sel = d.getElementById('swingSel');
                      check('P4b: saved swingRatio ' + ratio + ' restores to #' + 'swingSel "' + ratio + '"',
                        w.SA.App.getState().swingRatio === ratio && sel.value === String(ratio),
                        { state: w.SA.App.getState().swingRatio, sel: sel.value });
                    }

                    /* (c) saved droneTone 'organ' with droneOn false: the tone
                     *     select must restore, the drone must stay silent at
                     *     boot, and enabling it from the checkbox WITHOUT
                     *     pressing Play must spawn the organ's 4 sine partials
                     *     — not the audio module's default single sawtooth */
                    dom = await reloadWith(JSON.stringify({ droneTone: 'organ', droneOn: false }), dom);
                    w = dom.window; d = w.document;
                    check('P4c: saved droneTone "organ" restores to #droneToneSel',
                      d.getElementById('droneToneSel').value === 'organ',
                      d.getElementById('droneToneSel').value);
                    check('P4c: drone stays silent at boot when droneOn false',
                      d.getElementById('droneCb').checked === false && w.__oscs.length === 0,
                      'oscs=' + w.__oscs.length);
                    setCheckbox(w, 'droneCb', true);
                    await waitMs(60);
                    const types = w.__oscs.map(o => o.type);
                    const freqs = w.__oscs.map(o => o.frequency.value);
                    const base = w.SA.Theory.midiToFreq(48); /* C major root → C3 */
                    check('P4c: enabling drone before Play spawns 4 organ sine partials (not 1 sawtooth)',
                      w.__oscs.length === 4 && types.every(t => t === 'sine'),
                      { n: w.__oscs.length, types: types.join(',') });
                    check('P4c: organ partials sit at 1x-4x the C3 root, all 0 cents',
                      Math.abs(freqs[0] - base) < 0.01 && Math.abs(freqs[1] - 2 * base) < 0.01 &&
                      Math.abs(freqs[2] - 3 * base) < 0.01 && Math.abs(freqs[3] - 4 * base) < 0.01 &&
                      w.__oscs.every(o => o.detune.value === 0),
                      freqs.map(f => f.toFixed(1)).join(','));

                    console.log('\n' + (fails === 0 ? 'ALL PERSISTENCE TESTS PASSED' : fails + ' PERSISTENCE FAILURES'));
                    process.exit(fails === 0 ? 0 : 1);
                  } catch (e) { console.error('Test error:', e); process.exit(2); }
                })();
              } catch (e) { console.error('Test error:', e); process.exit(2); }
            }, 100);
          } catch (e) { console.error('Test error:', e); process.exit(2); }
        }, 100);
      } catch (e) { console.error('Test error:', e); process.exit(2); }
    }, 100);
  } catch (e) { console.error('Test error:', e); process.exit(2); }
}, 100);