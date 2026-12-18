/* render_audio_consistency_test.js — issue #1: prove that what the fretboard
 * SHOWS is exactly what the app PLAYS.
 *
 * The pcs-table drift (v1.1.0) broke shape membership and dot labels while
 * audio stayed correct; no suite compared rendered labels against audible
 * pitch. This closes that gap with three independent oracles, all hardcoded
 * from guitar physics + music theory (never from app tables):
 *
 *   A. static labels — every visible dot's label equals the pitch-class name
 *      computed from standard-tuning open-string MIDIs (E2 A2 D3 G3 B3 E4);
 *   B. audio — every scheduled event's midi equals openMidi[string]+fret, and
 *      the captured Web Audio oscillator frequency equals 440*2^((m-69)/12);
 *   C. live highlight — a MutationObserver captures .fb-note.lit transitions
 *      during playback; the lit sequence must match the event sequence.
 *
 * Plus spelling scenarios (keys F and E) where accidental labels (B♭, F♯,
 * C♯, D♯) must render with the key's conventional spelling.
 *
 * Runs against the built HTML (HTML_PATH override). Virtual audio clock +
 * the app's real 25ms scheduler (same harness as live_switch_test.js).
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

let fails = 0, passes = 0;
function check(name, cond, extra) {
  if (cond) { passes++; console.log('PASS', name); }
  else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
function eq(name, got, want) {
  check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
}

/* ================= hardcoded ground truth ================= */
/* standard tuning open-string MIDI: E2 A2 D3 G3 B3 E4 (guitar physics) */
const GT_OPEN = [40, 45, 50, 55, 59, 64];
const GT_FREQ = m => 440 * Math.pow(2, (m - 69) / 12);
/* key C: every scale tone is a natural — no spelling ambiguity */
const GT_NAME_C = { 0: 'C', 1: 'C♯', 2: 'D', 3: 'D♯', 4: 'E', 5: 'F', 6: 'F♯', 7: 'G', 8: 'G♯', 9: 'A', 10: 'A♯', 11: 'B' };
/* key F major (auto): diatonic tones keep key-signature names */
const GT_NAME_F = { 5: 'F', 7: 'G', 9: 'A', 10: 'B♭', 0: 'C', 2: 'D', 4: 'E' };
/* key E major (auto) */
const GT_NAME_E = { 4: 'E', 6: 'F♯', 8: 'G♯', 9: 'A', 11: 'B', 1: 'C♯', 3: 'D♯' };
/* user scenario: C major pentatonic, shape "Root A fret 3, frets 3–7".
 * Positions verified against guitar physics: 45+3=48 ... 64+5=69 */
const GT_RUN = [
  { s: 1, f: 3, m: 48 }, /* C3 */
  { s: 1, f: 5, m: 50 }, /* D3 */
  { s: 1, f: 7, m: 52 }, /* E3 */
  { s: 2, f: 5, m: 55 }, /* G3 */
  { s: 2, f: 7, m: 57 }, /* A3 */
  { s: 3, f: 5, m: 60 }, /* C4 */
  { s: 3, f: 7, m: 62 }, /* D4 */
  { s: 4, f: 5, m: 64 }, /* E4 */
  { s: 5, f: 3, m: 67 }, /* G4 */
  { s: 5, f: 5, m: 69 }  /* A4 */
];
const GT_C_PENT_PCS = { 0: 1, 2: 1, 4: 1, 7: 1, 9: 1 };

/* ---------- audio stub (captures oscillator frequencies) ---------- */
function makeAudioStub(w) {
  w.__oscLog = [];
  function param(v) {
    return {
      value: v || 0,
      setValueAtTime(x) { this.value = x; if (this.__isOscFreq) w.__oscLog.push({ freq: x, type: this.__oscType }); return this; },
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
    createOscillator() {
      const o = node({ type: 'sine', frequency: param(440) });
      /* tag the frequency param so we can log only oscillator pitches */
      const fp = o.frequency;
      fp.__isOscFreq = true;
      Object.defineProperty(o, 'type', {
        get() { return fp.__oscType || 'sine'; },
        set(t) { fp.__oscType = t; },
        configurable: true
      });
      return o;
    }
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
function setSel(id, v) {
  const s = d.getElementById(id);
  if (!s) { check('select ' + id + ' exists', false); return; }
  s.value = v;
  s.dispatchEvent(new w.Event('change', { bubbles: true }));
}
function click(id) {
  const b = d.getElementById(id);
  if (!b) { check('button ' + id + ' exists', false); return; }
  b.click();
}
function stopIfRunning() { if (tr().running) click('playBtn'); }
function guitarEvents() {
  return (tr()._eventsForLoop || []).filter(e => e.chan === 'guitar');
}
function boardGroups() {
  const board = d.getElementById('guitarBoard');
  return Array.from(board.querySelectorAll('.fb-note'));
}
function visibleGroups() {
  return boardGroups().filter(g => g.getAttribute('display') !== 'none');
}
/* select the shape option whose shortName matches */
function selectShapeByName(re) {
  const sel = d.getElementById('shapeSel');
  for (const o of sel.options) {
    if (re.test(o.textContent)) { setSel('shapeSel', o.value); return o.textContent; }
  }
  check('shape option matching ' + re, false, Array.from(sel.options).map(o => o.textContent));
  return null;
}

async function main() {
  await run(0.1, 0.05); /* page init */
  check('SA.App present', !!(w.SA && w.SA.App));

  /* metronome off so the oscillator log contains only scale notes */
  state().metroOn = false;
  tr().metroOn = false;

  /* ============ setup: user scenario — C major pentatonic, Root A f3 ============
   * v1.2.0: CAGED boxes are a fixed 5-fret width, so there is no span selector;
   * the A-string-f3 box is the same 10-position run as before. */
  setSel('keySel', 'C');
  setSel('scaleSel', 'maj_pent');
  const shapeLabel = selectShapeByName(/Root A fret 3,/);
  check('shape "Root A fret 3" selectable', !!shapeLabel, shapeLabel);
  await run(0.05, 0.05); /* let boards re-render */

  /* ---- A. static label audit ---- */
  const groups = boardGroups();
  check('fretboard rendered with note groups', groups.length > 0, groups.length);
  const expectedVisible = [];
  const labelErrors = [];
  groups.forEach(g => {
    const s = +g.getAttribute('data-string'), f = +g.getAttribute('data-fret');
    const pc = (GT_OPEN[s] + f) % 12;
    const shouldShow = !!GT_C_PENT_PCS[pc]; /* hideOutside=false -> all scale tones visible */
    const shown = g.getAttribute('display') !== 'none';
    if (shouldShow) expectedVisible.push(s + ':' + f);
    if (shown !== shouldShow) {
      labelErrors.push(s + ':' + f + ' shown=' + shown + ' should=' + shouldShow);
      return;
    }
    if (shown) {
      const txt = g.querySelector('.fb-notelabel');
      const want = GT_NAME_C[pc];
      if (!txt || txt.textContent !== want) {
        labelErrors.push(s + ':' + f + ' label="' + (txt ? txt.textContent : '?') + '" want "' + want + '"');
      }
    }
  });
  check('A1: visible-dot set matches scale membership (GT tuning)', labelErrors.length === 0, labelErrors.slice(0, 8));
  /* the shape's 10 positions must all be visible and correctly labeled */
  const shapeErrors = GT_RUN.map(p => {
    const g = groups.find(x => +x.getAttribute('data-string') === p.s && +x.getAttribute('data-fret') === p.f);
    if (!g) return 'missing group ' + p.s + ':' + p.f;
    if (g.getAttribute('display') === 'none') return p.s + ':' + p.f + ' hidden';
    const txt = g.querySelector('.fb-notelabel');
    const want = GT_NAME_C[(GT_OPEN[p.s] + p.f) % 12];
    if (!txt || txt.textContent !== want) return p.s + ':' + p.f + ' label="' + (txt ? txt.textContent : '?') + '" want "' + want + '"';
    return null;
  }).filter(Boolean);
  check('A2: all 10 shape positions visible with correct C-major labels', shapeErrors.length === 0, shapeErrors);

  /* ---- B+C. play: audio events, oscillator frequencies, live highlights ---- */
  /* Intercept transport.onStep assignment: the app registers its handler on
   * every play (before A.start(), which schedules the first note
   * synchronously). A property setter wraps whatever the app assigns, so the
   * wrapper sees every note including the first. The wrapper runs synchronously
   * around the app's real handler, so after calling through we can verify the
   * DOM highlight state for THIS note immediately — MutationObserver delivery
   * is async and would miss highlights removed within the same scheduler tick. */
  const litSeq = [];
  const domMismatch = [];
  let realOnStep = null;
  Object.defineProperty(tr(), 'onStep', {
    configurable: true,
    get() { return realOnStep; },
    set(fn) {
      realOnStep = function (info) {
        fn.call(tr(), info);
        if (info.chan === 'guitar' && info.string !== undefined) {
          const key = info.string + ':' + info.fret;
          const lit = d.getElementById('guitarBoard').querySelector('.fb-note.lit');
          const domKey = lit ? lit.getAttribute('data-string') + ':' + lit.getAttribute('data-fret') : null;
          if (domKey !== key) domMismatch.push('event s' + info.string + 'f' + info.fret + ' but DOM lit ' + domKey);
          litSeq.push(key);
        }
      };
    }
  });
  click('playBtn');
  const okEv = await pumpUntil(() => !!tr()._eventsForLoop && guitarEvents().length > 0, 1000);
  check('B0: play produced events', okEv, guitarEvents().length);
  /* capture events BEFORE stop (stop clears the cache) */
  const ev = guitarEvents().slice();
  /* pump until all 10 highlights captured (or budget) */
  await pumpUntil(() => litSeq.length >= GT_RUN.length, 3000);
  await run(0.2, 0.05);
  stopIfRunning();
  delete tr().onStep;
  tr().onStep = null;

  check('B1: event count = 10 (deduped shape run)', ev.length === 10, ev.length);
  const midiErrs = [], posErrs = [];
  ev.forEach((e, i) => {
    const want = GT_RUN[i];
    if (!want) return;
    if (e.midi !== GT_OPEN[e.string] + e.fret) midiErrs.push(i + ': midi ' + e.midi + ' != open+fret ' + (GT_OPEN[e.string] + e.fret));
    if (e.midi !== want.m || e.string !== want.s || e.fret !== want.f) {
      posErrs.push(i + ': got s' + e.string + 'f' + e.fret + ' m' + e.midi + ' want s' + want.s + 'f' + want.f + ' m' + want.m);
    }
  });
  check('B2: every event midi = GT open-string midi + fret', midiErrs.length === 0, midiErrs);
  check('B3: event sequence = GT run (C3 D3 E3 G3 A3 C4 D4 E4 G4 A4)', posErrs.length === 0, posErrs);

  /* oscillator frequencies: one triangle per event at 440*2^((m-69)/12) */
  const log = w.__oscLog;
  const freqErrs = [];
  GT_RUN.forEach(p => {
    const want = GT_FREQ(p.m);
    const hit = log.some(e => e.type === 'triangle' && Math.abs(e.freq - want) < 0.01);
    if (!hit) freqErrs.push('no triangle osc at ' + want.toFixed(2) + ' Hz for midi ' + p.m);
  });
  check('B4: every run note audible at correct frequency', freqErrs.length === 0, freqErrs);
  /* no stray pitches: every logged freq is the event freq or its octave */
  const allowed = GT_RUN.map(p => GT_FREQ(p.m));
  const stray = log.filter(e => !allowed.some(f => Math.abs(e.freq - f) < 0.01 || Math.abs(e.freq - 2 * f) < 0.01 || Math.abs(e.freq - f / 2) < 0.01));
  check('B5: no stray oscillator pitches (metro off, count-in off)', stray.length === 0, stray.slice(0, 5));

  /* highlights match the played notes */
  const wantLit = GT_RUN.map(p => p.s + ':' + p.f);
  eq('C1: live highlight sequence matches event sequence', litSeq.slice(0, GT_RUN.length), wantLit);
  check('C2: DOM lit cell matches every highlighted event', domMismatch.length === 0, domMismatch.slice(0, 5));

  /* ---- D. spelling scenarios (static, stopped) ---- */
  setSel('shapeSel', 'off');
  setSel('keySel', 'F');
  setSel('scaleSel', 'ionian');
  await run(0.05, 0.05);
  auditSpelling('D1: key F major labels (B♭ not A♯)', GT_NAME_F, { 5: 1, 7: 1, 9: 1, 10: 1, 0: 1, 2: 1, 4: 1 });

  setSel('keySel', 'E');
  await run(0.05, 0.05);
  auditSpelling('D2: key E major labels (F♯/C♯/D♯)', GT_NAME_E, { 4: 1, 6: 1, 8: 1, 9: 1, 11: 1, 1: 1, 3: 1 });

  /* restore defaults-ish */
  setSel('keySel', 'C');
  setSel('scaleSel', 'maj_pent');
  setSel('shapeSel', 'off');

  console.log('\n' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
}

/* audit visible dot labels for a key's diatonic set (full neck, shape off) */
function auditSpelling(name, nameMap, pcsSet) {
  const errs = [];
  let visibleCount = 0;
  visibleGroups().forEach(g => {
    const s = +g.getAttribute('data-string'), f = +g.getAttribute('data-fret');
    const pc = (GT_OPEN[s] + f) % 12;
    if (!pcsSet[pc]) { errs.push(s + ':' + f + ' non-scale pc ' + pc + ' visible'); return; }
    visibleCount++;
    const txt = g.querySelector('.fb-notelabel');
    const want = nameMap[pc];
    if (!txt || txt.textContent !== want) {
      errs.push(s + ':' + f + ' label="' + (txt ? txt.textContent : '?') + '" want "' + want + '"');
    }
  });
  check(name + ' [' + visibleCount + ' dots]', errs.length === 0, errs.slice(0, 8));
}

main().catch(e => { console.error('TEST CRASH:', e); process.exit(1); });