/* Exploration suite — functionalities not yet exercised by the other suites.
 *
 * Part A  corrupted / legacy localStorage: every setting key is attacked with
 *         out-of-range, wrong-type, bogus-enum, inverted and malformed values.
 *         v1.5.22 oracle: persistence was REMOVED — the app never reads
 *         storage, so every garbage save must be ignored and boot state must
 *         equal a clean-boot snapshot exactly, with no page errors.
 *         (History: loadSettings originally copied raw saved values into
 *         state unchecked; v1.5.20 added prototype-chain/array-coercion
 *         hardening; v1.5.22 removed loadSettings entirely.)
 * Part B  speed trainer end-to-end: ramp per loop, clamp at 240, off-toggle,
 *         speedEvery phase. (speedCb/speedStep had zero coverage.)
 * Part C  cycle tab WHILE PLAYING: cycleBars/order/harmony/depth/key changes
 *         mid-play, bass on cycle, banner. (The chaos harness never entered
 *         the cycle tab.)
 * Part D  count-in: music starts exactly one bar late, count bar is silent
 *         (metro off), subdivision change mid-count-in.
 * Part E  arpeggios tab: belowRoot isolation, custom pattern on arps,
 *         pattern='shape' with shapeMode='off'.
 * Part F  metronome feel: 'click' tone exposes accents as 2200/1600 Hz —
 *         verify backbeat accents lands on beats 2 & 4.
 * Part G  tab-switch stress with drone + bass running.
 * Part H  'random' cycle order re-shuffles on every playthrough.
 * Part I  tap tempo (fake clock: averaging, gap reset, clamps) + keyboard
 *         shortcuts (space/s/m/d/b/g/arrows, modifier & focus guards).
 * Part J  neck-focus clamp sliders (mutual clamping, presets, mid-play
 *         rephrase), bass board toggle (nothing is persisted since v1.5.22),
 *         slider BPM, custom-pattern edit mode (stale saves ignored).
 * Part T  diatonic-cycle defects: static banner UP NEXT duplicated NOW;
 *         cycle board / Walking Bass used the Scales-tab scaleId instead of
 *         the cycle harmony; bass 'follow' smeared chord 0's arpeggio over
 *         every bar (Dm7 played as Dmaj7). Differential oracles included.
 * Part U  cycle chips honour state.spelling (sharp/flat key spellings).
 * Part V  v1.5.17 fixes: focusRect off-by-one-fret shift, tuning-accurate
 *         open-string labels, custom-pattern MIDI recomputed from the active
 *         tuning. Geometry oracles hardcoded from the documented cell layout
 *         (guitar board labelW 34 / cellW 46 / 22 frets): for every preset
 *         window (0-4, 5-8, 7-12, 12-17, 0-22) every in-window dot's cx lies
 *         strictly inside the focusRect and every out-of-window dot's cx
 *         strictly outside; neck/viewBox/string widths carry no phantom 23rd
 *         cell. Tuning switch shows TUNINGS[id].stringLabels (bass always
 *         E A D G). Custom pattern (0,0) picked under E Standard sounds
 *         MIDI 38 (D2) after switching to Drop D, not the stale cached 40.
 * Part W  v1.5.18 fixes: 'strings' drone spawns a symmetric -7c/+7c ensemble
 *         pair (mean detune 0, both voices retuned by refreshDroneRoot);
 *         stopPlayback() syncs state.droneOn / #droneCb so Stop is a clean
 *         all-stop; rim/hat metronome noise read offsets stay below
 *         half the 1.0s buffer (deterministic via pinned Math.random);
 *         droneFreqs() falls back to the root voicing for garbage input.
 * Part X  v1.5.19 fixes: a 60s scheduler clock jump no longer storms hundreds
 *         of stale steps (catch-up guard rephases instead, BPM storm included);
 *         playGuitarNote resumes a suspended context and a rejected resume()
 *         stays unhandled-rejection-free; onStep beatPos runs 0, 0.5, 1, 1.5
 *         (no / bd double-conversion); guitar + bass highlights clear
 *         independently (per-board timers); S/M/ArrowUp shortcuts keep working
 *         while a button is focused (only space/Enter reserved for it).
 *
 * Run via build.py or directly. Deterministic; exits non-zero on failure. */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const htmlPath = process.env.HTML_PATH || path.join(__dirname, '..', 'Scales_and_Arpeggios.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const LS_KEY = ['sa', 'studio', 'settings', 'v1'].join('_');

/* Process-level unhandled-rejection recorder. Node 26 makes unhandled
 * rejections FATAL by default — a leaked rejection inside a jsdom window
 * (e.g. a bare ctx.resume() that rejects) would otherwise crash the whole
 * suite before it can report. Record instead, so the owning part can fail
 * cleanly. No other part produces rejections, so this changes nothing
 * for green runs. */
const procRejections = [];
process.on('unhandledRejection', reason => {
  procRejections.push(String((reason && reason.message) || reason));
});

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { passed++; }
  else { failed++; failures.push(name + (detail ? '  [' + detail + ']' : '')); }
}

/* ---------- audio stub: record onsets with frequency ---------- */
function makeAudioStub(w) {
  const events = [];
  w.__events = events;
  /* additive: record setTargetAtTime targets (drone retune + mixer gains);
     readers filter by value range — no existing check reads this */
  w.__freqTargets = [];
  /* v1.5.18 additive: record every oscillator node (type/detune/frequency are
     mutated by the app after creation) and every noise-buffer read offset */
  w.__oscs = [];
  function param(v) {
    return { value: v || 0, setValueAtTime() { return this; }, cancelScheduledValues() { return this; },
      exponentialRampToValueAtTime() { return this; }, linearRampToValueAtTime() { return this; },
      setTargetAtTime(t) { this.lastTarget = t; w.__freqTargets.push(t); return this; } };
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
      w.__oscs.push(n);
      const origStart = n.start;
      n.start = function (when) { origStart.call(n, when); events.push({ time: when, freq: n.frequency.value, kind: 'osc' }); };
      return n;
    }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); }
    createWaveShaper() { return node({ curve: null }); }
    createBufferSource() {
      const n = node({ buffer: null, playbackRate: param(1) });
      const origStart = n.start;
      n.start = function (when, offset) { origStart.call(n, when, offset); events.push({ time: when, freq: 0, kind: 'buf', offset: offset }); };
      return n;
    }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len), length: len }; }
    createDynamicsCompressor() { return node({}); }
  }
  w.AudioContext = AudioContextStub;
  w.webkitAudioContext = AudioContextStub;
}

/* ---------- boot helper: fresh DOM per scenario, error-collecting ----------
 * v1.5.22: persistence removed — `saved`/`rawJson` now only seed storage to
 * prove the app IGNORES it (every boot must land on factory defaults). */
async function boot(saved, rawJson) {
  const store = {};
  if (rawJson !== undefined) store[LS_KEY] = rawJson;
  else if (saved) store[LS_KEY] = JSON.stringify(saved);
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + ((e.detail && e.detail.message) || e.message)));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    url: 'file://' + htmlPath, virtualConsole: vc,
    beforeParse(w) {
      makeAudioStub(w);
      Object.defineProperty(w, 'localStorage', { value: {
        getItem: k => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: k => { delete store[k]; } }, configurable: true });
      w.onerror = function (msg) { errors.push('onerror: ' + msg); };
      w.addEventListener('error', e => errors.push('error: ' + (e.message || e)));
      w.addEventListener('unhandledrejection', e => errors.push('rejection: ' + (e.reason && e.reason.message || e.reason)));
    }
  });
  const w = dom.window, d = w.document;
  /* wait for app ready */
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    if (w.SA && w.SA.App && w.SA.App.getState && d.getElementById('playBtn')) break;
    await new Promise(r => setTimeout(r, 20));
  }
  return { w, d, errors, store };
}

function pump(w, seconds) {
  return new Promise(resolve => {
    let el = 0;
    const iv = setInterval(() => {
      if (w.__ctx) w.__ctx.currentTime += 0.005;
      el += 0.005;
      if (el >= seconds) { clearInterval(iv); resolve(); }
    }, 1);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

function setSel(w, d, id, v) {
  const s = d.getElementById(id);
  if (!s) return false;
  s.value = v;
  s.dispatchEvent(new w.Event('change', { bubbles: true }));
  return true;
}
function setCb(w, d, id, v) {
  const c = d.getElementById(id);
  if (!c) return false;
  c.checked = v;
  c.dispatchEvent(new w.Event('change', { bubbles: true }));
  return true;
}
function setBpmVal(w, d, v) {
  const inp = d.getElementById('bpmInput');
  inp.value = String(v);
  inp.dispatchEvent(new w.Event('change', { bubbles: true }));
}

/* ---------- state-sanity oracle ---------- */
function validCustom(v) {
  if (v === null) return true;
  if (!Array.isArray(v)) return false;
  /* v1.5.20: frets live on the guitar board (0..FRETS_GUITAR = 22); the
   * sanitizer now rejects off-board frets, so the oracle must too —
   * otherwise an out-of-board fret slipping through would look "sane". */
  return v.every(p => p && typeof p === 'object'
    && Number.isInteger(p.string) && p.string >= 0 && p.string <= 5
    && Number.isInteger(p.fret) && p.fret >= 0 && p.fret <= 22
    && Number.isInteger(p.midi) && p.midi >= 0 && p.midi <= 127);
}
function saneState(w) {
  const errs = [];
  let st;
  try { st = w.SA.App.getState(); } catch (e) { return ['getState threw: ' + e.message]; }
  const T = w.SA.Theory, A = w.SA.Audio, B = w.SA.Bass;
  const oneOf = (arr, v) => arr.indexOf(v) >= 0;
  /* v1.5.20: lookup-table keys must be own string properties — a plain
   * TABLE[st.key] check passes for prototype-chain keys ('toString',
   * 'constructor', …) and for non-strings that coerce ('["C"]' → "C"). */
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const saneLookup = (tbl, v) => typeof v === 'string' && hasOwn(tbl, v);
  if (!saneLookup(T.KEY_BY_ID, st.key)) errs.push('key=' + JSON.stringify(st.key));
  if (!saneLookup(T.TUNINGS, st.tuning)) errs.push('tuning=' + JSON.stringify(st.tuning));
  if (!saneLookup(T.SCALE_BY_ID, st.scaleId)) errs.push('scaleId=' + JSON.stringify(st.scaleId));
  if (!saneLookup(T.ARP_BY_ID, st.arpId)) errs.push('arpId=' + JSON.stringify(st.arpId));
  if (!oneOf(['scales', 'arpeggios', 'cycle'], st.tab)) errs.push('tab=' + JSON.stringify(st.tab));
  if (!oneOf(['auto', 'sharp', 'flat'], st.spelling)) errs.push('spelling=' + JSON.stringify(st.spelling));
  if (!oneOf(['up', 'down', 'updown', 'three', 'four', 'random', 'shape'], st.pattern)) errs.push('pattern=' + JSON.stringify(st.pattern));
  if (!oneOf(['auto', 'off', 'manual'], st.shapeMode)) errs.push('shapeMode=' + JSON.stringify(st.shapeMode));
  if (!oneOf(['notes', 'intervals'], st.labelMode)) errs.push('labelMode=' + JSON.stringify(st.labelMode));
  if (!oneOf([1, 2, 3, 4], st.subdivision)) errs.push('subdivision=' + JSON.stringify(st.subdivision));
  if (!(typeof st.bpm === 'number' && st.bpm >= 40 && st.bpm <= 240)) errs.push('bpm=' + JSON.stringify(st.bpm));
  if (!(typeof st.swingRatio === 'number' && st.swingRatio > 0.5 && st.swingRatio < 0.8)) errs.push('swingRatio=' + JSON.stringify(st.swingRatio));
  if (!(Number.isInteger(st.minFret) && st.minFret >= 0 && st.minFret <= 21)) errs.push('minFret=' + JSON.stringify(st.minFret));
  if (!(Number.isInteger(st.maxFret) && st.maxFret >= 1 && st.maxFret <= 22)) errs.push('maxFret=' + JSON.stringify(st.maxFret));
  if (!(st.minFret < st.maxFret)) errs.push('fret range inverted: ' + st.minFret + '-' + st.maxFret);
  if (!oneOf(['all', 'backbeat'], st.metroFeel)) errs.push('metroFeel=' + JSON.stringify(st.metroFeel));
  if (!saneLookup(A.METRO_TONES, st.metroTone)) errs.push('metroTone=' + JSON.stringify(st.metroTone));
  if (!saneLookup(A.GUITAR_TONES, st.guitarTone)) errs.push('guitarTone=' + JSON.stringify(st.guitarTone));
  if (!saneLookup(A.BASS_TONES, st.bassTone)) errs.push('bassTone=' + JSON.stringify(st.bassTone));
  if (!saneLookup(B.PATTERNS, st.bassPattern)) errs.push('bassPattern=' + JSON.stringify(st.bassPattern));
  if (!saneLookup(A.DRONE_TONES, st.droneTone)) errs.push('droneTone=' + JSON.stringify(st.droneTone));
  if (!oneOf(['root', 'power', 'pad'], st.droneVoicing)) errs.push('droneVoicing=' + JSON.stringify(st.droneVoicing));
  if (!oneOf(['major', 'minor', 'harmonicMinor'], st.cycleHarmony)) errs.push('cycleHarmony=' + JSON.stringify(st.cycleHarmony));
  if (!oneOf(['7ths', 'triads'], st.cycleDepth)) errs.push('cycleDepth=' + JSON.stringify(st.cycleDepth));
  if (!oneOf(['asc', 'desc', 'circle', 'random'], st.cycleOrder)) errs.push('cycleOrder=' + JSON.stringify(st.cycleOrder));
  if (!oneOf([1, 2, 4], st.cycleBars)) errs.push('cycleBars=' + JSON.stringify(st.cycleBars));
  /* v1.5.20: the manual shape anchor must stay on the guitar board
   * (string 0–5, fret 0–22); the sanitizer now rejects off-board anchors. */
  if (!(st.shapeSel && typeof st.shapeSel === 'object'
    && Number.isInteger(st.shapeSel.string) && st.shapeSel.string >= 0 && st.shapeSel.string <= 5
    && Number.isInteger(st.shapeSel.fret) && st.shapeSel.fret >= 0 && st.shapeSel.fret <= 22)) {
    errs.push('shapeSel=' + JSON.stringify(st.shapeSel));
  }
  if (!validCustom(st.customPatternScales)) errs.push('customPatternScales=' + JSON.stringify(st.customPatternScales));
  if (!validCustom(st.customPatternArps)) errs.push('customPatternArps=' + JSON.stringify(st.customPatternArps));
  ['countIn', 'metroOn', 'swing', 'bassOn', 'droneOn', 'belowRoot', 'patternEdit', 'hideOutside', 'speedOn', 'showBassBoard'].forEach(k => {
    if (typeof st[k] !== 'boolean') errs.push(k + ' not boolean: ' + JSON.stringify(st[k]));
  });
  if (st.polluted !== undefined) errs.push('PROTOTYPE POLLUTION: state.polluted=' + st.polluted);
  return errs;
}

/* ============================================================================
 * PART A — corrupted / legacy saved settings
 * ========================================================================== */
async function partA() {
  console.log('\n=== (A) Corrupted / legacy saved settings are IGNORED (v1.5.22: no persistence) ===');
  /* Reference clean-boot state: since the app no longer reads storage, every
   * garbage save below must be ignored such that boot state matches this exactly. */
  const ref = await boot(null);
  const cleanJson = JSON.stringify(ref.w.SA.App.getState());
  ref.w.close();
  const scenarios = [
    ['bpm 0', { bpm: 0 }],
    ['bpm 9999', { bpm: 9999 }],
    ['bpm string', { bpm: 'fast' }],
    ['bpm null', { bpm: null }],
    ['subdivision 0', { subdivision: 0 }],
    ['subdivision 7', { subdivision: 7 }],
    ['subdivision 2.5', { subdivision: 2.5 }],
    ['key bogus', { key: 'XYZ' }],
    ['tuning bogus', { tuning: 'nope' }],
    ['scaleId bogus', { scaleId: 'nope' }],
    ['arpId bogus', { arpId: 'nope' }],
    ['tab bogus', { tab: 'bogus' }],
    ['spelling bogus', { spelling: 'nope' }],
    ['pattern bogus', { pattern: 'nope' }],
    ['shapeMode bogus', { shapeMode: 'nope' }],
    ['labelMode bogus', { labelMode: 'nope' }],
    ['metroFeel bogus', { metroFeel: 'nope' }],
    ['metroTone bogus', { metroTone: 'nope' }],
    ['guitarTone bogus', { guitarTone: 'nope' }],
    ['bassTone bogus', { bassTone: 'nope' }],
    ['bassPattern bogus + bass on', { bassPattern: 'nope', bassOn: true }],
    ['droneTone bogus + drone on', { droneTone: 'nope', droneOn: true }],
    ['droneVoicing bogus + drone on', { droneVoicing: 'nope', droneOn: true }],
    ['cycleBars 0 (cycle tab)', { cycleBars: 0, tab: 'cycle' }, 'cycle'],
    ['cycleBars -2 (cycle tab)', { cycleBars: -2, tab: 'cycle' }, 'cycle'],
    ['cycleOrder bogus (cycle tab)', { cycleOrder: 'nope', tab: 'cycle' }, 'cycle'],
    ['cycleHarmony bogus (cycle tab)', { cycleHarmony: 'nope', tab: 'cycle' }, 'cycle'],
    ['cycleDepth bogus (cycle tab)', { cycleDepth: 'nope', tab: 'cycle' }, 'cycle'],
    ['customPatternScales string', { customPatternScales: 'garbage' }],
    ['customPatternScales bad entries', { customPatternScales: [{ string: 99, fret: -5, midi: 'x' }] }],
    ['frets inverted', { minFret: 20, maxFret: 3 }],
    ['minFret negative', { minFret: -5 }],
    ['maxFret 99', { maxFret: 99 }],
    ['swingRatio 5', { swingRatio: 5 }],
    ['swingRatio -1', { swingRatio: -1 }],
    ['shapeSel null + manual', { shapeMode: 'manual', shapeSel: null }],
    ['booleans wrong type', { countIn: 'yes', metroOn: 'no', swing: 1 }],
    ['clean cycle boot', { tab: 'cycle' }, 'cycle'],
    ['invalid JSON', undefined, undefined, '{not json at all'],
    ['prototype pollution', undefined, undefined, '{"__proto__": {"polluted": true}}'],
    /* v1.5.20: prototype-chain keys must not bypass sanitization — plain
     * TABLE[v] lookups treated 'toString'/'constructor'/'valueOf' as valid
     * ids (truthy via the prototype chain), poisoning state and crashing
     * boot/playback. */
    ['key toString (proto)', { key: 'toString' }],
    ['key constructor (proto)', { key: 'constructor' }],
    ['key valueOf (proto)', { key: 'valueOf' }],
    ['scaleId toString (proto)', { scaleId: 'toString' }],
    ['scaleId constructor (proto)', { scaleId: 'constructor' }],
    ['scaleId valueOf (proto)', { scaleId: 'valueOf' }],
    ['tuning toString (proto)', { tuning: 'toString' }],
    ['tuning constructor (proto)', { tuning: 'constructor' }],
    ['arpId toString (proto)', { arpId: 'toString' }],
    ['arpId valueOf (proto)', { arpId: 'valueOf' }],
    ['bassPattern toString (proto) + bass on', { bassPattern: 'toString', bassOn: true }],
    ['bassPattern constructor (proto) + bass on', { bassPattern: 'constructor', bassOn: true }],
    ['bassPattern valueOf (proto) + bass on', { bassPattern: 'valueOf', bassOn: true }],
    ['droneTone toString (proto) + drone on', { droneTone: 'toString', droneOn: true }],
    ['droneTone constructor (proto) + drone on', { droneTone: 'constructor', droneOn: true }],
    ['droneTone valueOf (proto) + drone on', { droneTone: 'valueOf', droneOn: true }],
    /* v1.5.20: non-strings must never coerce into valid ids (["C"] → "C"). */
    ['key ["C"] array coercion', { key: ['C'] }],
    ['key ["toString"] array coercion', { key: ['toString'] }],
    ['tuning ["standard"] array coercion', { tuning: ['standard'] }],
    ['scaleId ["ionian"] array coercion', { scaleId: ['ionian'] }],
    /* v1.5.20: custom-pattern / shape anchors must stay on the board
     * (frets 23/24 are off the 22-fret guitar neck). */
    ['customPatternScales off-board frets 23/24',
      { customPatternScales: [{ string: 0, fret: 23, midi: 64 }, { string: 0, fret: 24, midi: 65 }] }],
    ['customPatternArps off-board fret 24',
      { customPatternArps: [{ string: 1, fret: 24, midi: 65 }] }],
    ['customPatternScales mixed on/off-board',
      { customPatternScales: [{ string: 0, fret: 3, midi: 55 }, { string: 0, fret: 23, midi: 64 }] }],
    ['shapeSel off-board fret 23', { shapeMode: 'manual', shapeSel: { string: 0, fret: 23 } }],
    ['shapeSel off-board fret 24', { shapeMode: 'manual', shapeSel: { string: 0, fret: 24 } }],
  ];
  for (const [name, saved, tab, raw] of scenarios) {
    const { w, d, errors } = await boot(saved, raw);
    let sane = [];
    try { sane = saneState(w); } catch (e) { sane = ['saneState threw: ' + e.message]; }
    check('A[' + name + ']: state sane after boot', sane.length === 0, sane.slice(0, 3).join('; '));
    const st = w.SA.App.getState();
    const clean = JSON.parse(cleanJson);
    const diffs = Object.keys(clean).filter(k =>
      JSON.stringify(clean[k]) !== JSON.stringify(st[k]));
    check('A[' + name + ']: saved data ignored — state equals clean defaults',
      diffs.length === 0,
      diffs.slice(0, 5).map(k => k + '=' + JSON.stringify(st[k])).join(' '));
    check('A[' + name + ']: no boot errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    /* playback must survive */
    try {
      const pb = d.getElementById('playBtn');
      if (pb) { pb.click(); await pump(w, 0.3); pb.click(); }
    } catch (e) { errors.push('play threw: ' + e.message); }
    check('A[' + name + ']: no errors during playback', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* v1.5.20: the BPM API must coerce string input cleanly — the old
   * `Math.round(v || 100)` turned setBpm('abc') into NaN and poisoned
   * state.bpm (and every beat-duration calculation downstream). */
  {
    const { w, d, errors } = await boot(null);
    const st = () => w.SA.App.getState();
    const bpm0 = st().bpm;
    w.SA.App.setBpm('abc');
    check('A[setBpm("abc")]: bpm stays a finite number',
      typeof st().bpm === 'number' && isFinite(st().bpm), 'bpm=' + String(st().bpm));
    check('A[setBpm("abc")]: falls back to the 100 default, not NaN',
      st().bpm === 100, 'bpm=' + String(st().bpm));
    check('A[setBpm("abc")]: transport tempo matches',
      w.SA.Audio.transport.bpm === 100, 'transport=' + String(w.SA.Audio.transport.bpm));
    w.SA.App.setBpm('140');
    check('A[setBpm("140")]: numeric strings still coerce',
      st().bpm === 140, 'bpm=' + String(st().bpm));
    w.SA.App.setBpm(null);
    check('A[setBpm(null)]: null falls back to 100', st().bpm === 100, 'bpm=' + String(st().bpm));
    w.SA.App.setBpm(0);
    check('A[setBpm(0)]: zero falls back to 100 (no clamp to 40)',
      st().bpm === 100, 'bpm=' + String(st().bpm));
    w.SA.App.setBpm(-50);
    check('A[setBpm(-50)]: clamps to the 40 floor', st().bpm === 40, 'bpm=' + String(st().bpm));
    w.SA.App.setBpm(9999);
    check('A[setBpm(9999)]: clamps to the 240 ceiling', st().bpm === 240, 'bpm=' + String(st().bpm));
    check('A[setBpm]: original bpm was sane before the attack', bpm0 === 100, 'bpm0=' + bpm0);

    /* v1.5.20: generateBar() must fall back to the root bar for
     * prototype-chain pattern names — the old `GENERATORS[v] || root`
     * resolved 'toString' through the prototype chain and invoked
     * Object.prototype.toString as the "generator". */
    const bassCtx = function (pattern) {
      return {
        pattern: pattern, rootPc: 2,
        scalePcs: { 2: true, 4: true, 7: true, 9: true },
        arpSemis: null, chord: null,
        loopBeats: 2, subdivision: 2, swing: false, swingRatio: 2 / 3
      };
    };
    let rootBar = null, protoErr = null;
    let protoBar = null;
    try { rootBar = w.SA.Bass.generateBar(bassCtx('root')); } catch (e) { protoErr = String(e); }
    try { protoBar = w.SA.Bass.generateBar(bassCtx('toString')); } catch (e) { protoErr = protoErr || String(e); }
    check('A[generateBar("toString")]: no throw, returns the root bar',
      !protoErr && Array.isArray(protoBar) && JSON.stringify(protoBar) === JSON.stringify(rootBar),
      protoErr || ('got=' + JSON.stringify(protoBar)));
    let ctorErr = null, ctorBar = null;
    try { ctorBar = w.SA.Bass.generateBar(bassCtx('constructor')); } catch (e) { ctorErr = String(e); }
    check('A[generateBar("constructor")]: no throw, returns the root bar',
      !ctorErr && Array.isArray(ctorBar) && JSON.stringify(ctorBar) === JSON.stringify(rootBar),
      ctorErr || ('got=' + JSON.stringify(ctorBar)));
    /* sanity: a real pattern still generates its own (different) bar */
    let walkBar = null;
    try { walkBar = w.SA.Bass.generateBar(bassCtx('walk')); } catch (e) { /* reported below */ }
    check('A[generateBar("walk")]: real patterns unaffected',
      Array.isArray(walkBar) && walkBar.length === 2 &&
      JSON.stringify(walkBar) !== JSON.stringify(rootBar),
      JSON.stringify(walkBar));

    check('A[setBpm]: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }
}

/* ============================================================================
 * PART B — speed trainer end-to-end
 * ========================================================================== */
async function partB() {
  console.log('\n=== (B) Speed trainer ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;
  /* Loop length depends on the sequence (bars are whole 4-beat bars), so pump
   * exactly one current loop plus a margin — never a hardcoded duration. */
  const pumpLoop = async () => {
    const t = tr();
    await pump(w, t.loopBeats * 60 / t.bpm + 0.25);
  };
  const hint = () => d.getElementById('speedHint');

  setCb(w, d, 'speedCb', true);
  setSel(w, d, 'speedStepSel', '5');
  setSel(w, d, 'speedEverySel', '1');
  check('B: speed controls wired', st().speedOn === true && st().speedStep === 5 && st().speedEvery === 1);
  check('B: hint hidden below ceiling', hint().classList.contains('hidden'), hint().textContent);

  d.getElementById('playBtn').click();
  await pumpLoop();               /* onLoop(1) */
  check('B: ramp after 1 loop (100->105)', st().bpm === 105, 'bpm=' + st().bpm);
  await pumpLoop();               /* onLoop(2) */
  check('B: ramp after 2 loops (105->110)', st().bpm === 110, 'bpm=' + st().bpm);
  check('B: bpm input reflects ramp', d.getElementById('bpmInput').value === '110', d.getElementById('bpmInput').value);

  setBpmVal(w, d, 238);
  check('B: near-ceiling hint visible', !hint().classList.contains('hidden') &&
    hint().textContent.indexOf('240 ceiling') >= 0, hint().textContent);
  await pumpLoop();               /* ramp: 238+5 -> clamps to 240 */
  check('B: clamped at 240 (1)', st().bpm === 240, 'bpm=' + st().bpm);
  check('B: ceiling hint shown at 240', !hint().classList.contains('hidden') &&
    hint().textContent.indexOf('max tempo') >= 0 && hint().classList.contains('warn'), hint().textContent);
  await pumpLoop();               /* ramp attempted, stays clamped */
  check('B: stays clamped (no overflow)', st().bpm === 240, 'bpm=' + st().bpm);
  check('B: transport bpm matches', tr().bpm === 240, 'transport=' + tr().bpm);

  /* off-toggle: stop, disable, restart — no ramping, hint hidden */
  d.getElementById('playBtn').click();
  setCb(w, d, 'speedCb', false);
  check('B: hint hidden when off', hint().classList.contains('hidden'), hint().textContent);
  d.getElementById('playBtn').click();
  await pumpLoop();
  check('B: no ramp while speedOn=false', st().bpm === 240, 'bpm=' + st().bpm);

  /* speedEvery=2 phase */
  d.getElementById('playBtn').click();
  setCb(w, d, 'speedCb', true);
  setSel(w, d, 'speedEverySel', '2');
  setBpmVal(w, d, 100);
  d.getElementById('playBtn').click();   /* fresh start: _loopIndex resets to 0 */
  await pumpLoop();               /* idx=1: 1%2 -> no ramp */
  check('B: every=2 no ramp at idx 1', st().bpm === 100, 'bpm=' + st().bpm);
  await pumpLoop();               /* idx=2: ramp */
  check('B: every=2 ramp at idx 2 (100->105)', st().bpm === 105, 'bpm=' + st().bpm);
  await pumpLoop();               /* idx=3: no */
  check('B: every=2 no ramp at idx 3', st().bpm === 105, 'bpm=' + st().bpm);
  await pumpLoop();               /* idx=4: ramp */
  check('B: every=2 ramp at idx 4 (105->110)', st().bpm === 110, 'bpm=' + st().bpm);

  d.getElementById('playBtn').click();
  check('B: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  w.close();
}

/* ============================================================================
 * PART C — cycle tab while playing
 * ========================================================================== */
async function partC() {
  console.log('\n=== (C) Cycle tab live ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;

  d.querySelector('[data-tab="cycle"]').click();
  await wait(60);
  check('C: on cycle tab', st().tab === 'cycle');

  d.getElementById('playBtn').click();
  await pump(w, 0.4);
  check('C: loopBeats = 28 (7 chords x 1 bar)', tr().loopBeats === 28, 'loopBeats=' + tr().loopBeats);
  let evs = tr().getEvents(0);
  check('C: cycle events exist, all guitar', evs.length > 0 && evs.every(e => e.chan === 'guitar'), 'n=' + evs.length);
  check('C: event steps within loop', evs.every(e => e.step >= 0 && e.step < 56), 'max=' + Math.max(...evs.map(e => e.step)));

  setSel(w, d, 'cycleBarsSel', '2');
  await pump(w, 0.1);
  check('C: cycleBars=2 -> loopBeats 56', tr().loopBeats === 56, 'loopBeats=' + tr().loopBeats);
  check('C: re-anchored beat-aligned', tr()._stepIndex % tr().subdivision === 0, '_stepIndex=' + tr()._stepIndex);

  setSel(w, d, 'cycleOrderSel', 'random');
  await pump(w, 0.1);
  evs = tr().getEvents(0);
  check('C: random order still produces events', evs.length > 0 && evs.every(e => e.chan === 'guitar'), 'n=' + evs.length);
  check('C: no errors after random order', errors.length === 0, errors.slice(0, 2).join(' | '));

  setSel(w, d, 'cycleHarmonySel', 'minor');
  await pump(w, 0.1);
  check('C: harmony change ok', errors.length === 0, errors.slice(0, 2).join(' | '));
  setSel(w, d, 'cycleDepthSel', 'triads');
  await pump(w, 0.1);
  check('C: depth change ok', errors.length === 0, errors.slice(0, 2).join(' | '));

  const keySel = d.getElementById('keySel');
  const gKey = keySel.options[1] ? keySel.options[1].value : 'G';
  setSel(w, d, 'keySel', gKey);
  await pump(w, 0.1);
  const strip = d.getElementById('progressionStrip');
  check('C: banner re-rendered on key change', !!(strip && strip.children.length === 7), strip ? strip.children.length : 'none');
  check('C: no errors after key change', errors.length === 0, errors.slice(0, 2).join(' | '));

  setCb(w, d, 'bassCb', true);
  await pump(w, 0.1);
  evs = tr().getEvents(0);
  check('C: bass events on cycle tab', evs.some(e => e.chan === 'bass'), 'n=' + evs.filter(e => e.chan === 'bass').length);

  setSel(w, d, 'cycleBarsSel', '4');
  await pump(w, 0.1);
  check('C: cycleBars=4 -> loopBeats 112', tr().loopBeats === 112, 'loopBeats=' + tr().loopBeats);

  setSel(w, d, 'metroFeelSel', 'backbeat');
  check('C: metroFeel syncs to transport live', tr().metroFeel === 'backbeat', tr().metroFeel);

  d.getElementById('playBtn').click();
  check('C: no errors overall', errors.length === 0, errors.slice(0, 3).join(' | '));
  w.close();
}

/* ============================================================================
 * PART D — count-in
 * ========================================================================== */
async function partD() {
  console.log('\n=== (D) Count-in ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;
  const beat = () => 60 / tr().bpm;

  /* metro OFF so the only onsets are guitar: count bar must be SILENT */
  setCb(w, d, 'metroCb', false);
  setCb(w, d, 'countCb', true);
  check('D: countIn state set', st().countIn === true);

  w.SA.Audio.ensureContext();
  const t0 = w.__ctx.currentTime;
  d.getElementById('playBtn').click();
  check('D: countIn wired to transport at start', tr().countIn === true, 'transport.countIn=' + tr().countIn);
  await pump(w, 2.3);           /* count bar = 4 beats = 2.4s — nothing yet */
  check('D: count bar silent (metro off)', w.__events.length === 0, 'events=' + w.__events.length);
  await pump(w, 0.6);           /* now past 2.4s: music must have started */
  check('D: music starts after count bar', w.__events.length > 0, 'events=' + w.__events.length);
  if (w.__events.length) {
    const first = w.__events[0].time;
    const expect = t0 + 0.06 + 4 * beat();   /* start() offsets by 0.06 */
    check('D: first onset exactly one bar late', Math.abs(first - expect) < 0.35,
      'first=' + first.toFixed(3) + ' expected≈' + expect.toFixed(3));
  }

  /* subdivision change mid-count-in: music must still start one bar after play */
  d.getElementById('playBtn').click();
  setCb(w, d, 'countCb', false);
  setCb(w, d, 'countCb', true);
  const t1 = w.__ctx.currentTime;
  d.getElementById('playBtn').click();
  await pump(w, 1.0);           /* mid count bar */
  setSel(w, d, 'subSel', '4');
  await pump(w, 1.8);           /* past 2.4s mark */
  const gEvs = w.__events.filter(e => e.time >= t1);
  check('D: sub change mid-count-in: music started', gEvs.length > 0, 'n=' + gEvs.length);
  if (gEvs.length) {
    const first = gEvs[0].time;
    const expect = t1 + 0.06 + 4 * (60 / tr().bpm);
    check('D: sub change mid-count-in: still one bar late', Math.abs(first - expect) < 0.35,
      'first=' + first.toFixed(3) + ' expected≈' + expect.toFixed(3));
  }

  /* count-in OFF: music starts immediately */
  d.getElementById('playBtn').click();
  setCb(w, d, 'countCb', false);
  const t2 = w.__ctx.currentTime;
  d.getElementById('playBtn').click();
  await pump(w, 0.3);
  const noCi = w.__events.filter(e => e.time >= t2);
  check('D: count-in off -> immediate start', noCi.length > 0 && (noCi[0].time - t2) < 0.15,
    noCi.length ? 'offset=' + (noCi[0].time - t2).toFixed(3) : 'no events');

  /* --- multi-bar loops must play EVERY bar of loop 0; onLoop(1) must not fire
   * prematurely; the cycle banner must stay synchronized. The old scheme
   * reused loop 0's first bar as the count-in and derived countOffset from
   * _loopIndex, which flipped 0->1 one bar early in multi-bar loops (the
   * offset then dropped and loop 0's final bar was silently skipped) and
   * fired onLoop(1) right after the count-in bar in 1-bar loops. --- */

  /* D-6: 2-bar scale loop with count-in — differential oracle: EVERY guitar
   * event of getEvents(0) must be scheduled before onLoop(1) fires. */
  {
    const { w, d, errors } = await boot(null);
    const tr = () => w.SA.Audio.transport;
    setCb(w, d, 'metroCb', false);
    setCb(w, d, 'countCb', true);
    d.getElementById('playBtn').click();
    const t0 = w.__ctx.currentTime;
    const barSec = 4 * 60 / tr().bpm;
    check('D-6: default scale loop is multi-bar', tr().loopBeats === 8,
      'loopBeats=' + tr().loopBeats);
    const loop0 = tr().getEvents(0).filter(e => e.chan === 'guitar');
    check('D-6: loop 0 has 9 guitar events', loop0.length === 9, 'n=' + loop0.length);
    /* Wrap the app's callbacks: record guitar onSteps and onLoop firings. */
    const origOnStep = tr().onStep;
    const origOnLoop = tr().onLoop;
    const gStepBeats = [];
    let onLoop1Info = null;
    tr().onStep = function (info) {
      if (info.chan === 'guitar') gStepBeats.push(info.beat);
      return origOnStep.apply(this, arguments);
    };
    tr().onLoop = function (idx) {
      if (idx === 1 && !onLoop1Info) {
        onLoop1Info = { beats: gStepBeats.slice(), stepIndex: tr()._stepIndex };
      }
      return origOnLoop.apply(this, arguments);
    };
    /* count-in bar + full 2-bar loop 0 + margin */
    await pump(w, barSec + 2 * barSec + 0.5);
    check('D-6: onLoop(1) fired after count-in + full loop 0', !!onLoop1Info,
      'onLoop1Info=' + JSON.stringify(onLoop1Info));
    /* Differential oracle: the set of loop-0 beat positions seen at onLoop(1)
     * must equal the beat positions derived from getEvents(0). Raw events
     * carry .step; scheduleStep() reports beatPos = floor(step/sub) +
     * (step % sub)/sub — beat units (v1.5.19 removed the erroneous / bd that
     * double-converted swingStepTime(..., 1, ...).t, which is already in
     * beats). The old code's early _loopIndex flip skipped loop 0's final
     * bar (8 of 9). */
    const sub = tr().subdivision;
    const wantBeats = loop0
      .map(e => Math.floor(e.step / sub) + (e.step % sub) / sub)
      .sort((a, b) => a - b);
    const gotBeats = (onLoop1Info ? onLoop1Info.beats : []).slice().sort((a, b) => a - b);
    let oracleOk = gotBeats.length === wantBeats.length;
    for (let i = 0; oracleOk && i < gotBeats.length; i++) {
      if (Math.abs(gotBeats[i] - wantBeats[i]) > 1e-9) oracleOk = false;
    }
    check('D-6: every loop-0 guitar event scheduled before onLoop(1) (8/9 bug)',
      oracleOk, 'got=' + JSON.stringify(gotBeats) +
      ' want=' + JSON.stringify(wantBeats));
    check('D-6: no guitar onsets during the count-in bar',
      w.__events.every(e => e.time >= t0 + 0.06 + barSec - 0.05),
      'first=' + (w.__events.length ? w.__events[0].time.toFixed(3) : 'none'));
    d.getElementById('playBtn').click();
    check('D-6: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* D-7: 1-bar loop + Speed Trainer — BPM must NOT bump at the end of the
   * count-in bar (old bug: onLoop(1) fired there); it MUST bump after one
   * full musical loop. */
  {
    /* Deterministic 1-bar loop: custom 3-note pattern (seqLen 3 < 8 steps).
     * v1.5.22: built through the real UI (edit mode -> pick 3 notes -> Done)
     * instead of a localStorage seed, which the app no longer reads. */
    const { w, d, errors } = await boot(null);
    const st = () => w.SA.App.getState();
    const tr = () => w.SA.Audio.transport;
    d.getElementById('customBtn').click();
    const hit = (s, f) => {
      const h = d.querySelector('#guitarBoard .fb-hit[data-string="' + s + '"][data-fret="' + f + '"]');
      if (h) h.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
      return !!h;
    };
    check('D-7: hit targets exist', hit(0, 3) && hit(1, 0) && hit(2, 0));
    d.getElementById('customBtn').click();   /* Done */
    check('D-7: custom pattern finalized',
      Array.isArray(st().customPatternScales) && st().customPatternScales.length === 3,
      JSON.stringify(st().customPatternScales));
    setCb(w, d, 'metroCb', false);
    setCb(w, d, 'countCb', true);
    setCb(w, d, 'speedCb', true);
    setSel(w, d, 'speedStepSel', '5');
    setSel(w, d, 'speedEverySel', '1');
    d.getElementById('playBtn').click();
    check('D-7: 1-bar loop armed', tr().loopBeats === 4, 'loopBeats=' + tr().loopBeats);
    const barSec = 4 * 60 / tr().bpm;
    await pump(w, barSec + 0.3);       /* count-in bar only */
    check('D-7: no BPM bump at end of count-in bar', st().bpm === 100, 'bpm=' + st().bpm);
    await pump(w, barSec + 0.3);       /* one full musical loop */
    check('D-7: BPM bumps after 1 full musical loop (100->105)', st().bpm === 105,
      'bpm=' + st().bpm);
    d.getElementById('playBtn').click();
    check('D-7: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* D-8: cycle tab with count-in — the banner must show chord 0 (not chord 1)
   * right after the count-in bar, chord 7 must play before loop 1 begins,
   * and the progress bar must stay at 0% during the count-in. */
  {
    const { w, d, errors } = await boot(null);
    const st = () => w.SA.App.getState();
    const tr = () => w.SA.Audio.transport;
    setCb(w, d, 'metroCb', false);
    setCb(w, d, 'countCb', true);
    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);
    setSel(w, d, 'cycleBarsSel', '1');   /* chordSpan = 4 beats, loop = 28 beats */
    d.getElementById('playBtn').click();
    const t0 = w.__ctx.currentTime;
    const beatSec = 60 / tr().bpm;
    check('D-8: cycle loop is 28 beats', tr().loopBeats === 28, 'loopBeats=' + tr().loopBeats);
    const chips = Array.prototype.map.call(
      d.querySelectorAll('#progressionStrip .prog-chip'), c => c.firstChild.textContent);
    const nowTxt = () => d.querySelector('#nowChord .banner-chord').textContent;
    const progressPct = () => parseFloat(d.getElementById('beatProgress').style.width) || 0;
    /* mid-count-in: progress stays 0%, chord 0 queued */
    await pump(w, 2.0);
    await wait(120);
    check('D-8: progress bar at 0% during count-in', progressPct() === 0,
      'pct=' + progressPct());
    check('D-8: NOW PLAYING = chord 0 during count-in (not chord 1)',
      nowTxt() === chips[0], 'now=' + nowTxt() + ' chips[0]=' + chips[0]);
    /* just past the count-in bar: chord 0 must be showing */
    await pump(w, 0.9);
    await wait(120);
    check('D-8: NOW PLAYING = chord 0 right after count-in (not chord 1)',
      nowTxt() === chips[0], 'now=' + nowTxt() + ' chips[0]=' + chips[0]);
    /* through chord 7 (beats 24-28 of loop 0) but before loop 1 */
    await pump(w, 15.1);
    await wait(120);
    check('D-8: chord 7 reached before loop 1', nowTxt() === chips[6],
      'now=' + nowTxt() + ' chips[6]=' + chips[6] + ' loopIdx=' + tr()._loopIndex);
    check('D-8: still loop 0 at chord 7', tr()._loopIndex === 0, 'loopIdx=' + tr()._loopIndex);
    d.getElementById('playBtn').click();
    check('D-8: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  d.getElementById('playBtn').click();
  check('D: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  w.close();
}

/* ============================================================================
 * PART E — arpeggios tab combinations
 * ========================================================================== */
async function partE() {
  console.log('\n=== (E) Arpeggios tab ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;

  d.querySelector('[data-tab="arpeggios"]').click();
  await wait(60);
  check('E: on arpeggios tab', st().tab === 'arpeggios');

  /* getEvents is only attached to the transport by startPlayback — start first */
  d.getElementById('playBtn').click();
  await pump(w, 0.2);

  let evs = tr().getEvents(0).filter(e => e.chan === 'guitar');
  const baseEvs = JSON.stringify(evs.map(e => [e.step, e.midi]));
  check('E: arp events exist', evs.length > 0, 'n=' + evs.length);

  /* belowRoot is a SCALES feature — must not alter arpeggio output */
  setCb(w, d, 'belowRootCb', true);
  await wait(60);
  const arpEvs = tr().getEvents(0).filter(e => e.chan === 'guitar');
  const arpJson = JSON.stringify(arpEvs.map(e => [e.step, e.midi]));
  check('E: belowRoot does not change arpeggio loop', arpJson === baseEvs,
    'base=' + baseEvs.length + ' arp=' + arpJson.length);
  setCb(w, d, 'belowRootCb', false);
  await wait(60);

  /* custom pattern on the arps tab (separate from scales) */
  d.getElementById('customBtn').click();
  /* .fb-hit nodes are SVG — they need dispatchEvent, not .click() */
  const clickHit = (s, f) => {
    const h = d.querySelector('#guitarBoard .fb-hit[data-string="' + s + '"][data-fret="' + f + '"]');
    if (h) h.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    return !!h;
  };
  check('E: custom edit mode on arps', st().patternEdit === true);
  check('E: hit targets exist', clickHit(0, 3) && clickHit(1, 2) && clickHit(2, 0));
  d.getElementById('customBtn').click();  /* Done */
  check('E: arps custom pattern set', st().customPatternArps && st().customPatternArps.length === 3,
    JSON.stringify(st().customPatternArps));
  check('E: scales pattern untouched', st().customPatternScales === null, JSON.stringify(st().customPatternScales));
  const cpEvs = tr().getEvents(0).filter(e => e.chan === 'guitar');
  const pickedMidis = (st().customPatternArps || []).map(p => p.midi);
  check('E: loop plays exactly the picked notes',
    cpEvs.length === pickedMidis.length && cpEvs.every(e => pickedMidis.indexOf(e.midi) >= 0),
    'evs=' + cpEvs.map(e => e.midi).join(',') + ' picked=' + pickedMidis.join(','));

  /* clear -> falls back to shapes */
  d.getElementById('customClearBtn').click();
  await wait(60);
  check('E: clear removes arps pattern', st().customPatternArps === null);
  const fbEvs = tr().getEvents(0).filter(e => e.chan === 'guitar');
  check('E: fallback to shapes after clear', fbEvs.length > 0 && fbEvs.length !== 3, 'n=' + fbEvs.length);

  /* pattern='shape' with shapeMode='off' must not crash or stall */
  setSel(w, d, 'patternSel', 'shape');
  setSel(w, d, 'patternSel2', 'shape');
  setSel(w, d, 'shapeSel', 'off');
  await wait(60);
  check('E: shapeMode off applied', st().shapeMode === 'off', st().shapeMode);
  const offEvs = tr().getEvents(0);
  check('E: shape+off still produces events (fallback)', offEvs.length > 0, 'n=' + offEvs.length);
  await pump(w, 0.3);
  check('E: playback survives shape+off', errors.length === 0 && tr().running, errors.slice(0, 2).join(' | '));
  d.getElementById('playBtn').click();

  w.close();
}

/* ============================================================================
 * PART F — metronome feel (backbeat accents)
 * ========================================================================== */
async function partF() {
  console.log('\n=== (F) Metronome feel ===');
  const { w, d, errors } = await boot(null);
  const tr = () => w.SA.Audio.transport;

  setSel(w, d, 'metroToneSel', 'click');     /* accent = 2200 Hz, normal = 1600 Hz */
  setCb(w, d, 'metroCb', true);
  setCb(w, d, 'countCb', false);

  /* 'all': accent on beat 1 only */
  setSel(w, d, 'metroFeelSel', 'all');
  w.SA.Audio.ensureContext();
  let t0 = w.__ctx.currentTime;
  d.getElementById('playBtn').click();
  await pump(w, 2.6);                        /* one full 4-beat bar */
  let clicks = w.__events.filter(e => e.freq >= 1500 && e.time >= t0 + 0.05 && e.time < t0 + 2.4)
    .sort((a, b) => a.time - b.time).map(e => Math.round(e.freq));
  d.getElementById('playBtn').click();
  check('F: feel=all -> 4 clicks in bar', clicks.length === 4, 'clicks=' + clicks.join(','));
  check('F: feel=all accent pattern [2200,1600,1600,1600]',
    clicks.join(',') === '2200,1600,1600,1600', clicks.join(','));

  /* 'backbeat': accents on beats 2 & 4 */
  setSel(w, d, 'metroFeelSel', 'backbeat');
  t0 = w.__ctx.currentTime;
  d.getElementById('playBtn').click();
  await pump(w, 2.6);
  clicks = w.__events.filter(e => e.freq >= 1500 && e.time >= t0 + 0.05 && e.time < t0 + 2.4)
    .sort((a, b) => a.time - b.time).map(e => Math.round(e.freq));
  d.getElementById('playBtn').click();
  check('F: feel=backbeat -> 4 clicks in bar', clicks.length === 4, 'clicks=' + clicks.join(','));
  check('F: feel=backbeat accent pattern [1600,2200,1600,2200]',
    clicks.join(',') === '1600,2200,1600,2200', clicks.join(','));

  check('F: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  w.close();
}

/* ============================================================================
 * PART G — tab-switch stress with drone + bass running
 * ========================================================================== */
async function partG() {
  console.log('\n=== (G) Tab-switch stress (drone + bass) ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;

  setCb(w, d, 'droneCb', true);
  setCb(w, d, 'bassCb', true);
  setCb(w, d, 'metroCb', true);
  d.getElementById('playBtn').click();
  await pump(w, 0.4);
  check('G: playing with drone+bass', tr().running && w.__events.length > 0, 'events=' + w.__events.length);
  /* The scales-tab loop length depends on the shape window (whole bars), so
   * capture it as the baseline instead of assuming 4 beats. */
  const baseLb = tr().loopBeats;

  const tabs = ['arpeggios', 'cycle', 'scales', 'arpeggios', 'cycle'];
  for (const t of tabs) {
    d.querySelector('[data-tab="' + t + '"]').click();
    await pump(w, 0.3);
  }
  check('G: loopBeats correct after switching (cycle last)', tr().loopBeats === 28, 'loopBeats=' + tr().loopBeats);
  check('G: drone state survives tab switches', st().droneOn === true);
  check('G: bass events present on cycle', tr().getEvents(0).some(e => e.chan === 'bass'));

  /* back to scales; rephrase must snap to the scales grid */
  d.querySelector('[data-tab="scales"]').click();
  await pump(w, 0.2);
  check('G: back on scales grid', tr().loopBeats === baseLb, 'loopBeats=' + tr().loopBeats + ' expected=' + baseLb);
  check('G: beat-aligned after tab-switch rephase', tr()._stepIndex % tr().subdivision === 0,
    '_stepIndex=' + tr()._stepIndex);
  check('G: no errors across tab stress', errors.length === 0, errors.slice(0, 3).join(' | '));

  d.getElementById('playBtn').click();
  w.close();
}

/* ============================================================================
 * PART H — 'random' cycle order is re-shuffled per playthrough
 * ========================================================================== */
async function partH() {
  console.log('\n=== (H) Cycle random order freshness ===');
  const { w, d, errors } = await boot(null);
  const tr = () => w.SA.Audio.transport;

  /* seeded LCG so every shuffle is deterministic (and different between runs) */
  let s = 987654321;
  w.Math.random = function () {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };

  d.querySelector('[data-tab="cycle"]').click();
  await wait(60);
  setSel(w, d, 'cycleOrderSel', 'random');
  setSel(w, d, 'cycleBarsSel', '1');

  /* loop 0 = 7 chord windows of 4 beats (8 steps @ sub 2); identify each by
   * its pitch-class set */
  const loopPcs = () => {
    const evs = tr().getEvents(0).filter(e => e.chan === 'guitar');
    const groups = {};
    evs.forEach(e => {
      const g = Math.floor(e.step / 8);
      (groups[g] = groups[g] || new Set()).add(e.midi % 12);
    });
    return Object.keys(groups).sort((a, b) => a - b)
      .map(g => Array.from(groups[g]).sort((a, b) => a - b).join('.')).join('|');
  };

  d.getElementById('playBtn').click();
  await pump(w, 0.2);
  const seq1 = loopPcs();
  d.getElementById('playBtn').click();      /* stop */
  d.getElementById('playBtn').click();      /* restart — must re-shuffle */
  await pump(w, 0.2);
  const seq2 = loopPcs();
  d.getElementById('playBtn').click();

  check('H: loop 0 has 7 chord groups', seq1.split('|').length === 7, 'groups=' + seq1.split('|').length);
  check('H: random order differs across playthroughs', seq1 !== seq2, seq1 + '  vs  ' + seq2);
  check('H: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  w.close();
}

/* ============================================================================
 * PART I — tap tempo + keyboard shortcuts
 * ========================================================================== */
async function partI() {
  console.log('\n=== (I) Tap tempo & shortcuts ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;
  const tapBtn = d.getElementById('tapBtn');

  /* fake clock so tap intervals are exact */
  let t = 1000;
  w.performance.now = () => t;
  const tapAt = dt => { t += dt; tapBtn.click(); };

  setBpmVal(w, d, 100);
  tapAt(0); tapAt(500);
  check('I: 2 taps @500ms -> 120 bpm', st().bpm === 120, 'bpm=' + st().bpm);
  check('I: bpm input synced by tap', d.getElementById('bpmInput').value === '120');
  tapAt(500);
  check('I: 3 taps avg still 120', st().bpm === 120, 'bpm=' + st().bpm);

  /* gap > 2.5s must RESET the sequence, not drag the average (the old filter
   * kept the oldest tap: 0/500/1000/+3000 would have yielded ~45 bpm) */
  tapAt(3000);
  check('I: 3s gap resets tap (no bpm change)', st().bpm === 120, 'bpm=' + st().bpm);
  tapAt(500);
  check('I: re-tap after gap -> 120 again', st().bpm === 120, 'bpm=' + st().bpm);

  /* clamping at both ends */
  tapAt(3000);
  tapAt(200); tapAt(200);
  check('I: 200ms taps clamp to 240', st().bpm === 240, 'bpm=' + st().bpm);
  tapAt(3000);
  tapAt(2000); tapAt(2000);
  check('I: 2000ms taps clamp to 40', st().bpm === 40, 'bpm=' + st().bpm);

  /* single tap alone never changes bpm */
  setBpmVal(w, d, 100);
  tapAt(3000);
  check('I: lone tap keeps bpm', st().bpm === 100, 'bpm=' + st().bpm);

  /* ---------------- keyboard shortcuts ---------------- */
  const key = (k, opts) => d.body.dispatchEvent(
    new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, opts || {})));

  key(' ');
  check('I: space starts playback', tr().running === true);
  key(' ');
  check('I: space stops playback', tr().running === false);

  key('s');
  check('I: s toggles swing', st().swing === true && tr().swing === true);
  check('I: feel button reads Swing', d.getElementById('feelBtn').textContent === 'Swing');
  key('s');
  check('I: s toggles back', st().swing === false && d.getElementById('feelBtn').textContent === 'Straight');

  /* metroOn defaults to true — first press turns it OFF */
  key('m');
  check('I: m toggles metro + checkbox', st().metroOn === false && d.getElementById('metroCb').checked === false);
  key('m');
  check('I: m toggles metro back on', st().metroOn === true && d.getElementById('metroCb').checked === true);

  key('d');
  check('I: d toggles drone + checkbox', st().droneOn === true && d.getElementById('droneCb').checked === true);
  key('d');
  check('I: d toggles drone off', st().droneOn === false);

  key('b');
  check('I: b toggles bass + checkbox', st().bassOn === true && d.getElementById('bassCb').checked === true);
  key('b');
  check('I: b toggles bass off', st().bassOn === false);

  key('ArrowUp'); key('ArrowUp');
  check('I: ArrowUp +10 bpm', st().bpm === 110, 'bpm=' + st().bpm);
  key('ArrowDown');
  check('I: ArrowDown -5 bpm', st().bpm === 105, 'bpm=' + st().bpm);
  setBpmVal(w, d, 238);
  key('ArrowUp');
  check('I: ArrowUp clamps at 240', st().bpm === 240, 'bpm=' + st().bpm);
  key('ArrowDown'); key('ArrowDown');
  check('I: ArrowDown clamps at 40', st().bpm === 230, 'bpm=' + st().bpm);

  /* modifier guard: Ctrl+S must NOT toggle swing (browser save dialog) */
  key('s', { ctrlKey: true });
  check('I: Ctrl+S ignored', st().swing === false);
  key('d', { metaKey: true });
  check('I: Cmd+D ignored', st().droneOn === false);

  /* input-target guard: space inside bpmInput must not toggle playback */
  const inp = d.getElementById('bpmInput');
  inp.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  check('I: space in input ignored', tr().running === false);

  /* focused-button guard: jsdom doesn't fire the native click, so the shortcut
   * must stay out of the way (real browsers would double-toggle otherwise) */
  d.getElementById('playBtn').dispatchEvent(
    new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  check('I: space on focused button ignored', tr().running === false);

  /* guitar mute shortcut keeps the mixer button in sync */
  const gmb = d.getElementById('muteBtn-guitar');
  check('I: mixer button exists', !!gmb);
  key('g');
  check('I: g mutes guitar', w.SA.Audio.getMixer().guitar.muted === true);
  check('I: mute button label synced', gmb.textContent === 'Muted' && gmb.classList.contains('muted'), gmb.textContent);
  key('g');
  check('I: g unmutes + label synced', w.SA.Audio.getMixer().guitar.muted === false &&
    gmb.textContent === 'On' && !gmb.classList.contains('muted'), gmb.textContent);

  check('I: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  w.close();
}

/* ============================================================================
 * PART J — neck-focus clamp sliders, bass board toggle, slider BPM,
 *          restored custom-pattern edit mode
 * ========================================================================== */
async function partJ() {
  console.log('\n=== (J) Clamp sliders & bass board ===');
  const { w, d, errors, store } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;

  /* --- mutual clamping on #clampControls (scales tab) --- */
  const box = d.getElementById('clampControls');
  const sliders = box.querySelectorAll('input[type=range]');
  const minS = sliders[0], maxS = sliders[1];
  const fire = el => el.dispatchEvent(new w.Event('input', { bubbles: true }));

  check('J: default window 0-22', st().minFret === 0 && st().maxFret === 22,
    st().minFret + '-' + st().maxFret);
  minS.value = '20'; fire(minS);
  check('J: min slider accepted', st().minFret === 20, 'minFret=' + st().minFret);
  maxS.value = '5'; fire(maxS);
  check('J: max clamps above min', st().maxFret === 21 && maxS.value === '21',
    'maxFret=' + st().maxFret);
  minS.value = '21'; fire(minS);
  check('J: min clamps below max', st().minFret === 20 && minS.value === '20',
    'minFret=' + st().minFret);
  const lbls = box.querySelectorAll('.clamp-val');
  check('J: value labels synced', lbls[0].textContent === '20' && lbls[1].textContent === '21',
    lbls[0].textContent + '/' + lbls[1].textContent);

  /* --- presets rebuild the sliders --- */
  const preset = name => [...box.querySelectorAll('.preset-row .btn')].find(b => b.textContent === name);
  preset('Pos 1').click();
  check('J: Pos 1 preset -> 5-8', st().minFret === 5 && st().maxFret === 8,
    st().minFret + '-' + st().maxFret);
  const box2 = d.getElementById('clampControls');   /* rebuilt — re-query */
  const sl2 = box2.querySelectorAll('input[type=range]');
  check('J: sliders rebuilt at preset', sl2[0].value === '5' && sl2[1].value === '8');
  preset('Full Neck').click();
  check('J: Full Neck preset -> 0-22', st().minFret === 0 && st().maxFret === 22);

  /* --- hideOutside checkbox --- */
  const hideCb = d.getElementById('clampControls').querySelector('label.check input');
  hideCb.checked = true;
  hideCb.dispatchEvent(new w.Event('change', { bubbles: true }));
  check('J: hideOutside on', st().hideOutside === true);
  hideCb.checked = false;
  hideCb.dispatchEvent(new w.Event('change', { bubbles: true }));
  check('J: hideOutside off', st().hideOutside === false);

  /* --- clamp change WHILE PLAYING: events rebuild, grid stays anchored.
   * 'Mid' (7-12) selects the SAME auto shape as the default 0-22 window, so
   * use 'Open' (0-4) which forces a different position — every fret must
   * land inside the new window, and rephasing re-anchors the loop start. --- */
  d.getElementById('playBtn').click();
  await pump(w, 0.3);
  const before = JSON.stringify(tr().getEvents(0));
  preset('Open').click();
  await pump(w, 0.3);
  const evs = tr().getEvents(0);
  check('J: events rebuilt after clamp change', evs.length > 0 && JSON.stringify(evs) !== before,
    'before=' + before.length + 'B after=' + evs.length + 'B');
  /* shapes are NOT clipped by the focus window (hideOutside exists because
   * they extend past it) — but focusing Open must move the sequence DOWN the
   * neck: the default 0-22 auto shape sat at frets 7-10. */
  const oldMin = Math.min(...JSON.parse(before).map(e => e.fret));
  const newMin = Math.min(...evs.map(e => e.fret));
  check('J: Open focus moves sequence down the neck', newMin < oldMin,
    'oldMin=' + oldMin + ' newMin=' + newMin + ' frets=' + evs.map(e => e.fret).join(','));
  const gOnsets = w.__events.filter(e => e.freq > 0 && e.freq < 1000).map(e => e.time);
  const first = Math.min(...gOnsets);
  check('J: rephased events anchored to loop start',
    Math.abs(first - tr()._startTime) < 0.02, 'first=' + first + ' start=' + tr()._startTime);
  d.getElementById('playBtn').click();

  /* --- bpmSlider direct manipulation --- */
  const sl = d.getElementById('bpmSlider');
  sl.value = '150';
  sl.dispatchEvent(new w.Event('input', { bubbles: true }));
  check('J: slider sets bpm', st().bpm === 150 && d.getElementById('bpmInput').value === '150',
    'bpm=' + st().bpm);

  /* --- bass board toggle + persistence --- */
  const bbtn = d.getElementById('bassBoardBtn');
  const bsec = d.getElementById('bassBoardSection');
  check('J: bass board hidden by default', bsec.classList.contains('hidden'));
  bbtn.click();
  check('J: show -> section visible + label flips',
    !bsec.classList.contains('hidden') && bbtn.textContent === 'Hide Bass Fretboard' &&
    st().showBassBoard === true);
  check('J: showBassBoard NOT persisted (nothing written to localStorage)',
    Object.keys(store).length === 0, Object.keys(store).join(','));
  bbtn.click();
  check('J: hide -> section hidden + label flips',
    bsec.classList.contains('hidden') && bbtn.textContent === 'Show Bass Fretboard' &&
    st().showBassBoard === false);

  check('J: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  w.close();

  /* --- v1.5.22: edit mode can no longer be restored from storage — a stale
   * edit-mode save must be ignored; edit mode still works through the UI.
   * NOTE: 'custom' is not a pattern enum value — a finalized custom pattern
   * takes precedence in currentPositions() under any pattern. --- */
  const cp = [{ string: 0, fret: 3, midi: 55 }, { string: 1, fret: 0, midi: 52 },
    { string: 2, fret: 0, midi: 47 }];
  const boot2 = await boot({ pattern: 'up', patternEdit: true, customPatternScales: cp });
  const st2 = () => boot2.w.SA.App.getState();
  check('J2: stale edit-mode save ignored (patternEdit false)', st2().patternEdit === false,
    'patternEdit=' + JSON.stringify(st2().patternEdit));
  check('J2: stale save leaves no custom pattern', st2().customPatternScales === null,
    JSON.stringify(st2().customPatternScales));
  /* edit mode is reachable through the UI, and playback works there too */
  boot2.d.getElementById('customBtn').click();
  check('J2: edit mode via UI button', st2().patternEdit === true);
  const hitJ = boot2.d.querySelector('#guitarBoard .fb-hit[data-string="0"][data-fret="3"]');
  hitJ.dispatchEvent(new boot2.w.MouseEvent('click', { bubbles: true, cancelable: true }));
  boot2.d.getElementById('customBtn').click();
  check('J2: single-note pattern finalized via UI',
    Array.isArray(st2().customPatternScales) && st2().customPatternScales.length === 1,
    JSON.stringify(st2().customPatternScales));
  boot2.d.getElementById('playBtn').click();
  await pump(boot2.w, 0.3);
  check('J2: plays with the UI-built pattern', boot2.w.SA.Audio.transport.running);
  check('J2: no errors in edit-mode flow', boot2.errors.length === 0,
    boot2.errors.slice(0, 2).join(' | '));
  boot2.w.close();
}

/* -------------------------------------------------------------------------- */
/* K — LIVE AUDIO-LAYER CHANGES WHILE PLAYING                                 */
/* The chaos harness mutates pattern/shape/key/scale/subdivision, but the     */
/* audio-layer controls (drone, bass, tones, feel, shapes off, mixer) have    */
/* only been exercised from a stopped state. These must apply live without    */
/* dropping the transport or throwing.                                        */
/* -------------------------------------------------------------------------- */
async function partK() {
  console.log('\n=== (K) Live audio-layer changes while playing ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;
  /* drone root sits in the C3 range (midi 48+rootPc -> 130-247 Hz for C
   * major) while the default auto shape lives at midi 60+ (>= 261 Hz), so
   * "low osc appeared" is an unambiguous drone-onset signal. */
  const lowOscs = () => w.__events.filter(e => e.freq > 0 && e.freq < 255).length;
  const bassEvs = () => tr().getEvents(0).filter(e => e.chan === 'bass');

  d.getElementById('playBtn').click();
  await pump(w, 0.4);
  check('K: playing', tr().running);

  /* drone ON mid-play: C3-range oscillators appear immediately */
  const low0 = lowOscs();
  setCb(w, d, 'droneCb', true);
  await pump(w, 0.05);
  check('K: drone on mid-play adds C3-range oscs', lowOscs() > low0,
    'before=' + low0 + ' after=' + lowOscs());

  /* voicing + tone swaps mid-play rebuild the stack cleanly */
  setSel(w, d, 'droneVoicingSel', 'pad');
  await pump(w, 0.1);
  setSel(w, d, 'droneToneSel', 'organ');
  await pump(w, 0.1);
  setSel(w, d, 'droneVoicingSel', 'root');
  await pump(w, 0.1);
  check('K: drone voicing/tone swaps clean', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  check('K: transport still running after drone swaps', tr().running);

  setCb(w, d, 'droneCb', false);
  await pump(w, 0.1);
  check('K: drone off', st().droneOn === false);

  /* bass ON mid-play: bass events appear; pattern + tone apply live */
  setCb(w, d, 'bassCb', true);
  await pump(w, 0.2);
  check('K: bass events mid-play', bassEvs().length > 0, 'n=' + bassEvs().length);
  const b0 = JSON.stringify(bassEvs());
  setSel(w, d, 'bassPatternSel', 'walk');
  await pump(w, 0.2);
  check('K: bass pattern change rebuilds', JSON.stringify(bassEvs()) !== b0);
  setSel(w, d, 'bassToneSel', 'upright');
  await pump(w, 0.1);
  check('K: bass tone live', tr().bassTone === 'upright' && st().bassTone === 'upright',
    'transport=' + tr().bassTone + ' state=' + st().bassTone);

  /* metronome feel applies live (scheduler reads transport.metroFeel) */
  setSel(w, d, 'metroFeelSel', 'backbeat');
  check('K: metro feel live', tr().metroFeel === 'backbeat', 'feel=' + tr().metroFeel);

  /* shapes off -> full-neck fallback, back to auto rebuilds shape events.
   * Regression: 'off' used to collapse the dropdown to a single disabled
   * option (shapesForUI fix) — the option list must survive the mode. */
  setSel(w, d, 'shapeSel', 'off');
  await pump(w, 0.2);
  check('K: shapes off', st().shapeMode === 'off');
  const offOpts = [...d.getElementById('shapeSel').options].map(o => o.value);
  check('K: off keeps full option list + enabled',
    offOpts.join(',') === 'off,auto,0,1,2,3,4' && !d.getElementById('shapeSel').disabled,
    'opts=' + offOpts.join(','));
  const g0 = JSON.stringify(tr().getEvents(0).filter(e => e.chan === 'guitar'));
  setSel(w, d, 'shapeSel', 'auto');
  await pump(w, 0.2);
  const g1 = JSON.stringify(tr().getEvents(0).filter(e => e.chan === 'guitar'));
  check('K: shapes auto restores + rebuilds', st().shapeMode === 'auto' && g1 !== g0,
    'mode=' + st().shapeMode);

  /* guitar tone swap mid-play */
  setSel(w, d, 'guitarToneSel', 'od');
  await pump(w, 0.1);
  check('K: guitar tone swap clean', errors.length === 0,
    errors.slice(0, 2).join(' | '));

  /* mixer: mute/unmute + volume while playing */
  d.getElementById('mixerBtn').click();
  const gch = [...d.querySelectorAll('.mixer-ch')]
    .find(c => c.querySelector('.mixer-label').textContent === 'Guitar');
  const gmb = gch.querySelector('.btn-mute');
  gmb.click();
  check('K: guitar muted mid-play', w.SA.Audio.getMixer().guitar.muted === true);
  gmb.click();
  check('K: guitar unmuted', w.SA.Audio.getMixer().guitar.muted === false);
  const slider = gch.querySelector('input[type=range]');
  slider.value = '50';
  slider.dispatchEvent(new w.Event('input', { bubbles: true }));
  check('K: volume live', Math.abs(w.SA.Audio.getMixer().guitar.vol - 0.5) < 0.01,
    'vol=' + w.SA.Audio.getMixer().guitar.vol);

  /* still playing, still generating */
  await pump(w, 0.5);
  check('K: transport still running at end', tr().running);
  check('K: no errors across all live audio changes', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* L — UNREACHABLE TUNING + PICKER CONSISTENCY + DISPLAY SWAPS WHILE PLAYING   */
/* tuneSel deliberately excludes 'bass' (the bass board uses it internally),   */
/* but TUNINGS.bass is a valid key, so a stale save could once boot into it.   */
/* v1.5.22: storage is not read at all, so such a seed can no longer reach     */
/* state. updateCustomUI and refreshShapeSelector both write shapeSel.disabled; */
/* during pattern edit a theory change must not re-enable the picker.          */
/* Spelling/tuning swaps run through onTheoryChange mid-play and must not throw */
/* or drop the transport.                                                       */
/* -------------------------------------------------------------------------- */
async function partL() {
  console.log('\n=== (L) Unreachable tuning + picker consistency + display swaps ===');
  const { w, d, errors } = await boot({ tuning: 'bass' });
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;
  const gMidis = () => tr().getEvents(0).filter(e => e.chan === 'guitar').map(e => e.midi);

  /* v1.5.22: storage is ignored entirely — a stale 'bass' tuning seed (once
   * sanitized by loadSettings) can no longer reach state at all. */
  check('L: stale tuning=bass seed ignored — boots standard', st().tuning === 'standard',
    'tuning=' + st().tuning);
  check('L: tuneSel consistent with state', d.getElementById('tuneSel').value === 'standard',
    'value=' + d.getElementById('tuneSel').value);
  check('L: shape selector enabled + full list',
    !d.getElementById('shapeSel').disabled &&
    [...d.getElementById('shapeSel').options].map(o => o.value).join(',') === 'off,auto,0,1,2,3,4');

  d.getElementById('playBtn').click();
  await pump(w, 0.4);
  const std = gMidis();
  check('L: standard-tuning events mid-high range', std.length > 0 && Math.min(...std) >= 55,
    'midis=' + std.join(','));
  const stdFull = JSON.stringify(tr().getEvents(0));

  /* spelling swaps mid-play (display layer via onTheoryChange) */
  setSel(w, d, 'spellSel', 'flat');
  await pump(w, 0.1);
  check('L: spelling flat applied', st().spelling === 'flat' && errors.length === 0,
    'spelling=' + st().spelling);
  setSel(w, d, 'spellSel', 'auto');
  await pump(w, 0.1);

  /* live tuning round-trip standard -> eb -> standard. Eb is a uniform -1
     semitone shift, so the same pitch classes can land on identical midi —
     the invariant is the full event layout (string+fret+midi), not midi alone */
  setSel(w, d, 'tuneSel', 'eb');
  await pump(w, 0.3);
  const eb = gMidis();
  check('L: eb retunes events', eb.length > 0 && JSON.stringify(tr().getEvents(0)) !== stdFull,
    'midis=' + eb.join(','));
  setSel(w, d, 'tuneSel', 'standard');
  await pump(w, 0.3);
  check('L: standard restored (round-trip identity)',
    JSON.stringify(tr().getEvents(0)) === stdFull);
  check('L: transport still running after tuning swaps', tr().running);

  /* picker consistency: pattern edit disables the shape picker, and a
     theory change mid-edit must not re-enable it (shared predicate fix) */
  d.getElementById('customBtn').click();
  await pump(w, 0.1);
  check('L: edit mode disables shape picker', d.getElementById('shapeSel').disabled === true);
  setSel(w, d, 'scaleSel', 'dorian');
  await pump(w, 0.1);
  check('L: theory change mid-edit keeps picker disabled',
    d.getElementById('shapeSel').disabled === true);
  d.getElementById('customBtn').click();
  await pump(w, 0.1);
  check('L: done re-enables shape picker', d.getElementById('shapeSel').disabled === false);
  check('L: transport still running at end', tr().running);
  check('L: no errors across Part L', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* M — DRONE RETUNE ON LIVE KEY CHANGE                                        */
/* onTheoryChange routes A.refreshDroneRoot(rootPc()); with the drone playing */
/* and voicing 'root' (default: single osc at midi 48+rootPc), switching key  */
/* C -> G must retarget the drone osc from ~130.8 Hz (C3) to ~196.0 Hz (G3), */
/* and back. setTargetAtTime targets are recorded in w.__freqTargets; mixer   */
/* gains are 0-1 so frequency-range filtering separates them cleanly.         */
/* -------------------------------------------------------------------------- */
async function partM() {
  console.log('\n=== (M) Drone retune on live key change ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;
  const freqTargets = () => w.__freqTargets.filter(v => v > 20 && v < 2000);

  setCb(w, d, 'droneCb', true);
  await pump(w, 0.3);
  check('M: drone on', st().droneOn === true);
  d.getElementById('playBtn').click();
  await pump(w, 0.4);
  check('M: transport running with drone', tr().running);

  /* key C -> G: drone root must follow (C3 130.81 -> G3 196.00) */
  const before = freqTargets().length;
  setSel(w, d, 'keySel', 'G');
  await pump(w, 0.2);
  const afterG = freqTargets().slice(before);
  check('M: key change retunes drone to G3',
    afterG.some(v => Math.abs(v - 196.0) < 0.5),
    'targets=' + afterG.map(v => v.toFixed(1)).join(','));
  check('M: old C3 root no longer targeted',
    !afterG.some(v => Math.abs(v - 130.81) < 0.5),
    'targets=' + afterG.map(v => v.toFixed(1)).join(','));

  /* G -> C: back to the original root */
  const before2 = freqTargets().length;
  setSel(w, d, 'keySel', 'C');
  await pump(w, 0.2);
  const afterC = freqTargets().slice(before2);
  check('M: key change back retunes drone to C3',
    afterC.some(v => Math.abs(v - 130.81) < 0.5),
    'targets=' + afterC.map(v => v.toFixed(1)).join(','));

  check('M: transport still running', tr().running);
  check('M: no errors across drone retune', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* N — FRETBOARD AUDITION CLICKS (NORMAL MODE) + BASS BOARD CLICKS            */
/* custom_pattern_test covers edit-mode clicks; the normal-mode path (click a */
/* cell -> audition the note + .lit highlight + 220ms auto-clear) and the     */
/* bass-board click handler are untested. Oracles: onset count in __events,   */
/* .lit class presence/absence, highlight hand-off between two quick clicks.  */
/* (The stub records osc frequency only at start(), so exact-pitch checking   */
/* isn't available here — highlight + onset wiring is the regression surface.)*/
/* -------------------------------------------------------------------------- */
async function partN() {
  console.log('\n=== (N) Fretboard audition clicks + bass board clicks ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;
  const hitOf = (sel, s, f) =>
    d.querySelector(sel + ' .fb-hit[data-string="' + s + '"][data-fret="' + f + '"]');
  const noteOf = (sel, s, f) =>
    d.querySelector(sel + ' .fb-note[data-string="' + s + '"][data-fret="' + f + '"]');
  const click = elm => elm.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));

  /* stopped transport: audition click plays + lights the note */
  const n0 = w.__events.length;
  click(hitOf('#guitarBoard', 0, 5));
  check('N: audition click schedules a note', w.__events.length > n0,
    'events=' + w.__events.length);
  check('N: clicked note lit', noteOf('#guitarBoard', 0, 5).classList.contains('lit'));

  /* highlight auto-clears after ~220ms (scheduleNoteClear — real-time timer,
     so use wait(), not pump() which only advances the audio clock) */
  await wait(300);
  check('N: highlight auto-cleared', !noteOf('#guitarBoard', 0, 5).classList.contains('lit'));

  /* quick second click hands the highlight over (previous .lit removed) */
  click(hitOf('#guitarBoard', 0, 5));
  click(hitOf('#guitarBoard', 2, 0));
  check('N: second click moves highlight',
    noteOf('#guitarBoard', 2, 0).classList.contains('lit') &&
    !noteOf('#guitarBoard', 0, 5).classList.contains('lit'));
  await pump(w, 0.4);

  /* bass board: show it, then click a note */
  d.getElementById('bassBoardBtn').click();
  await pump(w, 0.1);
  const n1 = w.__events.length;
  click(hitOf('#bassBoard', 0, 3));
  check('N: bass board click schedules a note', w.__events.length > n1,
    'events=' + w.__events.length);
  check('N: bass note lit', noteOf('#bassBoard', 0, 3).classList.contains('lit'));
  await wait(300);
  check('N: bass highlight auto-cleared', !noteOf('#bassBoard', 0, 3).classList.contains('lit'));

  /* audition while the transport plays: still works, transport unaffected */
  d.getElementById('playBtn').click();
  await pump(w, 0.3);
  const n2 = w.__events.length;
  click(hitOf('#guitarBoard', 1, 2));
  check('N: audition works while playing', w.__events.length > n2 && tr().running,
    'events=' + w.__events.length);
  await pump(w, 0.3);
  check('N: no errors across audition clicks', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* O — Cross-tab clamp sync + arpeggio-tab pattern editing                     */
/* Regression: the three neck-focus clamp boxes (scales/arpeggios/cycle) share */
/* state.minFret/maxFret/hideOutside, but presets/sliders/checkboxes used to   */
/* update only their own box — the hidden tabs kept stale sliders and a drag   */
/* there silently overwrote the real state. Fix: clampUI registry +            */
/* syncClampUI() on every writer. Also covers the arpeggio tab's customBtn2    */
/* edit flow, which no suite had ever clicked.                                 */
/* -------------------------------------------------------------------------- */
async function partO() {
  console.log('\n=== (O) Cross-tab clamp sync + arpeggio pattern editing ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();
  const slidersOf = cid => d.querySelectorAll('#' + cid + ' .clamp-row input[type="range"]');
  const checkSync = (cid, label) => {
    const sl = slidersOf(cid);
    check('O: ' + label + ' sliders match state',
      +sl[0].value === st().minFret && +sl[1].value === st().maxFret,
      cid + ' min=' + sl[0].value + ' max=' + sl[1].value +
      ' state=' + st().minFret + '/' + st().maxFret);
  };

  /* scales tab: apply 'Pos 1' preset (5-8) — the other two boxes must follow */
  const preset = txt => Array.prototype.find.call(
    d.querySelectorAll('#clampControls .preset-row button'), b => b.textContent === txt);
  preset('Pos 1').click();
  check('O: preset applied to state', st().minFret === 5 && st().maxFret === 8);
  checkSync('clampControls', 'scales');
  checkSync('clampControls2', 'arpeggios (stale before fix)');
  checkSync('clampControls3', 'cycle (stale before fix)');

  /* arpeggios tab: drag min slider to 7 — scales box follows */
  d.querySelector('[data-tab="arpeggios"]').click();
  const min2 = slidersOf('clampControls2')[0];
  min2.value = '7';
  min2.dispatchEvent(new w.Event('input', { bubbles: true }));
  check('O: arpeggio slider edit applied', st().minFret === 7);
  checkSync('clampControls', 'scales follows arpeggio edit');

  /* hideOutside checkbox syncs across all boxes */
  const hide1 = d.querySelector('#clampControls label.check input');
  hide1.checked = true;
  hide1.dispatchEvent(new w.Event('change', { bubbles: true }));
  check('O: hideOutside applied', st().hideOutside === true);
  check('O: hideOutside synced to other tabs',
    d.querySelector('#clampControls2 label.check input').checked === true &&
    d.querySelector('#clampControls3 label.check input').checked === true);

  /* arpeggio-tab custom-pattern editing via customBtn2 (never tested before) */
  d.getElementById('customBtn2').click();
  check('O: arpeggio edit mode on', st().patternEdit === true);
  check('O: shape picker disabled during edit', d.getElementById('shapeSel2').disabled === true);
  d.querySelector('#guitarBoard2 .fb-hit[data-string="1"][data-fret="5"]')
    .dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  check('O: note picked into arpeggio pattern',
    Array.isArray(st().customPatternArps) && st().customPatternArps.length === 1,
    JSON.stringify(st().customPatternArps));
  d.getElementById('customBtn2').click();
  check('O: edit finalized, pattern kept',
    st().patternEdit === false && st().customPatternArps && st().customPatternArps.length === 1);
  check('O: picker stays disabled while pattern active',
    d.getElementById('shapeSel2').disabled === true);
  d.getElementById('customClearBtn2').click();
  check('O: clear removes arpeggio pattern', st().customPatternArps === null);
  check('O: picker re-enabled after clear', d.getElementById('shapeSel2').disabled === false);
  check('O: scales pattern untouched (per-tab storage)', st().customPatternScales === null);

  check('O: no errors across clamp/pattern ops', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* P — Live cycle banner repaint on order change                               */
/* updateCycleBannerLive memoizes on (loopIdx, idx); the cycleOrderSel handler */
/* used to change the order mapping without touching the memo, so NOW/UP NEXT  */
/* kept showing the OLD order's chord until the next chord boundary. Fix:      */
/* handlers invalidate the memo + repaint. Oracle: at chord idx 1, asc shows   */
/* deg 1 while circle-of-4ths shows deg 3 — a mid-play asc->circle switch must */
/* repaint to deg 3 immediately (stale = still deg 1).                         */
/* -------------------------------------------------------------------------- */
async function partP() {
  console.log('\n=== (P) Live cycle banner: order change mid-play ===');
  const { w, d, errors } = await boot(null);
  const nowTxt = () => d.querySelector('#nowChord .banner-chord').textContent;
  const nextTxt = () => d.querySelector('#nextChord .banner-chord').textContent;
  const chips = () => Array.prototype.map.call(
    d.querySelectorAll('#progressionStrip .prog-chip'), c => c.firstChild.textContent);

  d.querySelector('[data-tab="cycle"]').click();
  await wait(60);
  setSel(w, d, 'cycleBarsSel', '1');    /* explicit: chordSpan = 4 beats */
  d.getElementById('playBtn').click();
  await pump(w, 2.9);                   /* 100 bpm -> beat ~4.8: chord idx 1 */

  const ascChips = chips();
  check('P: banner tracks playback (2nd chord under asc)',
    nowTxt() === ascChips[1], 'now=' + nowTxt() + ' chips[1]=' + ascChips[1]);
  check('P: beat progress bar advancing',
    parseFloat(d.getElementById('beatProgress').style.width) > 0);

  /* asc -> circle mid-play: NOW must repaint immediately (idx 1 maps to the
   * 4th degree under circle-of-4ths); UP NEXT to the 7th degree */
  setSel(w, d, 'cycleOrderSel', 'circle');
  await wait(150);
  check('P: order change repaints NOW immediately', nowTxt() === ascChips[3],
    'now=' + nowTxt() + ' expected=' + ascChips[3] +
    ' (stale would be ' + ascChips[1] + ')');
  check('P: UP NEXT follows the new order', nextTxt() === ascChips[6],
    'next=' + nextTxt() + ' expected=' + ascChips[6]);

  /* bars 1 -> 4 mid-play: chordSpan 4 -> 16 beats drops idx to 0 at beat ~5 */
  setSel(w, d, 'cycleBarsSel', '4');
  await wait(150);
  check('P: bars change keeps banner valid', nowTxt() === chips()[0],
    'now=' + nowTxt() + ' chip0=' + chips()[0]);

  d.getElementById('playBtn').click();
  check('P: no errors across cycle banner ops', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* Q — Display surfaces: fretboard legends, info strips, footer, swing wrap    */
/* The cycle-banner bug (Part P) showed display surfaces can be missed by      */
/* refresh chains, so pin: legends/infos alive at boot, repaint on key/arp     */
/* changes, render on tab switch for all three tabs, footer version populated, */
/* swing-wrap visibility following the feel toggle.                            */
/* -------------------------------------------------------------------------- */
async function partQ() {
  console.log('\n=== (Q) Display surfaces: legends, info strips, footer, swing ===');
  const { w, d, errors } = await boot(null);
  const txt = id => (d.getElementById(id) || { textContent: '' }).textContent;

  /* scales tab: legend + info strip alive at boot */
  check('Q: scales legend rendered at boot',
    d.querySelectorAll('#fbLegend .fb-legend-chip').length > 0);
  check('Q: scales info strip rendered at boot', txt('infoStrip').indexOf('Scale') !== -1,
    txt('infoStrip').slice(0, 40));

  /* key change repaints the strip with the new key; legend stays valid */
  setSel(w, d, 'keySel', 'G');
  check('Q: info strip follows key change', txt('infoStrip').indexOf('G ') !== -1,
    txt('infoStrip').slice(0, 40));
  check('Q: legend survives key change',
    d.querySelectorAll('#fbLegend .fb-legend-chip').length > 0);

  /* arpeggios tab: its own legend + strip render on switch */
  d.querySelector('[data-tab="arpeggios"]').click();
  await wait(40);
  check('Q: arpeggio legend rendered on tab switch',
    d.querySelectorAll('#fbLegend2 .fb-legend-chip').length > 0);
  check('Q: arpeggio info strip shows chord', txt('infoStrip2').indexOf('Chord') !== -1,
    txt('infoStrip2').slice(0, 40));

  /* changing the arpeggio repaints the strip */
  setSel(w, d, 'arpSel', 'maj');
  const arpBefore = txt('infoStrip2');
  setSel(w, d, 'arpSel', 'min');
  check('Q: arp change repaints info strip', txt('infoStrip2') !== arpBefore,
    'before=' + arpBefore.slice(0, 30) + ' after=' + txt('infoStrip2').slice(0, 30));

  /* cycle tab: legend + strip render on switch */
  d.querySelector('[data-tab="cycle"]').click();
  await wait(40);
  check('Q: cycle legend rendered on tab switch',
    d.querySelectorAll('#fbLegend3 .fb-legend-chip').length > 0);
  check('Q: cycle info strip rendered', txt('infoStrip3').length > 0,
    txt('infoStrip3').slice(0, 40));

  /* footer version shows a real version string */
  check('Q: footer version populated', /\d/.test(txt('footerVersion')), txt('footerVersion'));

  /* swing wrap visibility follows the feel toggle (default swing=false) */
  d.querySelector('[data-tab="scales"]').click();
  await wait(40);
  const wrap = d.getElementById('swingWrap');
  check('Q: swing wrap hidden by default', wrap.classList.contains('hidden') === true);
  d.getElementById('feelBtn').click();
  check('Q: swing wrap shown after feel toggle',
    wrap.classList.contains('hidden') === false);
  d.getElementById('feelBtn').click();
  check('Q: swing wrap hidden again after second toggle',
    wrap.classList.contains('hidden') === true);

  check('Q: no errors across display ops', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* R — belowRoot positive effect on the scales loop                            */
/* Part E proved belowRoot must NOT touch arpeggios; nothing proved it DOES    */
/* change the scales output. scaleShapes() takes the flag, so the loop (and    */
/* the fretboard) must differ when it is on, and toggling it back off must     */
/* restore the exact original event list (round-trip identity).                */
/* -------------------------------------------------------------------------- */
async function partR() {
  console.log('\n=== (R) belowRoot changes the scales loop ===');
  const { w, d, errors } = await boot(null);
  const tr = () => w.SA.Audio.transport;
  const loopJson = () => JSON.stringify(
    tr().getEvents(0).filter(e => e.chan === 'guitar').map(e => [e.step, e.midi]));

  d.getElementById('playBtn').click();
  await pump(w, 0.2);
  const base = loopJson();
  check('R: baseline loop exists', base !== '[]' && base.length > 4, 'len=' + base.length);

  setCb(w, d, 'belowRootCb', true);
  await wait(60);
  const withBelow = loopJson();
  check('R: belowRoot changes the scales loop', withBelow !== base,
    'base len=' + base.length + ' withRoot len=' + withBelow.length);
  check('R: loop still playing after toggle', tr().running === true);
  check('R: board re-rendered with new notes',
    d.querySelectorAll('#guitarBoard .fb-note').length > 0);

  setCb(w, d, 'belowRootCb', false);
  await wait(60);
  check('R: toggling back restores the exact loop', loopJson() === base,
    'len=' + loopJson().length + ' base len=' + base.length);

  d.getElementById('playBtn').click();
  check('R: no errors across belowRoot ops', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* S — hideOutside rendering effect                                            */
/* render_audio_consistency only pins hideOutside=false; the hide-outside-the- */
/* window rendering was never verified. Board semantics (fretboard.js):        */
/* non-scale-tone notes are ALWAYS hidden; out-of-window scale tones get 'dim' */
/* (visible) when hideOutside=false and display='none' when true. Oracle is    */
/* differential: with it on, only in-window notes are visible, everything       */
/* visible was also visible with it off, the removed set is exactly the        */
/* out-of-window dimmed tones, and toggling back restores the snapshot.        */
/* -------------------------------------------------------------------------- */
async function partS() {
  console.log('\n=== (S) hideOutside rendering ===');
  const { w, d, errors } = await boot(null);
  const st = () => w.SA.App.getState();

  const preset = txt => Array.prototype.find.call(
    d.querySelectorAll('#clampControls .preset-row button'), b => b.textContent === txt);
  preset('Pos 1').click();
  await wait(40);
  check('S: window 5-8 applied', st().minFret === 5 && st().maxFret === 8);

  const snap = () => Array.prototype.map.call(
    d.querySelectorAll('#guitarBoard .fb-note'), g => ({
      s: +g.getAttribute('data-string'),
      fret: +g.getAttribute('data-fret'),
      shown: g.getAttribute('display') !== 'none',
      dim: g.classList.contains('dim')
    }));
  const inWin = n => n.fret >= 5 && n.fret <= 8;
  const key = n => n.s + ':' + n.fret;

  const off = snap();
  const shownOff = off.filter(n => n.shown);
  check('S: board renders notes', off.length > 0, 'n=' + off.length);
  check('S: hideOutside off shows out-of-window scale tones (dimmed)',
    shownOff.some(n => !inWin(n) && n.dim),
    'shown=' + shownOff.length +
    ' dimShown=' + shownOff.filter(n => !inWin(n) && n.dim).length);

  const hideCb = d.querySelector('#clampControls label.check input');
  hideCb.checked = true;
  hideCb.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(40);
  const on = snap();
  const shownOn = on.filter(n => n.shown);
  check('S: hideOutside on hides every out-of-window note',
    shownOn.every(inWin), 'leaked=' + shownOn.filter(n => !inWin(n)).length);
  check('S: something stays visible with hideOutside on',
    shownOn.length > 0, 'shown=' + shownOn.length);
  const offKeys = shownOff.map(key);
  check('S: nothing new appears when hiding',
    shownOn.every(n => offKeys.indexOf(key(n)) >= 0));
  const removed = shownOff.filter(n => shownOn.map(key).indexOf(key(n)) < 0);
  check('S: removed set is exactly the out-of-window tones',
    removed.length > 0 && removed.every(n => !inWin(n) && n.dim),
    'removed=' + removed.length);

  hideCb.checked = false;
  hideCb.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(40);
  check('S: toggling back restores the exact snapshot',
    JSON.stringify(snap()) === JSON.stringify(off));

  check('S: no errors across hideOutside ops', errors.length === 0,
    errors.slice(0, 2).join(' | '));
  w.close();
}

/* -------------------------------------------------------------------------- */
/* T — Diatonic Cycle defects: banner UP NEXT, cycle parent-harmony leak,
 *     per-chord bass follow. (v1.5.13)
 * T1  Stopped + settings changes: UP NEXT must show the FOLLOWING chord
 *     (chips[1]), never a duplicate of NOW (chips[0]). The static banner
 *     used to call setCycleBanner(chords, chords, idx, idx); the live path
 *     only masked it while playing.
 * T2  The cycle tab must light the cycle's PARENT harmony on #guitarBoard3,
 *     not the Scales-tab scaleId: with scaleId='ionian' + cycleHarmony=
 *     'harmonicMinor' the visible pcs are harmonic minor [0,2,3,5,7,8,11],
 *     NOT ionian [0,2,4,5,7,9,11].
 * T3  Differential oracle: with bass 'follow' on, every bar's bass pitch
 *     classes must be THAT bar's own chord tones — catches Dm7 painted with
 *     chord 0's arpeggio (Dmaj7-style F#/C# instead of F/C).
 * -------------------------------------------------------------------------- */
async function partT() {
  console.log('\n=== (T) Cycle: banner UP NEXT, parent-harmony leak, per-chord follow ===');

  /* --- T1: UP NEXT is the FOLLOWING chord — stopped and after changes --- */
  {
    const { w, d, errors } = await boot(null);
    const st = () => w.SA.App.getState();
    const nowTxt = () => d.querySelector('#nowChord .banner-chord').textContent;
    const nextTxt = () => d.querySelector('#nextChord .banner-chord').textContent;
    const chips = () => Array.prototype.map.call(
      d.querySelectorAll('#progressionStrip .prog-chip'), c => c.firstChild.textContent);

    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);
    check('T1: stopped — NOW is chord 0', nowTxt() === chips()[0],
      'now=' + nowTxt() + ' chips[0]=' + chips()[0]);
    check('T1: stopped — UP NEXT is chord 1, not a NOW duplicate',
      nextTxt() === chips()[1] && nextTxt() !== nowTxt(),
      'next=' + nextTxt() + ' chips[1]=' + chips()[1]);
    check('T1: C major 7ths concrete names (Cmaj7 / Dm7)',
      nowTxt() === 'Cmaj7' && nextTxt() === 'Dm7',
      'now=' + nowTxt() + ' next=' + nextTxt());

    setSel(w, d, 'cycleHarmonySel', 'minor');
    await wait(60);
    check('T1: after harmony change — UP NEXT follows NOW',
      nextTxt() === chips()[1] && nextTxt() !== nowTxt(),
      'next=' + nextTxt() + ' chips[1]=' + chips()[1]);

    setSel(w, d, 'cycleOrderSel', 'circle');
    await wait(60);
    check('T1: after order change — UP NEXT follows NOW',
      nextTxt() === chips()[1] && nextTxt() !== nowTxt(),
      'next=' + nextTxt() + ' chips[1]=' + chips()[1]);

    setSel(w, d, 'keySel', 'G');
    await wait(60);
    check('T1: after key change — UP NEXT follows NOW',
      st().key === 'G' && nextTxt() === chips()[1] && nextTxt() !== nowTxt(),
      'key=' + st().key + ' next=' + nextTxt() + ' chips[1]=' + chips()[1]);

    check('T1: no errors across banner ops', errors.length === 0,
      errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* --- T2: cycle board shows the cycle's PARENT harmony, not the scaleId --- */
  {
    /* v1.5.22: settings are no longer restored from storage — configure via
     * the real UI (tab click + selectors) instead. */
    const { w, d, errors } = await boot(null);
    const st = () => w.SA.App.getState();
    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);
    setSel(w, d, 'scaleSel', 'ionian');
    await wait(40);
    setSel(w, d, 'cycleHarmonySel', 'harmonicMinor');
    await wait(60);
    check('T2: configured onto the cycle tab', st().tab === 'cycle', 'tab=' + st().tab);
    check('T2: Scales-tab scaleId stays ionian while cycle is harmonicMinor',
      st().scaleId === 'ionian' && st().cycleHarmony === 'harmonicMinor',
      'scaleId=' + st().scaleId + ' harmony=' + st().cycleHarmony);

    const midis = w.SA.Theory.TUNINGS[st().tuning].midis;
    const visPcs = {};
    Array.prototype.forEach.call(d.querySelectorAll('#guitarBoard3 .fb-note'), g => {
      if (g.getAttribute('display') === 'none') return;
      const s = +g.getAttribute('data-string'), f = +g.getAttribute('data-fret');
      visPcs[((midis[s] + f) % 12 + 12) % 12] = true;
    });
    const vis = Object.keys(visPcs).map(Number).sort((a, b) => a - b);
    check('T2: #guitarBoard3 visible pcs = harmonic minor (cycle parent), not ionian (scaleId)',
      JSON.stringify(vis) === JSON.stringify([0, 2, 3, 5, 7, 8, 11]),
      'vis=[' + vis + ']');
    check('T2: ionian-only pcs (E=4, A=9) are NOT visible',
      !visPcs[4] && !visPcs[9], 'vis=[' + vis + ']');
    check('T2: harmonic-minor-only pcs (Eb=3, Ab=8) ARE visible',
      !!visPcs[3] && !!visPcs[8], 'vis=[' + vis + ']');

    check('T2: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* --- T3: differential oracle — follow bass outlines each bar's own chord --- */
  {
    const { w, d, errors } = await boot(null);
    const st = () => w.SA.App.getState();
    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);
    setCb(w, d, 'bassCb', true);
    setSel(w, d, 'bassPatternSel', 'follow');
    check('T3: bass on + follow pattern',
      st().bassOn === true && st().bassPattern === 'follow');

    /* startPlayback wires transport.getEvents = buildLoopEvents; call it
     * directly for loop 0 (deterministic, no pumping needed) then stop. */
    d.getElementById('playBtn').click();
    const evs = w.SA.Audio.transport.getEvents(0) || [];
    d.getElementById('playBtn').click();

    const chords = w.SA.Theory.diatonicChords('C', 'major', '7ths'); /* asc, loop 0 */
    check('T3: seven C major 7ths', chords.length === 7, chords.length);
    const stepsPerBar = 4 * st().subdivision;
    const bassEvs = evs.filter(e => e.chan === 'bass');
    check('T3: bass events present', bassEvs.length > 0, bassEvs.length);

    const barPcs = i => {
      const pcs = {};
      bassEvs.forEach(e => {
        if (Math.floor(e.step / stepsPerBar) === i) pcs[((e.midi % 12) + 12) % 12] = true;
      });
      return pcs;
    };
    let badBar = -1, badPc = null;
    for (let i = 0; i < chords.length; i++) {
      const expected = {};
      chords[i].semis.forEach(s => { expected[(chords[i].rootPc + s) % 12] = true; });
      const pcs = barPcs(i);
      if (!Object.keys(pcs).length) { badBar = i; badPc = 'silent'; break; }
      Object.keys(pcs).forEach(pc => {
        if (badBar < 0 && !expected[+pc]) { badBar = i; badPc = +pc; }
      });
    }
    check('T3: every bar\'s bass pcs are that bar\'s own chord tones (Dm7 stays Dm7)',
      badBar < 0,
      badBar < 0 ? '' : 'bar ' + badBar + ' (' + chords[badBar].name +
        ') plays pc ' + badPc + ' outside its tones');
    /* The old bug smeared chord 0's arpeggio (Cmaj7: C E G B) over every
     * bar: bar 1 (Dm7) would play F#/C# instead of F/C. Pin that directly. */
    const dm7 = barPcs(1);
    check('T3: bar 1 (Dm7) has F(5) and C(0), not E#(6)/B#(1)',
      !!dm7[5] && !!dm7[0] && !dm7[6] && !dm7[1],
      'pcs=' + Object.keys(dm7).join(','));

    check('T3: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* --- T4: static banner random-order look-ahead, mid-play ---
   * On the last chord of a random-order loop a STATIC repaint (tab switch)
   * must predict the FIRST chord of the NEXT loop's shuffle — and that
   * prediction must match what the sequencer actually plays when the loop
   * wraps (differential oracle: banner prediction vs. loop-1 reality; both
   * paths share cycleOrderCache). The random branch is only reachable while
   * playing on chord 6, so T1-T3 never touch it. */
  {
    const { w, d, errors } = await boot(null);
    const st = () => w.SA.App.getState();
    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);
    setSel(w, d, 'cycleOrderSel', 'random');
    check('T4: cycle order = random', st().cycleOrder === 'random');

    /* deterministic shuffle so the scenario is reproducible */
    let seed = 987654321;
    w.Math.random = function () {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };

    w.SA.App.setBpm(200); /* 28-beat loop (7 chords x 1 bar) = 8.4 s virtual */
    d.getElementById('playBtn').click();
    await wait(80);
    await pump(w, 7.5); /* ~beat 25 of loop 0 -> last chord (idx 6) */

    const nowTxt = () => d.querySelector('#nowChord .banner-chord').textContent;
    const nextTxt = () => d.querySelector('#nextChord .banner-chord').textContent;
    const t0 = w.SA.Audio.transport;
    check('T4: mid-play on loop 0, last chord',
      t0.running && t0._loopIndex === 0 &&
      Math.floor((7.5 - 0.06) / (60 / t0.bpm) / 4) === 6,
      'loopIdx=' + t0._loopIndex);
    const nowBefore = nowTxt();
    const nextPredicted = nextTxt();
    check('T4: live banner already looks ahead (UP NEXT != NOW)',
      nextPredicted !== nowBefore,
      'now=' + nowBefore + ' next=' + nextPredicted);

    /* static repaint mid-play: switch tabs away and back */
    d.querySelector('[data-tab="scales"]').click();
    await wait(40);
    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);
    check('T4: static repaint keeps UP NEXT != NOW',
      nextTxt() !== nowTxt(), 'now=' + nowTxt() + ' next=' + nextTxt());
    check('T4: static repaint predicts the same chord as the live banner',
      nextTxt() === nextPredicted && nowTxt() === nowBefore,
      'static now=' + nowTxt() + ' next=' + nextTxt());

    /* let the loop wrap: loop 1 chord 0 becomes NOW */
    await pump(w, 1.6);
    await wait(150);
    check('T4: prediction matched reality — loop 1 NOW === predicted UP NEXT',
      nowTxt() === nextPredicted,
      'predicted=' + nextPredicted + ' actual=' + nowTxt());
    check('T4: playback advanced into loop 1',
      w.SA.Audio.transport._loopIndex >= 1,
      'loopIdx=' + w.SA.Audio.transport._loopIndex);

    d.getElementById('playBtn').click();
    check('T4: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }
}

/* -------------------------------------------------------------------------- */
/*  (U) theory fixes: VII chords, spelling pass-through, board/strip alignment  */
/* -------------------------------------------------------------------------- */
/*  U1 — DIATONIC 7th table fixes + the mode argument (pure functions):
 *       minor VII = dom7 [0,4,7,10] (G7 in A minor, not Gmaj7),
 *       harmonicMinor VII = dim7 [0,3,6,9] (G♯dim7, not G♯m7♭5),
 *       diatonicChords(key, parent, depth, mode) respells (Db major +
 *       'sharp' → the C♯ major family), default mode unchanged.
 *  U2 — differential: visible fretboard dot labels MUST equal the names in
 *       T.scaleNotes(...) AND the Info Strip Notes row, across C Aeolian,
 *       G Aeolian, C Dorian, C Harmonic Minor, E♭ Phrygian. Before the
 *       pcNameMap overlay the board showed major-key chromatic spellings
 *       (C aeolian → D♯/G♯/A♯) while the strip read E♭/A♭/B♭.
 *  U3 — intervalCategory('bb7') === 'seventh' and the dim7 arpeggio's
 *       diminished-7th dots render #3498db (not #5d6d7e 'passing').
 *  U4 — the cycle tab honours state.spelling end-to-end (chips + Progression
 *       row), and the cycle board overlays the CYCLE parent scale, never the
 *       Scales-tab scaleId. */
async function partU() {
  console.log('\n=== (U) diatonic VII chords, spelling pass-through, label alignment ===');

  /* ---- U1: pure theory layer ---- */
  {
    const { w, errors } = await boot(null);
    const T = w.SA.Theory;
    const F = w.SA.Fretboard;

    const am = T.diatonicChords('A', 'minor', '7ths');
    check('U1: natural minor VII is dom7 G7 [0,4,7,10]',
      am[6].sym === 'dom7' && am[6].name === 'G7' && am[6].roman === 'VII' &&
      JSON.stringify(am[6].semis) === JSON.stringify([0, 4, 7, 10]),
      am[6].sym + ' ' + am[6].name + ' ' + JSON.stringify(am[6].semis));

    const ah = T.diatonicChords('A', 'harmonicMinor', '7ths');
    check('U1: harmonic minor VII is dim7 G♯dim7 vii° [0,3,6,9]',
      ah[6].sym === 'dim7' && ah[6].name === 'G♯dim7' && ah[6].roman === 'vii°' &&
      JSON.stringify(ah[6].semis) === JSON.stringify([0, 3, 6, 9]),
      ah[6].sym + ' ' + ah[6].name + ' ' + ah[6].roman + ' ' + JSON.stringify(ah[6].semis));

    /* mode argument: Db major + 'sharp' must spell as C♯ major */
    const dbs = T.diatonicChords('Db', 'major', '7ths', 'sharp');
    check('U1: diatonicChords mode=sharp respells Db major as C♯ major',
      dbs.map(c => c.name).join(',') ===
      'C♯maj7,D♯m7,E♯m7,F♯maj7,G♯7,A♯m7,B♯m7♭5',
      dbs.map(c => c.name).join(','));
    /* default mode is unchanged (back-compat) */
    const dba = T.diatonicChords('Db', 'major', '7ths');
    check('U1: default mode still spells Db as D♭',
      dba.map(c => c.name).join(',') ===
      'D♭maj7,E♭m7,Fm7,G♭maj7,A♭7,B♭m7,Cm7♭5',
      dba.map(c => c.name).join(','));
    /* triads honour the mode too */
    const dbt = T.diatonicChords('Db', 'major', 'triads', 'sharp');
    check('U1: triads honour mode (C♯ major triad family)',
      dbt.map(c => c.name).join(',') === 'C♯,D♯m,E♯m,F♯,G♯,A♯m,B♯°',
      dbt.map(c => c.name).join(','));

    /* intervalCategory: double accidentals + Unicode accidentals */
    check('U1: intervalCategory(bb7) === seventh',
      F.intervalCategory('bb7') === 'seventh', F.intervalCategory('bb7'));
    check('U1: intervalCategory(♭7) === seventh',
      F.intervalCategory('♭7') === 'seventh', F.intervalCategory('♭7'));
    check('U1: intervalCategory no regressions',
      F.intervalCategory('R') === 'root' && F.intervalCategory('3') === 'third' &&
      F.intervalCategory('b3') === 'third' && F.intervalCategory('♭3') === 'third' &&
      F.intervalCategory('5') === 'fifth' && F.intervalCategory('#5') === 'fifth' &&
      F.intervalCategory('b7') === 'seventh' && F.intervalCategory('9') === 'second' &&
      F.intervalCategory('11') === 'fourth' && F.intervalCategory('') === 'passing',
      'R/3/b3/♭3/5/#5/b7/9/11 unchanged');

    check('U1: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- U2: differential — board labels == scaleNotes == Info Strip ---- */
  {
    const cases = [
      { key: 'C', scaleId: 'aeolian' },
      { key: 'G', scaleId: 'aeolian' },
      { key: 'C', scaleId: 'dorian' },
      { key: 'C', scaleId: 'harmonic' },
      { key: 'Eb', scaleId: 'phrygian' }
    ];
    const { w, d, errors } = await boot(null);
    const T = w.SA.Theory;
    for (const cse of cases) {
      setSel(w, d, 'keySel', cse.key);
      setSel(w, d, 'scaleSel', cse.scaleId);
      await wait(60);
      const tag = cse.key + ' ' + cse.scaleId;
      const want = {};
      T.scaleNotes(cse.key, cse.scaleId, 'auto').forEach(n => { want[n.name] = true; });
      const wantKeys = Object.keys(want).sort().join(',');

      /* visible fretboard dot labels */
      const seen = {};
      d.querySelectorAll('#guitarBoard .fb-note').forEach(g => {
        if (g.getAttribute('display') === 'none') return;
        const t = g.querySelector('.fb-notelabel').textContent;
        if (t) seen[t] = true;
      });
      const seenKeys = Object.keys(seen).sort().join(',');
      check('U2: ' + tag + ' board labels == scaleNotes',
        seenKeys === wantKeys,
        'board=[' + seenKeys + '] scaleNotes=[' + wantKeys + ']');

      /* Info Strip Notes row */
      let stripVal = null;
      d.querySelectorAll('#infoStrip .info-row').forEach(row => {
        if (row.querySelector('.info-label').textContent === 'Notes') {
          stripVal = row.querySelector('.info-value').textContent.trim();
        }
      });
      const stripKeys = stripVal === null ? null : stripVal.split(/\s+/).sort().join(',');
      check('U2: ' + tag + ' Info Strip Notes == scaleNotes',
        stripKeys === wantKeys,
        'strip=[' + stripKeys + '] scaleNotes=[' + wantKeys + ']');
    }
    check('U2: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- U3: dim7 arpeggio dots — bb7 must be seventh-blue, not passing ---- */
  {
    const { w, d, errors } = await boot(null);
    d.querySelector('[data-tab="arpeggios"]').click();
    await wait(60);
    setSel(w, d, 'arpSel', 'dim7');
    await wait(60);
    const st = w.SA.App.getState();
    const midis = w.SA.Theory.TUNINGS[st.tuning].midis;
    /* boot key is C → dim7 root pc 0; tones R(0) b3(3) b5(6) bb7(9) */
    const fillAt = {};
    d.querySelectorAll('#guitarBoard2 .fb-note').forEach(g => {
      if (g.getAttribute('display') === 'none') return;
      const pc = (midis[+g.getAttribute('data-string')] + +g.getAttribute('data-fret')) % 12;
      fillAt[pc] = g.querySelector('.fb-dot').getAttribute('fill');
    });
    check('U3: dim7 bb7 dot is seventh blue #3498db',
      fillAt[9] === '#3498db', 'pc9 fill=' + fillAt[9]);
    check('U3: dim7 has no passing-coloured (#5d6d7e) dots',
      Object.keys(fillAt).every(pc => fillAt[pc] !== '#5d6d7e'),
      JSON.stringify(fillAt));
    check('U3: dim7 other tones unchanged (root/third/fifth)',
      fillAt[0] === '#ff6b35' && fillAt[3] === '#2ecc71' && fillAt[6] === '#9b59b6',
      JSON.stringify(fillAt));
    check('U3: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- U4: cycle tab — spelling pass-through + parent-scale overlay ---- */
  {
    const { w, d, errors } = await boot(null);
    const T = w.SA.Theory;
    const chipNames = () => Array.prototype.map.call(
      d.querySelectorAll('#progressionStrip .prog-chip'),
      c => {
        const clone = c.cloneNode(true);
        const r = clone.querySelector('.prog-roman');
        if (r) r.remove();
        return clone.textContent;
      });
    const progressionRow = () => {
      let v = null;
      d.querySelectorAll('#infoStrip3 .info-row').forEach(row => {
        if (row.querySelector('.info-label').textContent === 'Progression') {
          v = row.querySelector('.info-value').textContent;
        }
      });
      return v;
    };

    /* Scales tab set to C LYDIAN first: the cycle board must NOT inherit it */
    setSel(w, d, 'scaleSel', 'lydian');
    await wait(40);
    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);

    /* cycle harmony = Natural Minor → board overlay = A aeolian in C */
    setSel(w, d, 'cycleHarmonySel', 'minor');
    await wait(60);
    const wantMinor = {};
    T.scaleNotes('C', 'aeolian', 'auto').forEach(n => { wantMinor[n.name] = true; });
    const wantMinorKeys = Object.keys(wantMinor).sort().join(',');
    const seenMinor = {};
    d.querySelectorAll('#guitarBoard3 .fb-note').forEach(g => {
      if (g.getAttribute('display') === 'none') return;
      const t = g.querySelector('.fb-notelabel').textContent;
      if (t) seenMinor[t] = true;
    });
    check('U4: cycle board overlays the CYCLE parent scale (aeolian), not the Scales-tab lydian',
      Object.keys(seenMinor).sort().join(',') === wantMinorKeys,
      'board=[' + Object.keys(seenMinor).sort().join(',') + '] want=[' + wantMinorKeys + ']');
    check('U4: cycle chips show natural-minor VII = B♭7 dom7 (not maj7)',
      chipNames().indexOf('B♭7') !== -1 && chipNames().indexOf('B♭maj7') === -1,
      chipNames().join(','));

    /* spelling = sharp + key Db + harmony major → C♯ major family end-to-end */
    setSel(w, d, 'keySel', 'Db');
    await wait(40);
    setSel(w, d, 'spellSel', 'sharp');
    await wait(40);
    setSel(w, d, 'cycleHarmonySel', 'major');
    await wait(60);
    const wantSharp = 'C♯maj7,D♯m7,E♯m7,F♯maj7,G♯7,A♯m7,B♯m7♭5';
    check('U4: cycle honours state.spelling (Db+sharp → C♯ major chips)',
      chipNames().slice().sort().join(',') === wantSharp.split(',').sort().join(','),
      chipNames().join(','));
    const prog = progressionRow();
    check('U4: cycle Progression row honours state.spelling too',
      prog && prog.indexOf('C♯maj7') !== -1 && prog.indexOf('D♭maj7') === -1,
      prog);

    check('U4: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }
}

/* ============================================================================
 * Part V — v1.5.17 fixes: focusRect off-by-one-fret shift, tuning-accurate
 * open-string labels, custom-pattern MIDI recomputed from the active tuning.
 *
 * V1  focus-zone geometry oracle. Hardcoded cell geometry (guitar board:
 *     labelW 34, cellW 46, 22 frets): fret f>=1 spans
 *     [labelW+(f-1)*cellW, labelW+f*cellW] with its dot centred at
 *     labelW+(f-0.5)*cellW; the open dot sits at labelW-14. For every preset
 *     window (0-4, 5-8, 7-12, 12-17, 0-22) the focusRect must equal the
 *     hardcoded [x, x+width] below, EVERY in-window dot's cx strictly inside,
 *     every out-of-window dot's cx strictly outside. (Pre-fix fx =
 *     labelW + minFret*cellW lit frets minFret+1..maxFret+1 and left the
 *     minFret dot out — Pos 1 frets 5-8 highlighted frets 6-9.) Also asserts
 *     the neck/viewBox/string widths no longer carry a phantom 23rd cell.
 * V2  open-string labels follow the tuning: switching through standard/
 *     dropd/eb must show TUNINGS[id].stringLabels (hardcoded expectations
 *     too); the bass board always shows E A D G.
 * V3  custom pattern transposes with the tuning: pick (0,0) under E
 *     Standard (MIDI 40), switch to Drop D — the scheduled guitar event
 *     must be MIDI 38, not the stale cached 40.
 * ============================================================================ */
async function partV() {
  /* ---- V1: focusRect geometry oracle across every preset window ---- */
  {
    const { w, d, errors } = await boot(null);
    /* hardcoded ground truth, NOT derived from app code:
     * guitar Board defaults labelW=34, cellW=46, fretCount=22 */
    const LABELW = 34, CELLW = 46;
    const dotCx = f => f === 0 ? LABELW - 14 : LABELW + (f - 0.5) * CELLW;
    const windows = [
      { preset: 'Open',      label: '0-4',   lo: 0,  hi: 4,  x: 6,   right: 218 },
      { preset: 'Pos 1',     label: '5-8',   lo: 5,  hi: 8,  x: 218, right: 402 },
      { preset: 'Mid',       label: '7-12',  lo: 7,  hi: 12, x: 310, right: 586 },
      { preset: 'High',      label: '12-17', lo: 12, hi: 17, x: 540, right: 816 },
      { preset: 'Full Neck', label: '0-22',  lo: 0,  hi: 22, x: 6,   right: 1046 }
    ];
    const presetBtn = name => Array.from(d.querySelectorAll('#clampControls .preset-row button'))
      .find(b => b.textContent === name);
    for (const win of windows) {
      presetBtn(win.preset).click();
      await wait(40);
      const st = () => w.SA.App.getState();
      check('V1: preset ' + win.preset + ' sets the window to ' + win.label,
        st().minFret === win.lo && st().maxFret === win.hi,
        st().minFret + '-' + st().maxFret);
      const fr = d.querySelector('#guitarBoard .fb-svg rect[stroke-dasharray]');
      const fx = parseFloat(fr.getAttribute('x')), fw = parseFloat(fr.getAttribute('width'));
      check('V1: window ' + win.label + ' focusRect x === ' + win.x, fx === win.x, 'fx=' + fx);
      check('V1: window ' + win.label + ' focusRect right edge === ' + win.right,
        fx + fw === win.right, 'right=' + (fx + fw));
      const insideBad = [], outsideBad = [];
      for (let s = 0; s < 6; s++) {
        for (let f = 0; f <= 22; f++) {
          const dot = d.querySelector('#guitarBoard .fb-note[data-string="' + s + '"][data-fret="' + f + '"] .fb-dot');
          const cx = parseFloat(dot.getAttribute('cx'));
          /* sanity: the rendered dot centre matches the documented geometry */
          if (Math.abs(cx - dotCx(f)) > 0.01) { insideBad.push('geom ' + s + ':' + f + ' cx=' + cx); continue; }
          const inWin = f >= win.lo && f <= win.hi;
          const inside = cx > fx && cx < fx + fw;   /* STRICT */
          if (inWin && !inside) insideBad.push(s + ':' + f + ' cx=' + cx);
          if (!inWin && inside) outsideBad.push(s + ':' + f + ' cx=' + cx);
        }
      }
      check('V1: window ' + win.label + ' — all in-window dots strictly inside focusRect',
        insideBad.length === 0, insideBad.slice(0, 3).join(' '));
      check('V1: window ' + win.label + ' — all out-of-window dots strictly outside focusRect',
        outsideBad.length === 0, outsideBad.slice(0, 3).join(' '));
    }
    /* phantom-cell fix: neck/viewBox/strings span exactly fretCount cells */
    const gsvg = d.querySelector('#guitarBoard .fb-svg');
    const gvbw = parseFloat(gsvg.getAttribute('viewBox').split(/\s+/)[2]);
    check('V1: guitar viewBox width === 34 + 22*46 + 10 === 1056 (no phantom 23rd cell)',
      gvbw === 1056, 'viewBox W=' + gvbw);
    const neck = gsvg.querySelector('rect');           /* first rect = neck */
    check('V1: guitar neck width === 22*46 === 1012', parseFloat(neck.getAttribute('width')) === 1012,
      'neck w=' + neck.getAttribute('width'));
    const gstrings = gsvg.querySelectorAll('line');    /* 22 fret lines, then 6 strings */
    const lastGString = gstrings[gstrings.length - 1];
    check('V1: guitar string lines end at the last fret line (1046)',
      parseFloat(lastGString.getAttribute('x2')) === 1046, 'x2=' + lastGString.getAttribute('x2'));
    /* bass board: labelW 34, cellW 50, 20 frets → 34 + 20*50 + 10 = 1044 */
    const bsvg = d.querySelector('#bassBoard .fb-svg');
    const bviewBox = bsvg.getAttribute('viewBox').split(/\s+/).map(Number);
    check('V1: bass viewBox width === 34 + 20*50 + 10 === 1044', bviewBox[2] === 1044, 'W=' + bviewBox[2]);
    check('V1: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- V2: open-string labels follow the active tuning ---- */
  {
    const { w, d, errors } = await boot(null);
    const T = w.SA.Theory;
    const labels = sel => Array.from(d.querySelectorAll(sel + ' .fb-stringlabel')).map(t => t.textContent);
    /* hardcoded ground truth for every tuning */
    const expected = {
      standard: ['E', 'A', 'D', 'G', 'B', 'e'],
      dropd:    ['D', 'A', 'D', 'G', 'B', 'e'],
      eb:       ['E♭', 'A♭', 'D♭', 'G♭', 'B♭', 'e♭'],
      bass:     ['E', 'A', 'D', 'G']
    };
    check('V2: theory TUNINGS carry stringLabels',
      Object.keys(expected).every(id => T.TUNINGS[id].stringLabels &&
        T.TUNINGS[id].stringLabels.join(',') === expected[id].join(',')),
      JSON.stringify(Object.keys(T.TUNINGS).map(id => id + '=' + (T.TUNINGS[id].stringLabels || []).join('/'))));
    check('V2: default board shows E A D G B e', labels('#guitarBoard').join(',') === expected.standard.join(','),
      labels('#guitarBoard').join(','));
    check('V2: bass board shows E A D G', labels('#bassBoard').join(',') === expected.bass.join(','),
      labels('#bassBoard').join(','));
    for (const id of ['dropd', 'eb', 'standard']) {
      setSel(w, d, 'tuneSel', id);
      await wait(60);
      check('V2: ' + id + ' board labels === stringLabels',
        labels('#guitarBoard').join(',') === expected[id].join(','), labels('#guitarBoard').join(','));
      check('V2: ' + id + ' board labels === TUNINGS.stringLabels',
        labels('#guitarBoard').join(',') === (T.TUNINGS[id].stringLabels || []).join(','),
        labels('#guitarBoard').join(','));
    }
    check('V2: bass labels stay E A D G after guitar tuning switches',
      labels('#bassBoard').join(',') === expected.bass.join(','), labels('#bassBoard').join(','));
    check('V2: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- V3: custom pattern MIDI is recomputed from the ACTIVE tuning ---- */
  {
    const { w, d, errors } = await boot(null);
    const T = w.SA.Theory;
    const st = () => w.SA.App.getState();
    const tr = () => w.SA.Audio.transport;
    /* prime the transport so getEvents is wired (same as custom_pattern_test) */
    d.getElementById('playBtn').click();
    await wait(40);
    d.getElementById('playBtn').click();
    await wait(20);
    check('V3: transport.getEvents available after priming', typeof tr().getEvents === 'function');

    /* pick (0,0) — open low string — under E Standard */
    d.getElementById('customBtn').click();
    const hit = d.querySelector('#guitarBoard .fb-hit[data-string="0"][data-fret="0"]');
    hit.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    d.getElementById('customBtn').click();   /* Done */
    await wait(40);
    check('V3: pattern remembers the (0,0) cell',
      st().customPatternScales.length === 1 &&
      st().customPatternScales[0].string === 0 && st().customPatternScales[0].fret === 0,
      JSON.stringify(st().customPatternScales));
    let evs = tr().getEvents(0).filter(e => e.chan === 'guitar');
    check('V3: under E Standard the loop plays MIDI 40 (E2)',
      evs.length === 1 && evs[0].midi === 40, JSON.stringify(evs.map(e => e.midi)));

    /* switch to Drop D — the SAME cell must now sound D2 (38) */
    setSel(w, d, 'tuneSel', 'dropd');
    await wait(60);
    check('V3: tuning switch applied', st().tuning === 'dropd', st().tuning);
    evs = tr().getEvents(0).filter(e => e.chan === 'guitar');
    check('V3: under Drop D the loop plays MIDI 38 (D2), not stale 40',
      evs.length === 1 && evs[0].midi === 38 && evs[0].midi === T.midiForPosition('dropd', 0, 0),
      JSON.stringify(evs.map(e => e.midi)));

    /* switching back restores E2 — the cell is tuning-independent */
    setSel(w, d, 'tuneSel', 'standard');
    await wait(60);
    evs = tr().getEvents(0).filter(e => e.chan === 'guitar');
    check('V3: back under E Standard the loop plays MIDI 40 again',
      evs.length === 1 && evs[0].midi === 40, JSON.stringify(evs.map(e => e.midi)));

    check('V3: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }
}

/* ============================================================================
 * PART W — v1.5.18: strings drone ensemble, Stop↔drone UI sync, metro noise
 * read-offset cap, droneFreqs voicing fallback
 * ============================================================================ */
async function partW() {
  /* ---- W1: 'strings' drone = symmetric -7c/+7c ensemble pair, retuneable ---- */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    setSel(w, d, 'droneToneSel', 'strings');
    await wait(20);
    /* root voicing (default) = one note; enable the drone from the checkbox */
    setCb(w, d, 'droneCb', true);
    await wait(40);
    const oscs = w.__oscs;
    check('W1: strings drone spawns a 2-osc ensemble pair (not 1 flat saw)',
      oscs.length === 2, 'n=' + oscs.length);
    const dets = oscs.map(o => o.detune.value).sort((a, b) => a - b);
    check('W1: detunes are exactly [-7, +7]',
      dets.length === 2 && dets[0] === -7 && dets[1] === 7, JSON.stringify(dets));
    check('W1: mean detune === 0 (not uniformly flat)',
      dets.length === 2 && dets.reduce((a, b) => a + b, 0) / dets.length === 0,
      JSON.stringify(dets));
    const c3 = w.SA.Theory.midiToFreq(48); /* C major root → C3 */
    check('W1: both voices tuned to the C3 root',
      oscs.length === 2 && oscs.every(o => Math.abs(o.frequency.value - c3) < 0.01),
      oscs.map(o => o.frequency.value.toFixed(2)).join(','));
    /* refreshDroneRoot must retune BOTH oscillators cleanly on a key change */
    setSel(w, d, 'keySel', 'G');
    await wait(60);
    const g3 = w.SA.Theory.midiToFreq(48 + 7);
    check('W1: refreshDroneRoot retunes both voices to G (not just one)',
      oscs.every(o => o.frequency.lastTarget !== undefined &&
        Math.abs(o.frequency.lastTarget - g3) < 0.01),
      oscs.map(o => o.frequency.lastTarget).join(','));
    check('W1: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- W2: stopPlayback() syncs drone state + checkbox + storage ---- */
  {
    const { w, d, errors, store } = await boot(null);
    await wait(60);
    setCb(w, d, 'droneCb', true);
    await wait(20);
    check('W2: drone armed + checkbox on before Play',
      w.SA.App.getState().droneOn === true && d.getElementById('droneCb').checked === true,
      'state=' + w.SA.App.getState().droneOn);
    d.getElementById('playBtn').click();
    await wait(80);
    check('W2: transport running with drone on',
      w.SA.Audio.transport.running === true && w.__oscs.length > 0,
      'running=' + w.SA.Audio.transport.running + ' oscs=' + w.__oscs.length);
    d.getElementById('playBtn').click();   /* Stop */
    await wait(80);
    check('W2: Stop clears state.droneOn',
      w.SA.App.getState().droneOn === false, String(w.SA.App.getState().droneOn));
    check('W2: Stop unchecks #droneCb (UI agrees with silent audio)',
      d.getElementById('droneCb').checked === false, String(d.getElementById('droneCb').checked));
    check('W2: Stop writes nothing to localStorage (v1.5.22: no persistence)',
      Object.keys(store).length === 0,
      Object.keys(store).join(','));
    check('W2: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- W3: rim/hat noise read offsets stay within half the 1.0s buffer ----
   * Math.random is pinned to 0.9: with the old `Math.random()` offset the rim
   * click would start at 0.9s of a 1.0s buffer (truncated); the fix caps the
   * offset at 0.45s. Deterministic — no reliance on sampling luck. */
  for (const tone of ['rim', 'hat']) {
    const { w, d, errors } = await boot(null);
    await wait(60);
    /* v1.5.22: configure through the UI, not storage seeds */
    setSel(w, d, 'metroToneSel', tone);
    await wait(40);
    w.Math.random = () => 0.9;
    d.getElementById('playBtn').click();
    await pump(w, 2.0);
    const bufs = w.__events.filter(e => e.kind === 'buf');
    check('W3: ' + tone + ' metronome fired noise ticks',
      bufs.length >= 2, 'bufs=' + bufs.length);
    check('W3: ' + tone + ' noise offsets capped < 0.5 (no buffer truncation)',
      bufs.length > 0 && bufs.every(e => e.offset !== undefined && e.offset < 0.5),
      'offsets=' + bufs.map(e => e.offset).slice(0, 8).join(','));
    check('W3: ' + tone + ' no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- W4: droneFreqs falls back to the root voicing for garbage input ---- */
  {
    const { w, errors } = await boot(null);
    await wait(60);
    const A = w.SA.Audio;
    let threw = null;
    try {
      A.setDrone(true, 0, 'not_a_voicing', 'saw');
    } catch (e) { threw = e; }
    check('W4: setDrone with an unknown voicing does not throw',
      threw === null, threw ? String(threw && threw.message) : '');
    check('W4: fallback spawned the root-voicing drone (1 osc, no error events)',
      w.__oscs.length === 1 && errors.length === 0,
      'oscs=' + w.__oscs.length + ' errors=' + errors.slice(0, 2).join(' | '));
    A.setDrone(false, 0, 'root', 'saw');
    w.close();
  }
}

/* ============================================================================
 * PART X — v1.5.19: scheduler catch-up guard, WebAudio robustness,
 * onStep beatPos units, per-board highlight timers, button-focus shortcuts
 * ============================================================================ */
async function partX() {
  /* ---- X1: catch-up storm guard — a 60s clock jump must NOT schedule the
   * stale backlog (tab sleep / timer throttling). Speed Trainer on
   * (speedEvery 1) makes the old behavior doubly visible: the storm also
   * fired onLoop dozens of times and ramped BPM. */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    /* v1.5.22: configure through the UI, not storage seeds */
    setBpmVal(w, d, 120);
    setCb(w, d, 'speedCb', true);
    setSel(w, d, 'speedEverySel', '1');
    await wait(40);
    d.getElementById('playBtn').click();
    await pump(w, 0.5);
    const oscsBefore = w.__oscs.length;
    const bpmBefore = w.SA.App.getState().bpm;
    w.__ctx.currentTime += 60;               /* simulate tab sleep */
    await wait(200);                          /* several 25ms scheduler ticks */
    const stormOscs = w.__oscs.length - oscsBefore;
    check('X1: 60s clock jump creates < 20 oscillators (no catch-up storm)',
      stormOscs < 20, 'new oscs=' + stormOscs);
    check('X1: BPM did not slam (Speed Trainer onLoop storm prevented)',
      w.SA.App.getState().bpm === bpmBefore,
      bpmBefore + ' -> ' + w.SA.App.getState().bpm);
    check('X1: transport still running after the guard rephased',
      w.SA.Audio.transport.running === true, String(w.SA.Audio.transport.running));
    check('X1: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- X2: suspended context — playGuitarNote must resume it, and a
   * rejected resume() must never surface as an unhandled rejection. */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    const A = w.SA.Audio;
    const ctx = A.ensureContext();
    check('X2: ensureContext created a context', !!ctx, '');
    ctx.state = 'suspended';
    let resumes = 0;
    ctx.resume = function () { resumes++; return Promise.resolve(); };
    A.playGuitarNote(440, ctx.currentTime, 0.3, 0.8, 'clean');
    check('X2: playGuitarNote resumes a suspended context',
      resumes >= 1, 'resumes=' + resumes);
    /* rejected resume(): zero unhandled rejections allowed. Call
     * ensureContext() directly — the resumed-suspended path that owns the
     * p.catch() swallow (the reverted code's bare ctx.resume() would leak). */
    ctx.resume = function () { return Promise.reject(new Error('autoplay blocked')); };
    const rejBefore = procRejections.length;
    A.ensureContext();
    A.playGuitarNote(440, ctx.currentTime, 0.3, 0.8, 'clean');
    A.playBassNote(110, ctx.currentTime, 0.3, 0.8, 'round');
    A.playMetroTick(ctx.currentTime, true, 'wood', 'all');
    await wait(80);
    const newRejs = procRejections.slice(rejBefore);
    check('X2: rejected resume() produces zero unhandled rejections',
      errors.length === 0 && newRejs.length === 0,
      'window=' + errors.slice(0, 2).join(' | ') + ' process=' + newRejs.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- X3: onStep beatPos units — at 120 BPM in 8ths the reported beats
   * must advance 0, 0.5, 1, 1.5, ... (swingStepTime(..., 1, ...).t is
   * already in beats; the old extra / bd double-converted it). */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    setBpmVal(w, d, 120);           /* v1.5.22: via the UI, not storage seeds */
    await wait(40);
    const beats = [];
    d.getElementById('playBtn').click();
    await wait(40);
    const origStep = w.SA.Audio.transport.onStep;   /* app handler, set by startPlayback */
    w.SA.Audio.transport.onStep = function (info) {
      beats.push(info.beat);
      if (origStep) origStep(info);
    };
    await pump(w, 2.5);
    const isHalf = b => Math.abs(b * 2 - Math.round(b * 2)) < 1e-9;   /* multiple of 0.5 */
    const hasOffbeat = beats.some(b => Math.abs((b * 2) % 2 - 1) < 1e-9); /* x.5 present */
    let dupes = 0;
    for (let i = 1; i < beats.length; i++) if (beats[i] === beats[i - 1]) dupes++;
    check('X3: onStep fired at least 4 events', beats.length >= 4, 'n=' + beats.length);
    check('X3: every beatPos is a multiple of 0.5 (8th-note grid)',
      beats.length > 0 && beats.every(isHalf), beats.slice(0, 8).join(','));
    check('X3: off-beat (x.5) positions appear — not the old 0,1,1,2,2 integers',
      hasOffbeat, beats.slice(0, 8).join(','));
    check('X3: no repeated beatPos (old / bd bug duplicated every beat)',
      dupes === 0, 'dupes=' + dupes + ' [' + beats.slice(0, 8).join(',') + ']');
    check('X3: beatPos stays in real-beat units (< 6 within 2.5s @ 120 BPM)',
      beats.length > 0 && beats[beats.length - 1] < 6,
      'last=' + (beats[beats.length - 1]));
    check('X3: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- X4: simultaneous guitar + bass highlights — both boards must clear
   * their .lit dots (per-board timers; the shared global timer let one
   * board's clear cancel the other's, leaving a dot stuck .lit). */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    /* v1.5.22: configure through the UI, not storage seeds */
    d.getElementById('bassBoardBtn').click();
    setCb(w, d, 'bassCb', true);
    await wait(40);
    d.getElementById('playBtn').click();     /* wires transport.onStep */
    await wait(40);
    w.SA.Audio.stop();                        /* halt the scheduler; keep onStep */
    const A = w.SA.Audio;
    A.transport.onStep({ chan: 'guitar', string: 0, fret: 0, midi: 40, time: 0 });
    A.transport.onStep({ chan: 'bass', string: 0, fret: 0, midi: 28, time: 0 });
    const litBefore = {
      g: d.querySelectorAll('#guitarBoard .fb-note.lit').length,
      b: d.querySelectorAll('#bassBoard .fb-note.lit').length
    };
    check('X4: both boards lit before the clear window',
      litBefore.g === 1 && litBefore.b === 1, JSON.stringify(litBefore));
    await wait(300);                          /* > 220ms clear timer */
    const litAfter = {
      g: d.querySelectorAll('#guitarBoard .fb-note.lit').length,
      b: d.querySelectorAll('#bassBoard .fb-note.lit').length
    };
    check('X4: BOTH boards cleared .lit after 300ms',
      litAfter.g === 0 && litAfter.b === 0, JSON.stringify(litAfter));
    check('X4: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- X5: button-focus shortcuts — after clicking a button, S/M/ArrowUp
   * still work; only ' ' and 'Enter' are reserved for the native click. */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    const playBtn = d.getElementById('playBtn');
    playBtn.focus();
    const key = k => playBtn.dispatchEvent(
      new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const st = () => w.SA.App.getState();

    const swing0 = st().swing;
    key('s');
    check('X5: "s" toggles swing while #playBtn is focused',
      st().swing === !swing0, swing0 + ' -> ' + st().swing);

    const metro0 = st().metroOn;
    key('m');
    check('X5: "m" toggles the metronome while a button is focused',
      st().metroOn === !metro0, metro0 + ' -> ' + st().metroOn);

    const bpm0 = st().bpm;
    key('ArrowUp');
    check('X5: ArrowUp raises BPM while a button is focused',
      st().bpm === bpm0 + 5, bpm0 + ' -> ' + st().bpm);

    key(' ');
    check('X5: space is IGNORED by the shortcut handler on a focused button ' +
      '(native click owns it — no double-fire)',
      w.SA.Audio.transport.running === false, String(w.SA.Audio.transport.running));

    check('X5: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }
}

/* ============================================================================
 * PART Z — v1.5.21 fixes
 * ==========================================================================
 * Z1  Cycle 'random' restart repaint: the banner memo (_lastBannerLoop/
 *     _lastBannerIdx) survived Stop, so restarting under a FRESH shuffle kept
 *     the previous run's chord 0 on NOW PLAYING + the strip (memo match
 *     suppressed every live repaint for the whole first chord). startPlayback
 *     now re-arms the memo and repaints loop 0 at once. Two seeded runs with
 *     different chord-0 chords prove the repaint; #beatProgress must reset to
 *     '0%' on Stop (updateCycleBannerLive owns it while running, nothing
 *     advances it after).
 * Z2  Loop-boundary repaint ownership: onLoop(idx) fires ~120ms early inside
 *     the lookahead scheduler while the audio clock is still in loop N.
 *     Z2a (asc): the Bm7♭5 -> Cmaj7 transition stays clean across the boundary.
 *     Z2b (random, seeded): the old onLoop repaint painted the NEXT loop's
 *     chord array at index 6 onto NOW PLAYING 120ms early (a flash of the
 *     wrong progression + a premature loop-N+1 shuffle). With the repaint
 *     removed, nothing repaints inside onLoop and no foreign chord appears
 *     around the boundary.
 * Z3  Scales-tab bass 'follow': neither c.chord nor c.arpSemis is set there,
 *     so the old [0,4,7,10] tail played a dominant 7th over every scale
 *     (E natural in C Aeolian, B♭ in C Ionian). The generator now derives
 *     1-3-5-7 from the scale's own pitch classes (full tone set for
 *     pentatonic/blues). Membership oracle across five scales; differential
 *     control: the Arpeggios tab (arpSemis set) still follows the arp.
 * Z4  Custom-pattern re-sort on tuning change: (1,0)+(0,6) picked under E
 *     Standard (45,46) reorder under Drop D (45,44) — currentPositions() must
 *     re-sort by recomputed MIDI so 'up' never plays out of pitch order.
 * Z5  rebuildBoards() kills pending per-board highlight timers on ALL tab
 *     boards (the old clearBoardTimers only knew the active board + bass,
 *     and rebuildBoards never called it at all).
 * ========================================================================== */
async function partZ() {
  console.log('\n=== (Z) v1.5.21 fixes: banner restart/boundary, follow scale tones, pattern re-sort ===');

  /* ---- Z1: 'random' restart repaints the NEW run's chord 0 ---- */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    const nowTxt = () => { const e = d.querySelector('#nowChord .banner-chord'); return e ? e.textContent : null; };
    const chipTxt = () => Array.from(d.querySelectorAll('#progressionStrip .prog-chip'), c => c.firstChild.textContent);
    const bp = () => d.getElementById('beatProgress');

    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);
    setSel(w, d, 'cycleOrderSel', 'random');
    setSel(w, d, 'cycleBarsSel', '1');

    /* prime the audio context (its noise buffer burns real Math.random before
     * we pin — after this, the cycle shuffle is the ONLY consumer) */
    d.getElementById('playBtn').click();
    await wait(40);
    d.getElementById('playBtn').click();
    await wait(20);

    /* run 1 — seed 987654321 shuffles to [1,4,0,6,2,5,3]: chord 0 = Dm7 */
    let s = 987654321;
    w.Math.random = function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    d.getElementById('playBtn').click();
    await pump(w, 0.6);
    check('Z1: run 1 NOW shows the new shuffle\'s chord 0 (Dm7)', nowTxt() === 'Dm7', nowTxt());
    check('Z1: beat progress advances while playing', parseFloat(bp().style.width) > 0, bp().style.width);
    d.getElementById('playBtn').click();   /* stop */
    check('Z1: #beatProgress resets to 0% on Stop', bp().style.width === '0%', bp().style.width);

    /* run 2 — seed 42 shuffles to [0,1,5,2,6,3,4]: chord 0 = Cmaj7.
     * Buggy: the memo still says (loop 0, chord 0) from run 1, so every live
     * repaint is suppressed and NOW/strip stay frozen on run 1's Dm7. */
    s = 42;
    w.Math.random = function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    d.getElementById('playBtn').click();
    await pump(w, 0.6);
    check('Z1: restart repaints the NEW run\'s chord 0 (Cmaj7), not the previous run\'s (Dm7)',
      nowTxt() === 'Cmaj7', nowTxt());
    check('Z1: progression strip matches the NEW run\'s shuffle',
      JSON.stringify(chipTxt()) === JSON.stringify(['Cmaj7', 'Dm7', 'Am7', 'Em7', 'Bm7♭5', 'Fmaj7', 'G7']),
      chipTxt());
    d.getElementById('playBtn').click();   /* stop */
    check('Z1: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- Z2: loop-boundary repaints belong to the audio clock ---- */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    const tr = () => w.SA.Audio.transport;
    const nowTxt = () => { const e = d.querySelector('#nowChord .banner-chord'); return e ? e.textContent : null; };

    d.querySelector('[data-tab="cycle"]').click();
    await wait(60);
    setBpmVal(w, d, 120);                  /* 28-beat loop = 14.0s per loop */
    d.getElementById('playBtn').click();
    await wait(40);
    d.getElementById('playBtn').click();
    await wait(20);

    /* Z2a — ascending order: clean Bm7♭5 -> Cmaj7 across the 0->1 boundary */
    d.getElementById('playBtn').click();
    const boundary = tr()._startTime + 14.0;
    let cap = null;
    const origOnLoop = tr().onLoop;
    tr().onLoop = function (idx) {
      if (idx === 1 && !cap) {
        const before = nowTxt();
        origOnLoop.call(tr(), idx);
        cap = { before: before, after: nowTxt(), at: w.__ctx.currentTime };
      } else origOnLoop.call(tr(), idx);
    };
    const samples = [];
    const poll = setInterval(() => { samples.push({ t: w.__ctx.currentTime, now: nowTxt() }); }, 4);
    await pump(w, 14.6);
    clearInterval(poll);
    check('Z2a: onLoop(1) captured', !!cap, 'cap=' + JSON.stringify(cap));
    check('Z2a: chord 6 (Bm7♭5) still legitimately playing when onLoop(1) fires ~120ms early',
      !!cap && cap.before === 'Bm7♭5', cap && cap.before);
    check('Z2a: onLoop does NOT repaint the banner (no flash inside the callback)',
      !!cap && cap.before === cap.after, cap && (cap.before + ' -> ' + cap.after));
    const afterBoundary = samples.filter(sm => sm.t >= boundary);
    check('Z2a: banner transitions cleanly to Cmaj7 once loop 1 begins',
      afterBoundary.length > 0 && afterBoundary[afterBoundary.length - 1].now === 'Cmaj7',
      afterBoundary.length ? afterBoundary[afterBoundary.length - 1].now : 'no samples');
    check('Z2a: no Bm7♭5 flash after entering loop 1 (audio-clock window)',
      !samples.some(sm => sm.t >= boundary + 0.25 && sm.now === 'Bm7♭5'),
      samples.filter(sm => sm.t >= boundary + 0.25 && sm.now === 'Bm7♭5').length + ' bad samples');
    d.getElementById('playBtn').click();   /* stop */

    /* Z2b — random order, seeded: loop 1's shuffle is the NEXT six draws of
     * the same stream (generated by the live banner's look-ahead at chord 6
     * of loop 0, well before the boundary). Seed 777: loop 0 = [4,3,6,2,5,0,1]
     * (chord 0 G7 ... chord 6 Dm7), loop 1 = [0,6,1,2,3,5,4] (chord 0 Cmaj7,
     * chord 6 G7). Buggy: onLoop(1) repaints loop 1's chords[6] = G7 onto NOW
     * 120ms before the boundary — a flash of the wrong progression. */
    setSel(w, d, 'cycleOrderSel', 'random');
    await wait(30);
    let s = 777;
    w.Math.random = function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    d.getElementById('playBtn').click();
    const boundary2 = tr()._startTime + 14.0;
    let cap2 = null;
    const origOnLoop2 = tr().onLoop;
    tr().onLoop = function (idx) {
      if (idx === 1 && !cap2) {
        const before = nowTxt();
        origOnLoop2.call(tr(), idx);
        cap2 = { before: before, after: nowTxt() };
      } else origOnLoop2.call(tr(), idx);
    };
    const samples2 = [];
    const poll2 = setInterval(() => { samples2.push({ t: w.__ctx.currentTime, now: nowTxt() }); }, 4);
    await pump(w, 14.6);
    clearInterval(poll2);
    check('Z2b: onLoop(1) captured (random order)', !!cap2, 'cap=' + JSON.stringify(cap2));
    check('Z2b: banner stays on loop 0\'s chord 6 (Dm7) inside onLoop — no premature loop-1 repaint',
      !!cap2 && cap2.before === 'Dm7' && cap2.after === 'Dm7',
      cap2 && (cap2.before + ' -> ' + cap2.after));
    check('Z2b: loop 1\'s chord 6 (G7) never flashes around the boundary',
      !samples2.some(sm => sm.t >= boundary2 - 0.2 && sm.t <= boundary2 + 0.2 && sm.now === 'G7'),
      samples2.filter(sm => sm.t >= boundary2 - 0.2 && sm.t <= boundary2 + 0.2 && sm.now === 'G7').length + ' bad samples');
    const after2 = samples2.filter(sm => sm.t >= boundary2);
    check('Z2b: loop 1 opens on its own fresh shuffle\'s chord 0 (Cmaj7)',
      after2.length > 0 && after2[after2.length - 1].now === 'Cmaj7',
      after2.length ? after2[after2.length - 1].now : 'no samples');
    d.getElementById('playBtn').click();   /* stop */
    check('Z2: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- Z3: Scales-tab 'follow' stays inside the scale ---- */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    const tr = () => w.SA.Audio.transport;
    d.querySelector('[data-tab="scales"]').click();
    await wait(60);
    setCb(w, d, 'bassCb', true);
    setSel(w, d, 'bassPatternSel', 'follow');
    /* prime the transport so getEvents is wired */
    d.getElementById('playBtn').click();
    await wait(40);
    d.getElementById('playBtn').click();
    await wait(20);

    const T = w.SA.Theory;
    const bassPcs = () => tr().getEvents(0).filter(e => e.chan === 'bass').map(e => ((e.midi % 12) + 12) % 12);
    const scales = [
      ['ionian', 'C Ionian (B♭ would be foreign)'],
      ['aeolian', 'C Aeolian (E natural would clash)'],
      ['harmonic', 'C Harmonic Minor'],
      ['locrian', 'C Locrian'],
      ['min_pent', 'C Minor Pentatonic']
    ];
    for (let i = 0; i < scales.length; i++) {
      const id = scales[i][0];
      setSel(w, d, 'scaleSel', id);
      const evs = bassPcs();
      const set = {};
      T.SCALE_BY_ID[id].semis.forEach(sm => { set[sm % 12] = true; });   /* key C: rootPc 0 */
      const bad = evs.filter(pc => !set[pc]);
      check('Z3: follow bass — every pc of ' + scales[i][1] + ' is a scale tone',
        evs.length > 0 && bad.length === 0,
        'events=' + evs.length + ' bad=' + JSON.stringify(bad.slice(0, 4)));
    }
    /* differential control: on the Arpeggios tab arpSemis IS set, so 'follow'
     * must still outline the arpeggio (Cmaj7: C-E-G-B over C Ionian) */
    d.querySelector('[data-tab="arpeggios"]').click();
    await wait(60);
    setSel(w, d, 'arpSel', 'maj7');
    const evsA = bassPcs();
    const maj7 = {};
    [0, 4, 7, 11].forEach(p => { maj7[p] = true; });
    check('Z3: arpeggios-tab follow still outlines the arpeggio (C E G B)',
      evsA.length > 0 && evsA.every(pc => maj7[pc]), JSON.stringify(evsA.slice(0, 8)));
    check('Z3: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- Z4: custom pattern re-sorts by MIDI after a tuning change ---- */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    const tr = () => w.SA.Audio.transport;
    const st = () => w.SA.App.getState();
    const clickHit = (string, fret) => {
      const hit = d.querySelector('#guitarBoard .fb-hit[data-string="' + string + '"][data-fret="' + fret + '"]');
      if (!hit) return false;
      hit.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
      return true;
    };
    /* prime the transport so getEvents is wired */
    d.getElementById('playBtn').click();
    await wait(40);
    d.getElementById('playBtn').click();
    await wait(20);

    /* pick A open (string 1, fret 0 = 45) then high-E 6th fret (string 0,
     * fret 6 = 46) under E Standard — ascending as picked */
    d.getElementById('customBtn').click();
    const okPick = clickHit(1, 0) && clickHit(0, 6);
    check('Z4: both fret clicks landed', okPick);
    d.getElementById('customBtn').click();   /* Done — pattern live */
    check('Z4: pattern stored under E Standard as [45, 46]',
      JSON.stringify(st().customPatternScales.map(c => c.midi)) === '[45,46]',
      st().customPatternScales);

    /* Drop D drops string 0 to 38: (0,6) now sounds 44 — BELOW (1,0) = 45 */
    setSel(w, d, 'tuneSel', 'dropd');
    await wait(30);
    check('Z4: tuning switched to dropd', st().tuning === 'dropd', st().tuning);
    check('Z4: stored picks keep their original midis (recompute happens at play time)',
      JSON.stringify(st().customPatternScales.map(c => c.midi)) === '[45,46]',
      st().customPatternScales);

    /* play: guitar events must come out ASCENDING [44, 45] */
    d.getElementById('playBtn').click();
    const evs = tr().getEvents(0).filter(e => e.chan === 'guitar');
    const midis = evs.map(e => e.midi);
    check('Z4: Drop-D loop plays the custom pattern ascending [44, 45] (not [45, 44])',
      JSON.stringify(midis) === '[44,45]', midis);
    d.getElementById('playBtn').click();   /* stop */
    check('Z4: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }

  /* ---- Z5: rebuildBoards() kills pending highlight timers on ALL boards ---- */
  {
    const { w, d, errors } = await boot(null);
    await wait(60);
    const FB = w.SA.Fretboard;
    const boards = [];
    const origG = FB.createGuitarBoard, origB = FB.createBassBoard;
    FB.createGuitarBoard = function (c, o) { const b = origG.call(FB, c, o); boards.push(b); return b; };
    FB.createBassBoard = function (c, o) { const b = origB.call(FB, c, o); boards.push(b); return b; };
    const clickHit = (container, string, fret) => {
      const hit = d.querySelector(container + ' .fb-hit[data-string="' + string + '"][data-fret="' + fret + '"]');
      if (!hit) return false;
      hit.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
      return true;
    };

    /* rebuild -> capture the fresh board set (3 tabs + bass) */
    setSel(w, d, 'tuneSel', 'dropd');
    await wait(30);
    check('Z5: four boards captured after rebuild', boards.length === 4, boards.length);

    /* pending highlights: click a fret on the SCALES board (active tab) ... */
    check('Z5: scales-board click landed', clickHit('#guitarBoard', 2, 2));
    /* ... and on the ARPEGGIOS board (switch first so the click routes there) */
    d.querySelector('[data-tab="arpeggios"]').click();
    await wait(20);
    check('Z5: arpeggios-board click landed', clickHit('#guitarBoard2', 3, 2));

    /* Spy on clearTimeout, then trigger another rebuild (tuning change).
     * Buggy: rebuildBoards never cleared timers -> 0 clears, and the old
     * clearBoardTimers only knew the ACTIVE board + bass.
     * Fixed: clearBoardTimers() runs first and kills every board's pending
     * timer (not just the active one's) -> >= 2 clears. */
    let cleared = 0;
    const origClear = w.clearTimeout;
    w.clearTimeout = function (id) { cleared++; return origClear.call(w, id); };
    setSel(w, d, 'tuneSel', 'standard');
    w.clearTimeout = origClear;
    check('Z5: rebuild kills pending highlight timers on ALL tab boards (>= 2 cleared)',
      cleared >= 2, 'cleared=' + cleared);
    check('Z5: no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    w.close();
  }
}

/* ============================================================================ */
(async function main() {
  console.log('Exploration suite — untested functionalities & corrupted settings');
  const only = (process.env.ONLY || '').toUpperCase();
  const run = name => !only || only === name;
  if (run('A')) await partA();
  if (run('B')) await partB();
  if (run('C')) await partC();
  if (run('D')) await partD();
  if (run('E')) await partE();
  if (run('F')) await partF();
  if (run('G')) await partG();
  if (run('H')) await partH();
  if (run('I')) await partI();
  if (run('J')) await partJ();
  if (run('K')) await partK();
  if (run('L')) await partL();
  if (run('M')) await partM();
  if (run('N')) await partN();
  if (run('O')) await partO();
  if (run('P')) await partP();
  if (run('Q')) await partQ();
  if (run('R')) await partR();
  if (run('S')) await partS();
  if (run('T')) await partT();
  if (run('U')) await partU();
  if (run('V')) await partV();
  if (run('W')) await partW();
  if (run('X')) await partX();
  if (run('Z')) await partZ();
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) {
    console.log('\nFAILURES:');
    failures.forEach(f => console.log('  - ' + f));
    console.log('\nEXPLORATION SUITE FAILED');
    process.exit(1);
  }
  console.log('\nEXPLORATION SUITE PASSED');
  process.exit(0);
})().catch(e => { console.error('SUITE ERROR:', e); process.exit(1); });