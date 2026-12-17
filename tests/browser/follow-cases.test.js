// The wires that follow, on drawings the fuzz (follow-fuzz.test.js, other seeds) found them wrong on: each case is a
// drawing as it was, a selection and one change (n: the arrow keys by [dx, dy]; t: a turn 1 / -1 or a mirror 'h' /
// 'v'; s: a size; d: a mouse drag by [dx, dy], with the keys pressed half way and at the end). After it nothing that
// was connected comes apart, and nets join only where the change itself puts something (a moved pin on a pin, or on a
// wire that passes there and did before; a moved wire on what it touches: see _follow-judge.js); no wire is left with
// fewer than two points, a point twice in a row, a new diagonal or a new place where it turns back on itself (runs
// back along the line it came); the change is one undo step. A case drawn by hand
// may name its nets after the change (nets: the wires and pins, as wire ids and part:pin, that are connected), for
// what the judge cannot see (wires with no pins on them).
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor } = require('./_page');
const { installFollowJudge } = require('./_follow-judge');
const CASES = require('./fixtures/follow-cases.json');

const open = browserFor(test);

// In the page: the drawing of case C, its change, and what the judge (_follow-judge.js) says of it.
function replay(C) {
  const E = SE.ed, M = SE.model, same = SE.same, G = SE.G, J = window.FollowJudge;
  E.doc = M.newDoc(); E.hist = []; E.redoStack = []; E.sel.clear(); E.drag = null;
  for (const it of C.items) {
    const x = JSON.parse(JSON.stringify(it));
    if (x.t === 'part') { const s = E.lib.symbols.find(y => y.name === x.sym); if (!s) return { missing: x.sym }; E.useSymbol(s.id); x.sym = s.id; }
    E.doc.items.push(x);
  }
  E.changed('replay'); E.fit();
  const svg = document.getElementById('canvas');
  svg.setPointerCapture = () => {}; svg.hasPointerCapture = () => false; svg.releasePointerCapture = () => {};
  const scr = (gx, gy) => { const p = new DOMPoint(gx * G, gy * G).matrixTransform(document.getElementById('drawing').getScreenCTM()); return [p.x, p.y]; };
  const pe = (type, x, y, el) => (el || svg).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  const key = k => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: k === 'R', bubbles: true }));
  const s0 = J.before(E.doc), h0 = E.hist.length, was = JSON.stringify(E.doc);
  const { sel, op } = C;
  E.select(sel);
  let drag = null;
  if (op[0] === 'n') E.nudge(op[1]);
  else if (op[0] === 't') E.turnSel(op[1]);
  else if (op[0] === 's') E.sizeSel(op[1]);
  else {
    // pressed on the middle of the first item (with no handles showing for a lone one), moved in steps
    const it = M.byId(E.doc, sel[0]);
    let at;
    if (it.t === 'wire') { const P = it.pts; at = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2]; }
    else { const b = M.bounds(E.doc, it); at = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
    if (sel.length === 1) E.select([]);
    E.fit(); E.drawOverlay();
    const [x, y] = scr(at[0], at[1]), [x1] = scr(at[0] + 1, at[1]), st = x1 - x;
    pe('pointerdown', x, y, document.elementFromPoint(x, y));
    drag = E.drag && E.drag.type;
    const d = op[1], mid = [Math.round(d[0] / 2), Math.round(d[1] / 2)];
    for (let k = 1; k <= 3; k++) pe('pointermove', x + mid[0] * st * k / 3, y + mid[1] * st * k / 3);
    if (op[2]) key(op[2]);
    for (let k = 1; k <= 3; k++) pe('pointermove', x + (mid[0] + (d[0] - mid[0]) * k / 3) * st, y + (mid[1] + (d[1] - mid[1]) * k / 3) * st);
    if (op[3]) key(op[3]);
    pe('pointermove', x + d[0] * st, y + d[1] * st);
    pe('pointerup', x + d[0] * st, y + d[1] * st);
  }
  // a sizing moves no wire, selected or not
  const moved = new Set([...E.sel].filter(id => { const it = M.byId(E.doc, id); return !(op[0] === 's' && it && it.t === 'wire'); }));
  const v = J.judge(s0, E.doc, moved);
  // the wires: two points at least, none twice in a row, no new diagonal, no new turning back
  const geom = [], diag = P => { let n = 0; for (let i = 0; i + 1 < P.length; i++) if (P[i][0] !== P[i + 1][0] && P[i][1] !== P[i + 1][1]) n++; return n; };
  const back = P => { let n = 0; for (let i = 1; i + 1 < P.length; i++) { const u = [P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]], v = [P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]]; if (u[0] * v[1] - u[1] * v[0] === 0 && u[0] * v[0] + u[1] * v[1] < 0) n++; } return n; };
  for (const w of E.doc.items.filter(i => i.t === 'wire')) {
    const P = w.pts, P0 = s0.wires.get(w.id);
    if (P.length < 2 || P.some((p, i) => i > 0 && same(p, P[i - 1])) || diag(P) > (P0 ? diag(P0) : 0) || back(P) > (P0 ? back(P0) : 0)) geom.push(w.id + ' ' + JSON.stringify(P));
  }
  // the nets of the case's own wires (those still there) and pins, as groups in order
  let nets = null;
  if (C.nets) {
    const nf = M.netsOf(E.doc), g = new Map(), add = (k, name) => { if (!g.has(k)) g.set(k, []); g.get(k).push(name); };
    for (const it of C.items) {
      if (it.t === 'wire') { if (M.byId(E.doc, it.id)) add(nf('w:' + it.id), it.id); }
      else if (M.pinned(it)) M.pinsOf(E.doc, M.byId(E.doc, it.id)).forEach((p, k) => add(nf('p:' + it.id + ':' + k), it.id + ':' + k));
    }
    nets = [...g.values()].map(x => x.sort()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }
  return { apart: v.apart.slice(0, 3), joined: v.joined.slice(0, 3), counts: [v.apart.length, v.joined.length], geom, drag, steps: E.hist.length - h0, changed: JSON.stringify(E.doc) !== was, nets };
}

for (const C of CASES) {
  test(`${C.why} (${C.example}, ${JSON.stringify(C.op)})`, async () => {
    const { page, errors, close } = await open();
    await page.evaluate(installFollowJudge);
    const r = await page.evaluate(replay, C);
    await close();
    assert.equal(r.missing, undefined, `symbol ${r.missing} not in the library`);
    if (C.op[0] === 'd') assert.equal(r.drag, 'move', 'the press starts a move');
    assert.deepEqual({ changed: r.changed, steps: r.steps }, { changed: true, steps: 1 }, 'one undo step for the change');
    assert.deepEqual({ apart: r.apart, joined: r.joined, geom: r.geom, errors }, { apart: [], joined: [], geom: [], errors: [] }, `pins come apart or join: ${JSON.stringify(r.counts)}`);
    if (C.nets) assert.deepEqual(r.nets, C.nets.map(x => x.slice().sort()).sort((a, b) => (a[0] < b[0] ? -1 : 1)), 'the nets after the change');
  });
}
