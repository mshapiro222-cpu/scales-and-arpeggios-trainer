/* DOM-level integration test: loads the built HTML in jsdom with a stubbed
 * AudioContext and verifies the UI wiring + event generation end-to-end.
 * Run: node tests/dom_test.js  (from the project root, after build.py) */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const htmlPath = path.join(__dirname, '..', 'Scales_and_Arpeggios.html');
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

/* ---------- stubbed Web Audio ---------- */
function makeAudioStub(w) {
  const nodes = [];
  w.__audioCtxs = [];
  w.__audioNodes = nodes;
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
      connect(dst) { n._out = (n._out || new Set()); n._out.add(dst); return dst; },
      disconnect() { n._out = new Set(); },
      start() { n._started = true; },
      stop(when) { n._stopAt = (when === undefined ? 0 : when); }
    }, extra || {});
    nodes.push(n);
    return n;
  }
  class AudioContextStub {
    constructor() {
      this.currentTime = 0;
      this.destination = node({});
      this.sampleRate = 44100;
      this.state = 'running';
      this._nodes = nodes;
      w.__audioCtxs.push(this);
    }
    resume() { return Promise.resolve(); }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() { return node({ type: 'sine', frequency: param(440), detune: param(0) }); }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0) }); }
    createWaveShaper() { return node({ curve: null, oversample: 'none' }); }
    createBufferSource() { return node({ buffer: null, loop: false, playbackRate: param(1) }); }
    createBuffer(ch, len, rate) { return { getChannelData: () => new Float32Array(len), length: len }; }
    createDynamicsCompressor() { return node({ threshold: param(-24), knee: param(30), ratio: param(12), attack: param(0.003), release: param(0.25) }); }
  }
  w.AudioContext = AudioContextStub;
  w.webkitAudioContext = AudioContextStub;
  return nodes;
}

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  resources: 'usable',
  pretendToBeVisual: true,
  url: 'file://' + htmlPath,
  beforeParse(w) {
    makeAudioStub(w);
    /* jsdom lacks localStorage in file:// — provide a stub */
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
    /* --- page loaded --- */
    check('SA namespace present', !!w.SA);
    check('Theory exported', !!(w.SA && w.SA.Theory && w.SA.Theory.scaleShapes));
    check('version badge', !!d.getElementById('versionBadge'));

    /* --- arpeggio selector exists (the ARPEGIROS typo fix) --- */
    const arpSel = d.getElementById('arpSel');
    check('arpSel exists', !!arpSel);
    check('arpSel has options', arpSel && arpSel.options.length >= 24, arpSel ? arpSel.options.length : -1);
    check('arpSel in arpeggios tab section', !!(arpSel && arpSel.closest('#tab-arpeggios')));

    /* --- pattern selectors --- */
    const patSel = d.getElementById('patternSel');
    const patSel2 = d.getElementById('patternSel2');
    check('patternSel exists', !!patSel);
    check('patternSel has shape option', patSel && [...patSel.options].some(o => o.value === 'shape'));
    check('patternSel2 exists', !!patSel2);

    /* --- shape / position selectors --- */
    const shapeSel = d.getElementById('shapeSel');
    const shapeSel2 = d.getElementById('shapeSel2');
    check('shapeSel exists', !!shapeSel);
    check('shapeSel has options', shapeSel && shapeSel.options.length >= 3, shapeSel ? shapeSel.options.length : -1);
    check('shapeSel2 exists', !!shapeSel2);
    /* v1.2.0: CAGED boxes are a fixed 5-fret width, so the span dropdown is
     * gone by design — assert it is absent (a stray shapeSpanSel would mean
     * the removal regressed). */
    check('span dropdown removed (fixed 5-fret CAGED boxes)',
      !d.getElementById('shapeSpanSel') && !d.getElementById('shapeSpanSel2'));

    /* --- fretboards rendered --- */
    const gBoard = d.getElementById('guitarBoard');
    check('guitar fretboard rendered', !!(gBoard && gBoard.querySelector('svg')));
    const gBoard2 = d.getElementById('guitarBoard2');
    check('arpeggios fretboard rendered', !!(gBoard2 && gBoard2.querySelector('svg')));

    /* --- regression: strings drawn highest-pitch on top (standard tab
     *     orientation): top row = high e, bottom row = low E --- */
    const stringLabels = [...gBoard.querySelectorAll('.fb-stringlabel')]
      .map(t => ({ text: t.textContent, y: +t.getAttribute('y') }))
      .sort((a, b) => a.y - b.y);
    const labelOrder = stringLabels.map(l => l.text).join('');
    check('strings: high e on top, low E on bottom', labelOrder === 'eBGDAE', labelOrder);
    /* note dots must sit on the flipped rows too */
    const dot = gBoard.querySelector('.fb-note[data-string="5"][data-fret="5"] circle.fb-dot');
    const lowDot = gBoard.querySelector('.fb-note[data-string="0"][data-fret="5"] circle.fb-dot');
    check('note dots follow flipped string rows',
      dot && lowDot && +dot.getAttribute('cy') < +lowDot.getAttribute('cy'),
      { highStringCy: dot && dot.getAttribute('cy'), lowStringCy: lowDot && lowDot.getAttribute('cy') });

    /* --- regression: metronome channel is loud enough vs the guitar --- */
    const mix = w.SA.Audio.getMixer ? w.SA.Audio.getMixer() : null;
    check('metronome channel default is prominent (>= 0.8)',
      mix && mix.metronome.vol >= 0.8, mix ? mix.metronome.vol : -1);

    /* --- info strip populated --- */
    const info = d.getElementById('infoStrip');
    check('info strip exists', !!info);
    check('info strip has rows', info && info.children.length >= 2);

    /* --- select the arpeggios tab and verify shape list updates --- */
    const arpTabBtn = d.querySelector('.tab-btn[data-tab="arpeggios"]');
    check('arpeggios tab button exists', !!arpTabBtn);
    if (arpTabBtn) arpTabBtn.click();
    const shapeSelAfter = d.getElementById('shapeSel2');
    check('shapeSel2 still populated after tab switch', shapeSelAfter && shapeSelAfter.options.length >= 3);

    /* --- keyboard shortcuts (Space / M / D / Up / Down / S) --- */
    function key(k) {
      d.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    }
    const bpmEl = d.getElementById('bpmSlider');
    const bpmBefore = bpmEl ? +bpmEl.value : 0;
    key('ArrowUp');
    check('ArrowUp raises BPM', bpmEl && +bpmEl.value === Math.min(240, bpmBefore + 5), { bpmBefore, bpmAfter: bpmEl ? +bpmEl.value : -1 });
    key('ArrowDown');
    check('ArrowDown lowers BPM', bpmEl && +bpmEl.value === bpmBefore, { bpmBefore, bpmAfter: bpmEl ? +bpmEl.value : -1 });
    const metroCb = d.getElementById('metroCb');
    if (metroCb) {
      const mBefore = metroCb.checked;
      key('m');
      check('M toggles metronome', metroCb.checked === !mBefore, { mBefore, mAfter: metroCb.checked });
      key('M'); /* restore */
    } else {
      check('metronome checkbox exists', false);
    }
    const droneCb = d.getElementById('droneCb');
    if (droneCb) {
      const dBefore = droneCb.checked;
      key('d');
      check('D toggles drone', droneCb.checked === !dBefore, { dBefore, dAfter: droneCb.checked });
      key('d'); /* restore */
    } else {
      check('drone checkbox exists', false);
    }
    /* Space toggles play */
    key(' ');
    check('Space starts transport', w.SA.Audio.transport.running === true);
    key(' ');
    check('Space stops transport', w.SA.Audio.transport.running === false);

    /* --- cycle tab renders its board and controls --- */
    const cycleTabBtn = d.querySelector('.tab-btn[data-tab="cycle"]');
    check('cycle tab button exists', !!cycleTabBtn);
    if (cycleTabBtn) {
      cycleTabBtn.click();
      const cycleBoard = d.getElementById('guitarBoard3');
      check('cycle tab board rendered', !!(cycleBoard && cycleBoard.querySelector('svg')));
      /* back to scales */
      const scalesTabBtn = d.querySelector('.tab-btn[data-tab="scales"]');
      if (scalesTabBtn) scalesTabBtn.click();
    }

    /* --- shape drill pattern: root first, up to the top, back to the root.
     *     (transport.getEvents is wired in startPlayback, so this runs after
     *     the play click below.) --- */
    const patSelForDrill = d.getElementById('patternSel');
    if (patSelForDrill) {
      patSelForDrill.value = 'shape';
      patSelForDrill.dispatchEvent(new w.Event('change', { bubbles: true }));
    }

    /* --- simulate playback: press play, drive the audio clock, verify
     *     guitar notes are actually scheduled AND wired to the destination
     *     (regression test for the filter.disconnect() silence bug) --- */
    const playBtn = d.getElementById('playBtn');
    check('play button exists', !!playBtn);
    if (playBtn) {
      playBtn.click();  /* start */
      setTimeout(() => {
        try {
          check('transport running after play click', w.SA.Audio.transport.running === true);

          /* shape drill sequence checks (events are built for the shape pattern) */
          const evs = w.SA.Audio.transport.getEvents ? w.SA.Audio.transport.getEvents(0) : null;
          check('shape pattern generates events', !!(evs && evs.length > 0), evs ? evs.length : -1);
          if (evs && evs.length) {
            const midis = evs.map(e => e.midi);
            const first = midis[0], last = midis[midis.length - 1];
            check('shape drill starts on the root (lowest note)', first === Math.min(...midis), { first, min: Math.min(...midis) });
            check('shape drill returns to the beginning', last === first, { last, first });
            let peak = 0;
            for (let i = 1; i < midis.length; i++) if (midis[i] > midis[peak]) peak = i;
            let upOk = true, downOk = true;
            for (let i = 1; i <= peak; i++) if (midis[i] < midis[i - 1]) upOk = false;
            for (let i = peak + 1; i < midis.length; i++) if (midis[i] > midis[i - 1]) downOk = false;
            check('shape drill ascends to the peak', upOk);
            check('shape drill descends back', downOk);
            const totalSteps = w.SA.Audio.transport.loopBeats * w.SA.Audio.transport.subdivision;
            check('shape events fit the loop grid', evs.every(e => e.step >= 0 && e.step < totalSteps),
              { maxStep: Math.max(...evs.map(e => e.step)), totalSteps });
            }

            /* --- regression: the default 8th-note run must have NO pause
             *     after every few notes — notes sit on consecutive steps and
             *     the last note rings out across the loop tail --- */
            if (patSelForDrill) {
              patSelForDrill.value = 'up';
              patSelForDrill.dispatchEvent(new w.Event('change', { bubbles: true }));
            }
            const upEvs = w.SA.Audio.transport.getEvents ? w.SA.Audio.transport.getEvents(0) : null;
            const gEvs = (upEvs || []).filter(e => e.chan === 'guitar');
            check('up pattern generates guitar events', gEvs.length > 0, gEvs.length);
            if (gEvs.length) {
              const gSteps = gEvs.map(e => e.step).sort((a, b) => a - b);
              let internalGap = false;
              for (let i = 1; i < gSteps.length; i++) {
                if (gSteps[i] !== gSteps[i - 1] + 1) internalGap = true;
              }
              check('8th-note run: consecutive steps, no mid-sequence pause',
                gSteps[0] === 0 && !internalGap, gSteps.join(','));
              const sub = w.SA.Audio.transport.subdivision;
              const loopSteps = w.SA.Audio.transport.loopBeats * sub;
              const lastEv = gEvs[gEvs.length - 1];
              /* last note sustains over the remaining loop steps */
              const expectedDur = (loopSteps - gSteps.length + 1) / sub;
              check('last note fills the loop tail (no trailing silence)',
                Math.abs(lastEv.durBeats - expectedDur) < 0.001,
                { durBeats: lastEv.durBeats, expectedDur });
            }

          const ctx = w.__audioCtxs[0];
          check('audio context created', !!ctx);
          /* drive the lookahead scheduler for ~1.5s of audio time */
          let ticks = 0;
          const drive = setInterval(() => {
            if (ctx) ctx.currentTime += 0.05;
            if (++ticks >= 30) { clearInterval(drive); verifyGraphAndStop(); }
          }, 10);
        } catch (e) {
          check('play/stop cycle', false, e.message);
          finish();
        }
      }, 200);
    } else {
      finish();
    }
  } catch (e) {
    check('integration test body', false, e.stack);
    finish();
  }
}, 400);

function verifyGraphAndStop() {
  const w = dom.window;
  try {
    const nodes = w.__audioNodes || [];
    const ctx = w.__audioCtxs[0];
    const dest = ctx ? ctx.destination : null;
    /* oscillators created during playback = scheduled notes.
     * Only check voices still sounding at check time (stop time in the
     * future): the drone toggled off by the D-shortcut test has already
     * "finished" and had its gain disconnected after fade-out, by design. */
    const now = ctx ? ctx.currentTime : 0;
    const oscs = nodes.filter(n => n.frequency && n._started &&
      (n._stopAt === undefined || n._stopAt > now));
    check('guitar/bass notes scheduled during playback', oscs.length > 0, oscs.length);
    /* every started oscillator must reach the destination through the graph */
    function reachesDest(n, seen) {
      if (!n || !n._out) return false;
      if (seen.has(n)) return false;
      seen.add(n);
      for (const dst of n._out) {
        if (dst === dest) return true;
        if (reachesDest(dst, seen)) return true;
      }
      return false;
    }
    const unreachable = oscs.filter(o => !reachesDest(o, new Set()));
    check('all scheduled notes wired to destination (no silent voices)',
      unreachable.length === 0, unreachable.length + ' unreachable of ' + oscs.length);
    /* stop playback */
    w.document.getElementById('playBtn').click();
    check('transport stopped after second click', w.SA.Audio.transport.running === false);
  } catch (e) {
    check('graph verification', false, e.message);
  }
  finish();
}

function finish() {
  console.log(fails === 0 ? '\nALL DOM TESTS PASSED' : `\n${fails} DOM TEST(S) FAILED`);
  process.exit(fails === 0 ? 0 : 1);
}