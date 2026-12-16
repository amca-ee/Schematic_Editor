// Wires that follow moved, turned, mirrored and sized parts: what is connected stays connected, nothing new gets
// connected, and new wire keeps out of the parts' bodies. The moves are done as the editor does them: with
// M.followPlan / M.followApply where the model has them, else as the editor did before them (wire ends on the
// moving pins follow by M.moveEnd), so the same tests show what changed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, sampleDoc } = require('./_load');

const SE = load();
const M = SE.model;
const wire = (id, pts, extra) => Object.assign({ t: 'wire', id, pts }, extra || {});
const part = (id, sym, x, y, r, m) => ({ t: 'part', id, sym, x, y, r: r || 0, m: !!m });
const plain = x => JSON.parse(JSON.stringify(x));
const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

// ---- doing it
// change(): moves, turns or sizes the items; map(p): where a point of theirs goes, given to the plan when known
// before (known: as the editor does for the keys and for turns and mirrors; a drag and a sizing do not know it).
function follow(doc, ids, change, map, known) {
  if (M.followPlan) {
    const plan = M.followPlan(doc, ids, known ? map : undefined);
    change();
    M.followApply(doc, plan, map);
    return;
  }
  const items = ids.map(id => M.byId(doc, id));
  const skip = new Set(items.filter(i => i.t === 'wire').map(i => i.id));
  for (const w of doc.items) if (w.t === 'wire' && w.locked) skip.add(w.id);
  const att = M.endsAt(doc, items.filter(M.pinned).flatMap(i => M.pinsOf(doc, i)), skip);
  change();
  const byWire = new Map();
  for (const a of att) { if (!byWire.has(a.wire)) byWire.set(a.wire, []); byWire.get(a.wire).push(a.end); }
  for (const [w, ends] of byWire) {
    const orig = w.pts.map(p => p.slice());
    if (ends.includes(0) && ends.includes(1)) { w.pts = orig.map(map); continue; }
    const e = ends[0];
    w.pts = M.moveEnd(orig, e, map(e === 0 ? orig[0] : orig[orig.length - 1]));
  }
}
const moveBy = (doc, ids, d) => follow(doc, ids, () => ids.forEach(id => M.translate(M.byId(doc, id), d)), p => [p[0] + d[0], p[1] + d[1]], true);
const turn = (doc, ids, c, k) => follow(doc, ids, () => ids.forEach(id => M.turnItem(doc, M.byId(doc, id), c, k)), p => M.turnPoint(p, c, k), true);
// A drag: the plan made once, then each step from the items as they were (as the editor's applyMove does).
function drag(doc, ids, steps) {
  const orig = ids.map(id => JSON.parse(JSON.stringify(M.byId(doc, id))));
  const reset = d => ids.forEach((id, i) => { const it = M.byId(doc, id); Object.assign(it, JSON.parse(JSON.stringify(orig[i]))); M.translate(it, d); });
  if (M.followPlan) {
    const plan = M.followPlan(doc, ids);
    for (const d of steps) { reset(d); M.followApply(doc, plan, p => [p[0] + d[0], p[1] + d[1]]); }
    return;
  }
  const att = M.endsAt(doc, ids.map(id => M.byId(doc, id)).filter(M.pinned).flatMap(i => M.pinsOf(doc, i)), new Set())
    .map(a => ({ wire: a.wire, end: a.end, orig: a.wire.pts.map(p => p.slice()) }));
  for (const d of steps) {
    reset(d);
    const byWire = new Map();
    for (const a of att) { if (!byWire.has(a.wire)) byWire.set(a.wire, { orig: a.orig, ends: [] }); byWire.get(a.wire).ends.push(a.end); }
    for (const [w, { orig: o, ends }] of byWire) {
      if (ends.includes(0) && ends.includes(1)) { w.pts = o.map(p => [p[0] + d[0], p[1] + d[1]]); continue; }
      const e = ends[0], p = e === 0 ? o[0] : o[o.length - 1];
      w.pts = M.moveEnd(o, e, [p[0] + d[0], p[1] + d[1]]);
    }
  }
}

// ---- looking at it
// Which pins are connected: a wire end or a pin connects to what lies on its point (a pin, a wire's end, corner or
// segment); two wire corners on one point connect; wires that cross do not.
function connected(doc) {
  const wires = doc.items.filter(i => i.t === 'wire');
  const pins = [];
  for (const it of doc.items) if (M.pinned(it)) M.pinsOf(doc, it).forEach((p, k) => pins.push({ id: it.id + ':' + k, p }));
  const parent = new Map();
  const add = x => { if (!parent.has(x)) parent.set(x, x); };
  const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x; };
  const uni = (a, b) => { add(a); add(b); parent.set(find(a), find(b)); };
  const touch = (w, p) => {
    const P = w.pts, n = P.length;
    if (same(P[0], p) || same(P[n - 1], p)) return 'end';
    for (let i = 1; i < n - 1; i++) if (same(P[i], p)) return 'corner';
    for (let i = 0; i < n - 1; i++) if (M.onSegment(p, P[i], P[i + 1])) return 'mid';
    return null;
  };
  for (const q of pins) { add('p' + q.id); for (const w of wires) if (touch(w, q.p)) uni('p' + q.id, 'w' + w.id); }
  for (const q of pins) for (const r of pins) if (q !== r && same(q.p, r.p)) uni('p' + q.id, 'p' + r.id);
  for (const w of wires) {
    add('w' + w.id);
    w.pts.forEach((p, i) => {
      const end = i === 0 || i === w.pts.length - 1;
      for (const o of wires) { if (o === w) continue; const t = touch(o, p); if (t && (end || t !== 'mid')) uni('w' + w.id, 'w' + o.id); }
    });
  }
  return { pins: pins.map(q => q.id), net: id => find('p' + id) };
}
// Pairs of pins connected before and not after (splits), and the other way round (merges: shorts).
function compare(before, after) {
  const splits = [], merges = [];
  const ids = before.pins.filter(id => after.pins.includes(id));
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = before.net(ids[i]) === before.net(ids[j]), b = after.net(ids[i]) === after.net(ids[j]);
    if (a && !b) splits.push(ids[i] + '-' + ids[j]);
    if (!a && b) merges.push(ids[i] + '-' + ids[j]);
  }
  return { splits, merges };
}
// Wire inside a part's box (less 0.05 on each side), other than along a lead (the line from a pin to the middle,
// on the pin's side), and slanted wire.
function inBodies(doc) {
  const out = [];
  for (const it of doc.items) {
    if (it.t !== 'part') continue;
    const b = M.bounds(doc, it), P = M.pinsOf(doc, it), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const x0 = b[0] + 0.05, y0 = b[1] + 0.05, x1 = b[2] - 0.05, y1 = b[3] - 0.05;
    for (const w of doc.items) if (w.t === 'wire') for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i], c = w.pts[i + 1];
      let len = 0;
      if (Math.abs(a[1] - c[1]) < 1e-9 && a[1] > y0 && a[1] < y1) len = Math.min(Math.max(a[0], c[0]), x1) - Math.max(Math.min(a[0], c[0]), x0);
      else if (Math.abs(a[0] - c[0]) < 1e-9 && a[0] > x0 && a[0] < x1) len = Math.min(Math.max(a[1], c[1]), y1) - Math.max(Math.min(a[1], c[1]), y0);
      if (len <= 1e-6) continue;
      const lead = P.some(p => {
        const dx = p[0] - cx, dy = p[1] - cy;
        if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return same(a, p) || same(c, p);    // a terminal: its pin in the middle
        if (Math.abs(dx) >= Math.abs(dy)) return Math.abs(a[1] - p[1]) < 1e-9 && Math.abs(c[1] - p[1]) < 1e-9 && (a[0] - cx) * dx >= 0 && (c[0] - cx) * dx >= 0;
        return Math.abs(a[0] - p[0]) < 1e-9 && Math.abs(c[0] - p[0]) < 1e-9 && (a[1] - cy) * dy >= 0 && (c[1] - cy) * dy >= 0;
      });
      if (!lead) out.push(`${w.id} ${JSON.stringify([a, c])} in ${it.id}`);
    }
  }
  return out;
}
const slanted = doc => doc.items.filter(i => i.t === 'wire').flatMap(w => w.pts.slice(1).map((p, i) => [w.pts[i], p]).filter(([a, b]) => !M.isH(a, b) && !M.isV(a, b)).map(s => w.id + ' ' + JSON.stringify(s)));
// Everything that must hold after a change: no connection lost or made, no new loose end, no wire through a body
// or slanted.
function assertKept(doc, before, looseBefore, what) {
  const c = compare(before, connected(doc));
  const tag = `${what}: ${JSON.stringify(plain(doc.items.filter(i => i.t === 'wire').map(w => [w.id, w.pts])))}`;
  assert.deepEqual(c.splits, [], 'connections lost, ' + tag);
  assert.deepEqual(c.merges, [], 'nets shorted, ' + tag);
  assert.ok(M.looseEnds(doc).length <= looseBefore, 'new loose ends, ' + tag);
  assert.deepEqual(inBodies(doc), [], 'wire through a body, ' + tag);
  assert.deepEqual(plain(slanted(doc)), [], 'slanted wire, ' + tag);
}
function run(doc, what, fn) {
  const before = connected(doc), loose = M.looseEnds(doc).length;
  fn(doc);
  assertKept(doc, before, loose, what);
  return doc;
}

// R and C side by side, top pin to top pin and bottom to bottom (the two-pin symbol: pins 2 above and below).
function rc() {
  const d = sampleDoc(SE);
  d.items.push(part('R', 'two', 10, 10), part('C', 'two', 22, 10));
  d.items.push(wire('wt', [[10, 8], [22, 8]]), wire('wb', [[10, 12], [22, 12]]));
  return d;
}

test('a part moved off its line: its wires go around both parts and short nothing', () => {
  for (const d of [[6, 4], [6, -4], [-6, 4], [0, 3], [3, 0], [-20, 0], [-12, 6]]) run(rc(), `C by ${d}`, doc => moveBy(doc, ['C'], d));
});

test('a part turned both ways or mirrored: its wires short nothing and keep out of the bodies', () => {
  for (const k of [1, 'h', 'v']) run(rc(), `C turned ${k}`, doc => turn(doc, ['C'], [22, 10], k));
  run(rc(), 'C turned back', doc => { for (let i = 0; i < 3; i++) turn(doc, ['C'], [22, 10], 1); });
  run(rc(), 'R turned', doc => turn(doc, ['R'], [10, 10], 1));
});

test('a wire passing through a pin stays and a new wire joins it to the moved pin', () => {
  const mk = () => {
    const d = sampleDoc(SE);
    d.items.push(part('R', 'two', 10, 10), part('T1', 'one', 4, 8), part('T2', 'one', 16, 8), wire('w', [[4, 8], [16, 8]]));
    return d;
  };
  const d = run(mk(), 'R down 2', doc => moveBy(doc, ['R'], [0, 2]));
  assert.deepEqual(plain(M.byId(d, 'w').pts), [[4, 8], [16, 8]], 'the wire through the pin stays');
  run(mk(), 'R right 3', doc => moveBy(doc, ['R'], [3, 0]));
  run(mk(), 'R turned', doc => turn(doc, ['R'], [10, 10], 1));
});

test('a junction on a wire\'s corner stays where it is: the corner does not move with the part', () => {
  const mk = () => {
    const d = sampleDoc(SE);
    d.items.push(part('R', 'two', 10, 10), part('T1', 'one', 20, 16), part('T2', 'one', 4, 16));
    d.items.push(wire('w1', [[10, 12], [10, 16], [20, 16]]), wire('w2', [[4, 16], [10, 16]]));
    return d;
  };
  for (const v of [[2, 0], [-2, 0], [0, 1], [0, -2], [3, 2]]) {
    const d = run(mk(), `R by ${v}`, doc => moveBy(doc, ['R'], v));
    assert.deepEqual(plain(M.byId(d, 'w2').pts), [[4, 16], [10, 16]], 'the other wire stays');
    assert.ok(M.byId(d, 'w1').pts.some(p => same(p, [10, 16])), 'the junction stays a point of the wire');
  }
});

test('pins that touch without a wire get one when one of the parts moves', () => {
  const mk = () => { const d = sampleDoc(SE); d.items.push(part('R1', 'two', 10, 10), part('R2', 'two', 10, 14), part('T', 'one', 10, 6)); return d; };
  const d = run(mk(), 'R2 right 3', doc => moveBy(doc, ['R2'], [3, 0]));
  assert.equal(d.items.filter(i => i.t === 'wire').length, 1, 'one new wire');
  run(mk(), 'R2 down 2', doc => moveBy(doc, ['R2'], [0, 2]));
  run(mk(), 'R2 left 4 and down 1', doc => moveBy(doc, ['R2'], [-4, 1]));
});

test('a part mirrored onto its own wiring: the wires through its pins are cut there and follow, nothing shorts', () => {
  // R between two rails that pass through its pins; mirrored, each pin comes to lie on the other's rail
  const d = sampleDoc(SE);
  d.items.push(part('R', 'two', 10, 10), part('T1', 'one', 4, 8), part('T2', 'one', 16, 8), part('T3', 'one', 4, 12), part('T4', 'one', 16, 12));
  d.items.push(wire('r1', [[4, 8], [16, 8]]), wire('r2', [[4, 12], [16, 12]]));
  run(d, 'R mirrored', doc => turn(doc, ['R'], [10, 10], 'v'));
});

test('a wire held by two moving parts moves whole, and a wire tapped onto it stretches along', () => {
  const d = sampleDoc(SE);
  d.items.push(part('A', 'two', 10, 10), part('B', 'two', 20, 10), part('T', 'one', 15, 18));
  d.items.push(wire('w', [[10, 12], [20, 12]]), wire('t', [[15, 12], [15, 18]]));
  run(d, 'A and B up 3', doc => moveBy(doc, ['A', 'B'], [0, -3]));
  assert.deepEqual(plain(M.byId(d, 'w').pts), [[10, 9], [20, 9]]);
  assert.deepEqual(plain(M.byId(d, 't').pts), [[15, 9], [15, 18]]);
});

test('a locked wire keeps its shape; a new wire keeps it connected', () => {
  const d = rc();
  M.byId(d, 'wt').locked = true;
  run(d, 'C down 4', doc => moveBy(doc, ['C'], [0, 4]));
  assert.deepEqual(plain(M.byId(d, 'wt').pts), [[10, 8], [22, 8]]);
});

test('sizing a part from a corner: its wires follow its pins around the other part', () => {
  // as the corner handle does: size 2 with the origin moved to (25,13)
  run(rc(), 'C sized 2 at (25,13)', doc => follow(doc, ['C'], () => { const C = M.byId(doc, 'C'); C.s = 2; C.x = 25; C.y = 13; },
    p => [25 + (p[0] - 22) * 2, 13 + (p[1] - 10) * 2]));
  run(rc(), 'C sized 0.5', doc => follow(doc, ['C'], () => { M.byId(doc, 'C').s = 0.5; }, p => [22 + (p[0] - 22) * 0.5, 10 + (p[1] - 10) * 0.5]));
});

test('a drag starts each step from the drawing as it was: the same end, however it got there; back to the start is no change', () => {
  const steps = [[1, 0], [2, 1], [4, 3], [6, 4], [3, 6], [6, 4]];
  const a = rc(), b = rc(), c = rc();
  drag(a, ['C'], steps);
  drag(b, ['C'], [[6, 4]]);
  assert.deepEqual(plain(a.items), plain(b.items));
  drag(c, ['C'], steps.concat([[2, 0], [0, 0]]));
  assert.deepEqual(plain(c.items), plain(rc().items));
});

// ---- small circuits of what went wrong before, the changes done as the editor does them
// A drag's steps or a move with the keys (editor.js applyMove): the plan made without the map, made again with it for
// a step where a pin comes onto the wiring through another moving pin (M.followCuts), each step from the start.
function editorMove(doc, ids, steps) {
  const items = ids.map(id => M.byId(doc, id)), orig = items.map(plain);
  let plan0 = null, plan = null, cuts = '';
  for (const d of steps) {
    const map = p => [p[0] + d[0], p[1] + d[1]];
    if (!plan) { plan = plan0 = M.followPlan(doc, ids); cuts = ''; }
    const c = M.followCuts ? M.followCuts(plan0, map) : '';
    if (c !== cuts) {
      items.forEach((it, i) => Object.assign(it, plain(orig[i])));
      M.followRestore(doc, plan, true);
      plan = c ? M.followPlan(doc, ids, map) : plan0; cuts = c;
    }
    items.forEach((it, i) => { Object.assign(it, plain(orig[i])); M.translate(it, d); });
    M.followApply(doc, plan, map);
  }
}
const nudge = (doc, ids, d) => editorMove(doc, ids, [d]);
// A turn or a mirror (editor.js turnSel): a part alone about its origin, more about the middle of their box. Returns
// where a point goes.
function turnSel(doc, ids, k) {
  const items = ids.map(id => M.byId(doc, id));
  let c;
  if (items.length === 1 && items[0].t === 'part') c = [items[0].x, items[0].y];
  else { let b = null; for (const it of items) b = SE.union(b, M.bounds(doc, it)); c = [Math.round((b[0] + b[2]) / 2), Math.round((b[1] + b[3]) / 2)]; }
  const turns = k === -1 ? 3 : 1, kk = k === -1 ? 1 : k;
  const map = p => { for (let i = 0; i < turns; i++) p = M.turnPoint(p, c, kk); return p; };
  follow(doc, ids, () => items.forEach(it => { for (let i = 0; i < turns; i++) M.turnItem(doc, it, c, kk); }), map, true);
  return map;
}
// Symbols drawn as the library draws them (markup in mm): a resistor (pins 4 above and below, a lead from each to the
// body), a source (a line from pin to pin through a circle: its leads end at the circle) and a MOSFET (drain and
// source leads 1 long, then the lines of its body).
const mm = v => +(v * SE.G).toFixed(4);
const drawn = pts => `<path d="M${pts.map(([x, y]) => `${mm(x)},${mm(y)}`).join(' L')}" style="fill:none;stroke:#000000;stroke-width:0.2646"/>`;
function libDoc() {
  const d = sampleDoc(SE);
  d.symbols.res = { name: 'Resistor', box: [-1, -4, 1, 4], pins: [[0, -4], [0, 4]], markup: drawn([[0, -4], [0, -2]]) + drawn([[0, 2], [0, 4]]) + drawn([[-0.6, -2], [0.6, -2], [0.6, 2], [-0.6, 2], [-0.6, -2]]) };
  d.symbols.src = { name: 'Source', box: [-2, -4, 2, 4], pins: [[0, -4], [0, 4]], markup: drawn([[0, -4], [0, 4]]) + `<circle r="${mm(2)}" style="fill:none;stroke:#000000;stroke-width:0.2646"/>` };
  d.symbols.mos = { name: 'MOSFET', box: [-4, -4, 4, 4], pins: [[1, -4], [1, 4], [-4, 2]],
    markup: drawn([[1, -4], [1, -3], [-1, -3]]) + drawn([[1, 4], [1, 3], [-1, 3]]) + drawn([[-1, -3.5], [-1, 3.5]]) + drawn([[-4, 2], [-2, 2], [-2, -3]]) + drawn([[1, -3], [3, -3], [3, 3], [1, 3]]) };
  return d;
}
const build = (parts, wires) => { const d = libDoc(); for (const p of parts) d.items.push(part(...p)); for (const w of wires) d.items.push(wire(...w)); return d; };
// A wire that turns back on itself (a spike).
const spikes = doc => doc.items.filter(i => i.t === 'wire').flatMap(w => {
  const P = w.pts, out = [];
  for (let i = 1; i < P.length - 1; i++) {
    const u = [Math.sign(P[i][0] - P[i - 1][0]), Math.sign(P[i][1] - P[i - 1][1])], v = [Math.sign(P[i + 1][0] - P[i][0]), Math.sign(P[i + 1][1] - P[i][1])];
    if ((u[0] || u[1]) && u[0] === -v[0] && u[1] === -v[1]) out.push(`${w.id} ${JSON.stringify(P)} back at ${P[i]}`);
  }
  return out;
});
// As run, and no wire turning back on itself; bodies: false where the change puts a part over wiring that stays (the
// wire in its body there is the user's doing).
function runAs(doc, what, fn, bodies = true) {
  const before = connected(doc), loose = M.looseEnds(doc).length;
  fn(doc);
  const c = compare(before, connected(doc));
  const tag = `${what}: ${JSON.stringify(plain(doc.items.filter(i => i.t === 'wire').map(w => [w.id, w.pts])))}`;
  assert.deepEqual(c.splits, [], 'connections lost, ' + tag);
  assert.deepEqual(c.merges, [], 'nets shorted, ' + tag);
  assert.ok(M.looseEnds(doc).length <= loose, 'new loose ends, ' + tag);
  assert.deepEqual(plain(slanted(doc)), [], 'slanted wire, ' + tag);
  assert.deepEqual(plain(spikes(doc)), [], 'wire turning back on itself, ' + tag);
  if (bodies) assert.deepEqual(inBodies(doc), [], 'wire through a body, ' + tag);
  return doc;
}
const ptsOf = (doc, id) => plain(M.byId(doc, id).pts);

test('two parts wired to each other, moved, turned or mirrored together: the wire between them moves whole, though other wires end on the same pins', () => {
  // R1 and R2 side by side, bottom pin to bottom pin by w; wires to terminals on all four pins
  const mk = () => build([['R1', 'res', 10, 10], ['R2', 'res', 20, 10], ['T1', 'one', 10, 2], ['T2', 'one', 20, 2], ['X', 'one', 4, 20], ['Y', 'one', 26, 20]],
    [['a', [[10, 2], [10, 6]]], ['c', [[20, 2], [20, 6]]], ['w', [[10, 14], [20, 14]]], ['x', [[10, 14], [10, 20], [4, 20]]], ['y', [[20, 14], [20, 20], [26, 20]]]]);
  for (const d of [[1, 0], [3, 0], [0, -3], [0, 1], [4, 2], [-5, 0], [0, 9], [11, 0], [-7, -13]]) {
    const doc = runAs(mk(), `R1 and R2 by ${d}`, doc => nudge(doc, ['R1', 'R2'], d));
    assert.deepEqual(ptsOf(doc, 'w'), [[10 + d[0], 14 + d[1]], [20 + d[0], 14 + d[1]]], `w moved whole by ${d}`);
  }
  for (const k of [1, -1, 'h', 'v']) {
    let map;
    const doc = runAs(mk(), `R1 and R2 turned ${k}`, doc => { map = turnSel(doc, ['R1', 'R2'], k); });
    assert.deepEqual(ptsOf(doc, 'w'), plain([[10, 14], [20, 14]].map(map)), `w turned whole (${k})`);
  }
});

test('two parts in series moved, turned or mirrored together: the wire between them moves whole, the wire on the joint stretches', () => {
  // R1 over R2, w between them; u from their joint to a terminal
  const mk = () => build([['R1', 'res', 10, 10], ['R2', 'res', 10, 22], ['T1', 'one', 24, 6], ['T2', 'one', 24, 18], ['T3', 'one', 24, 26]],
    [['w', [[10, 14], [10, 18]]], ['u', [[10, 18], [24, 18]]], ['v', [[10, 6], [24, 6]]], ['x', [[10, 26], [24, 26]]]]);
  for (const d of [[0, 6], [6, 0], [0, -6], [5, 3], [-4, 7], [-6, 0], [0, 10], [-12, 0], [9, -9]]) {
    const doc = runAs(mk(), `R1 and R2 by ${d}`, doc => nudge(doc, ['R1', 'R2'], d));
    assert.deepEqual(ptsOf(doc, 'w'), [[10 + d[0], 14 + d[1]], [10 + d[0], 18 + d[1]]], `w moved whole by ${d}`);
  }
  for (const k of [1, -1, 'h', 'v']) {
    let map;
    const doc = runAs(mk(), `R1 and R2 turned ${k}`, doc => { map = turnSel(doc, ['R1', 'R2'], k); });
    assert.deepEqual(ptsOf(doc, 'w'), plain([[10, 14], [10, 18]].map(map)), `w turned whole (${k})`);
  }
});

test('a part moved together with the piece of wire through its pin: the wires on the piece\'s ends stay joined to it', () => {
  // R lying, its pin (10,10) in the middle of the piece (10,8)-(10,12), whose ends are on the rails h1 and h2 and the wires top and bot
  const mk = () => build([['R', 'res', 14, 10, 1], ['T1', 'one', 10, 0], ['T2', 'one', 10, 22], ['T3', 'one', 24, 10], ['T4', 'one', 2, 8], ['T5', 'one', 16, 8], ['T6', 'one', 2, 12], ['T7', 'one', 16, 12]],
    [['top', [[10, 0], [10, 8]]], ['piece', [[10, 8], [10, 12]]], ['bot', [[10, 12], [10, 22]]], ['out', [[18, 10], [24, 10]]], ['h1', [[2, 8], [16, 8]]], ['h2', [[2, 12], [16, 12]]]]);
  for (const d of [[0, 4], [0, -4], [3, 0], [0, 9], [-12, 0], [12, 3]]) runAs(mk(), `R and the piece by ${d}`, doc => nudge(doc, ['R', 'piece'], d));
});

test('a wire tapped onto the middle of a moved wire stays where that wire still passes, and never comes to end on another net', () => {
  // m joins R1 and R2 (moved together); tee is tapped onto m at (10,17); cross (another net) crosses m at (10,19)
  const mk = () => build([['R1', 'res', 10, 10], ['R2', 'res', 10, 26], ['M', 'one', 2, 17], ['X1', 'one', 2, 19], ['X2', 'one', 18, 19], ['TA', 'one', 10, 2], ['TB', 'one', 10, 34]],
    [['m', [[10, 14], [10, 22]]], ['tee', [[2, 17], [10, 17]]], ['cross', [[2, 19], [18, 19]]], ['a', [[10, 2], [10, 6]]], ['b', [[10, 30], [10, 34]]]]);
  for (const d of [[0, 1], [0, 2], [0, 3], [0, -2]]) {
    const doc = runAs(mk(), `R1 and R2 by ${d}`, doc => nudge(doc, ['R1', 'R2'], d));
    assert.deepEqual(ptsOf(doc, 'tee'), [[2, 17], [10, 17]], `the tap stays (m still passes it), by ${d}`);
  }
  for (const d of [[0, 4], [3, 2], [3, 0]]) {
    const doc = runAs(mk(), `R1 and R2 by ${d}`, doc => nudge(doc, ['R1', 'R2'], d));
    const m = ptsOf(doc, 'm'), tee = ptsOf(doc, 'tee');
    assert.ok(M.onSegment(tee[tee.length - 1], m[0], m[m.length - 1]), `the tap ends on m, by ${d}: ${JSON.stringify(tee)}`);
  }
});

test('a part with a rail through each pin moved far along them: the new wires keep off the other rail\'s joint', () => {
  const mk = () => build([['R', 'res', 10, 10], ['T1', 'one', 4, 6], ['T2', 'one', 16, 6], ['T3', 'one', 4, 14], ['T4', 'one', 16, 14]], [['r1', [[4, 6], [16, 6]]], ['r2', [[4, 14], [16, 14]]]]);
  for (const d of [[0, 8], [0, 9], [0, 10], [0, 12], [0, -8], [0, -9], [0, -12]]) runAs(mk(), `R by ${d}`, doc => nudge(doc, ['R'], d));
  runAs(mk(), 'R dragged down by 12', doc => editorMove(doc, ['R'], [[0, 2], [0, 5], [0, 8], [0, 9], [0, 11], [0, 12]]));
});

test('a part moved far up past the rail through its top pin: the wire from its bottom pin goes around the rail\'s joint', () => {
  const mk = () => build([['R1', 'res', 10, 10], ['A', 'one', 0, 6], ['B', 'one', 20, 6], ['C', 'one', 10, 20]], [['rail', [[0, 6], [20, 6]]], ['down', [[10, 14], [10, 20]]]]);
  for (const d of [[0, -9], [0, -10], [0, -12], [0, -16]]) runAs(mk(), `R1 by ${d}`, doc => nudge(doc, ['R1'], d));
  runAs(mk(), 'R1 dragged up by 16', doc => editorMove(doc, ['R1'], [[0, -3], [0, -8], [0, -9], [0, -12], [0, -16]]));
});

test('wiring between parts turned or mirrored together goes around another net instead of coming onto it', () => {
  // A and B, their bottom pins wired below them; mirrored top to bottom, that wiring would come onto z (another net)
  const mk1 = () => build([['A', 'res', 10, 10], ['B', 'res', 20, 10], ['P', 'one', 4, 2], ['Q', 'one', 26, 2], ['Z1', 'one', 12, 2], ['Z2', 'one', 18, 2]],
    [['w', [[10, 14], [10, 18], [20, 18], [20, 14]]], ['p', [[4, 2], [10, 2], [10, 6]]], ['q', [[26, 2], [20, 2], [20, 6]]], ['z', [[12, 2], [18, 2]]]]);
  const mk2 = () => build([['A', 'res', 10, 10], ['B', 'res', 20, 10], ['Z1', 'one', 15, 0]], [['w', [[10, 14], [10, 16], [20, 16], [20, 14]]], ['z', [[15, 0], [15, 4]]]]);
  for (const [name, mk] of [['z a wire between terminals', mk1], ['z a wire\'s loose end', mk2]]) {
    for (const k of ['v', 'h', 1, -1]) runAs(mk(), `A and B turned ${k}, ${name}`, doc => turnSel(doc, ['A', 'B'], k));
  }
});

test('no wire turns back on itself: a wire tapped near the moved pin keeps its tap and runs on from there', () => {
  // as the LLC's diodes: D3 over D5, w between them, j tapped onto w at (10,15) just below D3's pin. D3 comes over the
  // tap (the wire in its body there is the move's), so bodies are not looked at.
  const mk = () => build([['D3', 'res', 10, 10], ['D5', 'res', 10, 22], ['J', 'one', 2, 15], ['T', 'one', 10, 2], ['U', 'one', 10, 30]],
    [['w', [[10, 18], [10, 14]]], ['j', [[2, 15], [10, 15]]], ['t', [[10, 2], [10, 6]]], ['u', [[10, 26], [10, 30]]]]);
  for (const d of [[0, 3], [0, 4], [0, 5], [0, 6]]) runAs(mk(), `D3 by ${d}`, doc => nudge(doc, ['D3'], d), false);
  for (const s of [2, 3]) runAs(mk(), `D3 sized ${s}`, doc => follow(doc, ['D3'], () => { M.byId(doc, 'D3').s = s; }, p => [10 + (p[0] - 10) * s, 10 + (p[1] - 10) * s]), false);
});

test('a MOSFET turned or mirrored beside a source: new wiring keeps out of the source\'s circle (only its leads, as drawn, may be run along)', () => {
  // the LLC's left leg: M6 over M9 and M7 over M8, the source V left of them; rails top and bottom, taps on the switch nodes
  const mk = () => build([['M6', 'mos', 50, 54], ['M7', 'mos', 61, 54], ['M8', 'mos', 61, 66], ['M9', 'mos', 50, 66], ['V', 'src', 43, 60]],
    [['w13', [[51, 58], [51, 62]]], ['w14', [[62, 58], [62, 62]]], ['w15', [[43, 50], [43, 56]]], ['w16', [[43, 64], [43, 70]]],
      ['w36', [[43, 50], [62, 50]]], ['w37', [[43, 70], [62, 70]]], ['w38', [[51, 59], [68, 59]]], ['w39', [[62, 61], [68, 61]]]]);
  // wire in V's box (41,56)-(45,64) other than on its leads: x = 43 from a pin to the circle (y 56..58 and 62..64)
  const inSource = doc => doc.items.filter(i => i.t === 'wire').flatMap(w => w.pts.slice(1).map((p, i) => [w.pts[i], p]).filter(([a, b]) => {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    if (x1 <= 41.05 || x0 >= 44.95 || y1 <= 56.05 || y0 >= 63.95) return false;
    return !(x0 === 43 && x1 === 43 && (y1 <= 58 || y0 >= 62));
  }).map(s => `${w.id} ${JSON.stringify(s)}`));
  for (const [id, k] of [['M9', 'v'], ['M9', 'h'], ['M9', 1], ['M9', -1], ['M6', 'v'], ['M7', 'v'], ['M8', 'v']]) {
    const doc = runAs(mk(), `${id} turned ${k}`, doc => turnSel(doc, [id], k));
    assert.deepEqual(plain(inSource(doc)), [], `${id} turned ${k}: wire in the source's circle`);
  }
});
