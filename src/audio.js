/* ============================================================
 * Ultimate Guitar Scale & Arpeggio Practice Studio
 * audio.js — 100% offline Web Audio engine
 *   • lookahead scheduler locked to AudioContext.currentTime
 *   • exact Straight/Swing timing math (8ths + 16ths)
 *   • guitar synth tones, bass synth tones, drone, metronome
 *   • per-channel mixer (Master / Guitar / Bass / Drone / Metronome)
 * ============================================================ */
window.SA = window.SA || {};

(function (SA) {
  'use strict';

  var ctx = null;
  var master = null;            // master gain -> destination
  var channels = {};            // name -> GainNode
  var noiseBuffer = null;

  /* ---------- channel definitions ---------- */
  var CHANNELS = ['master', 'guitar', 'bass', 'drone', 'metronome'];

  /* Mixer defaults — single source of truth, also used by resetMixer() */
  var MIXER_DEFAULTS = { master: 0.9, guitar: 0.85, bass: 0.8, drone: 0.4, metronome: 0.9 };

  /* Mixer state: { channel: { vol: 0..1, muted: bool } } */
  var mixer = {
    master:    { vol: MIXER_DEFAULTS.master,    muted: false },
    guitar:    { vol: MIXER_DEFAULTS.guitar,    muted: false },
    bass:      { vol: MIXER_DEFAULTS.bass,      muted: false },
    drone:     { vol: MIXER_DEFAULTS.drone,     muted: false },
    metronome: { vol: MIXER_DEFAULTS.metronome, muted: false }
  };

  function resetMixer() {
    CHANNELS.forEach(function (name) {
      if (!mixer[name]) return;
      mixer[name].vol = MIXER_DEFAULTS[name];
      mixer[name].muted = false;
    });
    applyMixer();
  }

  /* ---------- context / graph ---------- */

  function ensureContext() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      /* v1.5.19: never throw when WebAudio is unavailable — return null and
       * let callers degrade silently (the app already guards on truthiness). */
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = mixer.master.muted ? 0 : mixer.master.vol;
        master.connect(ctx.destination);
        CHANNELS.forEach(function (name) {
          if (name === 'master') return;
          var g = ctx.createGain();
          g.gain.value = mixer[name].muted ? 0 : mixer[name].vol;
          g.connect(master);
          channels[name] = g;
        });
        noiseBuffer = makeNoiseBuffer();
      } catch (e) {
        ctx = null;
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      /* v1.5.19: resume() can reject (autoplay policy, closing tab) — swallow
       * the rejection so it never becomes an unhandled promise rejection. */
      var p = ctx.resume();
      if (p && p.catch) p.catch(function () {});
    }
    return ctx;
  }

  function makeNoiseBuffer() {
    var len = Math.floor(ctx.sampleRate * 1.0);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function applyMixer() {
    if (!ctx) return;
    var t = ctx.currentTime;
    master.gain.setTargetAtTime(mixer.master.muted ? 0 : mixer.master.vol, t, 0.02);
    CHANNELS.forEach(function (name) {
      if (name === 'master' || !channels[name]) return;
      var ch = mixer[name];
      channels[name].gain.setTargetAtTime(ch.muted ? 0 : ch.vol, t, 0.02);
    });
  }

  /* ---------- tone builders ----------
   * Each returns a function (freq, time, dur, vel) that schedules one note
   * into the given channel. All synthesis is generated live — no samples. */

  var GUITAR_TONES = {
    clean:  'Clean Electric',
    jazz:   'Warm Jazz',
    pluck:  'Acoustic Pluck',
    od:     'Light Overdrive',
    synth:  'Synth Lead'
  };

  var BASS_TONES = {
    finger:  'Fingered P-Bass',
    picked:  'Picked Bass',
    upright: 'Upright / Sub'
  };

  var METRO_TONES = {
    wood:  'Woodblock',
    click: 'Crisp Click',
    rim:   'Rimshot',
    hat:   'Hi-Hat',
    beep:  'Soft Beep'
  };

  /* Generic pluck chain: osc(s) -> filter -> shaper? -> ampEnv -> channel */
  function pluckVoice(freq, time, dur, vel, opts) {
    var o = opts || {};
    var amp = ctx.createGain();
    var peak = Math.max(0.0001, vel);
    amp.gain.setValueAtTime(0.0001, time);
    amp.gain.exponentialRampToValueAtTime(peak, time + (o.attack || 0.004));
    amp.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    amp.connect(o.dest);

    var filter = ctx.createBiquadFilter();
    filter.type = o.filterType || 'lowpass';
    filter.frequency.setValueAtTime(o.filterFreq || 4000, time);
    if (o.filterEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(80, o.filterEnd), time + dur);
    filter.Q.value = o.filterQ || 0.8;
    /* NOTE: the filter is connected to its next stage (body/shaper or the
     * amp envelope) at the END of this function. Connecting it here and
     * calling disconnect() later would sever the whole signal path. */

    var oscs = [];
    (o.oscs || [{ type: 'triangle', mult: 1, gain: 1 }]).forEach(function (spec) {
      var osc = ctx.createOscillator();
      osc.type = spec.type;
      osc.frequency.setValueAtTime(freq * spec.mult, time);
      if (spec.detune) osc.detune.setValueAtTime(spec.detune, time);
      var g = ctx.createGain();
      g.gain.value = spec.gain;
      osc.connect(g); g.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.05);
      oscs.push(osc);
    });

    /* Optional tone-shaping stages, wired IN SERIES between the filter and
     * the amp envelope. Never call disconnect() here — it would cut every
     * outgoing connection of the filter (including this new chain) and the
     * voice would be silent. Chain: oscs -> filter -> [body] -> [shaper]
     * -> amp (envelope) -> dest channel. */
    var chain = filter;
    if (o.body) {
      var bpf = ctx.createBiquadFilter();
      bpf.type = 'peaking';
      bpf.frequency.value = o.bodyFreq || 220;
      bpf.Q.value = 1.2;
      bpf.gain.value = 5;
      chain.connect(bpf);
      chain = bpf;
    }
    if (o.shaper) {
      var ws = ctx.createWaveShaper();
      ws.curve = makeDistortionCurve(o.shaper);
      ws.oversample = '2x';
      chain.connect(ws);
      chain = ws;
    }
    chain.connect(amp);
    return { oscs: oscs, amp: amp };
  }

  function makeDistortionCurve(amount) {
    var n = 1024, curve = new Float32Array(n), deg = Math.PI / 180;
    for (var i = 0; i < n; i++) {
      var x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  /* Karplus-Strong-ish acoustic pluck: noise burst through a decaying
   * comb-ish filter chain + triangle body. Fast, convincing, no samples. */
  function acousticPluck(freq, time, dur, vel) {
    var src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(8000, freq * 2.2);
    bp.Q.value = 1.4;
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(9000, freq * 6), time);
    lp.frequency.exponentialRampToValueAtTime(Math.max(200, freq * 1.5), time + dur * 0.7);
    var amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, time);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, vel), time + 0.003);
    amp.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(bp); bp.connect(lp); lp.connect(amp); amp.connect(channels.guitar);
    src.start(time, Math.random() * 0.5);
    src.stop(time + dur + 0.05);

    /* body oscillators for pitch definition */
    var body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(freq, time);
    var bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, time);
    bg.gain.exponentialRampToValueAtTime(vel * 0.5, time + 0.005);
    bg.gain.exponentialRampToValueAtTime(0.0001, time + dur * 0.8);
    body.connect(bg); bg.connect(channels.guitar);
    body.start(time); body.stop(time + dur + 0.05);
  }

  function playGuitarNote(freq, time, dur, vel, tone) {
    /* v1.5.19: ensureContext() every call (not just when ctx is missing) so an
     * already-created SUSPENDED context is always resumed; bail out silently
     * when WebAudio is unavailable instead of throwing on null ctx. */
    if (!ensureContext()) return;
    if (mixer.guitar.muted) return;
    dur = Math.max(0.08, dur);
    vel = Math.min(1, Math.max(0.05, vel));
    switch (tone) {
      case 'jazz':
        pluckVoice(freq, time, dur, vel * 0.9, {
          dest: channels.guitar, filterType: 'lowpass', filterFreq: 1600, filterEnd: 500,
          filterQ: 0.6, attack: 0.01,
          oscs: [{ type: 'sine', mult: 1, gain: 1 }, { type: 'triangle', mult: 2, gain: 0.18 }]
        });
        break;
      case 'pluck':
        acousticPluck(freq, time, dur, vel);
        break;
      case 'od':
        pluckVoice(freq, time, dur, vel * 0.85, {
          dest: channels.guitar, filterType: 'lowpass', filterFreq: 3200, filterEnd: 900,
          filterQ: 1.1, attack: 0.003, shaper: 18,
          oscs: [{ type: 'sawtooth', mult: 1, gain: 0.7 }, { type: 'triangle', mult: 1, gain: 0.5, detune: 6 }]
        });
        break;
      case 'synth':
        pluckVoice(freq, time, dur, vel * 0.8, {
          dest: channels.guitar, filterType: 'lowpass', filterFreq: 5200, filterEnd: 1400,
          filterQ: 1.4, attack: 0.006,
          oscs: [{ type: 'sawtooth', mult: 1, gain: 0.55 }, { type: 'triangle', mult: 1, gain: 0.65, detune: -6 }]
        });
        break;
      case 'clean':
      default:
        pluckVoice(freq, time, dur, vel, {
          dest: channels.guitar, filterType: 'lowpass', filterFreq: 4200, filterEnd: 1100,
          filterQ: 0.7, body: true, bodyFreq: 240,
          oscs: [{ type: 'triangle', mult: 1, gain: 1 }, { type: 'sine', mult: 2, gain: 0.12 }]
        });
        break;
    }
  }

  function playBassNote(freq, time, dur, vel, tone) {
    if (!ensureContext()) return;   /* v1.5.19: see playGuitarNote */
    if (mixer.bass.muted) return;
    dur = Math.max(0.1, dur);
    vel = Math.min(1, Math.max(0.05, vel));
    switch (tone) {
      case 'picked':
        pluckVoice(freq, time, dur, vel, {
          dest: channels.bass, filterType: 'lowpass', filterFreq: 2400, filterEnd: 500,
          filterQ: 1.6, attack: 0.002,
          oscs: [{ type: 'sawtooth', mult: 1, gain: 0.8 }, { type: 'square', mult: 1, gain: 0.25 }]
        });
        break;
      case 'upright':
        pluckVoice(freq, time, dur, vel * 0.95, {
          dest: channels.bass, filterType: 'lowpass', filterFreq: 900, filterEnd: 220,
          filterQ: 0.9, attack: 0.012,
          oscs: [{ type: 'sine', mult: 1, gain: 1 }, { type: 'triangle', mult: 2, gain: 0.3 }, { type: 'sine', mult: 3, gain: 0.08 }]
        });
        break;
      case 'finger':
      default:
        pluckVoice(freq, time, dur, vel, {
          dest: channels.bass, filterType: 'lowpass', filterFreq: 1500, filterEnd: 350,
          filterQ: 1.0, attack: 0.006,
          oscs: [{ type: 'sine', mult: 1, gain: 1 }, { type: 'triangle', mult: 1, gain: 0.45 }, { type: 'sawtooth', mult: 1, gain: 0.12 }]
        });
        break;
    }
  }

  /* ---------- metronome ---------- */

  function playMetroTick(time, accent, tone, feel) {
    if (!ensureContext()) return;   /* v1.5.19: see playGuitarNote */
    if (mixer.metronome.muted) return;
    var vel = accent ? 1.0 : 0.55;
    switch (tone) {
      case 'click': {
        var o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = accent ? 2200 : 1600;
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, time);
        g.gain.exponentialRampToValueAtTime(0.85 * vel, time + 0.001);
        g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
        o.connect(g); g.connect(channels.metronome);
        o.start(time); o.stop(time + 0.08);
        break;
      }
      case 'rim': {
        var n = ctx.createBufferSource();
        n.buffer = noiseBuffer;
        var bp = ctx.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 6;
        var g2 = ctx.createGain();
        g2.gain.setValueAtTime(0.0001, time);
        g2.gain.exponentialRampToValueAtTime(0.9 * vel, time + 0.001);
        g2.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
        n.connect(bp); bp.connect(g2); g2.connect(channels.metronome);
        /* v1.5.18: cap the random read offset at half the 1.0s noise buffer —
         * an offset near 1.0 truncated the click against the buffer end. */
        n.start(time, Math.random() * 0.5); n.stop(time + 0.1);
        break;
      }
      case 'hat': {
        var n2 = ctx.createBufferSource();
        n2.buffer = noiseBuffer;
        var hp = ctx.createBiquadFilter();
        hp.type = 'highpass'; hp.frequency.value = 7000;
        var g3 = ctx.createGain();
        var dec = accent ? 0.09 : 0.045;
        g3.gain.setValueAtTime(0.0001, time);
        g3.gain.exponentialRampToValueAtTime(0.85 * vel, time + 0.001);
        g3.gain.exponentialRampToValueAtTime(0.0001, time + dec);
        n2.connect(hp); hp.connect(g3); g3.connect(channels.metronome);
        n2.start(time, Math.random() * 0.5); n2.stop(time + dec + 0.05);
        break;
      }
      case 'beep': {
        var o2 = ctx.createOscillator();
        o2.type = 'sine';
        o2.frequency.value = accent ? 1320 : 880;
        var g4 = ctx.createGain();
        g4.gain.setValueAtTime(0.0001, time);
        g4.gain.exponentialRampToValueAtTime(0.7 * vel, time + 0.004);
        g4.gain.setValueAtTime(0.7 * vel, time + 0.05);
        g4.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
        o2.connect(g4); g4.connect(channels.metronome);
        o2.start(time); o2.stop(time + 0.12);
        break;
      }
      case 'wood':
      default: {
        var o3 = ctx.createOscillator();
        o3.type = 'sine';
        o3.frequency.setValueAtTime(accent ? 1150 : 820, time);
        o3.frequency.exponentialRampToValueAtTime(accent ? 900 : 640, time + 0.03);
        var g5 = ctx.createGain();
        g5.gain.setValueAtTime(0.0001, time);
        g5.gain.exponentialRampToValueAtTime(0.9 * vel, time + 0.002);
        g5.gain.exponentialRampToValueAtTime(0.0001, time + 0.07);
        o3.connect(g5); g5.connect(channels.metronome);
        o3.start(time); o3.stop(time + 0.1);
        break;
      }
    }
  }

  /* ---------- drone ---------- */

  var droneNodes = null;   // { oscs, gain }
  var droneRootPc = 0;
  var droneVoicing = 'root';
  var droneTone = 'saw';
  var droneOn = false;

  var DRONE_INTERVALS = {
    root:  [0],
    power: [0, 7],
    pad:   [0, 7, 12, 16]   /* root, 5th, octave, major 3rd an octave up */
  };

  /* Drone timbres. Each tone describes how to voice every note of the chosen
   * voicing: base waveform + per-note gain + lowpass cutoff, optional detune
   * spread (ensemble shimmer) and optional additive harmonics (drawbar organ).
   * `hGains` parallels `harmonics` (multipliers of the note's base gain). */
  var DRONE_TONES = {
    saw:      { label: 'Sawtooth (bright)',   wave: 'sawtooth', gain: 0.16, lp: 1200, detune: 0 },
    soft:     { label: 'Soft sine',           wave: 'sine',     gain: 0.26, lp: 2600, detune: 0 },
    triangle: { label: 'Triangle (warm)',     wave: 'triangle', gain: 0.24, lp: 1800, detune: 0 },
    organ:    { label: 'Drawbar organ',       wave: 'sine',     gain: 0.11, lp: 3400, detune: 0,
                harmonics: [1, 2, 3, 4], hGains: [1, 0.55, 0.4, 0.28] },
    strings:  { label: 'Strings (ensemble)',  wave: 'sawtooth', gain: 0.10, lp: 1500, detune: 7,
                /* v1.5.18: explicit two-voice ensemble. With the old default
                 * harmonics [1], hi === 0 was the only partial, so every note
                 * spawned ONE sawtooth detuned -7c — a uniformly flat drone,
                 * not an ensemble. Two unit harmonics spawn the symmetric
                 * -7c/+7c pair per note (mean detune 0); refreshDroneRoot
                 * retunes both via the note-major j -> (i, hi) layout. */
                harmonics: [1, 1], hGains: [0.65, 0.65] }
  };

  function droneFreqs(rootPc) {
    var baseMidi = 48 + rootPc; /* C3-range root */
    /* v1.5.18: fall back to the root voicing for an unknown voicing name so a
     * stale/garbage persisted value can't crash drone start-up. */
    var intervals = DRONE_INTERVALS[droneVoicing] || DRONE_INTERVALS.root;
    return intervals.map(function (iv) {
      return SA.Theory.midiToFreq(baseMidi + iv);
    });
  }

  function startDrone() {
    if (!ensureContext()) return;   /* v1.5.19: see playGuitarNote */
    stopDroneNodes(true);
    var tone = DRONE_TONES[droneTone] || DRONE_TONES.saw;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 0.6); /* smooth fade-in */
    /* lowpass so the drone sits under everything.
     * Chain: oscs -> og -> lp -> g -> drone channel. Built once, up front —
     * no disconnect()/rewire step (that severed the signal and silenced it). */
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = tone.lp;
    lp.connect(g);
    g.connect(channels.drone);
    var harmonics = tone.harmonics || [1];
    var hGains = tone.hGains || null;
    var oscs = [];
    droneFreqs(droneRootPc).forEach(function (f, i) {
      harmonics.forEach(function (mult, hi) {
        var o = ctx.createOscillator();
        o.type = tone.wave;
        o.frequency.value = f * mult;
        var og = ctx.createGain();
        /* upper voicing notes sit a touch quieter than the root (as before);
         * additive harmonics scale off the note's own gain */
        var gain = tone.gain * (hGains ? hGains[hi] : 1) * (i > 0 ? 0.625 : 1);
        og.gain.value = gain;
        /* detune shimmer: ensemble spread on every voice, plus the old gentle
         * alternate-sign detune on the pad voicing's upper notes */
        if (tone.detune) o.detune.value = (hi % 2 ? 1 : -1) * tone.detune;
        else if (droneVoicing === 'pad' && i > 0) o.detune.value = (i % 2 ? 5 : -5);
        o.connect(og); og.connect(lp);
        o.start();
        oscs.push(o);
      });
    });
    droneNodes = { oscs: oscs, gain: g };
  }

  function stopDroneNodes(immediate) {
    if (!droneNodes) return;
    var nodes = droneNodes;
    droneNodes = null;
    var t = ctx ? ctx.currentTime : 0;
    if (!immediate && ctx) {
      nodes.gain.gain.cancelScheduledValues(t);
      nodes.gain.gain.setValueAtTime(nodes.gain.gain.value, t);
      nodes.gain.gain.linearRampToValueAtTime(0.0001, t + 0.4);
    }
    nodes.oscs.forEach(function (o) {
      try { o.stop(immediate ? t : t + 0.5); } catch (e) {}
    });
    setTimeout(function () {
      try { nodes.gain.disconnect(); } catch (e) {}
    }, immediate ? 0 : 600);
  }

  function setDrone(on, rootPc, voicing, tone) {
    if (voicing !== undefined) droneVoicing = voicing;
    if (tone !== undefined) droneTone = tone;
    if (rootPc !== undefined) droneRootPc = rootPc;
    droneOn = on;
    if (on) {
      startDrone();
    } else {
      stopDroneNodes(false);
    }
  }

  /* Switch timbre live: rebuild the oscillator stack if the drone is sounding. */
  function setDroneTone(tone) {
    if (!DRONE_TONES[tone]) return;
    droneTone = tone;
    if (droneOn) startDrone();
  }

  function refreshDroneRoot(rootPc) {
    droneRootPc = rootPc;
    if (droneOn && droneNodes && ctx) {
      /* osc layout is note-major: osc j = note floor(j/H)'s harmonic j%H */
      var tone = DRONE_TONES[droneTone] || DRONE_TONES.saw;
      var harmonics = tone.harmonics || [1];
      var freqs = droneFreqs(rootPc);
      droneNodes.oscs.forEach(function (o, j) {
        var i = Math.floor(j / harmonics.length);
        var hi = j % harmonics.length;
        if (freqs[i] !== undefined) o.frequency.setTargetAtTime(freqs[i] * harmonics[hi], ctx.currentTime, 0.03);
      });
    }
  }

  /* ---------- swing timing math ----------
   * beatDur = seconds per beat. subdivision: 1=quarter, 2=8th, 3=triplet,
   * 4=16th. Returns the time (seconds after beat start) of grid step `step`
   * within a beat, plus its duration in seconds. */

  function swingStepTime(step, subdivision, beatDur, swingOn, ratio) {
    var r = ratio || 2 / 3;
    if (!swingOn) {
      var dur0 = beatDur / subdivision;
      return { t: step * dur0, dur: dur0 };
    }
    if (subdivision === 2) {
      /* 8ths: on-beat at 0, off-beat pushed to ratio*beat */
      if (step === 0) return { t: 0, dur: r * beatDur };
      return { t: r * beatDur, dur: (1 - r) * beatDur };
    }
    if (subdivision === 4) {
      /* 16ths: delay every odd 16th (the "e" and "a") toward the next
       * even 16th — classic swung-16th shuffle. Even 16ths stay on grid. */
      var grid = beatDur / 4;
      var push = (r - 0.5) * grid * 2;
      /* even step rings until the pushed odd step: grid + push = 2r*grid;
       * odd step rings until the next even step: grid - push = 2(1-r)*grid.
       * (The pair always sums to exactly one beat-half, 2*grid.) */
      if (step % 2 === 0) return { t: step * grid, dur: grid + push };
      return { t: step * grid + push, dur: grid - push };
    }
    /* triplets & quarters: no swing applied */
    var dur = beatDur / subdivision;
    return { t: step * dur, dur: dur };
  }

  /* ---------- transport / scheduler ---------- */

  var transport = {
    running: false,
    bpm: 100,
    swing: false,
    swingRatio: 2 / 3,
    subdivision: 2,        /* steps per beat */
    countIn: false,
    metroOn: true,
    metroTone: 'wood',
    metroFeel: 'all',      /* 'all' | 'backbeat' */
    guitarTone: 'clean',
    bassTone: 'finger',
    /* event source set by app.js */
    getEvents: null,       /* (loopIndex) -> [{beat, dur, midi, chan, vel}] */
    loopBeats: 4,
    onLoop: null,          /* (loopIndex) => void, called at each loop boundary */
    onStep: null,          /* ({beat, midi, chan, time}) for fretboard lighting */
    _timer: null,
    _nextStepTime: 0,
    _stepIndex: 0,       /* global step counter (negative = count-in bar when countIn armed) */
    _loopIndex: 0,
    _startTime: 0
  };

  var LOOKAHEAD_MS = 25;
  var SCHEDULE_AHEAD = 0.12; /* seconds */

  function beatDur() { return 60 / transport.bpm; }

  function stepsPerBar() { return transport.loopBeats * transport.subdivision; }

  function start(overrides) {
    /* v1.5.19: bail out when WebAudio is unavailable — the old bare call
     * crashed on `ctx.currentTime` below when context creation failed. */
    if (!ensureContext()) return;
    if (overrides) Object.keys(overrides).forEach(function (k) { transport[k] = overrides[k]; });
    if (transport.running) return;
    transport.running = true;
    /* Count-in: when armed, the global step counter starts one count-in bar
     * BELOW zero. Steps -sub*4 .. -1 are the metronome-only count-in bar and
     * musical step 0 — the first note of loop 0 — lands exactly 4 beats after
     * _startTime. Count-in is thus fully separate from musical loop
     * progression: _loopIndex stays 0 through the count-in and only advances
     * at real loop boundaries (see advanceStep). The old scheme reused loop
     * 0's first bar as the count-in and derived a countOffset from
     * _loopIndex, which flipped 0→1 one bar early in multi-bar loops (the
     * offset then dropped and loop 0's final bar was silently skipped) and
     * fired onLoop(1) right after the count-in bar in 1-bar loops (premature
     * Speed Trainer bump). */
    transport._stepIndex = transport.countIn ? -transport.subdivision * 4 : 0;
    transport._loopIndex = 0;
    /* A fresh play must never reuse the previous run's event cache: settings
     * (scale / key / shape / tuning / pattern …) may have changed while the
     * transport was stopped, and the cache is otherwise only regenerated at
     * loop boundaries — which made Play replay stale notes. */
    transport._eventsForLoop = null;
    transport._startTime = ctx.currentTime + 0.06;
    transport._nextStepTime = transport._startTime;
    transport._timer = setInterval(schedulerTick, LOOKAHEAD_MS);
    schedulerTick();
  }

  function stop() {
    transport.running = false;
    if (transport._timer) { clearInterval(transport._timer); transport._timer = null; }
    /* the event cache belongs to the run that just ended — drop it so a
     * later Play (or any reader) can never observe stale notes */
    transport._eventsForLoop = null;
    stopDroneNodes(false);
  }

  /* Re-anchor the free-running step clock to the beat grid after a GRID change
   * (subdivision) while playing. The scheduler accumulates _nextStepTime with
   * deltas derived from the CURRENT subdivision, but _stepIndex keeps counting
   * from wherever it was. When the subdivision changes mid-run, the old grid's
   * phase survives and the first new notes land off-grid — e.g. switching
   * 16ths→8ths put notes a half-step (one old 16th) off the 8th grid. Re-phase
   * snaps the clock to the next beat boundary beyond the scheduling lookahead
   * (so already-queued notes never collide) and preserves the loop position,
   * so every subsequent note lands squarely on the new grid. */
  function rephase() {
    if (!transport.running || !ctx) return;
    var bd = beatDur();
    var sub = transport.subdivision;
    var loopBeats = transport.loopBeats;
    if (!(bd > 0) || !(sub > 0) || !(loopBeats > 0)) return;
    var now = ctx.currentTime;
    var elapsedBeats = (now - transport._startTime) / bd;
    var horizonBeats = SCHEDULE_AHEAD / bd;
    var nextBeat = Math.ceil(elapsedBeats + horizonBeats + 1e-6);
    /* Count-in awareness: musical step 0 sits at beat 4 when a count-in is
     * armed, so the musical beat at snapped beat `nextBeat` is nextBeat - 4.
     * _startTime is NEVER re-anchored here, so a subdivision change
     * mid-count-in still starts the music exactly 4 beats after it, and the
     * musical _loopIndex/_stepIndex stay accurate once the count-in ends. */
    var musicalBeat = transport.countIn ? nextBeat - 4 : nextBeat;
    if (musicalBeat < 0) {
      /* still inside the count-in bar: keep the (negative) step clock on the
       * new grid at the snapped beat, loop index stays 0 */
      transport._loopIndex = 0;
      transport._stepIndex = sub * musicalBeat;
    } else {
      /* Keep _loopIndex consistent with the musical step index: a loop spans
       * loopBeats beats, and the musical step at the top of musical beat `m`
       * is sub*m. */
      transport._loopIndex = Math.floor(musicalBeat / loopBeats);
      transport._stepIndex = sub * musicalBeat;
    }
    transport._nextStepTime = transport._startTime + nextBeat * bd;
    transport._eventsForLoop = null;
  }

  /* Change tempo WITHOUT breaking the beat clock. The scheduler accumulates
   * _nextStepTime with deltas from the current beatDur(), but everything else
   * (rephase(), transportBeatPosition(), the cycle banner) derives the beat
   * position from (_startTime, bd). Simply swapping transport.bpm would make
   * those readers jump by the tempo delta — and the NEXT re-phase would then
   * snap the sequence to the wrong beat. So re-anchor _startTime at the moment
   * of the change: the current beat position maps to the same instant under
   * the new duration, and all readers stay continuous. Already-queued notes
   * (≤ SCHEDULE_AHEAD ahead) keep their old times; the new tempo applies from
   * the next step. */
  function setTempo(bpm) {
    if (!(bpm > 0)) return;
    if (transport.running && ctx) {
      var oldBd = beatDur();
      var now = ctx.currentTime;
      var curBeat = oldBd > 0 ? (now - transport._startTime) / oldBd : 0;
      transport.bpm = bpm;
      transport._startTime = now - curBeat * beatDur();
    } else {
      transport.bpm = bpm;
    }
  }

  function schedulerTick() {
    if (!transport.running || !ctx) return;
    /* v1.5.19: catch-up guard. After tab sleep / timer throttling,
     * _nextStepTime can lag far behind ctx.currentTime and the loop below
     * would synchronously schedule hundreds of stale past steps — an
     * oscillator storm plus onLoop-driven tempo ramps slamming BPM to the
     * ceiling. Re-anchor the clock onto the beat grid and skip this tick
     * instead (the next tick schedules from the rephased time). */
    if (ctx.currentTime - transport._nextStepTime > Math.max(1.0, 2 * beatDur())) {
      rephase();
      return;
    }
    while (transport._nextStepTime < ctx.currentTime + SCHEDULE_AHEAD) {
      scheduleStep(transport._stepIndex, transport._nextStepTime);
      advanceStep();
    }
  }

  function advanceStep() {
    var bd = beatDur();
    var sub = transport.subdivision;
    /* Floor-based decomposition so the negative count-in steps stay on the
     * grid: beatIdx counts real beats from _startTime (count-in beats are
     * negative) and step-in-beat is always in [0, sub). */
    var beatIdx = Math.floor(transport._stepIndex / sub);
    var stepInBeat = transport._stepIndex - beatIdx * sub;
    var nextBeatIdx = Math.floor((transport._stepIndex + 1) / sub);

    /* time until next step depends on swing placement */
    var cur = swingStepTime(stepInBeat, sub, bd, transport.swing, transport.swingRatio);
    if (nextBeatIdx !== beatIdx) {
      /* crossing into the next beat: the next step lands on the next beat's
       * grid point, i.e. one beat minus the current step's offset */
      transport._nextStepTime += Math.max(0.02, bd - cur.t);
    } else {
      var nxt = swingStepTime(stepInBeat + 1, sub, bd, transport.swing, transport.swingRatio);
      transport._nextStepTime += Math.max(0.02, nxt.t - cur.t);
    }
    transport._stepIndex++;
    /* Loop boundary: ONLY on positive step indices. Negative indices are the
     * count-in bar, and _stepIndex === 0 is the top of musical step 0 — not a
     * boundary. The old raw test (`_stepIndex % stepsPerBar() === 0`) flipped
     * _loopIndex 0→1 one bar early in multi-bar loops (the count-in offset
     * then dropped to 0 and loop 0's final bar was silently skipped) and fired
     * onLoop(1) right after the count-in bar in 1-bar loops (premature Speed
     * Trainer bump). */
    if (transport._stepIndex > 0 && transport._stepIndex % stepsPerBar() === 0) {
      transport._loopIndex++;
      /* clear the event cache so getEvents() regenerates fresh events
       * (random patterns, new cycle order, changed settings) */
      transport._eventsForLoop = null;
      if (transport.onLoop) transport.onLoop(transport._loopIndex);
    }
  }

  function scheduleStep(stepIndex, time) {
    var sub = transport.subdivision;
    var bd = beatDur();
    var totalSteps = stepsPerBar();
    /* Count-in: negative step indices ARE the count-in bar (armed in start()),
     * so musical step 0 is simply stepIndex 0 — no offset arithmetic. The old
     * scheme derived countOffset from (_loopIndex === 0), which dropped to 0
     * when _loopIndex flipped one bar early in multi-bar loops and silently
     * skipped loop 0's final bar. During the count-in bar the metronome still
     * clicks every beat (accents counted from the top of the count-in bar). */
    var inCountInBar = stepIndex < 0;
    var musicalIndex = stepIndex;
    var stepInLoop = ((musicalIndex % totalSteps) + totalSteps) % totalSteps;
    var stepInBeat = stepInLoop % sub;
    var beatInLoop = Math.floor(stepInLoop / sub);
    /* v1.5.19: swingStepTime(..., 1, ...).t is ALREADY in beats (beatDur=1),
     * so dividing by bd double-converted: at 120 BPM an 8th note reported
     * beat 1 instead of 0.5 (beats ran 0,1,1,2,2,... — the cycle banner's
     * live position jumped a whole beat per eighth). */
    var beatPos = beatInLoop + swingStepTime(stepInBeat, sub, 1, transport.swing, transport.swingRatio).t;

    var st = swingStepTime(stepInBeat, sub, bd, transport.swing, transport.swingRatio);
    var noteDur = st.dur;

    /* --- metronome --- */
    if (transport.metroOn) {
      var isBeat = stepInBeat === 0;
      if (inCountInBar) {
        /* count-in bar: click every beat, accented on 1. Beats are counted
         * from the TOP of the count-in bar (0..3); the loop-position modular
         * arithmetic above maps the negative steps elsewhere, so derive the
         * count-in beat number directly from the step index. */
        var countBeat = Math.floor((stepIndex + sub * 4) / sub);
        if (isBeat) playMetroTick(time, countBeat === 0, transport.metroTone, transport.metroFeel);
      } else if (isBeat) {
        var beatNum = beatInLoop; /* 0-based within loop */
        var accent;
        if (transport.metroFeel === 'backbeat') accent = (beatNum === 1 || beatNum === 3);
        else accent = (beatNum === 0);
        playMetroTick(time, accent, transport.metroTone, transport.metroFeel);
      }
    }

    /* --- app events (guitar / bass) --- */
    if (transport.getEvents && !inCountInBar) {
      var events = transport._eventsForLoop || (transport._eventsForLoop = transport.getEvents(transport._loopIndex));
      events.forEach(function (ev) {
        if (ev.step === stepInLoop) {
          var when = time;
          var freq = SA.Theory.midiToFreq(ev.midi);
          /* subtle swing articulation: off-beat (odd subdivision step) notes
           * get a slight velocity accent so swung lines groove like a jazz
           * player lifting the off-beats. Base velocity is lowered a touch
           * so the accented off-beat stays distinct without clipping. */
          var baseVel = ev.chan === 'bass' ? 0.72 : 0.78;
          var swingAccent = (transport.swing && sub === 2 && stepInBeat % 2 === 1) ? 1.15 : 1;
          /* ring for the longer of: the swing slot (seconds) or the event's
           * own duration (beats → seconds). Both operands must be in seconds
           * — comparing noteDur (s) against ev.durBeats (beats) directly made
           * slow tempos (<60 BPM) double-scale the duration and overlap notes. */
          var ringSec = Math.max(noteDur, (ev.durBeats || 0.5) * bd) * 0.92;
          if (ev.chan === 'bass') {
            playBassNote(freq, when, ringSec, Math.min(1, (ev.vel || 0.72) * swingAccent), transport.bassTone);
          } else {
            playGuitarNote(freq, when, ringSec, Math.min(1, (ev.vel || baseVel) * swingAccent), transport.guitarTone);
          }
          if (transport.onStep) transport.onStep({ beat: beatPos, midi: ev.midi, chan: ev.chan || 'guitar', time: when, string: ev.string, fret: ev.fret });
        }
      });
    }
  }

  /* Tap tempo helper (managed by app.js, exposed here for convenience) */
  var tapTimes = [];
  function tap() {
    var now = performance.now();
    tapTimes.push(now);
    if (tapTimes.length > 6) tapTimes.shift();
    /* Keep only taps that follow the previous KEPT tap within 2.5s. The old
     * filter (`i === 0 || now - t < 2500`) always retained the oldest tap and
     * compared every tap against the current one, so a long pause mid-tapping
     * dragged the average toward the stale tap (e.g. taps 0s/1s/6s yielded
     * 10 BPM instead of restarting). A gap > 2.5s now resets the sequence. */
    var kept = [tapTimes[tapTimes.length - 1]];
    for (var i = tapTimes.length - 2; i >= 0; i--) {
      if (kept[0] - tapTimes[i] <= 2500) kept.unshift(tapTimes[i]);
      else break;
    }
    tapTimes = kept;
    if (tapTimes.length < 2) return null;
    var sum = 0;
    for (var j = 1; j < tapTimes.length; j++) sum += tapTimes[j] - tapTimes[j - 1];
    var avg = sum / (tapTimes.length - 1);
    return Math.round(Math.min(240, Math.max(40, 60000 / avg)));
  }

  /* ---------- exports ---------- */
  SA.Audio = {
    CHANNELS: CHANNELS,
    GUITAR_TONES: GUITAR_TONES,
    BASS_TONES: BASS_TONES,
    METRO_TONES: METRO_TONES,
    DRONE_TONES: DRONE_TONES,
    ensureContext: ensureContext,
    applyMixer: applyMixer,
    getMixer: function () { return mixer; },
    setChannel: function (name, patch) {
      if (!mixer[name]) return;
      Object.keys(patch).forEach(function (k) { mixer[name][k] = patch[k]; });
      applyMixer();
    },
    resetMixer: resetMixer,
    playGuitarNote: playGuitarNote,
    playBassNote: playBassNote,
    playMetroTick: playMetroTick,
    setDrone: setDrone,
    setDroneTone: setDroneTone,
    refreshDroneRoot: refreshDroneRoot,
    start: start,
    stop: stop,
    rephase: rephase,
    setTempo: setTempo,
    isRunning: function () { return transport.running; },
    transport: transport,
    tap: tap,
    swingStepTime: swingStepTime,
    beatDur: beatDur
  };
})(window.SA);