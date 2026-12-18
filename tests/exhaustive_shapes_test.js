/* ============================================================
 * exhaustive_shapes_test.js — exhaustive scaleShapes sweep.
 *
 * v1.2.0: scaleShapes returns the five CAGED boxes for the key.
 * This sweep checks the full contract space:
 *
 *   4 tunings (standard/eb/dropd/bass) x 12 roots x 20 scales
 *   (span argument is now ignored — boxes are fixed 5-fret — but
 *    still swept to prove the parameter no longer changes output)
 *
 * Documented CAGED contract (v1.2.0):
 *   - bass tuning always returns [] (shapes are a guitar concept)
 *   - one box per root-string E/A/D/G/B (indices 0..4); the high-e
 *     string's root is the low-E box an octave up, so it is not listed
 *   - the box uses the LOWEST root position on that string at or below
 *     fret 13 (roots above fret 13 are pointless)
 *   - window: [R-4, R] with the root at the TOP fret; when R < 4 the
 *     window flips to [R, R+4] with the root at the bottom (A-shape)
 *   - positions: every scale tone in the window whose midi is >= the
 *     root's midi (notes below the root are excluded so the root is the
 *     lowest note of the run)
 *   - ordering: anchor root first, then ascending midi (string asc tiebreak)
 *   - duplicate-pitch unisons dropped (v1.1.2); the anchor root is never dropped
 *   - coverage filter: a box that cannot reach every scale pc is dropped
 *   - shape fields: anchorString/anchorFret/minFret/maxFret/positions
 *
 * Per-shape invariants checked:
 *   V1 positions non-empty, no duplicate (string,fret), in-range strings/frets
 *   V2 every position: pc in scale set, midi == tuning.midis[string]+fret,
 *      degree == first semitone index producing that pc
 *   V3 root is positions[0] and is the lowest-midi position
 *   V4 completeness: actual positions == oracle positions
 *   V5 ordering matches the documented sort (midi asc, string asc, root first)
 *   V6 anchor/window fields consistent (window exactly 5 frets, root <= 13)
 *   V7 anchors unique across shapes; at most 5 shapes
 *   V9 no two positions share a midi (no repeated tone in a run)
 *
 * Run: node tests/exhaustive_shapes_test.js
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const SRC_DIR = process.env.SRC_DIR || path.join(__dirname, '..', 'src');
global.window = {};
eval(fs.readFileSync(path.join(SRC_DIR, 'theory.js'), 'utf8'));
const T = window.SA.Theory;

const TUNINGS = T.TUNINGS;
const FRETS = T.FRETS_GUITAR;
const SCALES = T.SCALES;
const SPANS = [3, 4, 5, 6, 7, 8];   /* swept to prove span no longer matters */
const TUNING_IDS = ['standard', 'eb', 'dropd', 'bass'];
const BOX_WIDTH = 5;
const MAX_ROOT_FRET = 13;

let invocations = 0, checks = 0, violations = 0;
const samples = [];          /* first few violations, for the report */
let shapesSeen = 0, combosWithShapes = 0, combosEmpty = 0;

function viol(tag, msg) {
  violations++;
  if (samples.length < 12) samples.push(tag + ': ' + msg);
}

/* ---- independent oracle for one (tuning, root, scale) ----
 * Mirrors the documented CAGED contract, written independently of theory.js.
 * Coverage is judged on the FULL window; the returned run is the window's
 * scale tones at or above the root's pitch. */
function oracle(tuningId, root, semis) {
  const t = TUNINGS[tuningId];
  if (tuningId === 'bass') return [];            /* documented: guitar only */
  const rpc = ((root % 12) + 12) % 12;
  const pcSet = {};
  const degreeOf = {};
  semis.forEach((s, i) => {
    const pc = (rpc + ((s % 12) + 12) % 12) % 12;
    pcSet[pc] = true;
    if (degreeOf[pc] === undefined) degreeOf[pc] = i;
  });
  const allPcs = Object.keys(pcSet);

  const shapes = [];
  /* one box per root-string E/A/D/G/B (indices 0..4) */
  for (let anchorString = 0; anchorString <= 4; anchorString++) {
    /* lowest root on this string at or below fret 13 */
    let R = -1;
    for (let f = 0; f <= MAX_ROOT_FRET; f++) {
      if ((t.pcs[anchorString] + f) % 12 === rpc) { R = f; break; }
    }
    if (R < 0) continue;

    /* window: root at top [R-4, R]; flip to [R, R+4] when R < 4 */
    let lo = R - (BOX_WIDTH - 1);
    let hi = R;
    if (lo < 0) { lo = R; hi = R + (BOX_WIDTH - 1); }
    if (hi > FRETS) continue;

    /* coverage on the FULL window (validity) */
    const coveredFull = {};
    for (let s2 = 0; s2 < t.pcs.length; s2++) {
      for (let f2 = lo; f2 <= hi; f2++) {
        const pc = (t.pcs[s2] + f2) % 12;
        if (pcSet[pc]) coveredFull[pc] = true;
      }
    }
    const complete = allPcs.every(pc => coveredFull[pc]);
    if (!complete) continue;

    /* the playable run: window tones at or above the root's pitch */
    const rootMidi = t.midis[anchorString] + R;
    let positions = [];
    for (let s3 = 0; s3 < t.pcs.length; s3++) {
      for (let f3 = lo; f3 <= hi; f3++) {
        const pc = (t.pcs[s3] + f3) % 12;
        if (!pcSet[pc]) continue;
        const midi = t.midis[s3] + f3;
        if (midi < rootMidi) continue;
        positions.push({ string: s3, fret: f3, pc, midi, degree: degreeOf[pc] });
      }
    }

    /* order: root first, then ascending midi (string asc tiebreak) */
    positions.sort((a, b) => a.midi - b.midi || a.string - b.string);
    const kept = [];
    const seenPitch = {};
    const anchorPos = positions.find(p => p.string === anchorString && p.fret === R);
    if (anchorPos) { seenPitch[anchorPos.midi] = true; kept.push(anchorPos); }
    for (const p of positions) {
      if (p === anchorPos) continue;
      if (seenPitch[p.midi]) continue;
      seenPitch[p.midi] = true;
      kept.push(p);
    }
    shapes.push({
      anchorString: anchorString,
      anchorFret: R,
      minFret: lo,
      maxFret: hi,
      positions: kept
    });
  }
  return shapes;
}

/* ---- per-shape invariant checks ---- */
function checkShape(tag, shape, t, semis, rpc) {
  checks++;
  const pos = shape.positions;
  /* V1 */
  if (!Array.isArray(pos) || pos.length === 0) return viol(tag, 'V1 empty positions');
  const seen = {};
  for (const p of pos) {
    if (p.string < 0 || p.string >= t.pcs.length || p.fret < 0 || p.fret > FRETS)
      return viol(tag, 'V1 out-of-range position ' + JSON.stringify(p));
    const k = p.string + ':' + p.fret;
    if (seen[k]) return viol(tag, 'V1 duplicate position ' + k);
    seen[k] = true;
  }
  /* V2 */
  const pcSet = {};
  const degreeOf = {};
  semis.forEach((s, i) => {
    const pc = (rpc + ((s % 12) + 12) % 12) % 12;
    pcSet[pc] = true;
    if (degreeOf[pc] === undefined) degreeOf[pc] = i;
  });
  for (const p of pos) {
    if (!pcSet[p.pc]) return viol(tag, 'V2 pc ' + p.pc + ' not in scale');
    if (p.midi !== t.midis[p.string] + p.fret)
      return viol(tag, 'V2 midi mismatch at ' + p.string + ':' + p.fret);
    if (p.degree !== degreeOf[p.pc])
      return viol(tag, 'V2 degree mismatch at ' + p.string + ':' + p.fret);
  }
  /* V3 root first + lowest */
  const minMidi = Math.min(...pos.map(p => p.midi));
  if (!(pos[0].string === shape.anchorString && pos[0].fret === shape.anchorFret))
    return viol(tag, 'V3 root not first: got ' + pos[0].string + ':' + pos[0].fret +
      ' want ' + shape.anchorString + ':' + shape.anchorFret);
  if (pos[0].midi !== minMidi)
    return viol(tag, 'V3 root not lowest: ' + pos[0].midi + ' vs ' + minMidi);
  /* V5 ordering (after root-first adjustment) */
  for (let i = 1; i < pos.length; i++) {
    if (pos[i - 1].midi > pos[i].midi)
      return viol(tag, 'V5 order broken at index ' + i);
    if (pos[i - 1].midi === pos[i].midi && pos[i - 1].string > pos[i].string && i > 1)
      return viol(tag, 'V5 tie order broken at index ' + i);
  }
  /* V6 anchor/window fields: window exactly 5 frets, root <= 13 */
  if (shape.maxFret - shape.minFret !== BOX_WIDTH - 1)
    return viol(tag, 'V6 window not 5 frets: ' + shape.minFret + '-' + shape.maxFret);
  if (shape.anchorFret > MAX_ROOT_FRET)
    return viol(tag, 'V6 root above fret 13: ' + shape.anchorFret);
  /* V9 no repeated pitch anywhere in the shape */
  const midisSeen = {};
  for (const p of pos) {
    if (midisSeen[p.midi])
      return viol(tag, 'V9 duplicate pitch ' + p.midi + ' at ' + p.string + ':' + p.fret +
        ' (also at earlier position)');
    midisSeen[p.midi] = true;
  }
}

/* ---- completeness check (V4): actual positions == oracle positions ---- */
function checkCompleteness(tag, shape, oracleShape) {
  checks++;
  const key = p => p.string + ':' + p.fret;
  const gotKeys = shape.positions.map(key).sort().join('|');
  const expKeys = oracleShape.positions.map(key).sort().join('|');
  if (gotKeys !== expKeys) {
    const got = new Set(shape.positions.map(key));
    const exp = new Set(oracleShape.positions.map(key));
    const missing = [...exp].filter(k => !got.has(k));
    const extra = [...got].filter(k => !exp.has(k));
    viol(tag, 'V4 completeness mismatch (missing ' + missing.join(',') + ' extra ' + extra.join(',') + ')');
  }
}

/* ---- main sweep ---- */
for (const tuningId of TUNING_IDS) {
  for (let root = 0; root < 12; root++) {
    for (const scale of SCALES) {
      for (const span of SPANS) {
        invocations++;
        const tag = tuningId + '/root' + root + '/' + scale.id + '/span' + span;
        let shapes;
        try {
          shapes = T.scaleShapes(tuningId, root, scale.semis, span);
        } catch (e) {
          viol(tag, 'THREW ' + e.message);
          continue;
        }
        if (!Array.isArray(shapes)) { viol(tag, 'not an array'); continue; }

        if (tuningId === 'bass') {
          checks++;
          if (shapes.length !== 0) viol(tag, 'bass tuning must return [] got ' + shapes.length);
          continue;
        }

        const expected = oracle(tuningId, root, scale.semis);
        checks++;
        if (shapes.length !== expected.length) {
          viol(tag, 'shape count ' + shapes.length + ' != expected ' + expected.length);
        }
        if (shapes.length === 0) { combosEmpty++; continue; }
        combosWithShapes++;
        shapesSeen += shapes.length;

        /* V7 unique anchors; at most 5 shapes */
        const anchorKeys = shapes.map(s => s.anchorString + ':' + s.anchorFret);
        checks++;
        if (new Set(anchorKeys).size !== anchorKeys.length)
          viol(tag, 'V7 duplicate anchors');
        checks++;
        if (shapes.length > 5) viol(tag, 'V7 more than 5 shapes: ' + shapes.length);

        if (shapes.length === expected.length) {
          /* match each actual shape to its expected counterpart by anchor */
          for (const shape of shapes) {
            const exp = expected.find(e =>
              e.anchorString === shape.anchorString && e.anchorFret === shape.anchorFret);
            if (!exp) { viol(tag, 'unexpected anchor ' + shape.anchorString + ':' + shape.anchorFret); continue; }
            checkShape(tag, shape, TUNINGS[tuningId], scale.semis, ((root % 12) + 12) % 12);
            checkCompleteness(tag, shape, exp);
          }
        }
      }
    }
  }
}

console.log('invocations: ' + invocations + '  (shapes seen: ' + shapesSeen +
  ', combos with shapes: ' + combosWithShapes + ', combos empty: ' + combosEmpty + ')');
console.log('invariant checks: ' + checks + ', violations: ' + violations);
if (samples.length) {
  console.log('sample violations:');
  samples.forEach(s => console.log('  - ' + s));
}
console.log(violations === 0
  ? 'EXHAUSTIVE SHAPES SWEEP PASSED'
  : 'EXHAUSTIVE SHAPES SWEEP FAILED (' + violations + ' violations)');
process.exit(violations === 0 ? 0 : 1);