// The editor in a real browser (Edge by default; PW_CHANNEL=chromium for Playwright's own), opened from file:// as
// the installed app is. Real mouse clicks and keys wherever a person would use them.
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

// A fresh page (empty storage) with the library built; errors collected.
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_);
  await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
  return { page, errors, close: () => ctx.close() };
}
// Screen position of a grid point.
const screen = (page, gx, gy) => page.evaluate(([x, y]) => {
  const p = new DOMPoint(x * SE.G, y * SE.G).matrixTransform(document.getElementById('drawing').getScreenCTM());
  return [p.x, p.y];
}, [gx, gy]);
// Centre of an item's click area on screen.
const centre = (page, id) => page.evaluate(i => {
  const r = document.querySelector(`#drawing [data-id="${i}"] .hit`).getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}, id);
const doc = page => page.evaluate(() => JSON.parse(JSON.stringify(SE.ed.doc)));
// Two resistors and a capacitor, placed by the script (the placing itself is tested below).
async function circuit(page) {
  return page.evaluate(() => {
    const E = SE.ed;
    const sym = SE.ed.lib.symbols.find(s => /^Resistor/.test(s.name)).id;
    E.useSymbol(sym);
    const R = { t: 'part', id: 'R', sym, x: 0, y: 4, r: 0, m: false, name: 'R' };
    const R2 = { t: 'part', id: 'R2', sym, x: 10, y: 4, r: 0, m: false, name: 'R_2' };
    E.doc.items.push(R, R2);
    const pins = SE.model.pinsOf(E.doc, R);
    E.doc.items.push({ t: 'wire', id: 'w', pts: [pins[0], [10, pins[0][1]]] });
    E.changed('test'); E.fit();
    return { sym, pins };
  });
}

test('starts without errors, with the symbol library and the Amca logos in the palette', async () => {
  const { page, errors, close } = await open();
  const groups = await page.$$eval('#groups > *', n => n.length);
  assert.ok(groups >= 10, `${groups} groups`);
  await page.fill('#search', 'amca');
  await page.waitForTimeout(250);
  const logos = await page.$$eval('#groups .tile', n => n.filter(t => t.offsetParent).length);
  assert.equal(logos, 10);
  assert.deepEqual(errors, []);
  await close();
});

test('place parts from the palette and wire them by dragging from pin to pin', async () => {
  const { page, errors, close } = await open();
  await page.fill('#search', 'resistor');
  await page.waitForTimeout(250);
  await page.locator('#groups .tile').filter({ visible: true }).first().click();
  const [ax, ay] = await screen(page, 0, 0);
  await page.mouse.click(ax, ay);                                  // placing ends with the first click
  await page.locator('#groups .tile').filter({ visible: true }).first().click();
  const [bx, by] = await screen(page, 12, 0);
  await page.mouse.click(bx, by);
  let d = await doc(page);
  const parts = d.items.filter(i => i.t === 'part');
  assert.deepEqual(parts.map(p => p.name), ['R_1', 'R_2']);
  // drag from the first resistor's lower pin to the second's
  const low = p => page.evaluate(id => { const it = SE.model.byId(SE.ed.doc, id); return SE.model.pinsOf(SE.ed.doc, it).sort((a, b) => b[1] - a[1])[0]; }, p.id);
  const pa = await low(parts[0]), pb = await low(parts[1]);
  const [sx, sy] = await screen(page, ...pa), [tx, ty] = await screen(page, ...pb);
  await page.mouse.move(sx, sy); await page.mouse.down();
  await page.mouse.move((sx + tx) / 2, sy + 30, { steps: 5 }); await page.mouse.move(tx, ty, { steps: 5 });
  await page.mouse.up();
  d = await doc(page);
  const w = d.items.filter(i => i.t === 'wire');
  assert.equal(w.length, 1);
  assert.deepEqual([w[0].pts[0], w[0].pts.at(-1)], [pa, pb]);
  assert.ok(w[0].pts.every((p, i) => i === 0 || p[0] === w[0].pts[i - 1][0] || p[1] === w[0].pts[i - 1][1]), 'right angles only');
  assert.deepEqual(errors, []);
  await close();
});

test('rotate both ways and mirror, with keys and toolbar', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  await page.mouse.click(...await centre(page, 'R2'));
  const turn = () => page.evaluate(() => { const it = SE.model.byId(SE.ed.doc, 'R2'); return [it.r, !!it.m]; });
  await page.keyboard.press('Shift+R');
  assert.deepEqual(await turn(), [3, false]);
  await page.keyboard.press('r');
  assert.deepEqual(await turn(), [0, false]);
  await page.keyboard.press('h');
  assert.deepEqual(await turn(), [0, true]);
  await page.click('#toolbar [data-cmd="rotateBack"], header [data-cmd="rotateBack"], [data-cmd="rotateBack"] >> nth=0');
  assert.deepEqual((await turn())[0], 3);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await turn(), [0, true]);
  assert.deepEqual(errors, []);
  await close();
});

test('locked parts cannot be clicked, moved or deleted; their pins still take wires; unlock from the menu', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  const at = await centre(page, 'R2');
  await page.mouse.click(...at);
  await page.keyboard.press('Control+l');
  let d = await doc(page);
  assert.equal(d.items.find(i => i.id === 'R2').locked, true);
  // a click passes through it, Delete and arrow keys do nothing, Ctrl+A leaves it out
  await page.mouse.click(...at);
  await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+a');
  assert.equal(await page.evaluate(() => SE.ed.sel.has('R2')), false);
  await page.keyboard.press('Delete');                                   // deletes what Ctrl+A took: R and the wire
  d = await doc(page);
  assert.deepEqual(d.items.map(i => i.id), ['R2']);
  assert.equal(d.items[0].x, 10);
  assert.match(await page.textContent('#stSize'), /1 locked/);
  // a new wire from its pin
  const pin = await page.evaluate(() => SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R2'))[0]);
  const [px, py] = await screen(page, ...pin), [qx, qy] = await screen(page, pin[0] + 6, pin[1]);
  await page.mouse.move(px, py); await page.mouse.down(); await page.mouse.move(qx, qy, { steps: 6 }); await page.mouse.up();
  d = await doc(page);
  assert.equal(d.items.filter(i => i.t === 'wire').length, 1);
  // right click on it: "Unlock this"
  await page.mouse.click(...at, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Unlock this' }).click();
  d = await doc(page);
  assert.equal(d.items.find(i => i.id === 'R2').locked, undefined);
  assert.equal(await page.evaluate(() => SE.ed.sel.has('R2')), true);
  // lock again with the toolbar, Ctrl+Shift+L unlocks all
  await page.click('[data-cmd="lock"] >> nth=0');
  assert.equal((await doc(page)).items.find(i => i.id === 'R2').locked, true);
  await page.keyboard.press('Control+Shift+L');
  assert.equal((await doc(page)).items.some(i => i.locked), false);
  assert.deepEqual(errors, []);
  await close();
});

test('the right-click menu turns the part under the pointer and closes with Escape', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  await page.mouse.click(...await centre(page, 'R2'), { button: 'right' });
  await page.getByRole('menuitem', { name: 'Rotate clockwise' }).click();
  assert.equal(await page.evaluate(() => SE.model.byId(SE.ed.doc, 'R2').r), 1);
  await page.mouse.click(...await centre(page, 'R'), { button: 'right' });
  assert.equal(await page.isVisible('#menu'), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#menu'), false);
  // right drag pans and opens no menu
  const v0 = await page.evaluate(() => SE.ed.view.x);
  const box = await page.locator('#canvas').boundingBox();
  const [cx, cy] = [box.x + 40, box.y + box.height - 40];               // empty canvas near its corner
  await page.mouse.move(cx, cy); await page.mouse.down({ button: 'right' });
  await page.mouse.move(cx + 80, cy, { steps: 5 }); await page.mouse.up({ button: 'right' });
  assert.notEqual(await page.evaluate(() => SE.ed.view.x), v0);
  assert.equal(await page.isVisible('#menu'), false);
  assert.deepEqual(errors, []);
  await close();
});

test('line widths: the drawing\'s wires and symbols, and one part on its own', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  await page.evaluate(() => SE.ed.select([]));                          // nothing selected: the Drawing panel
  await page.fill('[data-k="doc.lineWidth"]', '0.5');
  await page.fill('[data-k="doc.symbolLineWidth"]', '0.53');
  let d = await doc(page);
  assert.deepEqual([d.lineWidth, d.symbolLineWidth], [0.5, 0.53]);
  const strokes = () => page.$$eval('#symdefs symbol', s => s.map(x => +(x.innerHTML.match(/stroke-width:([0-9.]+)/) || [0, 0])[1]));
  assert.ok((await strokes()).every(w => Math.abs(w - 0.529) < 0.01), String(await strokes()));
  const wireW = await page.$eval('#drawing [data-id="w"]', g => [...g.querySelectorAll('*')].filter(n => !n.classList.contains('hit')).map(n => n.getAttribute('style') || n.getAttribute('stroke-width') || '').join(' '));
  assert.match(wireW, /stroke-width:0\.5\b|^0\.5$/);
  await page.mouse.click(...await centre(page, 'R2'));
  await page.fill('[data-k="line"]', '1');
  d = await doc(page);
  assert.equal(d.items.find(i => i.id === 'R2').sw, 1);
  assert.ok((await strokes()).some(w => Math.abs(w - 0.998) < 0.01));
  // empty: back to the drawing's
  await page.fill('[data-k="line"]', '');
  assert.equal((await doc(page)).items.find(i => i.id === 'R2').sw, undefined);
  assert.deepEqual(errors, []);
  await close();
});

test('SVG export reopens with the same drawing; PNG carries its resolution', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  const r = await page.evaluate(async () => {
    const X = SE.exporter;
    const { svg } = X.svg(SE.ed.doc, {});
    const back = X.extract(svg);
    const { blob, W } = await X.png(SE.ed.doc, { dpi: 600, scope: 'drawing', background: 'white', margin: 1 });
    const a = new Uint8Array(await blob.arrayBuffer());
    const chunks = [];
    for (let i = 8; i < a.length;) { const n = (a[i] << 24 | a[i + 1] << 16 | a[i + 2] << 8 | a[i + 3]) >>> 0; chunks.push(String.fromCharCode(...a.slice(i + 4, i + 8))); i += 12 + n; }
    const ppm = (a[41] << 24 | a[42] << 16 | a[43] << 8 | a[44]) >>> 0;
    return { items: back && back.items.length, mm: /width="[0-9.]+mm"/.test(svg), chunks: chunks.slice(0, 3), ppm, W };
  });
  assert.equal(r.items, 3);
  assert.ok(r.mm);
  assert.deepEqual(r.chunks, ['IHDR', 'pHYs', 'IDAT']);
  assert.equal(r.ppm, Math.round(600 / 0.0254));
  assert.deepEqual(errors, []);
  await close();
});

test('theme, grid switch and the help lists the shortcuts', async () => {
  const { page, errors, close } = await open();
  await page.click('[data-cmd="settings"]');
  await page.selectOption('dialog [data-k="theme"]', 'dark');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  await page.selectOption('dialog [data-k="theme"]', 'light');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
  await page.keyboard.press('Escape');
  const grid = () => page.evaluate(() => SE.ed.grid);
  const g0 = await grid();
  await page.click('#gridBtn');
  assert.equal(await grid(), !g0);
  await page.click('#canvas', { position: { x: 300, y: 300 } });
  await page.keyboard.press('#');
  assert.equal(await grid(), g0);
  await page.click('[data-cmd="help"]');
  const help = await page.textContent('dialog');
  for (const k of ['Shift', 'Ctrl', 'Lock the selection', 'Mirror horizontally']) assert.ok(help.includes(k), k);
  assert.deepEqual(errors, []);
  await close();
});

// ------------------------------------------------------------ the sheet's examples
test('the examples of the symbol sheet all build, connected as the sheet draws them', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const out = {};
    for (const ex of SE.ed.examples()) {
      // its symbols: the library's, and those of copies the sheet draws differently (ex.symbols has both)
      const symOf = s => (ex.symbols && ex.symbols[s]) || SE.ed.lib.byId[s];
      const d = { symbols: {}, items: ex.items.map((it, i) => Object.assign({ id: 'i' + i }, it)) };
      for (const s of ex.syms) d.symbols[s] = symOf(s);
      out[ex.id] = {
        loose: SE.model.looseEnds(d).length, missing: ex.syms.filter(s => !symOf(s)).length,
        parts: ex.items.filter(i => i.t === 'part').length, graphics: ex.items.filter(i => i.t === 'shape').length,
      };
    }
    return { ids: SE.examples.TABLE.map(t => t[0]), out };
  });
  assert.deepEqual(Object.keys(r.out), r.ids);                       // every one found in the sheet
  // closed circuits: every wire ends on a pin or a wire (the DAB's leads are drawn with numbers like -1e-5)
  for (const id of ['llc', 'llc-ct', 'psfb', 'psfb-ct', 'dab', 'boost', 'buck', 'buck-boost', 'flyback', 'dpt']) assert.equal(r.out[id].loose, 0, id);
  // the bridges' open ends: three phases and the two DC rails
  for (const id of ['b6-diode', 'b6-thyristor', 'b6-half', 'b6-active', 'b6-inv-igbt', 'b6-inv-mosfet']) assert.equal(r.out[id].loose, 5, id);
  assert.ok(r.out.npc.parts >= 22, 'NPC parts');
  assert.ok(r.out['b2-diamond'].graphics >= 4, 'the diamond\'s diodes at 45° kept as drawn');
  for (const [id, x] of Object.entries(r.out)) assert.equal(x.missing, 0, id);
  assert.deepEqual(errors, []);
  await close();
});

test('an example goes in by a click (beside the drawing) or by drag and drop, one undo step each', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  await page.click('#groups details[data-g="Examples"] > summary');
  await page.locator('#groups [data-ex]').first().waitFor();
  assert.equal(await page.locator('#groups [data-ex]').count(), await page.evaluate(() => SE.examples.TABLE.length));
  const size = await page.evaluate(() => SE.ed.examples().find(x => x.id === 'boost').items.length);
  const ext = d => { let b = null; for (const it of d.items) { const q = d.__b[it.id]; if (q) b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q; } return b; };
  const withBounds = () => page.evaluate(() => { const d = JSON.parse(JSON.stringify(SE.ed.doc)); d.__b = {}; for (const it of SE.ed.doc.items) d.__b[it.id] = SE.model.bounds(SE.ed.doc, it); d.sel = [...SE.ed.sel]; return d; });
  const d0 = await withBounds();
  await page.click('#groups [data-ex="boost"]');
  let d = await withBounds();
  assert.equal(d.items.length, d0.items.length + size);
  assert.equal(d.sel.length, size);                                  // the new circuit, selected
  const old = ext(d0), added = ext({ items: d.items.filter(i => d.sel.includes(i.id)), __b: d.__b });
  assert.ok(added[0] > old[2], 'right of what was drawn, touching none of it');
  assert.equal(await page.evaluate(() => SE.model.looseEnds(SE.ed.doc).length), 0);
  // drag and drop: centred where it is let go
  const box = await page.locator('#canvas').boundingBox();
  await page.dragAndDrop('#groups [data-ex="buck"]', '#canvas', { targetPosition: { x: box.width / 2, y: box.height - 120 } });
  const d2 = await withBounds();
  const buck = await page.evaluate(() => SE.ed.examples().find(x => x.id === 'buck').items.length);
  assert.equal(d2.items.length, d.items.length + buck);
  // one undo step each
  await page.keyboard.press('Control+z');
  assert.equal((await doc(page)).items.length, d.items.length);
  await page.keyboard.press('Control+z');
  assert.equal((await doc(page)).items.length, d0.items.length);
  assert.deepEqual(errors, []);
  await close();
});

// ------------------------------------------------------------ size
test('a part\'s corners size it in quarter steps, its wire follows, Standard size and undo bring it back', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  await page.evaluate(() => SE.ed.select(['R']));
  const bounds = () => page.evaluate(() => SE.model.bounds(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R')));
  const b0 = await bounds();
  // the handles sit on the symbol's own corners, not on the box around its label
  const hs = await page.$$eval('[data-h^="ps:R:"]', ns => ns.map(n => { const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
  assert.equal(hs.length, 4);
  const corners = [[b0[0], b0[1]], [b0[2], b0[1]], [b0[2], b0[3]], [b0[0], b0[3]]];
  for (let k = 0; k < 4; k++) {
    const [x, y] = await screen(page, ...corners[k]);
    assert.ok(Math.hypot(hs[k][0] - x, hs[k][1] - y) < 1.5, `corner ${k}: handle at ${hs[k]}, corner at ${[x, y]}`);
  }
  // the top-left corner half way to the opposite one: 50 %
  const [tx, ty] = await screen(page, (b0[0] + b0[2]) / 2, (b0[1] + b0[3]) / 2);
  await page.mouse.move(hs[0][0], hs[0][1]);
  await page.mouse.down();
  await page.mouse.move(tx, ty, { steps: 6 });
  await page.mouse.up();
  let R = (await doc(page)).items.find(i => i.id === 'R');
  assert.equal(R.s, 0.5);
  const b1 = await bounds();
  assert.ok(Math.abs(b1[2] - b0[2]) <= 0.5 && Math.abs(b1[3] - b0[3]) <= 0.5, 'the opposite corner stays (to the grid)');
  assert.equal(await page.inputValue('#props [data-k="size"]'), '50');
  assert.equal(await page.evaluate(() => SE.model.looseEnds(SE.ed.doc).length), 0, 'its wire followed the pin');
  // the line width stays: the symbol is drawn with its strokes doubled under the half scale
  assert.equal(await page.evaluate(() => SE.render.strokeK(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R'))), 2);
  await page.click('[data-act="stdSize"]');
  R = (await doc(page)).items.find(i => i.id === 'R');
  assert.equal(R.s, undefined);
  assert.equal(await page.evaluate(() => SE.model.looseEnds(SE.ed.doc).length), 0);
  await page.keyboard.press('Control+z');
  R = (await doc(page)).items.find(i => i.id === 'R');
  assert.equal(R.s, 0.5);
  // the field: any percentage
  await page.fill('#props [data-k="size"]', '150');
  await page.press('#props [data-k="size"]', 'Enter');
  R = (await doc(page)).items.find(i => i.id === 'R');
  assert.equal(R.s, 1.5);
  // the whole circuit selected: every part sized in its place, the selected wire still on both pins
  await page.evaluate(() => SE.ed.select(SE.ed.doc.items.map(i => i.id)));
  await page.fill('#props [data-k="size"]', '50');
  await page.press('#props [data-k="size"]', 'Enter');
  const all = await doc(page);
  assert.deepEqual(all.items.filter(i => i.t === 'part').map(i => i.s), [0.5, 0.5]);
  assert.equal(await page.evaluate(() => SE.model.looseEnds(SE.ed.doc).length), 0, 'the selected wire followed both pins');
  assert.deepEqual(errors, []);
  await close();
});

test('a graphic from an example: its selection box hugs it, it turns in place and keeps its wires', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const E = SE.ed;
    E.insertExample(E.examples().find(x => x.id === 'llc'), [40, 20]);
    const g = E.doc.items.find(i => i.t === 'shape' && i.pins && i.pins.length === 2);    // the capacitor's plates
    E.select([g.id]);
    return { id: g.id, box: E.itemBoxMm(g), bounds: SE.model.bounds(E.doc, g).map(v => v * SE.G), kind: document.querySelector('#props').textContent };
  });
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(r.box[i] - r.bounds[i]) < 0.3, `selection box side ${i}: ${r.box} vs ${r.bounds}`);
  assert.ok(r.kind.startsWith('Graphic'), r.kind.slice(0, 20));
  const mid = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const state = () => page.evaluate(id => { const g = SE.model.byId(SE.ed.doc, id); return { r: g.r, b: SE.model.bounds(SE.ed.doc, g).map(v => v * SE.G), loose: SE.model.looseEnds(SE.ed.doc).length }; }, r.id);
  for (let k = 1; k <= 4; k++) {
    await page.keyboard.press('r');
    const s = await state();
    assert.equal(s.r, k % 4);
    const a = mid(r.bounds), b = mid(s.b);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.4, `turn ${k}: middle moved from ${a} to ${b}`);
    assert.equal(s.loose, 0, `turn ${k}: wires on its pins`);
  }
  assert.deepEqual(errors, []);
  await close();
});
