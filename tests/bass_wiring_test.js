/* App-level regression test for the D4 bass-wiring fix.
 *
 * Loads the BUILT HTML in jsdom, drives the real UI controls (bass toggle,
 * pattern selector, play button), and asserts what the app actually feeds
 * generateLoop — end-to-end, not just at the contract level.
 *
 * Against the pre-fix app (bassBarContext passed loopBeats = 4*bars with no
 * `bars` key) the `root` pattern covered only the first 4 beats of a 3-bar
 * loop; this test fails there and passes on the fixed build.
 *
 * Run: node tests/bass_wiring_test.js   (from the project root, after build.py)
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

/* ---------- minimal AudioContext stub (same shape as dom_test) ---------- */
function makeAudioStub(w) {
  function param(v) {
    return {
      value: v || 0,
      setValueAtTime() { return this; },
      cancelScheduledValues() { return this; },
      exponentialRampToValueAtTime() { return this; },
      linearRampToValueAtTime() { return this; },
      setTargetAtTime() { return this; }
    };
  }
  function node(extra) {
    const n = Object.assign({
      connect(dst) { return dst; },
      disconnect() {},
      start() {},
      stop() {}
    }, extra || {});
    return n;
  }
  class AudioContextStub {
    constructor() {
      this.currentTime = 0;
      this.destination = node({});
      this.sampleRate = 44100;
      this.state = 'running';
    }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() { return node({ type: 'sine', frequency: param(440), detune: param(0) }); }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0) }); }
    createWaveShaper() { return node({ curve: null, oversample: 'none' }); }
    createBufferSource() { return node({ buffer: null, loop: false, playbackRate: param(1) }); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len), length: len }; }
    createDynamicsCompressor() { return node({}); }
  }
  w.AudioContext = AudioContextStub;
  w.webkitAudioContext = AudioContextStub;
}

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  resources: 'usable',
  pretendToBeVisual: true,
  url: 'file://' + htmlPath,
  beforeParse(w) {
    makeAudioStub(w);
    const store = {};
    Object.defineProperty(w, 'localStorage', {
      value: {
        getItem: k => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: k => { delete store[k]; }
      }, configurable: true
    });
    w.onerror = function (msg) { console.log('PAGE ERROR:', msg); fails++; };
  }
});

const w = dom.window;
const d = w.document;

setTimeout(() => {
  try {
    check('SA.App present', !!(w.SA && w.SA.App));
    const state = w.SA.App.getState();
    check('app state reachable', !!state);

    /* --- enable bass via the real checkbox --- */
    const bassCb = d.getElementById('bassCb');
    check('bassCb exists', !!bassCb);
    if (bassCb) {
      bassCb.checked = true;
      bassCb.dispatchEvent(new w.Event('change', { bubbles: true }));
    }
    check('bass enabled through UI', state.bassOn === true, state.bassOn);

    /* --- select the "root" pattern (the one D4 starved) --- */
    const patSel = d.getElementById('bassPatternSel');
    check('bassPatternSel exists', !!patSel);
    if (patSel) {
      patSel.value = 'root';
      patSel.dispatchEvent(new w.Event('change', { bubbles: true }));
    }
    check('bass pattern = root through UI', state.bassPattern === 'root', state.bassPattern);

    /* --- wire transport: getEvents is only assigned in startPlayback --- */
    const playBtn = d.getElementById('playBtn');
    check('play button exists', !!playBtn);
    if (playBtn) playBtn.click();
    const tr = w.SA.Audio.transport;
    check('transport.getEvents wired by playback start', typeof tr.getEvents === 'function');

    /* --- capture what the app hands generateLoop by wrapping Bass.generateLoop
     *     (the app calls B.generateLoop via the shared SA.Bass object) --- */
    const BassMod = w.SA.Bass;
    const origGenerate = BassMod.generateLoop;
    let capturedCtx = null;
    BassMod.generateLoop = function (ctx) {
      capturedCtx = ctx;
      return origGenerate.call(this, ctx);
    };

    const evs = tr.getEvents(0);
    BassMod.generateLoop = origGenerate; /* restore immediately */

    check('getEvents(0) returns events with bass on', !!(evs && evs.length > 0), evs ? evs.length : -1);
    check('capture saw a generateLoop call', !!capturedCtx);

    if (capturedCtx) {
      /* THE D4 REGRESSION ASSERTIONS — the exact contract bug:
       * pre-fix the app passed loopBeats = 4*bars and no bars key. */
      check('D4: app passes loopBeats = 4 (beats per bar), not 4*bars',
        capturedCtx.loopBeats === 4, { loopBeats: capturedCtx.loopBeats });
      check('D4: app passes an explicit bars count >= 1',
        typeof capturedCtx.bars === 'number' && capturedCtx.bars >= 1, { bars: capturedCtx.bars });
      /* bars must equal the real loop length in bars: totalSteps = bars * 4 beats * sub */
      const sub0 = state.subdivision || tr.subdivision;
      const totalSteps0 = tr.loopBeats * sub0;
      check('D4: bars matches the actual loop length',
        capturedCtx.bars * 4 * sub0 === totalSteps0,
        { bars: capturedCtx.bars, totalSteps: totalSteps0, sub: sub0 });
    }

    /* --- behavioural assertion: the bass events fully cover the loop grid ---
     * This is what the starved `root` pattern failed at app level. */
    const sub = state.subdivision || tr.subdivision;
    const totalSteps = tr.loopBeats * sub; /* steps in the loop */
    const bassEvs = (evs || []).filter(e => e.chan === 'bass');
    check('bass events present in the loop', bassEvs.length > 0, bassEvs.length);
    if (bassEvs.length) {
      const cov = Math.max(...bassEvs.map(e => e.step + e.durBeats * sub));
      check('D4-behaviour: bass fully covers the loop (no silent tail)',
        cov >= totalSteps, { cov, totalSteps, pattern: state.bassPattern, bars: capturedCtx && capturedCtx.bars });
      /* all six patterns must survive the app wiring */
      const patterns = ['root', 'root5', 'walk', 'funk', 'follow', 'pedal'];
      let allOk = true; const bad = [];
      patterns.forEach(p => {
        state.bassPattern = p;
        if (patSel) { patSel.value = p; }
        let ctx = null;
        BassMod.generateLoop = function (c) { ctx = c; return origGenerate.call(this, c); };
        const ev = tr.getEvents(0);
        BassMod.generateLoop = origGenerate;
        const b = (ev || []).filter(e => e.chan === 'bass');
        const c2 = b.length ? Math.max(...b.map(e => e.step + e.durBeats * sub)) : 0;
        const okCtx = ctx && ctx.loopBeats === 4 && ctx.bars >= 1;
        const okCov = c2 >= totalSteps - 1; /* funk leaves a 1-step breath by design */
        if (!okCtx || !okCov) { allOk = false; bad.push({ p, loopBeats: ctx && ctx.loopBeats, bars: ctx && ctx.bars, cov: c2, totalSteps }); }
      });
      check('D4-sweep: all six patterns fully wired + covered through the app', allOk, bad);
      state.bassPattern = 'root';
    }

    /* --- stop playback to leave the app clean --- */
    if (playBtn) playBtn.click();
    check('transport stopped after test', tr.running === false, tr.running);

    console.log('\n' + (fails === 0 ? 'ALL BASS-WIRING TESTS PASSED' : fails + ' BASS-WIRING FAILURES'));
    process.exit(fails === 0 ? 0 : 1);
  } catch (e) {
    console.error('Test error:', e);
    process.exit(2);
  }
}, 100);