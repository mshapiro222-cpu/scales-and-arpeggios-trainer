/* ============================================================
 * Ultimate Guitar Scale & Arpeggio Practice Studio
 * app.js — state, UI bindings, playback sequencer,
 *          diatonic arpeggio cycle engine, keyboard shortcuts,
 *          localStorage persistence
 * ============================================================ */
window.SA = window.SA || {};

(function (SA) {
  'use strict';

  var T = SA.Theory;
  var A = SA.Audio;
  var B = SA.Bass;
  var F = SA.Fretboard;

  /* ================= state ================= */

  var state = {
    key: 'C',
    spelling: 'auto',            /* auto | sharp | flat */
    tuning: 'standard',
    tab: 'scales',
    scaleId: 'ionian',
    arpId: 'maj7',
    pattern: 'up',               /* up | down | updown | three | four | random | shape */
    shapeMode: 'auto',           /* auto | off | manual (scales/arpeggios tabs) */
    shapeFret: 0,                /* selected position, low-string root fret (auto mode) */
    shapeSel: { string: 0, fret: 0 }, /* manual shape anchor */
    shapeSpan: 4,                /* (legacy) CAGED boxes are fixed 5-fret; kept for saved-settings compat */
    minFret: 0,
    maxFret: 22,
    hideOutside: false,
    labelMode: 'notes',
    bpm: 100,
    swing: false,
    swingRatio: 2 / 3,
    subdivision: 2,              /* 1=quarter 2=8th 3=triplet 4=16th */
    countIn: false,
    guitarTone: 'clean',
    bassOn: false,
    bassPattern: 'root',
    bassTone: 'finger',
    droneOn: false,
    droneVoicing: 'root',
    droneTone: 'saw',            /* saw | soft | triangle | organ | strings */
    belowRoot: false,            /* include scale tones BELOW the root (scales) */
    patternEdit: false,          /* custom-pattern edit mode (scales/arpeggios) */
    customPatternScales: null,   /* [{string,fret,midi}, …] user picks — Scales tab */
    customPatternArps: null,     /* [{string,fret,midi}, …] user picks — Arpeggios tab */
    metroOn: true,
    metroTone: 'wood',
    metroFeel: 'all',
    showBassBoard: false,
    /* diatonic cycle */
    cycleHarmony: 'major',
    cycleDepth: '7ths',
    cycleOrder: 'asc',
    cycleBars: 1,
    /* speed trainer */
    speedOn: false,
    speedStep: 2,
    speedEvery: 2
  };

  /* Deep copy of the factory-default settings — the target of the
   * per-page "Reset to Defaults" buttons (resetAll). */
  var DEFAULT_STATE = JSON.parse(JSON.stringify(state));

  var guitarBoard = null;
  var bassBoard = null;
  var boardsByTab = {};
  var loopCount = 0;

  /* ================= persistence ================= */

  var LS_KEY = 'sa_studio_settings_v1';

  function saveSettings() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
  }

  /* Validate one saved value against its factory-default contract.
   * Never throws, never returns undefined: anything unrecognized falls back
   * to the default, numbers are clamped to their sane range. */
  /* v1.5.20: own-property test — prototype-chain keys like 'toString',
   * 'constructor', 'valueOf' or 'hasOwnProperty' are truthy on any object
   * via the prototype chain, so a plain `TABLE[v] ? v : d` lookup let them
   * bypass sanitization and crash boot/playback later. */
  function hasOwn(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  function sanitizeSetting(k, v) {
    var d = DEFAULT_STATE[k];
    if (v === null || v === undefined) return d;
    if (typeof d === 'boolean') return (v === true || v === false) ? v : d;
    if (typeof d === 'number') {
      if (typeof v !== 'number' || !isFinite(v)) return d;
      switch (k) {
        case 'bpm': return Math.min(240, Math.max(40, Math.round(v)));
        case 'subdivision': return (v === 1 || v === 2 || v === 3 || v === 4) ? v : d;
        case 'cycleBars': return (v === 1 || v === 2 || v === 4) ? v : d;
        case 'speedStep': return (v === 2 || v === 5) ? v : d;
        case 'speedEvery': return (v === 1 || v === 2 || v === 4 || v === 8) ? v : d;
        case 'swingRatio': return (v > 0.5 && v < 0.8) ? v : d;
        case 'minFret': return Math.min(21, Math.max(0, Math.round(v)));
        case 'maxFret': return Math.min(22, Math.max(1, Math.round(v)));
        case 'shapeFret': return Math.min(22, Math.max(0, Math.round(v)));
        case 'shapeSpan': return Math.min(8, Math.max(2, Math.round(v)));
        default: return d;
      }
    }
    if (typeof d === 'string') {
      /* v1.5.20: reject non-strings immediately — an array like ["C"] would
       * otherwise coerce to "C" in the table lookup below and pass as valid. */
      if (typeof v !== 'string') return d;
      switch (k) {
        case 'key': return hasOwn(T.KEY_BY_ID, v) ? v : d;
        case 'tuning': return (hasOwn(T.TUNINGS, v) && v !== 'bass') ? v : d;
        case 'scaleId': return hasOwn(T.SCALE_BY_ID, v) ? v : d;
        case 'arpId': return hasOwn(T.ARP_BY_ID, v) ? v : d;
        case 'tab': return (v === 'scales' || v === 'arpeggios' || v === 'cycle') ? v : d;
        case 'spelling': return (v === 'auto' || v === 'sharp' || v === 'flat') ? v : d;
        case 'pattern': return (v === 'up' || v === 'down' || v === 'updown' || v === 'three' ||
          v === 'four' || v === 'random' || v === 'shape') ? v : d;
        case 'shapeMode': return (v === 'auto' || v === 'off' || v === 'manual') ? v : d;
        case 'labelMode': return (v === 'notes' || v === 'intervals') ? v : d;
        case 'metroFeel': return (v === 'all' || v === 'backbeat') ? v : d;
        case 'metroTone': return hasOwn(A.METRO_TONES, v) ? v : d;
        case 'guitarTone': return hasOwn(A.GUITAR_TONES, v) ? v : d;
        case 'bassTone': return hasOwn(A.BASS_TONES, v) ? v : d;
        case 'bassPattern': return hasOwn(B.PATTERNS, v) ? v : d;
        case 'droneTone': return hasOwn(A.DRONE_TONES, v) ? v : d;
        case 'droneVoicing': return (v === 'root' || v === 'power' || v === 'pad') ? v : d;
        case 'cycleHarmony': return (v === 'major' || v === 'minor' || v === 'harmonicMinor') ? v : d;
        case 'cycleDepth': return (v === '7ths' || v === 'triads') ? v : d;
        case 'cycleOrder': return (v === 'asc' || v === 'desc' || v === 'circle' || v === 'random') ? v : d;
        default: return d;
      }
    }
    if (k === 'shapeSel') {
      /* v1.5.20: frets live on the guitar board (0..FRETS_GUITAR); 23/24
       * used to pass and rendered off-board. */
      if (typeof v === 'object' && typeof v.string === 'number' && typeof v.fret === 'number' &&
          v.string >= 0 && v.string <= 5 && v.fret >= 0 && v.fret <= T.FRETS_GUITAR) {
        return { string: Math.round(v.string), fret: Math.round(v.fret) };
      }
      return d;
    }
    if (k === 'customPatternScales' || k === 'customPatternArps') {
      if (!Array.isArray(v)) return d;
      var clean = [];
      for (var i = 0; i < v.length; i++) {
        var p = v[i];
        if (p && typeof p === 'object' &&
            Number.isInteger(p.string) && p.string >= 0 && p.string <= 5 &&
            Number.isInteger(p.fret) && p.fret >= 0 && p.fret <= T.FRETS_GUITAR &&
            Number.isInteger(p.midi) && p.midi >= 0 && p.midi <= 127) {
          clean.push({ string: p.string, fret: p.fret, midi: p.midi });
        }
      }
      return clean.length ? clean : d;
    }
    return d;
  }

  function loadSettings() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
      /* Iterate DEFAULT_STATE's OWN keys — not the saved object's — so unknown
       * keys and '__proto__' entries in a corrupt/hand-edited save are rejected
       * outright, and every value passes through sanitizeSetting before it can
       * reach state (a bogus key/scaleId/tuning used to crash the whole app). */
      var repaired = 0;
      Object.keys(DEFAULT_STATE).forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(saved, k)) return;
        var safe = sanitizeSetting(k, saved[k]);
        if (JSON.stringify(safe) !== JSON.stringify(saved[k])) repaired++;
        state[k] = safe;
      });
      /* Reconcile the fret window: a corrupt save could store an inverted or
       * degenerate range even when both ends are individually valid. */
      if (state.minFret >= state.maxFret) {
        state.maxFret = Math.max(state.minFret + 1, Math.min(22, state.maxFret));
        repaired++;
      }
      if (repaired) saveSettings();
    } catch (e) {}
  }

  /* ================= helpers ================= */

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    if (children) children.forEach(function (c) { node.appendChild(c); });
    return node;
  }

  function currentScale() { return T.SCALE_BY_ID[state.scaleId]; }
  function currentArp() { return T.ARP_BY_ID[state.arpId]; }
  function rootPc() { return T.KEY_BY_ID[state.key].rootPc; }

  /* The Cycle tab owns its own harmony setting — the Scales-tab scaleId must
   * not leak into it. Map each cycle harmony to the parent scale that contains
   * every one of its chord tones, so the cycle fretboard can light all of them
   * and Walking Bass walks the right notes. */
  function cycleParentScaleId() {
    if (state.cycleHarmony === 'minor') return 'aeolian';
    if (state.cycleHarmony === 'harmonicMinor') return 'harmonic';
    return 'ionian'; /* 'major' (and anything unexpected) */
  }

  function activePcMap() {
    /* pc -> interval label, for the active scale or arpeggio */
    var map = {};
    var r = rootPc();
    if (state.tab === 'arpeggios') {
      var arp = currentArp();
      arp.semis.forEach(function (s, i) { map[(r + s) % 12] = arp.tones[i]; });
    } else {
      /* cycle tab: the cycle's parent harmony, not the Scales-tab scaleId */
      var sc = state.tab === 'cycle'
        ? T.SCALE_BY_ID[cycleParentScaleId()]
        : currentScale();
      sc.semis.forEach(function (s) {
        map[(r + s) % 12] = F.intervalLabelForSemi(s);
      });
    }
    return map;
  }

  function pcNameMap() {
    var names = T.chromaticNames(state.key, state.spelling);
    var map = {};
    var r = rootPc();
    for (var i = 0; i < 12; i++) map[(r + i) % 12] = names[i];
    /* Overlay the ACTIVE scale's/arpeggio's own note names so the fretboard
     * dots match the Info Strip verbatim. The chromatic table above is the
     * MAJOR-key signature spelling, so e.g. C Natural Minor would otherwise
     * show D♯/G♯/A♯ on the board while the strip right underneath reads
     * E♭/A♭/B♭. The cycle tab overlays its PARENT harmony's scale (the
     * chords' tones all live in it), never the Scales-tab scaleId. */
    var overlay = state.tab === 'arpeggios'
      ? T.arpeggioNotes(state.key, state.arpId, state.spelling)
      : T.scaleNotes(state.key, state.tab === 'cycle' ? cycleParentScaleId() : state.scaleId, state.spelling);
    overlay.forEach(function (n) { map[n.pc] = n.name; });
    return map;
  }

  /* ================= note sequence generation ================= */

  function currentSemis() {
    return state.tab === 'arpeggios' ? currentArp().semis : currentScale().semis;
  }

  /* Does the active shape (position) system apply to the current tab?
   * ignoreMode: for the selector UI, where 'off' must NOT empty the option
   * list (otherwise picking "Off — full neck" collapses the dropdown to a
   * single disabled option with no way back to auto/manual). */
  function shapesEnabled(ignoreMode) {
    return (state.tab === 'scales' || state.tab === 'arpeggios') &&
      (ignoreMode || state.shapeMode !== 'off') && state.tuning !== 'bass';
  }

  /* Compute the active CAGED shape list for the current theory.
   * Scales use the five CAGED boxes for the key (one per root-string
   * E/A/D/G/B, root at or below fret 13, fixed 5-fret width). Arpeggios use
   * the five TrueFire-verified CAGED regions (C/G/E/A/D shapes) whose windows
   * actually fit a chord, so every arpeggio shape is complete and natural.
   * `positions` is ordered ready for the "play up to the high e and come
   * back" drill. */
  function computeShapes() {
    if (!shapesEnabled()) return [];
    return shapesForTheory();
  }

  /* Option-list shapes: like computeShapes() but 'off' does not empty them. */
  function shapesForUI() {
    return shapesEnabled(true) ? shapesForTheory() : [];
  }

  function shapesForTheory() {
    if (state.tab === 'arpeggios') {
      /* arpeggio runs already include every chord tone in the window (root and
       * below), so `belowRoot` is a no-op here — passed for a uniform call. */
      return T.arpeggioShapes(state.tuning, rootPc(), currentSemis());
    }
    return T.scaleShapes(state.tuning, rootPc(), currentSemis(), state.shapeSpan, state.belowRoot);
  }

  /* Index of the shape currently selected (manual: state.shapeSel anchor;
   * auto: the shape whose window sits closest to the neck-focus centre). */
  function activeShapeIndex(shapes) {
    if (!shapes.length) return -1;
    if (state.shapeMode === 'manual') {
      var sel = state.shapeSel || { string: -1, fret: -1 };
      for (var i = 0; i < shapes.length; i++) {
        if (shapes[i].anchorString === sel.string && shapes[i].anchorFret === sel.fret) return i;
      }
      return 0;
    }
    /* auto */
    var centre = (state.minFret + state.maxFret) / 2;
    var best = 0, bestDist = Infinity;
    for (var j = 0; j < shapes.length; j++) {
      var d = Math.abs((shapes[j].minFret + shapes[j].maxFret) / 2 - centre);
      if (d < bestDist) { bestDist = d; best = j; }
    }
    return best;
  }

  /* Returns array of positions [{string,fret,pc,midi}] for the active
   * scale/arpeggio, ordered for smooth playing. A finalized custom pattern
   * wins over everything; otherwise a shape's notes (root first), or every
   * tone inside the fret window when shapes are off. */
  function currentPositions() {
    /* user-customized pattern (picked note-by-note on the fretboard) */
    var cp = currentCustomPattern();
    if (cp && cp.length) {
      /* v1.5.17: recompute each note's MIDI from the ACTIVE tuning instead of
       * replaying the cached p.midi captured when the note was picked. A
       * pattern picked under E Standard must transpose with a tuning switch:
       * (string 0, fret 0) sounds D2 (MIDI 38) under Drop D, not the stale
       * E2 (40). Only the string/fret cells are remembered — the pitch they
       * mean always comes from the current tuning. */
      return cp.map(function (p) {
        var midi = T.midiForPosition(state.tuning, p.string, p.fret);
        return { string: p.string, fret: p.fret, pc: midi % 12, midi: midi };
      })
        /* v1.5.21: a tuning change can REORDER pitches — (string 0, fret 6)
         * sounds 46 under E Standard but 44 under Drop D, dropping below
         * (string 1, fret 0) = 45. state keeps the pick order from when the
         * notes were chosen (sorted under the OLD tuning), so without this
         * re-sort a 'up' pattern played out of pitch order after a switch.
         * Same comparator toggleCustomNote() uses at pick time. */
        .sort(function (a, b) { return a.midi - b.midi || a.string - b.string; });
    }
    var shapes = computeShapes();
    if (shapes.length) {
      return shapes[activeShapeIndex(shapes)].positions;
    }
    var r = rootPc();
    var pcs = {};
    currentSemis().forEach(function (s) { pcs[(r + s) % 12] = true; });
    return T.pickPositions(state.tuning, pcs, state.minFret, state.maxFret, true);
  }

  /* ---- custom-pattern editor -------------------------------------------
   * The user toggles "Customize", clicks the exact notes they want to loop
   * (each click picks/unpicks; picks get an accent ring), then hits Done.
   * A non-empty custom pattern overrides the shape/full-neck positions in
   * currentPositions(), so the loop plays exactly what was picked. Patterns
   * are kept SEPARATE per tab (a scale pattern must not leak onto arpeggios). */

  function customKey() { return state.tab === 'arpeggios' ? 'customPatternArps' : 'customPatternScales'; }
  function currentCustomPattern() { return state[customKey()] || null; }

  function selectedCellsMap() {
    var m = {};
    var cp = currentCustomPattern();
    if (cp) cp.forEach(function (p) { m[p.string + ':' + p.fret] = true; });
    return m;
  }

  function toggleCustomNote(string, fret, midi) {
    var k = customKey();
    if (!state[k]) state[k] = [];
    var arr = state[k];
    var idx = -1;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].string === string && arr[i].fret === fret) { idx = i; break; }
    }
    if (idx >= 0) arr.splice(idx, 1);                          /* unpick */
    else arr.push({ string: string, fret: fret, midi: midi });
    /* keep low→high so loop order is predictable */
    arr.sort(function (a, b) { return a.midi - b.midi || a.string - b.string; });
    saveSettings();
    updateCustomUI();
    refreshFretboards();
  }

  function startPatternEdit() {
    state.patternEdit = true;
    if (state.shapeMode !== 'off') { state.shapeMode = 'off'; syncShapeSelectors(); }
    updateCustomUI();
    refreshFretboards();
  }

  function finalizePatternEdit() {
    state.patternEdit = false;
    var k = customKey();
    if (state[k] && !state[k].length) state[k] = null;
    saveSettings();
    updateCustomUI();
    refreshFretboards();
    refreshEvents();            /* loop now uses the finalized pattern */
    if (A.transport.running) A.rephase();
  }

  function clearCustomPattern() {
    state[customKey()] = null;
    state.patternEdit = false;
    saveSettings();
    updateCustomUI();
    refreshFretboards();
    refreshEvents();            /* fall back to the shape / full neck */
    if (A.transport.running) A.rephase();
  }

  /* Reflect edit-mode + custom-pattern state in the buttons and hint text. */
  function updateCustomUI() {
    var editing = state.patternEdit;
    var cp = currentCustomPattern();
    var hasPattern = !!(cp && cp.length);
    ['customBtn', 'customBtn2'].forEach(function (id) {
      var b = $(id);
      if (!b) return;
      b.classList.toggle('active', editing);
      b.textContent = editing ? '✓ Done' : '✏️ Customize';
    });
    ['customClearBtn', 'customClearBtn2'].forEach(function (id) {
      var b = $(id);
      if (b) b.style.display = hasPattern ? '' : 'none';
    });
    ['shapeSel', 'shapeSel2'].forEach(function (id) {
      var s = $(id);
      /* shape picking is irrelevant while editing, with a custom pattern
         live, or when no shapes exist for this tab/tuning — same predicate
         refreshShapeSelector uses, so the two writers can't disagree */
      if (s) s.disabled = shapePickersDisabled();
    });
    var hint = editing
      ? 'Edit mode — click notes to pick them, then press ✓ Done.'
      : (hasPattern
        ? 'Custom pattern active (' + cp.length + ' notes) — press ✏️ to edit, or 🗑 Clear for shapes.'
        : '');
    ['customHint', 'customHint2'].forEach(function (id) {
      var h = $(id);
      if (h) h.textContent = hint;
    });
  }

  /* Keep the two shape <select>s consistent when shapeMode changes elsewhere. */
  function syncShapeSelectors() {
    var shapes = computeShapes();
    var idx = activeShapeIndex(shapes);
    var val = (state.shapeMode === 'off') ? 'off'
      : (state.shapeMode === 'auto') ? 'auto'
      : String(idx >= 0 ? idx : 0);
    ['shapeSel', 'shapeSel2'].forEach(function (id) {
      var s = $(id);
      if (s && !s.disabled) {
        /* make sure the option exists before assigning */
        var has = false;
        for (var i = 0; i < s.options.length; i++) if (s.options[i].value === val) { has = true; break; }
        if (has) s.value = val;
      }
    });
  }

  /* Sequence of positions for the current pattern. For the 'shape' pattern:
   * root on the low string → every tone ascending to the high e string →
   * descend back to the root ("come back to the beginning"). */
  function sequenceForPattern(positions) {
    var n = positions.length;
    var seq = [];
    var i;
    switch (state.pattern) {
      case 'down':
        for (i = n - 1; i >= 0; i--) seq.push(positions[i]);
        break;
      case 'updown':
        for (i = 0; i < n; i++) seq.push(positions[i]);
        for (i = n - 2; i >= 1; i--) seq.push(positions[i]);
        break;
      case 'three': {
        /* 3-note sequences: 1-2-3, 2-3-4, ... up then back down */
        if (n < 3) { for (i = 0; i < n; i++) seq.push(positions[i]); break; }
        var ups = [];
        for (i = 0; i <= n - 3; i++) ups.push(i);
        for (i = 0; i < ups.length; i++) {
          seq.push(positions[ups[i]], positions[ups[i] + 1], positions[ups[i] + 2]);
        }
        for (i = ups.length - 2; i >= 0; i--) {
          seq.push(positions[i + 2], positions[i + 1], positions[i]);
        }
        break;
      }
      case 'four': {
        if (n < 4) { for (i = 0; i < n; i++) seq.push(positions[i]); break; }
        var ups4 = [];
        for (i = 0; i <= n - 4; i++) ups4.push(i);
        for (i = 0; i < ups4.length; i++) {
          seq.push(positions[ups4[i]], positions[ups4[i] + 1], positions[ups4[i] + 2], positions[ups4[i] + 3]);
        }
        for (i = ups4.length - 2; i >= 0; i--) {
          seq.push(positions[i + 3], positions[i + 2], positions[i + 1], positions[i]);
        }
        break;
      }
      case 'random': {
        /* random walk: pick nearest unplayed-ish neighbour randomly */
        var pool = positions.slice();
        seq.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
        while (pool.length) {
          var last = seq[seq.length - 1];
          var bestIdx = 0, bestDist = Infinity;
          pool.forEach(function (p, idx) {
            var d = Math.abs(p.midi - last.midi) + Math.random() * 6;
            if (d < bestDist) { bestDist = d; bestIdx = idx; }
          });
          seq.push(pool.splice(bestIdx, 1)[0]);
        }
        break;
      }
      case 'shape': {
        /* positions are root-first, then ascending. Play the whole shape up
         * from the root on the low string to the highest note on the high e
         * string, then come back down to the root — the beginning. */
        if (!n) break;
        for (i = 0; i < n; i++) seq.push(positions[i]);
        for (i = n - 1; i >= 0; i--) seq.push(positions[i]);
        break;
      }
      case 'up':
      default:
        for (i = 0; i < n; i++) seq.push(positions[i]);
        break;
    }
    return seq;
  }

  /* Build guitar events from a position list.
   * - Default (scales/arpeggios tabs): one note per subdivision step, placed
   *   on consecutive steps so the rhythm is steady — no gaps in the middle of
   *   the sequence. If the sequence ends before the loop does, the last note
   *   rings out across the remaining steps.
   * - `spread: true` (cycle tab): notes are distributed evenly across `steps`
   *   so a chord arpeggio fills its bar segment.
   * Returns [{step, durBeats, midi, chan:'guitar', vel, string, fret}] */
  function buildGuitarEvents(positions, subdivision, steps, opts) {
    var seq = sequenceForPattern(positions);
    if (!seq.length) return [];
    var spread = opts && opts.spread;
    var out = [];
    if (spread && steps && seq.length > steps) {
      /* Cycle tab: a full-neck chord run can hold more notes than the bar
       * segment has steps (e.g. 16 chord tones across 0–22 into 8 eighth-notes
       * at the default 1 bar/chord). Distributing those stacked TWO notes on
       * every step — a double-stop wash rather than an arpeggio. Keep the
       * first `steps` notes instead: for ordered patterns that is the
       * pitch-class-complete ascending run (verified: the first 8 Cmaj7
       * positions still contain C/E/G/B), so each note lands on its own step
       * and cleanly fills the bar. Players who want the whole-neck run can
       * raise Bars/Chord so the segment has enough steps for every note. */
      seq = seq.slice(0, steps);
    }
    var n = seq.length;
    var i, p, step, durBeats;
    if (spread && steps) {
      durBeats = steps / n / subdivision;
      for (i = 0; i < n; i++) {
        p = seq[i];
        out.push({
          step: Math.floor(i * steps / n),
          durBeats: durBeats,
          midi: p.midi,
          chan: 'guitar',
          vel: 0.78,
          string: p.string,
          fret: p.fret
        });
      }
      return out;
    }
    /* consecutive placement: step i -> i */
    for (i = 0; i < n; i++) {
      p = seq[i];
      step = steps && steps < n ? i % steps : i; /* safety wrap (never hit in practice) */
      durBeats = 1 / subdivision;
      if (steps && i === n - 1 && steps > n) {
        durBeats = (steps - i) / subdivision; /* last note fills the tail */
      }
      out.push({
        step: step,
        durBeats: durBeats,
        midi: p.midi,
        chan: 'guitar',
        vel: 0.78,
        string: p.string,
        fret: p.fret
      });
    }
    return out;
  }

  /* ================= bass integration ================= */

  function scalePcSet() {
    var r = rootPc();
    var set = {};
    /* cycle tab: Walking Bass must walk the cycle's parent scale, not whatever
     * scaleId the Scales tab happens to have selected. */
    var semis;
    if (state.tab === 'arpeggios') semis = currentArp().semis;
    else if (state.tab === 'cycle') semis = T.SCALE_BY_ID[cycleParentScaleId()].semis;
    else semis = currentScale().semis;
    semis.forEach(function (s) { set[(r + s) % 12] = true; });
    return set;
  }

  function bassBarContext(extra, bars) {
    var ctx = {
      rootPc: rootPc(),
      scalePcs: scalePcSet(),
      /* generateLoop's contract: loopBeats = beats PER BAR (4) and `bars` =
       * how many bars to generate. Passing 4*bars here made every pattern
       * treat the whole loop as one over-long bar — the `root` pattern then
       * only covered the first 4 beats and left the rest of a multi-bar
       * loop silent. */
      loopBeats: 4,
      bars: bars || 1,
      subdivision: state.subdivision,
      swing: state.swing,
      swingRatio: state.swingRatio,
      pattern: state.bassPattern
    };
    if (extra) Object.keys(extra).forEach(function (k) { ctx[k] = extra[k]; });
    return ctx;
  }

  /* ================= transport event wiring ================= */

  /* Guitar note count for the active tab's pattern — used to size the loop
   * so the whole sequence fits inside the bar(s) without overlap. */
  function guitarSeqLen(positions) {
    return sequenceForPattern(positions).length;
  }

  /* Steps available per bar at the current subdivision (swing aside). */
  function stepsPerBarNow() { return 4 * state.subdivision; }

  function buildLoopEvents(loopIndex) {
    var events = [];
    var sub = state.subdivision;

    if (state.tab === 'cycle') {
      /* diatonic cycle: one chord per bar segment */
      var chords = cycleChordsForLoop(loopIndex);
      var barsPerChord = state.cycleBars;

      chords.forEach(function (chord, ci) {
        /* guitar: arpeggio of this chord within the window */
        var pcs = {};
        chord.semis.forEach(function (s) { pcs[(chord.rootPc + s) % 12] = true; });
        var pos = T.pickPositions(state.tuning, pcs, state.minFret, state.maxFret, true);
        var segSteps = barsPerChord * stepsPerBarNow();
        var barEvents = buildGuitarEvents(pos, sub, segSteps, { spread: true });
        var segOffset = ci * barsPerChord * stepsPerBarNow();
        barEvents.forEach(function (ev) {
          ev.step += segOffset;
          ev.chordIndex = ci;
          events.push(ev);
        });
      });

      /* bass follows the chord cycle */
      if (state.bassOn) {
        var bassEvents = B.generateLoop({
          rootPc: rootPc(),
          scalePcs: scalePcSet(),
          chords: chords,
          arpSemis: chords[0].semis,
          loopBeats: 4,
          subdivision: sub,
          swing: state.swing,
          swingRatio: state.swingRatio,
          pattern: state.bassPattern,
          bars: chords.length * barsPerChord,
          barsPerChord: barsPerChord
        });
        bassEvents.forEach(function (ev) { events.push(ev); });
      }
      return events;
    }

    /* scales / arpeggios: shape-aware, loop length adapts to the sequence */
    var positions = currentPositions();
    var seqLen = guitarSeqLen(positions);
    var perBar = stepsPerBarNow();
    var bars = seqLen > perBar ? Math.ceil(seqLen / perBar) : 1;
    var totalSteps = bars * perBar;
    var gEvents = buildGuitarEvents(positions, sub, totalSteps);
    gEvents.forEach(function (ev) { events.push(ev); });

    if (state.bassOn) {
      var extra = { arpSemis: state.tab === 'arpeggios' ? currentArp().semis : null };
      var bEvents = B.generateLoop(bassBarContext(extra, bars));
      bEvents.forEach(function (ev) { events.push(ev); });
    }
    return events;
  }

  /* ================= diatonic cycle ================= */

  var CYCLE_ORDERS = {
    asc:    [0, 1, 2, 3, 4, 5, 6],
    desc:   [6, 5, 4, 3, 2, 1, 0],
    circle: [0, 3, 6, 2, 5, 1, 4],   /* I IV VII III VI II V */
    random: null
  };

  /* Cache of random orders per loop index so the banner and the sequencer
   * always agree on what is playing. */
  var cycleOrderCache = {};

  function cycleChordsForLoop(loopIndex) {
    var chords = T.diatonicChords(state.key, state.cycleHarmony, state.cycleDepth === 'triads' ? 'triads' : '7ths', state.spelling);
    if (!chords.length) return chords;
    var seq;
    if (state.cycleOrder === 'random') {
      if (!cycleOrderCache[loopIndex]) {
        seq = [0, 1, 2, 3, 4, 5, 6];
        for (var i = seq.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var tmp = seq[i]; seq[i] = seq[j]; seq[j] = tmp;
        }
        cycleOrderCache[loopIndex] = seq;
      }
      seq = cycleOrderCache[loopIndex];
    } else {
      seq = CYCLE_ORDERS[state.cycleOrder];
    }
    return seq.map(function (deg) { return chords[deg]; });
  }

  function currentCycleChordIndex() {
    if (!A.transport.running) return 0;
    var beatPos = transportBeatPosition();
    var barsPerChord = state.cycleBars;
    var idx = Math.floor(beatPos / (4 * barsPerChord));
    return idx % 7;
  }

  function transportBeatPosition() {
    var t = A.transport;
    if (!t.running || !t._startTime) return 0;
    var ctx = A.ensureContext();
    var bd = 60 / t.bpm;
    var elapsed = ctx.currentTime - t._startTime;
    /* Count-in: the first 4 beats are the metronome-only count-in bar and
     * musical beat 0 starts 4 beats after _startTime. Subtract it and clamp
     * to 0 so the position — and every chord index derived from it — stays
     * at chord 0 / loop 0 until the music actually starts, instead of
     * running a full bar ahead of the audio. */
    if (t.countIn) elapsed -= 4 * bd;
    var beat = elapsed / bd;
    if (beat < 0) beat = 0;
    var total = t.loopBeats;
    return ((beat % total) + total) % total;
  }

  /* ================= UI construction ================= */

  function buildStudioBar() {
    var bar = $('studioBar');
    bar.innerHTML = '';

    /* brand */
    var brand = el('div', { class: 'brand' });
    brand.appendChild(el('span', { class: 'brand-title', text: 'Scale & Arpeggio Studio' }));
    brand.appendChild(el('span', { class: 'version-badge', id: 'versionBadge', text: 'v' + (window.SA_VERSION || '1.0.0') }));
    bar.appendChild(brand);

    /* key */
    var keyWrap = el('div', { class: 'ctl' });
    keyWrap.appendChild(el('label', { text: 'Key' }));
    var keySel = el('select', { id: 'keySel' });
    T.KEYS.forEach(function (k) {
      keySel.appendChild(el('option', { value: k.id, text: k.label }));
    });
    keySel.value = state.key;
    keySel.addEventListener('change', function () { state.key = keySel.value; onTheoryChange(); saveSettings(); });
    keyWrap.appendChild(keySel);
    bar.appendChild(keyWrap);

    /* spelling */
    var spellWrap = el('div', { class: 'ctl' });
    spellWrap.appendChild(el('label', { text: 'Spelling' }));
    var spellSel = el('select', { id: 'spellSel' });
    [['auto', 'Auto'], ['sharp', '♯'], ['flat', '♭']].forEach(function (o) {
      spellSel.appendChild(el('option', { value: o[0], text: o[1] }));
    });
    spellSel.value = state.spelling;
    spellSel.addEventListener('change', function () { state.spelling = spellSel.value; onTheoryChange(); saveSettings(); });
    spellWrap.appendChild(spellSel);
    bar.appendChild(spellWrap);

    /* tuning */
    var tuneWrap = el('div', { class: 'ctl' });
    tuneWrap.appendChild(el('label', { text: 'Tuning' }));
    var tuneSel = el('select', { id: 'tuneSel' });
    Object.keys(T.TUNINGS).forEach(function (id) {
      if (id === 'bass') return;
      tuneSel.appendChild(el('option', { value: id, text: T.TUNINGS[id].label }));
    });
    tuneSel.value = state.tuning;
    tuneSel.addEventListener('change', function () {
      state.tuning = tuneSel.value;
      rebuildBoards();
      refreshShapeSelector('shapeSel');
      refreshShapeSelector('shapeSel2');
      if (A.transport.running) refreshEvents();
      saveSettings();
    });
    tuneWrap.appendChild(tuneSel);
    bar.appendChild(tuneWrap);

    /* transport group */
    var transport = el('div', { class: 'ctl-group' });

    var playBtn = el('button', { id: 'playBtn', class: 'btn btn-play', text: '▶ Play' });
    playBtn.addEventListener('click', togglePlay);
    transport.appendChild(playBtn);

    /* BPM */
    var bpmWrap = el('div', { class: 'ctl bpm-ctl' });
    bpmWrap.appendChild(el('label', { text: 'BPM' }));
    var bpmInput = el('input', { type: 'number', id: 'bpmInput', min: '40', max: '240', value: String(state.bpm) });
    bpmInput.addEventListener('change', function () { setBpm(clampBpm(+bpmInput.value)); });
    bpmWrap.appendChild(bpmInput);
    var bpmSlider = el('input', { type: 'range', id: 'bpmSlider', min: '40', max: '240', value: String(state.bpm) });
    bpmSlider.addEventListener('input', function () { setBpm(clampBpm(+bpmSlider.value)); });
    bpmWrap.appendChild(bpmSlider);
    var tapBtn = el('button', { id: 'tapBtn', class: 'btn', text: 'Tap' });
    tapBtn.addEventListener('click', function () {
      var bpm = A.tap();
      if (bpm) setBpm(bpm);
    });
    bpmWrap.appendChild(tapBtn);
    transport.appendChild(bpmWrap);

    /* straight / swing */
    var feelBtn = el('button', { id: 'feelBtn', class: 'btn btn-feel' });
    feelBtn.addEventListener('click', toggleFeel);
    transport.appendChild(feelBtn);

    /* swing ratio */
    var swingWrap = el('div', { class: 'ctl', id: 'swingWrap' });
    swingWrap.appendChild(el('label', { text: 'Swing' }));
    var swingSel = el('select', { id: 'swingSel' });
    [['0.58', 'Light 58%'], ['0.667', 'Classic 66.7%'], ['0.72', 'Heavy 72%']].forEach(function (o) {
      swingSel.appendChild(el('option', { value: o[0], text: o[1] }));
    });
    /* v1.5.18: restore the option whose numeric value is CLOSEST to the
     * persisted ratio instead of hardcoding '0.667' — a saved 0.58/0.72 used
     * to snap the select back to Classic while state kept the saved value
     * (UI/state desync). The default 2/3 maps cleanly to '0.667'. */
    var bestSwing = '0.667', bestDist = Infinity;
    Array.prototype.forEach.call(swingSel.options, function (o) {
      var dist = Math.abs(parseFloat(o.value) - state.swingRatio);
      if (dist < bestDist) { bestDist = dist; bestSwing = o.value; }
    });
    swingSel.value = bestSwing;
    swingSel.addEventListener('change', function () {
      state.swingRatio = parseFloat(swingSel.value);
      A.transport.swingRatio = state.swingRatio;
      /* same reasoning as toggleFeel: snap the groove onto the next beat */
      if (A.transport.running) A.rephase();
      saveSettings();
    });
    swingWrap.appendChild(swingSel);
    transport.appendChild(swingWrap);

    /* subdivision */
    var subWrap = el('div', { class: 'ctl' });
    subWrap.appendChild(el('label', { text: 'Subdivision' }));
    var subSel = el('select', { id: 'subSel' });
    [['1', 'Quarter'], ['2', '8th Notes'], ['3', 'Triplets'], ['4', '16th Notes']].forEach(function (o) {
      subSel.appendChild(el('option', { value: o[0], text: o[1] }));
    });
    subSel.value = String(state.subdivision);
    subSel.addEventListener('change', function () {
      state.subdivision = +subSel.value;
      A.transport.subdivision = state.subdivision;
      if (A.transport.running) {
        refreshEvents();   /* loopBeats + event list for the NEW grid … */
        A.rephase();       /* … then snap the step clock back onto it */
      }
      saveSettings();
    });
    subWrap.appendChild(subSel);
    transport.appendChild(subWrap);

    /* count-in */
    var countWrap = el('label', { class: 'check' });
    var countCb = el('input', { type: 'checkbox', id: 'countCb' });
    countCb.checked = state.countIn;
    countCb.addEventListener('change', function () { state.countIn = countCb.checked; saveSettings(); });
    countWrap.appendChild(countCb);
    countWrap.appendChild(document.createTextNode('Count-in'));
    transport.appendChild(countWrap);

    bar.appendChild(transport);

    /* mixer toggle */
    var mixerBtn = el('button', { id: 'mixerBtn', class: 'btn', text: 'Mixer ▾' });
    mixerBtn.addEventListener('click', function () {
      var panel = $('mixerPanel');
      panel.classList.toggle('hidden');
    });
    bar.appendChild(mixerBtn);

    updateFeelButton();
    updateSwingVisibility();
  }

  /* v1.5.20: coerce cleanly — Number('abc') is NaN (not 100), so fall back
   * explicitly; this keeps SA.App.setBpm('abc') from poisoning state.bpm. */
  function clampBpm(v) {
    var n = Number(v);
    if (!isFinite(n) || n === 0) n = 100;
    return Math.max(40, Math.min(240, Math.round(n)));
  }

  function setBpm(v) {
    state.bpm = clampBpm(v);
    /* setTempo re-anchors the beat clock when running, so the position
     * readers (cycle banner, rephase) stay continuous across the change. */
    A.setTempo(state.bpm);
    var inp = $('bpmInput'), sl = $('bpmSlider');
    if (inp) inp.value = String(state.bpm);
    if (sl) sl.value = String(state.bpm);
    updateSpeedHint();
    saveSettings();
  }

  /* Speed-trainer feedback: the ramp is clamped at 240 BPM, so surface it
   * instead of silently stalling when the trainer reaches the ceiling. */
  function updateSpeedHint() {
    var hint = $('speedHint');
    if (!hint) return;
    var msg = '', warn = false;
    if (state.speedOn) {
      if (state.bpm >= 240) { msg = 'At max tempo (240) — ramp paused'; warn = true; }
      else if (state.bpm + state.speedStep > 240) { msg = 'Next ramp stops at the 240 ceiling'; }
    }
    hint.textContent = msg;
    hint.classList.toggle('hidden', !msg);
    hint.classList.toggle('warn', warn);
  }

  function toggleFeel() {
    state.swing = !state.swing;
    A.transport.swing = state.swing;
    /* Swing moves the off-beat step placements. Snapping to the next beat
     * (beyond the scheduling lookahead) lets the new groove start cleanly
     * instead of landing one stumbled step on the old grid. */
    if (A.transport.running) A.rephase();
    updateFeelButton();
    updateSwingVisibility();
    saveSettings();
  }

  function updateFeelButton() {
    var btn = $('feelBtn');
    if (!btn) return;
    btn.textContent = state.swing ? 'Swing' : 'Straight';
    btn.classList.toggle('active', state.swing);
  }

  function updateSwingVisibility() {
    var wrap = $('swingWrap');
    if (wrap) wrap.classList.toggle('hidden', !state.swing);
  }

  function togglePlay() {
    if (A.transport.running) {
      stopPlayback();
    } else {
      startPlayback();
    }
  }

  /* Total beats of one transport loop for the current tab/settings.
   * Must be set on the transport BEFORE scheduling starts, because the
   * scheduler derives its step grid from it. For scales/arpeggios the loop
   * grows to whole bars so every note of the sequence (e.g. the full shape
   * up-and-back drill) fits without overlapping itself. */
  function computeLoopBeats() {
    if (state.tab === 'cycle') {
      return 7 * state.cycleBars * 4;
    }
    var seqLen = guitarSeqLen(currentPositions());
    var perBar = 4 * state.subdivision;
    var bars = seqLen > perBar ? Math.ceil(seqLen / perBar) : 1;
    return bars * 4;
  }

  function startPlayback() {
    A.ensureContext();
    loopCount = 0;
    /* 'random' cycle orders are shuffled per loop index; the cache must not
     * survive into the next playthrough, or every restart replays the same
     * "random" progression (start() resets the loop index to 0). */
    cycleOrderCache = {};
    /* v1.5.21: a restart must re-arm the banner memo AND repaint at once.
     * 'random' orders reshuffle per loop index, so the new run's chord 0 is a
     * DIFFERENT chord than the previous run's — with the memo still holding
     * the previous run's (loop 0, chord 0), the first live tick matches the
     * memo and suppresses the repaint, freezing the banner on the previous
     * run's chord 0 for the whole first chord (1-4 bars). updateCycleBanner(0)
     * forces loop 0's fresh shuffle (the cache above was just cleared) and
     * paints its chord 0 immediately. */
    _lastBannerLoop = _lastBannerIdx = -1;
    if (state.tab === 'cycle') updateCycleBanner(0);
    A.transport.bpm = state.bpm;
    A.transport.swing = state.swing;
    A.transport.swingRatio = state.swingRatio;
    A.transport.subdivision = state.subdivision;
    A.transport.countIn = state.countIn;
    A.transport.metroOn = state.metroOn;
    A.transport.metroTone = state.metroTone;
    A.transport.metroFeel = state.metroFeel;
    A.transport.guitarTone = state.guitarTone;
    A.transport.bassTone = state.bassTone;
    A.transport.loopBeats = computeLoopBeats();
    A.transport.getEvents = buildLoopEvents;
    A.transport.onLoop = function (idx) {
      loopCount = idx;
      /* v1.5.21: NO banner repaint here. onLoop(idx) fires ~120ms early, from
       * inside the lookahead scheduler, while the audio clock is still in the
       * PREVIOUS loop — currentCycleChordIndex() then still reports chord 6 of
       * loop N, so updateCycleBanner(idx) painted Loop N+1's chord array at
       * index 6 onto NOW PLAYING (a flash of the wrong progression 120ms
       * before the boundary), and in 'random' mode it generated loop N+1's
       * shuffle prematurely. updateCycleBannerLive() — driven by the audio
       * clock, with a memo that forces a repaint whenever loopIdx changes —
       * owns loop-boundary repaints cleanly. */
      /* speed trainer */
      if (state.speedOn && idx > 0 && idx % state.speedEvery === 0) {
        setBpm(state.bpm + state.speedStep);
      }
    };
    A.transport.onStep = function (info) {
      if (info.chan === 'guitar' && guitarBoard) {
        guitarBoard.setActive({ string: info.string, fret: info.fret });
        scheduleNoteClear(guitarBoard);
      } else if (info.chan === 'bass' && bassBoard && state.showBassBoard) {
        bassBoard.setActive(bassPositionToBoard(info));
        scheduleNoteClear(bassBoard);
      }
      if (state.tab === 'cycle') updateCycleBannerLive();
    };
    if (state.droneOn) A.setDrone(true, rootPc(), state.droneVoicing, state.droneTone);
    A.start();
    $('playBtn').textContent = '■ Stop';
    $('playBtn').classList.add('playing');
  }

  function stopPlayback() {
    A.stop();
    A.setDrone(false);
    /* v1.5.18: Stop is a clean all-stop — the drone was sounding while the
     * transport ran, so it just went silent here. Sync state + checkbox +
     * storage instead of leaving #droneCb checked while no drone sounds
     * (UI/audio desync; the next Play would then restart a drone the user
     * never re-armed). */
    if (state.droneOn) {
      state.droneOn = false;
      var dcb = $('droneCb');
      if (dcb) dcb.checked = false;
      saveSettings();
    }
    if (guitarBoard) guitarBoard.setActive(null);
    if (bassBoard) bassBoard.setActive(null);
    clearBoardTimers();   /* v1.5.19: no highlight may outlive the transport */
    /* v1.5.21: #beatProgress is owned by updateCycleBannerLive(); once the
     * transport stops nothing advances it, so a mid-bar Stop left the bar
     * frozen partway across. Reset to 0% so the cycle tab starts clean. */
    var bp = $('beatProgress');
    if (bp) bp.style.width = '0%';
    $('playBtn').textContent = '▶ Play';
    $('playBtn').classList.remove('playing');
  }

  function scheduleNoteClear(board) {
    /* v1.5.19: PER-BOARD timer. The old module-global activeNoteTimer meant
     * guitar and bass highlights cancelled each other's clear timers — when
     * both boards fired in the same tick, one board's dot stayed .lit
     * permanently (its clear timer had been overwritten before it ran). */
    if (!board) return;
    if (board._clearTimer) clearTimeout(board._clearTimer);
    board._clearTimer = setTimeout(function () {
      board._clearTimer = null;
      if (board) board.setActive(null);
    }, 220);
  }

  function clearBoardTimers() {
    /* v1.5.21: every tab board owns its own clear timer (scheduleNoteClear is
     * per-board). Clearing only the ACTIVE board + bass let a hidden tab's
     * board keep a pending timer whose callback could re-light its dot after
     * Stop — and rebuildBoards() replaces boardsByTab wholesale, orphaning
     * the old boards' timers. Clear every board we know about. */
    var boards = [guitarBoard, bassBoard];
    Object.keys(boardsByTab || {}).forEach(function (tab) {
      var b = boardsByTab[tab];
      if (boards.indexOf(b) < 0) boards.push(b);
    });
    boards.forEach(function (b) {
      if (b && b._clearTimer) { clearTimeout(b._clearTimer); b._clearTimer = null; }
    });
  }

  function bassPositionToBoard(info) {
    /* convert a bass midi to string/fret on the bass board */
    var t = T.TUNINGS.bass;
    for (var s = 0; s < t.midis.length; s++) {
      for (var f = 0; f <= T.FRETS_BASS; f++) {
        if (t.midis[s] + f === info.midi) return { string: s, fret: f };
      }
    }
    return null;
  }

  function refreshEvents() {
    /* force the running transport to rebuild its event list */
    if (A.transport.running) {
      var prevLoopBeats = A.transport.loopBeats;
      A.transport.loopBeats = computeLoopBeats();
      A.transport._eventsForLoop = null;
      /* The scheduler maps its global step counter onto the loop with
       * stepsPerBar() = loopBeats * subdivision. Changing loopBeats on the
       * fly (pattern / shape / clamp / key / tab / cycle-bars changes that
       * alter the run length) silently re-maps that counter mid-loop: notes
       * get skipped or repeated and _loopIndex drifts from the real position.
       * Re-anchor the clock onto the new loop, same as a subdivision change. */
      if (A.transport.loopBeats !== prevLoopBeats) A.rephase();
    }
  }

  /* ================= mixer panel ================= */

  function buildMixerPanel() {
    var panel = $('mixerPanel');
    panel.innerHTML = '';
    panel.classList.add('hidden');
    var grid = el('div', { class: 'mixer-grid' });
    A.CHANNELS.forEach(function (name) {
      var ch = el('div', { class: 'mixer-ch' });
      var label = name.charAt(0).toUpperCase() + name.slice(1);
      ch.appendChild(el('div', { class: 'mixer-label', text: label }));
      var slider = el('input', {
        type: 'range', min: '0', max: '100',
        value: String(Math.round(A.getMixer()[name].vol * 100))
      });
      slider.addEventListener('input', function () {
        A.setChannel(name, { vol: +slider.value / 100 });
        volLabel.textContent = slider.value + '%';
      });
      ch.appendChild(slider);
      var volLabel = el('span', { class: 'mixer-vol', text: Math.round(A.getMixer()[name].vol * 100) + '%' });
      ch.appendChild(volLabel);
      var muteBtn = el('button', { id: 'muteBtn-' + name, class: 'btn btn-mute', text: A.getMixer()[name].muted ? 'Muted' : 'On' });
      muteBtn.addEventListener('click', function () {
        var m = !A.getMixer()[name].muted;
        A.setChannel(name, { muted: m });
        muteBtn.textContent = m ? 'Muted' : 'On';
        muteBtn.classList.toggle('muted', m);
      });
      ch.appendChild(muteBtn);
      grid.appendChild(ch);
    });
    panel.appendChild(grid);
  }

  /* ================= tabs ================= */

  function buildTabs() {
    var nav = $('tabNav');
    nav.innerHTML = '';
    [['scales', 'Scales'], ['arpeggios', 'Arpeggios'], ['cycle', 'Diatonic Cycle']].forEach(function (t) {
      var btn = el('button', { class: 'tab-btn', text: t[1], 'data-tab': t[0] });
      btn.addEventListener('click', function () { switchTab(t[0]); });
      nav.appendChild(btn);
    });
    updateTabs();
  }

  function switchTab(tab) {
    state.tab = tab;
    /* leaving a tab exits any in-progress pattern edit (edit mode is per-tab) */
    state.patternEdit = false;
    updateTabs();
    ensureBoardForTab(tab);
    refreshFretboards();
    updateCustomUI();
    /* repaint the banner at the chord actually playing (mid-play tab switches
     * must not snap back to loop 0 / chord 0) */
    if (tab === 'cycle') updateCycleBanner(null);
    if (A.transport.running) refreshEvents();
    saveSettings();
  }

  function updateTabs() {
    var btns = document.querySelectorAll('.tab-btn');
    btns.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === state.tab); });
    ['scales', 'arpeggios', 'cycle'].forEach(function (t) {
      var sec = $('tab-' + t);
      if (sec) sec.classList.toggle('hidden', t !== state.tab);
    });
  }

  /* ================= selectors (scales / arpeggios) ================= */

  function buildScaleSelector() {
    var sel = $('scaleSel');
    sel.innerHTML = '';
    var groups = {};
    T.SCALES.forEach(function (s) {
      if (!groups[s.group]) {
        var g = document.createElement('optgroup');
        g.label = s.group;
        groups[s.group] = g;
        sel.appendChild(g);
      }
      groups[s.group].appendChild(el('option', { value: s.id, text: s.name }));
    });
    sel.value = state.scaleId;
    sel.addEventListener('change', function () { state.scaleId = sel.value; onTheoryChange(); saveSettings(); });
  }

  function buildArpSelector() {
    var sel = $('arpSel');
    sel.innerHTML = '';
    var groups = {};
    T.ARPEGGIOS.forEach(function (a) {
      if (!groups[a.group]) {
        var g = document.createElement('optgroup');
        g.label = a.group;
        groups[a.group] = g;
        sel.appendChild(g);
      }
      groups[a.group].appendChild(el('option', { value: a.id, text: a.name }));
    });
    sel.value = state.arpId;
    sel.addEventListener('change', function () { state.arpId = sel.value; onTheoryChange(); saveSettings(); });
  }

  function buildPatternSelector(containerId) {
    var sel = $(containerId);
    sel.innerHTML = '';
    [['up', 'Ascending'], ['down', 'Descending'], ['updown', 'Up & Down'],
     ['three', '3-Note Sequences'], ['four', '4-Note Sequences'], ['random', 'Random'],
     ['shape', 'Shape Drill (up & back)']].forEach(function (o) {
      sel.appendChild(el('option', { value: o[0], text: o[1] }));
    });
    sel.value = state.pattern;
    sel.addEventListener('change', function () {
      state.pattern = sel.value;
      var other = containerId === 'patternSel' ? 'patternSel2' : 'patternSel';
      var o = $(other);
      if (o) o.value = state.pattern;
      if (A.transport.running) refreshEvents();
      saveSettings();
    });
  }

  /* ================= shapes / positions ================= */

  /* Single source of truth for shape-picker disabled state: pattern editing,
     a live custom pattern, or no shapes available for the current tab/tuning.
     Both writers (refreshShapeSelector + updateCustomUI) must agree, or the
     last one to run clobbers the other — found via a tuning='bass' boot,
     where the selector collapsed to 'off' yet updateCustomUI re-enabled it,
     leaving a lying (enabled, empty) dropdown. */
  function shapePickersDisabled() {
    var cp = currentCustomPattern();
    return !!(state.patternEdit || (cp && cp.length) || shapesForUI().length === 0);
  }

  /* Fill the shape <select> for a tab with the available positions. */
  function refreshShapeSelector(containerId) {
    var sel = $(containerId);
    if (!sel) return;
    sel.innerHTML = '';
    var off = el('option', { value: 'off', text: 'Off — full neck' });
    sel.appendChild(off);
    var shapes = shapesForUI();
    if (!shapes.length) {
      sel.disabled = true;
      sel.value = 'off';
      return;
    }
    sel.disabled = shapePickersDisabled();
    var auto = el('option', { value: 'auto', text: 'Auto (follow neck focus)' });
    sel.appendChild(auto);
    shapes.forEach(function (sh, i) {
      sel.appendChild(el('option', { value: String(i), text: sh.shortName }));
    });
    if (state.shapeMode === 'off') sel.value = 'off';
    else sel.value = state.shapeMode === 'manual' ? String(activeShapeIndex(shapes)) : 'auto';
  }

  function bindShapeSelector(containerId) {
    var sel = $(containerId);
    if (!sel) return;
    sel.addEventListener('change', function () {
      if (sel.value === 'off') {
        state.shapeMode = 'off';
      } else if (sel.value === 'auto') {
        state.shapeMode = 'auto';
      } else {
        state.shapeMode = 'manual';
        var shapes = computeShapes();
        var sh = shapes[+sel.value];
        if (sh) {
          state.shapeSel = { string: sh.anchorString, fret: sh.anchorFret };
          state.shapeFret = sh.anchorFret;
        }
      }
      onShapeChange();
      saveSettings();
    });
  }

  function onShapeChange() {
    /* keep both tabs' selectors in sync (shared state) */
    refreshShapeSelector('shapeSel');
    refreshShapeSelector('shapeSel2');
    /* adopt the selected shape's window as the neck focus */
    var shapes = computeShapes();
    if (shapes.length) {
      var sh = shapes[activeShapeIndex(shapes)];
      if (sh) {
        state.minFret = sh.minFret;
        state.maxFret = sh.maxFret;
      }
    }
    syncClampUI();
    onClampChange();
  }

  /* ================= neck clamp ================= */

  /* Live refs to every neck-focus clamp box (scales/arpeggios/cycle tabs).
     They share state.minFret/maxFret/hideOutside, so any change must be
     reflected in ALL boxes — otherwise the hidden tabs keep stale sliders and
     dragging one silently overwrites the real state with the stale value. */
  var clampUI = {};

  function syncClampUI() {
    Object.keys(clampUI).forEach(function (id) {
      var u = clampUI[id];
      u.minSlider.value = String(state.minFret);
      u.maxSlider.value = String(state.maxFret);
      u.minLbl.textContent = String(state.minFret);
      u.maxLbl.textContent = String(state.maxFret);
      u.hideCb.checked = state.hideOutside;
    });
  }

  function buildClampControls(containerId) {
    var box = $(containerId);
    box.innerHTML = '';
    var row = el('div', { class: 'clamp-row' });
    row.appendChild(el('label', { text: 'Neck focus:' }));

    var minSlider = el('input', { type: 'range', min: '0', max: '21', value: String(state.minFret) });
    var maxSlider = el('input', { type: 'range', min: '1', max: '22', value: String(state.maxFret) });
    var minLbl = el('span', { class: 'clamp-val', text: String(state.minFret) });
    var maxLbl = el('span', { class: 'clamp-val', text: String(state.maxFret) });

    minSlider.addEventListener('input', function () {
      state.minFret = Math.min(+minSlider.value, state.maxFret - 1);
      syncClampUI();
      onClampChange();
    });
    maxSlider.addEventListener('input', function () {
      state.maxFret = Math.max(+maxSlider.value, state.minFret + 1);
      syncClampUI();
      onClampChange();
    });

    row.appendChild(el('span', { text: 'Min' }));
    row.appendChild(minSlider);
    row.appendChild(minLbl);
    row.appendChild(el('span', { text: 'Max' }));
    row.appendChild(maxSlider);
    row.appendChild(maxLbl);
    box.appendChild(row);

    var presets = el('div', { class: 'preset-row' });
    [['Full Neck', 0, 22], ['Open', 0, 4], ['Pos 1', 5, 8], ['Mid', 7, 12], ['High', 12, 17]].forEach(function (p) {
      var btn = el('button', { class: 'btn btn-sm', text: p[0] });
      btn.addEventListener('click', function () {
        state.minFret = p[1]; state.maxFret = p[2];
        syncClampUI();
        onClampChange();
        saveSettings();
      });
      presets.appendChild(btn);
    });
    box.appendChild(presets);

    var hideWrap = el('label', { class: 'check' });
    var hideCb = el('input', { type: 'checkbox' });
    hideCb.checked = state.hideOutside;
    hideCb.addEventListener('change', function () {
      state.hideOutside = hideCb.checked;
      syncClampUI();
      refreshFretboards();
      saveSettings();
    });
    hideWrap.appendChild(hideCb);
    hideWrap.appendChild(document.createTextNode('Hide notes outside focus zone'));
    box.appendChild(hideWrap);

    clampUI[containerId] = {
      minSlider: minSlider, maxSlider: maxSlider,
      minLbl: minLbl, maxLbl: maxLbl, hideCb: hideCb
    };
  }

  function onClampChange() {
    refreshFretboards();
    if (A.transport.running) refreshEvents();
    saveSettings();
  }

  /* ================= info strip ================= */

  function infoRow(label, value) {
    var row = el('div', { class: 'info-row' });
    row.appendChild(el('span', { class: 'info-label', text: label }));
    row.appendChild(el('span', { class: 'info-value', text: value }));
    return row;
  }

  /* ================= diatonic cycle UI ================= */

  function buildCycleControls() {
    var harmSel = $('cycleHarmonySel');
    harmSel.innerHTML = '';
    [['major', 'Major'], ['minor', 'Natural Minor'], ['harmonicMinor', 'Harmonic Minor']].forEach(function (o) {
      harmSel.appendChild(el('option', { value: o[0], text: o[1] }));
    });
    harmSel.value = state.cycleHarmony;
    harmSel.addEventListener('change', function () { state.cycleHarmony = harmSel.value; onTheoryChange(); saveSettings(); });

    var depthSel = $('cycleDepthSel');
    depthSel.innerHTML = '';
    [['7ths', '7th Chords'], ['triads', 'Triads']].forEach(function (o) {
      depthSel.appendChild(el('option', { value: o[0], text: o[1] }));
    });
    depthSel.value = state.cycleDepth;
    depthSel.addEventListener('change', function () { state.cycleDepth = depthSel.value; onTheoryChange(); saveSettings(); });

    var orderSel = $('cycleOrderSel');
    orderSel.innerHTML = '';
    [['asc', 'Ascending (I→II→III→IV→V→VI→VII)'], ['desc', 'Descending'],
     ['circle', 'Circle of 4ths (I→IV→VII→III→VI→II→V)'], ['random', 'Random']].forEach(function (o) {
      orderSel.appendChild(el('option', { value: o[0], text: o[1] }));
    });
    orderSel.value = state.cycleOrder;
    orderSel.addEventListener('change', function () {
      state.cycleOrder = orderSel.value;
      /* the order mapping changed: drop the live-update memo and repaint the
       * banner now, otherwise NOW/UP NEXT stay stale until the next chord
       * boundary (the memo suppresses re-renders while idx is unchanged) */
      _lastBannerLoop = _lastBannerIdx = -1;
      if (state.tab === 'cycle') updateCycleBanner(null);
      if (A.transport.running) refreshEvents();
      saveSettings();
    });

    var barsSel = $('cycleBarsSel');
    barsSel.innerHTML = '';
    ['1', '2', '4'].forEach(function (b) { barsSel.appendChild(el('option', { value: b, text: b + ' bar' + (b === '1' ? '' : 's') })); });
    barsSel.value = String(state.cycleBars);
    barsSel.addEventListener('change', function () {
      state.cycleBars = +barsSel.value;
      /* chordSpan changed: same memo/banner treatment as the order handler */
      _lastBannerLoop = _lastBannerIdx = -1;
      if (state.tab === 'cycle') updateCycleBanner(null);
      if (A.transport.running) refreshEvents();
      saveSettings();
    });
  }

  function updateCycleBanner(forcedLoopIndex) {
    /* Callers without an explicit loop index (tab switches, order/bars and
     * theory changes) must derive the position from the transport clock the
     * same way updateCycleBannerLive does: transport._loopIndex and
     * transport.loopBeats can be STALE at repaint time, because those changes
     * re-anchor the transport in refreshEvents(), which runs after the
     * repaint. A stale _loopIndex paints a phantom progression (e.g. a
     * cache-missing shuffle for a loop the transport never reaches) and a
     * stale loopBeats gives the wrong chord index. computeLoopBeats()
     * reflects the just-updated state, so the derivation matches what
     * refreshEvents() will anchor to. */
    var loopIndex = forcedLoopIndex;
    var idx;
    if (loopIndex == null && A.transport.running && A.transport._startTime) {
      var ctx = A.ensureContext();
      var bd = 60 / A.transport.bpm;
      var totalBeats = Math.max(1, computeLoopBeats());
      var elapsed = (ctx.currentTime - A.transport._startTime) / bd;
      /* Count-in: subtract the 4-beat count-in bar and clamp to 0 — the
       * same fix as updateCycleBannerLive()/transportBeatPosition() — so
       * this static path agrees with the audio instead of running a bar
       * ahead of it. */
      if (A.transport.countIn) elapsed -= 4;
      if (elapsed < 0) elapsed = 0;
      var loopIdx = Math.floor(elapsed / totalBeats);
      loopIndex = loopIdx;
      idx = Math.floor((elapsed - loopIdx * totalBeats) / (4 * state.cycleBars)) % 7;
    }
    var chords = cycleChordsForLoop(loopIndex || 0);
    var nowEl = $('nowChord'), nextEl = $('nextChord');
    if (!nowEl || !chords.length) return;
    if (idx == null) idx = currentCycleChordIndex();
    /* UP NEXT must show the chord that actually FOLLOWS now — not now itself
     * (the old setCycleBanner(chords, chords, idx, idx) duplicated NOW into
     * UP NEXT whenever playback was stopped or a setting repainted the banner).
     * On the last chord of the loop with random order, the next chord comes
     * from the next loop's fresh shuffle; every other order is deterministic,
     * so wrapping to chord 0 of this loop is already correct. Mirrors the
     * look-ahead in updateCycleBannerLive. */
    var nextIdx = (idx + 1) % chords.length;
    var nextChords = chords;
    if (idx === chords.length - 1 && state.cycleOrder === 'random') {
      nextChords = cycleChordsForLoop((loopIndex || 0) + 1);
      nextIdx = 0;
    }
    setCycleBanner(chords, nextChords, idx, nextIdx);
  }

  /* Paint the NOW/UP NEXT cards + progression strip.
   * `chords` drives the strip; `nextChords` may come from the following
   * loop when the last chord is currently playing (random order differs). */
  function setCycleBanner(chords, nextChords, idx, nextIdx) {
    var nowEl = $('nowChord'), nextEl = $('nextChord');
    if (!nowEl || !chords.length) return;
    var now = chords[idx];
    var next = nextChords[nextIdx];
    nowEl.innerHTML = '';
    nowEl.appendChild(el('span', { class: 'banner-label', text: 'NOW PLAYING' }));
    nowEl.appendChild(el('span', { class: 'banner-chord', text: now.name }));
    nowEl.appendChild(el('span', { class: 'banner-roman', text: '(' + now.roman + ')' }));
    nextEl.innerHTML = '';
    nextEl.appendChild(el('span', { class: 'banner-label', text: 'UP NEXT' }));
    nextEl.appendChild(el('span', { class: 'banner-chord banner-next', text: next.name }));
    nextEl.appendChild(el('span', { class: 'banner-roman', text: '(' + next.roman + ')' }));
    renderProgressionStrip(chords, idx);
  }

  var _lastBannerLoop = -1;
  var _lastBannerIdx = -1;

  function updateCycleBannerLive() {
    var t = A.transport;
    var bar = $('beatProgress');
    if (!t.running || !t._startTime) return;
    var ctx = A.ensureContext();
    var bd = 60 / t.bpm;
    var totalBeats = Math.max(1, t.loopBeats || 4);
    var elapsed = (ctx.currentTime - t._startTime) / bd;
    /* Count-in: subtract the 4-beat count-in bar (musical beat 0 starts 4
     * beats after _startTime) and clamp to 0, so the progress bar sits at
     * 0% and chord 0 stays queued until the music actually starts — instead
     * of running a full bar ahead of the audio. */
    if (t.countIn) elapsed -= 4;
    if (elapsed < 0) elapsed = 0;
    var loopIdx = Math.floor(elapsed / totalBeats);
    var beatInLoop = elapsed - loopIdx * totalBeats;
    if (bar) bar.style.width = Math.min(100, (beatInLoop / totalBeats) * 100) + '%';

    var barsPerChord = state.cycleBars;
    var chordSpan = 4 * barsPerChord;
    var idx = Math.floor(beatInLoop / chordSpan) % 7;
    var chords = cycleChordsForLoop(loopIdx);
    if (!chords.length) return;

    if (loopIdx === _lastBannerLoop && idx === _lastBannerIdx) return;
    _lastBannerLoop = loopIdx;
    _lastBannerIdx = idx;

    /* if we're on the last chord, look ahead into the next loop's order */
    var nextChords = chords;
    var nextIdx = (idx + 1) % chords.length;
    var lastChordEnd = chordSpan * (idx + 1);
    if (idx === chords.length - 1 && lastChordEnd > totalBeats - 0.001) {
      nextChords = cycleChordsForLoop(loopIdx + 1);
      nextIdx = 0;
    }
    setCycleBanner(chords, nextChords, idx, nextIdx);
  }

  function renderProgressionStrip(chords, activeIdx) {
    var strip = $('progressionStrip');
    if (!strip) return;
    strip.innerHTML = '';
    chords.forEach(function (c, i) {
      var chip = el('div', { class: 'prog-chip' + (i === activeIdx ? ' active' : ''), text: c.name });
      chip.appendChild(el('span', { class: 'prog-roman', text: c.roman }));
      strip.appendChild(chip);
    });
  }

  /* ================= band panel (tones, bass, drone, metro, speed) ================= */

  function buildBandPanel() {
    var panel = $('bandPanel');
    panel.innerHTML = '';

    /* guitar tone */
    panel.appendChild(controlGroup('Guitar Tone', function (g) {
      var sel = el('select', { id: 'guitarToneSel' });
      Object.keys(A.GUITAR_TONES).forEach(function (id) {
        sel.appendChild(el('option', { value: id, text: A.GUITAR_TONES[id] }));
      });
      sel.value = state.guitarTone;
      sel.addEventListener('change', function () { state.guitarTone = sel.value; A.transport.guitarTone = sel.value; saveSettings(); });
      g.appendChild(sel);
    }));

    /* label mode */
    panel.appendChild(controlGroup('Fretboard Labels', function (g) {
      var btnN = el('button', { class: 'btn btn-sm', text: 'Note Names' });
      var btnI = el('button', { class: 'btn btn-sm', text: 'Intervals' });
      function refresh() {
        btnN.classList.toggle('active', state.labelMode === 'notes');
        btnI.classList.toggle('active', state.labelMode === 'intervals');
      }
      btnN.addEventListener('click', function () { state.labelMode = 'notes'; refresh(); refreshFretboards(); saveSettings(); });
      btnI.addEventListener('click', function () { state.labelMode = 'intervals'; refresh(); refreshFretboards(); saveSettings(); });
      g.appendChild(btnN); g.appendChild(btnI);
      refresh();
    }));

    /* bass */
    panel.appendChild(controlGroup('Bass Player', function (g) {
      var onWrap = el('label', { class: 'check' });
      var cb = el('input', { type: 'checkbox', id: 'bassCb' });
      cb.checked = state.bassOn;
      cb.addEventListener('change', function () { state.bassOn = cb.checked; if (A.transport.running) refreshEvents(); saveSettings(); });
      onWrap.appendChild(cb); onWrap.appendChild(document.createTextNode('Enable bass'));
      g.appendChild(onWrap);

      var patSel = el('select', { id: 'bassPatternSel' });
      Object.keys(B.PATTERNS).forEach(function (id) {
        patSel.appendChild(el('option', { value: id, text: B.PATTERNS[id] }));
      });
      patSel.value = state.bassPattern;
      patSel.addEventListener('change', function () { state.bassPattern = patSel.value; if (A.transport.running) refreshEvents(); saveSettings(); });
      g.appendChild(patSel);

      var toneSel = el('select', { id: 'bassToneSel' });
      Object.keys(A.BASS_TONES).forEach(function (id) {
        toneSel.appendChild(el('option', { value: id, text: A.BASS_TONES[id] }));
      });
      toneSel.value = state.bassTone;
      toneSel.addEventListener('change', function () { state.bassTone = toneSel.value; A.transport.bassTone = toneSel.value; saveSettings(); });
      g.appendChild(toneSel);
    }));

    /* drone */
    panel.appendChild(controlGroup('Drone', function (g) {
      var onWrap = el('label', { class: 'check' });
      var cb = el('input', { type: 'checkbox', id: 'droneCb' });
      cb.checked = state.droneOn;
      cb.addEventListener('change', function () {
        state.droneOn = cb.checked;
        /* v1.5.18: pass the tone too — without it the audio module kept its
         * own 'saw' default, so toggling the drone on before Play ignored a
         * persisted 'organ'/'strings' selection (UI/audio desync). */
        A.setDrone(state.droneOn, rootPc(), state.droneVoicing, state.droneTone);
        saveSettings();
      });
      onWrap.appendChild(cb); onWrap.appendChild(document.createTextNode('Enable drone'));
      g.appendChild(onWrap);

      var voicingSel = el('select', { id: 'droneVoicingSel' });
      [['root', 'Root Only'], ['power', 'Root + 5th (Power)'], ['pad', 'Full Chord Pad']].forEach(function (o) {
        voicingSel.appendChild(el('option', { value: o[0], text: o[1] }));
      });
      voicingSel.value = state.droneVoicing;
      voicingSel.addEventListener('change', function () {
        state.droneVoicing = voicingSel.value;
        A.setDrone(state.droneOn, rootPc(), state.droneVoicing, state.droneTone);
        saveSettings();
      });
      g.appendChild(voicingSel);

      var toneSel = el('select', { id: 'droneToneSel' });
      Object.keys(A.DRONE_TONES).forEach(function (k) {
        toneSel.appendChild(el('option', { value: k, text: A.DRONE_TONES[k].label }));
      });
      toneSel.value = state.droneTone;
      toneSel.addEventListener('change', function () {
        state.droneTone = toneSel.value;
        A.setDroneTone(state.droneTone);   /* rebuilds the stack if sounding */
        saveSettings();
      });
      g.appendChild(toneSel);
    }));

    /* metronome */
    panel.appendChild(controlGroup('Metronome', function (g) {
      var onWrap = el('label', { class: 'check' });
      var cb = el('input', { type: 'checkbox', id: 'metroCb' });
      cb.checked = state.metroOn;
      cb.addEventListener('change', function () { state.metroOn = cb.checked; A.transport.metroOn = cb.checked; saveSettings(); });
      onWrap.appendChild(cb); onWrap.appendChild(document.createTextNode('Enable metronome'));
      g.appendChild(onWrap);

      var toneSel = el('select', { id: 'metroToneSel' });
      Object.keys(A.METRO_TONES).forEach(function (id) {
        toneSel.appendChild(el('option', { value: id, text: A.METRO_TONES[id] }));
      });
      toneSel.value = state.metroTone;
      toneSel.addEventListener('change', function () { state.metroTone = toneSel.value; A.transport.metroTone = toneSel.value; saveSettings(); });
      g.appendChild(toneSel);

      var feelSel = el('select', { id: 'metroFeelSel' });
      [['all', 'All Beats (Accent 1)'], ['backbeat', '2 & 4 Backbeat']].forEach(function (o) {
        feelSel.appendChild(el('option', { value: o[0], text: o[1] }));
      });
      feelSel.value = state.metroFeel;
      feelSel.addEventListener('change', function () { state.metroFeel = feelSel.value; A.transport.metroFeel = feelSel.value; saveSettings(); });
      g.appendChild(feelSel);
    }));

    /* speed trainer */
    panel.appendChild(controlGroup('Speed Trainer', function (g) {
      var onWrap = el('label', { class: 'check' });
      var cb = el('input', { type: 'checkbox', id: 'speedCb' });
      cb.checked = state.speedOn;
      cb.addEventListener('change', function () { state.speedOn = cb.checked; updateSpeedHint(); saveSettings(); });
      onWrap.appendChild(cb); onWrap.appendChild(document.createTextNode('Auto BPM ramp'));
      g.appendChild(onWrap);

      var stepSel = el('select', { id: 'speedStepSel' });
      [['2', '+2 BPM'], ['5', '+5 BPM']].forEach(function (o) {
        stepSel.appendChild(el('option', { value: o[0], text: o[1] }));
      });
      stepSel.value = String(state.speedStep);
      stepSel.addEventListener('change', function () { state.speedStep = +stepSel.value; updateSpeedHint(); saveSettings(); });
      g.appendChild(stepSel);

      var everySel = el('select', { id: 'speedEverySel' });
      ['1', '2', '4', '8'].forEach(function (n) {
        everySel.appendChild(el('option', { value: n, text: 'every ' + n + ' loop' + (n === '1' ? '' : 's') }));
      });
      everySel.value = String(state.speedEvery);
      everySel.addEventListener('change', function () { state.speedEvery = +everySel.value; updateSpeedHint(); saveSettings(); });
      g.appendChild(everySel);

      var hint = el('span', { id: 'speedHint', class: 'speed-hint hidden' });
      g.appendChild(hint);
      updateSpeedHint();
    }));

    /* bass fretboard toggle */
    panel.appendChild(controlGroup('Bass Fretboard', function (g) {
      var btn = el('button', { class: 'btn', id: 'bassBoardBtn', text: state.showBassBoard ? 'Hide Bass Fretboard' : 'Show Bass Fretboard' });
      btn.addEventListener('click', function () {
        state.showBassBoard = !state.showBassBoard;
        btn.textContent = state.showBassBoard ? 'Hide Bass Fretboard' : 'Show Bass Fretboard';
        $('bassBoardSection').classList.toggle('hidden', !state.showBassBoard);
        saveSettings();
      });
      g.appendChild(btn);
    }));
  }

  function controlGroup(title, buildFn) {
    var group = el('div', { class: 'band-group' });
    group.appendChild(el('div', { class: 'band-title', text: title }));
    var body = el('div', { class: 'band-body' });
    buildFn(body);
    group.appendChild(body);
    return group;
  }

  /* ================= fretboards ================= */

  /* Per-tab DOM ids: each tab section owns its own board, legend and info strip. */
  function tabBoardIds(tab) {
    return {
      board:  tab === 'scales' ? 'guitarBoard' : tab === 'arpeggios' ? 'guitarBoard2' : 'guitarBoard3',
      legend: tab === 'scales' ? 'fbLegend'    : tab === 'arpeggios' ? 'fbLegend2'    : 'fbLegend3',
      info:   tab === 'scales' ? 'infoStrip'   : tab === 'arpeggios' ? 'infoStrip2'   : 'infoStrip3'
    };
  }

  function makeGuitarClickHandler() {
    return function (string, fret, midi) {
      /* Custom-pattern edit mode: a click picks/unpicks the note instead of
       * playing it, so the user can compose the exact loop they want. */
      if (state.patternEdit) {
        toggleCustomNote(string, fret, midi);
        return;
      }
      A.ensureContext();
      A.playGuitarNote(T.midiToFreq(midi), A.ensureContext().currentTime, 0.6, 0.9, state.guitarTone);
      var board = boardsByTab[state.tab];
      if (board) {
        board.setActive({ string: string, fret: fret });
        scheduleNoteClear(board);
      }
    };
  }

  /* Lazily create (or fetch) the guitar board for a tab. */
  function ensureBoardForTab(tab) {
    tab = tab || state.tab;
    if (!boardsByTab[tab]) {
      var container = $(tabBoardIds(tab).board);
      if (!container) return null;
      container.innerHTML = '';
      boardsByTab[tab] = F.createGuitarBoard(container, {
        tuning: state.tuning,
        onFretClick: makeGuitarClickHandler()
      });
    }
    guitarBoard = boardsByTab[tab];
    return boardsByTab[tab];
  }

  /* Full rebuild: all three tab boards + the bass board (e.g. after a tuning
   * change, since boards bake open-string pitches at construction time). */
  function rebuildBoards() {
    /* v1.5.21: kill pending per-board clear timers BEFORE the boards are
     * replaced — rebuildBoards runs on tuning changes (possibly mid-play),
     * and the old boards' timers would otherwise outlive them and fire
     * setActive() on orphaned boards. */
    clearBoardTimers();
    boardsByTab = {};
    guitarBoard = null;
    ensureBoardForTab('scales');
    ensureBoardForTab('arpeggios');
    ensureBoardForTab('cycle');
    guitarBoard = boardsByTab[state.tab] || null;
    var bc = $('bassBoard');
    if (bc) {
      bc.innerHTML = '';
      bassBoard = F.createBassBoard(bc, {
        onFretClick: function (string, fret, midi) {
          A.ensureContext();
          A.playBassNote(T.midiToFreq(midi), A.ensureContext().currentTime, 0.7, 0.9, state.bassTone);
          if (bassBoard) {
            bassBoard.setActive({ string: string, fret: fret });
            scheduleNoteClear(bassBoard);
          }
        }
      });
    }
    refreshFretboards();
  }

  function refreshFretboards() {
    var pcs = activePcMap();
    var names = pcNameMap();
    var ids = tabBoardIds(state.tab);
    var board = boardsByTab[state.tab];
    /* which cells belong to the active shape (for highlighting). Suppressed
     * while a custom pattern is live so only the picked notes stand out. */
    var shapeCells = null;
    var shapes = computeShapes();
    if (shapes.length && !currentCustomPattern()) {
      var sh = shapes[activeShapeIndex(shapes)];
      if (sh) {
        shapeCells = {};
        sh.positions.forEach(function (p) { shapeCells[p.string + ':' + p.fret] = true; });
      }
    }
    /* custom-pattern picks (scales/arpeggios tabs only) get an accent ring */
    var selectedCells = (state.tab === 'scales' || state.tab === 'arpeggios')
      ? selectedCellsMap() : null;
    if (board) {
      board.setState({
        activePcs: pcs,
        pcNames: names,
        rootPc: rootPc(),
        labelMode: state.labelMode,
        minFret: state.minFret,
        maxFret: state.maxFret,
        hideOutside: state.hideOutside,
        tuningId: state.tuning,
        shapeCells: shapeCells,
        selectedCells: selectedCells
      });
    }
    if (bassBoard) {
      bassBoard.setState({
        activePcs: pcs,
        pcNames: names,
        rootPc: rootPc(),
        labelMode: state.labelMode,
        minFret: 0,
        maxFret: T.FRETS_BASS,
        hideOutside: false
      });
    }
    F.renderLegend($(ids.legend));
    updateInfoStripForTab(ids.info);
  }

  function onTheoryChange() {
    refreshShapeSelector('shapeSel');
    refreshShapeSelector('shapeSel2');
    refreshFretboards();
    A.refreshDroneRoot(rootPc());
    if (state.tab === 'cycle') {
      /* harmony/depth/key changed: every chord behind the banner is new —
       * drop the live-update memo (as the order/bars handlers do) so the next
       * live tick repaints too, and repaint the static banner at the chord
       * actually playing rather than snapping back to loop 0 / chord 0. */
      _lastBannerLoop = _lastBannerIdx = -1;
      updateCycleBanner(null);
    }
    if (A.transport.running) refreshEvents();
  }

  /* ================= keyboard shortcuts ================= */

  function bindShortcuts() {
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      /* Inputs/selects/textareas own their keys entirely. A focused BUTTON
       * fires its native click on space/enter, so those two keys must not
       * double-fire — but v1.5.19 blocks ONLY those there: S/M/D/B/G and the
       * arrow shortcuts keep working after clicking Play/Tab/Swing/preset
       * buttons (the old guard dropped every shortcut on any focused button). */
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (tag === 'button' && (e.key === ' ' || e.key === 'Enter')) return;
      /* Never hijack browser/system combos (Ctrl+S save, Ctrl+D bookmark…). */
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          togglePlay();
          break;
        case 's': case 'S':
          toggleFeel();
          break;
        case 'm': case 'M': {
          state.metroOn = !state.metroOn;
          A.transport.metroOn = state.metroOn;
          var cb = $('metroCb');
          if (cb) cb.checked = state.metroOn;
          saveSettings();
          break;
        }
        case 'd': case 'D': {
          state.droneOn = !state.droneOn;
          A.setDrone(state.droneOn, rootPc(), state.droneVoicing, state.droneTone);
          var dcb = $('droneCb');
          if (dcb) dcb.checked = state.droneOn;
          saveSettings();
          break;
        }
        case 'b': case 'B': {
          state.bassOn = !state.bassOn;
          var bcb = $('bassCb');
          if (bcb) bcb.checked = state.bassOn;
          if (A.transport.running) refreshEvents();
          saveSettings();
          break;
        }
        case 'g': case 'G': {
          var ch = A.getMixer().guitar;
          var gm = !ch.muted;
          A.setChannel('guitar', { muted: gm });
          /* keep the mixer button label in sync (it only updated on click) */
          var gmb = $('muteBtn-guitar');
          if (gmb) {
            gmb.textContent = gm ? 'Muted' : 'On';
            gmb.classList.toggle('muted', gm);
          }
          saveSettings();
          break;
        }
        case 'ArrowUp':
          e.preventDefault();
          setBpm(state.bpm + 5);
          break;
        case 'ArrowDown':
          e.preventDefault();
          setBpm(state.bpm - 5);
          break;
      }
    });
  }

  /* ================= static layout ================= */

  function buildLayout() {
    var main = $('mainContent');
    main.innerHTML = '';

    /* --- Scales tab --- */
    var scales = el('section', { id: 'tab-scales', class: 'tab-section' });
    var scalesTop = el('div', { class: 'tab-top' });
    var scaleCtl = el('div', { class: 'selector-box' });
    scaleCtl.appendChild(el('label', { text: 'Scale' }));
    scaleCtl.appendChild(el('select', { id: 'scaleSel', class: 'big-select' }));
    scalesTop.appendChild(scaleCtl);
    var patternBox = el('div', { class: 'selector-box' });
    patternBox.appendChild(el('label', { text: 'Pattern' }));
    patternBox.appendChild(el('select', { id: 'patternSel' }));
    scalesTop.appendChild(patternBox);
    var shapeBox = el('div', { class: 'selector-box' });
    shapeBox.appendChild(el('label', { text: 'Shape / Position' }));
    var shapeRow = el('div', { class: 'shape-row' });
    shapeRow.appendChild(el('select', { id: 'shapeSel' }));
    shapeBox.appendChild(shapeRow);
    /* custom-pattern editor + "underneath the root" toggle */
    var customRow = el('div', { class: 'shape-row' });
    var customBtn = el('button', { id: 'customBtn', class: 'btn btn-sm', text: '✏️ Customize' });
    customBtn.addEventListener('click', function () {
      if (state.patternEdit) finalizePatternEdit(); else startPatternEdit();
    });
    customRow.appendChild(customBtn);
    var customClearBtn = el('button', { id: 'customClearBtn', class: 'btn btn-sm', text: '🗑 Clear', style: 'display:none' });
    customClearBtn.addEventListener('click', clearCustomPattern);
    customRow.appendChild(customClearBtn);
    shapeBox.appendChild(customRow);
    var belowRootRow = el('label', { class: 'check' });
    var belowRootCb = el('input', { type: 'checkbox', id: 'belowRootCb' });
    belowRootCb.checked = !!state.belowRoot;
    belowRootCb.addEventListener('change', function () {
      state.belowRoot = belowRootCb.checked;
      saveSettings();
      refreshFretboards();
      refreshEvents();                 /* run length may change */
      if (A.transport.running) A.rephase();
    });
    belowRootRow.appendChild(belowRootCb);
    belowRootRow.appendChild(el('span', { text: 'Include notes below the root' }));
    shapeBox.appendChild(belowRootRow);
    shapeBox.appendChild(el('div', { id: 'customHint', class: 'custom-hint' }));
    scalesTop.appendChild(shapeBox);
    var resetBox = el('div', { class: 'selector-box' });
    resetBox.appendChild(el('label', { text: 'Reset' }));
    var resetBtn = el('button', { id: 'resetBtnScales', class: 'btn btn-reset', text: '↺ Reset to Defaults' });
    resetBtn.addEventListener('click', resetAll);
    resetBox.appendChild(resetBtn);
    scalesTop.appendChild(resetBox);
    scales.appendChild(scalesTop);
    scales.appendChild(el('div', { id: 'infoStrip', class: 'info-strip' }));
    scales.appendChild(el('div', { id: 'guitarBoard', class: 'fb-container' }));
    scales.appendChild(el('div', { id: 'fbLegend', class: 'fb-legend' }));
    var clampBox1 = el('div', { class: 'clamp-box' });
    clampBox1.appendChild(el('div', { class: 'clamp-title', text: 'Neck Focus / Fret Range' }));
    clampBox1.appendChild(el('div', { id: 'clampControls' }));
    scales.appendChild(clampBox1);
    main.appendChild(scales);

    /* --- Arpeggios tab --- */
    var arps = el('section', { id: 'tab-arpeggios', class: 'tab-section hidden' });
    var arpsTop = el('div', { class: 'tab-top' });
    var arpCtl = el('div', { class: 'selector-box' });
    arpCtl.appendChild(el('label', { text: 'Arpeggio' }));
    arpCtl.appendChild(el('select', { id: 'arpSel', class: 'big-select' }));
    arpsTop.appendChild(arpCtl);
    var patternBox2 = el('div', { class: 'selector-box' });
    patternBox2.appendChild(el('label', { text: 'Pattern' }));
    patternBox2.appendChild(el('select', { id: 'patternSel2' }));
    arpsTop.appendChild(patternBox2);
    var shapeBox2 = el('div', { class: 'selector-box' });
    shapeBox2.appendChild(el('label', { text: 'Shape / Position' }));
    var shapeRow2 = el('div', { class: 'shape-row' });
    shapeRow2.appendChild(el('select', { id: 'shapeSel2' }));
    shapeBox2.appendChild(shapeRow2);
    /* custom-pattern editor (arpeggio runs already include every chord tone,
     * root and below, so there is no separate below-root toggle here) */
    var customRow2 = el('div', { class: 'shape-row' });
    var customBtn2 = el('button', { id: 'customBtn2', class: 'btn btn-sm', text: '✏️ Customize' });
    customBtn2.addEventListener('click', function () {
      if (state.patternEdit) finalizePatternEdit(); else startPatternEdit();
    });
    customRow2.appendChild(customBtn2);
    var customClearBtn2 = el('button', { id: 'customClearBtn2', class: 'btn btn-sm', text: '🗑 Clear', style: 'display:none' });
    customClearBtn2.addEventListener('click', clearCustomPattern);
    customRow2.appendChild(customClearBtn2);
    shapeBox2.appendChild(customRow2);
    shapeBox2.appendChild(el('div', { id: 'customHint2', class: 'custom-hint' }));
    arpsTop.appendChild(shapeBox2);
    var resetBox2 = el('div', { class: 'selector-box' });
    resetBox2.appendChild(el('label', { text: 'Reset' }));
    var resetBtn2 = el('button', { id: 'resetBtnArps', class: 'btn btn-reset', text: '↺ Reset to Defaults' });
    resetBtn2.addEventListener('click', resetAll);
    resetBox2.appendChild(resetBtn2);
    arpsTop.appendChild(resetBox2);
    arps.appendChild(arpsTop);
    arps.appendChild(el('div', { id: 'infoStrip2', class: 'info-strip' }));
    arps.appendChild(el('div', { id: 'guitarBoard2', class: 'fb-container' }));
    arps.appendChild(el('div', { id: 'fbLegend2', class: 'fb-legend' }));
    var clampBox2 = el('div', { class: 'clamp-box' });
    clampBox2.appendChild(el('div', { class: 'clamp-title', text: 'Neck Focus / Fret Range' }));
    clampBox2.appendChild(el('div', { id: 'clampControls2' }));
    arps.appendChild(clampBox2);
    main.appendChild(arps);

    /* --- Diatonic Cycle tab --- */
    var cycle = el('section', { id: 'tab-cycle', class: 'tab-section hidden' });
    var cycleTop = el('div', { class: 'tab-top cycle-top' });
    [['cycleHarmonySel', 'Scale Harmony'], ['cycleDepthSel', 'Chord Depth'],
     ['cycleOrderSel', 'Progression Order'], ['cycleBarsSel', 'Bars per Chord']].forEach(function (o) {
      var box = el('div', { class: 'selector-box' });
      box.appendChild(el('label', { text: o[1] }));
      box.appendChild(el('select', { id: o[0] }));
      cycleTop.appendChild(box);
    });
    var resetBox3 = el('div', { class: 'selector-box' });
    resetBox3.appendChild(el('label', { text: 'Reset' }));
    var resetBtn3 = el('button', { id: 'resetBtnCycle', class: 'btn btn-reset', text: '↺ Reset to Defaults' });
    resetBtn3.addEventListener('click', resetAll);
    resetBox3.appendChild(resetBtn3);
    cycleTop.appendChild(resetBox3);
    cycle.appendChild(cycleTop);

    var banners = el('div', { class: 'cycle-banners' });
    banners.appendChild(el('div', { id: 'nowChord', class: 'banner banner-now' }));
    banners.appendChild(el('div', { id: 'nextChord', class: 'banner banner-next-box' }));
    cycle.appendChild(banners);
    var progWrap = el('div', { class: 'beat-progress-wrap' });
    progWrap.appendChild(el('div', { id: 'beatProgress', class: 'beat-progress' }));
    cycle.appendChild(progWrap);
    cycle.appendChild(el('div', { id: 'progressionStrip', class: 'progression-strip' }));
    cycle.appendChild(el('div', { id: 'infoStrip3', class: 'info-strip' }));
    cycle.appendChild(el('div', { id: 'guitarBoard3', class: 'fb-container' }));
    cycle.appendChild(el('div', { id: 'fbLegend3', class: 'fb-legend' }));
    var clampBox3 = el('div', { class: 'clamp-box' });
    clampBox3.appendChild(el('div', { class: 'clamp-title', text: 'Neck Focus / Fret Range' }));
    clampBox3.appendChild(el('div', { id: 'clampControls3' }));
    cycle.appendChild(clampBox3);
    main.appendChild(cycle);
  }

  /* One board instance per tab section, cached in boardsByTab (declared with
   * the other module state). ensureBoardForTab / rebuildBoards above manage them. */

  function updateInfoStripForTab(infoId) {
    var strip = $(infoId);
    if (!strip) return;
    strip.innerHTML = '';
    var shapes = computeShapes();
    var activeShape = shapes.length ? shapes[activeShapeIndex(shapes)] : null;
    if (state.tab === 'arpeggios') {
      var arp = currentArp();
      var notes = T.arpeggioNotes(state.key, state.arpId, state.spelling);
      strip.appendChild(infoRow('Chord', state.key + ' ' + arp.name));
      strip.appendChild(infoRow('Formula', T.arpeggioFormula(state.arpId)));
      strip.appendChild(infoRow('Notes', notes.map(function (n) { return n.name; }).join('  ')));
      if (activeShape) strip.appendChild(infoRow('Position', activeShape.name));
    } else if (state.tab === 'scales') {
      var sc = currentScale();
      var snotes = T.scaleNotes(state.key, state.scaleId, state.spelling);
      var rel = T.relatives(state.key);
      strip.appendChild(infoRow('Scale', state.key + ' ' + sc.name));
      strip.appendChild(infoRow('Formula', T.scaleFormula(state.scaleId)));
      strip.appendChild(infoRow('Notes', snotes.map(function (n) { return n.name; }).join('  ')));
      if (rel) strip.appendChild(infoRow('Relatives', rel.major + ' major / ' + rel.minor + ' minor'));
      if (activeShape) strip.appendChild(infoRow('Position', activeShape.name));
    } else {
      var chords = T.diatonicChords(state.key, state.cycleHarmony, state.cycleDepth === 'triads' ? 'triads' : '7ths', state.spelling);
      strip.appendChild(infoRow('Walkthrough', state.key + ' ' +
        (state.cycleHarmony === 'major' ? 'Major' : state.cycleHarmony === 'minor' ? 'Natural Minor' : 'Harmonic Minor') +
        ' — ' + (state.cycleDepth === 'triads' ? 'Triads' : '7th Chords')));
      strip.appendChild(infoRow('Progression', chords.map(function (c) { return c.name + ' (' + c.roman + ')'; }).join(' → ')));
    }
  }

  /* ================= init ================= */

  /* Build (or rebuild) every UI surface from the current state. Used by both
   * init() and resetAll(); every builder here clears its container or binds
   * to freshly created elements, so re-running it never duplicates listeners. */
  function buildAllUI() {
    buildLayout();
    buildStudioBar();
    buildMixerPanel();
    buildTabs();
    buildScaleSelector();
    buildArpSelector();
    buildPatternSelector('patternSel');
    buildPatternSelector('patternSel2');
    refreshShapeSelector('shapeSel');
    refreshShapeSelector('shapeSel2');
    bindShapeSelector('shapeSel');
    bindShapeSelector('shapeSel2');
    buildCycleControls();
    buildBandPanel();

    /* clamp controls for each tab */
    buildClampControls('clampControls');
    buildClampControls('clampControls2');
    buildClampControls('clampControls3');

    /* bass board section visibility + all fretboards (single code path) */
    var bsec = $('bassBoardSection');
    bsec.classList.toggle('hidden', !state.showBassBoard);
    rebuildBoards();

    /* apply stored transport state */
    A.transport.bpm = state.bpm;
    A.transport.swing = state.swing;
    A.transport.swingRatio = state.swingRatio;
    A.transport.subdivision = state.subdivision;
    A.transport.metroOn = state.metroOn;
    A.transport.metroTone = state.metroTone;
    A.transport.metroFeel = state.metroFeel;
    A.transport.guitarTone = state.guitarTone;
    A.transport.bassTone = state.bassTone;
    /* v1.5.18: push the persisted (or just-reset) drone tone into the audio
     * module at build time, so it takes effect even before Play is pressed —
     * the module's internal droneTone used to sit on its 'saw' default until
     * the user touched the tone select. */
    A.setDroneTone(state.droneTone);

    /* reflect any restored custom-pattern / below-root state in the UI */
    updateCustomUI();
    var brc = $('belowRootCb');
    if (brc) brc.checked = !!state.belowRoot;

    /* A cycle-tab boot must show the progression immediately: the strip is
     * only populated by updateCycleBanner, which tab-switch and playback
     * call — without this the banner sat empty on a restored cycle session. */
    if (state.tab === 'cycle') updateCycleBanner(0);
  }

  /* Reset everything — state, mixer, transport and UI — back to the factory
   * defaults, on every page. Persisted settings are overwritten with the
   * defaults so a reload lands in the same state. */
  function resetAll() {
    if (A.transport.running) stopPlayback();
    Object.keys(DEFAULT_STATE).forEach(function (k) {
      if (k === 'shapeSel') {
        state.shapeSel = { string: DEFAULT_STATE.shapeSel.string, fret: DEFAULT_STATE.shapeSel.fret };
      } else {
        state[k] = DEFAULT_STATE[k];
      }
    });
    A.resetMixer();
    loopCount = 0;
    clearBoardTimers();   /* v1.5.19: was the module-global activeNoteTimer */
    buildAllUI();
    saveSettings();
  }

  function init() {
    loadSettings();

    buildAllUI();
    bindShortcuts();

    /* footer version */
    var footer = $('footerVersion');
    if (footer) footer.textContent = 'v' + (window.SA_VERSION || '1.0.0') + ' · built ' + (window.SA_BUILDDATE || '');

    /* live beat progress updater */
    setInterval(function () {
      if (A.transport.running && state.tab === 'cycle') updateCycleBannerLive();
    }, 80);

    /* first user gesture unlocks audio */
    var unlock = function () {
      A.ensureContext();
      document.removeEventListener('click', unlock);
    };
    document.addEventListener('click', unlock);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  SA.App = {
    getState: function () { return state; },
    togglePlay: togglePlay,
    setBpm: setBpm
  };
})(window.SA);