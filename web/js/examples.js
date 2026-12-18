// The worked examples of the upstream symbol sheet (DC/DC converters, B6 bridges, rectifiers, 3-level, double
// pulse test) as editable drawings: each symbol placed in the sheet becomes a part, each line a wire, each label a
// text. Built from the active sheet, so a library update brings the examples' updates too.
(function (SE) {
  'use strict';
  const L = SE.symlib, G = L.G;
  const XLINK = 'http://www.w3.org/1999/xlink';

  // Where each example is in the sheet (mm, as of upstream 17ee41a): the caption it belongs to, where that caption
  // was, and the box around the circuit. If upstream moves a caption, its box moves with it.
  const TABLE = [
    ['llc', 'LLC converter', 'LLC Converter', [396.069, 84.371], [391, 86, 499, 117.5]],
    ['llc-ct', 'LLC converter, centre-tapped rectifier', 'LLC Converter', [396.069, 84.371], [391, 118.5, 499, 148.5]],
    ['psfb', 'Phase-shifted full bridge', 'Phase shifted full bridge', [396.069, 156.883], [391, 158, 507, 190]],
    ['psfb-ct', 'Phase-shifted full bridge, centre-tapped rectifier', 'Phase shifted full bridge', [396.069, 156.883], [391, 192, 507, 225]],
    ['dab', 'Dual active bridge', 'Dual Active Bridge', [523.346, 85.99], [518, 87.5, 623, 117.5]],
    ['boost', 'Boost converter', 'Boost-Converter', [523.069, 125.382], [518, 126, 559, 144]],
    ['buck', 'Buck converter', 'Buck-Converter', [568.048, 123.554], [563, 123.6, 604, 144]],
    ['buck-boost', 'Buck-boost converter', 'Buck-Boost-Converter', [523.069, 149.219], [518, 150, 559, 170]],
    ['flyback', 'Flyback converter', 'Flyback-Converter', [523.242, 183.87], [518, 183.9, 581, 216]],
    ['b6-diode', 'B6 diode rectifier', 'Input topologies', [404.006, 244.195], [393, 248, 421.2, 280]],
    ['b6-thyristor', 'B6 thyristor rectifier', 'Input topologies', [404.006, 244.195], [421.2, 248, 447.9, 280]],
    ['b6-half', 'B6 half-controlled rectifier', 'Input topologies', [404.006, 244.195], [447.9, 248, 476, 280]],
    ['b6-active', 'B6 active rectifier (IGBT)', 'Input topologies', [404.006, 244.195], [390, 280.5, 447, 312]],
    ['b6-inv-igbt', 'B6 inverter (IGBT)', 'Output topologies', [485.528, 244.195], [479, 248, 537, 280]],
    ['b6-inv-mosfet', 'B6 inverter (MOSFET)', 'Output topologies', [485.528, 244.195], [479, 280.5, 537, 312]],
    ['b2', 'B2 diode bridge', 'Diode Rectifiers', [539.468, 239.226], [539, 245, 561.5, 278]],
    ['b2-diamond', 'B2 diode bridge, diamond (diodes at 45°, kept as drawn)', 'Diode Rectifiers', [539.468, 239.226], [561.5, 245, 595, 278]],
    ['npc', '3-level NPC (neutral point clamped)', 'Three Level NPC', [425.787, 335.702], [389, 339.5, 479, 397]],
    ['tnpc', '3-level T-type NPC', 'Three Level TNPC', [507.479, 338.348], [484, 342, 566, 387]],
    ['dpt', 'Double pulse test (clamped inductive switching)', 'Clamped inductive switching', [390.896, 410.442], [389, 414.5, 425, 445]],
  ];

  const local = n => (n.localName || n.nodeName || '').replace(/^.*:/, '');
  const kids = el => Array.from(el.children || []);
  function styleOf(el, k) {
    const st = el.getAttribute('style') || '';
    const m = st.match(new RegExp('(?:^|;)\\s*' + k + '\\s*:\\s*([^;]+)'));
    return m ? m[1].trim() : el.getAttribute(k);
  }
  const textOf = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const scaleOf = m => Math.hypot(m[0], m[1]);

  // ------------------------------------------------------------ what the sheet draws, in sheet mm
  // The library symbol a copied group stands for. Inkscape keeps the symbol's id and adds -1, -2 … to copies
  // (g4046-2-1-1 is a copy of g4046); older copies carry another id, so the drawing itself is compared too: the
  // same corners and line ends, wherever the copy's own coordinates put them. Returns { s, t } (t: the shift from
  // the symbol's coordinates to the copy's) or null; an edited copy stays lines.
  const ptsOf = g => g.segs.flatMap(sg => sg.pts);
  const keyOf = (p, o) => Math.round((p[0] - o[0]) * 20) + ',' + Math.round((p[1] - o[1]) * 20);
  function shapes(doc, lib) {
    const list = [];
    for (const s of lib.symbols) {
      const el = s.origin && doc.getElementById(s.id);
      const g = el && L.geometry(el);
      if (g) list.push({ s, g, bbox: g.bbox, sig: new Set(ptsOf(g).map(p => keyOf(p, g.bbox))), blobs: blobsOf(g) });
    }
    return list;
  }
  // The circles and dots of a drawing (a winding's polarity dot, a junction dot, a terminal), drawn as circles or as
  // small closed curves: [{ c, r, filled }].
  function blobsOf(g) {
    const out = g.circles.map(c => ({ c: c.c, r: c.r, filled: !!c.filled }));
    for (const sp of g.segs) {
      if (!sp.kinds || !sp.closed || !sp.kinds.includes('C')) continue;
      const xs = sp.pts.map(p => p[0]), ys = sp.pts.map(p => p[1]);
      const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      if (w > 2 || h > 2) continue;
      out.push({ c: [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2], r: (w + h) / 4, filled: !!sp.filled });
    }
    return out;
  }
  // The 8 ways a copy can be turned or mirrored inside its group, as [a, b, c, d] of a transform: Inkscape sometimes
  // writes a turn into the copy's coordinates instead of its transform (the centre-tapped rectifiers' lower diode).
  const TURNS = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0], [-1, 0, 0, 1], [0, 1, 1, 0], [1, 0, 0, -1], [0, -1, -1, 0]];
  const back = T => [T[0], T[2], T[1], T[3], 0, 0];            // the turn undone (its transpose)
  // A drawing's geometry with every point taken through m.
  function mapGeo(g, m) {
    const segs = g.segs.map(sp => Object.assign({}, sp, { pts: sp.pts.map(p => L.ap(m, p)) }));
    const rec = new Map(g.segs.map((sp, i) => [sp, segs[i]]));
    const pts = g.pts.map(p => L.ap(m, p)), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return {
      pts, segs, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      ends: g.ends.map(e => Object.assign({}, e, { p: L.ap(m, e.p), q: L.ap(m, e.q), other: L.ap(m, e.other), rec: rec.get(e.rec) || e.rec })),
      circles: g.circles.map(c => Object.assign({}, c, { c: L.ap(m, c.c) })),
    };
  }
  // The symbol a group is a copy of, as drawn or else turned back first; hit.turn: that turn ([a, b, c, d, 0, 0]),
  // with hit.t and hit.extra in the turned-back frame.
  function symbolFor(el, lib, shapeList, geo) {
    const g0 = geo === undefined ? L.geometry(el) : geo;
    if (!g0) return null;
    for (const T of TURNS) {
      const hit = copyOf(el, T === TURNS[0] ? g0 : mapGeo(g0, back(T)), shapeList);
      if (hit) { if (T !== TURNS[0]) hit.turn = [T[0], T[1], T[2], T[3], 0, 0]; return hit; }
    }
    return null;
  }
  function copyOf(el, g, shapeList) {
    const id = el.getAttribute('id') || '';
    const w = g.bbox[2] - g.bbox[0], h = g.bbox[3] - g.bbox[1];
    if (w > 40 || h > 40) return null;                       // a whole circuit, not one symbol
    const pts = ptsOf(g);
    const cands = new Map();
    for (const c of shapeList) {
      const cw = c.bbox[2] - c.bbox[0], ch = c.bbox[3] - c.bbox[1];
      // a copy may have a lead shortened or lengthened by a grid step or two: align it at each corner
      if (Math.abs(cw - w) > 2.7 || Math.abs(ch - h) > 2.7) continue;
      for (const [ax, ay] of [[0, 1], [2, 1], [0, 3], [2, 3]]) {
        const d = [g.bbox[ax] - c.bbox[ax], g.bbox[ay] - c.bbox[ay]];
        const o = [c.bbox[0] + d[0], c.bbox[1] + d[1]];
        const sig = new Set(pts.map(p => keyOf(p, o)));
        let both = 0;
        for (const k of sig) if (c.sig.has(k)) both++;
        let j = both / (sig.size + c.sig.size - both);
        if (id.split('-')[0] === c.s.id) j += 0.05;          // its own name breaks a tie
        if (j >= 0.8 && j > ((cands.get(c) || {}).j || 0)) cands.set(c, { j, d });
      }
    }
    if (!cands.size) return null;
    // Points alone do not tell a line through a circle from two leads to it: of the close ones, the symbol whose
    // straight lines are the copy's wins.
    const mine = straightOf(g, [0, 0], false);
    let best = null, top = -Infinity;
    for (const [c, { j, d }] of cands) {
      const theirs = straightOf(c.g, d, false);
      const sc = j - 0.02 * (lengthOf(minus(mine, theirs)) + lengthOf(minus(theirs, mine)));
      if (sc > top) { top = sc; best = { s: c.s, t: d, theirs, c }; }
    }
    // Lines the copy draws beyond its symbol: a lead drawn longer, or bent on to the next part, grows out of a pin
    // and becomes wire. Anything else drawn differently means it is no copy of this symbol.
    const extra = minus(straightOf(g, [0, 0], true), best.theirs);
    const s = best.s, o = s.origin || [0, 0];
    const reach = s.pins.map(p => [o[0] + p[0] * G + best.t[0], o[1] + p[1] * G + best.t[1]]);
    const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.06;
    const kept = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const e of extra) {
        if (kept.includes(e) || !e.some(p => reach.some(q => near(p, q)))) continue;
        kept.push(e); reach.push(e[0], e[1]); grew = true;
      }
    }
    if (lengthOf(extra.filter(e => !kept.includes(e))) > 0.5) return null;
    best.extra = kept;
    // What else the copy draws differently matters too: a dot elsewhere (a winding's polarity), a lead it lacks (drawn
    // short of the symbol's pin, which would reach what the copy does not). Such a copy is kept as drawn (variantOf).
    const at = b => ({ c: [b.c[0] + best.t[0], b.c[1] + best.t[1]], r: b.r, filled: b.filled });
    const mineB = blobsOf(g), theirB = best.c.blobs.map(at);
    const alike = (a, b) => Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) < 0.15 && Math.abs(a.r - b.r) < 0.1 && a.filled === b.filled;
    const dots = mineB.some(a => !theirB.some(b => alike(a, b))) || theirB.some(b => !mineB.some(a => alike(a, b)));
    if (dots || minus(best.theirs, mine).length) best.drawn = true;
    return best;
  }

  // A copy drawn differently from its symbol, as a symbol of its own: the copy's drawing (markers as paths, in the
  // symbol's frame, so it goes where the symbol would), the symbol's name and group, and the symbol's pins, each one
  // moved to where the copy's lead ends (a lead drawn a step or two shorter or longer) or left out when the copy draws
  // no lead there. Its id: the symbol's, and a hash of what it draws (g7138~1x2y3z), the same in every build.
  function variantOf(el, hit, doc, symEls) {
    const s = hit.s, o = s.origin, t = hit.t;
    const c = el.cloneNode(true);
    L.inlineUses(c, symEls, doc);
    L.expandMarkers(c, doc);
    const g = hit.turn ? mapGeo(L.geometry(c), back(hit.turn)) : L.geometry(c);
    const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.06;
    const ends = g.ends.filter(e => e.straight).map(e => e.p);
    const pins = [];
    for (const p of s.pins) {
      const P = [o[0] + p[0] * G + t[0], o[1] + p[1] * G + t[1]];
      if (ends.some(e => near(e, P))) { pins.push(p.slice()); continue; }
      const lead = hit.c.g.ends.find(e => e.straight && near([e.p[0] + t[0], e.p[1] + t[1]], P));
      if (!lead) { pins.push(p.slice()); continue; }            // not a lead's end (a terminal circle, a side): kept
      const len = Math.hypot(lead.p[0] - lead.q[0], lead.p[1] - lead.q[1]), u = [(lead.p[0] - lead.q[0]) / len, (lead.p[1] - lead.q[1]) / len];
      let end = null, bd = 3 * G + 0.06;
      for (const e of ends) {
        const v = [e[0] - P[0], e[1] - P[1]];
        if (Math.abs(v[0] * u[1] - v[1] * u[0]) > 0.06) continue;             // not on the lead's line
        const dd = Math.abs(v[0] * u[0] + v[1] * u[1]);
        if (dd < bd) { bd = dd; end = e; }
      }
      if (!end) continue;
      pins.push([(end[0] - t[0] - o[0]) / G, (end[1] - t[1] - o[1]) / G].map(v => Math.abs(v - Math.round(v)) < 0.02 ? Math.round(v) : +v.toFixed(4)));
    }
    const body = Array.from(c.children).map(L.serialize).join('');
    const turn = hit.turn ? ` matrix(${back(hit.turn).join(',')})` : '';
    const markup = `<g transform="translate(${+(-(o[0] + t[0])).toFixed(5)},${+(-(o[1] + t[1])).toFixed(5)})${turn}">${body}</g>`;
    const box = [g.bbox[0] - t[0] - o[0], g.bbox[1] - t[1] - o[1], g.bbox[2] - t[0] - o[0], g.bbox[3] - t[1] - o[1]].map(v => +(v / G).toFixed(3));
    // the id from what it draws (to 0.05 mm) and says, not from its markup: copies that differ only in Inkscape's
    // rounding (1.2e-5 for 4e-6) are one symbol
    const what = [...new Set(ptsOf(g).map(p => keyOf(p, [o[0] + t[0], o[1] + t[1]])))].sort().join(' ') + '|' + (c.textContent || '').replace(/\s+/g, ' ').trim();
    return { id: s.id + '~' + SE.hash(what + '|' + JSON.stringify(pins)), name: s.name, group: s.group, origin: o, markup, pins, box, base: s.id, drawn: true };
  }

  // The straight lines of a drawing, shifted by d: [[a, b], …]; open: only the open, unfilled ones (lines a wire
  // could continue).
  function straightOf(g, d, open) {
    const out = [];
    for (const sp of g.segs) {
      if (!sp.kinds || (open && (sp.closed || sp.filled))) continue;
      for (let i = 1; i < sp.pts.length; i++) {
        if (sp.kinds[i - 1] !== 'L') continue;
        out.push([[sp.pts[i - 1][0] + d[0], sp.pts[i - 1][1] + d[1]], [sp.pts[i][0] + d[0], sp.pts[i][1] + d[1]]]);
      }
    }
    return out;
  }
  const lengthOf = list => list.reduce((n, [a, b]) => n + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  // The pieces of the lines A that no line of B covers (0.3 mm or longer).
  function minus(A, B) {
    const out = [];
    for (const [a, b] of A) {
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 0.3) continue;
      const ux = dx / len, uy = dy / len, cov = [];
      for (const [c, e] of B) {
        const off = q => Math.abs((q[0] - a[0]) * uy - (q[1] - a[1]) * ux);
        if (off(c) > 0.05 || off(e) > 0.05) continue;
        const tc = ((c[0] - a[0]) * ux + (c[1] - a[1]) * uy) / len, te = ((e[0] - a[0]) * ux + (e[1] - a[1]) * uy) / len;
        const lo = Math.max(0, Math.min(tc, te)), hi = Math.min(1, Math.max(tc, te));
        if (hi > lo) cov.push([lo, hi]);
      }
      cov.sort((x, y) => x[0] - y[0]);
      let t = 0;
      const gap = (t0, t1) => { if ((t1 - t0) * len >= 0.3) out.push([[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]]); };
      for (const [lo, hi] of cov) { if (lo > t) gap(t, lo); t = Math.max(t, hi); }
      if (t < 1) gap(t, 1);
    }
    return out;
  }

  // Every element of the sheet that draws something, in sheet mm. owner: the sheet's group it sits in (below the
  // layer), so the lines of a hand-drawn device stay one drawing.
  // regions (optional): only groups that reach into one of these boxes (sheet mm) are looked at.
  // out.symbols: the copies drawn differently from their symbols (variantOf), by id.
  function scan(doc, lib, regions) {
    const out = [];
    out.symbols = {};
    const symEls = new Proxy({}, { get: (o, k) => typeof k === 'string' ? doc.getElementById(k) : undefined });
    const shapeList = shapes(doc, lib);
    const near = b => !regions || regions.some(R => b[0] < R[2] + 2 && b[2] > R[0] - 2 && b[1] < R[3] + 2 && b[3] > R[1] - 2);
    const root = doc.documentElement;
    const walk = (el, m, depth, owner) => {
      const tag = local(el);
      if (['defs', 'symbol', 'metadata', 'title', 'desc', 'namedview', 'style', 'script', 'clipPath', 'mask', 'marker', 'pattern'].includes(tag)) return;
      if (styleOf(el, 'display') === 'none') return;
      const tm = L.mul(m, L.parseTransform(el.getAttribute('transform')));
      const layer = el.parentNode === root;
      if (tag === 'g' && !layer) {
        const geo = L.geometry(el);
        if (geo) {
          const c = [[geo.bbox[0], geo.bbox[1]], [geo.bbox[2], geo.bbox[1]], [geo.bbox[2], geo.bbox[3]], [geo.bbox[0], geo.bbox[3]]].map(p => L.ap(tm, p));
          if (!near([Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))])) return;
        }
        const hit = symbolFor(el, lib, shapeList, geo);
        if (hit) {
          let ref = hit.s.id;
          if (hit.drawn) { const v = variantOf(el, hit, doc, symEls); out.symbols[v.id] = out.symbols[v.id] || v; ref = v.id; }
          const fm = hit.turn ? L.mul(tm, hit.turn) : tm;          // the copy's frame, turned back if it was turned
          out.push({ kind: 'use', ref, m: L.mul(fm, [1, 0, 0, 1, hit.t[0], hit.t[1]]), owner, grp: el });
          if (!hit.drawn) for (const [a, b] of hit.extra) out.push({ kind: 'path', el: null, tm, owner, subs: [{ pts: [L.ap(fm, a), L.ap(fm, b)], kinds: ['L'], closed: false }], stroke: '#000000', filled: false, dash: false, marker: false });
          return;
        }
      }
      if (tag === 'svg' || tag === 'g' || tag === 'a' || tag === 'switch') {
        const own = tag === 'g' && !layer ? owner || el : owner;
        for (const c of kids(el)) walk(c, tm, depth, own);
        return;
      }
      if (tag === 'use') {
        const ref = (el.getAttribute('href') || el.getAttributeNS(XLINK, 'href') || '').replace(/^#/, '');
        const um = L.mul(tm, [1, 0, 0, 1, +el.getAttribute('x') || 0, +el.getAttribute('y') || 0]);
        const target = ref && doc.getElementById(ref);
        if (target && local(target) === 'symbol') out.push({ kind: 'use', ref, m: um, owner, grp: el });
        else if (target && depth < 8) walk(target, um, depth + 1, owner || el);
        return;
      }
      const base = { el, tm, owner };
      if (tag === 'path' || tag === 'line' || tag === 'polyline' || tag === 'polygon') {
        let d = el.getAttribute('d');
        if (tag === 'line') d = `M${el.getAttribute('x1')},${el.getAttribute('y1')} L${el.getAttribute('x2')},${el.getAttribute('y2')}`;
        if (tag === 'polyline' || tag === 'polygon') d = 'M' + (el.getAttribute('points') || '').trim() + (tag === 'polygon' ? 'Z' : '');
        const stroke = styleOf(el, 'stroke'), fill = styleOf(el, 'fill');
        out.push(Object.assign(base, {
          kind: 'path', subs: L.parsePath(d).map(sp => ({ pts: sp.pts.map(p => L.ap(tm, p)), kinds: sp.kinds, closed: sp.closed })),
          stroke: stroke && stroke !== 'none' ? stroke : null, filled: fill != null && fill !== 'none',
          dash: /\d/.test(styleOf(el, 'stroke-dasharray') || ''),
          marker: !!(styleOf(el, 'marker-end') || styleOf(el, 'marker-start') || '').match(/url/),
        }));
        return;
      }
      if (tag === 'circle' || tag === 'ellipse') {
        const r = +(el.getAttribute('r') || el.getAttribute('rx')) || 0;
        const fill = styleOf(el, 'fill');
        out.push(Object.assign(base, { kind: 'circle', c: L.ap(tm, [+el.getAttribute('cx') || 0, +el.getAttribute('cy') || 0]), r: r * scaleOf(tm), filled: !!fill && fill !== 'none' && !/^#?f{3,6}$|^white$/i.test(fill) }));
        return;
      }
      if (tag === 'rect') {
        const x = +el.getAttribute('x') || 0, y = +el.getAttribute('y') || 0, w = +el.getAttribute('width') || 0, h = +el.getAttribute('height') || 0;
        const c = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(p => L.ap(tm, p));
        const stroke = styleOf(el, 'stroke'), fill = styleOf(el, 'fill');
        const straight = Math.abs(tm[1]) < 1e-6 && Math.abs(tm[2]) < 1e-6;
        out.push(Object.assign(base, {
          kind: 'rect', a: [Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1]))], b: [Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))],
          stroke: stroke && stroke !== 'none' ? stroke : null, filled: !!fill && fill !== 'none', straight, dash: /\d/.test(styleOf(el, 'stroke-dasharray') || ''),
        }));
        return;
      }
      if (tag === 'text') out.push(Object.assign(textRecord(el, tm), { owner, el, tm }));
    };
    walk(root, [1, 0, 0, 1, 0, 0], 0, null);
    return out;
  }

  // A text: its lines in the editor's markup (_{…} for the sheet's subscripts), its baseline start, size, slant.
  function textRecord(el, m) {
    const num = v => parseFloat(String(v || '').split(/[\s,]+/)[0]);
    let x = num(el.getAttribute('x')), y = num(el.getAttribute('y'));
    const first = Array.from(el.getElementsByTagName('*')).find(n => local(n) === 'tspan' && n.getAttribute('x') != null);
    if (!isFinite(x) && first) { x = num(first.getAttribute('x')); y = num(first.getAttribute('y')); }
    // the size: the first tspan's own when it has one (Inkscape often keeps a large size on the text element)
    const sized = Array.from(el.getElementsByTagName('*')).find(n => local(n) === 'tspan' && /font-size/.test(n.getAttribute('style') || '') && /\S/.test(n.textContent) && !/baseline-shift:\s*(sub|super)/.test(n.getAttribute('style') || ''));
    const size = num(sized ? styleOf(sized, 'font-size') : styleOf(el, 'font-size')) || SE.STYLE.font;
    const lines = [];
    let italic = false;
    const run = (node, inh) => {
      let s = '';
      for (const c of Array.from(node.childNodes)) {
        if (c.nodeType === 3) { s += c.nodeValue; continue; }
        if (c.nodeType !== 1 || local(c) !== 'tspan') continue;
        const it = (styleOf(c, 'font-style') || inh.it) === 'italic';
        if (it) italic = true;
        const bs = styleOf(c, 'baseline-shift') || '';
        const inner = run(c, { it: it ? 'italic' : 'normal' });
        s += /sub|^-/.test(bs) ? `_{${inner}}` : /super|^\d/.test(bs) && bs !== '0' && bs !== 'baseline' ? `^{${inner}}` : inner;
      }
      return s;
    };
    const base = { it: styleOf(el, 'font-style') || 'normal' };
    if (base.it === 'italic') italic = true;
    const lineSpans = kids(el).filter(n => local(n) === 'tspan' && (n.getAttribute('sodipodi:role') === 'line' || n.getAttributeNS('http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd', 'role') === 'line'));
    if (lineSpans.length > 1) for (const ln of lineSpans) lines.push(run(ln, base).trim());
    else lines.push(run(el, base).trim());
    const p = L.ap(m, [x, y]);
    return {
      kind: 'text', p, lines, italic, size: size * scaleOf(m), turned: Math.abs(m[1]) > 1e-6,
      anchor: styleOf(el, 'text-anchor') || 'start', raw: textOf(el), fill: styleOf(el, 'fill'),
    };
  }

  // ------------------------------------------------------------ one example
  const near = (a, b, t) => Math.abs(a - b) < t;
  // the part's turn and mirror for a placement matrix (scale 1), or null
  // A quarter turn, mirrored or not; a copy squeezed by a few per cent (dragged by hand in Inkscape) counts as one.
  function turnOf(m) {
    for (let r = 0; r < 4; r++) for (const mi of [false, true]) {
      const a = SE.xform([1, 0], r, mi), b = SE.xform([0, 1], r, mi);
      if (near(a[0], m[0], 0.03) && near(a[1], m[1], 0.03) && near(b[0], m[2], 0.03) && near(b[1], m[3], 0.03)) return [r, mi];
    }
    return null;
  }
  function boxOf(rec, lib) {
    if (rec.kind === 'use') {
      const s = lib.byId[rec.ref];
      if (!s) return null;
      const o = s.origin || [0, 0];
      const c = [[s.box[0], s.box[1]], [s.box[2], s.box[1]], [s.box[2], s.box[3]], [s.box[0], s.box[3]]].map(q => L.ap(rec.m, [o[0] + q[0] * G, o[1] + q[1] * G]));
      return [Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))];
    }
    if (rec.kind === 'path') {
      const ps = rec.subs.flatMap(s => s.pts);
      if (!ps.length) return null;
      return [Math.min(...ps.map(p => p[0])), Math.min(...ps.map(p => p[1])), Math.max(...ps.map(p => p[0])), Math.max(...ps.map(p => p[1]))];
    }
    if (rec.kind === 'circle') return [rec.c[0] - rec.r, rec.c[1] - rec.r, rec.c[0] + rec.r, rec.c[1] + rec.r];
    if (rec.kind === 'bar') return [Math.min(rec.a[0], rec.b[0]), Math.min(rec.a[1], rec.b[1]), Math.max(rec.a[0], rec.b[0]), Math.max(rec.a[1], rec.b[1])];
    if (rec.kind === 'rect') return [rec.a[0], rec.a[1], rec.b[0], rec.b[1]];
    if (rec.kind === 'text') { const w = rec.size * 0.6 * Math.max(...rec.lines.map(l => l.length)); return [rec.p[0], rec.p[1] - rec.size, rec.p[0] + w, rec.p[1] + rec.size * 1.25 * (rec.lines.length - 1)]; }
    return null;
  }

  // An element as markup for a drawing (no ids, no editor attributes), its own transform left out (m has it); its
  // markers (arrowheads) become paths beside it, as the library draws its symbols' (symlib's expandMarkers).
  function clean(el) {
    const c = el.cloneNode(true);
    c.removeAttribute('transform');
    const box = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
    box.appendChild(c);
    L.expandMarkers(box, el.ownerDocument);
    const strip = n => {
      for (const a of Array.from(n.attributes)) {
        if (a.name === 'id' || /^marker-/.test(a.name) || (a.name.includes(':') && !a.name.startsWith('xlink:') && !a.name.startsWith('xml:'))) n.removeAttribute(a.name);
      }
      const st = n.getAttribute('style');
      if (st) n.setAttribute('style', st.replace(/marker-(start|mid|end)\s*:[^;]*;?/g, ''));
      for (const ch of Array.from(n.children)) strip(ch);
    };
    strip(box);
    return Array.from(box.children).map(n => new XMLSerializer().serializeToString(n)).join('').replace(/\sxmlns(:\w+)?="[^"]*"/g, '');
  }
  const mtx = m => `matrix(${m.map(v => SE.f(v)).join(',')})`;

  // ------------------------------------------------------------ crossings the sheet draws without a dot
  // In the sheet a lead may run on across a line with no dot there: the two do not meet. In the editor a pin on a
  // wire is joined to it (a junction, with its dot). Such a crossing is opened by one grid: the line steps off the pin
  // when it can do that alone (it carries no other part, no wire runs within a grid of where it goes), else a grid
  // line goes in between the pin and the line (all on the part's side moves one grid away, the wires across it
  // stretch). A change is kept only if the junctions stay where the sheet has its dots (moved along), no wire end
  // comes loose, nothing comes to lie on a part, and every pin meets the same pins as in the sheet.
  // dots: the sheet's junction dots (grid), moved along. Returns { dots, fixes: [{ how, at }] }.
  function uncross(items, syms, lib, dots) {
    const M = SE.model, EPS = 1e-6;
    const docOf = its => { const d = { symbols: {}, items: its }; for (const id of syms) d.symbols[id] = lib.byId[id]; return d; };
    const copy = its => its.map(it => {
      const c = Object.assign({}, it);
      if (it.pts) c.pts = it.pts.map(p => p.slice());
      if (it.a) { c.a = it.a.slice(); c.b = it.b.slice(); }
      return c;
    });
    const dotAt = (p, ds) => ds.some(q => Math.abs(q[0] - p[0]) < 0.45 && Math.abs(q[1] - p[1]) < 0.45);
    const shift = (p, v) => [p[0] + v[0], p[1] + v[1]];
    const pinsIn = its => { const doc = docOf(its); return its.filter(M.pinned).flatMap(it => M.pinsOf(doc, it)); };

    // A part's pin on a line with no dot, a wire going on from it across the line: { p, A: the axis across the
    // line, s: the part's side (+1/-1 along A), h, i: the line (item index, segment) }.
    function crossings(its, ds) {
      const doc = docOf(its), wires = its.filter(i => i.t === 'wire'), pins = pinsIn(its), out = [];
      for (const it of its) {
        if (it.t !== 'part') continue;
        const b = M.bounds(doc, it);
        for (const p of M.pinsOf(doc, it)) {
          if (dotAt(p, ds) || pins.filter(q => SE.same(q, p)).length > 1) continue;
          const on = [];
          for (const h of wires) for (let i = 0; i + 1 < h.pts.length; i++) if (M.onSegment(p, h.pts[i], h.pts[i + 1])) on.push([h, i]);
          const at = wires.filter(w => w.pts.some(q => SE.same(q, p)));
          if (on.length !== 1 || at.length !== 1) continue;
          const [h, i] = on[0], w = at[0], n = w.pts.length;
          const e = SE.same(w.pts[0], p) ? 0 : SE.same(w.pts[n - 1], p) ? n - 1 : -1;
          if (e < 0) continue;
          const A = M.isH(h.pts[i], h.pts[i + 1]) ? 1 : 0;
          const s = Math.abs(p[A] - b[A]) < EPS ? 1 : Math.abs(p[A] - b[A + 2]) < EPS ? -1 : 0;
          const q = w.pts[e ? e - 1 : 1];
          if (!s || Math.abs(q[1 - A] - p[1 - A]) > EPS || Math.sign(q[A] - p[A]) !== -s) continue;
          out.push({ p: p.slice(), A, s, h: its.indexOf(h), i });
        }
      }
      return out;
    }
    // Which pins meet ("p<item>.<pin>", one line per set); at a crossing the line and the lead do not.
    function nets(its, xs) {
      const doc = docOf(its), cut = new Map(xs.map(x => [SE.key(x.p), x.A])), par = new Map();
      const find = k => { if (!par.has(k)) par.set(k, k); while (par.get(k) !== k) { par.set(k, par.get(par.get(k))); k = par.get(k); } return k; };
      const join = (a, b) => par.set(find(a), find(b));
      const node = (p, ax) => { const k = SE.key(p); return cut.has(k) ? k + (cut.get(k) === ax ? '|a' : '|b') : k; };
      const axis = (a, b) => M.isH(a, b) ? 0 : 1;
      const ends = [], ids = [];
      its.forEach((it, n) => {
        if (M.pinned(it)) M.pinsOf(doc, it).forEach((p, k) => { ids.push('p' + n + '.' + k); ends.push(p); join('p' + n + '.' + k, node(p, cut.get(SE.key(p)))); });
        else if (it.t === 'wire') ends.push(it.pts[0], it.pts[it.pts.length - 1]);
      });
      its.forEach((w, n) => {
        if (w.t !== 'wire') return;
        w.pts.forEach((p, k) => join('w' + n, node(p, axis(p, w.pts[k ? k - 1 : 1]))));
        for (const p of ends) for (let k = 1; k < w.pts.length; k++) if (M.onSegment(p, w.pts[k - 1], w.pts[k])) join('w' + n, node(p, axis(w.pts[k - 1], w.pts[k])));
      });
      const sets = new Map();
      for (const id of ids) { const r = find(id); if (!sets.has(r)) sets.set(r, []); sets.get(r).push(id); }
      return [...sets.values()].map(g => g.sort().join(' ')).sort().join('\n');
    }
    // Parts on parts and wires through parts: a change must not add any.
    function overlaps(its) {
      const doc = docOf(its), boxes = its.filter(i => i.t === 'part').map(it => M.bounds(doc, it));
      const cross = (a, b) => a[0] < b[2] - EPS && a[2] > b[0] + EPS && a[1] < b[3] - EPS && a[3] > b[1] + EPS;
      let n = 0;
      boxes.forEach((b, i) => { for (let j = i + 1; j < boxes.length; j++) if (cross(b, boxes[j])) n++; });
      for (const w of its) if (w.t === 'wire') for (let k = 1; k < w.pts.length; k++) {
        const a = w.pts[k - 1], c = w.pts[k];
        const sb = [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])];
        for (const b of boxes) if (cross(sb, b)) n++;
      }
      return n;
    }
    const stateOf = (its, ds) => {
      const doc = docOf(its), xs = crossings(its, ds);
      return { xs, js: M.junctions(doc).map(j => j.p), loose: M.looseEnds(doc), nets: nets(its, xs), over: overlaps(its) };
    };

    // The line steps off the pin, one grid to the wire's side. Wire ends on it that run across go along (they
    // stretch), those at a pin stay with the pin; a line with another pin on it, or a wire in line with it, stays.
    function lineOff(its, x) {
      const out = copy(its), h = out[x.h], a = h.pts[x.i], b = h.pts[x.i + 1];
      const v = x.A ? [0, -x.s] : [-x.s, 0], moved = new Map();
      const go = p => { const q = shift(p, v); moved.set(SE.key(p), q); return q; };
      const pins = pinsIn(out);
      if (pins.some(p => M.onSegment(p, a, b) && !SE.same(p, x.p))) return null;
      for (const w of out) {
        if (w.t !== 'wire' || w === h) continue;
        for (const e of [0, w.pts.length - 1]) {
          const p = w.pts[e], q = w.pts[e ? e - 1 : 1];
          if (!SE.same(p, a) && !SE.same(p, b) && !M.onSegment(p, a, b)) continue;
          if (Math.abs(q[1 - x.A] - p[1 - x.A]) > EPS) return null;
          if (!pins.some(r => SE.same(r, p))) w.pts[e] = go(p);
        }
        w.pts = M.simplify(w.pts);
      }
      const a2 = go(a), b2 = go(b);
      h.pts[x.i] = a2; h.pts[x.i + 1] = b2;
      h.pts = M.simplify(h.pts);
      // no wire on it or within a grid of it where it now runs
      const t = 1 - x.A, lo = Math.min(a2[t], b2[t]), hi = Math.max(a2[t], b2[t]);
      for (const w of out) if (w.t === 'wire') for (let k = 1; k < w.pts.length; k++) {
        const p = w.pts[k - 1], q = w.pts[k];
        if (w === h && ((SE.same(p, a2) && SE.same(q, b2)) || (SE.same(p, b2) && SE.same(q, a2)))) continue;
        if (Math.abs(p[x.A] - q[x.A]) > EPS || Math.abs(p[x.A] - a2[x.A]) > 1 + EPS) continue;
        if (Math.min(hi, Math.max(p[t], q[t])) - Math.max(lo, Math.min(p[t], q[t])) > EPS) return null;
      }
      return { items: out, map: p => moved.get(SE.key(p)) || p };
    }
    // A grid line between the pin and the line: everything past the pin on the part's side moves one grid away.
    // A part goes with the side its pins are on (one across the line: with its middle); a wire end goes with its
    // pin; wires across the line stretch, and must run across it where one end goes and the other stays. On the
    // line itself a wire end at a moving pin goes along only if its wire runs across (the lead's wire, now over the
    // line). A drawing across the new grid line: no.
    function gridLine(its, x) {
      const out = copy(its), doc = docOf(out), A = x.A, s = x.s, c = x.p[A];
      const v = A ? [0, s] : [s, 0];
      const side = u => (u - c) * s > EPS ? 1 : (u - c) * s < -EPS ? -1 : 0;
      const pinGo = new Set(), pinStay = new Set(), went = new Set(), stayed = new Set();
      for (const it of out) {
        if (it.t === 'wire') continue;
        if (M.pinned(it)) {
          const ps = M.pinsOf(doc, it), sd = ps.map(p => side(p[A]));
          const b = M.bounds(doc, it), mid = side((b[A] + b[A + 2]) / 2);
          const go = sd.includes(-1) ? sd.includes(1) && mid > 0 : sd.includes(1) || mid > 0;
          for (const p of ps) (go ? pinGo : pinStay).add(SE.key(p));
          if (go) M.translate(it, v);
          continue;
        }
        if (it.t === 'text') { if (side(A ? it.y : it.x) > 0) M.translate(it, v); continue; }
        if (it.t === 'arrow') { if (side(it.a[A]) > 0) it.a = shift(it.a, v); if (side(it.b[A]) > 0) it.b = shift(it.b, v); continue; }
        const b = M.bounds(doc, it);
        if (!b) continue;
        const lo = side(b[A]), hi = side(b[A + 2]);
        if (lo > 0 && hi > 0) M.translate(it, v);
        else if (lo > 0 || hi > 0) {
          if (it.t !== 'box') return null;
          if (A) { it.h += 1; if (s < 0) it.y -= 1; } else { it.w += 1; if (s < 0) it.x -= 1; }
        }
      }
      for (const w of out) {
        if (w.t !== 'wire') continue;
        const mv = w.pts.map((p, k) => {
          const key = SE.key(p), sd = side(p[A]), g = pinGo.has(key), st = pinStay.has(key);
          if (g && st) return null;                                         // pins meeting across the grid line
          if (!sd) return g && [w.pts[k - 1], w.pts[k + 1]].every(q => !q || Math.abs(q[1 - A] - p[1 - A]) < EPS);
          return g || (!st && sd > 0);
        });
        if (mv.includes(null)) return null;
        for (let k = 1; k < mv.length; k++) if (mv[k] !== mv[k - 1] && Math.abs(w.pts[k][1 - A] - w.pts[k - 1][1 - A]) > EPS) return null;
        w.pts.forEach((p, k) => (mv[k] ? went : stayed).add(SE.key(p)));
        w.pts = M.simplify(w.pts.map((p, k) => mv[k] ? shift(p, v) : p));
      }
      for (const k of pinGo) went.add(k);
      for (const k of pinStay) stayed.add(k);
      const map = p => {
        const k = SE.key(p), g = went.has(k), st = stayed.has(k);
        return (g && !st) || (!g && !st && side(p[A]) > 0) ? shift(p, v) : p;
      };
      return { items: out, map };
    }

    let cur = items, ds = dots.map(p => p.slice()), st = stateOf(cur, ds);
    const want = st.nets, fixes = [];
    for (let round = 0; round < 64 && st.xs.length; round++) {
      let next = null;
      search: for (const x of st.xs) for (const [how, make] of [['line', lineOff], ['grid', gridLine]]) {
        const c = make(cur, x);
        if (!c || c.items.some(w => w.t === 'wire' && w.pts.length < 2)) continue;
        const ds1 = ds.map(c.map), s1 = stateOf(c.items, ds1);
        if (s1.xs.length >= st.xs.length || s1.nets !== want || s1.over > st.over) continue;
        const js1 = new Set(s1.js.map(SE.key)), img = new Set(st.js.map(p => SE.key(c.map(p))));
        if (st.js.some(p => dotAt(p, ds) && !js1.has(SE.key(c.map(p))))) continue;      // a junction of the sheet lost
        if (s1.js.some(p => !img.has(SE.key(p)))) continue;                                  // a junction it does not have
        const l1 = new Set(s1.loose.map(SE.key));
        if (s1.loose.length !== st.loose.length || st.loose.some(p => !l1.has(SE.key(c.map(p))))) continue;
        next = { how, at: x.p, c, ds1, s1 };
        break search;
      }
      if (!next) break;
      for (const f of fixes) f.at = next.c.map(f.at);
      fixes.push({ how: next.how, at: next.at.slice() });
      cur = next.c.items; ds = next.ds1; st = next.s1;
    }
    if (cur !== items) items.splice(0, items.length, ...cur);
    return { dots: ds, fixes };
  }

  function convert(recs, lib) {
    const items = [], syms = new Set(), skipped = {};
    const skip = why => { skipped[why] = (skipped[why] || 0) + 1; };
    // the grid of this example: where most part origins sit
    const votes = new Map();
    const parts = [], leftovers = [];
    for (const r of recs) {
      if (r.kind !== 'use') continue;
      const s = lib.byId[r.ref];
      if (!s) { skip('symbol not in the library'); continue; }
      const t = turnOf(r.m);
      if (!t) { leftovers.push(r); continue; }                 // turned by 45° (or scaled): kept as drawn
      const P = L.ap(r.m, s.origin || [0, 0]);
      parts.push({ r, s, t, P });
      const k = [((P[0] / G) % 1 + 1) % 1, ((P[1] / G) % 1 + 1) % 1].map(v => Math.round(v * 20) / 20 % 1).join(',');
      votes.set(k, (votes.get(k) || 0) + 1);
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    const off = best ? best[0].split(',').map(Number) : [0, 0];
    const g = (v, i) => {
      const u = v / G - off[i], n = Math.round(u);
      return Math.abs(u - n) < 0.15 ? n : Math.round(u * 4) / 4;
    };
    const gp = p => [g(p[0], 0), g(p[1], 1)];
    for (const { r, t, P } of parts) {
      syms.add(r.ref);
      items.push({ t: 'part', sym: r.ref, x: g(P[0], 0), y: g(P[1], 1), r: t[0], m: t[1], name: '', value: '' });
    }
    // What each element is: a wire, an arrow, a box, a text, or part of a drawing. A sheet group with curves or
    // fills in it (a hand-drawn winding) is one drawing, straight lines and all.
    const straight = r => r.kind === 'path' && r.stroke && !r.filled && r.subs.every(sp => !sp.closed && sp.kinds.every(k => k === 'L'));
    const drawn = new Set();
    for (const r of recs) {
      if (!r.owner || r.kind === 'use' || r.kind === 'text') continue;
      if (r.kind === 'path' && !straight(r)) drawn.add(r.owner);
      if (r.kind === 'circle' && !(r.filled && r.r < 1)) drawn.add(r.owner);
    }
    const dots = [];
    for (const r of recs) {
      if (r.kind === 'use' || (r.kind === 'text')) continue;
      if (r.owner && drawn.has(r.owner)) { leftovers.push(r); continue; }
      if (straight(r)) {
        for (const sp of r.subs) {
          let pts = sp.pts.map(gp);
          pts = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
          if (pts.length < 2) continue;
          if (r.marker) { items.push({ t: 'arrow', kind: 'plain', a: pts[0], b: pts[pts.length - 1], label: '' }); continue; }
          const w = { t: 'wire', pts };
          if (r.dash) w.dash = true;
          if (!/^#?0{3,6}$|^black$/i.test(r.stroke)) w.color = r.stroke;
          items.push(w);
        }
      } else if (r.kind === 'circle' && r.filled && r.r < 1) dots.push(r);           // decided below
      else if (r.kind === 'circle' && !r.filled && r.r < 1.2 && lib.byId['se:terminal']) {
        syms.add('se:terminal');
        items.push({ t: 'part', sym: 'se:terminal', x: g(r.c[0], 0), y: g(r.c[1], 1), r: 0, m: false, name: '', value: '' });
      } else if (r.kind === 'rect' && r.stroke && !r.filled && r.straight) {
        const a = gp(r.a), b = gp(r.b);
        const it = { t: 'box', x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] };
        if (r.dash) it.dash = true;
        items.push(it);
      } else leftovers.push(r);
    }
    for (const r of recs) {
      if (r.kind !== 'text') continue;
      if (r.turned) { skip('turned text'); continue; }
      const text = r.lines.join('\n');
      if (!text.trim()) continue;
      const it = { t: 'text', x: +(r.p[0] / G - off[0]).toFixed(3), y: +(r.p[1] / G - off[1]).toFixed(3), text, italic: r.italic };
      if (r.anchor !== 'start') it.anchor = r.anchor;
      if (Math.abs(r.size - SE.STYLE.font) > 0.05) it.fs = +r.size.toFixed(4);
      items.push(it);
    }
    // Where wires end or bend, and where pins are (grid): a junction dot there is the editor's to draw.
    const doc0 = { symbols: {}, items };
    for (const id of syms) doc0.symbols[id] = lib.byId[id];
    const wireAt = new Set(), wirePts = [];
    for (const it of items) if (it.t === 'wire') for (const p of it.pts) { wireAt.add(SE.key(p)); wirePts.push(p); }
    for (const it of items) if (it.t === 'part') for (const p of SE.model.pinsOf(doc0, it)) wireAt.add(SE.key(p));
    const dotsAt = [];                                     // the sheet's junction dots (grid): what the editor must draw
    for (const d of dots) {
      const q = [d.c[0] / G - off[0], d.c[1] / G - off[1]];
      const n = [Math.round(q[0] * 4) / 4, Math.round(q[1] * 4) / 4];
      if ((Math.hypot(q[0] - n[0], q[1] - n[1]) < 0.3 && wireAt.has(SE.key(n))) ||
        items.some(w => w.t === 'wire' && w.pts.some((p, i) => i > 0 && SE.model.onSegment(n, w.pts[i - 1], p)))) { dotsAt.push(n); continue; }
      leftovers.push(d);
    }
    // Short lines free at both ends that other wires end on (the plates of a hand-drawn capacitor) are drawings too.
    const endsAll = () => items.filter(i => i.t === 'wire').flatMap(w => [w.pts[0], w.pts[w.pts.length - 1]]);
    const pinAt = new Set();
    for (const it of items) if (it.t === 'part') for (const p of SE.model.pinsOf(doc0, it)) pinAt.add(SE.key(p));
    for (const w of items.filter(i => i.t === 'wire' && i.pts.length === 2)) {
      const [a, b] = w.pts, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > 6) continue;
      const others = items.filter(i => i.t === 'wire' && i !== w);
      const free = p => !pinAt.has(SE.key(p)) && !others.some(o => o.pts.some((q, i) => SE.same(q, p) || (i > 0 && SE.model.onSegment(p, o.pts[i - 1], q))));
      if (!free(a) || !free(b)) continue;
      const carried = others.some(o => [o.pts[0], o.pts[o.pts.length - 1]].some(p => SE.model.onSegment(p, a, b) && !SE.same(p, a) && !SE.same(p, b)));
      if (!carried) continue;
      items.splice(items.indexOf(w), 1);
      const A = [(a[0] + off[0]) * G, (a[1] + off[1]) * G], B = [(b[0] + off[0]) * G, (b[1] + off[1]) * G];
      leftovers.push({ kind: 'bar', a: A, b: B, owner: null, stroke: w.color || '#000000', dash: !!w.dash });
    }
    // A small closed figure of lines with a slant in it (a diode's triangle drawn line by line) is a drawing.
    {
      const mm = q => [(q[0] + off[0]) * G, (q[1] + off[1]) * G];
      const short = items.filter(i => i.t === 'wire' && i.pts.length === 2 && Math.hypot(i.pts[1][0] - i.pts[0][0], i.pts[1][1] - i.pts[0][1]) <= 4);
      const parent = new Map();
      const find = k => { while (parent.get(k) !== k) k = parent.get(k); return k; };
      for (const w of short) for (const p of w.pts) if (!parent.has(SE.key(p))) parent.set(SE.key(p), SE.key(p));
      for (const w of short) parent.set(find(SE.key(w.pts[0])), find(SE.key(w.pts[1])));
      const comps = new Map();
      for (const w of short) { const r = find(SE.key(w.pts[0])); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(w); }
      for (const ws of comps.values()) {
        if (ws.length < new Set(ws.flatMap(w => w.pts.map(SE.key))).size) continue;            // no loop
        if (!ws.some(w => !SE.model.isH(w.pts[0], w.pts[1]) && !SE.model.isV(w.pts[0], w.pts[1]))) continue;
        const xs = ws.flatMap(w => w.pts.map(p => p[0])), ys = ws.flatMap(w => w.pts.map(p => p[1]));
        if (Math.max(...xs) - Math.min(...xs) > 4 || Math.max(...ys) - Math.min(...ys) > 4) continue;
        const key = {};
        for (const w of ws) {
          items.splice(items.indexOf(w), 1);
          leftovers.push({ kind: 'bar', a: mm(w.pts[0]), b: mm(w.pts[1]), owner: key, stroke: w.color || '#000000', dash: !!w.dash });
        }
        drawn.add(key);
      }
    }
    // The drawings: one per hand-drawn sheet group, one per loose element; small ones close together (a capacitor's
    // two plates, a diode's bar and triangle) are one.
    let groups = new Map();
    for (const r of leftovers) {
      const k = r.owner && drawn.has(r.owner) ? r.owner : r;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    {
      const SMALL = 4 * G + 0.01, GAP = 1.5;
      let list = [...groups.values()].map(rs => ({ rs, bb: rs.reduce((b, r) => SE.union(b, boxOf(r, lib)), null) })).filter(x => x.bb);
      for (let merged = true; merged;) {
        merged = false;
        outer: for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          const a = list[i].bb, b = list[j].bb, u = SE.union(a, b);
          if (u[2] - u[0] > SMALL || u[3] - u[1] > SMALL) continue;
          if (a[0] > b[2] + GAP || b[0] > a[2] + GAP || a[1] > b[3] + GAP || b[1] > a[3] + GAP) continue;
          list[i] = { rs: list[i].rs.concat(list[j].rs), bb: u };
          list.splice(j, 1);
          merged = true;
          break outer;
        }
      }
      groups = new Map(list.map((x, i) => [i, x.rs]));
    }
    for (const list of groups.values()) {
      let bb = null;
      for (const r of list) bb = SE.union(bb, boxOf(r, lib));
      if (!bb) continue;
      const O = [Math.floor(bb[0] / G - off[0] + 1e-6), Math.floor(bb[1] / G - off[1] + 1e-6)];
      const Omm = [(O[0] + off[0]) * G, (O[1] + off[1]) * G];
      const back = [1, 0, 0, 1, -Omm[0], -Omm[1]];
      let markup = '';
      const segs = [], circles = [], spots = [];          // where wires may end on it (sheet mm)
      for (const r of list) {
        if (r.kind === 'bar') {
          markup += `<path d="M${SE.f(r.a[0] - Omm[0])},${SE.f(r.a[1] - Omm[1])} L${SE.f(r.b[0] - Omm[0])},${SE.f(r.b[1] - Omm[1])}" style="fill:none;stroke:${r.stroke};stroke-width:${SE.STYLE.stroke}${r.dash ? ';stroke-dasharray:' + SE.STYLE.dash : ''}"/>`;
          segs.push([r.a, r.b]);
          continue;
        }
        if (r.kind === 'use') {
          const sy = lib.byId[r.ref];
          const pm = L.mul(r.m, [1, 0, 0, 1, sy.origin[0], sy.origin[1]]);
          markup += `<g transform="${mtx(L.mul(back, pm))}">${sy.markup}</g>`;
          for (const q of sy.pins || []) spots.push(L.ap(pm, [q[0] * G, q[1] * G]));
          continue;
        }
        if (!r.el) {                                          // a line of a copy that its symbol does not draw
          for (const sp of r.subs) markup += `<path d="M${sp.pts.map(p => SE.f(p[0] - Omm[0]) + ',' + SE.f(p[1] - Omm[1])).join(' L')}" style="fill:none;stroke:#000000;stroke-width:${SE.STYLE.stroke}"/>`;
        } else markup += `<g transform="${mtx(L.mul(back, r.tm))}">${clean(r.el)}</g>`;
        if (r.kind === 'path' && r.stroke) for (const sp of r.subs) for (let i = 1; i < sp.pts.length; i++) segs.push([sp.pts[i - 1], sp.pts[i]]);
        if (r.kind === 'circle') circles.push(r);
        if (r.kind === 'rect') { const [a, b] = [r.a, r.b]; segs.push([a, [b[0], a[1]]], [[b[0], a[1]], b], [b, [a[0], b[1]]], [[a[0], b[1]], a]); }
      }
      // its pins: where wire ends lie on its lines (a lead's end, a plate's middle, a circle's rim)
      const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
      // (a part's pin that touches it directly too: a rectifier diode on a hand-drawn secondary)
      const pins = [];
      const partPins = items.filter(i => i.t === 'part').flatMap(it => SE.model.pinsOf(doc0, it));
      for (const q of [...endsAll(), ...partPins]) {
        const P = [(q[0] + off[0]) * G, (q[1] + off[1]) * G];
        const on = segs.some(([a, b]) => segDist(P, a, b) < 0.25) || circles.some(c => Math.abs(Math.hypot(P[0] - c.c[0], P[1] - c.c[1]) - c.r) < 0.25) || spots.some(sp => Math.hypot(P[0] - sp[0], P[1] - sp[1]) < 0.4);
        if (!on) continue;
        const pin = [+(q[0] - O[0]).toFixed(4), +(q[1] - O[1]).toFixed(4)];
        if (!pins.some(x => SE.same(x, pin))) pins.push(pin);
      }
      const box = [bb[0] / G - off[0] - O[0], bb[1] / G - off[1] - O[1], bb[2] / G - off[0] - O[0], bb[3] / G - off[1] - O[1]].map(v => +v.toFixed(3));
      const it = { t: 'shape', x: O[0], y: O[1], r: 0, m: false, markup, box };
      if (pins.length) it.pins = pins;
      items.push(it);
    }
    for (const id of [...syms]) if (!items.some(i => i.t === 'part' && i.sym === id)) syms.delete(id);   // only drawn
    // A copy with a lead shortened or lengthened leaves its wires short of (or past) the symbol's pin: a loose end
    // in line with a free pin up to three steps away goes to it.
    {
      const d1 = { symbols: {}, items };
      for (const id of syms) d1.symbols[id] = lib.byId[id];
      const wires = items.filter(i => i.t === 'wire');
      const used = new Set();
      for (const w of wires) for (const p of w.pts) used.add(SE.key(p));
      const owned = items.filter(SE.model.pinned).flatMap(it => SE.model.pinsOf(d1, it).map(p => ({ p, it })));
      const pinList = owned.map(o => o.p);
      const onWire = p => wires.some(o => o.pts.some((q, i) => i > 0 && SE.model.onSegment(p, o.pts[i - 1], q)));
      for (const w of wires) {
        for (const e of [0, 1]) {
          const P = e ? w.pts[w.pts.length - 1] : w.pts[0], Q = e ? w.pts[w.pts.length - 2] : w.pts[1];
          const k = SE.key(P);
          if (pinList.some(q => SE.same(q, P)) || wires.some(o => o !== w && o.pts.some(q => SE.same(q, P))) || onWire(P)) continue;
          const horiz = P[1] === Q[1], vert = P[0] === Q[0];
          let best = null, bd = 3.01;
          for (const { p: q, it } of owned) {
            if (used.has(SE.key(q))) continue;
            // A pin a wire runs through is taken (a T, its dot in the sheet), unless that wire is this one and its
            // end lies in the part: the copy's lead was drawn shorter than the symbol's.
            const b = SE.model.bounds(d1, it);
            const inPart = b && P[0] >= b[0] - 1e-6 && P[0] <= b[2] + 1e-6 && P[1] >= b[1] - 1e-6 && P[1] <= b[3] + 1e-6;
            if (wires.some(o => (o !== w || !inPart) && o.pts.some((r, i) => i > 0 && SE.model.onSegment(q, o.pts[i - 1], r)))) continue;
            const inLine = (horiz && q[1] === P[1]) || (vert && q[0] === P[0]);
            const dd = Math.hypot(q[0] - P[0], q[1] - P[1]);
            if (inLine && dd > 0 && dd < bd) { bd = dd; best = q; }
          }
          if (!best) continue;
          w.pts = SE.model.moveEnd(w.pts, e, best.slice());
          used.delete(k); used.add(SE.key(best));
        }
      }
      // A stub from a pin into its own part, going nowhere (the sheet drew that lead apart from the copy) goes.
      const loose = new Set(SE.model.looseEnds(d1).map(SE.key));
      for (const w of wires) {
        if (w.pts.length !== 2 || !w.pts.some(p => loose.has(SE.key(p)))) continue;
        const inside = items.some(it => {
          if (it.t !== 'part') return false;
          const b = SE.model.bounds(d1, it);
          return b && w.pts.every(p => p[0] >= b[0] - 1e-6 && p[0] <= b[2] + 1e-6 && p[1] >= b[1] - 1e-6 && p[1] <= b[3] + 1e-6);
        });
        if (inside) items.splice(items.indexOf(w), 1);
      }
    }
    const crossed = uncross(items, syms, lib, dotsAt);
    // to the origin
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const doc = { symbols: {}, items };
    for (const id of syms) doc.symbols[id] = lib.byId[id];
    for (const it of items) {
      const b = SE.model.bounds(doc, it);
      if (!b) continue;
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
    }
    const d = [-Math.floor(x0), -Math.floor(y0)];
    for (const it of items) SE.model.translate(it, d);
    const moved = p => [p[0] + d[0], p[1] + d[1]];
    return { items, syms: [...syms], w: Math.ceil(x1) - Math.floor(x0), h: Math.ceil(y1) - Math.floor(y0), skipped,
      dots: crossed.dots.map(moved), opened: crossed.fixes.map(f => ({ how: f.how, at: moved(f.at) })) };
  }

  // Every text of the sheet, where it is (sheet mm): what the captions are looked up in.
  function captions(doc) {
    const ctm = el => { const chain = []; for (let n = el; n && n.nodeType === 1; n = n.parentNode) chain.unshift(n); return chain.reduce((m, n) => L.mul(m, L.parseTransform(n.getAttribute('transform'))), [1, 0, 0, 1, 0, 0]); };
    return Array.from(doc.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'text')).map(el => textRecord(el, ctm(el)));
  }
  // The caption a table row belongs to: the text that starts with it.
  const captionOf = (texts, caption) => texts.find(t => t.raw.replace(/\s/g, '').startsWith(caption.replace(/\s/g, '')));

  // ------------------------------------------------------------ one drawing as one Graphic
  // What scan found of one drawing of the sheet (a scope, a sine wave, a ladder contact) as one Graphic (a shape item,
  // in grid units): its elements kept as drawn, in its own frame. o.texts 'items': its texts come as texts of their
  // own (an axis's f(t), to edit), else they are part of the drawing. o.leads: it takes wires where its outermost
  // horizontal lines end (a contact's two leads), and those ends are on the grid. Returns { items, w, h }.
  function graphic(list, lib, o) {
    o = o || {};
    // (a text with nothing in it stays out: the browser puts its box at the origin)
    const drawn = list.filter(r => !(r.kind === 'text' && (o.texts === 'items' || !r.lines.join('').trim())));
    let bb = null;
    for (const r of drawn) bb = SE.union(bb, boxOf(r, lib));
    if (!bb) return null;
    // the grid it sits on: where its leads end, else its corner
    let off = [0, 0];
    const leads = [];
    if (o.leads) {
      for (const r of drawn) {
        if (r.kind !== 'path' || !r.stroke || r.filled) continue;
        for (const sp of r.subs) {
          if (sp.pts.length !== 2 || Math.abs(sp.pts[0][1] - sp.pts[1][1]) > 0.01) continue;
          for (const p of sp.pts) if (Math.abs(p[0] - bb[0]) < 0.05 || Math.abs(p[0] - bb[2]) < 0.05) leads.push(p);
        }
      }
      leads.sort((a, b) => a[0] - b[0]);
      if (leads.length) off = [((leads[0][0] / G) % 1 + 1) % 1, ((leads[0][1] / G) % 1 + 1) % 1];
    }
    const O = [Math.floor(bb[0] / G - off[0] + 1e-6), Math.floor(bb[1] / G - off[1] + 1e-6)];
    const Omm = [(O[0] + off[0]) * G, (O[1] + off[1]) * G];
    const back = [1, 0, 0, 1, -Omm[0], -Omm[1]];
    let markup = '';
    for (const r of drawn) {
      if (r.kind === 'use') {
        const sy = lib.byId[r.ref];
        if (!sy) continue;
        markup += `<g transform="${mtx(L.mul(back, L.mul(r.m, [1, 0, 0, 1, sy.origin[0], sy.origin[1]])))}">${sy.markup}</g>`;
        continue;
      } else if (r.el) markup += `<g transform="${mtx(L.mul(back, r.tm))}">${clean(r.el)}</g>`;
      else for (const sp of r.subs || []) {                    // a line of a copy that its symbol does not draw
        markup += `<path d="M${sp.pts.map(p => SE.f(p[0] - Omm[0]) + ',' + SE.f(p[1] - Omm[1])).join(' L')}" style="fill:none;stroke:#000000;stroke-width:${SE.STYLE.stroke}"/>`;
      }
    }
    const box = [bb[0] / G - off[0] - O[0], bb[1] / G - off[1] - O[1], bb[2] / G - off[0] - O[0], bb[3] / G - off[1] - O[1]].map(v => +v.toFixed(3));
    const it = { t: 'shape', x: O[0], y: O[1], r: 0, m: false, markup, box };
    const pins = [];
    for (const p of leads) {
      const q = [p[0] / G - off[0] - O[0], p[1] / G - off[1] - O[1]].map(v => Math.abs(v - Math.round(v)) < 0.1 ? Math.round(v) : +v.toFixed(4));
      if (!pins.some(x => SE.same(x, q))) pins.push(q);
    }
    if (pins.length) it.pins = pins;
    const items = [it];
    if (o.texts === 'items') {
      for (const r of list) {
        if (r.kind !== 'text' || r.turned || !r.lines.join('').trim()) continue;
        const t = { t: 'text', x: +(r.p[0] / G - off[0]).toFixed(3), y: +(r.p[1] / G - off[1]).toFixed(3), text: r.lines.join('\n'), italic: r.italic };
        if (r.anchor !== 'start') t.anchor = r.anchor;
        if (Math.abs(r.size - SE.STYLE.font) > 0.05) t.fs = +r.size.toFixed(4);
        items.push(t);
      }
    }
    // to the origin
    const doc = { symbols: {}, items };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of items) {
      const b = SE.model.bounds(doc, i);
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
    }
    const d = [-Math.floor(x0), -Math.floor(y0)];
    for (const i of items) SE.model.translate(i, d);
    return { items, w: Math.ceil(x1) - Math.floor(x0), h: Math.ceil(y1) - Math.floor(y0) };
  }

  // All examples of the sheet that can be found; lib is the library built from the same sheet.
  function build(svgText, lib, DOMParserImpl) {
    const DP = DOMParserImpl || DOMParser;
    const doc = new DP().parseFromString(svgText, 'image/svg+xml');
    // the captions first (where each example is), then only those parts of the sheet
    const texts = captions(doc);
    const found = [];
    for (const [id, name, caption, was, box] of TABLE) {
      const cap = captionOf(texts, caption);
      if (!cap) continue;
      const dx = cap.p[0] - was[0], dy = cap.p[1] - was[1];
      found.push({ id, name, cap, R: [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy] });
    }
    const recs = scan(doc, lib, found.map(x => x.R));
    // the library, and the copies that are symbols of their own (drawn differently from the library's)
    const all = Object.assign({}, lib, { byId: Object.assign({}, lib.byId, recs.symbols) });
    const out = [];
    for (const { id, name, cap, R } of found) {
      const pad = 0.6;
      const mine = recs.filter(r => {
        if (r.kind === 'text' && r.raw === cap.raw && Math.abs(r.p[0] - cap.p[0]) < 0.01 && Math.abs(r.p[1] - cap.p[1]) < 0.01) return false;
        const b = boxOf(r, all);
        if (!b) return false;
        const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
        // the whole of it inside (so the section frames stay out), its middle in this example's box
        return cx >= R[0] && cx < R[2] && cy >= R[1] && cy < R[3] && b[0] > R[0] - 3 * pad && b[2] < R[2] + 3 * pad && b[1] > R[1] - 3 * pad && b[3] < R[3] + 3 * pad;
      });
      const ex = convert(mine, all);
      if (!ex.items.some(i => i.t === 'part' || i.t === 'shape')) continue;
      // the symbols its parts were made with (its wires end on their pins): what goes into a drawing with it
      ex.symbols = {};
      for (const s of ex.syms) ex.symbols[s] = all.byId[s];
      out.push(Object.assign({ id, name }, ex));
    }
    return out;
  }

  SE.examples = { TABLE, build, scan, convert, captions, captionOf, boxOf, graphic };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
