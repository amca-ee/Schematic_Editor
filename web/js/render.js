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
  // A colour as it is written into a style: one that is no colour (a drawing's are cleaned when it comes in, and
  // schemes.color gives none) is drawn black, as a quote in it would end the attribute.
  const safeCol = c => c == null || SE.schemes.safeColor(c) ? c : '#000000';
  const col = (doc, c, d) => safeCol(SE.schemes.color(doc, c, d));
  // An item's id where it is written (cleaned when the drawing comes in, escaped here too)
  const dataId = it => ` data-id="${esc(it.id)}"`;
  const ANCHOR = new Set(['start', 'middle', 'end']);

  // Lines of text with indices; x, y: the first baseline (mm).
  function textBlock(doc, lines, x, y, anchor, font, fill, extra) {
    const lh = font.size * 1.25;
    if (!ANCHOR.has(anchor)) anchor = 'start';
    let s = `<text x="${f(x)}" y="${f(y)}" style="font-size:${f(font.size)}px;font-family:${esc(font.css)};fill:${safeCol(fill)};text-anchor:${anchor}"${extra || ''}>`;
    lines.forEach((ln, i) => {
      const body = SE.text.tspans(ln.t, { italic: ln.italic, size: font.size }) || '&#8203;';
      const k = ln.k ? ` data-line="${ln.k}"` : '';           // the editor's: which field the line shows
      s += i === 0 ? `<tspan x="${f(x)}"${k}>${body}</tspan>` : `<tspan x="${f(x)}" dy="${f(lh)}"${k}>${body}</tspan>`;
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
  // The texts, signs and waves of a symbol an import drew are groups about their points (importer.js bake), which stay
  // upright: turned back as far as the part is turned and mirrored. upText: such a group's text, lines of size (mm)
  // centred on the point, or going from it the way d = [dx, dy]; along: that way up or down, read from below.
  function upText(lines, size, d, along) {
    const side = Math.abs(d[0]) > Math.abs(d[1]) ? (d[0] > 0 ? 'start' : 'end') : 'middle', n = lines.length;
    const st = a => `style="font-size:${f(size)}px;font-family:sans-serif;fill:#000000;stroke:none;text-anchor:${a}"`;
    if (along) return `<text transform="rotate(-90)" ${st(d[1] < 0 ? 'start' : 'end')} x="0" y="${f(0.36 * size)}">${esc(lines.join(' '))}</text>`;
    const y0 = side === 'middle' && d[1] ? Math.sign(d[1]) * n * size * 0.62 : 0;
    return lines.map((l, i) => `<text ${st(side)} x="0" y="${f(y0 + (i - (n - 1) / 2) * size * 1.2 + 0.36 * size)}">${esc(l)}</text>`).join('');
  }
  function upright(m, r, mirror) {
    const back = `${mirror ? ' scale(-1,1)' : ''}${r ? ` rotate(${-90 * r})` : ''}`;
    return m.replace(/<g transform="(translate\([^)"]*\))">([\s\S]*?)<\/g>/g, (x, at, body) => {
      // (a text of its own; an icon's texts are at places in it, and stay as they are)
      const T = /^(<text (?!transform="translate)[^>]*>[^<]*<\/text>)+$/.test(body) ? [...body.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)] : [], z = T.length && /font-size:([\d.]+)px/.exec(T[0][1]);
      if (z) {
        const size = +z[1], anchor = (/text-anchor:(\w+)/.exec(T[0][1]) || [])[1], along = T[0][1].includes('rotate(');
        const mid = T.reduce((a, t) => a + +(/ y="([^"]*)"/.exec(t[1]) || [0, 0])[1], 0) / T.length - 0.36 * size;
        const d = along ? [0, anchor === 'end' ? 1 : -1] : anchor === 'start' ? [1, 0] : anchor === 'end' ? [-1, 0] : Math.abs(mid) > 0.3 * size ? [0, Math.sign(mid)] : null;
        // one that goes from its point: the way the turned part has it now (a name beside a pin goes along the pin)
        if (d) { const w = SE.xform(d, r, mirror), up = Math.abs(w[1]) > 0.5; body = upText(T.map(t => unesc(t[2])), size, w, up && (along || !!d[0])); }
      }
      return `<g transform="${at}${back}">${body}</g>`;
    });
  }
  const unesc = s => s.replace(/&(lt|gt|quot|amp|#39);/g, (x, k) => ({ lt: '<', gt: '>', quot: '"', amp: '&', '#39': "'" }[k]));
  const turnedUp = (sym, it) => !!(it && sym.upright && (it.r || it.m));
  function symbolMarkup(doc, sym, color, k, it) {
    let m = scaleStrokes(turnedUp(sym, it) ? upright(sym.markup, it.r || 0, it.m) : sym.markup, k || 1);
    if (color) m = SE.recolor(m, color);
    // The drawing's font for text in symbols, in each tag's style attribute only: a symbol's text may say
    // 'font-family:' too, and rewritten there it would take the end tags after it with it (checked markup has no '<'
    // or '>' in a value, nor '"' in one: a tag and its attributes are found as written). The value ends at its ';',
    // also one written by number (&#59; &#x3b;): the declarations after it stay.
    if (doc.symbolFont) {
      const ff = 'font-family:' + esc(SE.schemes.fontCss(doc.symbolFont).replace(/"/g, ''));
      m = m.replace(/<[A-Za-z][^<>]*>/g, tag => tag.replace(/([\w:.-]+)="([^"]*)"/g, (a, name, v) =>
        name === 'style' ? `style="${v.replace(/font-family:(?:[^;&"]|&(?!#0*59;|#[xX]0*3[bB];)(?:quot|apos|amp|lt|gt|#x?[0-9a-fA-F]+);)+/g, () => ff)}"` : a));
    }
    return m;
  }
  function defKey(doc, it) {
    const c = it.color ? col(doc, it.color) : '';
    return `${it.sym}|${c}|${doc.symbolFont || ''}|${f(strokeK(doc, it))}${turnedUp(doc.symbols[it.sym], it) ? `|${it.r || 0}${it.m ? 'm' : ''}` : ''}`;
  }
  function defId(key) {
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    return 'sd' + (h >>> 0).toString(36);
  }
  // A symbol is drawn once for every part of it (a <use> each in the editor, a copy each in an export). The editor's
  // own symbols are at most about 6 KB, so even a drawing of thousands of parts stays far below the budget. A drawing
  // file can bring a symbol of thousands of elements, or one long one, placed by thousands of parts: that would take
  // seconds at every redraw, and at every start from the backup. Past the budget, counted in the drawing's order, the
  // rest of the parts are drawn as the missing box (and left out of an export).
  const PART_BUDGET = 8e6;
  const WEIGHT = new WeakMap();
  function weight(sym) {
    let w = WEIGHT.get(sym);
    if (!w || w.m !== sym.markup) {
      const m = String(sym.markup || '');
      w = { m: sym.markup, n: m.length + 32 * (m.split('<').length - 1) };   // its text, and each element's own cost
      WEIGHT.set(sym, w);
    }
    return w.n;
  }
  // The ids of the parts past the budget, or null (all of them drawn)
  function overBudget(doc) {
    let total = 0, out = null;
    for (const it of doc.items) {
      const sym = it.t === 'part' && doc.symbols[it.sym];
      if (!sym) continue;
      total += weight(sym);
      if (total > PART_BUDGET) (out || (out = new Set())).add(it.id);
    }
    return out;
  }
  let heavy = null;          // overBudget() for the drawing being drawn (items() and defs() set it)

  // Editor: one <symbol> per symbol, colour and font in use.
  function defs(doc) {
    const seen = new Set();
    let s = '';
    heavy = overBudget(doc);
    for (const it of doc.items) {
      if (it.t !== 'part' || !doc.symbols[it.sym] || (heavy && heavy.has(it.id))) continue;
      const k = defKey(doc, it);
      if (seen.has(k)) continue;
      seen.add(k);
      s += `<symbol id="${defId(k)}" overflow="visible">${symbolMarkup(doc, doc.symbols[it.sym], it.color ? col(doc, it.color) : '', strokeK(doc, it), it)}</symbol>`;
    }
    return s;
  }

  // How far above a line of width w (mm) the baseline of a text over it goes, so that what hangs below the baseline
  // clears the line by 0.4 mm: an index (shifted 0.2 em down; its digits sit there) or a descender (g, p, µ) reach
  // 0.21 of the size below it in Edge's sans-serif (measured).
  const textAbove = (font, w) => w / 2 + 0.21 * font.size + 0.4;
  // The sides of a part's box its pins' wires leave from (left, right, above, below), as the part is turned and
  // mirrored; worked out once per symbol.
  const LEADS = new WeakMap();
  function pinSides(doc, it, sym) {
    let out = LEADS.get(sym);
    if (!out) { out = SE.model.pinOut(doc, { t: 'part', sym: it.sym, x: 0, y: 0, r: 0, m: false }); LEADS.set(sym, out); }
    const sides = new Set();
    for (const d of out) {
      if (!d) continue;
      const q = SE.xform(d, it.r || 0, it.m);
      sides.add(Math.abs(q[0]) >= Math.abs(q[1]) ? (q[0] < 0 ? 'left' : 'right') : (q[1] < 0 ? 'above' : 'below'));
    }
    return sides;
  }
  // Where a part's labels go. A part placed or inserted since labels found their side (it.lp 2): on the first side of
  // its box no pin leaves from; for a tall part right, left, below, above (a turned MOSFET, its pins left, right and
  // top, has them below), for a wide one above, below, right, left. One of a drawing made before (no lp) keeps its
  // labels where they were drawn: right of a tall part, above a wide one (a label dragged from there, it.lo, stays
  // where it was put). it.lo moves them (grid units).
  // An import says where: it.ls, the side the source has them on, or 'in', in the middle of the part (a block with its
  // name inside); it.vi, the value alone in the middle (a gain's), the name outside.
  const LABEL_SIDES = SE.model.LABEL_SIDES;
  function labelPlace(doc, it) {
    const sym = doc.symbols[it.sym];
    const b = sym ? SE.partBox(sym.box, it) : [-1, -1, 1, 1];
    const xb = [b[0] + it.x, b[1] + it.y, b[2] + it.x, b[3] + it.y];
    const tall = (xb[3] - xb[1]) >= (xb[2] - xb[0]);
    if (LABEL_SIDES.has(it.ls)) return { tall, xb, side: it.ls };
    if (!(it.lp >= 2)) return { tall, xb, side: tall ? 'right' : 'above' };
    const order = tall ? ['right', 'left', 'below', 'above'] : ['above', 'below', 'right', 'left'];
    const used = sym && sym.pins && sym.pins.length ? pinSides(doc, it, sym) : new Set();
    return { tall, xb, side: order.find(s => !used.has(s)) || order[0] };
  }
  // Words on lines at most w mm wide at a size: broken at spaces, not in braces.
  const TEXT_W = 0.56;                                                    // a letter's width, of its size (about)
  const wide = (t, size) => SE.text.plain(t).length * TEXT_W * size;
  function wrapped(t, w, size) {
    const out = [];
    let cur = '', d = 0;
    for (const x of t.split(' ')) {
      const joined = cur === '' ? x : cur + ' ' + x;
      if (cur !== '' && !d && wide(joined, size) > w) { out.push(cur); cur = x; } else cur = joined;
      d += (x.replace(/\\./g, '').match(/\{/g) || []).length - (x.replace(/\\./g, '').match(/\}/g) || []).length;
    }
    return out.concat(cur);
  }
  // A part's labels as blocks of lines, each with its first baseline (mm) and its anchor: one block, or two when the
  // name (it.ni) or the value (it.vi) stands in the part and the other beside it. A name may have several lines. What
  // is written in a block (sym.inner) is broken to fit in it, and smaller if it must be (unless the part has a text
  // size of its own).
  function labelBlocks(doc, it) {
    const lines = (t, italic, k) => t.split('\n').map(t => ({ t, italic, k }));
    const name = it.name && it.showName !== false ? lines(it.name, it.nameItalic !== false, 'name') : [];
    const value = it.value && it.showValue !== false ? lines(it.value, false, 'value') : [];
    if (!name.length && !value.length) return [];
    const { xb, side } = labelPlace(doc, it);
    const font = fontOf(doc, it);
    const lo = it.lo || [0, 0], sym = doc.symbols[it.sym];
    const lw = it.sw || doc.symbolLineWidth || SE.STYLE.stroke;           // the symbol's lines, out of its box by half
    const b = sym && sym.inner ? SE.partBox(sym.inner, it).map((v, i) => v + (i % 2 ? it.y : it.x)) : null;       // (the block, not its leads)
    const inside = lines => {
      if (!b) return at(lines, 'in', [0, 0], font);
      const w = (b[2] - b[0]) * G - 1, h = (b[3] - b[1]) * G - 0.6, max = font.size;
      for (let size = it.fs ? max : Math.min(max, Math.max(h, 1.5)); ; size -= Math.max(0.1, size * 0.02)) {
        const L = [].concat(...lines.map(l => wrapped(l.t, w, size).map(t => ({ t, italic: l.italic, k: l.k }))));
        if (it.fs || size <= 1.5 || (L.length * size * 1.25 <= h + 0.25 * size && L.every(l => wide(l.t, size) <= w))) return at(L, 'in', [0, 0], Object.assign({}, font, { size: Math.min(max, +size.toFixed(2)) }));
      }
    };
    const at = (lines, side, off, font) => {
      const lh = font.size * 1.25;
      let x, y, anchor = 'middle';
      if (side === 'right' || side === 'left') {
        x = (side === 'right' ? xb[2] + 0.5 : xb[0] - 0.5) * G; anchor = side === 'right' ? 'start' : 'end';
        y = ((xb[1] + xb[3]) / 2) * G - (lines.length * lh) / 2 + font.size * 0.85;
      } else if (side === 'above') {
        x = ((xb[0] + xb[2]) / 2) * G;
        y = xb[1] * G - textAbove(font, lw) - (lines.length - 1) * lh;     // the last line's indices clear the symbol
      } else if (side === 'in') {
        const q = b || xb;
        x = ((q[0] + q[2]) / 2) * G;
        y = ((q[1] + q[3]) / 2) * G - (lines.length * lh) / 2 + font.size * 0.98;
      } else {
        x = ((xb[0] + xb[2]) / 2) * G;
        y = xb[3] * G + lw / 2 + 0.5 + font.size * 0.72;                   // its capitals 0.5 mm under the symbol
      }
      return { lines, x: x + off[0] * G, y: y + off[1] * G, anchor, font };
    };
    if (side === 'in') { const k = inside(name.concat(value)); k.x += lo[0] * G; k.y += lo[1] * G; return [k]; }
    // (a label dragged away is the one beside the part: the other stays in it)
    const inn = (it.ni ? name : []).concat(it.vi ? value : []), out = (it.ni ? [] : name).concat(it.vi ? [] : value);
    return (out.length ? [at(out, side, lo, font)] : []).concat(inn.length ? [inside(inn)] : []);
  }
  function partLabels(doc, it, mode) {
    const ed = mode === 'editor';
    const fill = col(doc, it.labelColor, '@line');
    const extra = ed ? `${dataId(it)} data-part="label" class="lbl"` : '';
    return labelBlocks(doc, it).map(b => textBlock(doc, ed ? b.lines : b.lines.map(l => ({ t: l.t, italic: l.italic })), b.x, b.y, b.anchor, b.font, fill, extra)).join('');
  }
  function part(doc, it, mode) {
    const sym = !(heavy && heavy.has(it.id)) && doc.symbols[it.sym];
    if (!sym) return mode === 'editor' ? `<g${dataId(it)} class="it missing" transform="${SE.partTransform(it)}"><rect x="-2" y="-2" width="4" height="4" fill="none" stroke="#e01b24" stroke-width="0.3"/><text y="0.8" text-anchor="middle" style="font-size:2px;fill:#e01b24">?</text></g>` : '';
    const tr = SE.partTransform(it);
    let s;
    if (mode === 'editor') {
      const b = sym.box;
      s = `<g${dataId(it)} class="it part" transform="${tr}"><rect class="hit" x="${f(b[0] * G)}" y="${f(b[1] * G)}" width="${f((b[2] - b[0]) * G)}" height="${f((b[3] - b[1]) * G)}"/><use href="#${defId(defKey(doc, it))}"/></g>`;
    } else {
      s = `<g transform="${tr}">${symbolMarkup(doc, sym, it.color ? col(doc, it.color) : '', strokeK(doc, it), it)}</g>`;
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
    return `<g${dataId(it)} class="it wire"><path class="hit" d="${d}"/>${path}</g>`;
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
    // above: its indices clear the shaft (i_L)
    const w = it.w || doc.lineWidth || SE.STYLE.stroke;
    return { x: (mid[0] + lo[0]) * G, y: (mid[1] + lo[1]) * G + (side < 0 ? -textAbove(font, w) : 0.6 * G + font.size * 0.75), anchor: 'middle', font };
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
      const extra = mode === 'editor' ? `${dataId(it)} data-part="label" class="lbl"` : '';
      s += textBlock(doc, [{ t: it.label, italic: it.italic !== false }], lp.x, lp.y, lp.anchor, lp.font, c, extra);
    }
    if (mode !== 'editor') return s;
    return `<g${dataId(it)} class="it arrow"><path class="hit" d="M${f(a[0])},${f(a[1])} L${f(b[0])},${f(b[1])}"/>${s}</g>`;
  }
  function box(doc, it, mode) {
    const stroke = it.stroke === 'none' ? 'none' : col(doc, it.stroke, '@line');
    const fill = it.fill === 'none' || !it.fill ? 'none' : col(doc, it.fill);
    const w = it.sw || doc.lineWidth || SE.STYLE.stroke;
    // its outline (model.js: basic shapes), with these attributes; a pointed one's line joins are round, so that they
    // stay within half the line's width of its box
    const c = SE.model.corners(it);
    const outline = (attrs, rx) => it.form === 'ellipse' ? `<ellipse${attrs} cx="${f((it.x + it.w / 2) * G)}" cy="${f((it.y + it.h / 2) * G)}" rx="${f(it.w / 2 * G)}" ry="${f(it.h / 2 * G)}"`
      : c ? `<path${attrs} d="M${c.map(p => `${f(p[0] * G)},${f(p[1] * G)}`).join(' L')} Z"`
        : `<rect${attrs} x="${f(it.x * G)}" y="${f(it.y * G)}" width="${f(it.w * G)}" height="${f(it.h * G)}"${rx ? ` rx="${f(rx)}"` : ''}`;
    let s = `${outline('', it.rx)} style="fill:${fill};stroke:${stroke};stroke-width:${f(w)}${c ? ';stroke-linejoin:round' : ''}${dashOf(doc, it)}"/>`;
    if (it.text) {
      const font = fontOf(doc, it);
      const lines = String(it.text).split('\n').map(t => ({ t, italic: !!it.italic }));
      const lh = font.size * 1.25, mid = SE.model.boxMid(it);
      const y = mid[1] * G - (lines.length * lh) / 2 + font.size * 0.85;
      s += textBlock(doc, lines, mid[0] * G, y, 'middle', font, col(doc, it.color, '@line'));
    }
    if (mode !== 'editor') return s;
    return `<g${dataId(it)} class="it box">${outline(' class="hit"')}/>${s}</g>`;
  }
  // Logos (vector, any colour) and pictures (embedded as data URLs, so a drawing stays one file).
  const p6 = v => +(+v).toPrecision(6);
  const IMG_SRC = /^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i;
  function image(doc, it, mode) {
    const x = it.x * G, y = it.y * G, w = it.w * G, h = it.h * G;
    let s = '';
    const L = it.logo && SE.LOGOS && Object.prototype.hasOwnProperty.call(SE.LOGOS, it.logo) && SE.LOGOS[it.logo];
    if (L) {
      const c = col(doc, it.color, '#3263CD');
      s = `<g transform="translate(${f(x)},${f(y)}) scale(${p6(w / L.vb[2])},${p6(h / L.vb[3])})">` +
        L.paths.map(d => `<path d="${d}" style="fill:${c};stroke:none"/>`).join('') + '</g>';
    } else if (it.src && IMG_SRC.test(it.src)) {           // a picture the editor read (a data: URL), never a link
      s = `<image href="${esc(it.src)}" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" preserveAspectRatio="none"${it.opacity != null && it.opacity < 1 ? ` opacity="${f(it.opacity)}"` : ''}/>`;
    } else if (mode === 'editor') {
      s = `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" style="fill:none;stroke:#e01b24;stroke-width:0.3"/>`;
    }
    if (mode !== 'editor') return s;
    return `<g${dataId(it)} class="it image"><rect class="hit" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"/>${s}</g>`;
  }
  function text(doc, it, mode) {
    const font = fontOf(doc, it);
    const lines = String(it.text || '').split('\n').map(t => ({ t, italic: !!it.italic }));
    const extra = mode === 'editor' ? `${dataId(it)} class="it text"` : '';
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
    return `<g${dataId(it)} class="it shape" transform="${tr}"><rect class="hit" x="${f((b[0] - p) * G)}" y="${f((b[1] - p) * G)}" width="${f((b[2] - b[0] + 2 * p) * G)}" height="${f((b[3] - b[1] + 2 * p) * G)}"/>${m}</g>`;
  }

  const DRAW = { part, wire, arrow, box, text, image, shape };
  // Order: boxes (backgrounds) first, then wires, parts and drawings, arrows, text; junction dots over the wires.
  function items(doc, mode, only) {
    heavy = overBudget(doc);
    const M = SE.model, list = M.drawOrder(doc.items.filter(it => !only || only.has(it.id)));
    let s = '';
    let dotsDone = false;
    // The junction dots over the wires and under the rest. With a wire or something under the wires on a level of its
    // own, each dot right over the topmost wire it is on: what covers the wires covers it too.
    const own = list.some(it => it.z != null && (it.t === 'wire' || it.z <= M.LEVEL.wire));
    const over = new Map();
    if (own) {
      const wires = list.filter(it => it.t === 'wire');
      for (const j of dotList(doc, only)) {
        const w = wires.filter(w => w.pts.some((p, i) => SE.same(p, j.p) || (i && M.onSegment(j.p, w.pts[i - 1], p)))).pop();
        if (!over.has(w)) over.set(w, []);
        over.get(w).push(j);
      }
    }
    for (const it of list) {
      if (!dotsDone && M.levelOf(it) > M.LEVEL.wire) { s += dots(doc, own ? over.get(undefined) || [] : dotList(doc, only), mode); dotsDone = true; }
      const one = (DRAW[it.t] || (() => ''))(doc, it, mode);
      // a locked item cannot be clicked in the editor (its pins still take wires)
      s += mode === 'editor' && it.locked ? `<g class="locked">${one}</g>` : one;
      if (own && over.has(it)) s += dots(doc, over.get(it), mode);
    }
    if (!dotsDone) s += dots(doc, own ? over.get(undefined) || [] : dotList(doc, only), mode);
    return s;
  }
  const dotList = (doc, only) => SE.model.junctions(doc).filter(j => !only || (j.wire && only.has(j.wire.id)));
  function dots(doc, list, mode) {
    let s = '';
    for (const j of list) {
      // the dot grows with the wire: 0.40 mm at the sheet's 0.265 mm lines
      const w = (j.wire && j.wire.w) || doc.lineWidth || SE.STYLE.stroke;
      const r = Math.max(0.3, SE.STYLE.dot * w / SE.STYLE.stroke);
      s += `<circle${mode === 'editor' ? ' class="jdot"' : ''} cx="${f(j.p[0] * G)}" cy="${f(j.p[1] * G)}" r="${f(r)}" style="fill:${col(doc, j.wire && j.wire.color, '@line')};stroke:none"/>`;
    }
    return s;
  }

  SE.render = { scaleStrokes, symScale, strokeK, image, box, items, defs, defId, defKey, fontOf, partLabels, labelBlocks, labelPlace, arrowLabelPlace, textAbove, symbolMarkup, upText, head, textBlock };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
