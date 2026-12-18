/* ============================================================
 * Ultimate Guitar Scale & Arpeggio Practice Studio
 * fretboard.js — high-contrast SVG fretboard renderer
 *   • 6-string guitar (0–22) & 4-string bass (0–20)
 *   • interval colour-coding + legend
 *   • note-name / interval label toggle
 *   • active-note glow & pulse, click-to-hear
 *   • fret-range clamping with dim/hide outside zone
 * ============================================================ */
window.SA = window.SA || {};

(function (SA) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';

  /* Interval colour categories */
  var INTERVAL_COLORS = {
    root: '#ff6b35',      /* R — bright orange */
    third: '#2ecc71',     /* 3 / b3 — emerald */
    fifth: '#9b59b6',     /* 5 / b5 / #5 — royal purple */
    seventh: '#3498db',   /* 7 / b7 / bb7 — electric blue */
    second: '#f39c12',    /* 2 / 9 / b9 / #9 — warm amber */
    fourth: '#16a085',    /* 4 / 11 — teal */
    sixth: '#7f8c8d',     /* 6 / 13 — slate */
    passing: '#5d6d7e'    /* other scale tones — muted slate */
  };

  var LEGEND_ITEMS = [
    { key: 'root', label: 'Root' },
    { key: 'third', label: '3rd' },
    { key: 'fifth', label: '5th' },
    { key: 'seventh', label: '7th' },
    { key: 'second', label: '2/9' },
    { key: 'fourth', label: '4/11' },
    { key: 'sixth', label: '6/13' }
  ];

  /* Map an interval label (R, b3, #5, bb7, ♭7, ♯5...) to a colour category.
   * Strip EVERY leading accidental (ASCII b/# and Unicode ♭/♯) so double
   * accidentals like 'bb7' (dim7 arpeggio) classify as 'seventh', not
   * 'passing'. */
  function intervalCategory(label) {
    if (!label) return 'passing';
    var core = label.replace(/^[b#♭♯]+/, '');
    switch (core) {
      case 'R': return 'root';
      case '3': return 'third';
      case '5': return 'fifth';
      case '7': return 'seventh';
      case '2': case '9': return 'second';
      case '4': case '11': return 'fourth';
      case '6': case '13': return 'sixth';
      default: return 'passing';
    }
  }

  /* Scale degree labels for the fretboard (labelMode 'intervals').
   * MUST stay in sync with theory.js SEMI_SYMBOL (the table behind
   * scaleFormula) so the fretboard and the info-strip formula never disagree
   * about the same tone.
   * v1.1.4: 1/2/5 semitones used to read 'b9'/'9'/'11' (chord-extension
   * vocabulary) while the formula right above read '♭2'/'2'/'4' — e.g. C major
   * showed "Formula 1 - 2 - 3 - 4 - 5 - 6 - 7" but a '9' and an '11' on the
   * fretboard. Standard scale-degree names now used everywhere;
   * intervalCategory already accepts both vocabularies, so colours are
   * unchanged. */
  function intervalLabelForSemi(semi) {
    var s = ((semi % 12) + 12) % 12;
    var table = {
      0: 'R', 1: 'b2', 2: '2', 3: 'b3', 4: '3', 5: '4',
      6: 'b5', 7: '5', 8: 'b6', 9: '6', 10: 'b7', 11: '7'
    };
    return table[s];
  }

  /* ---------- board geometry ---------- */

  function Board(opts) {
    this.strings = opts.strings;          /* array of open-string pitch classes, low first */
    this.fretCount = opts.fretCount;      /* max fret rendered */
    this.cellW = opts.cellW || 46;
    this.stringGap = opts.stringGap || 30;
    this.labelW = opts.labelW || 34;
    this.padTop = 26;
    this.padBottom = 30;
    this.id = opts.id;
    this.svg = null;
    this.noteGroups = {};                 /* "string:fret" -> <g> */
    this.state = {
      minFret: 0, maxFret: opts.fretCount,
      labelMode: 'notes',                 /* 'notes' | 'intervals' */
      activePcs: {},                      /* pc -> interval label (or true) */
      rootPc: 0,
      pcNames: {},                        /* pc -> note name */
      active: null,                       /* {string, fret} currently sounding */
      hideOutside: false,
      tuningId: opts.tuningId || 'standard',
      shapeCells: null,                  /* {"string:fret": true} active CAGED shape */
      selectedCells: null                /* {"string:fret": true} custom-pattern picks */
    };
    this.onFretClick = opts.onFretClick || function () {};
  }

  Board.prototype.build = function (container) {
    var s = this.state;
    /* v1.5.17: the neck spans exactly fretCount cells — [labelW, labelW +
     * fretCount*cellW]. The old (fretCount + 1) * cellW left a phantom empty
     * cell past the last fret line (a "23rd" cell on the 22-fret board). */
    var W = this.labelW + this.fretCount * this.cellW + 10;
    var H = this.padTop + (this.strings.length - 1) * this.stringGap + this.padBottom;
    this.width = W; this.height = H;

    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'fb-svg');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    this.svg = svg;

    /* neck background */
    var neck = el('rect', {
      x: this.labelW, y: this.padTop - 8,
      width: this.fretCount * this.cellW,
      height: (this.strings.length - 1) * this.stringGap + 16,
      rx: 4, fill: '#1a1410', stroke: '#3a2f28', 'stroke-width': 1
    });
    svg.appendChild(neck);

    /* focus-zone highlight */
    this.focusRect = el('rect', {
      x: 0, y: this.padTop - 8, width: 0,
      height: (this.strings.length - 1) * this.stringGap + 16,
      fill: 'rgba(255,107,53,0.07)', stroke: 'rgba(255,107,53,0.35)',
      'stroke-width': 1, 'stroke-dasharray': '4 3', rx: 3
    });
    svg.appendChild(this.focusRect);

    /* frets */
    for (var f = 0; f <= this.fretCount; f++) {
      var x = this.labelW + f * this.cellW;
      if (f === 0) {
        svg.appendChild(el('rect', {
          x: x - 2, y: this.padTop - 8, width: 4,
          height: (this.strings.length - 1) * this.stringGap + 16,
          fill: '#d9cfc0', rx: 1
        }));
      } else {
        svg.appendChild(el('line', {
          x1: x, y1: this.padTop - 8, x2: x, y2: this.padTop + (this.strings.length - 1) * this.stringGap + 8,
          stroke: '#6b5d4f', 'stroke-width': f % 2 === 0 ? 1.4 : 1.1
        }));
      }
      /* fret numbers — the number for fret f belongs at the CENTRE of fret f's
       * cell, i.e. labelW + (f - 0.5) * cellW (the same convention cellX() and
       * the inlay dots use). The old code drew it at x + cellW/2 where
       * x = labelW + f*cellW, which is the centre of fret f+1's cell — every
       * number was shifted one fret too high. */
      if (f > 0) {
        var num = el('text', {
          x: this.labelW + (f - 0.5) * this.cellW,
          y: this.padTop + (this.strings.length - 1) * this.stringGap + 24,
          'text-anchor': 'middle', class: 'fb-fretnum'
        });
        num.textContent = f;
        svg.appendChild(num);
      }
    }

    /* inlays (guitar only) */
    if (this.strings.length === 6) {
      var inlays = [3, 5, 7, 9, 15, 17, 19, 21];
      var midY = this.padTop + (this.strings.length - 1) * this.stringGap / 2;
      inlays.forEach(function (f) {
        if (f > this.fretCount) return;
        var cx = this.labelW + (f - 0.5) * this.cellW;
        svg.appendChild(el('circle', { cx: cx, cy: midY, r: 5, fill: '#2c241d', stroke: '#4a3d31', 'stroke-width': 1 }));
      }, this);
      /* double dots at 12 */
      if (12 <= this.fretCount) {
        var cx12 = this.labelW + 11.5 * this.cellW;
        [midY - this.stringGap, midY + this.stringGap].forEach(function (cy) {
          svg.appendChild(el('circle', { cx: cx12, cy: cy, r: 5, fill: '#2c241d', stroke: '#4a3d31', 'stroke-width': 1 }));
        });
      }
    }

    /* strings — drawn highest pitch on top (standard tab orientation):
     * string index 0 (low E) sits at the BOTTOM row. */
    /* v1.5.17: open-string names come from the active tuning's stringLabels
     * (E♭ Standard, Drop D, bass...) instead of a hardcoded E-A-D-G-B-e. */
    var tun = SA.Theory.TUNINGS[this.state.tuningId] || SA.Theory.TUNINGS.standard;
    var tunLabels = tun.stringLabels || [];
    for (var i = 0; i < this.strings.length; i++) {
      var y = this.stringY(i);
      svg.appendChild(el('line', {
        x1: this.labelW - 6, y1: y, x2: this.labelW + this.fretCount * this.cellW, y2: y,
        stroke: i % 2 === 0 ? '#8a7a68' : '#a89880',
        /* low strings (bottom rows) are physically thicker */
        'stroke-width': 1 + (this.strings.length - 1 - i) * 0.35
      }));
      /* open-string label */
      var lbl = el('text', {
        x: this.labelW - 12, y: y + 4, 'text-anchor': 'end', class: 'fb-stringlabel'
      });
      lbl.textContent = tunLabels[i] !== undefined ? tunLabels[i] : '';
      svg.appendChild(lbl);
    }

    /* clickable cells + note groups */
    for (var si = 0; si < this.strings.length; si++) {
      for (var fret = 0; fret <= this.fretCount; fret++) {
        (function (board, string, fret) {
          var cx = board.cellX(fret);
          var cy = board.stringY(string);
          /* invisible hit area */
          var hit = el('rect', {
            x: cx - board.cellW / 2, y: cy - board.stringGap / 2,
            width: board.cellW, height: board.stringGap,
            fill: 'transparent', cursor: 'pointer', class: 'fb-hit',
            'data-string': string, 'data-fret': fret
          });
          hit.addEventListener('click', function () {
            board.onFretClick(string, fret, SA.Theory.midiForPosition(board.state.tuningId, string, fret));
          });
          svg.appendChild(hit);

          /* note group (halo + dot + label) */
          var g = el('g', { class: 'fb-note', 'data-string': string, 'data-fret': fret });
          var halo = el('circle', { cx: cx, cy: cy, r: 13, class: 'fb-halo', fill: 'none', stroke: '#ffd166', 'stroke-width': 3, opacity: 0 });
          var dot = el('circle', { cx: cx, cy: cy, r: 10.5, class: 'fb-dot', fill: '#5d6d7e', stroke: '#0e0b09', 'stroke-width': 1.5 });
          var txt = el('text', { x: cx, y: cy + 3.5, 'text-anchor': 'middle', class: 'fb-notelabel' });
          g.appendChild(halo); g.appendChild(dot); g.appendChild(txt);
          svg.appendChild(g);
          board.noteGroups[string + ':' + fret] = g;
        })(this, si, fret);
      }
    }

    container.appendChild(svg);
    this.update();
  };

  Board.prototype.cellX = function (fret) {
    if (fret === 0) return this.labelW - 14; /* open strings sit left of the nut */
    return this.labelW + (fret - 0.5) * this.cellW;
  };

  /* Vertical position of logical string `i` (0 = lowest pitch).
   * Highest-pitch string is drawn at the TOP, lowest at the BOTTOM —
   * standard guitar/bass tab orientation. */
  Board.prototype.stringY = function (i) {
    return this.padTop + (this.strings.length - 1 - i) * this.stringGap;
  };

  /* Full refresh from state */
  Board.prototype.update = function () {
    var s = this.state;
    var self = this;
    if (!this.svg) return;

    /* focus zone.
     * Geometry convention: fret f (f >= 1) occupies the cell
     * [labelW + (f-1)*cellW, labelW + f*cellW] with its dot centred at
     * labelW + (f-0.5)*cellW; fret 0 (open strings) sits left of the nut at
     * cellX(0) = labelW - 14. The old code started the rect at
     * labelW + minFret*cellW, which is the LEFT EDGE OF fret minFret+1 — the
     * highlight landed one fret too high (Pos 1, frets 5–8, lit frets 6–9 and
     * left fret 5's dot outside the box). */
    var fx, fw;
    if (s.minFret === 0) {
      /* window includes the open string: start just left of the open dot */
      fx = Math.max(2, this.cellX(0) - 14);
      fw = (this.labelW + s.maxFret * this.cellW) - fx;
    } else {
      /* start at the left edge of fret minFret's own cell */
      fx = this.labelW + (s.minFret - 1) * this.cellW;
      fw = (s.maxFret - s.minFret + 1) * this.cellW;
    }
    this.focusRect.setAttribute('x', fx);
    this.focusRect.setAttribute('width', Math.max(0, fw));

    for (var key in this.noteGroups) {
      if (!this.noteGroups.hasOwnProperty(key)) continue;
      var parts = key.split(':');
      var string = +parts[0], fret = +parts[1];
      var g = this.noteGroups[key];
      var pc = (this.strings[string] + fret) % 12;
      var info = s.activePcs[pc];
      var inZone = fret >= s.minFret && fret <= s.maxFret;
      var dot = g.querySelector('.fb-dot');
      var txt = g.querySelector('.fb-notelabel');
      var halo = g.querySelector('.fb-halo');

      g.classList.remove('lit', 'dim', 'offshape', 'sel');
      halo.setAttribute('opacity', 0);

      /* custom-pattern editor: notes the user picked get a persistent accent
       * ring so the chosen loop stands out. Selected notes stay visible even
       * when they are not a tone of the current scale/arpeggio (e.g. right
       * after a theory change), so a pattern is never lost or hidden. */
      var isSelected = !!(s.selectedCells && s.selectedCells[string + ':' + fret]);

      if (!info && !isSelected) {
        g.setAttribute('display', 'none');
        continue;
      }
      if (!inZone && s.hideOutside && !isSelected) {
        g.setAttribute('display', 'none');
        continue;
      }
      g.removeAttribute('display');
      if (!inZone && !isSelected) g.classList.add('dim');

      /* CAGED shape membership: scale tones outside the active shape get
       * dimmed and marked so the selected position stands out. */
      var inShape = !s.shapeCells || s.shapeCells[string + ':' + fret];
      if (!inShape && !isSelected) g.classList.add('offshape');

      if (isSelected) {
        g.classList.add('sel');
        halo.setAttribute('opacity', 0.9);
      }

      /* colour by interval category */
      var label, cat;
      if (info) {
        label = (typeof info === 'string') ? info : intervalLabelForSemi(pc - s.rootPc);
        cat = intervalCategory(label);
      } else {
        label = '';              /* picked but not a current tone — neutral */
        cat = 'passing';
      }
      dot.setAttribute('fill', INTERVAL_COLORS[cat] || INTERVAL_COLORS.passing);

      /* text */
      if (s.labelMode === 'intervals') {
        txt.textContent = label;
      } else {
        txt.textContent = s.pcNames[pc] !== undefined ? s.pcNames[pc] : '';
      }

      /* active lighting */
      if (s.active && s.active.string === string && s.active.fret === fret) {
        g.classList.add('lit');
        halo.setAttribute('opacity', 1);
      }
    }
  };

  Board.prototype.setActive = function (pos) {
    this.state.active = pos;
    /* remove previous lit */
    var prev = this.svg ? this.svg.querySelector('.fb-note.lit') : null;
    if (prev) {
      prev.classList.remove('lit');
      var h = prev.querySelector('.fb-halo');
      /* keep a custom-pattern selection ring visible after the note stops */
      if (h) h.setAttribute('opacity', prev.classList.contains('sel') ? 0.9 : 0);
    }
    if (pos) {
      var g = this.noteGroups[pos.string + ':' + pos.fret];
      if (g) {
        g.classList.add('lit');
        var halo = g.querySelector('.fb-halo');
        if (halo) halo.setAttribute('opacity', 1);
      }
    }
  };

  Board.prototype.setState = function (patch) {
    Object.keys(patch).forEach(function (k) { this.state[k] = patch[k]; }, this);
    this.update();
  };

  function el(name, attrs) {
    var node = document.createElementNS(SVG_NS, name);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  /* ---------- legend ---------- */
  function renderLegend(container) {
    container.innerHTML = '';
    LEGEND_ITEMS.forEach(function (item) {
      var chip = document.createElement('span');
      chip.className = 'fb-legend-chip';
      var sw = document.createElement('span');
      sw.className = 'fb-legend-swatch';
      sw.style.background = INTERVAL_COLORS[item.key];
      chip.appendChild(sw);
      chip.appendChild(document.createTextNode(item.label));
      container.appendChild(chip);
    });
  }

  /* ---------- factory ---------- */
  function createGuitarBoard(container, opts) {
    var tuning = (opts && opts.tuning) || 'standard';
    var t = SA.Theory.TUNINGS[tuning] || SA.Theory.TUNINGS.standard;
    var board = new Board({
      strings: t.pcs, fretCount: SA.Theory.FRETS_GUITAR,
      cellW: 46, stringGap: 30, id: 'guitar', tuningId: tuning,
      onFretClick: (opts && opts.onFretClick) || function () {}
    });
    board.build(container);
    return board;
  }

  function createBassBoard(container, opts) {
    var t = SA.Theory.TUNINGS.bass;
    var board = new Board({
      strings: t.pcs, fretCount: SA.Theory.FRETS_BASS,
      cellW: 50, stringGap: 34, id: 'bass', tuningId: 'bass',
      onFretClick: (opts && opts.onFretClick) || function () {}
    });
    board.build(container);
    return board;
  }

  SA.Fretboard = {
    Board: Board,
    createGuitarBoard: createGuitarBoard,
    createBassBoard: createBassBoard,
    renderLegend: renderLegend,
    intervalCategory: intervalCategory,
    intervalLabelForSemi: intervalLabelForSemi,
    INTERVAL_COLORS: INTERVAL_COLORS
  };
})(window.SA);