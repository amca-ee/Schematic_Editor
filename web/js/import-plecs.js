// PLECS models (.plecs) as drawings: one sheet of the model, the top one or a subsystem's, at a time.
// A model says which terminals its wires join and where they bend, and where each component is and which way it is
// turned, but only a subsystem's terminals have their places in the file. So the terminals of PLECS's own components
// are listed below, with the sheet's symbol for each (or one drawn here); any other component is a box with its
// terminals where its wires come from. PLECS places things on a grid of 5: one grid unit here.
(function (SE) {
  'use strict';
  const I = SE.importer, { nameOf, plain, isSymbol, eng } = I.txt, { lead, rect, sine, winding, source, side, fitSize, widthOf } = I.draw;
  const U = 5;
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);      // (a file may name anything)

  // ------------------------------------------------------------ reading
  // The file is a tree: "Key value" and "Key {" … "}". A node keeps its entries in their order.
  class Node {
    constructor() { this.items = []; }
    get(k) { for (const e of this.items) if (e[0] === k) return e[1]; return undefined; }
    all(k) { return this.items.filter(e => e[0] === k).map(e => e[1]); }
    str(k, d) { const v = this.get(k); return typeof v === 'string' ? v : d == null ? '' : d; }
    nums(k) { return numbers(this.get(k)); }
  }
  const numbers = v => (typeof v === 'string' ? (v.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number).filter(Number.isFinite) : []);
  // What is in quotes in a value, one after the other
  function strings(s) {
    const out = [];
    for (let i = s.indexOf('"'); i >= 0; i = s.indexOf('"', i + 1)) {
      const a = i + 1;
      for (i = a; i < s.length && s[i] !== '"'; i++) if (s[i] === '\\') i++;
      if (i >= s.length) break;
      out.push(s.slice(a, i));
    }
    return out;
  }
  const unescape = s => s.replace(/\\(.)/g, (x, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
  function base64(s) {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', out = [];
    let n = 0, bits = 0;
    for (const c of s) { const i = A.indexOf(c); if (i < 0) continue; n = (n << 6) | i; bits += 6; if (bits >= 8) { bits -= 8; out.push((n >> bits) & 255); n &= (1 << bits) - 1; } }
    return new TextDecoder('utf-8').decode(new Uint8Array(out));
  }
  function valueOf(r) {
    r = r.trim();
    if (r[0] === '{') return strings(r).map(unescape);
    if (!r.includes('"') || r[0] === '[') return r;
    const x = strings(r).join('');
    return /^base64\b/.test(r) ? base64(x) : unescape(x);
  }
  function parse(text) {
    const root = new Node(), stack = [root], L = String(text).split(/\r\n|\r|\n/);
    for (let i = 0; i < L.length;) {
      const t = L[i++].trim();
      if (!t) continue;
      if (t === '}') { if (stack.length > 1) stack.pop(); continue; }
      const m = /^([A-Za-z]\w*)\s*(.*)$/.exec(t);
      if (!m) continue;
      let r = m[2];
      const top = stack[stack.length - 1];
      if (r === '{') { const n = new Node(); top.items.push([m[1], n]); stack.push(n); continue; }
      const parts = [r];
      while (i < L.length && /^\s*"/.test(L[i])) parts.push(L[i++].trim());                 // a long string, in pieces
      r = parts.join('');
      if (r[0] === '[') {
        let open = count(r, '[') - count(r, ']');
        const more = [r];
        while (open > 0 && i < L.length) { const l = L[i++].trim(); more.push(l); open += count(l, '[') - count(l, ']'); }
        r = more.join(' ');
      }
      top.items.push([m[1], valueOf(r)]);
    }
    // (its wires come last: the first half of a file would be parts without them)
    if (stack.length > 1) throw new Error('the file is not complete');
    return root;
  }
  // A number of things as the file has it: a whole one, and no more than can be drawn
  const atMost = (v, max) => { const n = Math.floor(+v); return n > 0 ? Math.min(n, max || 200) : 0; };
  const count = (s, c) => { let n = 0; for (const x of s) if (x === c) n++; return n; };

  // The sheets of a model: { path, name, depth, node, parts }, the top one first, each followed by what is in it.
  function sheetsOf(root) {
    const out = [];
    const walk = (node, name, depth, path) => {
      const sch = node instanceof Node && node.get('Schematic');
      if (sch instanceof Node) {
        const comps = sch.all('Component').filter(c => c instanceof Node);
        out.push({ name, path, depth, node: sch, top: node, parts: comps.length });
        for (const c of comps) sub(c, depth + 1, path);
      }
    };
    const sub = (c, depth, path) => {
      const name = c.str('Name').replace(/\s+/g, ' ').trim(), at = path.concat(name);
      if (c.get('Schematic')) walk(c, name, depth, at);
      const conf = c.get('Configurations');
      if (conf instanceof Node) {                      // Name, Schematic, Name, Schematic, …
        let n = '';
        for (const [k, v] of conf.items) {
          if (k === 'Name') n = String(v);
          else if (k === 'Schematic' && v instanceof Node) { const w = new Node(); w.items.push(['Schematic', v]); walk(w, `${name}: ${n}`, depth, path.concat(`${name}: ${n}`)); }
        }
      }
    };
    for (const [k, v] of root.items) if ((k === 'Plecs' || k === 'Library') && v instanceof Node) walk(v, v.str('Name') || 'Model', 0, []);
    return out;
  }

  // ------------------------------------------------------------ components
  // Everything is in the component's own frame, as PLECS stores it (Direction up, not Flipped), in grid units.
  // A kind gives: t, its terminals { number: [x, y, dx, dy, min] }: where the pin goes, the way out of the component
  // there, and how near to the component's middle the pin may come when a wire bends sooner; and either the sheet's
  // symbol (lib, r, m, to: { terminal: the symbol's pin }) or draw(P), P the pins' places.
  const TWO = (a, b) => ({ 1: [0, -4, 0, -1, a || 4], 2: [0, 4, 0, 1, b || a || 4] });
  const VERT = { 1: [0, -4], 2: [0, 4] };
  const L = (...v) => ['l', v];
  // (the sheet's R, L and C have leads of a fixed length: with a pin nearer, or further out, they are drawn here)
  const plates = () => ({ t: TWO(0.6), lib: 'g8210', to: VERT, box: [-2, -0.6, 2, 0.6], draw: P => [L(-2, -0.6, 2, -0.6), L(-2, 0.6, 2, 0.6), L(0, P[1][1], 0, -0.6), L(0, 0.6, 0, P[2][1])] });
  const swap = q => ['b', q[1].map((v, i) => q[1][i ^ 1])];                                  // a winding laid along x
  const dot = (x, y, fill) => ['c', x, y, 0.25, 0.25, { fill: fill !== false }];
  const frameOf = c => c.frame || [-3, -3, 3, 3];
  // Leads from the pins to the body, with arrowheads at the inputs
  const leadsTo = (b, P, t, inputs) => [].concat(...Object.keys(t).filter(k => P[k] && (P[k][0] < b[0] || P[k][0] > b[2] || P[k][1] < b[1] || P[k][1] > b[3])).map(k => {
    const [, , dx, dy] = t[k], p = P[k], e = dx ? [dx < 0 ? b[0] : b[2], p[1]] : [p[0], dy < 0 ? b[1] : b[3]];
    return lead(p[0], p[1], e[0], e[1], inputs && inputs.includes(+k) && Math.hypot(p[0] - e[0], p[1] - e[1]) >= 0.7);
  }));
  // A box as it lies on the sheet: its width and height there
  const sizeOf = (b, c) => (c && c.r % 2 ? [b[3] - b[1], b[2] - b[0]] : [b[2] - b[0], b[3] - b[1]]);
  const middle = (b, text, size, c) => { const [w, h] = sizeOf(b, c); return ['t', (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, text, { size: fitSize(text, w - 0.8, h - 0.6, size || 2.8222) }]; };
  const glyph = (b, D) => ['u', (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, D];

  // A block with one input (1) and one output (2), with a text or a drawing in it, or its value (vi)
  function siso(c, inside, o) {
    const b = frameOf(c), t = { 1: [0, b[3] + 1, 0, 1, b[3]], 2: [0, b[1] - 1, 0, -1, -b[1]] };
    return block(c, b, t, [1], inside, o);
  }
  function block(c, b, t, inputs, inside, o) {
    return Object.assign({ t, box: b, block: true, draw: P => [rect(b[0], b[1], b[2], b[3])].concat(leadsTo(b, P, t, inputs), typeof inside === 'string' ? [middle(b, inside, 0, c)] : inside || []) }, o);
  }
  // A block with one output (1), on the right, and its inputs (2, 3, …) on the left
  function miso(c, n, inside, marks) {
    const h = Math.max(3, n), b = [-3, -h, 3, h], t = { 1: [4, 0, 1, 0, 3] }, ins = [], D = [].concat(inside || []);
    for (let i = 0; i < n; i++) {
      const y = 2 * i - (n - 1);
      t[i + 2] = [-4, y, -1, 0, 3]; ins.push(i + 2);
      const s = marks && marks[i];
      if (s === '+' || s === '-') D.push([s, -2.2, y, 0.7]);
      else if (s) D.push(['t', -2.2, y, s, { size: 2.1167 }]);
    }
    return block(c, b, t, ins, D);
  }
  // A source of a signal: one output (1), upwards
  const gen = (c, inside, o) => { const b = frameOf(c); return block(c, b, { 1: [0, b[1] - 1, 0, -1, -b[1]] }, [], inside, o); };
  const WAVES = {
    pulse: ['l', [-2.4, 1.4, -1.6, 1.4, -1.6, -1.4, 0, -1.4, 0, 1.4, 1.6, 1.4, 1.6, -1.4, 2.4, -1.4]],
    step: ['l', [-2.4, 1.4, 0, 1.4, 0, -1.4, 2.4, -1.4]],
    triangle: ['l', [-2.4, 1.4, -1.2, -1.4, 0, 1.4, 1.2, -1.4, 2.4, 1.4]],
    saturation: ['l', [-2.4, 1.5, -1.2, 1.5, 1.2, -1.5, 2.4, -1.5]],
    ramp: ['l', [-2.2, 1.5, 2.2, -1.5]],
    table: ['l', [-2.2, 1.5, -1, 0.9, 0.2, -0.6, 1.2, -0.9, 2.2, -1.5]],
  };
  const RELAY = [['l', [-2.4, 1.4, 0.8, 1.4, 0.8, -1.4]], ['l', [-0.8, 1.4, -0.8, -1.4, 2.4, -1.4]]];
  const tokens = s => String(s || '').replace(/^\s*\[|\]\s*$/g, '').split(/[\s,;]+/).filter(Boolean);
  // How many signals or wires a (de)multiplexer has: a number, or a list of widths
  function widthsOf(c) {
    const w = c.p('Width'), n = /^\s*\[/.test(w) ? tokens(w).length : /^\s*\d+\s*$/.test(w) ? +w : 0;
    return Math.max(atMost(n), c.most - 1, 1);
  }
  function mux(c) {
    const n = widthsOf(c), t = { 1: [0, -1, 0, -1, 0] }, w = n;
    for (let i = 0; i < n; i++) t[i + 2] = [2 * i - (n - 1), 1, 0, 1, 0];
    return { t, box: [-w, -0.3, w, 0.3], draw: P => [['l', [-w, -0.3, w, -0.3, w, 0.3, -w, 0.3], { fill: true }]].concat(Object.keys(P).map(k => L(P[k][0], P[k][1], P[k][0], 0))) };
  }
  // A tag (From, Goto): a triangle, its name beside it
  function tag(c, from) {
    const s = from ? -1 : 1;
    return { t: { 1: [0, s * 2, 0, s, 0.8] }, name: c.p('Tag'), away: true, box: [-0.8, -0.8, 0.8, 0.8], always: true,
      draw: P => [['l', [-0.8, 0.8, 0.8, 0.8, 0, -0.8], { close: true }], L(P[1][0], P[1][1], 0, s * 0.8)] };
  }
  const port = d => () => ({ t: { 1: [0, 0, 0, d, 0] }, lib: 'se:terminal', to: { 1: [0, 0] }, away: true, always: true });

  // ---- semiconductors, as the sheet draws them; its gates are at the source's height, PLECS's in the middle
  const DIODE = [L(-1, -1, 1, -1, 0, 1, -1, -1), L(-1, 1, 1, 1)];
  const antiparallel = [L(0, -3, 2, -3, 2, 3, 0, 3), L(1, 1, 3, 1, 2, -1, 1, 1), L(1, -1, 3, -1)];
  const igbt = d => ({ t: Object.assign(TWO(3), { 3: [-5, 0, -1, 0, 2.8] }), box: [-2.6, -4, d ? 3 : 0, 4],
    draw: P => [L(0, P[1][1], 0, -2, -2, -0.6), L(-2, 0.6, 0, 2, 0, P[2][1]), ['h', -0.5, 1.65, 0.82, 0.57], L(-2, -2, -2, 2), L(-2.6, -2, -2.6, 2), L(P[3][0], 0, -2.6, 0)].concat(d ? antiparallel : []) });
  const mosfet = d => ({ t: Object.assign(TWO(3), { 3: [-5, 0, -1, 0, 2.8] }), box: [-2.6, -4, d ? 3 : 0, 4],
    draw: P => [L(0, P[1][1], 0, -1.4, -2, -1.4), L(-2, 0, 0, 0, 0, P[2][1]), L(-2, 1.4, 0, 1.4), ['h', -1.9, 0, -1, 0], L(-2, -2, -2, -1), L(-2, -0.5, -2, 0.5), L(-2, 1, -2, 2), L(-2.6, -2, -2.6, 2), L(P[3][0], 0, -2.6, 0)].concat(d ? antiparallel : []) });
  // A source with its control input on the right
  const src = (kind, unit, o) => c => {
    o = o || {};
    const up = kind === 'up', t = up ? { 1: [0, 4, 0, 1, 2.6], 2: [0, -4, 0, -1, 2.6] } : TWO(2.6);
    if (o.ctl) t[3] = [4, 0, 1, 0, 2.6];
    return { t, unit, box: [-2, -4, 2, 4], draw: P => source(kind, up ? P[2][1] : P[1][1], 0, up ? P[1][1] : P[2][1], o).concat(P[3] && c.used.has(3) ? lead(P[3][0], 0, 2, 0, true) : []) };
  };
  const meter = (letter, D) => c => ({ t: Object.assign(TWO(2.6), { 3: [4, 0, 1, 0, 2] }), box: [-2, -4, 2, 4],
    draw: P => [['c', 0, 0, 2, 2], L(0, P[1][1], 0, -2), L(0, 2, 0, P[2][1]), ['t', 0, 0, letter, { size: 2.8222 }]].concat(D, c.used.has(3) ? [L(2, 0, P[3][0], 0)] : []) });
  const pole = (cross, closed) => c => ({ t: Object.assign(TWO(2.4), { 3: [4, 0, 1, 0, 1.2] }), box: [-0.4, -4, 1.6, 4],
    draw: P => [L(0, P[2][1], 0, 2), ['c', 0, 1.8, 0.2, 0.2], closed && closed(c) ? L(0, -1.7, 0, 1.6) : L(0, -1.7, 1.7, 1.6), L(0, -1.7, 0, P[1][1])].concat(
      cross ? [L(-0.4, 2.4, 0.4, 1.6), L(-0.4, 1.6, 0.4, 2.4)] : [], c.used.has(3) ? [['l', [0.9, 0, P[3][0], 0], { dash: true }]] : []) });

  // Transformers: the windings of one side above, those of the other below, in the frame they are stored in; a
  // winding's first terminal has the dot, unless its polarity or its number of turns is negative (one sign: for all).
  function transformer(c) {
    const w = numbers(c.p('Windings')), turns = tokens(c.p('n')), t = {}, W = [], pol = c.p('Polarity').replace(/[^+-]/g, '');
    const N = [atMost(w[0] == null ? 1 : w[0], 40) || 1, atMost(w[1] == null ? 1 : w[1], 40)];
    let k = 1, i = 0;
    for (const s of [0, 1]) for (let j = 0; j < N[s]; j++, i++) {
      const x = (j - (N[s] - 1) / 2) * 8, y = s ? 2 : -2, d = s ? 1 : -1;
      t[k++] = [x - 3, y, 0, d, 1.4]; t[k++] = [x + 3, y, 0, d, 1.4];
      W.push({ x, d, neg: /^-/.test(turns[i] || '') !== ((pol[i] || (pol.length === 1 ? pol : '+')) === '-'), a: k - 2 });
    }
    const all = W.map(v => v.x), x0 = Math.min(...all) - 3, x1 = Math.max(...all) + 3;
    return { t, value: ratio(turns), of: ['n'], box: [x0, -2, x1, 2], shifts: [[0, 0], [-1, 0], [1, 0]],
      draw: P => [].concat(L(x0, -0.15, x1, -0.15), L(x0, 0.15, x1, 0.15)).length ? [L(x0, -0.15, x1, -0.15), L(x0, 0.15, x1, 0.15)].concat(...W.map(v => [
        swap(winding(v.d * 1.4, v.x - 3, v.x + 3, -v.d, 4)), L(v.x - 3, v.d * 1.4, v.x - 3, P[v.a][1]), L(v.x + 3, v.d * 1.4, v.x + 3, P[v.a + 1][1]), dot(v.x + (v.neg ? 3.5 : -3.5), v.d * 1.1)])) : [] };
  }
  // Numbers of turns as a ratio, 12 : 5; a reversed winding is seen by its dot
  const ratio = a => a.map(v => short(v.replace(/^-/, ''))).join(' : ');
  // Windings side by side on one core, terminals 2k - 1 and 2k at winding k
  function coupled(c) {
    const n = c.p('Windings').trim() || '2';
    if (n === '2') return coupled2();
    if (n !== '3') return null;
    const X = [4, 0, -4], t = {};
    X.forEach((x, i) => { t[2 * i + 1] = [x, -4, 0, -1, 3.2]; t[2 * i + 2] = [x, 4, 0, 1, 3.2]; });
    return { t, box: [-4, -4, 4, 4], draw: P => [].concat(...[1.8, 2.2, -1.8, -2.2].map(x => [L(x, -3, x, 3)]), ...X.map((x, i) => [
      winding(x, -3.2, 3.2, i ? 1 : -1, 4), dot(x + (i ? -0.6 : 0.6), -3.2), L(x, P[2 * i + 1][1], x, -3.2), L(x, 3.2, x, P[2 * i + 2][1])])) };
  }
  const coupled2 = () => ({ t: { 1: [2, -4, 0, -1, 3.2], 2: [2, 4, 0, 1, 3.2], 3: [-2, -4, 0, -1, 3.2], 4: [-2, 4, 0, 1, 3.2] }, box: [-2, -4, 2, 4],
    draw: P => [L(-0.2, -3, -0.2, 3), L(0.2, -3, 0.2, 3), winding(2, -3.2, 3.2, -1, 4), winding(-2, -3.2, 3.2, 1, 4), dot(2.6, -3.2), dot(-2.6, -3.2),
      L(2, P[1][1], 2, -3.2), L(2, 3.2, 2, P[2][1]), L(-2, P[3][1], -2, -3.2), L(-2, 3.2, -2, P[4][1])] });

  function sum(c) {
    const s = c.p('Inputs').trim(), list = /^\d+$/.test(s) ? '+'.repeat(Math.min(+s, 40)) : s.replace(/[^+\-|]/g, '');
    if (c.p('IconShape') !== '2') return rows(c, list || '++', list.replace(/\|/g, '').length === 1 ? 'Σ' : '');
    return round(c, list || '|++', []);
  }
  // A block with an input for each sign of a list ('|' leaves a place free in the round one only)
  function rows(c, list, text) {
    list = list.replace(/\|/g, '');
    return miso(c, Math.max(1, list.length), text ? [['t', 0.6, 0, text, { size: 3.6 }]] : [], list.split(''));
  }
  // The round one: its inputs above, on the left and below, in this order
  function round(c, list, D) {
    const sign = (ch, x, y) => (ch === '+' || ch === '-' ? [ch, x, y, 0.7] : ['t', x, y, ch, { size: 2.1167 }]);
    const R = 1.6, t = { 1: [4, 0, 1, 0, R] }, ways = [[0, -1], [-1, 0], [0, 1]], S = [];
    let k = 2;
    // (one alone comes from the left, two from above and below)
    const L3 = list.length === 1 ? `|${list}|` : list.length === 2 && !list.includes('|') ? `${list[0]}|${list[1]}` : list;
    L3.split('').slice(0, 3).forEach((ch, i) => {
      if (ch === '|') return;
      const [x, y] = ways[i];
      t[k++] = [x * 4, y * 4, x, y, R];
      S.push(x ? sign(ch, -2.5, -0.9) : sign(ch, 0.9, y * 2.5));
    });
    return { t, box: [-R, -R, R, R], draw: P => [['c', 0, 0, R, R]].concat(D, S, ...Object.keys(P).map(q => {
      if (t[q]) { const [, , x, y] = t[q]; return lead(P[q][0], P[q][1], x * R, y * R, +q > 1); }
      // (one more than there are places: where its wire comes from, with its sign)
      const w = c.t[q], ch = list.replace(/\|/g, '')[+q - 2];
      return w && ch && ch !== ' ' ? [sign(ch, w[2] ? w[2] * 2.5 : w[0] + 0.9, w[2] ? w[1] - 0.9 : w[3] * 2.5)] : [];
    })) };
  }
  function product(c) {
    const s = c.p('Inputs').trim(), list = /^\d+$/.test(s) ? '*'.repeat(Math.min(+s, 40)) : s.replace(/[^*/|]/g, '') || '**';
    const times = x => ['l', [x - 0.7, -0.7, x + 0.7, 0.7]], back = x => ['l', [x - 0.7, 0.7, x + 0.7, -0.7]];
    const signs = list.replace(/\*/g, list.includes('/') ? '×' : ' ').replace(/\//g, '÷'), cross = [times(0), back(0)];
    if (c.p('IconShape') === '2') return round(c, signs, cross);
    return list.includes('/') ? rows(c, signs, '') : withDraw(rows(c, signs, ''), cross);
  }
  const withDraw = (K, D) => { const d = K.draw; K.draw = P => d(P).concat(D); return K; };
  const REL = ['=', '≠', '<', '≤', '≥', '>'], LOGIC = ['AND', 'OR', 'NAND', 'NOR', 'XOR', 'NOT'];
  const TRIG = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2'], MATH = ['u²', '√u', 'exp', 'ln', 'uᵛ', 'mod', 'rem'], ROUND = ['floor', 'ceil', 'round', 'fix'];
  const pick = (list, v, d) => list[+v - 1] || d;
  function polynomial(s) {
    const a = tokens(s);
    if (!a.length || a.length > 4 || !a.every(v => Number.isFinite(+v))) return null;
    const terms = a.map((v, i) => { const n = a.length - 1 - i, x = +v; return x === 0 ? '' : (n && Math.abs(x) === 1 ? (x < 0 ? '-' : '') : short(v)) + (n > 1 ? `s^${n}` : n ? 's' : ''); }).filter(Boolean);
    return terms.join('+').replace(/\+-/g, '-') || '0';
  }
  function transfer(c) {
    const n = polynomial(c.p('Numerator')), d = polynomial(c.p('Denominator'));
    const long = n && d ? `${/[+-]/.test(n.slice(1)) ? `(${n})` : n}/${/[+-]/.test(d.slice(1)) ? `(${d})` : d}` : '';
    const b = frameOf(c);
    return siso(c, '', { value: long && widthOf(long.replace(/\^/g, ''), 2.9) < b[2] - b[0] ? long : 'H(s)', vi: true, raw: true });
  }
  // A number without the noise of its last digits, if that is all that goes; anything else as typed
  const short = v => { v = String(v).replace(/\s+/g, ' ').trim(); const n = Number(v), t = String(+n.toPrecision(12)); return v !== '' && Number.isFinite(n) && Math.abs(+t - n) <= 1e-14 * Math.abs(n) ? t : v; };
  // The value of a block in it, if there is room; else what it is in it, and the value outside
  function withValue(K, c, b, v, what) {
    const room = sizeOf(b, c)[0] - 0.4;
    if (widthOf(v, 2.8222) <= room) return Object.assign(K, { value: v, vi: true });
    const d = K.draw;
    return Object.assign(K, { value: v, show: v.length <= 16, draw: P => d(P).concat([middle(b, what, 0, c)]) });
  }
  // It rests on its second input, unless on is set
  function signalSwitch(c, ctl, on) {
    const b = frameOf(c), t = { 1: [0, b[1] - 1, 0, -1, -b[1]], 2: [-1, b[3] + 1, 0, 1, b[3]], 3: [1, b[3] + 1, 0, 1, b[3]] };
    if (ctl) t[4] = [b[0] - 1, 0, -1, 0, -b[0]];
    return block(c, b, t, ctl ? [2, 3, 4] : [2, 3], [L(0, b[1], 0, -1.6, on ? -1 : 1, 1.3), L(-1, b[3], -1, 1.7), L(1, b[3], 1, 1.7), dot(-1, 1.7, false), dot(1, 1.7, false)].concat(ctl ? [['l', [b[0], 0, -0.6, 0], { dash: true }]] : []));
  }
  // A block with inputs side by side below and one output above: the outputs after the inputs in their numbers
  function table(c, n, text) {
    const b = frameOf(c), t = {};
    for (let i = 0; i < n; i++) t[i + 1] = [2 * i - (n - 1), b[3] + 1, 0, 1, b[3]];
    t[n + 1] = [0, b[1] - 1, 0, -1, -b[1]];
    return block(c, b, t, Object.keys(t).map(Number).slice(0, n), [middle(b, text)]);
  }

  function scope(c) { const n = Math.max(atMost(c.node.str('Axes')), c.most, 1), h = Math.max(3, n), b = [-3, -h, 3, h], t = {}; for (let i = 0; i < n; i++) t[i + 1] = [-4, 2 * i - (n - 1), -1, 0, 3]; return block(c, b, t, Object.keys(t).map(Number), [glyph(b, [['l', [-2.2, -1.8, 2.2, -1.8, 2.2, 1.8, -2.2, 1.8], { close: true }], sine(0, 0, 3.4, 1)])]); }
  // A reference or a sink of heat: bars like the ground's, or a triangle
  const sink = bars => ({ t: { 1: [0, -2, 0, -1, 1] }, box: [-1.6, -1, 1.6, 1], draw: P => [L(0, P[1][1], 0, 0)].concat(bars ? [L(-1.6, 0, 1.6, 0), L(-1, 0, -1.6, 0.8), L(0, 0, -0.6, 0.8), L(1, 0, 0.4, 0.8)] : [['l', [-1.2, 0, 1.2, 0, 0, 1.4], { close: true }]]) });
  // Something on a shaft from the left (1) to the right (2)
  const across = (b, D) => ({ t: { 1: [-4, 0, -1, 0, -b[0]], 2: [4, 0, 1, 0, b[2]] }, box: b, draw: P => D.concat([L(P[1][0], 0, b[0], 0), L(b[2], 0, P[2][0], 0)]) });
  const spring = () => across([-2.4, -1, 2.4, 1], [L(-2.4, 0, -2, -1, -1.2, 1, -0.4, -1, 0.4, 1, 1.2, -1, 2, 1, 2.4, 0)]);
  const damper = () => across([-1.4, -1.4, 1.4, 1.4], [L(1.4, -1.4, -1.4, -1.4, -1.4, 1.4, 1.4, 1.4), L(0.2, -1, 0.2, 1), L(0.2, 0, 1.4, 0)]);
  // A sensor or a source on a shaft, its signal above: a sensor's dot is at its first flange, a source's arrow points
  // there; without a second flange it holds on to the frame of reference.
  const round3 = (letter, src) => c => {
    const t = { 1: [-4, 0, -1, 0, 2], 2: [0, -4, 0, -1, 2], 3: [4, 0, 1, 0, 2] }, fixed = c.p('SecondFlange') === '1' && !c.used.has(3);
    if (fixed) delete t[3];
    return { t, box: [-4, -2, 4, 2], draw: P => [['c', 0, 0, 2, 2], L(P[1][0], 0, -2, 0)].concat(
      src ? [['t', 0, -0.5, letter, { size: 2.4 }], L(1.1, 1, -0.7, 1), ['h', -1.2, 1, -1, 0]] : [['t', 0, 0, letter, { size: 2.8222 }], dot(-2.6, -0.7)],
      fixed ? [L(2, 0, 2.8, 0), L(2.8, -1.4, 2.8, 1.4), L(2.8, -0.8, 3.6, -1.4), L(2.8, 0.2, 3.6, -0.4), L(2.8, 1.2, 3.6, 0.6)] : [L(2, 0, P[3][0], 0)],
      !c.used.has(2) ? [] : src ? lead(0, P[2][1], 0, -2, true) : [L(0, -2, 0, P[2][1])]) };
  };

  const KINDS = {
    Resistor: () => ({ t: TWO(2), lib: 'use3315', to: VERT, unit: 'Ω', v: 'R', box: [-1, -2, 1, 2], draw: P => [rect(-1, -2, 1, 2), L(0, P[1][1], 0, -2), L(0, 2, 0, P[2][1])] }),
    Inductor: () => ({ t: TWO(3.2), lib: 'g6472', to: VERT, unit: 'H', v: 'L', box: [0, -3.2, 1, 3.2], draw: P => [winding(0, -3.2, 3.2, 1, 4), L(0, P[1][1], 0, -3.2), L(0, 3.2, 0, P[2][1])] }),
    Capacitor: () => Object.assign(plates(), { unit: 'F', v: 'C' }),
    SatInductor: () => ({ t: TWO(3.6), box: [-1.6, -4, 1.6, 4], draw: P => [winding(0, -3.2, 3.2, 1, 4), L(0, P[1][1], 0, -3.2), L(0, 3.2, 0, P[2][1]), L(-1.6, 2.6, -0.9, 2.6, 1.3, -2.6, 2, -2.6)] }),
    VarInductor: c => ({ t: TWO(3.6), box: [-1.6, -4, 1.6, 4], draw: P => [winding(0, -3.2, 3.2, 1, 4), L(0, P[1][1], 0, -3.2), L(0, 3.2, 0, P[2][1]), L(-1.4, 2.4, 1.9, -2.4), ['h', 2.05, -2.62, 0.566, -0.824]] }),
    Diode: () => ({ t: TWO(1), lib: 'g13419', r: 2, to: { 1: [0, 4], 2: [0, -4] }, box: [-1, -3, 1, 3], draw: P => [L(0, P[1][1], 0, P[2][1])].concat(DIODE) }),
    Thyristor: () => ({ t: Object.assign(TWO(1), { 3: [2, 2, 1, 0, 1.4] }), lib: 'g10763', r: 2, m: true, to: { 1: [0, 4], 2: [0, -4], 3: [2, -2] }, box: [-1, -3, 1, 3],
      draw: P => [L(0, P[1][1], 0, P[2][1])].concat(DIODE, [L(0, 1, 1, 2, P[3][0], 2)]) }),
    Igbt: () => igbt(false), IgbtWithDiode: () => igbt(true), Mosfet: () => mosfet(false), MosfetWithDiode: () => mosfet(true),
    Switch: pole(false), ManualSwitch: pole(false, c => c.p('s') === '2'), Breaker: pole(true),
    DCVoltageSource: src('dc', 'V'), ACVoltageSource: src('ac', 'V'), VoltageSource: src('dc', 'V', { ctl: true }),
    DCCurrentSource: src('up', 'A'), ACCurrentSource: src('up', 'A', { wave: true }), CurrentSource: src('up', 'A', { ctl: true }),
    Voltmeter: meter('V', [['+', 1, -2.8, 0.7]]), Ammeter: meter('A', [['h', 0, 3.5, 0, 1]]),
    Ground: () => ({ t: { 1: [0, -1, 0, -1, 1] }, lib: 'g9386', to: { 1: [0, -1] } }),
    Port: port(-1), HeatPort: port(-1), MagneticPort: port(-1), RotationalPort: port(-1), TranslationalPort: port(-1), Input: port(-1), Output: port(1),
    Label: c => Object.assign(port(-1)(), { name: c.p('Tag') || c.name }), From: c => tag(c, true), Goto: c => tag(c, false),
    Transformer: transformer, MutInductor: coupled,
    SignalMux: mux, SignalDemux: mux, WireMux: mux, NanostepMux: mux, NanostepDemux: mux, EventMux: mux, EventDemux: mux, ThermalMux: mux, MagneticMux: mux, RotationalMux: mux, TranslationalMux: mux,
    Trigger: () => ({ t: {}, box: [-3, -1.6, 3, 1.6], block: true, draw: () => [rect(-3, -1.6, 3, 1.6), ['t', 0, 0, 'Trigger', { size: 2.1167 }]] }), Enable: () => ({ t: {}, box: [-3, -1.6, 3, 1.6], block: true, draw: () => [rect(-3, -1.6, 3, 1.6), ['t', 0, 0, 'Enable', { size: 2.1167 }]] }),
    Sum: sum, Product: product,
    Gain: c => { const v = short(c.p('K')), fits = v.length <= 4; return { t: { 1: [0, 5, 0, 1, 3.4], 2: [0, -5, 0, -1, 3.4] }, value: v, vi: fits, show: true, box: [-3.2, -3.4, 3.2, 3.4],
      draw: P => [['l', [-3.2, 3.4, 3.2, 3.4, 0, -3.4], { close: true }], ...lead(0, P[1][1], 0, 3.4, P[1][1] > 4), L(0, -3.4, 0, P[2][1])].concat(fits ? [] : [['t', 0, 1, 'K', { size: 2.8222 }]]) }; },
    Constant: c => {
      // as wide as its number needs, away from its output
      const b = frameOf(c).slice(), v = short(c.p('Value')), w = widthOf(v, 2.8222) + 0.8, over = Math.min(3, w - sizeOf(b, c)[0]);
      if (over > 0) { if (c.r % 2) b[3] += Math.ceil(over); else { b[0] -= Math.ceil(over / 2); b[2] += Math.ceil(over / 2); } }
      return withValue(gen(Object.assign({}, c, { frame: b })), c, b, v, 'C');
    },
    Function: c => { const v = c.p('f(u)') || c.p('Expression') || 'f(u)'; return withValue(siso(c), c, frameOf(c), v, 'f(u)'); },
    Integrator: c => {
      // its input, the reset and the initial condition from outside side by side; the state port at its side
      const b = frameOf(c), t = { 2: [0, b[1] - 1, 0, -1, -b[1]] }, ins = [1];
      let k = 3;
      if (+c.p('ExternalReset') > 1) ins.push(k++);
      if (c.p('InitialConditionSource') === '2') ins.push(k++);
      ins.forEach((q, i) => { t[q] = [2 * i - (ins.length - 1), b[3] + 1, 0, 1, b[3]]; });
      if (c.p('ShowStatePort') === '2') t[k] = [b[0] - 1, 0, -1, 0, -b[0]];
      return block(c, b, t, ins, '1/s');
    }, DiscreteIntegrator: c => siso(c, pick(['T/(z−1)', 'Tz/(z−1)', 'T(z+1)/\n2(z−1)'], c.p('IntegrationMethod') || 1, 'Σ T')), TransferFunction: transfer,
    Delay: c => {
      const n = c.p('N').trim() || '1';
      return /^\d{1,3}$/.test(n) ? siso(c, 'z⁻' + n.replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d])) : siso(c, 'z⁻ᴺ', { value: 'N: ' + short(n), of: ['N'], show: true });
    }, Memory: c => siso(c, 'Mem'), ZeroOrderHold: c => siso(c, 'ZOH'), Abs: c => siso(c, '|u|'), Signum: c => siso(c, 'sgn'),
    Saturation: c => siso(c, [glyph(frameOf(c), [WAVES.saturation])], { value: `${short(c.p('LowerLimit'))} … ${short(c.p('UpperLimit'))}`, of: ['LowerLimit', 'UpperLimit'] }), Relay: c => siso(c, [glyph(frameOf(c), RELAY)]),
    Lookup1D: c => siso(c, [glyph(frameOf(c), [WAVES.table])]), RateLimiter: c => siso(c, [glyph(frameOf(c), [WAVES.ramp])]),
    Rounding: c => siso(c, pick(ROUND, c.p('Operation'), 'round')), EdgeDetection: c => siso(c, pick(['↑', '↓', '↕'], c.p('Direction') || 1, 'Edge')),
    ConstantRelationalOperator: c => { const op = pick(REL, c.p('Operator'), '?'); return withValue(siso(c), c, frameOf(c), `${op} ${short(c.p('Threshold'))}`, op); },
    RelationalOperator: c => { const b = frameOf(c), e = [b[3] + 1, b[3]], t = { 1: [-1, e[0], 0, 1, e[1]], 2: [1, e[0], 0, 1, e[1]], 3: [0, b[1] - 1, 0, -1, -b[1]] }; return block(c, b, t, [1, 2], [middle(b, pick(REL, c.p('Operator'), '?'), 3.6), ['c', -1.8, b[3] - 0.6, 0.18, 0.18, { fill: true }]]); },
    LogicalOperator: c => { const op = pick(LOGIC, c.p('Operator'), 'Logic'); return miso(c, op === 'NOT' ? 1 : Math.max(atMost(c.p('Inputs')), c.most - 1, 1), [middle([-3, -3, 3, 3], op)]); },
    MinMax: c => miso(c, Math.max(atMost(c.p('Inputs')), c.most - 1, 1), [middle([-3, -3, 3, 3], pick(['min', 'max'], c.p('Operation') || 1, 'min/\nmax'))]),
    Trigonometry: c => (c.p('Operator') === '7' ? null : siso(c, pick(TRIG, c.p('Operator'), 'trig'))),
    Math: c => miso(c, /^[567]$/.test(c.p('Operator')) ? 2 : 1, [middle([-3, -3, 3, 3], pick(MATH, c.p('Operator'), 'f(u)'))]),
    PulseGenerator: c => gen(c, [glyph(frameOf(c), [WAVES.pulse])]), Step: c => gen(c, [glyph(frameOf(c), [WAVES.step])], c.shown('Before') || c.shown('After') ? { value: `${short(c.p('Before'))} → ${short(c.p('After'))}${c.shown('Time') ? ` at ${short(c.p('Time'))}` : ''}`, of: ['Before', 'After', 'Time'] } : {}), TriangleGenerator: c => gen(c, [glyph(frameOf(c), [WAVES.triangle])]),
    SineGenerator: c => gen(c, [glyph(frameOf(c), [sine(0, 0, 4.6, 1.5)])]), Clock: c => gen(c, 't'), PlecsProbe: c => gen(c.frame ? c : Object.assign({}, c, { frame: [-2.5, -4, 2.5, 3] }), 'Probe'),
    Scope: scope, NanostepScope: scope, NanostepProbe: c => gen(c, 'Probe'),
    SignalSwitch: c => { return signalSwitch(c, true); },
    ManualSignalSwitch: c => signalSwitch(c, false, c.p('SwitchState') === '1'), Lookup2D: c => table(c, 2, '2D\ntable'), Lookup3D: c => table(c, 3, '3D\ntable'),
    PeriodicAverage: c => miso(c, 1, [middle([-3, -3, 3, 3], 'Avg')]), PeriodicImpulseAverage: c => miso(c, 1, [middle([-3, -3, 3, 3], 'Impulse\navg')]),
    Offset: c => withValue(siso(c), c, frameOf(c), 'u + ' + short(c.p('Offset') || c.p('offset') || '0'), 'u + c'), SignalSelector: c => siso(c, 'Select'), CombinatorialLogic: c => siso(c, 'Truth\ntable'), DiscreteTransferFunction: c => siso(c, 'H(z)'), Monoflop: c => siso(c, '1-shot'), DataType: c => siso(c, 'Cast'),
    SwitchLossCalculator: c => gen(c, 'Loss\ncalc.'), Display: c => { const b = frameOf(c); return block(c, b, { 1: [b[0] - 1, 0, -1, 0, -b[0]] }, [1], '0.00'); },
    XYPlot: c => { const b = frameOf(c); return block(c, b, { 1: [b[0] - 1, 1, -1, 0, -b[0]], 2: [b[0] - 1, -1, -1, 0, -b[0]] }, [1, 2], [glyph(b, [['l', [-2.2, -1.8, 2.2, -1.8, 2.2, 1.8, -2.2, 1.8], { close: true }], ['b', [-1.4, 1.2, -1.9, 0, 0.6, -2.4, 1.4, -1.2, 1.9, 0, -0.6, 2.4, -1.4, 1.2]]])]); },
    CScript: c => {
      // a list of widths is a terminal for each, a number one for all; the outputs come after the inputs
      const terms = k => { const v = c.p(k); return /^\s*\[/.test(v) ? atMost(tokens(v).length) : v.trim() === '0' ? 0 : 1; };
      const n = terms('NumInputs'), m = Math.max(terms('NumOutputs'), c.most - n, 0), h = Math.max(3, n, m), b = c.frame || [-4, -h, 4, h], t = {}, ins = [];
      for (let i = 0; i < n; i++) { t[i + 1] = [b[0] - 1, 2 * i - (n - 1), -1, 0, -b[0]]; ins.push(i + 1); }
      for (let i = 0; i < m; i++) t[n + i + 1] = [b[2] + 1, 2 * i - (m - 1), 1, 0, b[2]];
      return block(c, b, t, ins, 'C-Script');
    },
    Comparator: () => ({ t: { 1: [-1, 5, 0, 1, 3.4], 2: [1, 5, 0, 1, 3.4], 3: [0, -5, 0, -1, 3.4] }, box: [-3.2, -3.4, 3.2, 3.4],
      draw: P => [['l', [-3.2, 3.4, 3.2, 3.4, 0, -3.4], { close: true }], ...lead(P[1][0], P[1][1], -1, 3.4, true), ...lead(P[2][0], P[2][1], 1, 3.4, true), L(0, -3.4, 0, P[3][1]), ['+', -1, 2.2, 0.7], ['-', 1, 2.2, 0.7]] }),
    // thermal and magnetic
    ThermalResistor: () => ({ t: TWO(3), box: [-1, -4, 1, 4], unit: 'K/W', v: 'Rth', draw: P => [rect(-0.9, -2, 0.9, 2), L(0, P[1][1], 0, -2), L(0, 2, 0, P[2][1])] }),
    ThermalCapacitor: () => Object.assign(plates(), { unit: 'J/K', v: 'Cth' }), HeatFlowMeter: meter('W', [['h', 0, 3.5, 0, 1]]),
    ConstantTemperature: () => ({ t: TWO(2.6), unit: '°C', v: 'T', box: [-2, -4, 2, 4], draw: P => source('dc', P[1][1], 0, P[2][1]) }),
    ConstantTemperatureGnd: () => ({ t: { 1: [0, -4, 0, -1, 2.6] }, unit: '°C', v: 'T', box: [-2, -4, 2, 3.4], draw: P => source('dc', P[1][1], 0, 2.6).concat([L(-1.6, 2.6, 1.6, 2.6), L(-1, 2.6, -1.6, 3.4), L(0, 2.6, -0.6, 3.4), L(1, 2.6, 0.4, 3.4)]) }),
    AmbientTemperature: () => sink(false), ThermalGround: () => sink(true), RotationalReference: () => sink(true), TranslationalReference: () => sink(true),
    MagneticPermeance: () => ({ t: TWO(3), box: [-1, -4, 1, 4], draw: P => [rect(-0.9, -2, 0.9, 2), L(0, P[1][1], 0, -2), L(0, 2, 0, P[2][1]), dot(1.5, -2.4)] }),
    MagneticResistance: () => ({ t: TWO(3), box: [-1, -4, 1, 4], draw: P => [rect(-0.9, -2, 0.9, 2), L(0, P[1][1], 0, -2), L(0, 2, 0, P[2][1])] }),
    MagneticInterface: c => ({ value: ratio(tokens(c.p('n'))), of: ['n'], t: { 1: [-3, -3, -1, 0, 0.8], 2: [-3, 3, -1, 0, 0.8], 3: [0, -5, 0, -1, 3.4], 4: [0, 5, 0, 1, 3.4] }, box: [-1, -4, 1, 4],
      draw: P => [L(0, P[3][1], 0, P[4][1]), ['h', 0, Math.max(P[3][1], -4.3), 0, -1], winding(-0.2, -2.4, 2.4, 1, 4), L(P[1][0], -3, -0.2, -3, -0.2, -2.4), L(P[2][0], 3, -0.2, 3, -0.2, 2.4), dot(-1, (c.p('Polarity') === '2') !== /^\s*\[?\s*-/.test(c.p('n')) ? 2.2 : -2.2)] }),
    // mechanical
    RotationalSpring: () => spring(), TranslationalSpring: () => spring(), RotationalDamper: () => damper(), TranslationalDamper: () => damper(),
    Inertia: () => across([-1.8, -3, 1.8, 3], [rect(-1.8, -3, 1.8, 3), L(-1.2, -3, -1.2, 3), L(1.2, -3, 1.2, 3)]), Mass: () => across([-3, -2.4, 3, 2.4], [rect(-3, -2.4, 3, 2.4), ['t', 0, 0, 'm', { size: 2.8222 }]]),
    RotationalFriction: () => across([-2.6, -1.6, 2.6, 1.6], [rect(-2.6, -1.6, 2.6, 1.6), ['t', 0, 0, 'Friction', { size: 1.7 }]]), TranslationalFriction: () => across([-2.6, -1.6, 2.6, 1.6], [rect(-2.6, -1.6, 2.6, 1.6), ['t', 0, 0, 'Friction', { size: 1.7 }]]),
    Gear: () => across([-1.4, -3.4, 1.4, 3], [rect(-1.2, -1.2, -0.2, 3), rect(0.2, -3.4, 1.2, 1.2)]),
    AngleSensor: round3('θ'), RotationalSpeedSensor: round3('ω'), TorqueSensor: round3('τ'), PositionSensor: round3('x'), TranslationalSpeedSensor: round3('v'), ForceSensor: round3('F'),
    ControlledTorque: round3('τ', true), ControlledForce: round3('F', true), ControlledRotationalSpeed: round3('ω', true), ControlledTranslationalSpeed: round3('v', true),
    ThreePhaseVoltageSource: c => ({ t: { 1: [4, -2, 1, 0, 2], 2: [4, 0, 1, 0, 2.4], 3: [4, 2, 1, 0, 2], 4: [-4, 0, -1, 0, 2.4] }, box: [-2.4, -2.4, 2.4, 2.4], v: 'V', unit: 'V',
      draw: P => [['c', 0, 0, 2.4, 2.4], ['u', 0, 0, [sine(0, 0, 2.6, 0.9)]], L(P[1][0], -2, 1.33, -2), L(P[2][0], 0, 2.4, 0), L(P[3][0], 2, 1.33, 2)].concat(c.used.has(4) ? [L(P[4][0], 0, -2.4, 0)] : []) }),
    ThreePhaseMeter: c => { const b = [-2, -4, 3, 4], t = { 1: [-3, -2, -1, 0, 2], 2: [-3, 0, -1, 0, 2], 3: [-3, 2, -1, 0, 2], 4: [4, -2, 1, 0, 3], 5: [4, 0, 1, 0, 3], 6: [4, 2, 1, 0, 3], 7: [-1, -5, 0, -1, 4], 8: [1, -5, 0, -1, 4], 9: [0, 5, 0, 1, 4] }; for (const k of [7, 8, 9]) if (!c.used.has(k)) delete t[k]; return block(c, b, t, [], [middle(b, 'V, I\n3~', 2.4)]); },
  };
  // Words for the kinds that are boxes, where the type's own name is long
  const WORDS = { CScript: 'C-Script', FsmBlock: 'State\nmachine', DataType: 'Cast', Lookup2D: '2D\ntable', Lookup3D: '3D\ntable', DiscreteTransferFunction: 'H(z)', StateSpace: 'State\nspace', CombinatorialLogic: 'Truth\ntable',
    SwitchLossCalculator: 'Loss\ncalc.', PeriodicAverage: 'Avg', PeriodicImpulseAverage: 'Impulse\navg', DiscreteMean: 'Mean', FourierSeries: 'Fourier', Offset: '+ offset', Monoflop: '1-shot', XYPlot: 'XY\nplot', Display: '0.00', Dll: 'DLL', FMU: 'FMU',
    HitCrossing: 'Hit\ncrossing', ToFile: 'To file', FromFile: 'From file', SignalSelector: 'Select', WireSelector: 'Select', Assertion: 'Assert' };
  // Short forms for blocks of PLECS's library that are too small for their names
  const SHORT = { 'Total Harmonic Distortion': 'THD', 'Transport Delay': 'e⁻ˢᵀ', Quantizer: 'Quant' };
  const words = s => own(WORDS, s) || s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
  // Words on as many lines as a width (grid units) takes at a size
  function wrap(s, w, size) {
    const out = [];
    for (const l of String(s).split('\n')) {
      let cur = '';
      for (const x of l.split(/\s+/)) { if (cur && widthOf(cur + ' ' + x, size) > w) { out.push(cur); cur = x; } else cur = cur ? cur + ' ' + x : x; }
      if (cur) out.push(cur);
    }
    return out.join('\n');
  }

  // A subsystem's own icon, when it is made of plain lines, circles and texts (PLECS draws it from a small program:
  // one that computes anything is left, and the block has its name inside instead).
  function maskIcon(code) {
    if (String(code || '').length > 20000) return null;
    code = String(code || '').replace(/--[^\n]*/g, '').replace(/local\s+IconLib\s*=\s*require\s*\([^)]*\)/g, '').replace(/%[^\n']*(?=\n|$)/g, '');
    if (!code.trim() || /\b(if|for|while|function|local|require|Dialog|return|repeat)\b/.test(code)) return null;
    const D = [], re = /(?:Icon\s*:\s*|IconLib\s*\.\s*)?([A-Za-z_]\w*)\s*\(/g;
    let m, last = 0;
    while ((m = re.exec(code))) {
      if (code.slice(last, m.index).replace(/[\s;]/g, '')) return null;
      const end = closing(code, re.lastIndex - 1);
      if (end < 0) return null;
      const a = args(code.slice(re.lastIndex, end));
      re.lastIndex = last = end + 1;
      const px = v => v / U;
      if (m[1] === 'color' || m[1] === 'linewidth') continue;
      if ((m[1] === 'line' || m[1] === 'patch') && Array.isArray(a[0]) && Array.isArray(a[1]) && a[0].length === a[1].length && a[0].length > 1) D.push(['l', [].concat(...a[0].map((x, i) => [px(x), px(a[1][i])])), m[1] === 'patch' ? { close: true } : {}]);
      else if (m[1] === 'circle' && a.length >= 3 && a.slice(0, 3).every(Number.isFinite)) D.push(['c', px(a[0]), px(a[1]), px(a[2]), px(a[2])]);
      else if (m[1] === 'text' && typeof a[2] === 'string' && Number.isFinite(a[0]) && Number.isFinite(a[1])) D.push(['t', px(a[0]), px(a[1]), a[2], { size: 2.4, grow: false }]);
      else if (m[1] === 'text' && typeof a[0] === 'string') D.push(['t', 0, 0, a[0], { size: 2.8222 }]);
      else if (own(ICONS, m[1].toLowerCase()) && a.length === 2 && a.every(v => v === 0)) { const [K, P] = ICONS[m[1].toLowerCase()]; D.push(...K.draw(P)); } else return null;
    }
    return D.length && !code.slice(last).replace(/[\s;]/g, '') ? D : null;
  }
  // Icons that such a program may take from PLECS's own collection, at (0, 0)
  const TRANS = { 1: [0, -4], 2: [0, 4], 3: [-4, 0] };
  const ICONS = { mosfetd: [mosfet(true), TRANS], mosfetdiode: [mosfet(true), TRANS], igbtd: [igbt(true), TRANS], igbtdiode: [igbt(true), TRANS], diode: [KINDS.Diode(), { 1: [0, -4], 2: [0, 4] }] };
  function closing(s, i) {
    let d = 0, q = '';
    for (; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if ('([{'.includes(c)) d++; else if (')]}'.includes(c) && --d === 0) return i;
    }
    return -1;
  }
  // Arguments: numbers, lists of numbers, texts; null for what is none of these
  function args(s) {
    const out = [];
    let d = 0, q = '', cur = '';
    const push = () => { out.push(arg(cur.trim())); cur = ''; };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { cur += c; if (c === '\\') cur += s[++i] || ''; else if (c === q) q = ''; } else if (c === '"' || c === "'") { q = c; cur += c; } else if (c === ',' && !d) push(); else { if ('([{'.includes(c)) d++; if (')]}'.includes(c)) d--; cur += c; }
    }
    if (cur.trim()) push();
    return out;
  }
  function arg(s) {
    const str = /^(["'])([\s\S]*)\1$/.exec(s);
    if (str) return unescape(str[2]);
    if (/^[[{][^=]*[\]}]$/.test(s)) { const a = s.slice(1, -1).split(/\s*,\s*|\s+/).filter(Boolean).map(Number); return a.every(Number.isFinite) ? a : null; }
    return s !== '' && Number.isFinite(+s) ? +s : null;
  }

  const libName = c => c.node.str('SrcComponent').split(/(?<!\\)\//).pop().replace(/\\n/g, ' ').replace(/\\(.)/g, '$1').replace(/\s+/g, ' ').trim();

  // A subsystem, a library's component or another model: its frame, its terminals and what is written in it
  function framed(c) {
    const T = c.node.all('Terminal').filter(n => n instanceof Node), b = c.frame, t = {}, inputs = [];
    T.forEach((n, i) => {
      const p = n.nums('Position').map(v => sane(v / U));
      if (p.length < 2) return;
      const d = own({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }, n.str('Direction')) || side(b, p);
      const e = d[0] ? (d[0] < 0 ? -b[0] : b[2]) : d[1] < 0 ? -b[1] : b[3], at = p[0] * d[0] + p[1] * d[1];
      // (PLECS has them a hair outside the frame: here a lead of one step, unless the wire bends sooner)
      const a = at > e + 0.01 ? Math.ceil(at - 0.01) : at;
      t[i + 1] = [d[0] ? d[0] * a : p[0], d[1] ? d[1] * a : p[1], d[0], d[1], Math.min(a, e)];
      if (n.str('Type') === 'Input') inputs.push(i + 1);
    });
    const D = [], from = c.src || c.node, lib = c.type === 'Reference' ? libName(c) : '', amp = opAmp(lib, b, t);
    let icon = amp || maskIcon(from.str('MaskDisplay'));
    if (!amp && (from.str('MaskIconFrame') !== 'off' || !icon)) D.push(rect(b[0], b[1], b[2], b[3]));
    // (PLECS leaves this icon as it is however the block is turned)
    if (icon && from.str('MaskIconRotates') === 'off') icon = [['u', 0, 0, icon]];
    // of two terminals at one place (a choice of the block's) only the one in use is there
    for (const k of Object.keys(t)) if (!c.used.has(+k) && Object.keys(t).some(q => q !== k && t[q] && SE.same(t[q], t[k]) && (c.used.has(+q) || +q < +k))) delete t[k];
    const wide = sizeOf(b, c)[0], way = k => Math.round(SE.xform([t[k][2], t[k][3]], c.r, c.m)[0]), arrows = v => v.replace(/->/g, '→ ');
    const show = c.node.str('Show') === 'on', bare = v => v.replace(/\s+/g, '').replace(/\d+$/, '').toLowerCase();
    // a library's block says what it is; a copy that only has a number of its own (HB2 of HB1), its name
    const same = !lib || bare(c.name) === bare(lib) && show;
    // words that do not fit are left out: the block has its name beside it, or only its ports
    const fits = (v, w) => !!v.trim() && v.trim().split(/\s+/).every(q => widthOf(q, 1.5) <= w - 0.6);
    let text = '', names = null, inner = b, named = null;
    const mid = show && c.node.str('LabelPosition') === 'none';       // PLECS writes its name in it
    if (!icon) {
      names = from.get('MaskDisplay') ? null : portNames(from);
      if (names && !Object.values(names).some(Boolean)) names = null;
      // the names of its ports at its terminals, as PLECS shows them, if they fit
      const len = s => (names ? Math.max(0, ...Object.keys(t).filter(k => way(k) === s).map(k => widthOf(names[k] || '', 1.7))) : 0);
      if (names && (len(-1) + len(1) + 1.2 > wide || len(0) > 4)) names = null;
      if (!names) { if (same) named = c.name; else text = arrows(lib); }
    }
    if (mid && !amp) { named = c.name; text = ''; }
    if (named && names) {
      // (between those of its ports, as much room on both sides, so that it is in the middle)
      const near = (x, y) => Math.max(0, ...Object.keys(t).filter(k => names[k] && t[k][2] === x && t[k][3] === y).map(k => (way(k) ? widthOf(names[k], 1.7) + 0.4 : 1.6)));
      const a = Math.max(near(-1, 0), near(1, 0)), e = Math.max(near(0, -1), near(0, 1));
      inner = [b[0] + a, b[1] + e, b[2] - a, b[3] - e];
    }
    if (named && !fits(arrows(named), inner[2] > inner[0] && inner[3] - inner[1] > 1.2 ? sizeOf(inner, c)[0] : 0)) named = null;
    if (text && !fits(text, wide)) text = own(SHORT, lib) || '';
    return { t, box: b, block: true, inner: named ? inner : null, name: named ? arrows(named) : undefined, beside: !named && (mid || !icon && !names && !text), draw(P) {
      const Q = Object.assign({}, P);
      if (amp) delete Q[4];
      const out = D.concat(icon || [], leadsTo(b, Q, t, inputs));
      if (amp && P[4]) out.push(L(P[4][0], P[4][1], P[4][0], b[3] * (b[2] - P[4][0]) / (b[2] - b[0])));
      if (text) out.push(middle(b, wrap(text.replace(/\s+/g, ' ').trim(), wide - 0.8, 2.4), 2.4, c));
      if (names) for (const k of Object.keys(t)) if (names[k]) { const [, , dx, dy] = t[k], p = P[k]; out.push(['t', dx ? (dx < 0 ? b[0] : b[2]) - dx * 0.4 : p[0], dy ? (dy < 0 ? b[1] : b[3]) - dy * 0.3 : p[1], names[k], { size: 1.7, dir: [-dx, -dy] }]); }
      return out;
    } };
  }
  // The amplifiers of PLECS's library, whose icon is not in the model: + and - at the left, the output at the right (the
  // reference below)
  function opAmp(lib, b, t) {
    const m = /^(Lim\. )?Op-Amp\d*$/.exec(lib), is = (k, x, y) => t[k] && t[k][2] === x && (y == null || t[k][1] === y);
    if (!m || !is(1, -1) || !is(2, -1) || !is(3, 1, 0) || t[1][1] >= t[2][1] || Math.abs(b[1] + b[3]) > 1e-6 || (t[4] && t[4][3] !== 1)) return null;
    const D = [['l', [b[0], b[3], b[0], b[1], b[2], 0], { close: true }], ['+', b[0] + 1.2, t[1][1], 0.8], ['-', b[0] + 1.2, t[2][1], 0.8]];
    if (m[1]) D.push(['l', [-2, 1, -1.4, 1, -0.6, -1, 0, -1]]);
    return D;
  }
  // The names of a subsystem's ports by terminal: the port with Index n is terminal n
  function portNames(node) {
    const tn = node.get('TerminalNames'), out = {};
    if (Array.isArray(tn)) { tn.forEach((s, i) => { out[i + 1] = String(s).replace(/\s+/g, ' ').trim(); }); return out; }
    const sch = node.get('Schematic');
    if (!(sch instanceof Node)) return null;
    for (const q of sch.all('Component')) if (q instanceof Node && /Port$|^Input$|^Output$/.test(q.str('Type'))) { const i = q.all('Parameter').find(p => p instanceof Node && p.str('Variable') === 'Index'); if (i) out[+i.str('Value')] = q.str('Show') === 'off' ? '' : q.str('Name').replace(/\s+/g, ' ').trim(); }
    return Object.keys(out).length ? out : null;
  }

  // ------------------------------------------------------------ the drawing
  const R = { up: 0, right: 1, down: 2, left: 3 };
  const STYLE = { Signal: { color: '@muted' }, HeatPipe: { color: '@current2' }, Magnetic: { color: '@accent' }, Rotational: { color: '@current3' }, Translational: { color: '@current3' } };
  const FRAMES = new Set(['Subsystem', 'ConfigurableSubsystem', 'Reference', 'ModelReference']), AREAS = new Set(['HeatSink', 'TaskFrame']);

  // A way on the sheet in the component's own frame
  const inward = (p, c) => { let q = p; for (let i = 0; i < c.r; i++) q = [q[1], -q[0]]; return [(c.m ? -q[0] : q[0]) + 0, q[1] + 0]; };

  function byPath(top, model, path) {
    if (!top || model || !/^\.\//.test(path)) return null;
    let node = top;
    for (const s of path.slice(2).split(/(?<!\\)\//)) {
      const sch = node.get('Schematic'), name = unescape(s);
      node = sch instanceof Node && sch.all('Component').find(q => q instanceof Node && q.str('Name') === name);
      if (!node) return null;
    }
    return node;
  }

  const sane = v => { if (Math.abs(v) < 1e6) return v; throw new Error('the places of its parts are out of range'); };

  // moved: pins that lay on another net's wire, and how far out they are now (see the end)
  function drawSheet(sheet, opts, moved, pass) {
    moved = moved || new Map(); pass = pass || 0;
    const B = I.builder(opts), report = { parts: 0, boxes: [], off: 0 }, node = sheet.node;
    const byName = new Map();
    const at = p => p.map(v => sane(Math.round(v / U * 100) / 100));
    for (const n of node.all('Component')) {
      if (!(n instanceof Node)) continue;
      const params = new Map(n.all('Parameter').filter(p => p instanceof Node).map(p => [p.str('Variable'), p]));
      const pos = at(n.nums('Position')), turned = n.str('Flipped') === 'on', f = n.nums('Frame').map(v => sane(v / U));
      const c = { node: n, type: n.str('Type'), name: n.str('Name'), pos: pos.length === 2 ? pos : [0, 0], m: turned, r: ((own(R, n.str('Direction')) || 0) + (turned ? 2 : 0)) % 4,
        p: k => (params.has(k) ? params.get(k).str('Value') : ''), shown: k => params.has(k) && params.get(k).str('Show') === 'on', showing: () => [...params.keys()].filter(k => params.get(k).str('Show') === 'on' && params.get(k).str('Value').trim()),
        frame: null, used: new Set(), most: 0, ends: {}, off: /^Disabled/i.test(n.str('CommentOut')) };          // (off: commented out)
      // the frame is as it lies on the sheet, unlike the terminals: turned back into the component's own frame
      if (f.length === 4 && f[2] - f[0] > 0.5 && f[3] - f[1] > 0.5) { const u = inward([f[0], f[1]], c), v = inward([f[2], f[3]], c); c.frame = [Math.min(u[0], v[0]), Math.min(u[1], v[1]), Math.max(u[0], v[0]), Math.max(u[1], v[1])]; }
      // another component of this model, by its path: its icon and its ports
      if (c.type === 'ModelReference') c.src = byPath(opts.top, n.str('SrcModel'), n.str('SrcComponent'));
      byName.set(c.name, c);
    }

    // the wires as paths: from a terminal or a point, over their bends, to a terminal or a point
    const paths = [], up = new Map(), find = k => { while (up.get(k) !== k) k = up.get(k); return k; };
    const end = (n, side) => {
      const c = byName.get(n.str(side + 'Component')), t = +n.str(side + 'Terminal');
      if (!c || !(t > 0) || t > 999) return null;
      c.used.add(t); c.most = Math.max(c.most, t);
      return { c, t };
    };
    let id = 0;
    // the signals of a sheet with a circuit in it are drawn as the sheet's control lines; a control scheme's are lines
    const power = node.all('Connection').some(n => n instanceof Node && n.str('Type') === 'Wire');
    for (const n of node.all('Connection')) {
      if (!(n instanceof Node)) continue;
      const net = 'n' + id++, from = end(n, 'Src');
      up.set(net, net);
      const walk = (b, start) => {
        const v = b.nums('Points'), pts = [];
        for (let i = 0; i + 1 < v.length; i += 2) pts.push(at([v[i], v[i + 1]]));
        const dst = b.str('DstComponent') ? end(b, 'Dst') : null, kids = b.all('Branch').filter(k => k instanceof Node);
        if (dst || pts.length) paths.push({ net, type: n.str('Type'), from: start, pts, to: dst });
        const last = pts.length ? { p: pts[pts.length - 1] } : start;
        for (const k of kids) walk(k, last);
        return last;
      };
      walk(n, from);
    }
    // two connections at one terminal are one net
    const termNet = new Map();
    for (const q of paths) for (const e of [q.from, q.to]) {
      if (!e || !e.c) continue;
      const k = e.c.name + '\n' + e.t;
      if (termNet.has(k)) { const a = find(termNet.get(k)), b = find(q.net); if (a !== b) up.set(a, b); } else termNet.set(k, q.net);
      if (!e.c.ends[e.t]) e.c.ends[e.t] = [];
    }
    const netAt = (c, t) => { const k = c.name + '\n' + t; return termNet.has(k) ? find(termNet.get(k)) : null; };

    // what each component is drawn as, and where its terminals are
    const comps = [...byName.values()];
    const back = (c, p) => inward([p[0] - c.pos[0], p[1] - c.pos[1]], c);
    const forth = (c, p) => { const q = SE.xform(p, c.r, c.m); return [q[0] + c.pos[0], q[1] + c.pos[1]]; };
    // where a component's wires go from each terminal: the next point (or the component there), and the one after
    for (const q of paths) {
      const chain = [q.from, ...q.pts.map(p => ({ p })), q.to].filter(Boolean);
      const see = (a, b, d) => { if (a && a.c && b) a.c.ends[a.t].push({ next: b, after: d }); };
      see(chain[0], chain[1], chain[2]);
      if (chain.length > 1) see(chain[chain.length - 1], chain[chain.length - 2], chain[chain.length - 3]);
    }
    for (const c of comps) {
      if (FRAMES.has(c.type) && c.frame) c.K = framed(c);
      else if (own(KINDS, c.type)) c.K = KINDS[c.type](c);
      if (AREAS.has(c.type)) {                          // (its wires end at its edge)
        const t = c.frame ? framed(c).t : {};
        for (const q of Object.values(t)) if (q[2]) q[0] = q[2] * q[4]; else q[1] = q[3] * q[4];
        c.K = { area: true, t };
      }
      if (c.K) c.t = Object.assign({}, c.K.t);
    }
    const pointOf = e => (e.p ? e.p : e.c.t && e.c.t[e.t] ? forth(e.c, e.c.t[e.t]) : e.c.pos);
    for (const c of comps) if (c.K && c.K.shifts) shiftTo(c);
    // terminals nothing is known of: on the side their wire comes from
    for (const c of comps) {
      const b = frameOf(c).slice();
      if (!c.K) { c.t = {}; c.box = true; }
      const guess = [];
      for (const t of [...c.used].sort((x, y) => x - y)) if (!c.t[t]) {
        const g = inferred(c, t, b);
        while (guess.some(q => q[1][2] === g[2] && q[1][3] === g[3] && Math.abs(g[2] ? q[1][1] - g[1] : q[1][0] - g[0]) < 0.5)) g[g[2] ? 1 : 0] += 2;
        guess.push([t, g]);
      }
      for (const [t, g] of guess) c.t[t] = g;
      if (!c.K) {
        for (const g of Object.values(c.t)) { if (g[2]) { b[1] = Math.min(b[1], g[1] - 1); b[3] = Math.max(b[3], g[1] + 1); } else { b[0] = Math.min(b[0], g[0] - 1); b[2] = Math.max(b[2], g[0] + 1); } }
        for (const g of Object.values(c.t)) { const e = g[2] ? (g[2] < 0 ? -b[0] : b[2]) : g[3] < 0 ? -b[1] : b[3]; if (g[2]) g[0] = g[2] * (e + 1); else g[1] = g[3] * (e + 1); g[4] = e; }
        const text = words(c.type);
        c.K = { t: c.t, box: b, block: true, draw: P => [rect(b[0], b[1], b[2], b[3])].concat(leadsTo(b, P, c.t), [middle(b, wrap(text, sizeOf(b, c)[0] - 0.6, 2.1167), 2.4, c)]) };
        report.boxes.push(`${c.name.replace(/\s+/g, ' ')} (${words(c.type).replace(/\s+/g, ' ')})`);
      } else if (guess.length && c.K.draw && !c.K.area) {
        const K = c.K, d = K.draw;
        c.extra = guess.map(g => g[0]);
        K.draw = P => d(P).concat(leadsTo(K.box, Object.fromEntries(c.extra.map(k => [k, P[k]])), c.t));
      }
    }
    // the pins: at their places, or nearer when a wire bends sooner, or two components stand closer
    for (const c of comps) { c.P = {}; for (const k of Object.keys(c.t)) { const [x, y, dx, dy, min] = c.t[k]; c.P[k] = { a: x * dx + y * dy, cross: dx ? y : x, dx, dy, min }; } }
    const place = (c, t) => { const q = c.P[t]; return q.dx ? [q.dx * q.a, q.cross] : [q.cross, q.dy * q.a]; };
    for (const c of comps) for (const k of Object.keys(c.ends)) for (const e of c.ends[k]) {
      const q = c.P[k];
      if (!q || !e.next.p) continue;
      const l = back(c, e.next.p), a = l[0] * q.dx + l[1] * q.dy;
      if (a < q.a) q.a = Math.max(q.min, a);
    }
    for (const c of comps) for (const k of Object.keys(c.ends)) for (const e of c.ends[k]) {
      const q = c.P[k], o = e.next.c && e.next.c.P[e.next.t];
      if (!q || !o || e.next.c === c) continue;
      const l = back(c, forth(e.next.c, place(e.next.c, e.next.t))), a = l[0] * q.dx + l[1] * q.dy, w = SE.xform([o.dx, o.dy], e.next.c.r, e.next.c.m), v = SE.xform([q.dx, q.dy], c.r, c.m);
      if (Math.abs((q.dx ? l[1] : l[0]) - q.cross) > 1e-6 || v[0] * w[0] + v[1] * w[1] > -0.5) continue;      // they do not face each other
      let over = q.a - a;
      if (over <= 1e-6) continue;
      const mine = q.a - Math.ceil(over / 2) >= q.min && o.a - Math.floor(over / 2) >= o.min ? Math.ceil(over / 2) : Math.min(over, q.a - q.min); q.a -= mine; over -= mine;
      if (over > 1e-6) o.a = Math.max(o.min, o.a - over);
    }

    for (const c of comps) for (const k of Object.keys(c.P)) if (moved.has(c.name + '\n' + k)) c.P[k].a = moved.get(c.name + '\n' + k);

    // the parts
    for (const c of comps) {
      report.parts++;
      if (c.off) report.off++;
      const K = c.K, P = {};
      for (const k of Object.keys(c.P)) P[k] = place(c, k);
      c.at = {};
      for (const k of Object.keys(P)) c.at[k] = forth(c, P[k]);
      if (K.area) { area(c); continue; }
      const o = { x: c.pos[0], y: c.pos[1] };
      if (c.off) o.color = o.labelColor = '@muted';
      labels(c, K, o);
      if (K.lib && Object.keys(P).every(k => Math.abs(c.P[k].a - (c.t[k][0] * c.t[k][2] + c.t[k][1] * c.t[k][3])) < 1e-6) && !c.extra) {
        const ks = Object.keys(K.to), S = B.libSym(K.lib, ks.map(k => K.to[k]));
        if (S) {
          const nets = [];
          S.order.forEach((i, j) => { nets[i] = netAt(c, ks[j]); });
          B.part(Object.assign(o, { sym: S.id, r: c.m ? c.r - (K.r || 0) : c.r + (K.r || 0), m: c.m !== !!K.m }), nets);
          continue;
        }
      }
      const ks = Object.keys(P);
      let draw = null;
      try { draw = K.draw && K.draw(P); } catch (e) {           // (settings it cannot have, in a damaged file: a box, not the end of the import)
        const b = K.box || frameOf(c);
        draw = [rect(b[0], b[1], b[2], b[3])].concat(leadsTo(b, P, c.t));
        report.boxes.push(`${c.name.replace(/\s+/g, ' ')} (${words(c.type).replace(/\s+/g, ' ')})`);
      }
      if (!draw) draw = [['c', 0, 0, 0.4, 0.4]].concat(ks.length > 1 ? ks.map(k => L(P[k][0], P[k][1], 0, 0)) : []);
      B.part(Object.assign(o, { sym: B.own({ name: c.type === 'Reference' ? libName(c) : words(c.type).replace(/\s+/g, ' '), pins: ks.map(k => P[k]), draw, box: K.box, inner: K.inner || (K.vi ? K.box : null) }, c.r, c.m) }), ks.map(k => netAt(c, k)));
    }
    // and the wires between them (grey where they only join what is commented out)
    const segs = [], live = new Set(), dead = new Set();
    for (const q of paths) for (const e of [q.from, q.to]) if (e && e.c) (e.c.off ? dead : live).add(find(q.net));
    for (const n of live) dead.delete(n);
    for (const q of paths) {
      const net = find(q.net), chain = [q.from, ...q.pts.map(p => ({ p })), q.to].filter(Boolean);
      if (dead.has(net)) B.style(net, STYLE.Signal); else if (own(STYLE, q.type) && (power || q.type !== 'Signal')) B.style(net, STYLE[q.type]);
      if (!q.to || !q.from) for (const e of [chain[0], chain[chain.length - 1]]) if (e.p && !paths.some(o => o !== q && o.net === q.net && o.from && o.from.p && SE.same(o.from.p, e.p))) B.keep(e.p, net);
      for (let i = 1; i < chain.length; i++) run(chain[i - 1], chain[i], net);
    }
    function run(a, b, net) {
      const p = a.p || a.c.at[a.t], q = b.p || b.c.at[b.t];
      if (!p || !q || SE.same(p, q)) return;
      const seg = (u, v) => { segs.push([u, v, net]); B.seg(u, v, net); };
      if (Math.abs(p[0] - q[0]) < 1e-6 || Math.abs(p[1] - q[1]) < 1e-6) { seg(p, q); return; }
      // not in line: out of a terminal along its lead, then across
      const e = a.c ? a : b.c ? b : null, d = e ? SE.xform([e.c.P[e.t].dx, e.c.P[e.t].dy], e.c.r, e.c.m) : [1, 0], from = e === b ? q : p, to = e === b ? p : q;
      const m = Math.abs(d[0]) > 0.5 ? [to[0], from[1]] : [from[0], to[1]];
      seg(p, m); seg(m, q);
    }

    // a heat sink or a task's frame: a dashed frame behind what is on it
    function area(c) {
      const b = c.frame;
      if (!b) return;
      const u = forth(c, [b[0], b[1]]), v = forth(c, [b[2], b[3]]), heat = c.type === 'HeatSink';
      B.item({ t: 'box', x: Math.min(u[0], v[0]), y: Math.min(u[1], v[1]), w: Math.abs(u[0] - v[0]), h: Math.abs(u[1] - v[1]), fill: 'none', stroke: c.off ? '@muted' : heat ? '@current2' : '@line', dash: true });
      for (const k of Object.keys(c.at)) { const n = netAt(c, k); if (n != null) B.keep(c.at[k], n); }
      const lp = c.node.str('LabelPosition');
      if (c.node.str('Show') === 'on' && c.name && lp !== 'none') {
        const text = nameOf(c.name), n = text.split('\n').length - 1, lh = B.doc.font.size * 1.25 / SE.G, x = [Math.min(u[0], v[0]), Math.max(u[0], v[0])], y = [Math.min(u[1], v[1]), Math.max(u[1], v[1])], mid = (y[0] + y[1]) / 2 + 0.75 - n * lh / 2;
        B.item(Object.assign({ t: 'text', text }, lp === 'east' ? { x: x[1] + 0.6, y: mid } : lp === 'west' ? { x: x[0] - 0.6, y: mid, anchor: 'end' } : { x: (x[0] + x[1]) / 2, y: /^north/.test(lp) ? y[0] - 0.9 - n * lh : y[1] + 2.4, anchor: 'middle' }));
      }
    }
    function labels(c, K, o) {
      const show = c.node.str('Show') === 'on' && c.node.str('LabelPosition') !== 'none' || K.always || K.inner || K.beside;
      const name = K.name != null ? K.name : c.name;
      o.name = nameOf(name);
      if (!show) o.showName = false;
      if (K.inner) o.ni = true;
      if (K.block || (!isSymbol(name) && !/^[A-Za-z]{1,3}\d{1,3}[A-Za-z]?$/.test(name))) o.nameItalic = false;
      // the side PLECS has the name on; a port's and a tag's: away from its wire
      const lp = c.node.str('LabelPosition'), s = /^north/.test(lp) ? 'above' : /^south/.test(lp) ? 'below' : /east$/i.test(lp) ? 'right' : /west$/i.test(lp) ? 'left' : null;
      if (K.away) { const t = c.t[1], d = SE.xform([t[2], t[3]], c.r, c.m); o.ls = d[0] > 0.5 ? 'left' : d[0] < -0.5 ? 'right' : d[1] > 0 ? 'above' : 'below'; } else if (s && !K.vi) o.ls = s;
      else if (s) o.ls = s;
      // its value: what is written in it, or its main parameter, with the others that PLECS shows if there is room
      const key = K.v || { DCVoltageSource: 'V', ACVoltageSource: 'V', DCCurrentSource: 'I', ACCurrentSource: 'I' }[own(KINDS, c.type) ? c.type : ''];
      if (K.value != null) {
        const v = short(K.value);
        if (K.vi) o.vi = true; else if (!K.show && !(K.of && K.of.some(c.shown))) o.showValue = false;
        o.value = K.raw ? v : plain(v);
      } else if (key && c.p(key)) {
        const v = c.p(key).trim(), n = Number(v);
        o.value = v !== '' && Number.isFinite(n) ? (/^(°C|K\/W|J\/K)$/.test(K.unit) ? `${short(v)} ${K.unit}` : eng(n, K.unit)) : plain(v);
        if (!c.shown(key) || v.length > 24) o.showValue = false;
      }
      if (K.vi || K.value != null && !K.of) return;
      // (each on a line of its own, as PLECS has them; long ones are not shown)
      const main = o.value && o.showValue !== false, rest = c.showing().filter(k => k !== key && !(K.of || []).includes(k) && !/^(Index|Configuration)$/.test(k)).map(k => `${plain(k)}: ${plain(short(c.p(k)))}`);
      const fit = rest.filter(l => l.length <= 28).slice(0, 4);
      if (main) o.value = [o.value].concat(fit).join('\n');
      else if (!o.value && rest.length) { o.value = (fit.length ? fit : rest).join('\n'); if (fit.length) delete o.showValue; else o.showValue = false; }
    }
    // The place along its windings where a transformer's terminals meet their wires (models of older versions differ)
    function shiftTo(c) {
      let best = null, bd = Infinity;
      for (const [sx, sy] of c.K.shifts) {
        let d = 0;
        for (const k of Object.keys(c.ends)) for (const e of c.ends[k]) {
          const t = c.t[k];
          if (!t) continue;
          const l = back(c, e.next.p || pointOf(e.next)), x = Math.abs(t[2] ? l[1] - t[1] - sy : l[0] - t[0] - sx);
          if (x > 1e-6 && x < 2.5) d++;
        }
        if (d < bd) { bd = d; best = [sx, sy]; }
      }
      if (!best || (!best[0] && !best[1])) return;
      const K = c.K, d = K.draw, [sx, sy] = best;
      for (const k of Object.keys(c.t)) c.t[k] = [c.t[k][0] + sx, c.t[k][1] + sy, ...c.t[k].slice(2)];
      K.draw = P => d(Object.fromEntries(Object.keys(P).map(k => [k, [P[k][0] - sx, P[k][1] - sy]]))).map(q => (q[0] === 'l' || q[0] === 'b' ? [q[0], q[1].map((v, i) => v + (i % 2 ? sy : sx)), q[2]] : [q[0], q[1] + sx, q[2] + sy, ...q.slice(3)]));
      K.box = [K.box[0] + sx, K.box[1] + sy, K.box[2] + sx, K.box[3] + sy];
    }
    // The side of box b where terminal t of c is, from where its wire goes
    function inferred(c, t, b) {
      const e = (c.ends[t] || []).slice().sort((x, y) => (y.next.p ? 1 : 0) - (x.next.p ? 1 : 0))[0];
      if (!e) return [0, b[3] + 1, 0, 1, b[3]];
      const q = back(c, e.next.p || pointOf(e.next)), n = e.next.p && e.after ? back(c, e.after.p || pointOf(e.after)) : null;
      let across = Math.abs(q[0]) - b[2] > Math.abs(q[1]) - b[3];
      // the wire bends at q: before the bend it ran the other way than after it
      if (n && Math.abs(n[0] - q[0]) < 1e-6 && Math.abs(q[0]) > b[2] && Math.abs(q[1]) < b[3] + 20) across = true;
      if (n && Math.abs(n[1] - q[1]) < 1e-6 && Math.abs(q[1]) > b[3] && Math.abs(q[0]) < b[2] + 20) across = false;
      return across ? [Math.sign(q[0]) * (b[2] + 1), q[1], Math.sign(q[0]) || 1, 0, b[2]] : [q[0], Math.sign(q[1]) * (b[3] + 1), 0, Math.sign(q[1]) || 1, b[3]];
    }

    // notes
    for (const n of node.all('Annotation')) {
      if (!(n instanceof Node)) continue;
      const p = at(n.nums('Position')), a = noteText(n.str('Name'));
      if (p.length < 2 || !a.lines.length) continue;
      const lh = B.doc.font.size * 1.25 / SE.G;
      B.item(Object.assign({ t: 'text', x: p[0], y: p[1] - (a.lines.length - 1) * lh / 2 + 0.75, text: a.lines.join('\n'), anchor: 'middle' }, a.bold ? { bold: true } : {}));
    }
    for (const n of node.all('RectangleAnnotation')) {
      const p = n instanceof Node ? at(n.nums('Position')) : [], w = p.length ? +n.str('Width') / U : NaN, h = p.length ? +n.str('Height') / U : NaN;
      if (p.length === 2 && w > 0 && h > 0) B.item({ t: 'box', x: p[0] - w / 2, y: p[1] - h / 2, w, h, fill: 'none', dash: true });
    }
    const F = B.finish({ prune: true });
    // Two nets touch where a pin is on another net's wire, which PLECS lets run there: those pins go in, or out, along
    // their leads.
    if (F.joined.length && pass < 3) {
      const more = new Map(moved);
      for (const c of comps) for (const k of Object.keys(c.P)) {
        const n = netAt(c, +k), q = c.P[k], others = segs.filter(s => s[2] !== n), on = p => others.some(s => I.onSeg(p, s[0], s[1]));
        if (!on(c.at[k])) continue;
        const was = q.a, tries = [1, 2, 3].map(d => was - d).filter(a => a >= q.min).concat(q.min < was ? [q.min] : [], was + 1, was + 2);
        for (const a of tries) { q.a = a; if (!on(forth(c, place(c, k)))) { more.set(c.name + '\n' + k, a); break; } }
        q.a = was;
      }
      if (more.size > moved.size || [...more].some(([k, a]) => moved.get(k) !== a)) return drawSheet(sheet, opts, more, pass + 1);
    }
    report.joined = F.joined.length; report.split = F.split.length;
    return { doc: F.doc, report, nets: F };
  }
  // A note is a small web page: its paragraphs as lines, indices as indices
  function noteText(html) {
    html = html.slice(0, 40000);
    const ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', micro: 'µ', deg: '°', times: '×', middot: '·', plusmn: '±', ndash: '–', mdash: '—', hellip: '…' };
    const text = s => plain(s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (x, k) => (k[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, parseInt(k[1] === 'x' || k[1] === 'X' ? k.slice(2) : k.slice(1), k[1] === 'x' || k[1] === 'X' ? 16 : 10) || 32)) : own(ent, k) || x)));
    if (!/<\w/.test(html)) return { lines: html.split('\n').map(plain).filter(s => s.trim()), bold: false };
    const body = html.replace(/<(style|head|script)[\s\S]*?<\/\1>/gi, '').replace(/\s*\n\s*/g, ' ');
    // (bold when all of it is)
    const open = [];
    let thick = 0, thin = 0;
    const lines = body.split(/<br\s*\/?>|(?=<\/p>|<\/h\d>|<\/li>|<\/div>)/i).map(l => l.split(/(<[^>]*>)/).reduce((o, k) => {
      const t = /^<(\/?)(\w+)/.exec(k);
      if (!t) { const v = text(k); if (v.trim()) { if (open.some(q => q[1])) thick++; else thin++; } return o + v; }
      const name = t[2].toLowerCase();
      if (!t[1] && !/\/>$/.test(k)) open.push([name, /^(b|strong|h\d)$/.test(name) || /font-weight:\s*(bold|[6-9]00)/i.test(k)]);
      else if (t[1]) { const i = open.map(q => q[0]).lastIndexOf(name); if (i >= 0) open.length = i; }
      return o + (name === 'sub' ? (t[1] ? '}' : '_{') : name === 'sup' ? (t[1] ? '}' : '^{') : '');
    }, '').trim()).filter(Boolean);
    return { lines, bold: thick > 0 && !thin };
  }

  // plecs(text): { sheets: [{ name, depth, parts }], build(i, opts) } — build draws sheet i: { doc, report }.
  function plecs(text) {
    const sheets = sheetsOf(parse(text));
    if (!sheets.length) throw new Error('no schematic in this PLECS file');
    return { sheets, build: (i, opts) => drawSheet(sheets[i] || sheets[0], Object.assign({ top: sheets[0].top }, opts)) };
  }

  Object.assign(SE.importer, { plecs, parsePlecs: parse, PLECS_KINDS: KINDS, maskIcon });
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
