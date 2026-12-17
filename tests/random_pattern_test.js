/* ============================================================
 * random_pattern_test.js — regression test for defect D9:
 * the 'random' pattern in sequenceForPattern (src/app.js) assigns
 * the selected neighbour index to an UNDECLARED variable (`best`)
 * instead of the declared `bestIdx`, and always splices at index 0.
 *
 * Consequences:
 *  - In strict-mode engines (all real browsers; app.js is inside a
 *    'use strict' IIFE): `best = idx` throws ReferenceError the first
 *    time events are built → the Random pattern never plays.
 *  - In sloppy environments: no throw, but the nearest-neighbour
 *    selection is dead code — output is "one random note, then the
 *    remaining pool in order", not a random walk.
 *
 * NOTE: jsdom 31 does NOT enforce 'use strict' in injected scripts
 * (verified: undeclared assignment leaks to window without throwing,
 * while Node's vm and all browsers throw). So jsdom-level checks
 * alone CANNOT see this defect — this test evaluates the extracted
 * function inside a strict wrapper (Node enforces strictness there),
 * which reproduces browser semantics.
 *
 * Every strict-mode check FAILS against the pre-fix source/build and
 * PASSES against the corrected one. The sequence-oracle check also
 * fails against the pre-fix behaviour (pool order != greedy walk).
 *
 * Run: node tests/random_pattern_test.js
 *   SRC_DIR=...   source dir to extract from (default: ../src)
 *   HTML_PATH=... built HTML to extract from (default: ../Scales_and_Arpeggios.html)
 * ============================================================ */
const fs = require('fs');
const path = require('path');

let fails = 0, passes = 0;
function check(name, cond, extra) {
  if (cond) { passes++; console.log('PASS', name); }
  else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

/* ---------- extract sequenceForPattern from a script text ---------- */
function extractSequenceFn(text) {
  const start = text.indexOf('function sequenceForPattern');
  if (start < 0) throw new Error('sequenceForPattern not found');
  let i = text.indexOf('{', start), depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return text.slice(start, i + 1); }
  }
  throw new Error('unbalanced braces extracting sequenceForPattern');
}

/* sequenceForPattern closes over `state` (pattern selector). The extracted
 * text alone can't see it, so wrap: define `state` before the function decl
 * inside the same strict body. The nested function declaration inherits
 * strictness, so calling it reproduces browser strict-mode semantics. */
function makeStrictRunner(fnText, pattern) {
  const body = '"use strict";\nvar state = { pattern: ' + JSON.stringify(pattern) + ' };\n' +
    fnText + '\nreturn sequenceForPattern;';
  return new Function(body)();
}

/* ---------- greedy nearest-neighbour oracle (documented intent) ---------- */
function greedyWalk(positions) {
  if (!positions.length) return [];
  const pool = positions.slice();
  const seq = [pool.splice(0, 1)[0]]; /* Math.random()=0 => index 0 */
  while (pool.length) {
    const last = seq[seq.length - 1];
    let bestIdx = 0, bestDist = Infinity;
    pool.forEach((p, idx) => {
      const d = Math.abs(p.midi - last.midi); /* jitter = 0 */
      if (d < bestDist) { bestDist = d; bestIdx = idx; }
    });
    seq.push(pool.splice(bestIdx, 1)[0]);
  }
  return seq;
}

const sameMidis = (a, b) =>
  a.length === b.length && a.every((p, i) => p.midi === b[i].midi);

/* ---------- test bodies ---------- */
function runSourceTests(label, srcDir) {
  const appSrc = fs.readFileSync(path.join(srcDir, 'app.js'), 'utf8');
  const fnText = extractSequenceFn(appSrc);

  /* T1: strict-mode execution (browser semantics) — the discriminating check */
  let fn = null, threw = null;
  try { fn = makeStrictRunner(fnText, 'random'); } catch (e) { threw = e; }
  check(label + ' T1: sequenceForPattern extracted as function', typeof fn === 'function',
    { threw: threw && threw.message });

  const positions = [{ midi: 40 }, { midi: 47 }, { midi: 41 }, { midi: 52 }, { midi: 44 }];
  let seq = null, runThrew = null;
  if (fn) {
    /* deterministic Math.random: 0 => first splice index 0, zero jitter */
    const realRandom = Math.random;
    Math.random = () => 0;
    try { seq = fn(positions); } catch (e) { runThrew = e; }
    Math.random = realRandom;
  }
  check(label + ' T2: random pattern RUNS under strict mode (no ReferenceError)',
    runThrew === null, runThrew && { name: runThrew.constructor.name, message: runThrew.message });

  /* T3: sequence equals the greedy nearest-neighbour walk (fails pre-fix:
   * pre-fix returns pool order [40,47,41,52,44] instead of [40,41,44,47,52]) */
  if (runThrew === null) {
    const expected = greedyWalk(positions);
    check(label + ' T3: random walk follows nearest-neighbour selection',
      sameMidis(seq, expected),
      { got: seq.map(p => p.midi), expected: expected.map(p => p.midi) });
  } else {
    check(label + ' T3: random walk follows nearest-neighbour selection', false, 'threw');
  }

  /* T4: permutation property across many random inputs (n=1..8) */
  if (runThrew === null) {
    let permOk = true, crash = null;
    const realRandom = Math.random;
    for (let iter = 0; iter < 200 && permOk; iter++) {
      const n = 1 + Math.floor(realRandom() * 8);
      const pos = [];
      for (let k = 0; k < n; k++) pos.push({ midi: 40 + Math.floor(realRandom() * 24) });
      try {
        const s = fn(pos);
        if (!s || s.length !== n) { permOk = false; break; }
        const sortedIn = pos.map(p => p.midi).sort((a, b) => a - b);
        const sortedOut = s.map(p => p.midi).sort((a, b) => a - b);
        if (sortedIn.join() !== sortedOut.join()) { permOk = false; break; }
      } catch (e) { crash = e; permOk = false; break; }
    }
    check(label + ' T4: 200 random inputs produce valid permutations without crashing',
      permOk, crash && { name: crash.constructor.name, message: crash.message });
  }

  /* T5: other patterns still work under strict mode (control) */
  for (const pat of ['up', 'down', 'updown', 'three', 'four', 'shape']) {
    let ok = false, err = null;
    try {
      const f2 = makeStrictRunner(fnText, pat);
      const s = f2(positions);
      ok = Array.isArray(s) && s.length > 0;
    } catch (e) { err = e; }
    check(label + ' T5: pattern "' + pat + '" runs under strict mode', ok,
      err && { name: err.constructor.name, message: err.message });
  }
}

/* ---------- jsdom behavioural smoke (control; passes pre- and post-fix
 * in jsdom because jsdom masks the strict violation — kept to verify the
 * built app still plays the Random pattern end-to-end) ---------- */
function runDomSmoke(htmlPath) {
  let JSDOM;
  try { JSDOM = require('jsdom').JSDOM; } catch (e) {
    check('DOM smoke: jsdom available', false, e.message); return;
  }
  const html = fs.readFileSync(htmlPath, 'utf8');
  let oscCount = 0;
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'file://x',
    beforeParse(w) {
      function param(v) { return { value: v || 0, setValueAtTime() { return this }, cancelScheduledValues() { return this }, exponentialRampToValueAtTime() { return this }, linearRampToValueAtTime() { return this }, setTargetAtTime() { return this } }; }
      function node(e) { const n = Object.assign({ connect(d) { return d }, disconnect() { }, start() { oscCount++ }, stop() { } }, e || {}); return n; }
      class AC {
        constructor() { this.currentTime = 0; this.destination = node({}); this.sampleRate = 44100; this.state = 'running'; w.__ctx = this; }
        resume() { return Promise.resolve(); }
        createGain() { return node({ gain: param(1) }); }
        createOscillator() { return node({ type: 'sine', frequency: param(440) }); }
        createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0) }); }
        createWaveShaper() { return node({ curve: null }); }
        createBufferSource() { return node({ buffer: null, playbackRate: param(1) }); }
        createBuffer(c, l) { return { getChannelData: () => new Float32Array(l), length: l }; }
        createDynamicsCompressor() { return node({}); }
      }
      w.AudioContext = AC; w.webkitAudioContext = AC;
    }
  });
  const w = dom.window;
  setTimeout(() => {
    try {
      const d = w.document;
      const pat = d.getElementById('patternSel');
      pat.value = 'random';
      pat.dispatchEvent(new w.Event('change', { bubbles: true }));
      d.getElementById('playBtn').click();
      let el = 0;
      const iv = setInterval(() => {
        try { if (w.__ctx) w.__ctx.currentTime += 0.05; } catch (e) { /* ignore */ }
        el += 0.05;
        if (el >= 0.5) {
          clearInterval(iv);
          const tr = w.SA.Audio.transport;
          check('DOM: random pattern playback runs', tr.running === true, tr.running);
          check('DOM: random pattern schedules notes', oscCount > 0, oscCount);
          let evOk = false, evErr = null;
          try {
            const evs = tr.getEvents(0);
            evOk = Array.isArray(evs) && evs.length > 0;
          } catch (e) { evErr = e; }
          check('DOM: event list builds for random pattern', evOk,
            evErr && { name: evErr.constructor.name, message: evErr.message });
          dom.window.close();
          finish();
        }
      }, 2);
    } catch (e) {
      check('DOM smoke threw', false, e.message);
      finish();
    }
  }, 150);
}

function finish() {
  console.log(fails === 0
    ? 'ALL RANDOM-PATTERN TESTS PASSED (' + passes + ' checks)'
    : 'RANDOM-PATTERN TESTS: ' + fails + ' FAILURES (' + passes + ' passed)');
  process.exit(fails === 0 ? 0 : 1);
}

/* ---------- main ---------- */
const srcDir = process.env.SRC_DIR || path.join(__dirname, '..', 'src');
const htmlPath = process.env.HTML_PATH || path.join(__dirname, '..', 'Scales_and_Arpeggios.html');

console.log('== source-level strict tests (' + srcDir + ') ==');
runSourceTests('SRC', srcDir);

console.log('== built-HTML strict tests ==');
try {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const fnText = extractSequenceFn(html);
  const positions = [{ midi: 40 }, { midi: 47 }, { midi: 41 }, { midi: 52 }, { midi: 44 }];
  let runThrew = null, seq = null;
  try {
    const fn = makeStrictRunner(fnText, 'random');
    const realRandom = Math.random;
    Math.random = () => 0;
    try { seq = fn(positions); } catch (e) { runThrew = e; }
    Math.random = realRandom;
  } catch (e) { runThrew = e; }
  check('HTML T1: random pattern RUNS under strict mode in built HTML',
    runThrew === null, runThrew && { name: runThrew.constructor.name, message: runThrew.message });
  if (runThrew === null) {
    const expected = greedyWalk(positions);
    check('HTML T2: built-HTML random walk follows nearest-neighbour selection',
      sameMidis(seq, expected),
      { got: seq.map(p => p.midi), expected: expected.map(p => p.midi) });
  } else {
    check('HTML T2: built-HTML random walk follows nearest-neighbour selection', false, 'threw');
  }
} catch (e) {
  check('HTML extraction', false, e.message);
}

console.log('== jsdom behavioural smoke ==');
runDomSmoke(htmlPath);