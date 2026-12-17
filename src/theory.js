/* ============================================================
 * Ultimate Guitar Scale & Arpeggio Practice Studio
 * theory.js — music theory core
 *   • 12 keys with key-appropriate enharmonic spelling
 *   • Scale library (modes, minor/jazz, pentatonic/blues, exotic)
 *   • Arpeggio library (triads, 7ths, extended/altered)
 *   • Diatonic harmony tables (Key Walkthrough mode)
 *   • Fretboard / position mapping math
 * ============================================================ */
window.SA = window.SA || {};

(function (SA) {
  'use strict';

  /* ---------- pitch / letter helpers ---------- */

  var LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  var NAT_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  function letterIndex(name) { return LETTERS.indexOf(name.charAt(0).toUpperCase()); }
  function pcOfLetter(letter) { return NAT_PC[letter.toUpperCase()]; }

  /* Spell a pitch class using a given letter (accidental inferred). */
  function spellWithLetter(pc, letter) {
    var nat = pcOfLetter(letter);
    var diff = ((pc - nat) % 12 + 12) % 12;
    if (diff === 0) return letter;
    if (diff <= 2) return letter + String.fromCharCode(9839).repeat(diff);      // ♯
    return letter + String.fromCharCode(9837).repeat(12 - diff);                // ♭
  }

  /* Standard chromatic tables (rotated to any root for passing-tone spelling). */
  var SHARP_CHROM = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  var FLAT_CHROM  = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

  /* ---------- keys ---------- */
  /* Each key: id, display label, root pitch class, default (auto) major spelling.
   * `sharpMajor` is used when the user forces ♯ spelling; `flatMajor` when ♭. */

  var KEYS = [
    { id: 'C',  label: 'C',        rootPc: 0,  auto: ['C','D','E','F','G','A','B'],
      sharp: ['C','D','E','F','G','A','B'],
      flat:  ['C','D','E','F','G','A','B'] },
    { id: 'Db', label: 'D♭ / C♯', rootPc: 1,  auto: ['D♭','E♭','F','G♭','A♭','B♭','C'],
      sharp: ['C♯','D♯','E♯','F♯','G♯','A♯','B♯'],
      flat:  ['D♭','E♭','F','G♭','A♭','B♭','C'] },
    { id: 'D',  label: 'D',        rootPc: 2,  auto: ['D','E','F♯','G','A','B','C♯'],
      sharp: ['D','E','F♯','G','A','B','C♯'],
      flat:  ['D','E','F♯','G','A','B','C♯'] },
    { id: 'Eb', label: 'E♭',       rootPc: 3,  auto: ['E♭','F','G','A♭','B♭','C','D'],
      sharp: ['D♯','E♯','F♯♯','G♯','A♯','B♯','C♯♯'],
      flat:  ['E♭','F','G','A♭','B♭','C','D'] },
    { id: 'E',  label: 'E',        rootPc: 4,  auto: ['E','F♯','G♯','A','B','C♯','D♯'],
      sharp: ['E','F♯','G♯','A','B','C♯','D♯'],
      flat:  ['E','F♯','G♯','A','B','C♯','D♯'] },
    { id: 'F',  label: 'F',        rootPc: 5,  auto: ['F','G','A','B♭','C','D','E'],
      sharp: ['F','G','A','B♭','C','D','E'],
      flat:  ['F','G','A','B♭','C','D','E'] },
    { id: 'Gb', label: 'G♭ / F♯', rootPc: 6,  auto: ['G♭','A♭','B♭','C♭','D♭','E♭','F'],
      sharp: ['F♯','G♯','A♯','B','C♯','D♯','E♯'],
      flat:  ['G♭','A♭','B♭','C♭','D♭','E♭','F'] },
    { id: 'G',  label: 'G',        rootPc: 7,  auto: ['G','A','B','C','D','E','F♯'],
      sharp: ['G','A','B','C','D','E','F♯'],
      flat:  ['G','A','B','C','D','E','F♯'] },
    { id: 'Ab', label: 'A♭',       rootPc: 8,  auto: ['A♭','B♭','C','D♭','E♭','F','G'],
      sharp: ['G♯','A♯','B♯','C♯','D♯','E♯','F♯♯'],
      flat:  ['A♭','B♭','C','D♭','E♭','F','G'] },
    { id: 'A',  label: 'A',        rootPc: 9,  auto: ['A','B','C♯','D','E','F♯','G♯'],
      sharp: ['A','B','C♯','D','E','F♯','G♯'],
      flat:  ['A','B','C♯','D','E','F♯','G♯'] },
    { id: 'Bb', label: 'B♭',       rootPc: 10, auto: ['B♭','C','D','E♭','F','G','A'],
      sharp: ['A♯','B♯','C♯♯','D♯','E♯','F♯♯','G♯♯'],
      flat:  ['B♭','C','D','E♭','F','G','A'] },
    { id: 'B',  label: 'B',        rootPc: 11, auto: ['B','C♯','D♯','E','F♯','G♯','A♯'],
      sharp: ['B','C♯','D♯','E','F♯','G♯','A♯'],
      flat:  ['C♭','D♭','E♭','F♭','G♭','A♭','B♭'] }
  ];

  var KEY_BY_ID = {};
  KEYS.forEach(function (k) { KEY_BY_ID[k.id] = k; });

  /* Diatonic degree numbers (1-based) for the major scale. */
  var DEGREE_NUMS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  var DEGREE_LOWER = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];

  /* ---------- scale library ----------
   * Each scale: semitone offsets from the root + a `degrees` array mapping
   * each scale tone (index order) to its diatonic degree position (0-based
   * index into the key's 7-degree spelling). Symmetrical scales whose tones
   * don't map cleanly to key letters fall back to chromatic-style spelling
   * via `spellFallback: true`. */

  var SCALES = [
    /* --- Major & Modes --- */
    { id: 'ionian',      name: 'Major (Ionian)',            group: 'Major & Modes',
      semis: [0, 2, 4, 5, 7, 9, 11],            degrees: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'dorian',      name: 'Dorian',                    group: 'Major & Modes',
      semis: [0, 2, 3, 5, 7, 9, 10],            degrees: [0, 1, 2, 3, 4, 5, 6], modeOf: 'ii' },
    { id: 'phrygian',    name: 'Phrygian',                  group: 'Major & Modes',
      semis: [0, 1, 3, 5, 7, 8, 10],            degrees: [0, 1, 2, 3, 4, 5, 6], modeOf: 'iii' },
    { id: 'lydian',      name: 'Lydian',                    group: 'Major & Modes',
      semis: [0, 2, 4, 6, 7, 9, 11],            degrees: [0, 1, 2, 3, 4, 5, 6], modeOf: 'iv' },
    { id: 'mixolydian',  name: 'Mixolydian',               group: 'Major & Modes',
      semis: [0, 2, 4, 5, 7, 9, 10],            degrees: [0, 1, 2, 3, 4, 5, 6], modeOf: 'v' },
    { id: 'aeolian',     name: 'Natural Minor (Aeolian)',  group: 'Major & Modes',
      semis: [0, 2, 3, 5, 7, 8, 10],            degrees: [0, 1, 2, 3, 4, 5, 6], modeOf: 'vi' },
    { id: 'locrian',     name: 'Locrian',                  group: 'Major & Modes',
      semis: [0, 1, 3, 5, 6, 8, 10],            degrees: [0, 1, 2, 3, 4, 5, 6], modeOf: 'vii' },

    /* --- Minor & Jazz Minor --- */
    { id: 'harmonic',    name: 'Harmonic Minor',           group: 'Minor & Jazz',
      semis: [0, 2, 3, 5, 7, 8, 11],            degrees: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'melodic',     name: 'Melodic Minor (Asc)',      group: 'Minor & Jazz',
      semis: [0, 2, 3, 5, 7, 9, 11],            degrees: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'phryg_dom',   name: 'Phrygian Dominant',        group: 'Minor & Jazz',
      semis: [0, 1, 4, 5, 7, 8, 10],            degrees: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'lydian_dom',  name: 'Lydian Dominant',          group: 'Minor & Jazz',
      semis: [0, 2, 4, 6, 7, 9, 10],            degrees: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'altered',     name: 'Altered (Super Locrian)',  group: 'Minor & Jazz',
      semis: [0, 1, 3, 4, 6, 8, 10],            degrees: [0, 1, 2, 3, 4, 5, 6], spellFallback: 'chrom' },

    /* --- Pentatonic & Blues --- */
    { id: 'maj_pent',    name: 'Major Pentatonic',         group: 'Pentatonic & Blues',
      semis: [0, 2, 4, 7, 9],                   degrees: [0, 1, 2, 4, 5] },
    { id: 'min_pent',    name: 'Minor Pentatonic',         group: 'Pentatonic & Blues',
      semis: [0, 3, 5, 7, 10],                  degrees: [0, 2, 3, 4, 6] },
    { id: 'min_blues',   name: 'Minor Blues',              group: 'Pentatonic & Blues',
      semis: [0, 3, 5, 6, 7, 10],               degrees: [0, 2, 3, 3.5, 4, 6], spellFallback: 'chrom' },
    { id: 'maj_blues',   name: 'Major Blues',              group: 'Pentatonic & Blues',
      semis: [0, 2, 3, 4, 7, 9],                degrees: [0, 1, 1.5, 2, 4, 5], spellFallback: 'chrom' },

    /* --- Symmetrical & Exotic --- */
    { id: 'whole_tone',  name: 'Whole Tone',               group: 'Symmetrical & Exotic',
      semis: [0, 2, 4, 6, 8, 10],               degrees: null, spellFallback: 'chrom' },
    { id: 'dim_hw',      name: 'Diminished (Half-Whole)',  group: 'Symmetrical & Exotic',
      semis: [0, 1, 3, 4, 6, 7, 9, 10],         degrees: null, spellFallback: 'chrom' },
    { id: 'dim_wh',      name: 'Diminished (Whole-Half)',  group: 'Symmetrical & Exotic',
      semis: [0, 2, 3, 5, 6, 8, 9, 11],         degrees: null, spellFallback: 'chrom' },
    { id: 'chromatic',   name: 'Chromatic',                group: 'Symmetrical & Exotic',
      semis: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], degrees: null, spellFallback: 'chrom' }
  ];

  var SCALE_BY_ID = {};
  SCALES.forEach(function (s) { SCALE_BY_ID[s.id] = s; });

  /* ---------- arpeggio library ----------
   * semis: chord-tone offsets. tones: label per tone for interval colouring.
   * `fromDegree`: for diatonic use, which scale degree builds the chord. */

  var ARPEGGIOS = [
    /* --- Triads --- */
    { id: 'maj',   name: 'Major',        group: 'Triads', semis: [0, 4, 7],      tones: ['R', '3', '5'] },
    { id: 'min',   name: 'Minor',        group: 'Triads', semis: [0, 3, 7],      tones: ['R', 'b3', '5'] },
    { id: 'dim',   name: 'Diminished',   group: 'Triads', semis: [0, 3, 6],      tones: ['R', 'b3', 'b5'] },
    { id: 'aug',   name: 'Augmented',    group: 'Triads', semis: [0, 4, 8],      tones: ['R', '3', '#5'] },
    { id: 'sus2',  name: 'Sus2',         group: 'Triads', semis: [0, 2, 7],      tones: ['R', '2', '5'] },
    { id: 'sus4',  name: 'Sus4',         group: 'Triads', semis: [0, 5, 7],      tones: ['R', '4', '5'] },

    /* --- 7th Chords --- */
    { id: 'maj7',  name: 'Maj7',         group: '7th Chords', semis: [0, 4, 7, 11],    tones: ['R', '3', '5', '7'] },
    { id: 'min7',  name: 'Min7',         group: '7th Chords', semis: [0, 3, 7, 10],    tones: ['R', 'b3', '5', 'b7'] },
    { id: 'dom7',  name: 'Dom7',         group: '7th Chords', semis: [0, 4, 7, 10],    tones: ['R', '3', '5', 'b7'] },
    { id: 'dim7',  name: 'Dim7',         group: '7th Chords', semis: [0, 3, 6, 9],     tones: ['R', 'b3', 'b5', 'bb7'] },
    { id: 'm7b5',  name: 'Min7♭5 (Half-Dim)', group: '7th Chords', semis: [0, 3, 6, 10], tones: ['R', 'b3', 'b5', 'b7'] },
    { id: 'mMaj7', name: 'MinMaj7',      group: '7th Chords', semis: [0, 3, 7, 11],    tones: ['R', 'b3', '5', '7'] },
    { id: 'aug7',  name: 'Aug7 (7♯5)',   group: '7th Chords', semis: [0, 4, 8, 10],    tones: ['R', '3', '#5', 'b7'] },
    { id: 'maj7s5',name: 'Maj7♯5',       group: '7th Chords', semis: [0, 4, 8, 11],    tones: ['R', '3', '#5', '7'] },
    { id: 'dom7b5',name: '7♭5',          group: '7th Chords', semis: [0, 4, 6, 10],    tones: ['R', '3', 'b5', 'b7'] },

    /* --- Extended & Altered --- */
    { id: '6',     name: '6',            group: 'Extended & Altered', semis: [0, 4, 7, 9],      tones: ['R', '3', '5', '6'] },
    { id: 'min6',  name: 'Min6',         group: 'Extended & Altered', semis: [0, 3, 7, 9],      tones: ['R', 'b3', '5', '6'] },
    { id: 'maj9',  name: 'Maj9',         group: 'Extended & Altered', semis: [0, 4, 7, 11, 14], tones: ['R', '3', '5', '7', '9'] },
    { id: 'min9',  name: 'Min9',         group: 'Extended & Altered', semis: [0, 3, 7, 10, 14], tones: ['R', 'b3', '5', 'b7', '9'] },
    { id: 'dom9',  name: 'Dom9',         group: 'Extended & Altered', semis: [0, 4, 7, 10, 14], tones: ['R', '3', '5', 'b7', '9'] },
    { id: 'dom7s9',name: '7♯9',          group: 'Extended & Altered', semis: [0, 4, 7, 10, 15], tones: ['R', '3', '5', 'b7', '#9'] },
    { id: 'dom7b9',name: '7♭9',          group: 'Extended & Altered', semis: [0, 4, 7, 10, 13], tones: ['R', '3', '5', 'b7', 'b9'] },
    { id: 'dom7alt',name:'7alt',         group: 'Extended & Altered', semis: [0, 4, 8, 10, 15], tones: ['R', '3', '#5', 'b7', '#9'] },
    { id: 'dom13', name: 'Dom13',        group: 'Extended & Altered', semis: [0, 4, 7, 10, 21], tones: ['R', '3', '5', 'b7', '13'] }
  ];

  var ARP_BY_ID = {};
  ARPEGGIOS.forEach(function (a) { ARP_BY_ID[a.id] = a; });

  /* ---------- diatonic harmony (Key Walkthrough) ----------
   * For each parent scale, the 7 diatonic 7th chords (and triads) with
   * roman-numeral analysis. Chord semis are relative to the chord root. */

  var DIATONIC = {
    major: {
      label: 'Major',
      chords7: [
        { deg: 0, sym: 'maj7',  roman: 'I',    semis: [0, 4, 7, 11] },
        { deg: 1, sym: 'min7',  roman: 'ii',   semis: [0, 3, 7, 10] },
        { deg: 2, sym: 'min7',  roman: 'iii',  semis: [0, 3, 7, 10] },
        { deg: 3, sym: 'maj7',  roman: 'IV',   semis: [0, 4, 7, 11] },
        { deg: 4, sym: 'dom7',  roman: 'V',    semis: [0, 4, 7, 10] },
        { deg: 5, sym: 'min7',  roman: 'vi',   semis: [0, 3, 7, 10] },
        { deg: 6, sym: 'm7b5',  roman: 'viiø', semis: [0, 3, 6, 10] }
      ],
      chords3: [
        { deg: 0, sym: 'maj', roman: 'I',    semis: [0, 4, 7] },
        { deg: 1, sym: 'min', roman: 'ii',   semis: [0, 3, 7] },
        { deg: 2, sym: 'min', roman: 'iii',  semis: [0, 3, 7] },
        { deg: 3, sym: 'maj', roman: 'IV',   semis: [0, 4, 7] },
        { deg: 4, sym: 'maj', roman: 'V',    semis: [0, 4, 7] },
        { deg: 5, sym: 'min', roman: 'vi',   semis: [0, 3, 7] },
        { deg: 6, sym: 'dim', roman: 'vii°', semis: [0, 3, 6] }
      ]
    },
    minor: {
      label: 'Natural Minor',
      chords7: [
        { deg: 0, sym: 'min7',  roman: 'i',    semis: [0, 3, 7, 10] },
        { deg: 1, sym: 'm7b5',  roman: 'iiø',  semis: [0, 3, 6, 10] },
        { deg: 2, sym: 'maj7',  roman: 'III',  semis: [0, 4, 7, 11] },
        { deg: 3, sym: 'min7',  roman: 'iv',   semis: [0, 3, 7, 10] },
        { deg: 4, sym: 'min7',  roman: 'v',    semis: [0, 3, 7, 10] },
        { deg: 5, sym: 'maj7',  roman: 'VI',   semis: [0, 4, 7, 11] },
        { deg: 6, sym: 'maj7',  roman: 'VII',  semis: [0, 4, 7, 11] }
      ],
      chords3: [
        { deg: 0, sym: 'min', roman: 'i',    semis: [0, 3, 7] },
        { deg: 1, sym: 'dim', roman: 'ii°', semis: [0, 3, 6] },
        { deg: 2, sym: 'maj', roman: 'III', semis: [0, 4, 7] },
        { deg: 3, sym: 'min', roman: 'iv',  semis: [0, 3, 7] },
        { deg: 4, sym: 'min', roman: 'v',   semis: [0, 3, 7] },
        { deg: 5, sym: 'maj', roman: 'VI',  semis: [0, 4, 7] },
        { deg: 6, sym: 'maj', roman: 'VII', semis: [0, 4, 7] }
      ]
    },
    harmonicMinor: {
      label: 'Harmonic Minor',
      chords7: [
        { deg: 0, sym: 'minMaj7', roman: 'i',    semis: [0, 3, 7, 11] },
        { deg: 1, sym: 'm7b5',    roman: 'iiø',  semis: [0, 3, 6, 10] },
        { deg: 2, sym: 'maj7s5', roman: 'III+', semis: [0, 4, 8, 11] },
        { deg: 3, sym: 'min7',    roman: 'iv',   semis: [0, 3, 7, 10] },
        { deg: 4, sym: 'dom7',    roman: 'V',    semis: [0, 4, 7, 10] },
        { deg: 5, sym: 'maj7',    roman: 'VI',   semis: [0, 4, 7, 11] },
        { deg: 6, sym: 'm7b5',    roman: 'VIIø', semis: [0, 3, 6, 10] }
      ],
      chords3: [
        { deg: 0, sym: 'min',  roman: 'i',    semis: [0, 3, 7] },
        { deg: 1, sym: 'dim',  roman: 'ii°',  semis: [0, 3, 6] },
        { deg: 2, sym: 'aug',  roman: 'III+', semis: [0, 4, 8] },
        { deg: 3, sym: 'min',  roman: 'iv',   semis: [0, 3, 7] },
        { deg: 4, sym: 'maj',  roman: 'V',    semis: [0, 4, 7] },
        { deg: 5, sym: 'maj',  roman: 'VI',   semis: [0, 4, 7] },
        { deg: 6, sym: 'dim',  roman: 'VII°', semis: [0, 3, 6] }
      ]
    }
  };

  /* ---------- note naming ---------- */

  /* Resolve the 7 key-degree names for a key under a spelling mode:
   * mode = 'auto' | 'sharp' | 'flat' */
  function degreeNames(keyId, mode) {
    var k = KEY_BY_ID[keyId];
    if (!k) return null;
    if (mode === 'sharp') return k.sharp;
    if (mode === 'flat') return k.flat;
    return k.auto;
  }

  /* ---------- letter-based spelling ----------
   * Diatonic scales keep the seven LETTERS of their parent key; only the
   * accidentals change from mode to mode (e.g. A natural minor uses the
   * letters A B C D E F G with naturals on C/F/G, while A harmonic minor
   * raises the G to G♯). Spelling by letter keeps chord roots and scale
   * tones consistent across keys and modes. */
  var LETTER_INDEX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
  var LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var LETTERS_SEQ = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  var SHARP_SIGN = String.fromCharCode(9839);   /* ♯ */
  var FLAT_SIGN = String.fromCharCode(9837);    /* ♭ */

  function bareLetter(name) { return name.charAt(0).toUpperCase(); }

  /* Spell pitch class `pc` on letter `letter`: nearest accidental wins.
   * diff 0 → natural, +1 → ♯, −1 → ♭ (±2 for double accidentals). */
  function spellLetterPc(letter, pc, preferSharp) {
    var base = LETTER_PC[letter];
    if (base === undefined) return null;
    var diff = ((pc - base) % 12 + 12) % 12;
    if (diff === 0) return letter;
    if (diff === 1) return letter + SHARP_SIGN;
    if (diff === 11) return letter + FLAT_SIGN;
    if (diff === 2) return letter + SHARP_SIGN + SHARP_SIGN;
    if (diff === 10) return letter + FLAT_SIGN + FLAT_SIGN;
    /* tritone: ambiguous — honour the preferred direction */
    if (preferSharp) return letter + SHARP_SIGN;
    return letter + FLAT_SIGN;
  }

  /* The seven letters of a key under a spelling mode (same letters for
   * auto/sharp/flat — accidentals differ, letters do not). */
  function keyLetters(keyId, mode) {
    var names = degreeNames(keyId, mode || 'auto');
    if (!names) return null;
    return names.map(bareLetter);
  }

  /* Spell the notes of a 7-degree scale: scale tone i sits on letter
   * degrees[i] of the key, at pitch class rootPc + semis[i]. */
  function scaleDegreeNames(keyId, scaleId, mode) {
    var k = KEY_BY_ID[keyId], s = SCALE_BY_ID[scaleId];
    if (!k || !s || !s.degrees) return null;
    var letters = keyLetters(keyId, mode);
    if (!letters) return null;
    var preferSharp = mode === 'sharp' || (mode !== 'flat' && !isFlatKey(k));
    var out = [];
    for (var i = 0; i < s.semis.length; i++) {
      var d = s.degrees[i];
      if (d === null || d === undefined || !Number.isInteger(d)) return null;
      var pc = (k.rootPc + s.semis[i]) % 12;
      out.push(spellLetterPc(letters[d], pc, preferSharp));
    }
    return out;
  }

  /* Chromatic 12-tone spelling rooted at the key root: diatonic tones keep
   * their key-signature names; the five passing tones come from the standard
   * sharp/flat chromatic table rotated to the key root. */
  function chromaticNames(keyId, mode) {
    var k = KEY_BY_ID[keyId];
    if (!k) return null;
    var useFlats = (mode === 'flat') || (mode === 'auto' && k.id !== 'C' && isFlatKey(k));
    var table = useFlats ? FLAT_CHROM : SHARP_CHROM;
    var names = degreeNames(keyId, mode);
    var degAt = {};
    names.forEach(function (n) { degAt[pcOfName(n)] = n; });
    var out = [];
    for (var i = 0; i < 12; i++) {
      var pc = (k.rootPc + i) % 12;
      out.push(degAt[pc] !== undefined ? degAt[pc] : table[pc]);
    }
    return out;
  }

  function isFlatKey(k) {
    /* keys whose auto spelling uses flats (excluding C) */
    return k.auto.some(function (n) { return n.indexOf(String.fromCharCode(9837)) >= 0; });
  }

  function pcOfName(name) {
    var letter = name.charAt(0).toUpperCase();
    var pc = pcOfLetter(letter);
    /* count every accidental — double sharps/flats (F♯♯, B♭♭) occur in
     * enharmonic respellings and must each shift the pitch class */
    var SHARP = String.fromCharCode(9839), FLAT = String.fromCharCode(9837);
    for (var i = 0; i < name.length; i++) {
      if (name.charAt(i) === SHARP) pc = (pc + 1) % 12;
      else if (name.charAt(i) === FLAT) pc = (pc + 11) % 12;
    }
    return pc;
  }

  /* Full note-name list for a scale in a key, ascending from the root.
   * Returns array of { pc, name }. Diatonic 7-degree scales are spelled by
   * letter (so A minor gets C/F/G naturals, not A-major's C♯/F♯/G♯);
   * symmetrical/chromatic scales fall back to chromatic spelling. */
  function scaleNotes(keyId, scaleId, mode) {
    var k = KEY_BY_ID[keyId], s = SCALE_BY_ID[scaleId];
    if (!k || !s) return [];
    var chrom = chromaticNames(keyId, mode || 'auto');
    var spelled = scaleDegreeNames(keyId, scaleId, mode || 'auto');
    var out = [];
    s.semis.forEach(function (semi, idx) {
      var pc = (k.rootPc + semi) % 12;
      var name;
      if (spelled) {
        name = spelled[idx];
      } else {
        /* symmetrical / blue-note scales: chromatic spelling by semitone */
        name = chrom[semi % 12];
      }
      out.push({ pc: pc, name: name });
    });
    return out;
  }

  /* Arpeggio note names: chord tones spelled from the key where possible. */
  function arpeggioNotes(keyId, arpId, mode) {
    var k = KEY_BY_ID[keyId], a = ARP_BY_ID[arpId];
    if (!k || !a) return [];
    var chrom = chromaticNames(keyId, mode || 'auto');
    return a.semis.map(function (semi) {
      return { pc: (k.rootPc + semi) % 12, name: chrom[semi % 12] };
    });
  }

  /* Diatonic chord names for a key: returns 7 entries
   * { degree, roman, name (e.g. 'Dm7'), rootPc, rootName, semis, sym }.
   * Chord roots are spelled from the PARENT scale's letters, so A minor
   * yields Am7 Bm7♭5 CMaj7 Dm7 Em7 Fmaj7 GMaj7 (not A-major's C♯/F♯/G♯). */
  function diatonicChords(keyId, parentScale, depth) {
    var k = KEY_BY_ID[keyId];
    var table = DIATONIC[parentScale];
    if (!k || !table) return [];
    var src = depth === 'triads' ? table.chords3 : table.chords7;
    var parentScaleId = parentScale === 'major' ? 'ionian'
      : parentScale === 'minor' ? 'aeolian' : 'harmonic';
    var spelled = scaleDegreeNames(keyId, parentScaleId, 'auto');
    var chrom = chromaticNames(keyId, 'auto');
    return src.map(function (c) {
      var semi = scaleSemiForDegree(parentScale, c.deg);
      var rootPc = (k.rootPc + semi) % 12;
      var rootName = spelled ? spelled[c.deg] : chrom[semi % 12];
      var suffix = chordSuffix(c.sym);
      return {
        degree: c.deg,
        roman: c.roman,
        sym: c.sym,
        rootPc: rootPc,
        rootName: rootName,
        name: rootName + suffix,
        semis: c.semis
      };
    });
  }

  function scaleSemiForDegree(parentScale, deg) {
    var s = SCALE_BY_ID[parentScale === 'major' ? 'ionian' : (parentScale === 'minor' ? 'aeolian' : 'harmonic')];
    return s ? s.semis[deg] : 0;
  }

  var SUFFIX = {
    maj7: 'maj7', min7: 'm7', dom7: '7', dim7: 'dim7', m7b5: 'm7♭5',
    mMaj7: 'mMaj7', minMaj7: 'mMaj7', aug7: '7♯5', maj7s5: 'maj7♯5', dom7b5: '7♭5',
    maj: '', min: 'm', dim: '°', aug: 'aug',
    dom: '7', dom7s9: '7♯9'
  };
  function chordSuffix(sym) { return SUFFIX[sym] !== undefined ? SUFFIX[sym] : ''; }

  /* Scale formula string, e.g. "1 - 2 - ♭3 - 4 - 5 - 6 - ♭7".
   * Maps each semitone offset to its interval degree symbol; flat-first by
   * default, with sharp overrides for the Lydian family (♯4). */
  var SEMI_SYMBOL = {
    0: '1', 1: '♭2', 2: '2', 3: '♭3', 4: '3', 5: '4',
    6: '♭5', 7: '5', 8: '♭6', 9: '6', 10: '♭7', 11: '7'
  };
  var SHARP_DEGREE_OVERRIDE = {
    lydian: { 6: '♯4' },
    lydian_dom: { 6: '♯4' }
  };

  function scaleFormula(scaleId) {
    var s = SCALE_BY_ID[scaleId];
    if (!s) return '';
    var ov = SHARP_DEGREE_OVERRIDE[scaleId] || {};
    return s.semis.map(function (semi) {
      var m = semi % 12;
      return ov[m] || SEMI_SYMBOL[m] || String(semi);
    }).join(' - ');
  }

  /* Arpeggio formula from tone labels */
  function arpeggioFormula(arpId) {
    var a = ARP_BY_ID[arpId];
    return a ? a.tones.join(' - ') : '';
  }

  /* Relative major/minor of a key (for the info strip) */
  function relatives(keyId) {
    var k = KEY_BY_ID[keyId];
    if (!k) return null;
    /* relative minor = 9 semitones up; relative major of that = +3 */
    var majPc = k.rootPc;
    var minPc = (majPc + 9) % 12;
    return {
      major: keyLabelForPc(majPc),
      minor: keyLabelForPc(minPc)
    };
  }
  function keyLabelForPc(pc) {
    var pref = ['C', 'C♯/D♭', 'D', 'E♭', 'E', 'F', 'F♯/G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
    return pref[pc];
  }

  /* ---------- fretboard mapping ---------- */

  var TUNINGS = {};
  /* Open-string MIDI numbers (low string first).
   * Guitar: E2 A2 D3 G3 B3 E4 (MIDI 40..64). Bass: E1 A1 D2 G2 (28..43).
   * v1.1.2: pitch classes are DERIVED from the MIDI numbers below — there is
   * deliberately no hand-maintained pcs array. (In v1.0.0–v1.1.1 a hand-typed
   * pcs array had drifted 2 semitones low on the D/G/high-E strings, which
   * mislabeled fretboard dots and put wrong notes into scale shapes.) */
  TUNINGS = {
    standard: { label: 'E Standard',  midis: [40, 45, 50, 55, 59, 64] },
    eb:       { label: 'E♭ Standard', midis: [39, 44, 49, 54, 58, 63] },
    dropd:    { label: 'Drop D',      midis: [38, 45, 50, 55, 59, 64] },
    bass:     { label: 'Bass E-A-D-G', midis: [28, 33, 38, 43] }
  };
  Object.keys(TUNINGS).forEach(function (id) {
    var t = TUNINGS[id];
    t.pcs = t.midis.map(function (m) { return ((m % 12) + 12) % 12; });
  });

  var FRETS_GUITAR = 22;
  var FRETS_BASS = 20;

  /* All positions for a pitch class on a tuning: [{string, fret, pc}]
   * string 0 = low/first string listed in tuning.pcs (low E). */
  function positionsForPc(tuningId, pc, maxFret) {
    var t = TUNINGS[tuningId] || TUNINGS.standard;
    var max = maxFret || (t === TUNINGS.bass ? FRETS_BASS : FRETS_GUITAR);
    var out = [];
    t.pcs.forEach(function (openPc, si) {
      for (var f = 0; f <= max; f++) {
        if ((openPc + f) % 12 === ((pc % 12) + 12) % 12) {
          out.push({ string: si, fret: f, pc: (openPc + f) % 12 });
        }
      }
    });
    return out;
  }

  /* MIDI note number for a position (string/fret on a tuning).
   * Each fret = 1 semitone: open low E (40) + fret 12 = 52 (E3). */
  function midiForPosition(tuningId, string, fret) {
    var t = TUNINGS[tuningId] || TUNINGS.standard;
    return t.midis[string] + fret;
  }

  function midiToFreq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  /* Pick the most playable fretboard positions for a set of pitch classes
   * within a fret window. Returns array of {string, fret, pc, midi} sorted
   * for smooth ascending/descending playing: prefer lower frets, contiguous. */
  function pickPositions(tuningId, pcSet, minFret, maxFret, preferLow) {
    var t = TUNINGS[tuningId] || TUNINGS.standard;
    var candidates = [];
    t.pcs.forEach(function (openPc, si) {
      for (var f = Math.max(0, minFret); f <= maxFret; f++) {
        var pc = (openPc + f) % 12;
        if (pcSet[pc]) candidates.push({ string: si, fret: f, pc: pc, midi: midiForPosition(tuningId, si, f) });
      }
    });
    if (!candidates.length) return [];
    /* greedy chain: start from lowest midi (or highest if preferLow false),
     * then always move to the nearest candidate that advances upward. */
    candidates.sort(function (a, b) { return a.midi - b.midi || a.fret - b.fret; });
    var used = {};
    var path = [];
    /* start: lowest candidate within window */
    var cur = candidates[0];
    path.push(cur); used[cur.string + ':' + cur.fret] = true;
    while (path.length < 24) {
      var best = null;
      for (var i = 0; i < candidates.length; i++) {
        var c = candidates[i];
        if (used[c.string + ':' + c.fret]) continue;
        if (c.midi <= cur.midi) continue;
        if (!best || c.midi < best.midi) best = c;
      }
      if (!best) break;
      cur = best;
      path.push(cur); used[cur.string + ':' + cur.fret] = true;
    }
    return path;
  }

  /* Chord voicing positions for a set of semitone offsets over a root pc,
   * restricted to a fret window; returns positions sorted by midi. */
  function chordPositions(tuningId, rootPc, semis, minFret, maxFret) {
    var set = {};
    semis.forEach(function (s) { set[(rootPc + s) % 12] = true; });
    return pickPositions(tuningId, set, minFret, maxFret, true);
  }

  /* ---------- CAGED-style shapes / positions ----------
   * A "shape" is a compact fret window (a fixed number of frets, like the
   * CAGED positions) that contains every tone of the scale or arpeggio,
   * anchored on a root position on the two lowest strings (low E / A).
   *
   * Returns [{ id, name, anchorString, anchorFret, minFret, maxFret,
   *            positions: [{string, fret, pc, midi, degree}] }]
   *
   * `positions` is ordered for playing: the anchor root FIRST, then every
   * remaining tone ascending in pitch — so a drill can start on the root at
   * the low E (or A) string, climb to the high e string, and return.
   *
   * v1.1.2: duplicate-pitch unisons are dropped — when two positions in the
   * window sound the SAME pitch (e.g. G-string fret 7 and B-string fret 3
   * are both D4), the lower-string one is kept and the other skipped. The
   * kept order is ascending pitch; keeping the lower string preserves the
   * standard box fingering (the higher position then plays the next distinct
   * pitch). The anchor root is never dropped. */
  var CAGED_SPANS = [3, 4, 5, 6];
  var STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];

  function cagedSpans() { return CAGED_SPANS.slice(); }

  function scaleShapes(tuningId, rootPc, semis, span) {
    var t = TUNINGS[tuningId] || TUNINGS.standard;
    if (t === TUNINGS.bass) return [];            /* shapes are a guitar concept */
    span = Math.max(3, Math.min(8, span || 4));
    var maxFret = FRETS_GUITAR;
    var rpc = ((rootPc % 12) + 12) % 12;
    var pcSet = {};
    var degreeOf = {};
    semis.forEach(function (s, i) {
      var pc = (rpc + ((s % 12) + 12) % 12) % 12;
      pcSet[pc] = true;
      if (degreeOf[pc] === undefined) degreeOf[pc] = i;
    });

    /* anchors: every root position on the two lowest strings */
    var anchors = [];
    for (var si = 0; si <= 1; si++) {
      for (var f = 0; f <= maxFret; f++) {
        if ((t.pcs[si] + f) % 12 === rpc) anchors.push({ string: si, fret: f });
      }
    }

    var shapes = [];
    anchors.forEach(function (anchor, ai) {
      var minFret = anchor.fret;
      var hi = Math.min(maxFret, anchor.fret + span - 1);
      var positions = [];
      for (var s2 = 0; s2 < t.pcs.length; s2++) {
        /* On A-string-anchored shapes the low E string still participates,
         * but only from the anchor fret up (keeps the root the lowest note
         * of the shape, the way CAGED boxes are drawn). */
        var loFret = (s2 === 0 && anchor.string === 1) ? anchor.fret : minFret;
        for (var f2 = loFret; f2 <= hi; f2++) {
          var pc = (t.pcs[s2] + f2) % 12;
          if (!pcSet[pc]) continue;
          var midi = t.midis[s2] + f2;
          /* Keep the root the lowest note of the shape: on A-string-anchored
           * shapes, low E notes that sit below the root are skipped (the way
           * CAGED boxes are drawn / played). */
          if (s2 === 0 && anchor.string === 1 && midi < t.midis[1] + anchor.fret) continue;
          positions.push({
            string: s2, fret: f2, pc: pc,
            midi: midi,
            degree: degreeOf[pc]
          });
        }
      }
      if (!positions.length) return;
      /* Coverage filter: only offer shapes whose window can actually play the
       * whole scale. A narrow window (e.g. span 3) cannot hold every pitch
       * class of a 7-note scale, and presenting such partial boxes as
       * "positions" would make drills play incomplete scales. When no window
       * holds the full scale the list is empty and the app falls back to
       * full-neck distribution (currentPositions/pickPositions). */
      var covered = {};
      positions.forEach(function (p) { covered[p.pc] = true; });
      var complete = Object.keys(pcSet).every(function (pc) { return covered[pc]; });
      if (!complete) return;
      /* order: anchor root first, then ascending pitch */
      positions.sort(function (a, b) { return a.midi - b.midi || a.string - b.string; });
      /* v1.1.2: drop duplicate-pitch unisons. When two positions sound the
       * same pitch (e.g. G-str f7 and B-str f3 are both D4), keep the
       * lower-string one and skip the other — the run then steps to the
       * next distinct pitch instead of repeating the tone. The anchor root
       * is registered first and never dropped, so a duplicate of the root
       * pitch on another string (e.g. low-E C3 under an A-string C3 anchor)
       * is the one skipped. */
      var kept = [];
      var seenPitch = {};
      var anchorPos = null;
      positions.forEach(function (p) {
        if (!anchorPos && p.string === anchor.string && p.fret === anchor.fret) anchorPos = p;
      });
      if (anchorPos) {
        seenPitch[anchorPos.midi] = true;
        kept.push(anchorPos);
      }
      positions.forEach(function (p) {
        if (p === anchorPos) return;
        if (seenPitch[p.midi]) return;
        seenPitch[p.midi] = true;
        kept.push(p);
      });
      positions = kept;
      var rootIdx = -1;
      for (var i = 0; i < positions.length; i++) {
        if (positions[i].string === anchor.string && positions[i].fret === anchor.fret) {
          rootIdx = i; break;
        }
      }
      if (rootIdx > 0) positions.unshift(positions.splice(rootIdx, 1)[0]);
      var an = STRING_NAMES[anchor.string] + (anchor.fret === 0 ? ' (open)' : ' fret ' + anchor.fret);
      shapes.push({
        id: 'shape_' + shapes.length,
        name: 'Shape ' + (shapes.length + 1) + ' — root on ' + an + ' (frets ' + minFret + '–' + hi + ')',
        shortName: 'Root ' + an + ', frets ' + minFret + '–' + hi,
        anchorString: anchor.string,
        anchorFret: anchor.fret,
        minFret: minFret,
        maxFret: hi,
        positions: positions
      });
    });
    return shapes;
  }

  /* ---------- exports ---------- */
  SA.Theory = {
    LETTERS: LETTERS,
    KEYS: KEYS,
    KEY_BY_ID: KEY_BY_ID,
    SCALES: SCALES,
    SCALE_BY_ID: SCALE_BY_ID,
    ARPEGGIOS: ARPEGGIOS,
    ARP_BY_ID: ARP_BY_ID,
    DIATONIC: DIATONIC,
    DEGREE_NUMS: DEGREE_NUMS,
    TUNINGS: TUNINGS,
    FRETS_GUITAR: FRETS_GUITAR,
    FRETS_BASS: FRETS_BASS,
    degreeNames: degreeNames,
    chromaticNames: chromaticNames,
    scaleNotes: scaleNotes,
    arpeggioNotes: arpeggioNotes,
    diatonicChords: diatonicChords,
    scaleFormula: scaleFormula,
    arpeggioFormula: arpeggioFormula,
    relatives: relatives,
    positionsForPc: positionsForPc,
    midiForPosition: midiForPosition,
    midiToFreq: midiToFreq,
    pickPositions: pickPositions,
    chordPositions: chordPositions,
    scaleShapes: scaleShapes,
    cagedSpans: cagedSpans,
    pcOfName: pcOfName
  };
})(window.SA);