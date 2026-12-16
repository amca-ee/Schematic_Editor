// Drawing a drawing as SVG markup, in mm. One renderer for the editor and the export, so both look the same.
// Editor mode marks every item (data-id) and adds hit areas; export mode writes plain, portable SVG (no <use>, no <defs>).
(function (SE) {
  'use strict';
  const G = SE.G, f = SE.f, esc = SE.esc;

  function fontOf(doc, it) {
    const fam = (it && it.ff) || (doc.font && doc.font.family) || 'sans-serif';
    const size = (it && it.fs) || (doc.font && doc.font.size) || SE.STYLE.font;
    return { fam, size, css: SE.schemes.fontCss(fam) };
  }
  const col = (doc, c, d) => SE.schemes.color(doc, c, d);

  // Lines of text with indices; x, y: the first baseline (mm).
  function textBlock(doc, lines, x, y, anchor, font, fill, extra) {
    const lh = font.size * 1.25;
    let s = `<text x="${f(x)}" y="${f(y)}" style="font-size:${f(font.size)}px;font-family:${esc(font.css)};fill:${fill};text-anchor:${anchor}"${extra || ''}>`;
    lines.forEach((ln, i) => {
      const body = SE.text.tspans(ln.t, { italic: ln.italic, size: font.size }) || '&#8203;';
      s += i === 0 ? `<tspan x="${f(x)}">${body}</tspan>` : `<tspan x="${f(x)}" dy="${f(lh)}">${body}</tspan>`;
    });
    return s + '</text>';
  }

  // ------------------------------------------------------------ parts
  // How much thicker a part's lines are than drawn in the sheet (its lines are 0.265 mm): the part's own width,
  // else the drawing's symbol line width, else as drawn.
  function symScale(doc, it) {
    const w = (it && it.sw) || doc.symbolLineWidth;
    return w ? w / SE.STYLE.stroke : 1;
  }
  // What a part's strokes are multiplied by: its line width, and its size undone (a larger part keeps the lines
  // of the rest of the drawing, as Inkscape does with "scale stroke width" off).
  const strokeK = (doc, it) => symScale(doc, it) / ((it && it.s) || 1);
  // Every stroke width in the markup times k (thin and thick lines keep their proportion).
  const scaleStrokes = (m, k) => k === 1 ? m : m
    .replace(/stroke-width:\s*([0-9.eE+-]+)/g, (x, v) => 'stroke-width:' + f(+v * k))
    .replace(/stroke-width="([0-9.eE+-]+)"/g, (x, v) => `stroke-width="${f(+v * k)}"`);
  function symbolMarkup(doc, sym, color, k) {
    let m = scaleStrokes(sym.markup, k || 1);
    if (color) m = SE.recolor(m, color);
    if (doc.symbolFont) m = m.replace(/font-family:[^;"]+/g, 'font-family:' + SE.schemes.fontCss(doc.symbolFont).replace(/"/g, ''));
    return m;
  }
  function defKey(doc, it) {
    const c = it.color ? col(doc, it.color) : '';
    return `${it.sym}|${c}|${doc.symbolFont || ''}|${f(strokeK(doc, it))}`;
  }
  function defId(key) {
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    return 'sd' + (h >>> 0).toString(36);
  }
  // Editor: one <symbol> per symbol, colour and font in use.
  function defs(doc) {
    const seen = new Set();
    let s = '';
    for (const it of doc.items) {
      if (it.t !== 'part' || !doc.symbols[it.sym]) continue;
      const k = defKey(doc, it);
      if (seen.has(k)) continue;
      seen.add(k);
      s += `<symbol id="${defId(k)}" overflow="visible">${symbolMarkup(doc, doc.symbols[it.sym], it.color ? col(doc, it.color) : '', strokeK(doc, it))}</symbol>`;
    }
    return s;
  }

  // Where a part's labels go: right of a tall part, above a wide one; it.lo moves them (grid units).
  function labelPlace(doc, it) {
    const sym = doc.symbols[it.sym];
    const b = sym ? SE.partBox(sym.box, it) : [-1, -1, 1, 1];
    const xb = [b[0] + it.x, b[1] + it.y, b[2] + it.x, b[3] + it.y];
    const tall = (xb[3] - xb[1]) >= (xb[2] - xb[0]);
    return { tall, xb };
  }
  function partLabels(doc, it, mode) {
    const lines = [];
    if (it.name && it.showName !== false) lines.push({ t: it.name, italic: it.nameItalic !== false });
    if (it.value && it.showValue !== false) lines.push({ t: it.value, italic: false });
    if (!lines.length) return '';
    const font = fontOf(doc, it);
    const lh = font.size * 1.25;
    const { tall, xb } = labelPlace(doc, it);
    const lo = it.lo || [0, 0];
    let x, y, anchor;
    if (tall) {
      x = (xb[2] + 0.5) * G; anchor = 'start';
      y = ((xb[1] + xb[3]) / 2) * G - (lines.length * lh) / 2 + font.size * 0.85;
    } else {
      x = ((xb[0] + xb[2]) / 2) * G; anchor = 'middle';
      y = (xb[1] - 0.45) * G - (lines.length - 1) * lh;
    }
    x += lo[0] * G; y += lo[1] * G;
    const fill = col(doc, it.labelColor, '@line');
    const extra = mode === 'editor' ? ` data-id="${it.id}" data-part="label" class="lbl"` : '';
    return textBlock(doc, lines, x, y, anchor, font, fill, extra);
  }
  function part(doc, it, mode) {
    const sym = doc.symbols[it.sym];
    if (!sym) return mode === 'editor' ? `<g data-id="${it.id}" class="it missing" transform="${SE.partTransform(it)}"><rect x="-2" y="-2" width="4" height="4" fill="none" stroke="#e01b24" stroke-width="0.3"/><text y="0.8" text-anchor="middle" style="font-size:2px;fill:#e01b24">?</text></g>` : '';
    const tr = SE.partTransform(it);
    let s;
    if (mode === 'editor') {
      const b = sym.box;
      s = `<g data-id="${it.id}" class="it part" transform="${tr}"><rect class="hit" x="${f(b[0] * G)}" y="${f(b[1] * G)}" width="${f((b[2] - b[0]) * G)}" height="${f((b[3] - b[1]) * G)}"/><use href="#${defId(defKey(doc, it))}"/></g>`;
    } else {
      s = `<g transform="${tr}">${symbolMarkup(doc, sym, it.color ? col(doc, it.color) : '', strokeK(doc, it))}</g>`;
    }
    return s + partLabels(doc, it, mode);
  }

  // ------------------------------------------------------------ wires, arrows, boxes, text
  const dashOf = (doc, it) => it.dash ? `;stroke-dasharray:${SE.STYLE.dash}` : '';
  function wire(doc, it, mode) {
    if (!it.pts || it.pts.length < 2) return '';
    const d = 'M' + it.pts.map(p => `${f(p[0] * G)},${f(p[1] * G)}`).join(' L');
    const c = col(doc, it.color, '@line');
    const w = it.w || doc.lineWidth || SE.STYLE.stroke;
    const path = `<path d="${d}" style="fill:none;stroke:${c};stroke-width:${f(w)};stroke-linecap:round;stroke-linejoin:round${dashOf(doc, it)}"/>`;
    if (mode !== 'editor') return path;
    return `<g data-id="${it.id}" class="it wire"><path class="hit" d="${d}"/>${path}</g>`;
  }
  // Arrowhead as in the examples (Inkscape's TriangleInM marker at 0.265 mm): 0.92 mm long, 1.06 mm wide.
  function head(tip, dir, c, w) {
    const k = (w || SE.STYLE.stroke) / SE.STYLE.stroke;
    const L = 0.92 * k, W = 0.53 * k;
    const bx = tip[0] - dir[0] * L, by = tip[1] - dir[1] * L;
    const p = [tip, [bx - dir[1] * W, by + dir[0] * W], [bx + dir[1] * W, by - dir[0] * W]];
    return `<path d="M${p.map(q => `${f(q[0])},${f(q[1])}`).join(' L')} Z" style="fill:${c};stroke:${c};stroke-width:${f(0.1 * k)};stroke-linejoin:miter"/>`;
  }
  // The label goes on the side away from the part the arrow is next to (a voltage arrow beside a source:
  // the label outside); with no part near, right of a vertical arrow and above a horizontal one.
  function arrowSide(doc, it, vertical) {
    const a = it.a, b = it.b;
    const lo = vertical ? Math.min(a[1], b[1]) : Math.min(a[0], b[0]), hi = vertical ? Math.max(a[1], b[1]) : Math.max(a[0], b[0]);
    const at = vertical ? a[0] : a[1];
    let best = null, bd = 5;
    for (const p of doc.items) {
      if (p.t !== 'part') continue;
      const bx = SE.model.bounds(doc, p);
      if (!bx) continue;
      const [p0, p1] = vertical ? [bx[1], bx[3]] : [bx[0], bx[2]];
      if (p1 <= lo || p0 >= hi) continue;                // not alongside
      const c = vertical ? (bx[0] + bx[2]) / 2 : (bx[1] + bx[3]) / 2;
      const d = Math.abs(c - at);
      if (d < bd) { bd = d; best = c; }
    }
    if (best === null) return vertical ? 1 : -1;
    return best > at ? -1 : 1;
  }
  function arrowLabelPlace(doc, it) {
    const a = it.a, b = it.b;
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const vertical = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
    const font = fontOf(doc, it);
    const lo = it.lo || [0, 0];
    const side = it.side || arrowSide(doc, it, vertical);
    if (vertical) return { x: (mid[0] + 0.6 * side + lo[0]) * G, y: mid[1] * G + font.size * 0.35 + lo[1] * G, anchor: side > 0 ? 'start' : 'end', font };
    return { x: (mid[0] + lo[0]) * G, y: (mid[1] + lo[1]) * G + (side < 0 ? -0.6 * G : 0.6 * G + font.size * 0.75), anchor: 'middle', font };
  }
  function arrow(doc, it, mode) {
    const a = [it.a[0] * G, it.a[1] * G], b = [it.b[0] * G, it.b[1] * G];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) return '';
    const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const dflt = it.kind === 'voltage' ? '@voltage' : it.kind === 'current' ? '@current' : '@line';
    const c = col(doc, it.color, dflt);
    const w = it.w || doc.lineWidth || SE.STYLE.stroke;
    const end = [b[0] - dir[0] * 0.5 * (w / SE.STYLE.stroke), b[1] - dir[1] * 0.5 * (w / SE.STYLE.stroke)];
    let s = `<path d="M${f(a[0])},${f(a[1])} L${f(end[0])},${f(end[1])}" style="fill:none;stroke:${c};stroke-width:${f(w)};stroke-linecap:round${dashOf(doc, it)}"/>` + head(b, dir, c, w);
    if (it.label) {
      const lp = arrowLabelPlace(doc, it);
      const extra = mode === 'editor' ? ` data-id="${it.id}" data-part="label" class="lbl"` : '';
      s += textBlock(doc, [{ t: it.label, italic: it.italic !== false }], lp.x, lp.y, lp.anchor, lp.font, c, extra);
    }
    if (mode !== 'editor') return s;
    return `<g data-id="${it.id}" class="it arrow"><path class="hit" d="M${f(a[0])},${f(a[1])} L${f(b[0])},${f(b[1])}"/>${s}</g>`;
  }
  function box(doc, it, mode) {
    const stroke = it.stroke === 'none' ? 'none' : col(doc, it.stroke, '@line');
    const fill = it.fill === 'none' || !it.fill ? 'none' : col(doc, it.fill);
    const w = it.sw || doc.lineWidth || SE.STYLE.stroke;
    let s = `<rect x="${f(it.x * G)}" y="${f(it.y * G)}" width="${f(it.w * G)}" height="${f(it.h * G)}"${it.rx ? ` rx="${f(it.rx)}"` : ''} style="fill:${fill};stroke:${stroke};stroke-width:${f(w)}${dashOf(doc, it)}"/>`;
    if (it.text) {
      const font = fontOf(doc, it);
      const lines = String(it.text).split('\n').map(t => ({ t, italic: !!it.italic }));
      const lh = font.size * 1.25;
      const y = (it.y + it.h / 2) * G - (lines.length * lh) / 2 + font.size * 0.85;
      s += textBlock(doc, lines, (it.x + it.w / 2) * G, y, 'middle', font, col(doc, it.color, '@line'));
    }
    if (mode !== 'editor') return s;
    return `<g data-id="${it.id}" class="it box"><rect class="hit" x="${f(it.x * G)}" y="${f(it.y * G)}" width="${f(it.w * G)}" height="${f(it.h * G)}"/>${s}</g>`;
  }
  // Logos (vector, any colour) and pictures (embedded as data URLs, so a drawing stays one file).
  const p6 = v => +(+v).toPrecision(6);
  function image(doc, it, mode) {
    const x = it.x * G, y = it.y * G, w = it.w * G, h = it.h * G;
    let s = '';
    const L = it.logo && SE.LOGOS && SE.LOGOS[it.logo];
    if (L) {
      const c = col(doc, it.color, '#3263CD');
      s = `<g transform="translate(${f(x)},${f(y)}) scale(${p6(w / L.vb[2])},${p6(h / L.vb[3])})">` +
        L.paths.map(d => `<path d="${d}" style="fill:${c};stroke:none"/>`).join('') + '</g>';
    } else if (it.src) {
      s = `<image href="${esc(it.src)}" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" preserveAspectRatio="none"${it.opacity != null && it.opacity < 1 ? ` opacity="${f(it.opacity)}"` : ''}/>`;
    } else if (mode === 'editor') {
      s = `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" style="fill:none;stroke:#e01b24;stroke-width:0.3"/>`;
    }
    if (mode !== 'editor') return s;
    return `<g data-id="${it.id}" class="it image"><rect class="hit" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"/>${s}</g>`;
  }
  function text(doc, it, mode) {
    const font = fontOf(doc, it);
    const lines = String(it.text || '').split('\n').map(t => ({ t, italic: !!it.italic }));
    const extra = mode === 'editor' ? ` data-id="${it.id}" class="it text"` : '';
    const fill = col(doc, it.color, '@line');
    let s = textBlock(doc, lines, it.x * G, it.y * G, it.anchor || 'start', font, fill, extra);
    if (it.bold) s = s.replace('<text ', '<text font-weight="bold" ');
    return s;
  }

  // A drawing: lines of the sheet that are no symbol (a hand-drawn winding, a 45° diode), kept as drawn. It moves,
  // turns, mirrors, sizes and takes a colour like a part, but has no pins.
  function shape(doc, it, mode) {
    let m = scaleStrokes(it.markup || '', strokeK(doc, it));
    if (it.color) m = SE.recolor(m, col(doc, it.color));
    const tr = SE.partTransform(it);
    if (mode !== 'editor') return `<g transform="${tr}">${m}</g>`;
    const b = it.box || [0, 0, 0, 0], p = 0.15;
    return `<g data-id="${it.id}" class="it shape" transform="${tr}"><rect class="hit" x="${f((b[0] - p) * G)}" y="${f((b[1] - p) * G)}" width="${f((b[2] - b[0] + 2 * p) * G)}" height="${f((b[3] - b[1] + 2 * p) * G)}"/>${m}</g>`;
  }

  const DRAW = { part, wire, arrow, box, text, image, shape };
  // Order: boxes (backgrounds) first, then wires, parts and drawings, arrows, text; junction dots over the wires.
  const ORDER = { image: 0, box: 0, wire: 1, part: 2, shape: 2, arrow: 3, text: 4 };
  function items(doc, mode, only) {
    const list = doc.items.filter(it => !only || only.has(it.id)).slice().sort((a, b) => (ORDER[a.t] - ORDER[b.t]));
    let s = '';
    let dotsDone = false;
    for (const it of list) {
      if (!dotsDone && ORDER[it.t] > 1) { s += dots(doc, only, mode); dotsDone = true; }
      const one = (DRAW[it.t] || (() => ''))(doc, it, mode);
      // a locked item cannot be clicked in the editor (its pins still take wires)
      s += mode === 'editor' && it.locked ? `<g class="locked">${one}</g>` : one;
    }
    if (!dotsDone) s += dots(doc, only, mode);
    return s;
  }
  function dots(doc, only, mode) {
    let s = '';
    for (const j of SE.model.junctions(doc)) {
      if (only && !(j.wire && only.has(j.wire.id))) continue;
      // the dot grows with the wire: 0.40 mm at the sheet's 0.265 mm lines
      const w = (j.wire && j.wire.w) || doc.lineWidth || SE.STYLE.stroke;
      const r = Math.max(0.3, SE.STYLE.dot * w / SE.STYLE.stroke);
      s += `<circle${mode === 'editor' ? ' class="jdot"' : ''} cx="${f(j.p[0] * G)}" cy="${f(j.p[1] * G)}" r="${f(r)}" style="fill:${col(doc, j.wire && j.wire.color, '@line')};stroke:none"/>`;
    }
    return s;
  }

  SE.render = { scaleStrokes, symScale, strokeK, image, items, defs, defId, defKey, fontOf, partLabels, labelPlace, arrowLabelPlace, symbolMarkup, head, textBlock };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
