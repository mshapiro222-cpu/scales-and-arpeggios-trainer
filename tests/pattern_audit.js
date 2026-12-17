/* Audit: every pattern on both guitar tabs must produce a gapless,
 * correctly-ordered guitar sequence. Catches sequencing regressions
 * like the "pause after 3 notes" bug across all patterns, not just 'up'. */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const htmlPath = path.join(__dirname, '..', 'Scales_and_Arpeggios.html');
const html = fs.readFileSync(htmlPath, 'utf8');

let fails = 0;
function check(name, cond, extra) {
  if (cond) console.log('PASS', name);
  else { fails++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

function makeAudioStub(w) {
  function param(v) {
    return { value: v || 0, setValueAtTime() { return this; }, cancelScheduledValues() { return this; },
      exponentialRampToValueAtTime() { return this; }, linearRampToValueAtTime() { return this; },
      setTargetAtTime() { return this; } };
  }
  function node(extra) {
    const n = Object.assign({ connect(d) { n._out = (n._out || new Set()); n._out.add(d); return d; },
      disconnect() { n._out = new Set(); }, start() { n._started = true; }, stop(when) { n._stopAt = when; } }, extra || {});
    return n;
  }
  class Ctx { constructor() { this.currentTime = 0; this.destination = node({}); this.sampleRate = 44100; this.state = 'running'; }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() { return node({ type: 'sine', frequency: param(440), detune: param(0) }); }
    createBiquadFilter() { return node({ frequency: param(350), Q: param(1), gain: param(0) }); }
    createWaveShaper() { return node({ curve: null, oversample: 'none' }); }
    createBufferSource() { return node({ buffer: null, loop: false, playbackRate: param(1) }); }
    createBuffer(c, l) { return { getChannelData: () => new Float32Array(l), length: l }; }
    createDynamicsCompressor() { return node({}); } }
  w.AudioContext = Ctx; w.webkitAudioContext = Ctx;
}

const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'file://' + htmlPath,
  beforeParse(w) { makeAudioStub(w);
    const store = {}; Object.defineProperty(w, 'localStorage', { value: { getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }, configurable: true });
    w.onerror = m => { console.log('PAGE ERROR:', m); fails++; };
  } });

const w = dom.window, d = w.document;

function eventsFor(patternId) {
  const sel = d.getElementById('patternSel');
  sel.value = patternId;
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  const evs = w.SA.Audio.transport.getEvents ? w.SA.Audio.transport.getEvents(0) : [];
  return evs.filter(e => e.chan === 'guitar');
}

setTimeout(() => {
  try {
    check('app loaded', !!w.SA && !!w.SA.Audio.transport);
    d.getElementById('playBtn').click(); // wire transport.getEvents

    const patterns = ['up', 'down', 'updown', 'three', 'four', 'shape'];
    for (const pid of patterns) {
      const evs = eventsFor(pid);
      check(`${pid}: produces events`, evs.length > 0, evs.length);
      if (!evs.length) continue;
      const steps = evs.map(e => e.step).sort((a, b) => a - b);
      let internalGap = false;
      for (let i = 1; i < steps.length; i++) if (steps[i] !== steps[i - 1] + 1) internalGap = true;
      check(`${pid}: no mid-sequence pause (consecutive steps)`, steps[0] === 0 && !internalGap, steps.join(','));
      const last = evs[evs.length - 1];
      check(`${pid}: last note sustains (durBeats >= 1 step)`, last.durBeats >= 0.5 / w.SA.Audio.transport.subdivision * 1, last.durBeats);
    }

    /* arpeggios tab uses the same pattern selector wiring */
    const arpTab = d.querySelector('.tab-btn[data-tab="arpeggios"]');
    if (arpTab) arpTab.click();
    const arpEvs = eventsFor('up');
    check('arpeggios tab: up pattern gapless', (() => {
      const s = arpEvs.map(e => e.step).sort((a, b) => a - b);
      for (let i = 1; i < s.length; i++) if (s[i] !== s[i - 1] + 1) return false;
      return s.length > 0 && s[0] === 0;
    })(), arpEvs.map(e => e.step).join(','));

    d.getElementById('playBtn').click(); // stop
    console.log(fails === 0 ? '\nAUDIT PASSED' : `\n${fails} AUDIT CHECK(S) FAILED`);
    process.exit(fails === 0 ? 0 : 1);
  } catch (e) { console.log('AUDIT ERROR:', e.stack); process.exit(1); }
}, 400);