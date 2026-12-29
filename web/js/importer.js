// Drawings from other programs: what the LTspice (import-ltspice.js) and PLECS (import-plecs.js) imports share.
// An import keeps the source's layout: each part goes where the source has it, drawn with the symbol sheet's symbol
// for it (or with one drawn here, in the sheet's style), and the wires go to the same terminals. What was joined in
// the source is joined in the drawing, and nothing else (finish() compares the two).
// Pure functions: no page access (Node runs them in the tests). Units: grid units, as everywhere.
(function (SE) {
  'use strict';
  const G = SE.G, f = SE.f, M = SE.model;

  // ------------------------------------------------------------ files
  // The text of a file: UTF-16 (LTspice writes some so, with or without a mark), UTF-8, else Windows-1252 (its µ).
  function decode(buffer) {
    const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const as = (enc, from) => new TextDecoder(enc).decode(from ? b.subarray(from) : b);
    if (b[0] === 0xff && b[1] === 0xfe) return as('utf-16le', 2);
    if (b[0] === 0xfe && b[1] === 0xff) return as('utf-16be', 2);
    let even = 0, odd = 0;
    const n = Math.min(b.length, 600);
    for (let i = 0; i < n; i++) if (!b[i]) { if (i % 2) odd++; else even++; }
    if (odd > n / 4 && !even) return as('utf-16le');
    if (even > n / 4 && !odd) return as('utf-16be');
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return as('windows-1252'); }
  }
  // What a text is: 'plecs' (a model), 'ltspice' (a schematic), 'asy' (an LTspice symbol) or null.
  function kindOf(text) {
    const s = String(text).slice(0, 4000);
    if (/^\s*(Plecs|Library)\s*\{/.test(s)) return 'plecs';
    if (/^\s*Version\s+[\d.]+\s*$/im.test(s)) {
      if (/^\s*SymbolType\s+\w+/im.test(s)) return 'asy';
      if (/^\s*SHEET\s+\d+\s+-?\d+\s+-?\d+/im.test(s)) return 'ltspice';
    }
    return null;
  }

  // ------------------------------------------------------------ texts
  const oneLine = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  // As typed: nothing in it is markup of the drawing's labels.
  const plain = s => String(s == null ? '' : s).replace(/[\\{}_^%$]/g, c => (c === '$' ? c : '\\' + c));
  // A part's or net's name as the sheet writes names: R1 is R_1; V_dc keeps its index; the rest as typed.
  function nameOf(s) {
    const lines = String(s == null ? '' : s).split('\n').map(oneLine).filter(Boolean);
    if (lines.length > 1) return lines.map(plain).join('\n');
    s = oneLine(s);
    const m = /^([A-Za-z]{1,3})(\d{1,3}[A-Za-z]?)$/.exec(s);
    if (m) return `${m[1]}_${m[2]}`;
    if (/^[A-Za-z]{1,3}_[A-Za-z0-9]+$/.test(s)) return s;
    return plain(s);
  }
  // Is it a symbol (R1, V_dc, Vout), which goes in italics, and not words?
  const isSymbol = s => /^[A-Za-z][\w+\-*']{0,11}$/.test(oneLine(s)) && !/^[a-z]{5,}$/i.test(oneLine(s));
  const PREFIX = { '-15': 'f', '-12': 'p', '-9': 'n', '-6': 'µ', '-3': 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' };
  // A number with its unit, 4.7e-6 and H: 4.7 µH.
  function eng(v, unit) {
    if (!Number.isFinite(v)) return null;
    if (v === 0) return `0 ${unit}`;
    let e = Math.floor(Math.log10(Math.abs(v)) / 3 + 1e-9) * 3;
    let n = +(v / Math.pow(10, e)).toPrecision(12);
    if (Math.abs(n) >= 1000) { n = +(n / 1000).toPrecision(12); e += 3; }
    if (!(e in PREFIX)) return `${+v.toPrecision(12)} ${unit}`;
    return `${n} ${PREFIX[e]}${unit}`.trim();
  }

  // ------------------------------------------------------------ symbols drawn here
  // A definition: { name, pins: [[x, y], …], draw: […], box? } in grid units, as the source draws the part unturned.
  // What draw holds:
  //   ['l', [x, y, x, y, …], { close, fill, dash, w }]   a line through points
  //   ['b', [x, y, c1x, c1y, c2x, c2y, x, y, …]]         a curve (cubic Béziers)
  //   ['c', x, y, rx, ry, { fill }]                      a circle or an ellipse
  //   ['+', x, y, k] ['-', x, y, k]                      a sign, k grid wide, upright however the part is turned
  //   ['t', x, y, text, { size, dir, turn }]             a text, upright too: centred on the point, or from it on the
  //                                                      way dir = [dx, dy] says (a pin's name, inwards)
  //   ['u', x, y, draw]                                  lines and curves about a point, kept upright: a wave in a source
  //   ['h', x, y, dx, dy]                                an arrowhead with its tip here, pointing along d
  // bake() draws it turned r quarter turns and mirrored m into a symbol of the drawing: turned, so that its texts and
  // signs stay upright (a part with r would turn them too).
  const LINE = 'fill:none;stroke:#000000;stroke-width:0.2646;stroke-linecap:round;stroke-linejoin:round';
  const SOLID = 'fill:#000000;fill-rule:evenodd;stroke:none';
  const TEXT_W = 0.56;                              // a letter's width, of its size (about)
  const widthOf = (s, size) => String(s).length * TEXT_W * (size || 2.1167) / G;         // in grid units
  // (def.inner: the block itself, without its leads, for what is written in its middle)
  // What stays upright is a group of its own, <g transform="translate(x,y)">, about its point: render.js (upright) turns
  // it back when the part is turned or mirrored in the drawing. The symbol says so: upright.
  // Inside such a group nothing is one again: flat, each piece at its place.
  const UP = (p, body) => `<g transform="translate(${f(p[0] * G)},${f(p[1] * G)})">${body}</g>`;
  const FLAT = (p, body) => body.replace(/<(text|path|ellipse)(?: transform="([^"]*)")?/g, (x, tag, t) => `<${tag} transform="translate(${f(p[0] * G)},${f(p[1] * G)})${t ? ' ' + t : ''}"`);
  function bake(def, r, m, flat) {
    const up = flat ? FLAT : UP;
    const t = (x, y) => SE.xform([x, y], r || 0, m);
    const mm = p => `${f(p[0] * G)},${f(p[1] * G)}`;
    let box = null, s = '';
    const grow = (p, a, b) => { box = SE.union(box, [p[0] - (a || 0), p[1] - (b == null ? a || 0 : b), p[0] + (a || 0), p[1] + (b == null ? a || 0 : b)]); };
    for (const q of def.draw || []) {
      if (q[0] === 'l') {
        const o = q[2] || {}, P = [];
        for (let i = 0; i + 1 < q[1].length; i += 2) P.push(t(q[1][i], q[1][i + 1]));
        P.forEach(p => grow(p));
        const st = o.fill ? SOLID : LINE.replace('0.2646', f(0.2646 * (o.w || 1))) + (o.dash ? ';stroke-dasharray:0.529167,0.529167' : '');
        s += `<path style="${st}" d="M ${P.map(mm).join(' L ')}${o.close || o.fill ? ' Z' : ''}"/>`;
      } else if (q[0] === 'b') {
        const c = q[1], P = [];
        for (let i = 0; i + 1 < c.length; i += 2) P.push(t(c[i], c[i + 1]));
        P.forEach((p, i) => { if (i % 3 === 0) grow(p); });
        for (let i = 0; i + 3 < P.length; i += 3) grow([0, 1].map(k => (P[i][k] + 3 * P[i + 1][k] + 3 * P[i + 2][k] + P[i + 3][k]) / 8));
        let d = `M ${mm(P[0])}`;
        for (let i = 1; i + 2 < P.length; i += 3) d += ` C ${mm(P[i])} ${mm(P[i + 1])} ${mm(P[i + 2])}`;
        s += `<path style="${LINE}" d="${d}"/>`;
      } else if (q[0] === 'c') {
        const p = t(q[1], q[2]), turned = (r || 0) % 2, rx = turned ? q[4] || q[3] : q[3], ry = turned ? q[3] : q[4] || q[3];
        grow(p, rx, ry);
        s += `<ellipse style="${q[5] && q[5].fill ? SOLID : LINE}" cx="${f(p[0] * G)}" cy="${f(p[1] * G)}" rx="${f(rx * G)}" ry="${f(ry * G)}"/>`;
      } else if (q[0] === 'u') {
        s += up(t(q[1], q[2]), bake({ pins: [], draw: q[3] }, 0, false, true).markup);
      } else if (q[0] === '+' || q[0] === '-') {
        const p = t(q[1], q[2]), k = (q[3] || 0.7) / 2;
        s += up(p, `<path style="${LINE}" d="M ${mm([-k, 0])} L ${mm([k, 0])}${q[0] === '+' ? ` M ${mm([0, -k])} L ${mm([0, k])}` : ''}"/>`);
      } else if (q[0] === 't') {
        const o = q[4] || {}, size = o.size || 2.1167, p = t(q[1], q[2]), d = o.dir ? t(o.dir[0], o.dir[1]) : [0, 0];
        const lines = String(q[3]).split('\n'), w = Math.max(...lines.map(l => widthOf(l, size))), h = size / G;
        const along = !!o.turn && Math.abs(d[1]) > Math.abs(d[0]), side = Math.abs(d[0]) > Math.abs(d[1]) ? (d[0] > 0 ? 'start' : 'end') : 'middle';
        if (o.grow && !along) grow([side === 'start' ? p[0] + w / 2 : side === 'end' ? p[0] - w / 2 : p[0], side !== 'middle' || !d[1] ? p[1] : p[1] + Math.sign(d[1]) * (lines.length * h * 0.62)], w / 2, lines.length * h * 0.6);
        s += up(p, SE.render.upText(along ? [lines.join(' ')] : lines, size, d, along));
      } else if (q[0] === 'h') {
        const p = t(q[1], q[2]), d = t(q[3], q[4]), L = 0.92 / G, W = 0.53 / G;
        const a = [p[0] - d[0] * L, p[1] - d[1] * L];
        s += `<path style="${SOLID}" d="M ${mm(p)} L ${mm([a[0] - d[1] * W, a[1] + d[0] * W])} L ${mm([a[0] + d[1] * W, a[1] - d[0] * W])} Z"/>`;
      }
    }
    const pins = def.pins.map(p => t(p[0], p[1]).map(f));
    pins.forEach(p => grow(p));
    if (def.box) { const b = SE.xbox(def.box, r || 0, m); grow([b[0], b[1]]); grow([b[2], b[3]]); }
    const out = { name: def.name || 'Imported part', group: 'Imported', markup: s, pins, box: (box || [-1, -1, 1, 1]).map(f), drawn: true };
    if (s.includes('<g ')) out.upright = true;
    if (def.inner) out.inner = SE.xbox(def.inner, r || 0, m).map(f);
    return out;
  }

  // Pieces the definitions use.
  // A lead from the pin into the body, with an arrowhead where it goes in (a signal's input)
  const lead = (x0, y0, x1, y1, arrow) => {
    const n = Math.hypot(x1 - x0, y1 - y0);
    if (n < 1e-6) return [];
    const out = [['l', [x0, y0, x1, y1]]];
    if (arrow) out.push(['h', x1, y1, (x1 - x0) / n, (y1 - y0) / n]);
    return out;
  };
  const rect = (x0, y0, x1, y1, o) => ['l', [x0, y0, x1, y0, x1, y1, x0, y1], Object.assign({ close: true }, o)];
  // One period of a sine, w wide and h high, about (x, y)
  const sine = (x, y, w, h) => ['b', [x - w / 2, y, x - w * 0.32, y - h * 1.1, x - w * 0.18, y - h * 1.1, x, y, x + w * 0.18, y + h * 1.1, x + w * 0.32, y + h * 1.1, x + w / 2, y]];
  // A winding from (x, y0) to (x, y1) with its bumps to the side d (1 right, -1 left)
  function winding(x, y0, y1, d, n) {
    n = n || Math.max(2, Math.round(Math.abs(y1 - y0) / 1.6));
    const c = [x, y0], h = (y1 - y0) / n, k = 0.55 * h, w = d * Math.min(0.8, Math.abs(h) * 0.55);
    for (let i = 0; i < n; i++) {
      const a = y0 + i * h, mid = a + h / 2, b = a + h;
      c.push(x + w * 0.55, a, x + w, mid - k / 2, x + w, mid, x + w, mid + k / 2, x + w * 0.55, b, x, b);
    }
    return ['b', c];
  }
  // A source: a circle (or a diamond) of radius 2 about (0, cy) with leads to y0 above and y1 below. kind: 'dc',
  // 'ac', 'pulse' (a voltage, + above) or 'up', 'down' (a current's arrow); wave: 'ac' beside a current's arrow.
  function source(kind, y0, cy, y1, o) {
    o = o || {};
    const R = 2, D = [];
    if (o.diamond) D.push(['l', [0, cy - R - 0.4, R + 0.4, cy, 0, cy + R + 0.4, -R - 0.4, cy], { close: true }]);
    else D.push(['c', 0, cy, R, R]);
    const e = o.diamond ? R + 0.4 : R;
    D.push(...lead(0, y0, 0, cy - e), ...lead(0, y1, 0, cy + e));
    if (kind === 'up' || kind === 'down') {
      const d = kind === 'up' ? -1 : 1;
      D.push(['l', [0, cy - d * 1.3, 0, cy + d * 1.1]], ['h', 0, cy + d * 1.4, 0, d]);
      if (o.wave) D.push(['u', 0, cy - d * 0.1, [sine(0, 0, 1.7, 0.5)]]);
    } else {
      D.push(['+', 0, cy - (o.diamond ? 1.05 : 1.2), 0.75], ['-', 0, cy + (o.diamond ? 1.05 : 1.2), 0.75]);
      if (kind === 'ac') D.push(['u', 0, cy, [sine(0, 0, 1.4, 0.5)]]);
      if (kind === 'pulse') D.push(['u', 0, cy, [['l', [-0.7, 0.4, -0.35, 0.4, -0.35, -0.4, 0.35, -0.4, 0.35, 0.4, 0.7, 0.4]]]]);
    }
    return D;
  }
  // A block: a rectangle b = [x0, y0, x1, y1] with leads from its pins. pins: { p, name, arrow, bubble, dot } or
  // null (none is drawn); a pin's side is the edge it is outside of (or nearest to). text: in its middle.
  function block(name, b, pins, text, o) {
    o = o || {};
    const D = [rect(b[0], b[1], b[2], b[3], o.frame)], P = [];
    const top = pins.filter(q => q && side(b, q.p)[1]), pitch = minPitch(top.map(q => q.p[0]));
    for (const q of pins) {
      if (!q) continue;
      const [x, y] = q.p, d = side(b, q.p);            // the way out of the block
      P.push([x, y]);
      let ex = d[0] < 0 ? b[0] : d[0] > 0 ? b[2] : x, ey = d[1] < 0 ? b[1] : d[1] > 0 ? b[3] : y;
      const nx = ex - d[0] * 0.35, ny = ey - d[1] * 0.35;
      if (q.bubble && Math.hypot(x - ex, y - ey) > 0.8) { D.push(['c', ex + d[0] * 0.35, ey + d[1] * 0.35, 0.35, 0.35]); ex += d[0] * 0.7; ey += d[1] * 0.7; }
      // (one beside a corner goes on to the edge around it)
      if (d[0] && (y < b[1] || y > b[3])) D.push(['l', [x, y, ex - d[0] * 0.6, y, ex - d[0] * 0.6, y < b[1] ? b[1] : b[3]]]);
      else if (d[1] && (x < b[0] || x > b[2])) D.push(['l', [x, y, x, ey - d[1] * 0.6, x < b[0] ? b[0] : b[2], ey - d[1] * 0.6]]);
      else D.push(...lead(x, y, ex, ey, q.arrow));
      if (q.dot) D.push(['c', nx, ny, 0.18, 0.18, { fill: true }]);
      if (q.name) D.push(['t', nx, ny, q.name, { size: o.pinSize || 1.7, dir: [-d[0], -d[1]], turn: !!d[1] && widthOf(q.name, o.pinSize || 1.7) > pitch - 0.4 }]);
    }
    if (text) D.push(['t', (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, text, { size: fitSize(text, b[2] - b[0] - 0.6, b[3] - b[1] - 0.6, o.size || 2.8222) }]);
    return { name, pins: P, draw: D.concat(o.draw || []), box: b };
  }
  // The way from a rectangle to a point outside it (on an edge: that edge's way)
  function side(b, p) {
    const d = [[-1, 0, b[0] - p[0]], [1, 0, p[0] - b[2]], [0, -1, b[1] - p[1]], [0, 1, p[1] - b[3]]];
    d.sort((u, v) => v[2] - u[2]);
    return [d[0][0], d[0][1]];
  }
  const minPitch = a => { a = a.slice().sort((x, y) => x - y); let m = Infinity; for (let i = 1; i < a.length; i++) if (a[i] - a[i - 1] > 1e-6) m = Math.min(m, a[i] - a[i - 1]); return m; };
  // The size (mm) at which a text fits a place w by h grid units: size, or smaller down to 1.4 mm
  function fitSize(text, w, h, size) {
    const l = String(text).split('\n'), n = Math.max(...l.map(s => s.length), 1);
    return Math.max(1.4, Math.min(size, w * G / (n * TEXT_W), h * G / (l.length * 1.2)));
  }

  // ------------------------------------------------------------ wires
  // The wires of one net: segments [[x, y], [x, y]] from the source and the pins they go to, as the wires a person
  // would draw. A wire runs through a junction straight on and the others end on it; it turns where only it turns; it
  // ends at a pin, unless it runs past one. Ends that lead nowhere go (prune), but not those the source has (keep).
  // Is point p on segment ab, its ends included, whichever way it runs?
  function onSeg(p, a, b) {
    const x = b[0] - a[0], y = b[1] - a[1], u = p[0] - a[0], v = p[1] - a[1], n = x * x + y * y, d = u * x + v * y;
    return Math.abs(u * y - v * x) <= 1e-6 * (1 + Math.sqrt(n)) && d >= -1e-6 && d <= n + 1e-6;
  }
  const isAxis = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6;
  function lay(segs, pins, o) {
    o = o || {};
    const at = new Map(), pinAt = new Set(pins.map(SE.key)), keep = new Set((o.keep || []).map(SE.key));
    const node = p => { const k = SE.key(p); if (!at.has(k)) at.set(k, { k, p: [f(p[0]), f(p[1])], to: new Map() }); return at.get(k); };
    segs = segs.filter(s => !SE.same(s[0], s[1]));
    const cuts = new Map();
    for (const p of [].concat(...segs, pins)) cuts.set(SE.key(p), p);
    const P = [...cuts.values()];
    for (const [a, b] of segs) {
      const on = P.filter(p => onSeg(p, a, b));
      const d = q => Math.hypot(q[0] - a[0], q[1] - a[1]);
      on.sort((p, q) => d(p) - d(q));
      for (let i = 1; i < on.length; i++) {
        const u = node(on[i - 1]), v = node(on[i]);
        if (u === v) continue;
        u.to.set(v.k, v); v.to.set(u.k, u);
      }
    }
    if (o.prune) {
      const ends = [...at.values()];
      while (ends.length) {
        const u = ends.pop();
        if (u.to.size !== 1 || pinAt.has(u.k) || keep.has(u.k)) continue;
        const v = [...u.to.values()][0];
        u.to.clear(); v.to.delete(u.k); ends.push(v);
      }
    }
    // at each point: which way goes on into which
    const straight = (a, u, b) => isAxis(a.p, u.p) && isAxis(u.p, b.p) && Math.abs((u.p[0] - a.p[0]) * (b.p[1] - u.p[1]) - (u.p[1] - a.p[1]) * (b.p[0] - u.p[0])) < 1e-6;
    const next = new Map();                          // 'u|a' → b: a wire that comes to u from a goes on to b
    const pair = (u, a, b) => { next.set(u.k + '|' + a.k, b); next.set(u.k + '|' + b.k, a); };
    for (const u of at.values()) {
      const n = [...u.to.values()];
      if (n.length < 2) continue;
      if (n.length === 2) { if (straight(n[0], u, n[1]) || !pinAt.has(u.k)) pair(u, n[0], n[1]); continue; }
      const pairs = [];
      for (let i = 0; i < n.length; i++) for (let j = 0; j < i; j++) if (straight(n[i], u, n[j])) pairs.push([n[j], n[i]]);
      pairs.sort((p, q) => (Math.abs(q[0].p[0] - q[1].p[0]) > 1e-6 ? 1 : 0) - (Math.abs(p[0].p[0] - p[1].p[0]) > 1e-6 ? 1 : 0));
      if (pairs.length) pair(u, pairs[0][0], pairs[0][1]);
    }
    const used = new Set(), out = [];
    const walk = (u, v) => {
      const pts = [u.p];
      let a = u, b = v;
      for (;;) {
        used.add(a.k + '|' + b.k); used.add(b.k + '|' + a.k);
        const c = next.get(b.k + '|' + a.k);
        if (!c || used.has(b.k + '|' + c.k)) { pts.push(b.p); break; }
        if (!straight(a, b, c)) pts.push(b.p);
        a = b; b = c;
      }
      out.push(pts);
    };
    for (const u of at.values()) for (const v of u.to.values()) if (!used.has(u.k + '|' + v.k) && !next.has(u.k + '|' + v.k)) walk(u, v);
    for (const u of at.values()) for (const v of u.to.values()) if (!used.has(u.k + '|' + v.k)) walk(u, v);          // closed loops
    return out;
  }

  // ------------------------------------------------------------ a drawing from the source's parts
  // builder(opts): opts.lib the library's symbols by id (SE.symlib.build's byId), opts.base an empty drawing with the
  // user's defaults. part() places a part and gives its pins; seg() a piece of wire of a net; finish() lays the wires
  // and checks the drawing's nets against the source's.
  function builder(opts) {
    opts = opts || {};
    const doc = opts.base ? SE.clone(opts.base) : M.newDoc(), lib = opts.lib || {};
    doc.items = []; doc.symbols = {};
    const items = [], nets = new Map(), pinNets = [];
    const netOf = n => { if (!nets.has(n)) nets.set(n, { segs: [], pins: [], keep: [], style: null }); return nets.get(n); };
    const B = {
      doc, items,
      // A symbol drawn here, turned r and mirrored m: its id in the drawing
      own(def, r, m) {
        const s = bake(def, r, m), id = 'im:' + SE.hash(s.name + s.markup + JSON.stringify(s.inner ? [s.pins, s.inner] : s.pins));
        if (!doc.symbols[id]) doc.symbols[id] = s;
        return id;
      },
      // A symbol of the library: its id if it has pins where they are expected, else null. The order of its pins is
      // given by order: order[k] is the index of the pin at want[k].
      libSym(id, want) {
        const s = lib[id];
        if (!s || !Array.isArray(s.pins)) return null;
        const order = want.map(p => s.pins.findIndex(q => SE.same(p, q)));
        if (order.includes(-1)) return null;
        if (!doc.symbols[id]) doc.symbols[id] = { name: s.name, group: s.group, markup: s.markup, pins: s.pins, box: s.box, sha: s.sha || opts.sha || '' };
        return { id, order };
      },
      // A symbol of the library with its leads drawn on to the source's own terminals: K = { lib, at, r, m, to, pins }
      // (its place in the source's symbol, its pins there and the terminals), in a symbol of the drawing.
      longSym(K) {
        const s = lib[K.lib];
        if (!s) return null;
        const D = { draw: K.pins.map((p, k) => { const q = SE.xform(K.to[k], K.r || 0, K.m), e = [q[0] + K.at[0], q[1] + K.at[1]]; return ['l', p[0] === e[0] || p[1] === e[1] ? [...p, ...e] : [...p, p[0], e[1], ...e]]; }), pins: K.pins };
        const b = SE.partBox(s.box, { r: K.r || 0, m: K.m });
        D.box = [b[0] + K.at[0], b[1] + K.at[1], b[2] + K.at[0], b[3] + K.at[1]];
        const o = bake(D, 0, false);
        o.name = s.name; o.markup = `<g transform="${SE.partTransform({ x: K.at[0], y: K.at[1], r: K.r, m: K.m })}">${s.markup}</g>` + o.markup;
        delete o.upright;                                                      // (the library's symbol in it turns as it does elsewhere)
        const id = 'im:' + SE.hash(o.markup + JSON.stringify(o.pins));
        doc.symbols[id] = o;
        return id;
      },
      // Place a part. o: { sym, x, y, r, m, name, value, … }; netIds[k]: the net of its k-th pin (null: open).
      part(o, netIds) {
        const it = Object.assign({ t: 'part', id: SE.uid('p'), r: 0, m: false, name: '', value: '', lp: 2 }, o);
        it.x = f(it.x); it.y = f(it.y); it.r = ((it.r % 4) + 4) % 4; it.m = !!it.m;
        items.push(it);
        const P = M.pinsOf(doc, it);
        P.forEach((p, k) => {
          // (two terminals at one place, a choice the source has: one net)
          const here = P.map((q, i) => (SE.same(p, q) ? i : -1)).filter(i => i >= 0), has = i => netIds && netIds[i] != null;
          const n = has(k) ? netIds[k] : here.some(has) ? netIds[here.find(has)] : null;
          // (an open pin is a net of its own: nothing may touch it)
          pinNets.push(['p:' + it.id + ':' + k, n == null ? 'nc:' + it.id + ':' + here[0] : n]);
          if (n != null) netOf(n).pins.push(p);
        });
        return { it, pins: P };
      },
      seg(a, b, net) { netOf(net).segs.push([a.map(f), b.map(f)]); },
      keep(p, net) { netOf(net).keep.push(p); },
      style(net, st) { netOf(net).style = st; },
      netOf,
      item(o) { const it = Object.assign({ id: SE.uid(o.t[0]) }, o); items.push(it); return it; },
      finish(o) {
        o = o || {};
        const wires = [], wireNets = [];
        for (const [n, N] of nets) {
          for (const pts of lay(N.segs, N.pins, { prune: o.prune, keep: N.keep })) {
            const w = Object.assign({ t: 'wire', id: SE.uid('w'), pts }, N.style || {});
            wires.push(w); wireNets.push(['w:' + w.id, n]);
          }
        }
        doc.items = wires.concat(items);
        const nets2 = compare(doc, wireNets.concat(pinNets));
        place(doc);
        return { doc, joined: nets2.joined, split: nets2.split, list: wireNets.concat(pinNets) };
      },
    };
    return B;
  }
  // The nets of the drawing against the source's: joined, pairs of nets that touch in the drawing and did not in the
  // source; split, nets of the source in more than one piece.
  function compare(doc, list) {
    const net = M.netsOf(doc), byRoot = new Map(), byNet = new Map();
    for (const [k, n] of list) {
      const r = net(k);
      if (!byRoot.has(r)) byRoot.set(r, new Set());
      byRoot.get(r).add(n);
      if (!byNet.has(n)) byNet.set(n, new Set());
      byNet.get(n).add(r);
    }
    return { joined: [...byRoot.values()].filter(s => s.size > 1).map(s => [...s]), split: [...byNet].filter(([, s]) => s.size > 1).map(([n]) => n) };
  }
  // The box of a drawing's items with its texts (their widths about), in grid units.
  function extent(doc) {
    let b = null;
    for (const it of doc.items) {
      let q = M.bounds(doc, it);
      const size = (it.fs || doc.font.size) / G;
      if (it.t === 'text') {
        const l = String(it.text || '').split('\n'), w = Math.max(...l.map(s => s.length)) * TEXT_W * size;
        const x = it.anchor === 'middle' ? it.x - w / 2 : it.anchor === 'end' ? it.x - w : it.x;
        q = [x, it.y - size, x + w, it.y + (l.length - 1) * 1.25 * size + 0.3 * size];
      } else if (it.t === 'part' && q && !it.inside) {
        const L = SE.render.labelBlocks(doc, it);
        for (const k of L) {
          const w = Math.max(...k.lines.map(l => SE.text.plain(l.t).length)) * TEXT_W * size, x = k.x / G, y = k.y / G;
          const x0 = k.anchor === 'middle' ? x - w / 2 : k.anchor === 'end' ? x - w : x;
          q = SE.union(q, [x0, y - size, x0 + w, y + (k.lines.length - 1) * 1.25 * size + 0.3 * size]);
        }
      }
      if (q) b = SE.union(b, q);
    }
    return b;
  }
  // The drawing goes to the middle of its page, on the grid; one larger than the page gets a page that fits it.
  function place(doc) {
    const b = extent(doc);
    if (!b) return;
    if (!b.every(v => Math.abs(v) < 1e6)) throw new Error('the places of its parts are out of range');
    const w = (b[2] - b[0]) * G, h = (b[3] - b[1]) * G;
    const wraps = (SE.schemes.PAGES.find(q => q.id === doc.page.size) || {}).h === null;                    // (a figure's width: as high as the drawing)
    let pg = M.pageRect(doc, [0, 0, w, h]);
    if (wraps) { if (w > pg[2] - 6) doc.page.size = 'fit'; } else if (doc.page.size !== 'fit' && (w > pg[2] - 6 || h > pg[3] - 6)) {
      const o = doc.page.orient === 'portrait' ? 'landscape' : 'portrait';
      const turned = M.pageRect(Object.assign({}, doc, { page: Object.assign({}, doc.page, { orient: o }) }), [0, 0, w, h]);
      if (w <= turned[2] - 6 && h <= turned[3] - 6) { doc.page.orient = o; pg = turned; } else doc.page.size = 'fit';
    }
    const d = doc.page.size === 'fit' ? [10 - b[0], 10 - b[1]] : [(pg[2] / G - b[2] - b[0]) / 2, (pg[3] / G - b[3] - b[1]) / 2];
    d[0] = Math.round(d[0]); d[1] = Math.round(d[1]);
    for (const it of doc.items) M.translate(it, d);
    // (the texts of a net's label and the like stay with what they name: everything moved by the same step)
    for (const it of doc.items) if (it.t === 'wire') it.pts = it.pts.map(p => [f(p[0]), f(p[1])]); else if ('x' in it) { it.x = f(it.x); it.y = f(it.y); }
  }

  SE.importer = {
    decode, kindOf, builder, bake, lay, compare, extent, onSeg,
    txt: { plain, nameOf, isSymbol, oneLine, eng },
    draw: { lead, rect, sine, winding, source, block, side, fitSize, widthOf },
  };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
