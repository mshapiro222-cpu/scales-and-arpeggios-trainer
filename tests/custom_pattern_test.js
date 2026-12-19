/* Functional coverage for the v1.4.0 feature set:
 *   (1) drone tone options (Scales/Arpeggios drone panel)
 *   (2) "include notes below the root" toggle (Scales tab)
 *   (3) custom-pattern editor: pick notes on the fretboard, finalize, loop,
 *       clear — plus per-tab separation and persistence.
 * Runs against the BUILT single-file HTML in jsdom (no real audio). */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const htmlPath = process.env.HTML_PATH || path.join(__dirname, '..', 'Scales_and_Arpeggios.html');
const html = fs.readFileSync(htmlPath, 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  [ok]   ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}

/* minimal AudioContext stub so the page boots without crashing */
function makeAudioStub(w) {
  function param(v) {
    return { value: v || 0, setValueAtTime() { return this; }, cancelScheduledValues() { return this; },
      exponentialRampToValueAtTime() { return this; }, linearRampToValueAtTime() { return this; },
      setTargetAtTime() { return this; } };
  }
  function node(extra) {
    const n = Object.assign({ connect(d) { return d; }, disconnect() {}, start() {}, stop() {} }, extra || {});
    return n;
  }
  class AudioContextStub {
    constructor() { this.currentTime = 0; this.destination = node({}); this.sampleRate = 44100; this.state = 'running'; }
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

function loadDom(store) {
  return new JSDOM(html, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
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
      w.onerror = function (msg) { console.log('PAGE ERROR:', msg); };
    }
  });
}

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  const store = {};
  const dom = loadDom(store);
  const w = dom.window, d = w.document;
  await wait(200); /* let init() run */

  const st = () => w.SA.App.getState();
  const tr = () => w.SA.Audio.transport;
  const T = w.SA.Theory;
  const $ = id => d.getElementById(id);
  function setSel(id, v) { const s = $(id); s.value = v; s.dispatchEvent(new w.Event('change', { bubbles: true })); }
  function setCb(id, v) { const c = $(id); c.checked = v; c.dispatchEvent(new w.Event('change', { bubbles: true })); }
  function clickHit(string, fret) {
    const hit = d.querySelector('#guitarBoard .fb-hit[data-string="' + string + '"][data-fret="' + fret + '"]');
    if (!hit) return false;
    hit.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    return true;
  }

  /* transport.getEvents is wired inside startPlayback(); run it once (start+stop)
   * so we can call getEvents(0) directly to inspect the loop without audio. */
  $('playBtn').click();
  await wait(40);
  $('playBtn').click();
  await wait(20);
  check('transport.getEvents available after priming', typeof tr().getEvents === 'function');

  console.log('\n=== (1) Drone tone options ===');
  const toneSel = $('droneToneSel');
  check('droneToneSel exists', !!toneSel);
  const toneKeys = Object.keys(w.SA.Audio.DRONE_TONES);
  check('at least 3 drone tones', toneKeys.length >= 3, toneKeys);
  check('dropdown lists every tone', toneSel && toneSel.options.length === toneKeys.length,
    toneSel ? toneSel.options.length : 'n/a');
  const vals = toneSel ? Array.from(toneSel.options).map(o => o.value) : [];
  check('option values match DRONE_TONES keys', JSON.stringify(vals.sort()) === JSON.stringify(toneKeys.slice().sort()), vals);
  check('default tone is a valid key', toneKeys.indexOf(st().droneTone) >= 0, st().droneTone);
  setSel('droneToneSel', 'organ');
  check('changing tone updates state.droneTone', st().droneTone === 'organ', st().droneTone);
  /* v1.5.22: persistence removed — the tone choice must NOT be written anywhere */
  check('tone choice NOT persisted (nothing written to localStorage)',
    Object.keys(store).length === 0, Object.keys(store));
  setSel('droneToneSel', 'saw');

  console.log('\n=== (2) Below-root toggle (scales) ===');
  check('belowRootCb exists on scales tab', !!$('belowRootCb'));
  const semis = [0, 2, 4, 5, 7, 9, 11]; /* C major */
  const offShapes = T.scaleShapes('standard', 0, semis, 4, false);
  const onShapes = T.scaleShapes('standard', 0, semis, 4, true);
  /* Compare by PITCH per shape: duplicate-pitch unisons may be represented by
   * a different (string,fret) cell in each mode, but the pitch sets must nest
   * (root-up ⊆ below-root) and each below-root shape must be a clean run. */
  let superset = true, hasExtra = false, ordered = true, deduped = true, onlyScale = true, sameCount = true;
  if (offShapes.length !== onShapes.length) sameCount = false;
  for (let i = 0; i < onShapes.length; i++) {
    const oOff = offShapes[i].positions, oOn = onShapes[i].positions;
    const offP = oOff.map(p => p.midi), onP = oOn.map(p => p.midi);
    offP.forEach(m => { if (onP.indexOf(m) < 0) superset = false; });
    onP.forEach(m => { if (offP.indexOf(m) < 0) hasExtra = true; });
    for (let j = 1; j < oOn.length; j++) if (oOn[j].midi < oOn[j - 1].midi) ordered = false;
    if (new Set(onP).size !== onP.length) deduped = false;
    oOn.forEach(p => { if (semis.indexOf(p.pc) < 0) onlyScale = false; });
  }
  check('same shape count either way', sameCount, { off: offShapes.length, on: onShapes.length });
  check('below-root run is a superset of the root-up run (by pitch)', superset);
  check('below-root adds notes below the root', hasExtra);
  check('below-root run contains only scale tones', onlyScale);
  check('each below-root shape is ascending & deduped by pitch', ordered && deduped);
  setCb('belowRootCb', true);
  check('checkbox updates state.belowRoot', st().belowRoot === true, st().belowRoot);
  setCb('belowRootCb', false);
  check('checkbox unchecks back to false', st().belowRoot === false);

  console.log('\n=== (3) Custom-pattern editor ===');
  /* enter edit mode */
  $('customBtn').click();
  check('edit mode sets patternEdit', st().patternEdit === true);
  check('button switches to Done', $('customBtn').textContent.indexOf('Done') >= 0, $('customBtn').textContent);
  check('shape selector disabled while editing', $('shapeSel').disabled === true);
  check('hint shown in edit mode', $('customHint').textContent.length > 0, $('customHint').textContent);

  /* pick three notes: low E 3rd fret (G2), A 2nd fret (B2), D open (D3) */
  const picks = [[0, 3], [1, 2], [2, 0]];
  let allClicked = true;
  picks.forEach(p => { if (!clickHit(p[0], p[1])) allClicked = false; });
  check('all three fret clicks landed', allClicked);
  const cp = st().customPatternScales;
  check('pattern stored on scales key', Array.isArray(cp) && cp.length === 3, cp);
  if (cp) {
    const expected = picks.map(p => ({ string: p[0], fret: p[1], midi: T.midiForPosition('standard', p[0], p[1]) }));
    const match = expected.every(e => cp.some(c => c.string === e.string && c.fret === e.fret && c.midi === e.midi));
    check('picked notes carry correct string/fret/midi', match, cp);
    check('pattern sorted low->high', cp.every((c, i) => i === 0 || c.midi >= cp[i - 1].midi), cp.map(c => c.midi));
  }
  /* selected notes get the .sel highlight */
  const selNote = d.querySelector('#guitarBoard .fb-note[data-string="0"][data-fret="3"]');
  check('picked note rendered with .sel class', selNote && selNote.classList.contains('sel'));

  /* unpick one note */
  clickHit(1, 2);
  check('clicking a picked note unpicks it', st().customPatternScales.length === 2, st().customPatternScales.length);
  clickHit(1, 2); /* pick it back */
  check('clicking again re-picks it', st().customPatternScales.length === 3);

  /* finalize */
  $('customBtn').click();
  check('Done exits edit mode', st().patternEdit === false);
  check('pattern persists after Done', st().customPatternScales && st().customPatternScales.length === 3);
  check('Clear button now visible', $('customClearBtn').style.display !== 'none');
  check('shape selector stays disabled with live pattern', $('shapeSel').disabled === true);

  /* the loop now plays exactly the custom pattern */
  const evs = tr().getEvents(0).filter(e => e.chan === 'guitar');
  const midiSeq = evs.map(e => e.midi);
  const wantSeq = st().customPatternScales.map(c => c.midi);
  check('loop events count == picked notes', evs.length === wantSeq.length, { got: midiSeq, want: wantSeq });
  check('loop events == picked midis in order', JSON.stringify(midiSeq) === JSON.stringify(wantSeq), { got: midiSeq, want: wantSeq });

  /* clear */
  $('customClearBtn').click();
  check('Clear removes the pattern', st().customPatternScales === null, st().customPatternScales);
  check('Clear re-enables shape selector', $('shapeSel').disabled === false);
  const evs2 = tr().getEvents(0).filter(e => e.chan === 'guitar');
  check('loop falls back to shape/full-neck after Clear', evs2.length > 0 && evs2.length !== 3, evs2.length);

  console.log('\n=== (4) Per-tab separation ===');
  /* build a pattern on scales, then switch to arpeggios and confirm it is NOT shared */
  $('customBtn').click();
  clickHit(0, 3); clickHit(2, 0);
  $('customBtn').click(); /* Done */
  check('scales pattern set', st().customPatternScales && st().customPatternScales.length === 2);
  check('arpeggios pattern still empty', st().customPatternArps === null, st().customPatternArps);
  d.querySelector('[data-tab="arpeggios"]').click();
  await wait(50);
  check('switched to arpeggios tab', st().tab === 'arpeggios');
  check('arpeggios does NOT inherit scales pattern', st().customPatternArps === null);
  const arpEvs = tr().getEvents(0).filter(e => e.chan === 'guitar');
  const scalesMidis = tr().getEvents(0).filter(e => e.chan === 'guitar').map(e => e.midi);
  check('arpeggios loop uses its own (shape) positions', arpEvs.length > 0);
  /* edit mode does not leak across tabs */
  check('edit mode reset on tab switch', st().patternEdit === false);
  d.querySelector('[data-tab="scales"]').click();
  await wait(50);
  check('switched back to scales', st().tab === 'scales');
  check('scales pattern survived tab round-trip', st().customPatternScales && st().customPatternScales.length === 2);
  $('customClearBtn').click();

  console.log('\n=== (5) No persistence across reload ===');
  /* v1.5.22: persistence removed — set pattern + belowRoot + droneTone, then
   * reload: nothing may survive. A stale save sitting in the store (left
   * behind by older versions) must be ignored, not restored. */
  st().customPatternScales = [{ string: 0, fret: 3, midi: T.midiForPosition('standard', 0, 3) }];
  setCb('belowRootCb', true);
  setSel('droneToneSel', 'strings');
  check('settings changes write nothing to localStorage', Object.keys(store).length === 0, Object.keys(store));

  dom.window.close();

  /* stale save from an older version — must be ignored on boot */
  store['sa_studio_settings_v1'] = JSON.stringify({
    customPatternScales: [{ string: 0, fret: 3, midi: T.midiForPosition('standard', 0, 3) }],
    belowRoot: true, droneTone: 'strings'
  });
  const dom2 = loadDom(store);
  const w2 = dom2.window;
  await wait(200);
  const st2 = w2.SA.App.getState();
  check('reload does NOT restore customPatternScales', st2.customPatternScales === null, st2.customPatternScales);
  check('reload does NOT restore belowRoot', st2.belowRoot === false, st2.belowRoot);
  check('reload does NOT restore droneTone', st2.droneTone === 'saw', st2.droneTone);
  check('stale save leaves no pattern UI (Clear hidden)', w2.document.getElementById('customClearBtn').style.display === 'none');
  delete store['sa_studio_settings_v1']; /* back to an empty store for section (6) */

  console.log('\n=== (6) Reset-to-defaults clears the new keys ===');
  const w2d = w2.document;
  const $2 = id => w2d.getElementById(id);
  /* prime the transport so getEvents is wired, then stop */
  $2('playBtn').click();
  await wait(40);
  $2('playBtn').click();
  await wait(20);
  /* mess up: enter edit mode, pick a note, Done (pattern live), bounce tabs */
  $2('customBtn').click();
  check('reset test: edit mode active before reset', w2.SA.App.getState().patternEdit === true);
  const hitR = w2d.querySelector('#guitarBoard .fb-hit[data-string="0"][data-fret="3"]');
  hitR.dispatchEvent(new w2.MouseEvent('click', { bubbles: true, cancelable: true }));
  $2('customBtn').click(); /* Done — pattern live */
  w2d.querySelector('[data-tab="cycle"]').click();
  await wait(30);
  w2d.querySelector('[data-tab="scales"]').click();
  await wait(30);
  const stBefore = w2.SA.App.getState();
  check('reset test: pattern live before reset', stBefore.customPatternScales && stBefore.customPatternScales.length >= 1);

  $2('resetBtnScales').click();
  const st3 = w2.SA.App.getState();
  check('reset clears customPatternScales', st3.customPatternScales === null, st3.customPatternScales);
  check('reset clears patternEdit', st3.patternEdit === false);
  check('reset clears belowRoot', st3.belowRoot === false, st3.belowRoot);
  check('reset restores default droneTone', st3.droneTone === 'saw', st3.droneTone);
  check('reset UI: Clear hidden', $2('customClearBtn').style.display === 'none');
  check('reset UI: shape selector re-enabled', $2('shapeSel').disabled === false);
  check('reset UI: hint cleared', $2('customHint').textContent === '', JSON.stringify($2('customHint').textContent));
  check('reset UI: belowRootCb unchecked', $2('belowRootCb').checked === false);
  check('reset UI: droneToneSel back to saw', $2('droneToneSel').value === 'saw', $2('droneToneSel').value);
  /* v1.5.22: nothing is persisted, so the reset must not write anything either */
  check('reset writes nothing to localStorage', Object.keys(store).length === 0, Object.keys(store));
  const evsR = w2.SA.Audio.transport.getEvents(0).filter(e => e.chan === 'guitar');
  check('reset loop falls back to shape/full-neck', evsR.length > 3, evsR.length);
  dom2.window.close();

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail > 0) { console.log('CUSTOM-PATTERN TESTS FAILED'); process.exit(1); }
  console.log('ALL CUSTOM-PATTERN TESTS PASSED');
  process.exit(0);
}

setTimeout(() => { main().catch(e => { console.error('ERR', e); process.exit(2); }); }, 150);