// The symbol library: built in the page from the upstream Inkscape sheet (upb-lea/Inkscape_electric_Symbols, CC0).
// Every <symbol> of the sheet becomes a library entry: its drawing, its pins on the 1.3229 mm grid, a name and a group.
// Geometry here is plain math (no layout engine), so the same code runs in Node for the tests.
(function (SE) {
  'use strict';
  const G = 1.3229167;          // grid pitch in mm (5 px at 96 dpi): the sheet's leads end on it
  const TOL = 0.03;             // mm
  const BUILDER = 3;            // bump when the build changes: cached libraries are rebuilt
  const SVGNS = 'http://www.w3.org/2000/svg';
  const XLINK = 'http://www.w3.org/1999/xlink';

  // ------------------------------------------------------------ transforms
  const ID = [1, 0, 0, 1, 0, 0];
  function mul(a, b) {
    return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  }
  const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  function parseTransform(s) {
    let m = ID;
    if (!s) return m;
    const re = /(\w+)\s*\(([^)]*)\)/g;
    let r;
    while ((r = re.exec(s))) {
      const v = (r[2].match(NUM) || []).map(Number);
      let t = null;
      switch (r[1]) {
        case 'matrix': t = v; break;
        case 'translate': t = [1, 0, 0, 1, v[0], v[1] || 0]; break;
        case 'scale': t = [v[0], 0, 0, v.length > 1 ? v[1] : v[0], 0, 0]; break;
        case 'rotate': {
          const a = v[0] * Math.PI / 180, c = Math.cos(a), s_ = Math.sin(a);
          t = [c, s_, -s_, c, 0, 0];
          if (v.length === 3) t = mul(mul([1, 0, 0, 1, v[1], v[2]], t), [1, 0, 0, 1, -v[1], -v[2]]);
          break;
        }
        case 'skewX': t = [1, 0, Math.tan(v[0] * Math.PI / 180), 1, 0, 0]; break;
        case 'skewY': t = [1, Math.tan(v[0] * Math.PI / 180), 0, 1, 0, 0]; break;
      }
      if (t) m = mul(m, t);
    }
    return m;
  }
  const ap = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

  // ------------------------------------------------------------ paths
  function arcPoints(p0, rx, ry, phi, large, sweep, p1, n = 16) {
    if (p0[0] === p1[0] && p0[1] === p1[1]) return [];          // an arc that ends where it starts draws nothing
    if (!rx || !ry) return [p1];
    const cp = Math.cos(phi * Math.PI / 180), sp = Math.sin(phi * Math.PI / 180);
    const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2;
    const x1 = cp * dx + sp * dy, y1 = -sp * dx + cp * dy;
    rx = Math.abs(rx); ry = Math.abs(ry);
    const lam = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
    const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
    let co = den ? Math.sqrt(Math.max(0, num / den)) : 0;
    if (large === sweep) co = -co;
    const cx1 = co * rx * y1 / ry, cy1 = -co * ry * x1 / rx;
    const cx = cp * cx1 - sp * cy1 + (p0[0] + p1[0]) / 2, cy = sp * cx1 + cp * cy1 + (p0[1] + p1[1]) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
    let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
    if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = t1 + dt * i / n, x = rx * Math.cos(t), y = ry * Math.sin(t);
      out.push([cp * x - sp * y + cx, sp * x + cp * y + cy]);
    }
    return out;
  }
  function bez(P, n = 12) {
    const out = [];
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      if (P.length === 4) out.push([0, 1].map(k => u * u * u * P[0][k] + 3 * u * u * t * P[1][k] + 3 * u * t * t * P[2][k] + t * t * t * P[3][k]));
      else out.push([0, 1].map(k => u * u * P[0][k] + 2 * u * t * P[1][k] + t * t * P[2][k]));
    }
    return out;
  }
  // Subpaths: {pts, closed, kinds} where kinds[i] is 'L' (straight) or 'C' (curve) for the step to pts[i+1].
  function parsePath(d) {
    // Read as SVG does (as Edge draws it): numbers one after another (1e-5 and .5.5 included), arc flags one character
    // each (a1,1 0 015,0), one comma at most after a number or a flag, and a move first. Anything else is an error, and
    // the path ends there, drawn up to it: a command whose numbers are missing or broken (1. or 1e), numbers with no
    // command (after a close, or before the first), a comma anywhere else (two in a row, after a command letter).
    const s = d || '', NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
    let at = 0;
    const ws = () => { while (at < s.length && ' \t\n\r\f'.includes(s[at])) at++; };     // SVG's white space only
    const sep = () => { ws(); if (s[at] === ',') { at++; ws(); } };
    const num = () => {
      ws(); NUM.lastIndex = at;
      const m = NUM.exec(s), e = m && !/[eE]/.test(m[0]) ? s[NUM.lastIndex] : '';
      // a point with no digit after it, or an exponent with none (1e followed by more), breaks the number
      if (!m || /\.(?!\d)/.test(m[0]) || ((e === 'e' || e === 'E') && NUM.lastIndex + 1 < s.length && !/[xm]/.test(s[NUM.lastIndex + 1]))) return NaN;
      const v = Number(m[0]);
      if (!(Math.abs(v) <= 3.4028234663852886e38)) return NaN;   // past a float's range, as Edge reads numbers
      at = NUM.lastIndex; sep();
      return v;
    };
    const flag = () => { ws(); const c = s[at]; if (c === '0' || c === '1') { at++; sep(); return +c; } return NaN; };
    const read = (n, flags) => { const a = []; for (let k = 0; k < n; k++) a.push(flags && flags.includes(k) ? flag() : num()); return a.every(Number.isFinite) ? a : null; };
    const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
    let cmd = null, cur = [0, 0], start = [0, 0], lastC = null, lastQ = null;     // the control points S and T reflect
    const subs = [];
    let pts = [], kinds = [], closed = false;
    const flush = () => { if (pts.length > 1) subs.push({ pts, kinds, closed }); pts = []; kinds = []; closed = false; };
    for (;;) {
      ws();
      if (at >= s.length) break;
      const t = s[at];
      if (/[A-Za-z]/.test(t)) {
        if (!/[MmLlHhVvCcSsQqTtAaZz]/.test(t) || (cmd === null && t !== 'M' && t !== 'm')) break;
        at++;
        cmd = t;
        if (cmd === 'Z' || cmd === 'z') {
          if (pts.length) { pts.push(start); kinds.push('L'); closed = true; }
          cur = start; flush(); lastC = lastQ = null;
          continue;
        }
      } else if (cmd === null || cmd === 'Z' || cmd === 'z' || !/[-+.\d]/.test(t)) break;   // no command for numbers, or a stray comma
      // the command's numbers: right after its letter, or again after its last ones
      const rel = cmd === cmd.toLowerCase(), c = cmd.toUpperCase();
      const a = read(ARGS[c], c === 'A' ? [3, 4] : null);
      if (!a) break;
      const ox = rel ? cur[0] : 0, oy = rel ? cur[1] : 0;
      if (c === 'M') {
        flush(); cur = [a[0] + ox, a[1] + oy]; start = cur; pts = [cur];
        cmd = rel ? 'l' : 'L'; lastC = lastQ = null; continue;
      }
      if (!pts.length) { pts = [cur]; start = cur; }
      let nc = null, nq = null;
      if (c === 'L') { cur = [a[0] + ox, a[1] + oy]; pts.push(cur); kinds.push('L'); }
      else if (c === 'H') { cur = [a[0] + (rel ? cur[0] : 0), cur[1]]; pts.push(cur); kinds.push('L'); }
      else if (c === 'V') { cur = [cur[0], a[0] + (rel ? cur[1] : 0)]; pts.push(cur); kinds.push('L'); }
      else if (c === 'C' || c === 'S') {
        const c1 = c === 'C' ? [a[0] + ox, a[1] + oy] : (lastC ? [2 * cur[0] - lastC[0], 2 * cur[1] - lastC[1]] : cur);
        const r = c === 'C' ? a.slice(2) : a;
        const c2 = [r[0] + ox, r[1] + oy], p = [r[2] + ox, r[3] + oy];
        const seg = bez([cur, c1, c2, p]); pts.push(...seg); seg.forEach(() => kinds.push('C'));
        nc = c2; cur = p;
      } else if (c === 'Q' || c === 'T') {
        const c1 = c === 'Q' ? [a[0] + ox, a[1] + oy] : (lastQ ? [2 * cur[0] - lastQ[0], 2 * cur[1] - lastQ[1]] : cur);
        const r = c === 'Q' ? a.slice(2) : a;
        const p = [r[0] + ox, r[1] + oy];
        const seg = bez([cur, c1, p]); pts.push(...seg); seg.forEach(() => kinds.push('C'));
        nq = c1; cur = p;
      } else if (c === 'A') {
        const p = [a[5] + ox, a[6] + oy];
        const seg = arcPoints(cur, a[0], a[1], a[2], a[3], a[4], p); pts.push(...seg); seg.forEach(() => kinds.push('C'));
        cur = p;
      }
      lastC = nc; lastQ = nq;
    }
    flush();
    return subs;
  }

  // ------------------------------------------------------------ geometry of one symbol (a DOM-like element tree)
  const local = n => (n.localName || n.nodeName || '').replace(/^.*:/, '');
  const attr = (el, k) => (el.getAttribute ? el.getAttribute(k) : null);
  const kids = el => Array.from(el.children || el.childNodes || []).filter(n => n.nodeType === 1);
  function styleOf(el, k) {
    const st = attr(el, 'style') || '';
    const m = st.match(new RegExp('(?:^|;)\\s*' + k + '\\s*:\\s*([^;]+)'));
    return m ? m[1].trim() : attr(el, k);
  }
  const stroked = el => { const s = styleOf(el, 'stroke'); return s != null && s !== 'none'; };

  function collect(el, m, out) {
    m = mul(m, parseTransform(attr(el, 'transform')));
    const tag = local(el);
    if (tag === 'title' || tag === 'desc' || tag === 'metadata') return;
    if (tag === 'path') {
      for (const sp of parsePath(attr(el, 'd'))) {
        const tp = sp.pts.map(p => ap(m, p));
        out.pts.push(...tp);
        const f = styleOf(el, 'fill');
        const rec = { pts: tp, closed: sp.closed, kinds: sp.kinds, filled: f != null && f !== 'none' };
        out.segs.push(rec);
        if (!sp.closed && stroked(el)) {
          out.ends.push({ p: tp[0], q: tp[1], straight: sp.kinds[0] === 'L', rec, other: tp[tp.length - 1] });
          out.ends.push({ p: tp[tp.length - 1], q: tp[tp.length - 2], straight: sp.kinds[sp.kinds.length - 1] === 'L', rec, other: tp[0] });
        }
      }
    } else if (tag === 'circle' || tag === 'ellipse') {
      const cx = +attr(el, 'cx') || 0, cy = +attr(el, 'cy') || 0;
      const rx = +(attr(el, 'r') || attr(el, 'rx')) || 0, ry = +(attr(el, 'r') || attr(el, 'ry')) || 0;
      const ring = [];
      for (let a = 0; a <= 32; a++) ring.push(ap(m, [cx + rx * Math.cos(a / 16 * Math.PI), cy + ry * Math.sin(a / 16 * Math.PI)]));
      out.pts.push(...ring); out.segs.push({ pts: ring, closed: true });
      const f = styleOf(el, 'fill');
      out.circles.push({ c: ap(m, [cx, cy]), r: Math.max(rx, ry) * Math.hypot(m[0], m[1]), filled: f != null && f !== 'none' && !/^#?f{3}(f{3})?$|^white$/i.test(f) });
    } else if (tag === 'rect') {
      const x = +attr(el, 'x') || 0, y = +attr(el, 'y') || 0, w = +attr(el, 'width') || 0, h = +attr(el, 'height') || 0;
      const ring = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(p => ap(m, p));
      out.pts.push(...ring); out.segs.push({ pts: ring, closed: true });
    } else if (tag === 'line') {
      const p0 = ap(m, [+attr(el, 'x1') || 0, +attr(el, 'y1') || 0]), p1 = ap(m, [+attr(el, 'x2') || 0, +attr(el, 'y2') || 0]);
      const rec = { pts: [p0, p1], closed: false, kinds: ['L'] };
      out.pts.push(p0, p1); out.segs.push(rec);
      out.ends.push({ p: p0, q: p1, straight: true, rec, other: p1 }, { p: p1, q: p0, straight: true, rec, other: p0 });
    } else if (tag === 'text') {
      return; // text does not set the outline or the pins
    }
    for (const ch of kids(el)) collect(ch, m, out);
  }

  function inside(p, P) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      if ((P[i][1] > p[1]) !== (P[j][1] > p[1]) &&
        p[0] < (P[j][0] - P[i][0]) * (p[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
    }
    return c;
  }
  // Whether p lies on other geometry (within tol, default 2 TOL); circles too when given.
  function touchesOther(p, segs, own, tol, circles) {
    const t2 = (tol || TOL * 2) ** 2;
    if (circles) for (const c of circles) if (Math.abs(Math.hypot(p[0] - c.c[0], p[1] - c.c[1]) - c.r) ** 2 < t2) return true;
    for (const s of segs) {
      if (s === own) continue;
      const P = s.pts;
      if (s.closed && s.filled && inside(p, P)) return true;  // a lead that ends inside an arrowhead
      for (let i = 1; i < P.length; i++) {
        const [ax, ay] = P[i - 1], [bx, by] = P[i], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        const t = L2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2)) : 0;
        const qx = ax + t * dx, qy = ay + t * dy;
        if ((qx - p[0]) ** 2 + (qy - p[1]) ** 2 < t2) return true;
      }
    }
    return false;
  }

  const frac = v => { const f = v / G - Math.floor(v / G); return f > 0.999 ? 0 : f; };
  const fracDist = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 1 - d); };

  // The grid lattice (offset of the grid within the symbol's own coordinates) that most points sit on.
  // On a tie, the sheet's own grid (offset 0) wins: most symbols were drawn on it.
  function lattice(points) {
    let best = null, bestN = -1, bestOff = 9;
    for (const p of points) {
      const fx = frac(p[0]), fy = frac(p[1]);
      const n = points.filter(q => fracDist(frac(q[0]), fx) < 0.1 && fracDist(frac(q[1]), fy) < 0.1).length;
      const off = fracDist(fx, 0) + fracDist(fy, 0);
      if (n > bestN || (n === bestN && off < bestOff - 0.01)) { best = [fx, fy]; bestN = n; bestOff = off; }
    }
    return best;
  }
  const onLattice = (p, L) => fracDist(frac(p[0]), L[0]) < 0.1 && fracDist(frac(p[1]), L[1]) < 0.1;
  const snapTo = (v, f) => (Math.round(v / G - f) + f) * G;

  function geometry(el) {
    const out = { pts: [], ends: [], segs: [], circles: [] };
    for (const ch of kids(el)) collect(ch, ID, out);
    if (!out.pts.length) return null;
    const xs = out.pts.map(p => p[0]), ys = out.pts.map(p => p[1]);
    out.bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    return out;
  }

  // Pins: the free ends of straight leads that point out of the symbol and end on its outline;
  // small terminal circles on the outline; else the middles of the outline's sides.
  function findPins(g) {
    const [x0, y0, x1, y1] = g.bbox;
    const cand = [];
    const add = p => { if (!cand.some(a => Math.abs(a[0] - p[0]) < TOL && Math.abs(a[1] - p[1]) < TOL)) cand.push(p); };
    for (const e of g.ends) {
      if (!e.straight) continue;
      const dx = e.p[0] - e.q[0], dy = e.p[1] - e.q[1];
      const hz = Math.abs(dy) < 1e-4 && Math.abs(dx) > 1e-4, vt = Math.abs(dx) < 1e-4 && Math.abs(dy) > 1e-4;
      const out = (hz && dx < 0 && Math.abs(e.p[0] - x0) < TOL) || (hz && dx > 0 && Math.abs(e.p[0] - x1) < TOL) ||
        (vt && dy < 0 && Math.abs(e.p[1] - y0) < TOL) || (vt && dy > 0 && Math.abs(e.p[1] - y1) < TOL);
      if (!out) continue;
      if (touchesOther(e.p, g.segs, e.rec)) continue;          // a corner or a joint, not a free end
      // A lone bar with both ends free (a capacitor plate, a diode's cathode bar) is no lead,
      // unless it runs the symbol's whole length (a diode drawn as one line through it).
      // (A lead drawn a hair short of the body, 0.09 grid in the sum blocks and multiplexers, is still attached.)
      if (e.rec.pts.length === 2 && !touchesOther(e.other, g.segs, e.rec, 0.15 * G, g.circles)) {
        const len = Math.hypot(e.p[0] - e.other[0], e.p[1] - e.other[1]);
        if (len < 0.9 * Math.max(x1 - x0, y1 - y0)) continue;
      }
      add(e.p);
    }
    for (const c of g.circles) {
      if (c.r > 0.6) continue;
      const atEdge = Math.abs(c.c[0] - c.r - x0) < TOL * 3 || Math.abs(c.c[0] + c.r - x1) < TOL * 3 ||
        Math.abs(c.c[1] - c.r - y0) < TOL * 3 || Math.abs(c.c[1] + c.r - y1) < TOL * 3;
      if (atEdge) add(c.c);
    }
    let pins = cand, how = 'leads';
    if (pins.length) {
      const L = lattice(pins);
      pins = pins.filter(p => onLattice(p, L));
    }
    if (!pins.length) {
      how = 'sides';
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      const L = lattice([[x0, my], [mx, y0]]) || [0, 0];
      const fx = frac(x0), fy = frac(y0);
      // Snap the side middles to the lattice of the outline's corners.
      pins = [[x0, snapTo(my, fy)], [x1, snapTo(my, fy)], [snapTo(mx, fx), y0], [snapTo(mx, fx), y1]];
      void L;
    }
    return { pins, how };
  }

  // Origin: the lattice point nearest the outline's middle, so a rotation keeps the part in place.
  function originFor(pins, bbox) {
    const L = lattice(pins) || [frac(bbox[0]), frac(bbox[1])];
    return [snapTo((bbox[0] + bbox[2]) / 2, L[0]), snapTo((bbox[1] + bbox[3]) / 2, L[1])];
  }

  // ------------------------------------------------------------ names and groups
  const GROUPS = [
    ['Passive', /^(Resistor|Varistor|Potentiometer|Fuse|Capacitor|Inductor|Battery|Light_bulb|Spark_gap)/],
    ['Magnetics', /^(Transformer|Stransformer)/],
    ['Diodes and thyristors', /(Diode|Schottky|Valve|Thyristor|Diac|Triac|LED)/],
    ['Transistors', /(MOSFET|IGBT|GaN|NPN|PNP|_mos_|Phototransistor)/],
    ['Switches', /^(Switch|Opener|Relay)/],
    ['Sources and loads', /^(Voltage_source|Current_source|current_source|voltage_source|PV|Grid|Motor|Generator|Load_|Filter)/],
    ['Ground', /^GND/],
    ['Measurement', /_measurement$/],
    ['Converter blocks', /^(DC_|AC_)/],
    ['Control', /^(abc_|dq_|alphabeta|Sum|Product|Division|Integrator|LUT|PI$|P$|Gain|Opamp|ota_|Limitation|Hysteresis)/],
    ['Digital', /(Flipflop|AND|NOR|NAND|MUX)/],
    ['Connectors and optos', /(connector|Opto)/],
  ];
  const GROUP_ORDER = GROUPS.map(g => g[0]).concat(['Other']);
  function groupOf(name) { for (const [g, rx] of GROUPS) if (rx.test(name)) return g; return 'Other'; }
  function niceName(n) {
    n = n.replace(/^Stransformer/, 'Transformer').replace(/HEMPT/g, 'HEMT').replace(/_/g, ' ').replace(/-/g, ' ').trim();
    return n.charAt(0).toUpperCase() + n.slice(1);
  }

  // ------------------------------------------------------------ markup
  const KEEP = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'transform',
    'style', 'fill', 'stroke', 'stroke-width', 'points', 'font-size', 'font-family', 'font-style', 'font-weight',
    'text-anchor', 'dx', 'dy']);
  const DROP_STYLE = /^(-?inkscape|font-variant|font-feature|line-height|writing-mode|text-align|paint-order|shape-inside|shape-padding|white-space|stroke-dashoffset|stroke-miterlimit|font-stretch|text-orientation|direction|font-variation-settings|vector-effect|display|marker|letter-spacing|word-spacing|solid-color|solid-opacity|color|isolation|mix-blend-mode|enable-background|filter|clip-rule|color-interpolation|color-rendering|image-rendering|shape-rendering|text-rendering|overflow|visibility)/;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const r4 = s => s.replace(/[-+]?\d+\.\d{5,}(?:[eE][-+]?\d+)?/g, v => String(+(+v).toFixed(4)));
  function cleanStyle(s) {
    const out = [];
    for (const kv of (s || '').split(';')) {
      const i = kv.indexOf(':');
      if (i < 0) continue;
      const k = kv.slice(0, i).trim(); let v = kv.slice(i + 1).trim();
      if (DROP_STYLE.test(k)) continue;
      if ((k === 'opacity' || k === 'stroke-opacity' || k === 'fill-opacity') && +v === 1) continue;
      if (k === 'stroke-width' || k === 'font-size') v = v.replace('px', '');
      out.push(k + ':' + r4(v));
    }
    return out.join(';');
  }
  function serialize(el) {
    const tag = local(el);
    if (tag === 'title' || tag === 'desc' || tag === 'metadata') return '';
    let a = '';
    for (const at of Array.from(el.attributes || [])) {
      if (at.name.includes(':')) continue;
      if (!KEEP.has(at.name)) continue;
      let v = at.value;
      if (at.name === 'style') { v = cleanStyle(v); if (!v) continue; }
      else v = r4(v);
      a += ` ${at.name}="${esc(v)}"`;
    }
    let body = '';
    for (const n of Array.from(el.childNodes || [])) {
      if (n.nodeType === 1) body += serialize(n);
      else if (n.nodeType === 3 && (tag === 'text' || tag === 'tspan')) body += esc(n.nodeValue);
    }
    return body ? `<${tag}${a}>${body}</${tag}>` : `<${tag}${a}/>`;
  }
  // Replace <use> with a <g> holding a copy of what it points at.
  function inlineUses(el, byId, doc, depth = 0) {
    for (const ch of kids(el)) {
      if (local(ch) === 'use' && depth < 5) {
        const ref = (ch.getAttributeNS(XLINK, 'href') || ch.getAttribute('href') || '').slice(1);
        const src = byId[ref];
        if (!src) { el.removeChild(ch); continue; }
        const g = doc.createElementNS(SVGNS, 'g');
        let tr = ch.getAttribute('transform') || '';
        const x = ch.getAttribute('x'), y = ch.getAttribute('y');
        if (x || y) tr += ` translate(${x || 0},${y || 0})`;
        if (tr.trim()) g.setAttribute('transform', tr.trim());
        for (const c of kids(src)) g.appendChild(c.cloneNode(true));
        inlineUses(g, byId, doc, depth + 1);
        el.replaceChild(g, ch);
      } else inlineUses(ch, byId, doc, depth);
    }
  }

  // Markers (the arrowheads of block diagrams) become plain paths beside their line, so a drawing needs no <defs>
  // and opens the same in Inkscape, Word and PowerPoint.
  function strokeWidthOf(el) {
    const v = styleOf(el, 'stroke-width');
    const n = parseFloat(v);
    return isFinite(n) ? n : 1;
  }
  function endsAndAngles(el) {
    const tag = local(el);
    let pts = null;
    if (tag === 'path') {
      const subs = parsePath(attr(el, 'd'));
      if (!subs.length) return null;
      const a = subs[0].pts, b = subs[subs.length - 1].pts;
      return { start: [a[0], Math.atan2(a[1][1] - a[0][1], a[1][0] - a[0][0])],
        end: [b[b.length - 1], Math.atan2(b[b.length - 1][1] - b[b.length - 2][1], b[b.length - 1][0] - b[b.length - 2][0])] };
    }
    if (tag === 'line') pts = [[+attr(el, 'x1') || 0, +attr(el, 'y1') || 0], [+attr(el, 'x2') || 0, +attr(el, 'y2') || 0]];
    if (!pts) return null;
    const ang = Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]);
    return { start: [pts[0], ang], end: [pts[1], ang] };
  }
  function expandMarkers(root, doc) {
    const all = [root, ...Array.from(root.getElementsByTagName('*'))];
    for (const el of all) {
      const which = [];
      for (const k of ['marker-start', 'marker-end']) {
        const v = styleOf(el, k);
        const m = v && v.match(/url\(#([^)]+)\)/);
        if (m) which.push([k, m[1]]);
      }
      if (!which.length || !el.parentNode) continue;
      const ea = endsAndAngles(el);
      if (!ea) continue;
      const sw = strokeWidthOf(el);
      for (const [k, id] of which) {
        const mk = doc.getElementById(id);
        if (!mk) continue;
        const [p, a] = k === 'marker-start' ? ea.start : ea.end;
        let s = mk.getAttribute('markerUnits') === 'userSpaceOnUse' ? 1 : sw;
        const vb = (mk.getAttribute('viewBox') || '').match(NUM);
        const mw = parseFloat(mk.getAttribute('markerWidth'));
        let vx = 0, vy = 0;
        if (vb && vb.length === 4 && isFinite(mw) && +vb[2] > 0) { s *= mw / +vb[2]; vx = +vb[0]; vy = +vb[1]; }
        const rx = (+mk.getAttribute('refX') || 0) + vx, ry = (+mk.getAttribute('refY') || 0) + vy;
        const g = doc.createElementNS(SVGNS, 'g');
        const deg = (mk.getAttribute('orient') || 'auto').startsWith('auto') ? a * 180 / Math.PI : (+mk.getAttribute('orient') || 0);
        g.setAttribute('transform', `${attr(el, 'transform') || ''} translate(${p[0]},${p[1]}) rotate(${deg}) scale(${s}) translate(${-rx},${-ry})`.trim());
        for (const c of kids(mk)) g.appendChild(c.cloneNode(true));
        // context-stroke / context-fill mean the line's own colours; outside a marker they mean nothing.
        const stroke = styleOf(el, 'stroke') || '#000000', fill = styleOf(el, 'fill');
        for (const n of [g, ...Array.from(g.getElementsByTagName('*'))]) {
          for (const k of ['style', 'fill', 'stroke']) {
            const v = n.getAttribute(k);
            if (v && v.includes('context-')) {
              n.setAttribute(k, v.replace(/context-stroke/g, stroke).replace(/context-fill/g, fill && fill !== 'none' ? fill : stroke));
            }
          }
        }
        el.parentNode.insertBefore(g, el.nextSibling);
      }
    }
  }

  // ------------------------------------------------------------ markup from outside
  // A symbol's or a Graphic's markup goes into the page as it is (innerHTML), and a drawing file, the clipboard or a
  // sheet brings its own: only plain SVG drawing is let through. Elements that draw, and their presentational
  // attributes; no script, no event handler, no foreignObject, no link, no picture, no style element. No id and no
  // reference at all (use, href, url()), as the editor's own markup has none: an id would take the name of one of the
  // page's own elements (#props, #dlg: the panel and every dialog would stop working), and a <use> of a group of
  // <use>s, a few levels deep, makes every redraw draw a million copies.
  const MK_TAGS = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc']);
  const MK_PROPS = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
    'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'clip-rule',
    'color', 'display', 'visibility', 'overflow', 'font-family', 'font-size', 'font-style', 'font-weight', 'font-variant',
    'font-stretch', 'line-height', 'letter-spacing', 'word-spacing', 'text-anchor', 'text-decoration', 'dominant-baseline',
    'alignment-baseline', 'baseline-shift', 'paint-order', 'vector-effect', 'shape-rendering'];
  const MK_STYLE = new Set(MK_PROPS);
  const MK_ATTRS = new Set(MK_PROPS.concat(['style', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
    'width', 'height', 'points', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust', 'pathLength', 'transform', 'xml:space']));
  const MK_TEXT = new Set(['text', 'tspan', 'title', 'desc']);       // the elements whose text is drawn (or read)
  // The functions a value may use: colours and transforms (no url(): nothing in the markup has an id to point at).
  const FN_OK = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'matrix', 'translate', 'scale', 'rotate', 'skewx', 'skewy']);
  function valueOk(v) {
    if (/[\\<>{}@]|\/\*|javascript:|expression/i.test(v)) return false;
    // each '(' and the name before it (looked for in the few characters before: a long run of letters costs nothing)
    for (let i = v.indexOf('('); i >= 0; i = v.indexOf('(', i + 1)) {
      const fn = /[A-Za-z-]*\s*$/.exec(v.slice(Math.max(0, i - 24), i))[0].trim().toLowerCase();
      if (!FN_OK.has(fn)) return false;
    }
    return true;
  }
  // Whether a declaration's quotes all close: one that does not had a ';' inside a quoted name, which CSS reads as part
  // of the name and not as the end of the declaration (render.js's font rewrite stops at it, as this split does).
  // (No backslash gets this far: valueOk.)
  function quotesClose(s) {
    let q = '';
    for (const ch of s) { if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch; }
    return !q;
  }
  // A style attribute's declarations that may stay (all of them, or null when one may not: the strict check)
  function styleKept(v, strict) {
    const out = [];
    for (const kv of v.split(';')) {
      if (!kv.trim()) continue;
      const i = kv.indexOf(':'), k = i < 0 ? '' : kv.slice(0, i).trim();
      if (MK_STYLE.has(k) && valueOk(kv.slice(i + 1)) && quotesClose(kv)) out.push(kv);
      else if (strict) return null;
    }
    return out.join(';');
  }
  function attrOk(k, v) {
    if (!MK_ATTRS.has(k)) return false;
    if (k === 'style') return styleKept(v, true) !== null;
    return valueOk(v);
  }
  // The characters XML allows (XML 1.0's Char). Any other in a file's markup, as it is or by number (&#11;), would go
  // into the exported SVG and make it a file no program opens.
  const xmlChar = n => n === 9 || n === 10 || n === 13 || (n >= 0x20 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) ||
    (n >= 0x10000 && n <= 0x10ffff);
  const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
  const NOT_XML_ALL = new RegExp(NOT_XML.source, 'g');
  // A character by number that XML and HTML read alike: not one XML does not allow, and not &#x80; to &#x9F;, which
  // HTML (the editor) reads as Windows-1252's (€, “ ”) and XML (the export) as control characters, drawn as nothing.
  const refOk = n => xmlChar(n) && !(n >= 0x80 && n <= 0x9f);
  // XML's own entities, and characters by number; anything else is not markup the editor writes.
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function unent(s) {
    if (NOT_XML.test(s)) return null;
    let bad = false;
    const out = s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);|&/g, (m, e) => {
      if (!e) { bad = true; return m; }
      if (e[0] !== '#') { if (!ENT[e]) bad = true; return ENT[e] || m; }
      const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1);
      if (!refOk(n)) { bad = true; return m; }
      return String.fromCodePoint(n);
    });
    return bad ? null : out;
  }
  // The strict check, on the text itself: drawing elements only, each attribute allowed and quoted ("…"), text with
  // XML's entities only; no comment, CDATA, processing instruction or doctype; between attributes only the spaces
  // both read as spaces (space, tab, line breaks: not a no-break space or a form feed). What passes is read the same
  // way as XML and as HTML (innerHTML), so what was checked is what the page and an exported SVG get.
  function markupOk(m) {
    if (typeof m !== 'string') return false;
    const re = /<(\/?)([A-Za-z][\w:-]*)((?:[ \t\r\n]+[A-Za-z_][\w:.-]*="[^"<]*")*)[ \t\r\n]*(\/?)>|[^<]+/y;
    const open = [];
    re.lastIndex = 0;
    while (re.lastIndex < m.length) {
      const at = re.lastIndex, t = re.exec(m);
      if (!t || t.index !== at) return false;
      if (!t[2]) {                                       // text (and no ']]>': XML does not allow it in text)
        if (unent(t[0]) === null || t[0].includes(']]>')) return false;
        continue;
      }
      const tag = t[2];
      if (t[1]) {                                        // an end tag
        if (t[3] || t[4] || open.pop() !== tag) return false;
        continue;
      }
      if (!MK_TAGS.has(tag) || (open.length && (open[open.length - 1] === 'title' || open[open.length - 1] === 'desc'))) return false;
      const seen = new Set();
      for (const a of t[3].matchAll(/([A-Za-z_][\w:.-]*)="([^"]*)"/g)) {
        const v = unent(a[2]);
        if (seen.has(a[1]) || v === null || !attrOk(a[1], v)) return false;
        seen.add(a[1]);
      }
      if (!t[4]) open.push(tag);
    }
    return !open.length;
  }
  // What XML cannot read, made so: the characters it does not allow left out (as they are, or by number; also the
  // numbers HTML reads otherwise), ']]>' written ']]&gt;'. The rest may still be drawing.
  const readable = m => m.replace(NOT_XML_ALL, '')
    .replace(/&#(x[0-9a-fA-F]+|\d+);/g, (r, e) => refOk(e[0] === 'x' ? parseInt(e.slice(1), 16) : +e) ? r : '')
    .replace(/]]>/g, ']]&gt;');
  // Markup that passes, as it is; else what XML cannot read made readable (as above), if that passes; else, in the
  // page, what is left of it with the rest taken out (read as XML and written again: an element not allowed goes with
  // what it holds, an attribute not allowed, an id for one, alone); in Node (no DOMParser), or what cannot be read,
  // nothing.
  function cleanMarkup(m, DOMParserImpl) {
    if (typeof m !== 'string' || m === '') return '';
    if (markupOk(m)) return m;
    m = readable(m);
    if (markupOk(m)) return m;
    const DP = DOMParserImpl || (typeof DOMParser !== 'undefined' ? DOMParser : null);
    if (!DP) return '';
    const doc = new DP().parseFromString(`<svg xmlns="${SVGNS}" xmlns:xlink="${XLINK}">${m}</svg>`, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || local(root) !== 'svg' || doc.getElementsByTagName('parsererror').length) return '';
    // (a character XML does not allow, if a reader lets one through, is left out here too)
    const node = (n, parent) => {
      if (n.nodeType === 3 || n.nodeType === 4) return MK_TEXT.has(parent) ? esc(n.nodeValue.replace(NOT_XML_ALL, '')) : '';
      if (n.nodeType !== 1 || n.namespaceURI !== SVGNS || !MK_TAGS.has(n.localName)) return '';
      if (parent === 'title' || parent === 'desc') return '';
      const tag = n.localName;
      let a = '';
      for (const at of Array.from(n.attributes)) {
        let v = at.value.replace(NOT_XML_ALL, '');
        if (at.name === 'style') { v = styleKept(v, false); if (!v) continue; }
        else if (!attrOk(at.name, v)) continue;
        a += ` ${at.name}="${esc(v)}"`;
      }
      const body = Array.from(n.childNodes).map(c => node(c, tag)).join('');
      return body ? `<${tag}${a}>${body}</${tag}>` : `<${tag}${a}/>`;
    };
    const out = Array.from(root.childNodes).map(c => node(c, 'svg')).join('');
    return markupOk(out) ? out : '';
  }

  // ------------------------------------------------------------ the library
  // fixes: { id: { pins | drop | add: [[gx, gy], ...] (grid units from the symbol's origin), name, group, hide } }
  function build(svgText, meta, fixes, DOMParserImpl) {
    const DP = DOMParserImpl || (typeof DOMParser !== 'undefined' ? DOMParser : null);
    const doc = new DP().parseFromString(svgText, 'image/svg+xml');
    const syms = Array.from(doc.getElementsByTagNameNS(SVGNS, 'symbol'));
    const byId = {};
    syms.forEach(s => { byId[s.getAttribute('id')] = s; });
    fixes = fixes || {};
    const list = [], seen = {};
    syms.forEach((s, order) => {
      const id = s.getAttribute('id');
      const fx = fixes[id] || {};
      if (fx.hide) return;
      const el = s.cloneNode(true);
      inlineUses(el, byId, doc);
      expandMarkers(el, doc);
      const t = kids(el).find(n => local(n) === 'title');
      const raw = fx.name || (t && t.textContent.trim()) || id;
      const g = geometry(el);
      if (!g) return;
      // Pins in grid units from the origin; fixes use the same frame (check.html lists it).
      let { pins, how } = findPins(g);
      const o = originFor(pins, g.bbox);
      let gp = pins.map(p => [Math.round((p[0] - o[0]) / G), Math.round((p[1] - o[1]) / G)]);
      const same = (a, b) => a[0] === b[0] && a[1] === b[1];
      if (fx.pins) { gp = fx.pins.map(p => p.slice()); how = 'fixed'; }
      if (fx.drop) { const n = gp.length; gp = gp.filter(p => !fx.drop.some(d => same(d, p))); if (gp.length < n) how = 'fixed'; }
      if (fx.add) { for (const p of fx.add) if (!gp.some(q => same(q, p))) { gp.push(p.slice()); how = 'fixed'; } }
      let name = niceName(raw);
      const titled = !!(fx.name || t);
      seen[name] = (seen[name] || 0) + 1;
      if (seen[name] > 1) name += ' ' + seen[name];
      // the sheet's own markup passes as it is; a sheet from elsewhere draws only what is plain drawing
      const body = cleanMarkup(kids(el).map(serialize).join(''), DP);
      list.push({
        id, name, group: fx.group || (titled ? groupOf(raw) : groupOf(raw) === 'Other' ? 'Other' : groupOf(raw)),
        order, how,
        origin: o.map(v => +v.toFixed(5)),
        markup: `<g transform="translate(${+(-o[0]).toFixed(5)},${+(-o[1]).toFixed(5)})">${body}</g>`,
        pins: gp,
        box: [(g.bbox[0] - o[0]) / G, (g.bbox[1] - o[1]) / G, (g.bbox[2] - o[0]) / G, (g.bbox[3] - o[1]) / G].map(v => +v.toFixed(3)),
      });
    });
    list.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.order - b.order);
    const byIdOut = {};
    list.forEach(e => { byIdOut[e.id] = e; });
    return { meta: Object.assign({ builder: BUILDER }, meta || {}), symbols: list, byId: byIdOut };
  }

  SE.symlib = { G, BUILDER, GROUP_ORDER, build, parsePath, parseTransform, mul, ap, findPins, geometry, lattice, niceName, groupOf, inlineUses, expandMarkers, serialize, markupOk, cleanMarkup };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
