/* ============================================================
 * Ultimate Guitar Scale & Arpeggio Practice Studio
 * bass.js — bassline pattern generator
 *   Root Notes, Root–5th, Walking Bass, Funk/Syncopated,
 *   Arpeggio Follow, Pedal Tone
 * Synced to the active scale / arpeggio / diatonic chord cycle
 * and locked to the active Straight/Swing feel.
 * ============================================================ */
window.SA = window.SA || {};

(function (SA) {
  'use strict';

  var PATTERNS = {
    root:    'Root Notes (Whole/Half)',
    root5:   'Root–5th',
    walk:    'Walking Bass',
    funk:    'Funk / Syncopated',
    follow:  'Arpeggio Follow',
    pedal:   'Pedal Tone'
  };

  /* ---------- helpers ---------- */

  function pcSub(a, b) { return ((a - b) % 12 + 12) % 12; }

  /* Choose a bass-register MIDI for a pitch class near a target range. */
  function bassMidiForPc(pc, low, high) {
    /* search upward from `low` */
    for (var m = low; m <= high + 12; m++) {
      if (m % 12 === pc) return m;
    }
    return low;
  }

  /* Nearest scale tone below/above a pitch class (for walking approach). */
  function nearestScaleTone(pc, scalePcs, direction) {
    var best = null;
    for (var d = 1; d <= 6; d++) {
      var cand = direction > 0 ? (pc + d) % 12 : (pc - d + 12) % 12;
      if (scalePcs[cand]) { best = cand; break; }
    }
    return best;
  }

  /* ---------- pattern generators ----------
   * Each generator returns an array of events for ONE bar:
   *   { step, durBeats, midi, chan:'bass', vel }
   * step is in subdivision steps (0 .. loopBeats*subdivision-1).
   * `ctx` = {
   *   rootPc, scalePcs (obj pc->true), arpSemis (obj or null),
   *   chord: {rootPc, semis} | null,   // diatonic cycle current chord
   *   loopBeats, subdivision, swing, swingRatio, pattern
   * } */

  function generateBar(ctx) {
    /* v1.5.20: own-property check — a pattern name like 'toString' or
     * 'constructor' would otherwise resolve through the prototype chain to
     * a non-function (or crash), instead of falling back to the root bar. */
    var gen = Object.prototype.hasOwnProperty.call(GENERATORS, ctx.pattern)
      ? GENERATORS[ctx.pattern]
      : GENERATORS.root;
    return gen(ctx);
  }

  var GENERATORS = {

    /* Root Notes: whole note on beat 1; if 2+ bars, alternate half notes
     * root / 5th on beats 3. Follows the diatonic chord root in cycle mode. */
    root: function (c) {
      var out = [];
      var rootPc = c.chord ? c.chord.rootPc : c.rootPc;
      var rootMidi = bassMidiForPc(rootPc, 28, 43);
      var fifthMidi = bassMidiForPc((rootPc + 7) % 12, 28, 43);
      if (c.loopBeats >= 2) {
        out.push({ step: 0, durBeats: 2, midi: rootMidi, chan: 'bass', vel: 0.9 });
        out.push({ step: c.subdivision * 2, durBeats: 1, midi: fifthMidi, chan: 'bass', vel: 0.7 });
        out.push({ step: c.subdivision * 3, durBeats: 1, midi: rootMidi, chan: 'bass', vel: 0.8 });
      } else {
        out.push({ step: 0, durBeats: c.loopBeats, midi: rootMidi, chan: 'bass', vel: 0.9 });
      }
      return out;
    },

    /* Root–5th: alternating root and 5th, half notes (or quarters on 1 bar). */
    root5: function (c) {
      var out = [];
      var rootPc = c.chord ? c.chord.rootPc : c.rootPc;
      var rootMidi = bassMidiForPc(rootPc, 28, 43);
      var fifthMidi = bassMidiForPc((rootPc + 7) % 12, 28, 43);
      var beats = c.loopBeats;
      var per = beats >= 4 ? 1 : beats / 2;
      for (var b = 0; b < beats; b += per) {
        out.push({
          step: Math.round(b * c.subdivision),
          durBeats: per,
          midi: (b / per) % 2 === 0 ? rootMidi : fifthMidi,
          chan: 'bass',
          vel: (b / per) % 2 === 0 ? 0.9 : 0.75
        });
      }
      return out;
    },

    /* Walking Bass: quarter notes. Chord tones on strong beats; scale/chromatic
     * approach notes into the next chord root on beats 2 & 4 (swing-aware). */
    walk: function (c) {
      var out = [];
      var beats = c.loopBeats;
      var sub = c.subdivision;
      var chordRoot = c.chord ? c.chord.rootPc : c.rootPc;
      /* Chord tones for this bar: the bar's own chord in cycle mode; the
       * active arpeggio's tones on the arpeggios tab; otherwise derive them
       * from the scale's pitch classes relative to the root — never assume a
       * dominant 7th when no chord is attached (that painted every diatonic
       * chord as a 7th chord and walked the wrong strong beats). */
      var semis;
      if (c.chord) semis = c.chord.semis;
      else if (c.arpSemis) semis = c.arpSemis;
      else {
        semis = Object.keys(c.scalePcs || {}).map(function (pc) {
          return pcSub(+pc, chordRoot);
        });
        if (!semis.length) semis = [0, 4, 7, 10];
      }
      var chordTones = {};
      semis.forEach(function (s) {
        chordTones[(chordRoot + s) % 12] = true;
      });
      /* next chord root for approach target (diatonic cycle) */
      var nextRoot = c.nextChordRoot !== undefined ? c.nextChordRoot : chordRoot;
      var scalePcs = c.scalePcs || {};
      var prevMidi = bassMidiForPc(chordRoot, 28, 43);

      for (var b = 0; b < beats; b++) {
        var step = b * sub;
        var midi;
        var vel = 0.85;
        if (b === 0) {
          midi = bassMidiForPc(chordRoot, 28, 43);
        } else if (b % 2 === 0) {
          /* strong beat: chord tone (root, 3rd, 5th, 7th cycle) */
          var tones = Object.keys(chordTones).map(Number);
          /* pick a tone a comfortable interval from previous */
          var best = null, bestDist = 99;
          tones.forEach(function (pc) {
            var m = bassMidiForPcNear(pc, prevMidi, 28, 45);
            var d = Math.abs(m - prevMidi);
            if (d > 0 && d < bestDist) { bestDist = d; best = m; }
          });
          midi = best !== null ? best : bassMidiForPc(chordRoot, 28, 43);
        } else {
          /* weak beat: approach the next chord root from below/above via
           * scale tone or chromatic passing tone */
          var target = bassMidiForPcNear(nextRoot, prevMidi, 28, 45);
          var below = target - 1;
          var belowPc = below % 12;
          if (scalePcs[belowPc]) {
            midi = below; /* scale approach from below */
          } else {
            var above = target + 1;
            if (scalePcs[above % 12] && Math.abs(above - prevMidi) <= 2) {
              midi = above; /* scale approach from above */
            } else {
              midi = below; /* chromatic approach */
            }
          }
          vel = 0.7;
        }
        out.push({ step: step, durBeats: 1, midi: midi, chan: 'bass', vel: vel });
        prevMidi = midi;
      }
      return out;
    },

    /* Funk / Syncopated: 16th-grid octave bounce with syncopated accents. */
    funk: function (c) {
      var out = [];
      var sub = c.subdivision;
      var beats = c.loopBeats;
      var rootPc = c.chord ? c.chord.rootPc : c.rootPc;
      var rootMidi = bassMidiForPc(rootPc, 28, 43);
      var octMidi = rootMidi + 12;
      /* Cell expressed in 16th-note slots within one beat: slot 0 = the
       * downbeat, slot 2 = the "&", slot 3 = the "a" leading into the next
       * beat. A slot is used only when it lands exactly on the active
       * subdivision grid ((slot * sub) % 4 === 0), so steps never collide
       * across beats. The scheduler applies swing on top of this grid. */
      var cellPattern = [
        { slot: 0, midi: rootMidi, vel: 0.95, dur: 0.5 },
        { slot: 2, midi: octMidi,  vel: 0.6,  dur: 0.25 },
        { slot: 3, midi: rootMidi, vel: 0.7,  dur: 0.25 }
      ];
      for (var b = 0; b < beats; b++) {
        cellPattern.forEach(function (p, i) {
          /* vary: every other bar drop the last syncopation */
          if (i === 2 && b % 2 === 1) return;
          if ((p.slot * sub) % 4 !== 0) return; /* off-grid for this subdivision */
          var step = b * sub + (p.slot * sub) / 4;
          if (step >= beats * sub) return;
          out.push({ step: step, durBeats: p.dur, midi: p.midi, chan: 'bass', vel: p.vel });
        });
      }
      return out;
    },

    /* Arpeggio Follow: outlines the active arpeggio/chord in low register,
     * moving through chord tones in rhythm with the guitar pattern. */
    follow: function (c) {
      var out = [];
      var sub = c.subdivision;
      var beats = c.loopBeats;
      var rootPc = c.chord ? c.chord.rootPc : c.rootPc;
      /* Follow THIS bar's own chord: in cycle mode `c.chord` carries the
       * current chord's real quality, so Dm7 outlines D-F-A-C instead of
       * being painted with chord 0's arpeggio (Dmaj7) for the whole loop.
       * `arpSemis` stays as the fallback for non-cycle contexts. On the
       * Scales tab NEITHER is set — the old `|| [0,4,7,10]` tail then played
       * a dominant 7th over EVERY scale (E natural clashing against E♭ in
       * C Natural Minor, B♭ foreign to C Major). Derive the tones from the
       * scale's own pitch classes instead (same treatment walk() got):
       * diatonic 1-3-5-7 when the scale has 7+ tones, the full tone set
       * otherwise (pentatonic/blues), and [0,4,7,10] only when it is empty. */
      var semis;
      if (c.chord && c.chord.semis) semis = c.chord.semis;
      else if (c.arpSemis) semis = c.arpSemis;
      else {
        var offs = Object.keys(c.scalePcs || {}).map(function (pc) {
          return pcSub(+pc, rootPc);
        }).sort(function (a, b) { return a - b; });
        if (offs.length >= 7) semis = [offs[0], offs[2], offs[4], offs[6]];
        else if (offs.length) semis = offs;
        else semis = [0, 4, 7, 10];
      }
      var totalSteps = beats * sub;
      /* build a low octave chord-tone sequence */
      var tones = semis.map(function (s) { return (rootPc + s) % 12; });
      /* one note per subdivision step, cycling through the chord tones */
      var step = 0;
      var idx = 0;
      var noteDur = 1 / sub;
      while (step < totalSteps) {
        var pc = tones[((idx % tones.length) + tones.length) % tones.length];
        var midi = bassMidiForPcNear(pc, 33, 28, 45);
        out.push({ step: step, durBeats: noteDur, midi: midi, chan: 'bass', vel: 0.75 });
        idx++;
        step += 1;
      }
      return out;
    },

    /* Pedal Tone: sustained root in the low register for the whole bar. */
    pedal: function (c) {
      var rootPc = c.chord ? c.chord.rootPc : c.rootPc;
      var rootMidi = bassMidiForPc(rootPc, 28, 40);
      return [{ step: 0, durBeats: c.loopBeats, midi: rootMidi, chan: 'bass', vel: 0.85 }];
    }
  };

  /* nearest midi with given pc within [low, high], preferring closeness to ref */
  function bassMidiForPcNear(pc, ref, low, high) {
    var best = null, bestDist = Infinity;
    for (var m = low; m <= high; m++) {
      if (m % 12 !== ((pc % 12) + 12) % 12) continue;
      var d = Math.abs(m - ref);
      if (d < bestDist) { bestDist = d; best = m; }
    }
    return best !== null ? best : low;
  }

  /* Generate a full multi-bar event list for the transport.
   * Returns events with absolute `step` within the loop (0 .. loopBeats*sub-1). */
  function generateLoop(loopCfg) {
    var bars = loopCfg.bars || 1;
    var barsPerChord = loopCfg.barsPerChord || 1;
    var out = [];
    for (var b = 0; b < bars; b++) {
      var barCtx = Object.assign({}, loopCfg, {
        barIndex: b,
        chord: loopCfg.chords ? loopCfg.chords[Math.floor(b / barsPerChord) % loopCfg.chords.length] : loopCfg.chord,
        nextChordRoot: loopCfg.chords
          ? loopCfg.chords[(Math.floor(b / barsPerChord) + 1) % loopCfg.chords.length].rootPc
          : loopCfg.nextChordRoot
      });
      var barEvents = generateBar(barCtx);
      var offset = b * loopCfg.loopBeats * loopCfg.subdivision;
      barEvents.forEach(function (ev) {
        out.push(Object.assign({}, ev, { step: ev.step + offset }));
      });
    }
    return out;
  }

  SA.Bass = {
    PATTERNS: PATTERNS,
    generateBar: generateBar,
    generateLoop: generateLoop,
    bassMidiForPc: bassMidiForPc
  };
})(window.SA);