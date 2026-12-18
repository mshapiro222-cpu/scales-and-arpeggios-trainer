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
        { deg: 6, sym: 'dom7',  roman: 'VII',  semis: [0, 4, 7, 10] }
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
        { deg: 6, sym: 'dim7',    roman: 'vii°', semis: [0, 3, 6, 9] }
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
   * yields Am7 Bm7♭5 CMaj7 Dm7 Em7 Fmaj7 G7 (not A-major's C♯/F♯/G♯).
   * mode ('auto' | 'sharp' | 'flat', default 'auto') controls the spelling
   * of roots and chromatic fallbacks — e.g. 'sharp' respells Db major as
   * C♯ major (C♯maj7, D♯m7, …). */
  function diatonicChords(keyId, parentScale, depth, mode) {
    var k = KEY_BY_ID[keyId];
    var table = DIATONIC[parentScale];
    if (!k || !table) return [];
    var src = depth === 'triads' ? table.chords3 : table.chords7;
    var parentScaleId = parentScale === 'major' ? 'ionian'
      : parentScale === 'minor' ? 'aeolian' : 'harmonic';
    var spelled = scaleDegreeNames(keyId, parentScaleId, mode || 'auto');
    var chrom = chromaticNames(keyId, mode || 'auto');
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
   * mislabeled fretboard dots and put wrong notes into scale shapes.)
   * v1.5.17: `stringLabels` gives each tuning's open-string names so the
   * fretboard renders tuning-accurate labels (E♭ Standard shows E♭/A♭/...,
   * Drop D shows D on the low string) instead of a hardcoded E-A-D-G-B-e. */
  TUNINGS = {
    standard: { label: 'E Standard',  midis: [40, 45, 50, 55, 59, 64],
      stringLabels: ['E', 'A', 'D', 'G', 'B', 'e'] },
    eb:       { label: 'E♭ Standard', midis: [39, 44, 49, 54, 58, 63],
      stringLabels: ['E♭', 'A♭', 'D♭', 'G♭', 'B♭', 'e♭'] },
    dropd:    { label: 'Drop D',      midis: [38, 45, 50, 55, 59, 64],
      stringLabels: ['D', 'A', 'D', 'G', 'B', 'e'] },
    bass:     { label: 'Bass E-A-D-G', midis: [28, 33, 38, 43],
      stringLabels: ['E', 'A', 'D', 'G'] }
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

  /* ---------- CAGED shapes / positions ----------
   * A "shape" is one of the five CAGED boxes for the key: a fixed 5-fret
   * window containing every tone of the scale or arpeggio, anchored on the
   * root. There is one box per root-string (low E, A, D, G, B) — the high-e
   * string's root is the low-E box an octave up, so it is not listed twice.
   *
   * Box construction (verified against the canonical C major G-shape:
   * low-E f8, A 5-7-8, D 5-7, G 4-5-7, B 5-6-8, e 5-7-8):
   *   - take the LOWEST root position on each root-string at or below
   *     fret 13 (roots above fret 13 are pointless — the box would sit past
   *     the useful part of the neck);
   *   - the box is the 5-fret window [R-4, R] with the root at the TOP fret;
   *     when R < 4 that window would run off the nut, so it flips to
   *     [R, R+4] with the root at the bottom (the A-shape case);
   *   - the box QUALIFIES when the full window holds every tone of the
   *     scale/arpeggio (coverage is judged on the window, not the run);
   *   - the playable RUN is the window's scale tones at or above the root's
   *     pitch, ordered anchor-root-first then ascending — so the root is the
   *     lowest note of the run (this is what makes the C major G-shape start
   *     on low-E f8 rather than picking up the A3/B3 below it). For boxes
   *     whose root sits high in the window the run is a subset of the window;
   *     the fretboard still highlights the whole box.
   *   - duplicate-pitch unisons are dropped (v1.1.2): when two positions
   *     sound the SAME pitch the lower-string one is kept.
   *
   * Returns [{ id, name, anchorString, anchorFret, minFret, maxFret,
   *            positions: [{string, fret, pc, midi, degree}] }]
   *
   * `span` is accepted for backwards compatibility but the CAGED box width is
   * fixed at 5 frets; the argument is ignored. */
  var STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];
  var CAGED_BOX_WIDTH = 5;       /* every CAGED box spans 5 frets */
  var CAGED_MAX_ROOT_FRET = 13;  /* never place a root above fret 13 */

  /* The span dropdown is no longer meaningful (boxes are fixed width); kept
   * as a single entry so existing UI code that reads cagedSpans() keeps
   * working. */
  function cagedSpans() { return [CAGED_BOX_WIDTH]; }

  function scaleShapes(tuningId, rootPc, semis, span, belowRoot) {
    var t = TUNINGS[tuningId] || TUNINGS.standard;
    if (t === TUNINGS.bass) return [];            /* shapes are a guitar concept */
    var maxFret = FRETS_GUITAR;
    var rpc = ((rootPc % 12) + 12) % 12;
    var pcSet = {};
    var degreeOf = {};
    semis.forEach(function (s, i) {
      var pc = (rpc + ((s % 12) + 12) % 12) % 12;
      pcSet[pc] = true;
      if (degreeOf[pc] === undefined) degreeOf[pc] = i;
    });
    var needPcs = Object.keys(pcSet);

    var shapes = [];
    /* one box per root-string E/A/D/G/B (indices 0..4); skip high e (5) */
    for (var anchorString = 0; anchorString <= 4; anchorString++) {
      /* lowest root on this string at or below fret 13 */
      var R = -1;
      for (var f = 0; f <= CAGED_MAX_ROOT_FRET; f++) {
        if ((t.pcs[anchorString] + f) % 12 === rpc) { R = f; break; }
      }
      if (R < 0) continue;

      /* window: root at top [R-4, R]; flip to [R, R+4] when R < 4 */
      var lo = R - (CAGED_BOX_WIDTH - 1);
      var hi = R;
      if (lo < 0) { lo = R; hi = R + (CAGED_BOX_WIDTH - 1); }
      if (hi > maxFret) continue;

      var rootMidi = t.midis[anchorString] + R;
      var positions = [];
      /* Coverage is judged on the FULL window (every scale tone that exists
       * anywhere in the box), NOT on the below-root-filtered run. This is what
       * lets the G-/B-string boxes qualify even though the playable run
       * (root-and-up) is a subset of the window. */
      var covered = {};
      for (var s2 = 0; s2 < t.pcs.length; s2++) {
        for (var f2 = lo; f2 <= hi; f2++) {
          var pcFull = (t.pcs[s2] + f2) % 12;
          if (pcSet[pcFull]) covered[pcFull] = true;
        }
      }
      /* the box must actually contain every tone of the scale/arpeggio */
      var complete = needPcs.every(function (pc) { return covered[pc]; });
      if (!complete) continue;

      /* Build the playable run. By default: scale tones in the window at or
       * above the root's pitch, so the root is the lowest note of the run.
       * With `belowRoot` on, EVERY scale tone in the window is included (the
       * tones underneath the root on the lower strings too), ordered as a
       * plain ascending run. */
      for (var s3 = 0; s3 < t.pcs.length; s3++) {
        for (var f3 = lo; f3 <= hi; f3++) {
          var pc = (t.pcs[s3] + f3) % 12;
          if (!pcSet[pc]) continue;
          var midi = t.midis[s3] + f3;
          if (!belowRoot && midi < rootMidi) continue;
          positions.push({
            string: s3, fret: f3, pc: pc,
            midi: midi,
            degree: degreeOf[pc]
          });
        }
      }

      /* order: anchor root first, then ascending pitch (string asc as tiebreak) */
      positions.sort(function (a, b) { return a.midi - b.midi || a.string - b.string; });
      /* drop duplicate-pitch unisons; the anchor root is registered first and
       * never dropped, so a duplicate of the root pitch elsewhere is skipped. */
      var kept = [];
      var seenPitch = {};
      if (belowRoot) {
        /* plain ascending run — the lowest window tone leads, root not forced */
        positions.forEach(function (p) {
          if (seenPitch[p.midi]) return;
          seenPitch[p.midi] = true;
          kept.push(p);
        });
      } else {
        var anchorPos = null;
        positions.forEach(function (p) {
          if (!anchorPos && p.string === anchorString && p.fret === R) anchorPos = p;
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
      }
      positions = kept;

      var an = STRING_NAMES[anchorString] + (R === 0 ? ' (open)' : ' fret ' + R);
      shapes.push({
        id: 'shape_' + shapes.length,
        name: 'Shape ' + (shapes.length + 1) + ' — root on ' + an + ' (frets ' + lo + '–' + hi + ')',
        shortName: 'Root ' + an + ', frets ' + lo + '–' + hi,
        anchorString: anchorString,
        anchorFret: R,
        minFret: lo,
        maxFret: hi,
        positions: positions
      });
    }
    return shapes;
  }

  /* ---------- CAGED arpeggio shapes (TrueFire-verified) ----------
   * Arpeggios do NOT use the scale's uniform 5-fret boxes: a 4-note chord
   * cannot fill a 5-fret box on every root string, which produced sparse,
   * awkward runs. Instead each arpeggio shape is one of the CAGED chord-shape
   * REGIONS, using the fret window that guitar method books (TrueFire's CAGED
   * "neighborhood" lessons) actually use for that region, relative to the
   * root fret R on the region's root string:
   *
   *   C shape — root on B,     window [R-1, R+3]
   *   G shape — root on low E, window [R-4, R]   (root at the top fret)
   *   E shape — root on low E, window [R-1, R+2] (root near the bottom)
   *   A shape — root on A,     window [R-1, R+2]
   *   D shape — root on D,     window [R-1, R+3]
   *
   * When a window would run off the nut (lo < 0) it flips up to [R, R+width],
   * exactly like the scale boxes. A region qualifies when its window holds
   * EVERY chord tone (verified: all 24 arpeggio types × 12 keys qualify).
   *
   * The run is every chord tone in the window ordered ascending by pitch —
   * including tones BELOW the root. This is the "neighborhood" idea: the
   * Cmaj7 G-shape arpeggio starts on the B below the root (7 R 3 5 7 R 3 5 7 R),
   * which is how the pattern is actually played, rather than the root-first
   * subset the scale boxes produce. Duplicate-pitch unisons are dropped.
   *
   * Returns the same shape-object shape as `scaleShapes` (plus the region's
   * CAGED name in `name`/`shortName`). */
  var CAGED_ARP_REGIONS = [
    { name: 'C shape', string: 4, lo: -1, hi: 3 },   /* root on B                  */
    { name: 'G shape', string: 0, lo: -4, hi: 0 },   /* root on low E, root at top */
    { name: 'E shape', string: 0, lo: -1, hi: 2 },   /* root on low E, root low   */
    { name: 'A shape', string: 1, lo: -1, hi: 2 },   /* root on A                  */
    { name: 'D shape', string: 2, lo: -1, hi: 3 }    /* root on D                  */
  ];

  function arpeggioShapes(tuningId, rootPc, semis) {
    var t = TUNINGS[tuningId] || TUNINGS.standard;
    if (t === TUNINGS.bass) return [];            /* shapes are a guitar concept */
    var maxFret = FRETS_GUITAR;
    var rpc = ((rootPc % 12) + 12) % 12;
    var pcSet = {};
    var degreeOf = {};
    semis.forEach(function (s, i) {
      var pc = (rpc + ((s % 12) + 12) % 12) % 12;
      pcSet[pc] = true;
      if (degreeOf[pc] === undefined) degreeOf[pc] = i;
    });
    var needPcs = Object.keys(pcSet);

    var shapes = [];
    CAGED_ARP_REGIONS.forEach(function (reg) {
      /* lowest root on the region's string at or below fret 13 */
      var R = -1;
      for (var f = 0; f <= CAGED_MAX_ROOT_FRET; f++) {
        if ((t.pcs[reg.string] + f) % 12 === rpc) { R = f; break; }
      }
      if (R < 0) return;

      var width = reg.hi - reg.lo;
      var lo = R + reg.lo;
      var hi = R + reg.hi;
      if (lo < 0) { lo = R; hi = R + width; }     /* flip up off the nut */
      if (hi > maxFret) return;

      /* the window must hold every chord tone */
      var covered = {};
      for (var s2 = 0; s2 < t.pcs.length; s2++) {
        for (var f2 = lo; f2 <= hi; f2++) {
          var pcFull = (t.pcs[s2] + f2) % 12;
          if (pcSet[pcFull]) covered[pcFull] = true;
        }
      }
      if (!needPcs.every(function (pc) { return covered[pc]; })) return;

      /* run: every chord tone in the window, ascending, unisons dropped */
      var positions = [];
      for (var s3 = 0; s3 < t.pcs.length; s3++) {
        for (var f3 = lo; f3 <= hi; f3++) {
          var pc = (t.pcs[s3] + f3) % 12;
          if (!pcSet[pc]) continue;
          positions.push({
            string: s3, fret: f3, pc: pc,
            midi: t.midis[s3] + f3,
            degree: degreeOf[pc]
          });
        }
      }
      positions.sort(function (a, b) { return a.midi - b.midi || a.string - b.string; });
      var kept = [];
      var seenPitch = {};
      positions.forEach(function (p) {
        if (seenPitch[p.midi]) return;
        seenPitch[p.midi] = true;
        kept.push(p);
      });

      var an = STRING_NAMES[reg.string] + (R === 0 ? ' (open)' : ' fret ' + R);
      shapes.push({
        id: 'shape_' + shapes.length,
        name: reg.name + ' — root on ' + an + ' (frets ' + lo + '–' + hi + ')',
        shortName: reg.name + ' · root ' + an + ', frets ' + lo + '–' + hi,
        anchorString: reg.string,
        anchorFret: R,
        minFret: lo,
        maxFret: hi,
        positions: kept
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
    arpeggioShapes: arpeggioShapes,
    cagedSpans: cagedSpans,
    pcOfName: pcOfName
  };
})(window.SA);