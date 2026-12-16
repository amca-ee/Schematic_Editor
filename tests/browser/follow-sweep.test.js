// The wires that follow, over every example in the editor itself (Edge by default; PW_CHANNEL=chromium for
// Playwright's own): every part and pinned graphic alone, and every pair of parts joined by a wire, moved a little and
// far with the keys, turned both ways and mirrored. Nothing that was connected comes apart, and nets come together only
// where a moved pin lands on a pin, or on a wire that stays, of another net (the user's placing). What the sweep leaves
// out is logged.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const URL_ = pathToFileURL(path.join(__dirname, '..', '..', 'web', 'index.html')).href + '?offline';
let browser;
test.before(async () => {
  const channel = process.env.PW_CHANNEL || 'msedge';
  browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
});
test.after(async () => { if (browser) await browser.close(); });

// In the page, for one example: every change of the sweep from a fresh drawing, and what it did to the nets.
function sweep(exId) {
  const E = SE.ed, M = SE.model, same = SE.same;
  // what lies on point p of the points P of a wire
  const touch = (P, p) => {
    const n = P.length;
    if (same(P[0], p) || same(P[n - 1], p)) return 'end';
    for (let i = 1; i < n - 1; i++) if (same(P[i], p)) return 'corner';
    for (let i = 0; i < n - 1; i++) if (M.onSegment(p, P[i], P[i + 1])) return 'mid';
    return null;
  };
  // which pins are connected: a wire end or a pin connects to what lies on its point; two wire corners on one point
  // connect; crossings do not
  function nets(doc) {
    const wires = doc.items.filter(i => i.t === 'wire'), pins = [];
    for (const it of doc.items) if (M.pinned(it)) M.pinsOf(doc, it).forEach((p, k) => pins.push({ id: it.id + ':' + k, item: it.id, p }));
    const parent = new Map();
    const add = x => { if (!parent.has(x)) parent.set(x, x); };
    const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x; };
    const uni = (a, b) => { add(a); add(b); const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };
    for (const q of pins) { add('p' + q.id); for (const w of wires) if (touch(w.pts, q.p)) uni('p' + q.id, 'w' + w.id); }
    for (const q of pins) for (const r of pins) if (q !== r && same(q.p, r.p)) uni('p' + q.id, 'p' + r.id);
    for (const w of wires) {
      add('w' + w.id);
      w.pts.forEach((p, i) => {
        const end = i === 0 || i === w.pts.length - 1;
        for (const o of wires) { if (o === w) continue; const t = touch(o.pts, p); if (t && (end || t !== 'mid')) uni('w' + w.id, 'w' + o.id); }
      });
    }
    const net = new Map();
    for (const k of parent.keys()) net.set(k, find(k));
    return { pins, net };
  }
  const ex = E.examples().find(x => x.id === exId);
  const fresh = () => { E.doc = M.newDoc(); E.hist = []; E.redoStack = []; E.sel.clear(); E.drag = null; return E.insertExample(ex, [80, 60]); };
  // alone: two steps each way, far (9 and 12 steps), turned both ways, mirrored both ways; pairs: as many kinds
  const ALONE = [['n', [2, 0]], ['n', [0, 2]], ['n', [-2, 0]], ['n', [0, -2]], ['n', [0, 9]], ['n', [9, 0]], ['n', [0, -12]], ['n', [-12, 0]], ['t', 1], ['t', -1], ['t', 'h'], ['t', 'v']];
  const PAIRS = [['n', [2, 0]], ['n', [0, 2]], ['n', [-3, 1]], ['n', [0, -7]], ['n', [0, 9]], ['n', [-12, 0]], ['n', [10, -11]], ['t', 1], ['t', -1], ['t', 'h'], ['t', 'v']];
  const bad = [], landed = [];
  let ops = 0;
  const run = (what, sel, op) => {
    const a = nets(E.doc), before = new Map(E.doc.items.filter(i => i.t === 'wire').map(w => [w.id, w.pts.map(p => p.slice())]));
    E.select(sel);
    if (op[0] === 'n') E.nudge(op[1]); else E.turnSel(op[1]);
    ops++;
    const b = nets(E.doc), moved = new Set(sel), now = new Map(E.doc.items.filter(i => i.t === 'wire').map(w => [w.id, w]));
    // the nets as they were, joined where a moved pin landed: on a pin of another net that stays, or on a wire of
    // another net at a point that wire passed before and still passes
    const parent = new Map();
    const find = x => { if (!parent.has(x)) parent.set(x, x); while (parent.get(x) !== x) x = parent.get(x); return x; };
    const uni = (x, y) => { parent.set(find(x), find(y)); };
    const lands = [];
    for (const q of b.pins) {
      if (!moved.has(q.item)) continue;
      const own = a.net.get('p' + q.id);
      for (const o of b.pins) if (!moved.has(o.item) && same(o.p, q.p) && a.net.get('p' + o.id) !== own) { uni(own, a.net.get('p' + o.id)); lands.push(`pin ${q.id} on pin ${o.id}`); }
      for (const [id, P] of before) {
        const w = now.get(id), wn = a.net.get('w' + id);
        if (wn === own || moved.has(id) || !w || !touch(P, q.p) || !touch(w.pts, q.p)) continue;
        uni(own, wn); lands.push(`pin ${q.id} on wire ${id}`);
      }
    }
    const ids = a.pins.map(q => q.id).filter(id => b.net.has('p' + id));
    let split = 0, merge = 0, unexplained = 0;
    const ex1 = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const x = a.net.get('p' + ids[i]) === a.net.get('p' + ids[j]), y = b.net.get('p' + ids[i]) === b.net.get('p' + ids[j]);
      if (x && !y) { split++; if (ex1.length < 3) ex1.push(`${ids[i]}|${ids[j]} apart`); }
      if (!x && y) { merge++; if (find(a.net.get('p' + ids[i])) !== find(a.net.get('p' + ids[j]))) { unexplained++; if (ex1.length < 3) ex1.push(`${ids[i]}|${ids[j]} joined`); } }
    }
    const tag = `${what} ${JSON.stringify(op)}`;
    if (split || unexplained) bad.push(`${tag}: split ${split}, merge ${merge} (${unexplained} not where a pin landed) ${ex1.join(' ')}`);
    else if (merge) landed.push(`${tag}: ${merge} joined by ${lands.slice(0, 2).join('; ')}`);
  };
  const ids = fresh();
  const items = ids.map(id => M.byId(E.doc, id));
  const alone = items.map((it, k) => (it && M.pinned(it) ? k : -1)).filter(k => k >= 0);
  // pairs: parts (or pinned graphics) joined directly by one wire, an end on a pin of each
  const pinsOf = k => M.pinsOf(E.doc, items[k]);
  const pairs = [];
  for (const w of E.doc.items.filter(i => i.t === 'wire')) {
    const e0 = w.pts[0], e1 = w.pts[w.pts.length - 1];
    const A = alone.find(k => pinsOf(k).some(p => same(p, e0))), B = alone.find(k => pinsOf(k).some(p => same(p, e1)));
    if (A != null && B != null && A !== B && !pairs.some(p => (p[0] === A && p[1] === B) || (p[0] === B && p[1] === A))) pairs.push([A, B]);
  }
  const kinds = {};
  for (const it of items) if (it && !M.pinned(it)) kinds[it.t] = (kinds[it.t] || 0) + 1;
  for (const i of alone) for (const op of ALONE) { const f = fresh(); run(`${exId} #${i}`, [f[i]], op); }
  for (const [i, j] of pairs) for (const op of PAIRS) { const f = fresh(); run(`${exId} pair #${i},#${j}`, [f[i], f[j]], op); }
  const left = `${exId}: ${alone.length} items alone, ${pairs.length} pairs; left out ${Object.entries(kinds).map(([t, n]) => `${n} ${t}`).join(', ') || 'nothing'} (no pins)`;
  return { ops, bad, landed, left };
}

test('every pinned item and every wired pair of every example, moved, turned or mirrored: nothing comes apart, nets join only where a pin lands', async t => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_);
  await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
  const t0 = Date.now();
  const exIds = await page.evaluate(() => SE.ed.examples().map(e => e.id));
  let ops = 0;
  const bad = [], landed = [], left = [];
  for (const exId of exIds) {
    const r = await page.evaluate(sweep, exId);
    ops += r.ops; bad.push(...r.bad); landed.push(...r.landed); left.push(r.left);
  }
  t.diagnostic(`${ops} changes over ${exIds.length} examples in ${((Date.now() - t0) / 1000).toFixed(1)} s; ${landed.length} joined nets where a moved pin landed (the user's placing), e.g. ${landed.slice(0, 3).join(' | ')}`);
  t.diagnostic('left out: wires, texts and graphics without pins as the selection; groups of more than two; parts not joined by a wire of their own; sizing; drags with the mouse (each step is the keys\' applyMove)');
  for (const l of left) t.diagnostic(l);
  assert.ok(exIds.length >= 20 && ops >= 3000, `${ops} changes over ${exIds.length} examples`);
  assert.deepEqual(bad, [], `${bad.length} of ${ops} changes`);
  assert.deepEqual(errors, []);
  await ctx.close();
});
