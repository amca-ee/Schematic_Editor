const test = require('node:test');
const assert = require('node:assert/strict');
const { load, sampleDoc } = require('./_load');

const SE = load();
const M = SE.model;
const wire = (id, pts, extra) => Object.assign({ t: 'wire', id, pts }, extra || {});
const part = (id, sym, x, y, r, m) => ({ t: 'part', id, sym, x, y, r: r || 0, m: !!m });
const dotsAt = doc => M.junctions(doc).map(j => j.p.join(',')).sort();
const plain = x => JSON.parse(JSON.stringify(x));          // arrays from the scripts' context, for deepEqual

test('a new drawing uses the sheet\'s line width and draws symbols as drawn', () => {
  const d = M.newDoc();
  assert.equal(d.lineWidth, 0.265);
  assert.equal(d.symbolLineWidth, null);
});

test('a new drawing is on a US Letter page, landscape; a file from before pages keeps the page fitted to it', () => {
  const d = SE.model.newDoc();
  assert.equal(d.page.size, 'Letter');
  assert.equal(d.page.orient, 'landscape');
  assert.deepEqual(plain(SE.model.pageRect(d, [10, 10, 40, 30])), [0, 0, 279.4, 215.9]);
  // a file that names no page size was drawn on a page fitted to the drawing
  const old = SE.model.migrate({ format: M.FORMAT, version: 1, items: [], symbols: {} });
  assert.equal(old.page.size, 'fit');
  assert.equal(SE.model.migrate({ format: M.FORMAT, version: 1, items: [], symbols: {}, page: { margin: 4 } }).page.size, 'fit');
  assert.equal(SE.model.migrate({ format: M.FORMAT, version: 1, items: [], symbols: {}, page: { size: 'A4', orient: 'portrait' } }).page.size, 'A4');
});

test('junction dots: a T gets one, a corner and two meeting ends do not', () => {
  const d = sampleDoc(SE);
  d.items.push(wire('a', [[0, 0], [10, 0]]), wire('b', [[5, 0], [5, 6]]));   // T at (5,0)
  d.items.push(wire('c', [[20, 0], [24, 0], [24, 4]]));                        // corner
  d.items.push(wire('d', [[30, 0], [34, 0]]), wire('e', [[34, 0], [38, 0]])); // two ends meet
  assert.deepEqual(plain(dotsAt(d)), ['5,0']);
});

test('junction dots where only pins meet, and where a pin lies inside a wire', () => {
  const d = sampleDoc(SE);
  // three terminals on one point, no wire at all
  d.items.push(part('t1', 'one', 0, 0), part('t2', 'one', 0, 0), part('t3', 'one', 0, 0));
  // a two-pin part whose lower pin (10,4) sits in the middle of a wire
  d.items.push(part('p', 'two', 10, 2), wire('w', [[6, 4], [14, 4]]));
  const js = M.junctions(d);
  assert.deepEqual(plain(js.map(j => j.p.join(',')).sort()), ['0,0', '10,4']);
  assert.equal(js.find(j => j.p.join(',') === '0,0').wire, null);
});

test('a quarter turn four times, or one each way, gives the point back', () => {
  const c = [3, 1];
  let p = [7, -2];
  for (let i = 0; i < 4; i++) p = M.turnPoint(p, c, 1);
  assert.deepEqual(plain(p), [7, -2]);
  assert.deepEqual(plain(M.turnPoint([1, 0], [0, 0], 1)), [0, 1]);   // y points down: clockwise on screen
});

test('pins follow rotation and mirroring', () => {
  const d = sampleDoc(SE);
  assert.deepEqual(plain(M.pinsOf(d, part('p', 'two', 5, 5, 1)).map(String).sort()), ['3,5', '7,5']);
  assert.deepEqual(plain(M.pinsOf(d, part('p', 'two', 5, 5, 0, true)).map(String).sort()), ['5,3', '5,7']);
});

test('loose wire ends that just miss a pin, a wire or a part are told apart from ends left open in the open', () => {
  const d = sampleDoc(SE);
  d.items.push(part('A', 'two', 0, 0));                                // pins (0,-2) and (0,2), box -1..1, -2..2
  d.items.push(wire('p', [[0, -6], [0, -3]]));                         // stops 1 short of A's top pin
  d.items.push(wire('b', [[-6, 0], [0.5, 0]]));                        // ends inside A's body
  d.items.push(wire('h', [[10, 0], [20, 0]]), wire('n', [[15, 5], [15, 0.5]]));   // n stops 0.5 under wire h
  d.items.push(wire('o', [[30, 0], [40, 0]]));                         // both ends out in the open
  const k = ps => plain(ps).map(p => p.join(',')).sort();
  assert.deepEqual(k(M.looseEnds(d)), k([[0, -6], [0, -3], [-6, 0], [0.5, 0], [10, 0], [20, 0], [15, 5], [15, 0.5], [30, 0], [40, 0]]));
  assert.deepEqual(k(M.missedEnds(d)), k([[0, -3], [0.5, 0], [15, 0.5]]));
  // joined, it is no longer loose at all
  M.byId(d, 'p').pts.push([0, -2]);
  assert.deepEqual(k(M.missedEnds(d)), k([[0.5, 0], [15, 0.5]]));
});

test('an outside connection left open on purpose is not a near miss: an end 1 or 2 steps out from the pin its wire starts at, past a pin it runs over, or past one a hop jumps (the B2 bridge\'s terminals)', () => {
  const d = sampleDoc(SE);
  const k = ps => plain(ps).map(p => p.join(',')).sort();
  d.items.push(part('A', 'two', 0, 0));                                // pins (0,-2) and (0,2)
  d.items.push(wire('a1', [[0, 2], [0, 4]]), wire('a2', [[0, -2], [0, -3]]));   // 2 and 1 steps out from A's pins
  d.items.push(part('C', 'one', 20, 0), part('D', 'one', 24, 0));
  d.items.push(wire('c', [[20, 0], [26, 0]]));                         // over D's pin, then 2 steps on
  // a hop (a Graphic with a pin at each end) over E's pin; the wire from the hop's left pin goes out 1 step: E's pin
  // is 2 steps straight back
  d.items.push({ t: 'shape', id: 'H', x: 30, y: 10, box: [0, -0.6, 2, 0], pins: [[0, 0], [2, 0]], markup: '' }, part('E', 'one', 31, 10));
  d.items.push(wire('h', [[30, 10], [29, 10]]));
  d.items.push(part('F', 'two', 40, 0), wire('f', [[40, 2], [40, 3.5], [41, 3.5]]));   // bends out from F's pin
  assert.deepEqual(k(M.missedEnds(d)), []);
  // still near misses: a pin beside the end, one 2 steps ahead of it, one passed close by and only just behind
  d.items.push(part('G', 'one', 51, 0), wire('g', [[50, -4], [50, 0]]));
  d.items.push(part('J', 'two', 60, 0), wire('j', [[60, -6], [60, -4]]));
  d.items.push(part('K', 'one', 70, 0), wire('k', [[71, -5], [71, 0.5]]));
  // and a wire let go one step past the pin it was aimed at, diagonally (one step across, one back)
  d.items.push(part('M', 'one', 91, 10), wire('m', [[80, 5], [90, 5], [90, 11]]));
  d.items.push(part('N', 'one', 100, 10), wire('n', [[95, 11], [101, 11]]));
  assert.deepEqual(k(M.missedEnds(d)), k([[50, 0], [60, -4], [71, 0.5], [90, 11], [101, 11]]));
});

// The loose-end checks as plainly written (each end or pin against everything): the fast ones give the same.
const onSeg = (p, a, b) => {
  const h = Math.abs(a[1] - b[1]) < 1e-9, v = Math.abs(a[0] - b[0]) < 1e-9;
  if (h && Math.abs(p[1] - a[1]) < 1e-9) return p[0] > Math.min(a[0], b[0]) + 1e-9 && p[0] < Math.max(a[0], b[0]) - 1e-9;
  if (v && Math.abs(p[0] - a[0]) < 1e-9) return p[1] > Math.min(a[1], b[1]) + 1e-9 && p[1] < Math.max(a[1], b[1]) - 1e-9;
  return false;
};
const isPinned = it => it.t === 'part' || (it.t === 'shape' && !!(it.pins && it.pins.length));
function plainLoose(doc) {
  const pts = new Map(), add = p => pts.set(SE.key(p), (pts.get(SE.key(p)) || 0) + 1);
  const wires = doc.items.filter(i => i.t === 'wire');
  for (const it of doc.items) if (isPinned(it)) M.pinsOf(doc, it).forEach(add);
  for (const w of wires) { add(w.pts[0]); add(w.pts[w.pts.length - 1]); for (let i = 1; i < w.pts.length - 1; i++) add(w.pts[i]); }
  const out = [];
  for (const w of wires) for (const e of [w.pts[0], w.pts[w.pts.length - 1]]) {
    if (pts.get(SE.key(e)) > 1 || wires.some(o => o.pts.some((p, i) => i < o.pts.length - 1 && onSeg(e, p, o.pts[i + 1])))) continue;
    out.push(e);
  }
  return out;
}
function plainMissed(doc, loose) {
  const keys = new Set(loose.map(SE.key));
  const pins = [], boxes = [], wires = doc.items.filter(i => i.t === 'wire' && i.pts.length > 1);
  for (const it of doc.items) if (isPinned(it)) { pins.push(...M.pinsOf(doc, it)); boxes.push(M.bounds(doc, it)); }
  const dSeg = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const out = [];
  for (const w of wires) for (const last of [false, true]) {
    const P = w.pts, e = last ? P[P.length - 1] : P[0];
    if (!keys.has(SE.key(e))) continue;
    let d = null;                                                      // the way the wire goes at e
    for (let i = 1; i < P.length && !d; i++) { const q = last ? P[P.length - 1 - i] : P[i]; if (!SE.same(q, e)) d = [e[0] - q[0], e[1] - q[1]]; }
    const reached = p => P.some((q, i) => SE.key(q) === SE.key(p) || (i < P.length - 1 && onSeg(p, q, P[i + 1])));
    const back = p => { if (!d) return false; const x = p[0] - e[0], y = p[1] - e[1], a = x * d[0] + y * d[1]; return a < 0 && Math.abs(x * d[1] - y * d[0]) <= 1e-9 * -a; };
    const near = pins.some(p => Math.hypot(p[0] - e[0], p[1] - e[1]) <= 2 && !reached(p) && !back(p)) ||
      boxes.some(b => e[0] > b[0] + 0.25 && e[0] < b[2] - 0.25 && e[1] > b[1] + 0.25 && e[1] < b[3] - 0.25) ||
      wires.some(o => o !== w && o.pts.some((p, i) => i < o.pts.length - 1 && dSeg(e, p, o.pts[i + 1]) <= 1));
    if (near && !out.some(q => SE.same(q, e))) out.push(e);
  }
  return out;
}
function plainFree(doc) {
  const at = new Map(), add = p => at.set(SE.key(p), (at.get(SE.key(p)) || 0) + 1);
  const segs = [], pins = [];
  for (const w of doc.items) if (w.t === 'wire') { w.pts.forEach(add); for (let i = 0; i < w.pts.length - 1; i++) segs.push([w.pts[i], w.pts[i + 1]]); }
  for (const it of doc.items) if (isPinned(it)) M.pinsOf(doc, it).forEach(p => { add(p); pins.push({ p, id: it.id }); });
  return pins.filter(({ p }) => at.get(SE.key(p)) === 1 && !segs.some(([a, b]) => onSeg(p, a, b)));
}

test('the loose-end checks find what is near through an index and give what going through everything gives: random drawings with slanted, long and far-out wires', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  let ends = 0, missed = 0, free = 0;
  for (let n = 0; n < 1500; n++) {
    const d = sampleDoc(SE), span = ri(4, 40), step = [1, 0.5, 0.25][ri(0, 2)];
    const c = () => ri(0, span / step) * step;                         // on the grid, on its buckets' edges too
    for (let i = ri(1, 30); i > 0; i--) {
      const r = rnd();
      if (r < 0.3) d.items.push(Object.assign(part('p' + i, ['two', 'one'][ri(0, 1)], c(), c(), ri(0, 3), rnd() < 0.3), rnd() < 0.1 ? { s: [0.5, 2, -1][ri(0, 2)] } : {}));
      else if (r < 0.35) d.items.push({ t: 'shape', id: 's' + i, x: c(), y: c(), box: [0, 0, ri(1, 60) * (rnd() < 0.1 ? 1e3 : 1), ri(1, 3)], pins: [[0, 0], [ri(0, 4), 0]], markup: '' });
      else {
        const pts = [[c(), c()]];
        for (let j = ri(0, 4); j >= 0; j--) {
          const p = pts[pts.length - 1], x = rnd();
          pts.push(x < 0.08 ? [c(), c()] : x < 0.12 ? p.slice() : x < 0.55 ? [c(), p[1]] : [p[0], c()]);
        }
        if (rnd() < 0.05) pts.push([[3e3, 1e9, 1e300][ri(0, 2)], pts[pts.length - 1][1]]);   // long, far out
        if (rnd() < 0.03) pts.push([-5e3, 7e3]);                                             // long and slanted
        d.items.push(wire('w' + i, rnd() < 0.03 ? pts.slice(0, 1) : pts));
      }
    }
    const loose = M.looseEnds(d);
    assert.deepEqual(plain(loose), plain(plainLoose(d)), 'loose ends, drawing ' + n);
    assert.deepEqual(plain(M.missedEnds(d, loose)), plain(plainMissed(d, loose)), 'missed ends, drawing ' + n);
    assert.deepEqual(plain(M.missedEnds(d)), plain(plainMissed(d, loose)), 'missed ends (loose ends found), drawing ' + n);
    assert.deepEqual(plain(M.freePins(d)), plain(plainFree(d)), 'free pins, drawing ' + n);
    ends += loose.length; missed += M.missedEnds(d, loose).length; free += M.freePins(d).length;
  }
  assert.ok(ends > 5000 && missed > 1000 && free > 1000, `${ends} loose ends, ${missed} missed, ${free} free pins`);
});

// ------------------------------------------------------------ a drawing from outside is cleaned as it comes in
// (a value made to end an attribute in the page's markup would run script there: a shared .json or SVG, the backup)
const Q = '"><img src=x onerror=alert(1)>';
const evil = () => ({
  format: M.FORMAT, version: 1, page: { size: 'A4', w: '120', margin: 'x' }, scheme: 'custom', title: 'T',
  customScheme: { roles: { paper: '#fff' + Q, line: '#123456', bad: '@line' }, palette: ['#ff0000', 'red' + Q], names: { '#ff0000': 'Red<b>', ['x' + Q]: 'y' } },
  background: '#fff' + Q,
  font: { family: `Arial'${Q};}`, size: '3' },
  symbolFont: `y'${Q}`,
  symbols: {
    two: { name: 'Two', box: [-1, -2, 1, 2], pins: [[0, -2], [0, 2]], markup: '<path d="M0,0 L1,1" style="stroke:#000000"/>' },
    bad: { name: 'Bad', box: 'x', pins: 'y', markup: '<path d="M0,0"/><image href="data:," onerror="alert(1)"/>' },
    ['__proto__']: { markup: '<path d="M0,0"/>' },
    constructor: { markup: '<path d="M0,0"/>' },
  },
  items: [
    { t: 'wire', id: 'w1' + Q, pts: [[0, 0], ['10', 0]], color: '#000;' + Q },
    { t: 'wire', id: 'w2', pts: [[0, 4], [10, 4]], color: '#1c71d8' },
    { t: 'wire', id: 'w2', pts: [[0, 8], [10, 8]] },                         // the same id twice
    { t: 'wire', id: 'w4', pts: 'M0,0' },                                     // no points: cannot be drawn
    { t: 'text', id: 't1', x: 2, y: 8, text: 5, anchor: 'start;' + Q, color: 'rgb(1, 2, 3)', ff: `Times'${Q}` },
    { t: 'box', id: 'b1', x: 20, y: 0, w: 6, h: 4, stroke: 'none', fill: 'url(http://x)', color: '@voltage', rx: '1.5' },
    { t: 'part', id: 'p1', sym: 'two', x: 40, y: 4, r: 0, m: false, name: 'R_1', labelColor: 'expression(alert(1))', lo: [1, 'a'] },
    { t: 'image', id: 'i1', x: 60, y: 0, w: 4, h: 4, src: 'https://example.invalid/x.png' },
    { t: 'image', id: 'i2', x: 66, y: 0, w: 4, h: 4, src: 'data:image/png;base64,iVBORw0KGgo=', logo: 'a"b' },
    { t: 'shape', id: 'g1', x: 50, y: 4, box: [0, 0, 2, 2], markup: '<path d="M0,0 L2,2"/><script>alert(1)</script>' },
    { t: 'script', id: 's1' },
    { t: 'part', id: 'p2', sym: 'toString', x: 0, y: 0 },                   // a name every object has
  ],
});

test('migrate keeps only colours, plain ids, anchors, font names, numbers and data: pictures from a file', () => {
  const d = M.migrate(JSON.parse(JSON.stringify(evil())));
  // a font's name keeps its letters, none of what would end the CSS or the markup it goes in (drawn in a font no
  // one has: the default)
  const fonts = [d.font.family, d.symbolFont, d.items[3].ff];
  assert.deepEqual(fonts, ['Arialimg src=x onerror=alert(1)', 'yimg src=x onerror=alert(1)', 'Timesimg src=x onerror=alert(1)']);
  for (const f of fonts) assert.doesNotMatch(SE.schemes.fontCss(f), /["<>;{}\\]|'.*'.*'/, f);
  const json = JSON.stringify(Object.assign({}, d, { font: {}, symbolFont: '', items: d.items.map(i => Object.assign({}, i, { ff: '' })) }));
  assert.doesNotMatch(json, /onerror|<img|<script|expression|example\.invalid|url\(/, 'nothing of the payloads is left');
  const ids = d.items.map(i => i.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.ok(ids.every(id => /^[A-Za-z0-9_.:-]+$/.test(id)), ids.join());
  assert.deepEqual(d.items.map(i => i.t), ['wire', 'wire', 'wire', 'text', 'box', 'part', 'image', 'image', 'shape', 'part'], 'what can be drawn stays');
  const [w1, w2, w3, t1, b1, p1, i1, i2, g1] = d.items;
  assert.notEqual(w1.id, evil().items[0].id); assert.equal(w1.color, undefined);   // a new id; the default colour
  assert.deepEqual(plain(w1.pts), [[0, 0], [10, 0]], 'numbers as numbers');
  assert.equal(w2.id, 'w2'); assert.equal(w2.color, '#1c71d8');                   // what the editor writes stays
  assert.notEqual(w3.id, 'w2');
  assert.equal(t1.anchor, undefined); assert.equal(t1.text, '5'); assert.equal(t1.color, 'rgb(1, 2, 3)');
  assert.equal(b1.fill, undefined); assert.equal(b1.stroke, 'none'); assert.equal(b1.color, '@voltage'); assert.equal(b1.rx, 1.5);
  assert.equal(p1.labelColor, undefined); assert.equal(p1.lo, undefined);
  assert.equal(i1.src, undefined); assert.match(i2.src, /^data:image\/png/); assert.equal(i2.logo, undefined);
  assert.equal(g1.markup, '', 'markup with a script is not kept (Node: no DOMParser to clean it)');
  assert.equal(d.symbols.two.markup, '<path d="M0,0 L1,1" style="stroke:#000000"/>');
  assert.equal(d.symbols.bad.markup, '');
  assert.deepEqual(plain(d.symbols.bad.pins), []); assert.deepEqual(plain(d.symbols.bad.box), [-1, -1, 1, 1]);
  assert.deepEqual(Object.keys(d.symbols), ['two', 'bad'], 'no symbol named as what every object has');
  assert.equal(d.items[9].sym, undefined);
  assert.equal(Object.getPrototypeOf(d.symbols), Object.getPrototypeOf(M.newDoc()), 'no prototype set from the file');
  assert.deepEqual(plain(d.customScheme.roles), { line: '#123456' });
  assert.deepEqual(plain(d.customScheme.palette), ['#ff0000']);
  assert.deepEqual(plain(d.customScheme.names), { '#ff0000': 'Redb' });
  assert.equal(d.background, '@paper');
  assert.equal(d.font.size, 3);
  assert.equal(d.page.w, 120); assert.equal(d.page.margin, 2);
});

test('migrate leaves a drawing the editor made as it was', () => {
  const d = sampleDoc(SE);
  d.scheme = 'custom'; d.customScheme = { roles: { paper: '#FAF5EF', line: '#232323' }, palette: ['#3263CD', 'hsl(120deg 50% 50%)'] };
  d.font.family = 'Latin Modern Roman'; d.symbolFont = 'CMU Serif'; d.background = 'none';
  d.items.push(
    part('p', 'two', 5, 5, 1, true), wire('w', [[0, 0], [5, 0], [5, 3]], { color: '@current', dash: true, w: 0.5 }),
    { t: 'arrow', id: 'a-1', a: [0, 0], b: [0, 4], label: 'u_{CE}', kind: 'voltage', lo: [0.5, -1], side: -1 },
    { t: 'text', id: 't.2', x: 1, y: 2, text: 'V_in\n\\alpha', anchor: 'middle', color: '#c01c28', ff: 'Consolas', fs: 3.5, bold: true },
    { t: 'box', id: 'b:3', x: 0, y: 0, w: 4, h: 3, stroke: '@line', fill: 'none', text: 'PWM', rx: 1, sw: 0.4 },
    { t: 'image', id: 'i_4', x: 0, y: 0, w: 4, h: 3, src: 'data:image/svg+xml;base64,PHN2Zy8+', opacity: 0.5, name: 'logo' },
    { t: 'image', id: 'L5', x: 0, y: 0, w: 4, h: 3, logo: 'wordmark', color: '#3263CD' },
    { t: 'shape', id: 'g6', x: 0, y: 0, r: 2, m: true, s: 1.5, box: [-1, -1, 1, 1], pins: [[1, 0]], markup: '<g transform="matrix(1,0,0,1,0,0)"><ellipse cx="0" cy="0" rx="1" ry="2" style="fill:#ffffff;stroke:#000000;stroke-width:0.264583"/><text xml:space="preserve" style="font-size:2.8px;font-family:sans-serif"><tspan x="0" y="0">f(t) &amp; &lt;x&gt;</tspan></text></g>' });
  const before = JSON.stringify(d);
  assert.equal(JSON.stringify(M.migrate(JSON.parse(before))), before);
});

test('a font name typed in quotes (as Windows lists it) or copied from CSS keeps the font it is drawn in at the next start', () => {
  const ffs = ['"Consolas"', " 'Latin Modern Roman' ", 'Arial;fill:red', '""', 'Segoe UI', '"Consolas";', 'Cambria}', 'x<y', 'a\\b',
    'tab\there', ';', ' ', 'x'.repeat(100), 'x'.repeat(101), 42];
  const d = M.migrate({ format: M.FORMAT, version: 1, symbols: {}, font: { family: '"Segoe UI";', size: 3 }, symbolFont: "'CMU Serif'",
    items: ffs.map((ff, i) => ({ t: 'text', id: 't' + i, x: 0, y: 0, text: 'a', ff })) });
  assert.equal(d.font.family, 'Segoe UI');
  assert.equal(d.symbolFont, 'CMU Serif');
  // the name as drawn (what would end the CSS left out); none left, or too long for a font's name: the default
  assert.deepEqual(d.items.map(i => i.ff), ['Consolas', 'Latin Modern Roman', 'Arialfill:red', undefined, 'Segoe UI', 'Consolas',
    'Cambria', 'xy', 'ab', 'tabhere', undefined, undefined, 'x'.repeat(100), undefined, undefined]);
  // drawn as before: the same CSS as the name as typed gave
  ffs.forEach((ff, i) => { if (d.items[i].ff) assert.equal(SE.schemes.fontCss(d.items[i].ff), SE.schemes.fontCss(ff), ff); });
  assert.equal(SE.schemes.fontCss(d.font.family), SE.schemes.fontCss('"Segoe UI";'));
  for (const f of ['"', ';{}', '\t', '', 'x'.repeat(101), 42, null]) {
    const m = M.migrate({ format: M.FORMAT, version: 1, items: [], symbols: {}, font: { family: f }, symbolFont: f });
    assert.deepEqual([m.font.family, m.symbolFont], ['sans-serif', ''], String(f));
  }
});

test('a logo\'s name is kept, also one a later version may add (not a name every object has, nor one that is no name)', () => {
  const logos = ['wordmark', 'mark', 'gear-2_x', 'x'.repeat(40), 'constructor', 'toString', '__proto__', 'hasOwnProperty',
    'valueOf', 'x'.repeat(41), '', 'a b', 'a"b', 'é', 7, {}];
  const d = M.migrate({ format: M.FORMAT, version: 1, symbols: {},
    items: logos.map((logo, i) => ({ t: 'image', id: 'i' + i, x: 0, y: 0, w: 4, h: 3, logo })) });
  assert.deepEqual(d.items.map(i => i.logo), ['wordmark', 'mark', 'gear-2_x', 'x'.repeat(40)].concat(Array(12).fill(undefined)));
  // one this editor does not have is drawn as the missing box (as 0.2.0 drew it), in the editor only
  const R = SE.render, it = d.items[2];
  assert.match(R.image(d, it, 'editor'), /<rect [^>]*style="fill:none;stroke:#e01b24/);
  assert.equal(R.image(d, it, 'export'), '');
});

test('a symbol is kept whatever its size; past a budget for the whole drawing its parts are drawn as the missing box', () => {
  const els = n => '<path d="M0,0 L1,1"/>'.repeat(n);
  // a large symbol (a sheet may bring one) stays in the drawing, and one part of it is drawn
  const big = M.migrate({ format: M.FORMAT, version: 1, symbols: { s: { name: 'S', box: [-1, -1, 1, 1], pins: [[0, -1]], markup: els(3000) } },
    items: [{ t: 'part', id: 'p', sym: 's', x: 0, y: 0, r: 0, m: false }] });
  assert.equal(big.symbols.s.markup, els(3000));
  assert.doesNotMatch(SE.render.items(big, 'editor'), /missing/);
  assert.equal((SE.render.items(big, 'export').match(/<path d="M0,0 L1,1"\/>/g) || []).length, 3000);
  // one long element, placed 2000 times: what passes the budget is drawn, in the drawing's order, the rest is the
  // missing box (its pins stay, its wires keep their ends) and is left out of an export
  const parts = [];
  for (let i = 0; i < 2000; i++) parts.push({ t: 'part', id: 'p' + i, sym: 'l', x: i * 4, y: 0, r: 0, m: false });
  const d = M.migrate({ format: M.FORMAT, version: 1, items: parts,
    symbols: { l: { name: 'L', box: [-1, -1, 1, 1], pins: [[0, -1]], markup: `<text x="0" y="0">${'x'.repeat(65000)}</text>` } } });
  const ed = SE.render.items(d, 'editor'), ex = SE.render.items(d, 'export');
  const missing = (ed.match(/class="it missing"/g) || []).length;
  assert.ok(missing > 1850 && missing < 1900, `${missing} missing`);
  assert.match(ed, /<g data-id="p0" class="it part"/);
  assert.match(ed, /<g data-id="p1999" class="it missing"/);
  assert.ok(ex.length < 9e6, `export of ${ex.length} characters`);
  assert.deepEqual(plain(M.pinsOf(d, d.items[1999])), [[1999 * 4, -1]]);
  assert.equal((SE.render.defs(d).match(/<symbol /g) || []).length, 1);
});
