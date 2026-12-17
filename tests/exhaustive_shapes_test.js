/* ============================================================
 * exhaustive_shapes_test.js — exhaustive scaleShapes sweep (follow-up
 * improvement #6). The second-pass review only checked ionian/span-5;
 * this sweeps the full contract space:
 *
 *   4 tunings (standard/eb/dropd/bass) x 12 roots x 20 scales x spans 3-8
 *   = 5,760 invocations, each checked against an independent oracle
 *   reproducing the documented scaleShapes contract:
 *
 *   - bass tuning always returns [] (shapes are a guitar concept)
 *   - anchors: root positions on the two lowest strings, frets 0..FRETS
 *   - window: [anchor.fret, min(FRETS, anchor.fret + span - 1)]
 *   - collect scale notes in window; on A-string-anchored shapes skip
 *     low-E notes below the root (documented CAGED-box rule)
 *   - coverage filter: drop shapes that can't play every scale pc (D3)
 *   - sort: ascending midi, ties by string; anchor root moved to front
 *   - shape fields: anchorString/anchorFret/minFret/maxFret/positions
 *
 * Per-shape invariants checked:
 *   V1 positions non-empty, no duplicate (string,fret), in-range strings/frets
 *   V2 every position: pc in scale set, midi == tuning.midis[string]+fret,
 *      degree == first semitone index producing that pc
 *   V3 root is positions[0] and is the lowest-midi position
 *   V4 completeness: every scale note in the window is present, except the
 *      documented A-anchor low-E skip, except positions dropped as
 *      duplicate-pitch unisons (v1.1.2)
 *   V5 ordering matches the documented sort (midi asc, string asc, root first)
 *   V6 anchor fields consistent with window computation
 *   V7 anchors unique across shapes; shape count <= anchor count
 *   V8 empty result <=> no window covers the full scale (fallback contract)
 *   V9 (v1.1.2) no two positions share a midi (no repeated tone in a run)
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
const SPANS = [3, 4, 5, 6, 7, 8];
const TUNING_IDS = ['standard', 'eb', 'dropd', 'bass'];

let invocations = 0, checks = 0, violations = 0;
const samples = [];          /* first few violations, for the report */
let shapesSeen = 0, combosWithShapes = 0, combosEmpty = 0;

function viol(tag, msg) {
  violations++;
  if (samples.length < 12) samples.push(tag + ': ' + msg);
}

/* ---- independent oracle for one (tuning, root, scale, span) ---- */
function oracle(tuningId, root, semis, span) {
  const t = TUNINGS[tuningId];
  if (tuningId === 'bass') return [];            /* documented: guitar only */
  span = Math.max(3, Math.min(8, span));
  const rpc = ((root % 12) + 12) % 12;
  const pcSet = {};
  const degreeOf = {};
  semis.forEach((s, i) => {
    const pc = (rpc + ((s % 12) + 12) % 12) % 12;
    pcSet[pc] = true;
    if (degreeOf[pc] === undefined) degreeOf[pc] = i;
  });
  const allPcs = Object.keys(pcSet);

  const anchors = [];
  for (let si = 0; si <= 1; si++) {
    for (let f = 0; f <= FRETS; f++) {
      if ((t.pcs[si] + f) % 12 === rpc) anchors.push({ string: si, fret: f });
    }
  }

  const shapes = [];
  for (const anchor of anchors) {
    const hi = Math.min(FRETS, anchor.fret + span - 1);
    let positions = [];
    for (let s2 = 0; s2 < t.pcs.length; s2++) {
      for (let f2 = anchor.fret; f2 <= hi; f2++) {
        const pc = (t.pcs[s2] + f2) % 12;
        if (!pcSet[pc]) continue;
        const midi = t.midis[s2] + f2;
        /* documented skip: A-string anchors omit low-E notes below the root */
        if (s2 === 0 && anchor.string === 1 && midi < t.midis[1] + anchor.fret) continue;
        positions.push({ string: s2, fret: f2, pc, midi, degree: degreeOf[pc] });
      }
    }
    if (!positions.length) continue;
    const covered = {};
    positions.forEach(p => { covered[p.pc] = true; });
    const complete = allPcs.every(pc => covered[pc]);
    if (!complete) continue;                     /* D3 coverage filter */
    positions.sort((a, b) => a.midi - b.midi || a.string - b.string);
    /* v1.1.2: drop duplicate-pitch unisons (anchor registered first, never dropped) */
    const kept = [];
    const seenPitch = {};
    const anchorPos = positions.find(p => p.string === anchor.string && p.fret === anchor.fret);
    if (anchorPos) { seenPitch[anchorPos.midi] = true; kept.push(anchorPos); }
    for (const p of positions) {
      if (p === anchorPos) continue;
      if (seenPitch[p.midi]) continue;
      seenPitch[p.midi] = true;
      kept.push(p);
    }
    positions = kept;
    let rootIdx = positions.findIndex(p => p.string === anchor.string && p.fret === anchor.fret);
    if (rootIdx > 0) positions.unshift(positions.splice(rootIdx, 1)[0]);
    shapes.push({
      anchorString: anchor.string,
      anchorFret: anchor.fret,
      minFret: anchor.fret,
      maxFret: hi,
      positions
    });
  }
  return shapes;
}

/* ---- per-shape invariant checks ---- */
function checkShape(tag, shape, t, semis, rpc, span) {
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
  const rest = pos.slice(1);
  for (let i = 1; i < pos.length; i++) {
    if (pos[i - 1].midi > pos[i].midi)
      return viol(tag, 'V5 order broken at index ' + i);
    if (pos[i - 1].midi === pos[i].midi && pos[i - 1].string > pos[i].string && i > 1)
      return viol(tag, 'V5 tie order broken at index ' + i);
  }
  /* V6 anchor fields */
  if (shape.minFret !== shape.anchorFret)
    return viol(tag, 'V6 minFret != anchorFret');
  /* V9 (v1.1.2) no repeated pitch anywhere in the shape */
  const midisSeen = {};
  for (const p of pos) {
    if (midisSeen[p.midi])
      return viol(tag, 'V9 duplicate pitch ' + p.midi + ' at ' + p.string + ':' + p.fret +
        ' (also at earlier position)');
    midisSeen[p.midi] = true;
  }
  const expectedMax = Math.min(FRETS, shape.anchorFret + span - 1);
  if (shape.maxFret !== expectedMax)
    return viol(tag, 'V6 maxFret ' + shape.maxFret + ' != ' + expectedMax);
}

/* ---- completeness oracle (V4): actual positions == expected positions ---- */
function checkCompleteness(tag, shape, t, semis, rpc, span) {
  const expected = oracle2(t, semis, rpc, shape.anchorString, shape.anchorFret, span);
  checks++;
  const key = p => p.string + ':' + p.fret;
  const gotKeys = shape.positions.map(key).sort().join('|');
  const expKeys = expected.positions.map(key).sort().join('|');
  if (gotKeys !== expKeys) {
    const got = new Set(shape.positions.map(key));
    const exp = new Set(expected.positions.map(key));
    const missing = [...exp].filter(k => !got.has(k));
    const extra = [...got].filter(k => !exp.has(k));
    viol(tag, 'V4 completeness mismatch (missing ' + missing.join(',') + ' extra ' + extra.join(',') + ')');
  }
}

/* positions for one anchor, unsorted (oracle helper) */
function oracle2(t, semis, rpc, anchorString, anchorFret, span) {
  const hi = Math.min(FRETS, anchorFret + span - 1);
  const pcSet = {};
  const degreeOf = {};
  semis.forEach((s, i) => {
    const pc = (rpc + ((s % 12) + 12) % 12) % 12;
    pcSet[pc] = true;
    if (degreeOf[pc] === undefined) degreeOf[pc] = i;
  });
  const positions = [];
  for (let s2 = 0; s2 < t.pcs.length; s2++) {
    for (let f2 = anchorFret; f2 <= hi; f2++) {
      const pc = (t.pcs[s2] + f2) % 12;
      if (!pcSet[pc]) continue;
      const midi = t.midis[s2] + f2;
      if (s2 === 0 && anchorString === 1 && midi < t.midis[1] + anchorFret) continue;
      positions.push({ string: s2, fret: f2, pc, midi, degree: degreeOf[pc] });
    }
  }
  /* v1.1.2: dedup duplicate pitches (anchor registered first, never dropped) */
  positions.sort((a, b) => a.midi - b.midi || a.string - b.string);
  const kept = [];
  const seenPitch = {};
  const anchorPos = positions.find(p => p.string === anchorString && p.fret === anchorFret);
  if (anchorPos) { seenPitch[anchorPos.midi] = true; kept.push(anchorPos); }
  for (const p of positions) {
    if (p === anchorPos) continue;
    if (seenPitch[p.midi]) continue;
    seenPitch[p.midi] = true;
    kept.push(p);
  }
  return { positions: kept };
}

/* ---- main sweep ---- */
for (const tuningId of TUNING_IDS) {
  const t = TUNINGS[tuningId];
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

        const expected = oracle(tuningId, root, scale.semis, span);
        checks++;
        if (shapes.length !== expected.length) {
          viol(tag, 'shape count ' + shapes.length + ' != expected ' + expected.length);
        }
        if (shapes.length === 0) { combosEmpty++; continue; }
        combosWithShapes++;
        shapesSeen += shapes.length;

        /* V7 unique anchors */
        const anchorKeys = shapes.map(s => s.anchorString + ':' + s.anchorFret);
        checks++;
        if (new Set(anchorKeys).size !== anchorKeys.length)
          viol(tag, 'V7 duplicate anchors');
        checks++;
        if (shapes.length !== expected.length) { /* already reported */ } else {
          /* match each actual shape to its expected counterpart by anchor */
          for (const shape of shapes) {
            const exp = expected.find(e =>
              e.anchorString === shape.anchorString && e.anchorFret === shape.anchorFret);
            if (!exp) { viol(tag, 'unexpected anchor ' + shape.anchorString + ':' + shape.anchorFret); continue; }
            checkShape(tag, shape, t, scale.semis, ((root % 12) + 12) % 12, span);
            checkCompleteness(tag, shape, t, scale.semis, ((root % 12) + 12) % 12, span);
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