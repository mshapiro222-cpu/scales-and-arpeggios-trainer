/* live_switch_test.js — regression tests for:
 *  (1) stale event cache: settings changed while STOPPED were not applied on
 *      the next Play (transport._eventsForLoop survived start()), and
 *  (2) reset-to-defaults buttons on all three tab pages.
 *
 * Runs against the built HTML (HTML_PATH override for variant testing).
 * Uses a virtual audio clock + the app's real 25ms scheduler (same harness
 * approach as scheduler_stress_test.js).
 *
 * Expected against the ORIGINAL v1.0.6 build: T1, T2, T3, T5, T6, T7 FAIL
 * (stale cache + missing reset buttons); T4 PASS (control — the running
 * refreshEvents path already worked).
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

/* ---------- audio stub (records nothing; clock is driven manually) ---------- */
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
const T = () => w.SA.Theory;
const tr = () => w.SA.Audio.transport;
const state = () => w.SA.App.getState();

/* ---------- clock pumps ---------- */
/* pumpUntil: advance the virtual clock until cond() holds, bounded by real ms.
 * stepMs controls virtual-vs-real speed: keep total virtual time under one bar
 * (default 100 BPM, sub 2 -> bar = 2.4 s virtual) so bar-boundary cache clears
 * cannot mask staleness. */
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
function stopIfRunning() {
  if (tr().running) click('playBtn');
}
function guitarEvents() {
  const ev = tr()._eventsForLoop || [];
  return ev.filter(e => e.chan === 'guitar');
}
function posSet(positions) {
  const s = new Set();
  positions.forEach(p => s.add(p.string + ':' + p.fret + ':' + p.midi));
  return s;
}
function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}
function eventSet(events) {
  const s = new Set();
  events.forEach(e => s.add(e.string + ':' + e.fret + ':' + e.midi));
  return s;
}
/* oracle: positions of the shape with the given anchor, independent of the app */
function shapePositionsByAnchor(scaleId, span, anchorString, anchorFret) {
  const rpc = T().KEY_BY_ID[state().key].rootPc;
  const semis = T().SCALE_BY_ID[scaleId].semis;
  const shapes = T().scaleShapes(state().tuning, rpc, semis, span);
  for (const sh of shapes) {
    if (sh.anchorString === anchorString && sh.anchorFret === anchorFret) return posSet(sh.positions);
  }
  return null;
}
/* play, wait for the event cache to (re)build, return guitar events */
async function playAndCapture(budgetMs) {
  click('playBtn');
  const ok = await pumpUntil(() => !!tr()._eventsForLoop, budgetMs || 500);
  const ev = guitarEvents();
  stopIfRunning();
  return { ok, ev };
}

async function main() {
  await run(0.1, 0.05); /* page init */
  check('SA.App present', !!(w.SA && w.SA.App));

  /* ============ T1: stale cache across stop -> reselect shape -> play ============ */
  setSel('scaleSel', 'ionian');
  setSel('shapeSpanSel', '4');
  setSel('shapeSel', '2'); /* manual anchor for shape index 2 */
  let anchor2 = JSON.stringify(state().shapeSel);
  const r1 = await playAndCapture(500);
  check('T1: first play produced events', r1.ok && r1.ev.length > 0, r1.ev.length);
  const ev1 = eventSet(r1.ev);

  setSel('shapeSel', '0'); /* reselect a different position while stopped */
  const anchor0 = JSON.stringify(state().shapeSel);
  check('T1: state anchor changed', anchor2 !== anchor0, { anchor2, anchor0 });
  const r2 = await playAndCapture(500);
  const ev2 = eventSet(r2.ev);
  const expect0 = shapePositionsByAnchor('ionian', 4, state().shapeSel.string, state().shapeSel.fret);
  check('T1: second play matches the NEWLY selected shape',
    r2.ok && expect0 && setsEqual(ev2, expect0),
    { played: [...ev2].slice(0, 6), expected: expect0 ? [...expect0].slice(0, 6) : null });
  check('T1b: stale events from first play were NOT reused', !setsEqual(ev2, ev1));

  /* ============ T2: scale change while stopped ============ */
  setSel('scaleSel', 'dorian');
  const shapeSel = d.getElementById('shapeSel');
  const optVals = Array.from(shapeSel.options).map(o => o.value).filter(v => v !== 'off' && v !== 'auto');
  check('T2: dorian shape options exist', optVals.length > 0, optVals);
  setSel('shapeSel', optVals[optVals.length - 1]);
  const st2 = state();
  const expect2 = shapePositionsByAnchor('dorian', st2.shapeSpan, st2.shapeSel.string, st2.shapeSel.fret);
  const r3 = await playAndCapture(500);
  const ev3 = eventSet(r3.ev);
  check('T2: play after scale change matches new scale + shape',
    r3.ok && expect2 && setsEqual(ev3, expect2),
    { played: [...ev3].slice(0, 6), expected: expect2 ? [...expect2].slice(0, 6) : null,
      staleFromT1: setsEqual(ev3, ev2) });

  /* ============ T3: key change while stopped ============ */
  setSel('keySel', 'G');
  const shapeSel3 = d.getElementById('shapeSel');
  const optVals3 = Array.from(shapeSel3.options).map(o => o.value).filter(v => v !== 'off' && v !== 'auto');
  setSel('shapeSel', optVals3[0]);
  const st3 = state();
  /* NOTE: the scale is still dorian here (changed in T2) — oracle must use it */
  const expect3 = shapePositionsByAnchor(st3.scaleId, st3.shapeSpan, st3.shapeSel.string, st3.shapeSel.fret);
  const r4 = await playAndCapture(500);
  const ev4 = eventSet(r4.ev);
  check('T3: play after key change matches new key + shape',
    r4.ok && expect3 && setsEqual(ev4, expect3),
    { played: [...ev4].slice(0, 6), expected: expect3 ? [...expect3].slice(0, 6) : null,
      staleFromT2: setsEqual(ev4, ev3) });
  setSel('keySel', 'C'); /* restore */

  /* ============ T4 (control): on-the-fly shape switch while RUNNING ============ */
  stopIfRunning();
  setSel('scaleSel', 'ionian');
  setSel('shapeSpanSel', '4');
  setSel('shapeSel', '0');
  click('playBtn');
  const okT4a = await pumpUntil(() => !!tr()._eventsForLoop, 500);
  check('T4: playing with events', okT4a && tr().running);
  setSel('shapeSel', '2'); /* mid-playback switch -> refreshEvents path */
  const stT4 = state();
  const expectT4 = shapePositionsByAnchor('ionian', stT4.shapeSpan, stT4.shapeSel.string, stT4.shapeSel.fret);
  const okT4b = await pumpUntil(() => {
    const ev = eventSet(guitarEvents());
    return expectT4 && setsEqual(ev, expectT4);
  }, 800);
  check('T4: mid-playback shape switch retargets events', okT4b,
    { played: [...eventSet(guitarEvents())].slice(0, 6) });
  stopIfRunning();

  /* ============ T5: on-the-fly tuning change while RUNNING ============ */
  /* bpm 60 -> bar = 4 s virtual; pump budgets stay well under one bar so a
   * bar-boundary cache clear cannot mask a missing refreshEvents() */
  stopIfRunning();
  const bpmIn = d.getElementById('bpmInput');
  bpmIn.value = '60';
  bpmIn.dispatchEvent(new w.Event('change', { bubbles: true }));
  setSel('tuneSel', 'standard');
  setSel('scaleSel', 'ionian');
  setSel('shapeSel', '0');
  click('playBtn');
  await pumpUntil(() => !!tr()._eventsForLoop, 500);
  const evStd = eventSet(guitarEvents());
  setSel('tuneSel', 'eb'); /* mid-playback tuning change */
  const ebMidis = T().TUNINGS.eb.midis;
  const cPcs = new Set([0, 2, 4, 5, 7, 9, 11]); /* C ionian pcs */
  /* oracle: after the tuning change the manual anchor {string,fret} is looked
   * up in the Eb shape list; if absent the app falls back to shape 0 */
  const ebShapes = T().scaleShapes('eb', 0, T().SCALE_BY_ID['ionian'].semis, state().shapeSpan);
  let ebShape = ebShapes[0];
  for (const sh of ebShapes) {
    if (sh.anchorString === state().shapeSel.string && sh.anchorFret === state().shapeSel.fret) { ebShape = sh; break; }
  }
  const expectT5 = posSet(ebShape.positions);
  /* Budget deliberately keeps virtual time (~3.5 s at 60 BPM) BELOW one loop
   * (8 s), so the loop-boundary cache clear cannot mask a missing live
   * refresh: the only way the events can switch inside the budget is an
   * immediate refreshEvents() from the tuning handler. */
  const okT5 = await pumpUntil(() => {
    const ev = eventSet(guitarEvents());
    return setsEqual(ev, expectT5);
  }, 700, 0.005);
  const evEb = eventSet(guitarEvents());
  check('T5: mid-playback tuning change retargets events to new tuning', okT5,
    { played: [...evEb].slice(0, 6), expected: [...expectT5].slice(0, 6), unchanged: setsEqual(evEb, evStd) });
  stopIfRunning();
  setSel('tuneSel', 'standard');
  bpmIn.value = '100';
  bpmIn.dispatchEvent(new w.Event('change', { bubbles: true }));

  /* ============ T6: reset buttons exist + reset-to-defaults works ============ */
  const hasBtns = ['resetBtnScales', 'resetBtnArps', 'resetBtnCycle'].every(id => !!d.getElementById(id));
  check('T6: reset button exists on all three pages', hasBtns,
    ['resetBtnScales', 'resetBtnArps', 'resetBtnCycle'].filter(id => !d.getElementById(id)));

  /* mess everything up */
  setSel('keySel', 'G');
  setSel('scaleSel', 'dorian');
  setSel('patternSel', 'random');
  setSel('shapeSel', '1');
  setCb('bassCb', true);
  setCb('metroCb', false);
  setCb('countCb', true);
  d.getElementById('bpmInput').value = '180';
  d.getElementById('bpmInput').dispatchEvent(new w.Event('change', { bubbles: true }));
  d.querySelector('[data-tab="cycle"]').click();
  check('T6: messed-up state differs from defaults', state().tab === 'cycle' && state().bpm === 180);

  click('resetBtnCycle');
  const st = state();
  const defaultsOk =
    st.key === 'C' && st.scaleId === 'ionian' && st.arpId === 'maj7' && st.pattern === 'up' &&
    st.shapeMode === 'auto' && st.shapeSpan === 4 && st.minFret === 0 && st.maxFret === 22 &&
    st.hideOutside === false && st.labelMode === 'notes' && st.bpm === 100 &&
    st.swing === false && st.subdivision === 2 && st.countIn === false &&
    st.bassOn === false && st.bassPattern === 'root' && st.metroOn === true &&
    st.metroTone === 'wood' && st.metroFeel === 'all' && st.tab === 'scales' &&
    st.tuning === 'standard' && st.spelling === 'auto' && st.guitarTone === 'clean' &&
    st.droneOn === false && st.showBassBoard === false && st.speedOn === false &&
    st.cycleHarmony === 'major' && st.cycleDepth === '7ths' && st.cycleOrder === 'asc' && st.cycleBars === 1;
  check('T6: state fully restored to defaults', defaultsOk, st);
  check('T6: UI selectors synced',
    d.getElementById('keySel').value === 'C' &&
    d.getElementById('scaleSel').value === 'ionian' &&
    d.getElementById('bpmInput').value === '100' &&
    d.getElementById('subSel').value === '2' &&
    d.getElementById('bassCb').checked === false &&
    d.getElementById('metroCb').checked === true);
  check('T6: tab back to scales, cycle hidden',
    !d.getElementById('tab-scales').classList.contains('hidden') &&
    d.getElementById('tab-cycle').classList.contains('hidden'));
  check('T6: transport stopped', tr().running === false);
  check('T6: event cache cleared', tr()._eventsForLoop === null || tr()._eventsForLoop === undefined);

  /* ============ T7: reset works from each of the other two pages ============ */
  for (const [btn, tabAttr] of [['resetBtnScales', 'arpeggios'], ['resetBtnArps', 'cycle']]) {
    /* mess up + move to a different tab */
    setSel('keySel', 'Eb');
    setSel('scaleSel', 'harmonic');
    d.getElementById('bpmInput').value = '140';
    d.getElementById('bpmInput').dispatchEvent(new w.Event('change', { bubbles: true }));
    d.querySelector('[data-tab="' + tabAttr + '"]').click();
    click('playBtn'); /* reset must also stop an active run */
    check('T7: ' + btn + ' playback running before reset', tr().running === true);
    click(btn);
    const stx = state();
    check('T7: ' + btn + ' resets state (from ' + tabAttr + ' tab)',
      stx.key === 'C' && stx.scaleId === 'ionian' && stx.bpm === 100 && stx.tab === 'scales',
      { key: stx.key, scaleId: stx.scaleId, bpm: stx.bpm, tab: stx.tab });
    check('T7: ' + btn + ' stops playback', tr().running === false);
  }

  /* ============ T8: after reset, playback uses defaults (no stale cache) ============ */
  stopIfRunning();
  setSel('scaleSel', 'melodic');
  setSel('shapeSel', '1');
  click('playBtn');
  await pumpUntil(() => !!tr()._eventsForLoop, 400);
  stopIfRunning();
  click('resetBtnScales');
  const r8 = await playAndCapture(500);
  const ev8 = eventSet(r8.ev);
  const ionShapes = T().scaleShapes('standard', 0, T().SCALE_BY_ID['ionian'].semis, 4);
  /* default shapeMode is 'auto': shape closest to neck centre (0+22)/2 = 11 */
  let bestI = 0, bestD = Infinity;
  ionShapes.forEach((sh, i) => {
    const dist = Math.abs((sh.minFret + sh.maxFret) / 2 - 11);
    if (dist < bestD) { bestD = dist; bestI = i; }
  });
  const expect8 = posSet(ionShapes[bestI].positions);
  check('T8: play after reset uses default settings (not the pre-reset selection)',
    r8.ok && setsEqual(ev8, expect8),
    { played: [...ev8].slice(0, 6), expected: [...expect8].slice(0, 6) });

  console.log('\n' + (fails === 0 ? 'ALL CHECKS PASSED' : fails + ' CHECK(S) FAILED'));
  process.exit(fails === 0 ? 0 : 1);
}

main().catch(e => { console.error('TEST ERROR', e); process.exit(2); });