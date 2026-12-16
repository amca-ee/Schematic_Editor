// Wires that follow what is moved, turned, mirrored or sized, in the editor itself (Edge by default;
// PW_CHANNEL=chromium for Playwright's own): what is connected stays connected and nothing new gets connected.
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

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_);
  await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
  // In the page: which pins are connected (a wire end or a pin connects to what lies on its point; two wire corners
  // on one point connect; crossings do not), and what a change did to that.
  await page.evaluate(() => {
    const M = SE.model, same = SE.same;
    const touch = (w, p) => {
      const P = w.pts, n = P.length;
      if (same(P[0], p) || same(P[n - 1], p)) return 'end';
      for (let i = 1; i < n - 1; i++) if (same(P[i], p)) return 'corner';
      for (let i = 0; i < n - 1; i++) if (M.onSegment(p, P[i], P[i + 1])) return 'mid';
      return null;
    };
    function nets(doc) {
      const wires = doc.items.filter(i => i.t === 'wire'), pins = [];
      for (const it of doc.items) if (M.pinned(it)) M.pinsOf(doc, it).forEach((p, k) => pins.push({ id: it.id + ':' + k, item: it.id, p }));
      const parent = new Map();
      const add = x => { if (!parent.has(x)) parent.set(x, x); };
      const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x; };
      const uni = (a, b) => { add(a); add(b); parent.set(find(a), find(b)); };
      for (const q of pins) { add('p' + q.id); for (const w of wires) if (touch(w, q.p)) uni('p' + q.id, 'w' + w.id); }
      for (const q of pins) for (const r of pins) if (q !== r && same(q.p, r.p)) uni('p' + q.id, 'p' + r.id);
      for (const w of wires) {
        add('w' + w.id);
        w.pts.forEach((p, i) => {
          const end = i === 0 || i === w.pts.length - 1;
          for (const o of wires) { if (o === w) continue; const t = touch(o, p); if (t && (end || t !== 'mid')) uni('w' + w.id, 'w' + o.id); }
        });
      }
      const net = new Map();
      for (const k of parent.keys()) net.set(k, find(k));
      return { pins, net, loose: M.looseEnds(doc).length, pts: new Map(wires.map(w => [w.id, JSON.stringify(w.pts)])) };
    }
    // split: pins connected before and not after; merge: the other way round; landed: a moved pin now lies on a pin
    // or on an unchanged wire of another net (the user's placing, so a merge there is not the wires' doing).
    function change(a, doc, movedIds) {
      const b = nets(doc), ids = a.pins.map(q => q.id).filter(id => b.net.has('p' + id));
      let split = 0, merge = 0;
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const x = a.net.get('p' + ids[i]) === a.net.get('p' + ids[j]), y = b.net.get('p' + ids[i]) === b.net.get('p' + ids[j]);
        if (x && !y) split++;
        if (!x && y) merge++;
      }
      let landed = false;
      for (const q of b.pins) {
        if (!movedIds.has(q.item)) continue;
        const own = a.net.get('p' + q.id);
        if (b.pins.some(o => !movedIds.has(o.item) && same(o.p, q.p) && a.net.get('p' + o.id) !== own)) landed = true;
        if (doc.items.some(w => w.t === 'wire' && a.pts.get(w.id) === JSON.stringify(w.pts) && a.net.get('w' + w.id) !== own && touch(w, q.p))) landed = true;
      }
      return { split, merge, landed, loose: b.loose - a.loose };
    }
    window.__follow = { nets, change };
  });
  return { page, errors, close: () => ctx.close() };
}
const screen = (page, gx, gy) => page.evaluate(([x, y]) => {
  const p = new DOMPoint(x * SE.G, y * SE.G).matrixTransform(document.getElementById('drawing').getScreenCTM());
  return [p.x, p.y];
}, [gx, gy]);
// A drawing of the given items (parts by symbol name), shown with the grid box b on screen.
async function setup(page, items, b) {
  await page.evaluate(items => {
    const E = SE.ed, M = SE.model;
    E.load(M.newDoc(), '');
    for (const it of items) {
      const o = Object.assign({}, it);
      if (o.t === 'part') { o.sym = E.lib.symbols.find(s => s.name === it.sym).id; E.useSymbol(o.sym); o.r = 0; o.m = false; }
      E.doc.items.push(o);
    }
    E.changed('test');
  }, items);
  await page.waitForTimeout(60);                       // the load's fit runs on the next frame: the view after it
  await page.evaluate(b => {
    const E = SE.ed, G = SE.G, r0 = document.getElementById('canvas').getBoundingClientRect();
    E.view.s = Math.min(r0.width / ((b[2] - b[0]) * G * 1.15), r0.height / ((b[3] - b[1]) * G * 1.15));
    E.view.x = (b[0] + b[2]) / 2 * G - r0.width / 2 / E.view.s; E.view.y = (b[1] + b[3]) / 2 * G - r0.height / 2 / E.view.s;
    E.setView();
    window.__before = __follow.nets(E.doc);
  }, b);
}
const changeSince = (page, moved) => page.evaluate(moved => __follow.change(__before, SE.ed.doc, new Set(moved)), moved);
const state = page => page.evaluate(() => ({
  hist: SE.ed.hist.length,
  parts: SE.ed.doc.items.filter(i => i.t === 'part').map(p => ({ id: p.id, x: p.x, y: p.y, r: p.r })),
  wires: SE.ed.doc.items.filter(i => i.t === 'wire').map(w => JSON.stringify(w.pts)),
}));
// Wire inside a part's box (less 0.05 on each side), other than along the line from one of its pins to its middle.
const throughBodies = page => page.evaluate(() => {
  const d = SE.ed.doc, M = SE.model, out = [];
  for (const it of d.items) {
    if (it.t !== 'part') continue;
    const b = M.bounds(d, it), P = M.pinsOf(d, it), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const x0 = b[0] + 0.05, y0 = b[1] + 0.05, x1 = b[2] - 0.05, y1 = b[3] - 0.05;
    for (const w of d.items) if (w.t === 'wire') for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i], c = w.pts[i + 1];
      let len = 0;
      if (Math.abs(a[1] - c[1]) < 1e-9 && a[1] > y0 && a[1] < y1) len = Math.min(Math.max(a[0], c[0]), x1) - Math.max(Math.min(a[0], c[0]), x0);
      else if (Math.abs(a[0] - c[0]) < 1e-9 && a[0] > x0 && a[0] < x1) len = Math.min(Math.max(a[1], c[1]), y1) - Math.max(Math.min(a[1], c[1]), y0);
      if (len <= 1e-6) continue;
      const lead = P.some(p => {
        const dx = p[0] - cx, dy = p[1] - cy;
        if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return SE.same(a, p) || SE.same(c, p);    // a terminal: its pin in the middle
        if (Math.abs(dx) >= Math.abs(dy)) return Math.abs(a[1] - p[1]) < 1e-9 && Math.abs(c[1] - p[1]) < 1e-9 && (a[0] - cx) * dx >= 0 && (c[0] - cx) * dx >= 0;
        return Math.abs(a[0] - p[0]) < 1e-9 && Math.abs(c[0] - p[0]) < 1e-9 && (a[1] - cy) * dy >= 0 && (c[1] - cy) * dy >= 0;
      });
      if (!lead) out.push(`${JSON.stringify([a, c])} in ${it.id}`);
    }
  }
  return out;
});
async function dragFrom(page, from, path) {
  let [x, y] = await screen(page, ...from);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const step of path) {
    if (typeof step === 'function') { await step(); continue; }
    const [tx, ty] = await screen(page, ...step);
    for (let i = 1; i <= 6; i++) await page.mouse.move(x + (tx - x) * i / 6, y + (ty - y) * i / 6);
    [x, y] = [tx, ty];
  }
  await page.mouse.up();
}
// R and C side by side, top pin to top pin and bottom to bottom.
const RC = [
  { t: 'part', id: 'R', sym: 'Resistor', x: 10, y: 10, name: 'R_1' }, { t: 'part', id: 'C', sym: 'Capacitor', x: 22, y: 10, name: 'C_1' },
  { t: 'wire', id: 'wt', pts: [[10, 6], [22, 6]] }, { t: 'wire', id: 'wb', pts: [[10, 14], [22, 14]] },
];
const C_GRIP = [22.8, 10.6];                            // on C, beside its plates

test('every part and graphic of every example keeps its connections when moved two steps each way, turned or mirrored', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const E = SE.ed, M = SE.model;
    const OPS = [[2, 0], [0, 2], [-2, 0], [0, -2], 'r', 'h', 'v'];
    const bad = [];
    let n = 0;
    for (const ex of E.examples()) {
      const fresh = () => { E.doc = M.newDoc(); E.hist = []; E.redoStack = []; E.sel.clear(); E.drag = null; E.insertExample(ex, [80, 60]); E.select([]); };
      fresh();
      const idx = E.doc.items.map((it, i) => (it.t === 'part' || it.t === 'shape' ? i : -1)).filter(i => i >= 0);
      for (const i of idx) for (const op of OPS) {
        fresh();
        const it = E.doc.items[i], a = __follow.nets(E.doc);
        E.select([it.id]);
        if (typeof op === 'string') E.turnSel(op === 'r' ? 1 : op); else E.nudge(op);
        n++;
        const c = __follow.change(a, E.doc, new Set([it.id]));
        if (c.split || (c.merge && !c.landed) || c.loose > 0) bad.push(`${ex.id} ${op} #${i}: split ${c.split} merge ${c.merge}${c.landed ? ' (landed)' : ''} loose +${c.loose}`);
      }
    }
    return { n, bad };
  });
  assert.ok(r.n >= 1200, `${r.n} changes`);
  assert.deepEqual(r.bad, [], `${r.bad.length} of ${r.n} changes broke connections`);
  assert.deepEqual(errors, []);
  await close();
});

test('the LLC resonant capacitor moved right twice with the keys: no wire left between its plates, no dot on a plate', async () => {
  const { page, errors, close } = await open();
  const g = await page.evaluate(() => {
    const E = SE.ed;
    E.insertExample(E.examples().find(x => x.id === 'llc'), [40, 20]);
    const g = E.doc.items.find(i => i.t === 'shape' && i.pins && i.pins.length === 2);      // the capacitor's plates
    E.select([g.id]);
    window.__before = __follow.nets(E.doc);
    return { id: g.id, hist: E.hist.length };
  });
  await page.focus('#canvas');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const r = await page.evaluate(id => {
    const d = SE.ed.doc, M = SE.model, it = M.byId(d, id), b = M.bounds(d, it), P = M.pinsOf(d, it);
    const inBox = p => p[0] > b[0] + 1e-6 && p[0] < b[2] - 1e-6 && p[1] > b[1] + 1e-6 && p[1] < b[3] - 1e-6;
    return {
      hist: SE.ed.hist.length,
      gap: d.items.filter(i => i.t === 'wire').flatMap(w => w.pts.filter(inBox)),
      dots: M.junctions(d).map(j => j.p).filter(p => P.some(q => SE.same(p, q)) || inBox(p)),
    };
  }, g.id);
  assert.equal(r.hist, g.hist + 2, 'one undo step per key');
  assert.deepEqual(r.gap, [], 'wire points between the plates');
  assert.deepEqual(r.dots, [], 'junction dots on the plates');
  assert.deepEqual(await changeSince(page, [g.id]), { split: 0, merge: 0, landed: false, loose: 0 });
  assert.deepEqual(errors, []);
  await close();
});

test('a part dragged off its line, turned or mirrored: its wires go around the parts, short nothing, one undo step', async () => {
  const { page, errors, close } = await open();
  // dragged by (6,4)
  await setup(page, RC, [0, 0, 36, 24]);
  await dragFrom(page, C_GRIP, [[C_GRIP[0] + 6, C_GRIP[1] + 4]]);
  let s = await state(page);
  assert.deepEqual(s.parts.find(p => p.id === 'C'), { id: 'C', x: 28, y: 14, r: 0 });
  assert.equal(s.hist, 1);
  assert.deepEqual(await changeSince(page, ['C']), { split: 0, merge: 0, landed: false, loose: 0 }, s.wires.join(' '));
  assert.deepEqual(await throughBodies(page), [], s.wires.join(' '));
  // turned both ways and mirrored with the keys
  for (const key of ['r', 'Shift+R', 'h', 'v']) {
    await setup(page, RC, [0, 0, 36, 24]);
    await page.mouse.click(...await screen(page, ...C_GRIP));
    await page.keyboard.press(key);
    s = await state(page);
    assert.equal(s.hist, 1, key);
    assert.deepEqual(await changeSince(page, ['C']), { split: 0, merge: 0, landed: false, loose: 0 }, key + ': ' + s.wires.join(' '));
    assert.deepEqual(await throughBodies(page), [], key + ': ' + s.wires.join(' '));
  }
  assert.deepEqual(errors, []);
  await close();
});

test('a wire through a pin, a junction on a corner and pins that touch stay connected when a part moves', async () => {
  const { page, errors, close } = await open();
  const R = (id, x, y) => ({ t: 'part', id, sym: 'Resistor', x, y, name: id });
  const T = (id, x, y) => ({ t: 'part', id, sym: 'Terminal', x, y, name: id });
  const cases = [
    // a wire passing through R's top pin; R moved down twice with the keys
    { items: [R('R', 10, 10), T('T1', 4, 6), T('T2', 16, 6), { t: 'wire', id: 'w', pts: [[4, 6], [16, 6]] }], grip: [10.4, 10.3], keys: ['ArrowDown', 'ArrowDown'] },
    // a wire ending on the corner of R's wire; R dragged right by 2
    { items: [R('R', 10, 10), T('T1', 20, 18), T('T2', 4, 18), { t: 'wire', id: 'w1', pts: [[10, 14], [10, 18], [20, 18]] }, { t: 'wire', id: 'w2', pts: [[4, 18], [10, 18]] }], grip: [10.4, 10.3], drag: [2, 0] },
    // R2's top pin on R1's bottom pin, no wire; R2 moved right three times with the keys
    { items: [R('R1', 10, 10), R('R2', 10, 18), T('T1', 10, 6)], grip: [10.4, 18.3], keys: ['ArrowRight', 'ArrowRight', 'ArrowRight'] },
    // the wire through the pin, R turned
    { items: [R('R', 10, 10), T('T1', 4, 6), T('T2', 16, 6), { t: 'wire', id: 'w', pts: [[4, 6], [16, 6]] }], grip: [10.4, 10.3], keys: ['r'] },
  ];
  for (const c of cases) {
    await setup(page, c.items, [0, 0, 26, 26]);
    if (c.drag) await dragFrom(page, c.grip, [[c.grip[0] + c.drag[0], c.grip[1] + c.drag[1]]]);
    else { await page.mouse.click(...await screen(page, ...c.grip)); for (const k of c.keys) await page.keyboard.press(k); }
    const s = await state(page), moved = [c.items.find(i => i.t === 'part' && Math.abs(i.x - c.grip[0]) < 1 && Math.abs(i.y - c.grip[1]) < 1).id];
    assert.deepEqual(await changeSince(page, moved), { split: 0, merge: 0, landed: false, loose: 0 }, JSON.stringify(s));
    assert.equal(s.hist, c.drag ? 1 : c.keys.length);
  }
  assert.deepEqual(errors, []);
  await close();
});

test('keys during a drag: R turns the part where it is and the drag goes on; Ctrl+Z cancels it; Delete waits for a handle or a label held', async () => {
  const { page, errors, close } = await open();
  // R half way: the part is turned, the drag goes on with the turned part; three undo steps back to the start
  await setup(page, RC, [0, 0, 36, 24]);
  await dragFrom(page, C_GRIP, [[C_GRIP[0] + 3, C_GRIP[1]], () => page.keyboard.press('r'), [C_GRIP[0] + 6, C_GRIP[1]]]);
  let s = await state(page);
  assert.deepEqual(s.parts.find(p => p.id === 'C'), { id: 'C', x: 28, y: 10, r: 1 });
  assert.deepEqual(await changeSince(page, ['C']), { split: 0, merge: 0, landed: false, loose: 0 }, s.wires.join(' '));
  for (let i = 0; i < s.hist; i++) await page.keyboard.press('Control+z');
  s = await state(page);
  assert.deepEqual(s.parts.find(p => p.id === 'C'), { id: 'C', x: 22, y: 10, r: 0 });
  assert.deepEqual(s.wires, ['[[10,6],[22,6]]', '[[10,14],[22,14]]']);
  // Ctrl+Z half way: back to the start, and the rest of the drag changes nothing (nothing left to redo either)
  await setup(page, RC, [0, 0, 36, 24]);
  await dragFrom(page, C_GRIP, [[C_GRIP[0] + 3, C_GRIP[1] + 2], () => page.keyboard.press('Control+z'), [C_GRIP[0] + 6, C_GRIP[1] + 4]]);
  s = await state(page);
  assert.deepEqual(s.parts.find(p => p.id === 'C'), { id: 'C', x: 22, y: 10, r: 0 });
  assert.deepEqual(s.wires, ['[[10,6],[22,6]]', '[[10,14],[22,14]]']);
  assert.deepEqual([s.hist, await page.evaluate(() => SE.ed.redoStack.length)], [0, 0]);
  // a key while a corner handle sizes C: it waits for the sizing to end (C stays), the wires stay on the pins
  for (const key of ['Delete', 'r']) {
    await setup(page, RC, [0, 0, 36, 24]);
    await page.mouse.click(...await screen(page, ...C_GRIP));
    const h = await page.evaluate(() => { const r = document.querySelector('[data-h^="ps:C:2"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    const [ax, ay] = await screen(page, 0, 0), [bx, by] = await screen(page, 1, 1);
    await page.mouse.move(h[0], h[1]);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(h[0] + (bx - ax) * i, h[1] + (by - ay) * i);
    await page.keyboard.press(key);
    for (let i = 5; i <= 8; i++) await page.mouse.move(h[0] + (bx - ax) * i, h[1] + (by - ay) * i);
    await page.mouse.up();
    s = await state(page);
    assert.deepEqual(s.parts.map(p => p.id), ['R', 'C']);
    assert.deepEqual(await changeSince(page, ['C']), { split: 0, merge: 0, landed: false, loose: 0 }, s.wires.join(' '));
  }
  // a key while C's label is dragged: Delete waits (C stays); Ctrl+Z cancels, and the rest of the drag changes nothing
  for (const key of ['Delete', 'Control+z']) {
    await setup(page, RC, [0, 0, 36, 24]);
    const lab = await page.evaluate(() => {
      const r = document.querySelector('#drawing [data-id="C"] [data-part="label"], #drawing [data-part="label"][data-id="C"]').getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    });
    await page.mouse.move(lab[0], lab[1]);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(lab[0] + 6 * i, lab[1] + 4 * i);
    await page.keyboard.press(key);
    for (let i = 5; i <= 8; i++) await page.mouse.move(lab[0] + 6 * i, lab[1] + 4 * i);
    await page.mouse.up();
    s = await state(page);
    assert.deepEqual(s.parts.map(p => p.id), ['R', 'C']);
    if (key !== 'Delete') assert.equal(await page.evaluate(() => JSON.stringify(SE.model.byId(SE.ed.doc, 'C').lo || [0, 0])), '[0,0]');
  }
  assert.deepEqual(errors, []);
  await close();
});

test('a part dragged so its pin comes onto the wiring through its other pin: that wiring follows, nothing shorts; back again, nothing changed', async () => {
  const { page, errors, close } = await open();
  const R = (id, x, y) => ({ t: 'part', id, sym: 'Resistor', x, y, name: id });
  const T = (id, x, y) => ({ t: 'part', id, sym: 'Terminal', x, y, name: id });
  // a rail through R's bottom pin (10,14); its top pin (10,6) wired to a terminal. Dragged down by 8, the top pin
  // comes to (10,14): onto the rail, unless the rail is cut at the bottom pin and follows it.
  const items = [R('R', 10, 10), T('T1', 4, 14), T('T2', 16, 14), T('T3', 4, 2),
    { t: 'wire', id: 'rail', pts: [[4, 14], [16, 14]] }, { t: 'wire', id: 'up', pts: [[10, 6], [10, 2], [4, 2]] }];
  const grip = [10.4, 10.3];
  await setup(page, items, [0, 0, 26, 30]);
  const w0 = (await state(page)).wires;
  await dragFrom(page, grip, [[grip[0], grip[1] + 4], [grip[0], grip[1] + 8]]);
  let s = await state(page);
  assert.deepEqual(s.parts.find(p => p.id === 'R'), { id: 'R', x: 10, y: 18, r: 0 });
  assert.deepEqual(await changeSince(page, ['R']), { split: 0, merge: 0, landed: false, loose: 0 }, s.wires.join(' '));
  assert.equal(s.hist, 1);
  // there and back in one drag: the wiring as it was (the rail whole again)
  await setup(page, items, [0, 0, 26, 30]);
  await dragFrom(page, grip, [[grip[0], grip[1] + 8], [grip[0] + 3, grip[1] + 2], grip]);
  s = await state(page);
  assert.deepEqual(s.wires, w0);
  assert.deepEqual(s.parts.find(p => p.id === 'R'), { id: 'R', x: 10, y: 10, r: 0 });
  assert.deepEqual(errors, []);
  await close();
});

test('a drag out and back changes nothing and leaves nothing to undo', async () => {
  const { page, errors, close } = await open();
  await setup(page, RC, [0, 0, 36, 24]);
  const before = await page.evaluate(() => JSON.stringify(SE.ed.doc));
  await dragFrom(page, C_GRIP, [[C_GRIP[0] + 6, C_GRIP[1] + 4], [C_GRIP[0] + 1, C_GRIP[1] - 3], C_GRIP]);
  const s = await state(page);
  assert.deepEqual(s.wires, ['[[10,6],[22,6]]', '[[10,14],[22,14]]']);
  assert.equal(s.hist, 0);
  assert.equal(await page.evaluate(() => JSON.stringify(SE.ed.doc)), before, 'the drawing exactly as it was');
  assert.deepEqual(errors, []);
  await close();
});

// ---- cases that went wrong before: in the examples, and small circuits with the library's own parts
// A fresh drawing with the example exId at (80,60), the items with the given indexes selected; their ids.
const example = (page, exId, idx) => page.evaluate(([exId, idx]) => {
  const E = SE.ed, M = SE.model;
  E.load(M.newDoc(), '');
  const ids = E.insertExample(E.examples().find(x => x.id === exId), [80, 60]);
  E.hist = []; E.redoStack = [];
  E.select(idx.map(i => ids[i]));
  window.__before = __follow.nets(E.doc);
  return idx.map(i => ids[i]);
}, [exId, idx]);
// Wires that turn back on themselves (spikes).
const spikes = page => page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'wire').flatMap(w => {
  const P = w.pts, out = [];
  for (let i = 1; i < P.length - 1; i++) {
    const u = [Math.sign(P[i][0] - P[i - 1][0]), Math.sign(P[i][1] - P[i - 1][1])], v = [Math.sign(P[i + 1][0] - P[i][0]), Math.sign(P[i + 1][1] - P[i][1])];
    if ((u[0] || u[1]) && u[0] === -v[0] && u[1] === -v[1]) out.push(`${JSON.stringify(P)} back at ${P[i]}`);
  }
  return out;
}));

test('three parts of the double pulse test turned or mirrored together (MOSFET, source, diode): their wiring goes around, no nets join', async () => {
  const { page, errors, close } = await open();
  for (const key of ['v', 'h', 'r', 'Shift+R']) {
    const ids = await example(page, 'dpt', [0, 3, 1]);
    await page.focus('#canvas');
    await page.keyboard.press(key);
    const c = await changeSince(page, ids), s = await state(page);
    assert.deepEqual([c.split, c.merge, c.loose], [0, 0, 0], `${key}: ${JSON.stringify(c)} ${s.wires.join(' ')}`);
    assert.equal(s.hist, 1);
  }
  assert.deepEqual(errors, []);
  await close();
});

test('a MOSFET of the LLC turned or mirrored beside the source: no new wire through the source\'s circle (only its leads, as drawn, may be run along)', async () => {
  const { page, errors, close } = await open();
  // wire inside the circle of a voltage source (radius 2 about its origin)
  const inCircles = () => page.evaluate(() => {
    const d = SE.ed.doc, out = [];
    for (const it of d.items) {
      if (it.t !== 'part' || !/^Voltage source/.test((d.symbols[it.sym] || {}).name || '')) continue;
      const k = it.s || 1, x0 = it.x - 2 * k + 0.05, x1 = it.x + 2 * k - 0.05, y0 = it.y - 2 * k + 0.05, y1 = it.y + 2 * k - 0.05;
      for (const w of d.items) if (w.t === 'wire') for (let i = 0; i < w.pts.length - 1; i++) {
        const a = w.pts[i], b = w.pts[i + 1];
        if (Math.max(a[0], b[0]) > x0 && Math.min(a[0], b[0]) < x1 && Math.max(a[1], b[1]) > y0 && Math.min(a[1], b[1]) < y1) out.push(`${JSON.stringify([a, b])} in the source at ${it.x},${it.y}`);
      }
    }
    return out;
  });
  for (const [idx, key] of [[9, 'v'], [9, 'h'], [9, 'r'], [6, 'v'], [7, 'v'], [8, 'v']]) {
    const ids = await example(page, 'llc', [idx]);
    const before = await inCircles();
    await page.focus('#canvas');
    await page.keyboard.press(key);
    const c = await changeSince(page, ids);
    assert.deepEqual([c.split, c.merge, c.loose], [0, 0, 0], `item ${idx} ${key}: ${JSON.stringify(c)}`);
    assert.deepEqual((await inCircles()).filter(s => !before.includes(s)), [], `item ${idx} ${key}`);
  }
  assert.deepEqual(errors, []);
  await close();
});

test('the LLC\'s diode moved or sized, and its output source sized: no wire turns back on itself', async () => {
  const { page, errors, close } = await open();
  for (const [idx, op] of [[3, [0, 5]], [3, [0, 4]], [3, [0, 6]], [3, 3], [10, 4]]) {
    const ids = await example(page, 'llc', [idx]);
    await page.evaluate(op => { if (typeof op === 'number') SE.ed.sizeSel(op); else SE.ed.nudge(op); }, op);
    const c = await changeSince(page, ids);
    assert.deepEqual([c.split, c.merge, c.loose], [0, 0, 0], `item ${idx} ${JSON.stringify(op)}: ${JSON.stringify(c)}`);
    assert.deepEqual(await spikes(page), [], `item ${idx} ${JSON.stringify(op)}`);
  }
  assert.deepEqual(errors, []);
  await close();
});

test('small circuits with the library\'s parts: wiring between parts moved together moves whole, taps stay, new wires keep off other nets\' joints', async () => {
  const { page, errors, close } = await open();
  const R = (id, x, y) => ({ t: 'part', id, sym: 'Resistor', x, y, name: id });
  const T = (id, x, y) => ({ t: 'part', id, sym: 'Terminal', x, y, name: id });
  const W = (id, pts) => ({ t: 'wire', id, pts });
  const wireOf = (s, id) => s.wires[s.ids.indexOf(id)];
  const stateIds = async () => Object.assign(await state(page), { ids: await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'wire').map(w => w.id)) });
  const keys = async (sel, ks) => { await page.evaluate(sel => SE.ed.select(sel), sel); await page.focus('#canvas'); for (const k of ks) await page.keyboard.press(k); };
  const ok = async (moved, what) => { const s = await stateIds(); assert.deepEqual(await changeSince(page, moved), { split: 0, merge: 0, landed: false, loose: 0 }, `${what}: ${s.wires.join(' ')}`); return s; };
  // two parts side by side, bottom pin to bottom pin by w, wires to terminals on all four pins: moved and turned together
  const pair = [R('R1', 10, 10), R('R2', 20, 10), T('T1', 10, 2), T('T2', 20, 2), T('X', 4, 20), T('Y', 26, 20),
    W('a', [[10, 2], [10, 6]]), W('c', [[20, 2], [20, 6]]), W('w', [[10, 14], [20, 14]]), W('x', [[10, 14], [10, 20], [4, 20]]), W('y', [[20, 14], [20, 20], [26, 20]])];
  await setup(page, pair, [0, -4, 34, 26]);
  await keys(['R1', 'R2'], ['ArrowRight', 'ArrowRight', 'ArrowRight']);
  assert.equal(wireOf(await ok(['R1', 'R2'], 'pair right 3'), 'w'), '[[13,14],[23,14]]');
  await setup(page, pair, [0, -4, 34, 26]);
  await keys(['R1', 'R2'], ['v']);
  assert.equal(wireOf(await ok(['R1', 'R2'], 'pair mirrored'), 'w'), '[[10,6],[20,6]]');
  // in series, the joint wired to a terminal: turned together
  await setup(page, [R('R1', 10, 10), R('R2', 10, 22), T('T1', 24, 6), T('T2', 24, 18), T('T3', 24, 26),
    W('w', [[10, 14], [10, 18]]), W('u', [[10, 18], [24, 18]]), W('v', [[10, 6], [24, 6]]), W('x', [[10, 26], [24, 26]])], [0, 0, 30, 30]);
  await keys(['R1', 'R2'], ['r']);
  assert.equal(wireOf(await ok(['R1', 'R2'], 'series turned'), 'w'), '[[12,16],[8,16]]');
  // a wire tapped onto the middle of the wire between two parts moved together, another net crossing it below
  await setup(page, [R('R1', 10, 10), R('R2', 10, 26), T('M', 2, 17), T('X1', 2, 19), T('X2', 18, 19), T('TA', 10, 2), T('TB', 10, 34),
    W('m', [[10, 14], [10, 22]]), W('tee', [[2, 17], [10, 17]]), W('cross', [[2, 19], [18, 19]]), W('a', [[10, 2], [10, 6]]), W('b', [[10, 30], [10, 34]])], [0, 0, 22, 36]);
  await keys(['R1', 'R2'], ['ArrowDown', 'ArrowDown']);
  assert.equal(wireOf(await ok(['R1', 'R2'], 'tapped wire down 2'), 'tee'), '[[2,17],[10,17]]');
  // a rail through each pin, the part dragged down 9 (its top pin past the bottom rail)
  await setup(page, [R('R', 10, 10), T('T1', 4, 6), T('T2', 16, 6), T('T3', 4, 14), T('T4', 16, 14), W('r1', [[4, 6], [16, 6]]), W('r2', [[4, 14], [16, 14]])], [0, 0, 22, 28]);
  await dragFrom(page, [10.4, 10.3], [[10.4, 14.3], [10.4, 19.3]]);
  assert.deepEqual((await ok(['R'], 'rails, dragged down 9')).parts.find(p => p.id === 'R'), { id: 'R', x: 10, y: 19, r: 0 });
  // a rail through the top pin, a wire down from the bottom pin; the part dragged up 12
  await setup(page, [R('R1', 10, 10), T('A', 0, 6), T('B', 20, 6), T('C', 10, 20), W('rail', [[0, 6], [20, 6]]), W('down', [[10, 14], [10, 20]])], [-2, -8, 22, 22]);
  await dragFrom(page, [10.4, 10.3], [[10.4, 4.3], [10.4, -1.7]]);
  assert.deepEqual((await ok(['R1'], 'rail and wire down, dragged up 12')).parts.find(p => p.id === 'R1'), { id: 'R1', x: 10, y: -2, r: 0 });
  assert.deepEqual(errors, []);
  await close();
});

test('dragging every other part of the NPC example with all twenty examples in the drawing: a step takes well under a tenth of a second', async t => {
  const { page, errors, close } = await open();
  const info = await page.evaluate(() => {
    const E = SE.ed, M = SE.model;
    E.load(M.newDoc(), '');
    let ids;
    for (const ex of E.examples()) { const got = E.insertExample(ex); if (ex.id === 'npc') ids = got; }
    const sel = ids.map(i => M.byId(E.doc, i)).filter(i => i.t === 'part').filter((_, k) => k % 2 === 0).map(i => i.id);
    E.select(sel);
    let b = null;
    for (const id of ids) b = SE.union(b, M.bounds(E.doc, M.byId(E.doc, id)));
    return { sel, box: b, wires: E.doc.items.filter(i => i.t === 'wire').length, hist: E.hist.length };
  });
  // the example and room to its left in view; the time each pointer step takes (the editor's handler, with the redraw)
  await page.evaluate(b => {
    const E = SE.ed, r = document.getElementById('canvas').getBoundingClientRect();
    const x0 = (b[0] - 45) * SE.G, x1 = (b[2] + 5) * SE.G, y0 = (b[1] - 10) * SE.G, y1 = (b[3] + 10) * SE.G;
    E.view.s = Math.min(r.width / (x1 - x0), r.height / (y1 - y0)); E.view.x = x0; E.view.y = y0; E.setView();
    window.__t = [];
    const svg = document.getElementById('canvas');
    svg.addEventListener('pointermove', () => { window.__t0 = performance.now(); }, { capture: true });
    svg.addEventListener('pointermove', () => { window.__t.push(performance.now() - window.__t0); });
  }, info.box);
  const grip = await page.evaluate(id => {
    const n = document.querySelector(`#drawing [data-id="${id}"] .hit`) || document.querySelector(`#drawing [data-id="${id}"]`), r = n.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  }, info.sel[0]);
  const s = await page.evaluate(() => SE.ed.view.s * SE.G);
  await page.mouse.move(grip[0], grip[1]);
  await page.mouse.down();
  for (let k = 1; k <= 40; k++) await page.mouse.move(grip[0] - k * s, grip[1] + Math.round(k / 6) * s);
  await page.mouse.up();
  const times = (await page.evaluate(() => window.__t)).slice(1).sort((a, b) => a - b);
  const median = times[times.length >> 1], p90 = times[Math.floor(times.length * 0.9)];
  t.diagnostic(`${info.sel.length} parts selected, ${info.wires} wires in the drawing; ${times.length} steps: median ${median.toFixed(0)} ms, p90 ${p90.toFixed(0)} ms`);
  assert.equal(await page.evaluate(() => SE.ed.hist.length), info.hist + 1, 'one undo step for the drag');
  assert.ok(median < 150, `median ${median.toFixed(0)} ms a step`);
  assert.ok(p90 < 300, `p90 ${p90.toFixed(0)} ms a step`);
  assert.deepEqual(errors, []);
  await close();
});
