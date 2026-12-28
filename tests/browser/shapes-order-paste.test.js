// Basic shapes from the palette (clicked in, dragged to size, dropped, from the keys, sized by any corner), what is
// drawn over what (Ctrl+] and Ctrl+[, the panel, the menu), and Paste where the mouse is.
// Real mouse and keys; Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, screen, centre, item, circuit } = require('./_page');

const open = browserFor(test);
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const one = page => page.evaluate(() => { const s = SE.ed.selected(); return s.length === 1 ? JSON.parse(JSON.stringify(s[0])) : s.length; });
const drag = async (page, a, b, key) => {
  const p = await screen(page, ...a), q = await screen(page, ...b);
  await page.mouse.move(...p); await page.mouse.down();
  if (key) await page.keyboard.down(key);
  await page.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2); await page.mouse.move(...q);
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
};
const box = i => [i.x, i.y, i.w, i.h];
const put = (page, items) => page.evaluate(items => { const E = SE.ed; E.doc.items = items; E.doc.page.size = 'fit'; E.changed('test'); E.fit(); E.select([]); }, items);
const order = page => page.evaluate(() => [...new Set([...document.querySelectorAll('#drawing [data-id]')].map(n => n.dataset.id))].join(' '));

test('basic shapes: at the top of the palette; a click places one, a drag gives it its size, Shift+click goes on placing', async () => {
  const { page, errors, close } = await open();
  try {
    const p = await page.evaluate(() => { const g = [...document.querySelectorAll('#groups details')]; return { names: g.slice(0, 2).map(d => d.dataset.g), open: g[1].open, tiles: [...g[1].querySelectorAll('.tile')].map(t => t.title) }; });
    assert.deepEqual(p, { names: ['Examples', 'Basic shapes'], open: true, tiles: ['Square', 'Rectangle', 'Rounded rectangle', 'Circle', 'Ellipse', 'Triangle', 'Diamond'] });
    await page.evaluate(() => SE.ed.fit('page'));
    await page.click('[data-shape="circle"]');
    await page.mouse.move(...await screen(page, 40, 40));
    assert.equal(await page.locator('#overlay .ghost ellipse').count(), 1, 'it is shown where it would go');
    await page.mouse.click(...await screen(page, 40, 40));
    let it = await one(page);
    assert.deepEqual([it.form, it.keep, ...box(it)], ['ellipse', true, 37, 37, 6, 6]);
    assert.equal(await page.evaluate(() => SE.ed.tool), 'select');
    assert.equal(await page.textContent('#props h3'), 'Circle');
    // dragged from corner to corner; a circle stays round, an ellipse does not (Shift: it does)
    await page.click('[data-shape="circle"]');
    await drag(page, [60, 40], [72, 45]);
    assert.deepEqual(box(await one(page)), [60, 40, 12, 12]);
    await page.click('[data-shape="ellipse"]');
    await drag(page, [80, 40], [92, 45]);
    assert.deepEqual(box(await one(page)), [80, 40, 12, 5]);
    await page.click('[data-shape="ellipse"]');
    await drag(page, [100, 40], [112, 45], 'Shift');
    assert.deepEqual(box(await one(page)), [100, 40, 12, 12]);
    assert.equal(await page.evaluate(() => SE.ed.tool), 'select');
    const n = await page.evaluate(() => SE.ed.doc.items.length);
    // R turns a triangle before it is placed; Shift+click goes on placing; Esc stops
    await page.click('[data-shape="triangle"]');
    await page.keyboard.press('r');
    await page.keyboard.down('Shift');
    await page.mouse.click(...await screen(page, 20, 80));
    await page.mouse.click(...await screen(page, 40, 80));
    await page.keyboard.up('Shift');
    assert.equal((await one(page)).r, 1);
    assert.equal(await page.evaluate(() => SE.ed.tool), 'place');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => SE.ed.tool + SE.ed.doc.items.length), 'select' + (n + 2));
    // Esc during the drag of a size: nothing is made
    await page.click('[data-shape="square"]');
    await page.mouse.move(...await screen(page, 60, 80)); await page.mouse.down(); await page.mouse.move(...await screen(page, 70, 90));
    await page.keyboard.press('Escape'); await page.mouse.up();
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), n + 2);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('shapes from the keys and by drag and drop; the search finds them, and still picks the symbol for a symbol\'s word', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => SE.ed.fit('page'));
    await page.keyboard.press('Control+f');
    await page.keyboard.type('triangle');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => SE.ed.place && SE.ed.place.shape), 'triangle');
    await page.keyboard.press('Enter');
    const it = await one(page);
    assert.deepEqual([it.form, it.w, it.h], ['triangle', 6, 6]);
    await page.keyboard.press('Control+f');
    await page.keyboard.type('triac');
    await page.keyboard.press('Enter');
    assert.ok(await page.evaluate(() => SE.ed.place && SE.ed.place.id));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+f');
    await page.keyboard.type('rect');
    await page.keyboard.press('Enter');
    assert.ok(await page.evaluate(() => SE.ed.place && SE.ed.place.id), 'rect: a rectifier before a rectangle');
    await page.keyboard.press('Escape');
    await page.fill('#search', '');
    const c = await page.locator('#canvas').boundingBox();
    await page.dragAndDrop('[data-shape="diamond"]', '#canvas', { targetPosition: { x: c.width / 2, y: c.height / 3 } });
    assert.equal((await one(page)).form, 'diamond');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a shape is sized by any of its corners, the one across from it staying; its text is typed inside it; the panel has its size and its kind', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'box', id: 'c', x: 0, y: 0, w: 10, h: 10, form: 'ellipse', keep: true, stroke: '@line', fill: 'none' }, { t: 'box', id: 'far', x: 40, y: 20, w: 8, h: 8 }]);
    await page.mouse.click(...await screen(page, 5, 0));
    assert.equal((await one(page)).id, 'c', 'clicked on its line');
    await drag(page, [0, 0], [4, 4]);
    assert.deepEqual(box(await item(page, 'c')), [4, 4, 6, 6]);
    await drag(page, [10, 4], [14, 2]);
    assert.deepEqual(box(await item(page, 'c')), [4, 0, 10, 10]);
    await drag(page, [4, 10], [2, 14], 'Shift');
    assert.deepEqual(box(await item(page, 'c')), [2, 0, 12, 14], 'Shift: freely');
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    assert.deepEqual(box(await item(page, 'c')), [0, 0, 10, 10], 'a step each');
    // its text, from a double-click inside it; outside the circle, in the corner of its box, there is none
    await page.keyboard.press('Escape');
    await page.mouse.dblclick(...await screen(page, 0.6, 0.6));
    assert.equal(await page.locator('textarea.inplace').count(), 0);
    await page.waitForTimeout(550);
    await page.mouse.dblclick(...await screen(page, 5, 5));
    await page.keyboard.type('M_1');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'c')).text, 'M_1');
    await page.evaluate(() => SE.ed.select(['c']));
    await page.fill('#props [data-k="box.w"]', '26.5');
    const w = await page.inputValue('#props [data-k="box.h"]');
    assert.equal(+w, 26.5, 'its proportions kept: the height says so');
    await page.selectOption('#props [data-k="box.form"]', 'triangle');
    assert.equal((await item(page, 'c')).form, 'triangle');
    assert.equal(await page.textContent('#props h3'), 'Triangle');
    await page.selectOption('#props [data-k="box.form"]', '');
    assert.equal('form' in await item(page, 'c'), false);
    assert.equal(await page.textContent('#props h3'), 'Square');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Ctrl+] and Ctrl+[ bring what is selected forward and send it back past what it overlaps, with Shift all the way; the panel and the menu too', async () => {
  const { page, errors, close } = await open();
  try {
    const b = (id, x, fill) => ({ t: 'box', id, x, y: 0, w: 10, h: 10, stroke: '@line', fill });
    await put(page, [b('a', 0, '#ff0000'), b('b', 4, '#00ff00'), b('c', 8, '#0000ff'), b('far', 60, '#888888'), { t: 'wire', id: 'w', pts: [[-4, 5], [30, 5]] }, { t: 'text', id: 't', x: 5, y: 3, text: 'T' }]);
    assert.equal(await order(page), 'a b c far w t');
    await page.mouse.click(...await screen(page, 2, 8));
    assert.equal((await one(page)).id, 'a');
    await page.keyboard.press('Control+BracketRight');
    assert.equal(await order(page), 'b a c far w t');
    await page.mouse.click(...await screen(page, 7, 8));
    assert.equal((await one(page)).id, 'a', 'and a click where they overlap takes the one on top');
    await page.keyboard.press('Control+Shift+BracketRight');
    assert.equal(await order(page), 'b c far w t a');
    await page.keyboard.press('Control+Shift+BracketRight');
    assert.match(await page.locator('.toast').last().textContent(), /at the front already/);
    await page.keyboard.press('Control+BracketLeft');
    assert.equal(await order(page), 'b c far w a t');
    await page.keyboard.press('Control+z');
    assert.equal(await order(page), 'b c far w t a', 'one step each');
    await page.click('#props [data-cmd="toBack"]');
    assert.equal(await order(page), 'a b c far w t');
    const saved = await page.evaluate(() => JSON.stringify(SE.ed.doc.items));
    assert.doesNotMatch(saved, /"z"/, 'back on its type\'s level: nothing left to say');
    await page.mouse.click(...await screen(page, 2, 8), { button: 'right' });
    await page.click('#menu [data-m="toFront"]');
    assert.equal(await order(page), 'b c far w t a');
    // and in it from the keys: the four are one row, the left and right arrows go along it
    await page.focus('#canvas');
    await page.keyboard.press('Shift+F10');
    await page.focus('#menu [data-m="toFront"]');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Send to back');
    await page.keyboard.press('Enter');
    assert.equal(await order(page), 'a b c far w t');
    await page.keyboard.press('Control+z');
    // the exported picture has the same order
    const svg = await page.evaluate(() => { const s = SE.exporter.svg(SE.ed.doc, { scope: 'drawing', margin: 2, background: 'white', embed: false }); return typeof s === 'string' ? s : s.svg; });
    assert.ok(svg.lastIndexOf('#ff0000') > svg.lastIndexOf('#0000ff') && svg.lastIndexOf('#ff0000') > svg.lastIndexOf('<text'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+BracketRight');
    assert.match(await page.locator('.toast').last().textContent(), /Select what/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Paste puts it where the mouse is; again without moving it, beside that; with the mouse where it was at the copy or off the drawing, beside the original', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => { const E = SE.ed; E.doc.page.size = 'Letter'; E.changed('test'); E.fit('page'); });
    const at = await centre(page, 'R');
    await page.mouse.click(...at);
    await page.keyboard.press('Control+c');
    const mid = async () => page.evaluate(() => { const E = SE.ed; let b = null; for (const i of E.selected()) b = SE.union(b, SE.model.bounds(E.doc, i)); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; });
    const m0 = await mid();
    await page.keyboard.press('Control+v');
    let m = await mid();
    assert.deepEqual(m, [m0[0] + 2, m0[1] + 2], 'the mouse still on the original: beside it');
    await page.mouse.move(...await screen(page, 50, 60));
    await page.keyboard.press('Control+v');
    m = await mid();
    assert.ok(Math.abs(m[0] - 50) <= 0.5 && Math.abs(m[1] - 60) <= 0.5, `at the mouse: ${m}`);
    assert.ok(Number.isInteger((await one(page)).x), 'on the grid');
    const steps = await page.evaluate(() => SE.ed.hist.length);
    await page.keyboard.press('Control+v');
    assert.deepEqual(await mid(), [m[0] + 2, m[1] + 2], 'again: not hidden on top of it');
    assert.equal(await page.evaluate(() => SE.ed.hist.length), steps + 1);
    await page.mouse.move(...await screen(page, 100, 30));
    await page.keyboard.press('Control+v');
    m = await mid();
    assert.ok(Math.abs(m[0] - 100) <= 0.5 && Math.abs(m[1] - 30) <= 0.5);
    // the view stays, also when what is pasted goes over its edge
    const view = () => page.evaluate(() => JSON.stringify(SE.ed.view)), v = await view(), c = await page.locator('#canvas').boundingBox();
    await page.mouse.move(c.x + 3, c.y + 200);
    await page.keyboard.press('Control+v');
    assert.equal(await view(), v);
    // several keep their places to each other, a cut goes to the mouse too
    await page.evaluate(() => SE.ed.select(['R', 'R2', 'w']));
    await page.keyboard.press('Control+x');
    assert.equal(await item(page, 'R'), null);
    await page.mouse.move(...await screen(page, 60, 100));
    await page.keyboard.press('Control+v');
    const r = await page.evaluate(() => SE.ed.selected().filter(i => i.t === 'part').map(i => [i.x, i.y]));
    assert.deepEqual([r[1][0] - r[0][0], r[1][1] - r[0][1]], [10, 0]);
    m = await mid();
    assert.ok(Math.abs(m[0] - 60) <= 0.5 && Math.abs(m[1] - 100) <= 0.5);
    // the mouse on the panel: beside the last one, in view
    const s = await page.locator('#props').boundingBox();
    await page.mouse.move(s.x + 50, s.y + s.height - 20);
    await page.keyboard.press('Control+v');
    assert.deepEqual(await mid(), [m[0] + 2, m[1] + 2]);
    // the menu's Paste: where the menu was opened
    const q = await screen(page, 120, 80);
    await page.mouse.click(...q, { button: 'right' });
    await page.click('#menu [data-m="pasteHere"]');
    m = await mid();
    assert.ok(Math.abs(m[0] - 120) <= 0.5 && Math.abs(m[1] - 80) <= 0.5);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a cut with the mouse left where it is pastes back where it was; from the keys alone too', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.mouse.click(...await centre(page, 'R2'));
    const was = await item(page, 'R2');
    await page.keyboard.press('Control+x');
    await page.keyboard.press('Control+v');
    const it = await one(page);
    assert.deepEqual([it.x, it.y, it.name], [was.x, was.y, was.name]);
    await settle(page);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a click that slips a little places a shape at its usual size; Shift pressed at the end of a drag shows what will be made', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => SE.ed.fit('page'));
    for (let i = 0; i < 8; i++) {
      await page.click('[data-shape="ellipse"]');
      const p = await screen(page, 20.45 + i * 12, 20.45);
      await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move(p[0] + 2, p[1] + 1); await page.mouse.up();
      assert.deepEqual([(await one(page)).w, (await one(page)).h], [10, 6]);
    }
    await page.click('[data-shape="ellipse"]');
    await page.mouse.move(...await screen(page, 20, 40)); await page.mouse.down(); await page.mouse.move(...await screen(page, 40, 50));
    await page.keyboard.down('Shift');
    const g = await page.evaluate(() => { const e = document.querySelector('#overlay .ghost ellipse'); return [e.getAttribute('rx'), e.getAttribute('ry')]; });
    assert.equal(g[0], g[1], 'round at once');
    await page.mouse.up(); await page.keyboard.up('Shift');
    assert.deepEqual(box(await one(page)), [20, 40, 20, 20]);
    // the search takes the shape that has the name
    await page.keyboard.press('Control+f');
    await page.keyboard.type('rectangle');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => SE.ed.place.shape), 'rectangle');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('sizes that are odd, thin or nothing: a mirror leaves a shape where it is, a thin bar stays thin, a width typed keeps the proportions, and no size is lost', async () => {
  const { page, errors, close } = await open();
  try {
    const b = (id, x, y, w, h, o) => Object.assign({ t: 'box', id, x, y, w, h, stroke: '@line', fill: 'none' }, o || {});
    await put(page, [b('odd', 0, 0, 5, 4), b('bar', 0, 10, 20, 0.378, { keep: true }), b('nil', 30, 0, 0, 6, { keep: true }), b('far', 40, 20, 10, 10)]);
    const turn = async (id, keys) => { await page.evaluate(i => SE.ed.select([i]), id); await page.focus('#canvas'); for (const k of keys) await page.keyboard.press(k); return box(await item(page, id)); };
    const steps = () => page.evaluate(() => SE.ed.hist.length), n = await steps();
    assert.deepEqual(await turn('odd', ['h', 'h', 'h', 'v']), [0, 0, 5, 4]);
    assert.equal(await steps(), n, 'nothing changed: no undo step');
    assert.deepEqual(await turn('odd', ['r', 'r']), [0, 0, 5, 4]);
    assert.ok((await turn('odd', ['r'])).every(Number.isInteger), 'its corners on the grid');
    await page.evaluate(() => SE.ed.select(['bar']));
    await drag(page, [20, 10.378], [15, 10.378]);
    const bar = await item(page, 'bar');
    assert.deepEqual([bar.w, bar.h.toFixed(2)], [15, '0.28']);
    await page.evaluate(() => SE.ed.select(['nil']));
    await page.keyboard.press('Shift');
    await drag(page, [30, 6], [35, 11]);
    const nil = await item(page, 'nil');
    assert.ok(nil.w > 0 && nil.h > 0, JSON.stringify(nil));
    await page.evaluate(() => { const E = SE.ed, i = SE.model.byId(E.doc, 'bar'); i.w = 100 / SE.G; i.h = 1 / SE.G; E.changed('test'); E.select(['bar']); });
    await page.click('#props [data-k="box.w"]', { clickCount: 3 });
    await page.keyboard.type('150');
    assert.equal(((await item(page, 'bar')).h * 1.3229167).toFixed(2), '1.50');
    // one small on the screen keeps its sides free to move it by
    await page.evaluate(() => { const E = SE.ed; E.doc.page.size = 'Letter'; E.doc.items = [{ t: 'box', id: 's', x: 20, y: 20, w: 3, h: 3, stroke: '@line', fill: 'none' }]; E.changed('test'); E.fit('page'); E.select(['s']); });
    await drag(page, [21.5, 20], [27.5, 20]);
    assert.deepEqual(box(await item(page, 's')), [26, 20, 3, 3]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('what is drawn, placed or pasted on a box that was brought to the front is seen on it; a frame drawn round it stays behind', async () => {
  const { page, errors, close } = await open();
  try {
    const { sym } = await circuit(page);
    await put(page, [{ t: 'box', id: 'b', x: 0, y: 0, w: 30, h: 20, stroke: '@line', fill: '#ffeeaa' }, { t: 'text', id: 't', x: 40, y: 5, text: 'note' }, { t: 'part', id: 'under', sym, x: 5, y: 16, r: 0, m: false, name: 'R_9' }]);
    await page.mouse.click(...await screen(page, 2, 2));
    await page.keyboard.press('Control+Shift+BracketRight');
    await page.keyboard.press('Escape');
    const top = (x, y) => screen(page, x, y).then(p => page.evaluate(p => { const n = document.elementFromPoint(...p).closest('[data-id]'); return n && SE.model.byId(SE.ed.doc, n.dataset.id).t; }, p));
    await page.keyboard.press('a');
    await drag(page, [5, 5], [15, 5]);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    assert.equal(await top(10, 5), 'arrow');
    await page.evaluate(sym => SE.ed.setTool('place', { id: sym, r: 0, m: false }), sym);
    await page.mouse.click(...await screen(page, 25, 10));
    await page.keyboard.press('Escape');
    assert.equal(await top(25, 10), 'part');
    // a press where a pin is hidden under the box takes the box
    assert.equal(await top(5, 16), 'box');
    const pin = await page.evaluate(() => SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'under'))[0]);
    const n = await page.evaluate(() => SE.ed.doc.items.length);
    await drag(page, pin, [pin[0] + 1, pin[1]]);
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), n, 'no wire');
    assert.equal((await item(page, 'b')).x, 1);
    await page.keyboard.press('Escape');
    await page.click('[data-shape="rectangle"]');
    await drag(page, [-3, -3], [34, 24]);
    assert.equal('z' in (await one(page)), false);
    // on a German keyboard Ctrl and + is the key at ], and zooms
    await page.evaluate(() => SE.ed.select(['b']));
    await page.focus('#canvas');
    const was = await page.evaluate(() => [SE.ed.view.s, JSON.stringify(SE.ed.doc.items)]);
    await page.evaluate(() => document.getElementById('canvas').dispatchEvent(new KeyboardEvent('keydown', { key: '+', code: 'BracketRight', ctrlKey: true, bubbles: true, cancelable: true })));
    const now = await page.evaluate(() => [SE.ed.view.s, JSON.stringify(SE.ed.doc.items)]);
    assert.ok(now[0] > was[0] && now[1] === was[1]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('what overlaps is what is drawn: a label counts, a circle\'s empty corner does not; copies are stacked as the originals', async () => {
  const { page, errors, close } = await open();
  try {
    const b = (id, x, y, w, h, fill, o) => Object.assign({ t: 'box', id, x, y, w, h, stroke: '@line', fill }, o || {});
    await put(page, [{ t: 'arrow', id: 'ar', a: [10, 0], b: [10, 10], label: 'U_{DC}' }, b('b', 10.4, 3, 6, 4, '#ffeeaa'), { t: 'text', id: 'far', x: 40, y: 0, text: 'x' }]);
    await page.evaluate(() => { SE.ed.select(['b']); SE.ed.restack('front'); SE.ed.restack('down'); });
    assert.equal(await order(page), 'b ar far', 'the arrow\'s label is under the box');
    await put(page, [b('a', 0, 0, 10, 10, '#ff0000', { form: 'ellipse' }), b('n', 9, 9, 10, 10, '#00ff00', { form: 'ellipse' }), b('c', 5, 0, 10, 10, '#0000ff')]);
    await page.evaluate(() => { SE.ed.select(['a']); SE.ed.restack('up'); });
    assert.equal(await order(page), 'n c a', 'one press: past the box it overlaps, and the circle it does not');
    // copied with the upper one clicked first
    await put(page, [b('r', 0, 0, 10, 10, '#ff0000'), b('u', 4, 4, 10, 10, '#0000ff')]);
    await page.evaluate(() => SE.ed.select(['u', 'r']));
    await page.keyboard.press('Control+d');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.map(i => i.fill).join(' ')), '#ff0000 #0000ff #ff0000 #0000ff');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Paste never hides a copy exactly on the original; the mouse still, but the view moved: as if nothing had; a text has its middle at the mouse', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    const at = await centre(page, 'R2'), was = await item(page, 'R2');
    await page.mouse.click(...at);
    await page.keyboard.press('Control+c');
    await page.mouse.move(at[0] + 7, at[1] + 5);
    await page.keyboard.press('Control+v');
    let it = await one(page);
    assert.notDeepEqual([it.x, it.y], [was.x, was.y], 'a slight movement: not on top of it');
    await page.keyboard.press('Control+z');
    // the menu's Copy and Paste on the same part; from the keys: beside it
    await page.mouse.click(...at, { button: 'right' });
    await page.click('#menu [data-m="pasteHere"]');
    it = await one(page);
    assert.notDeepEqual([it.x, it.y], [was.x, was.y]);
    await page.keyboard.press('Control+z');
    // cut, then the view zoomed without the mouse: back where it was; cut, undone, pasted: beside it
    await page.mouse.click(...at);
    await page.keyboard.press('Control+x');
    await page.keyboard.press('+');
    await page.keyboard.press('Control+v');
    it = await one(page);
    assert.deepEqual([it.x, it.y], [was.x, was.y]);
    await page.keyboard.press('Control+x');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+v');
    it = await one(page);
    assert.deepEqual([it.x, it.y], [was.x + 2, was.y + 2]);
    await put(page, [{ t: 'text', id: 't', x: 0, y: 0, text: 'A long text with many words in it' }, { t: 'box', id: 'b', x: 0, y: 4, w: 60, h: 40 }]);
    await page.evaluate(() => SE.ed.select(['t']));
    await page.keyboard.press('Control+c');
    const m = await screen(page, 30, 30);
    await page.mouse.move(...m);
    await page.keyboard.press('Control+v');
    const r = await page.evaluate(() => { const n = document.querySelector(`#drawing [data-id="${[...SE.ed.sel][0]}"]`).getBoundingClientRect(); return [n.x + n.width / 2, n.width]; });
    assert.ok(Math.abs(r[0] - m[0]) < r[1] / 8, `middle ${r[0]} at the mouse ${m[0]}`);
    // a picture too large for the browser's storage: Paste takes it all the same, not what was copied before
    await page.evaluate(() => { const E = SE.ed; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'se:clip' && /image\/png/.test(v)) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); };
      E.addItem({ t: 'image', src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', x: 0, y: 0, w: 4, h: 4 }); });
    await page.keyboard.press('Control+x');
    await page.keyboard.press('Control+v');
    assert.equal((await one(page)).t, 'image');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('messages: one column at the bottom, the same words once, the newest where the last was', async () => {
  const { page, errors, close } = await open();
  try {
    const tops = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => Math.round(t.getBoundingClientRect().top)));
    await page.evaluate(() => SE.ui.toast('Saved a.schematic.json'));
    const [y] = await tops();
    await page.evaluate(() => { for (let i = 0; i < 20; i++) SE.ui.toast('Saved a.schematic.json'); });
    assert.deepEqual(await tops(), [y]);
    await page.evaluate(() => SE.ui.toast('Another'));
    const t = await tops();
    assert.ok(t.length === 2 && t[1] === y && t[0] < y, JSON.stringify(t));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a wire that ends on the edge of a raised filled box can still be taken there, a pin under the box not, whatever lies on it', async () => {
  const { page, errors, close } = await open();
  try {
    const { sym } = await circuit(page);
    const b = { t: 'box', id: 'b', x: 10, y: 0, w: 20, h: 16, stroke: '@line', fill: '#ffeeaa', z: 4 };
    await put(page, [b, { t: 'wire', id: 'w', pts: [[2, 8], [10, 8]] }, { t: 'part', id: 'p', sym, x: 20, y: 8, r: 0, m: false, name: 'R_1' }]);
    const count = () => page.evaluate(() => SE.ed.doc.items.length), n = await count();
    await drag(page, [10, 8], [6, 14]);
    assert.equal(await count(), n + 1, 'a wire from its end');
    assert.deepEqual(box(await item(page, 'b')), [10, 0, 20, 16]);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    // a text on the box, over a pin that is under the box: the text is moved
    const pin = await page.evaluate(() => { const E = SE.ed, p = SE.model.pinsOf(E.doc, SE.model.byId(E.doc, 'p'))[0]; E.doc.items.push({ t: 'text', id: 't', x: p[0] - 2, y: p[1] + 0.3, text: 'NOTE NOTE' }); E.changed('test'); return p; });
    const m = await count(), was = await item(page, 't');
    await drag(page, pin, [pin[0] + 5, pin[1]]);
    assert.equal(await count(), m, 'no wire');
    assert.equal((await item(page, 't')).x, was.x + 5);
    // a part sent to the back under a box that was never moved: the same
    await put(page, [{ t: 'box', id: 'b', x: 10, y: 0, w: 20, h: 16, stroke: '@line', fill: '#ffeeaa' }, { t: 'part', id: 'p', sym, x: 20, y: 8, r: 0, m: false, name: 'R_1' }]);
    await page.evaluate(() => { SE.ed.select(['p']); SE.ed.restack('back'); SE.ed.select([]); });
    await drag(page, pin, [pin[0] + 5, pin[1]]);
    assert.equal(await count(), 2);
    assert.equal((await item(page, 'b')).x, 15);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a label typed beside a raised box, and a shape exactly on one of its size, are seen; a double-click takes the smaller of two unfilled boxes; a wide caption counts', async () => {
  const { page, errors, close } = await open();
  try {
    const b = (id, x, y, w, h, o) => Object.assign({ t: 'box', id, x, y, w, h, stroke: '@line', fill: 'none' }, o || {});
    await put(page, [b('b', 10, 0, 6, 6, { fill: '#ffeeaa', z: 4 }), { t: 'text', id: 'far', x: 40, y: 20, text: 'x' }]);
    await page.click('[data-tool="arrow"]');
    await drag(page, [9.5, 0], [9.5, 6]);
    await page.keyboard.type('U_{DC,link}');
    await page.keyboard.press('Enter');
    const seen = await page.evaluate(() => { const a = SE.ed.doc.items.find(i => i.t === 'arrow'), r = document.querySelector(`#drawing [data-id="${a.id}"][data-part="label"]`).getBoundingClientRect(); const n = document.elementFromPoint(r.x + r.width * 0.8, r.y + r.height / 2); return [a.label, n.closest('[data-id]').dataset.id === a.id]; });
    assert.deepEqual(seen, ['U_{DC,link}', true]);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.click('[data-shape="circle"]');
    await page.mouse.click(...await screen(page, 13, 3));
    assert.equal((await order(page)).split(' ').pop(), (await one(page)).id);
    // a frame drawn round a block after it, both unfilled
    await put(page, [b('block', 4, 4, 10, 6), b('frame', 0, 0, 25, 16)]);
    await page.mouse.dblclick(...await screen(page, 6, 5));
    await page.keyboard.type('PWM');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'block')).text, 'PWM');
    // a caption wider than its box, cut by the next box
    await put(page, [b('a', 0, 0, 4, 4, { text: 'A long caption here' }), b('n', 6, 0, 4, 4, { fill: '#ffffff' })]);
    await page.evaluate(() => { SE.ed.select(['a']); SE.ed.restack('up'); });
    assert.equal(await order(page), 'n a');
    // a circle with wires that only end on it: one press for the text over it
    await put(page, [b('c', 0, 0, 10, 10, { form: 'ellipse', fill: '#ffffff' }), { t: 'wire', id: 'w1', pts: [[-6, 5], [0, 5]] }, { t: 'wire', id: 'w2', pts: [[10, 5], [16, 5]] }, { t: 'text', id: 't', x: 3, y: 5, text: 'M' }]);
    await page.evaluate(() => { SE.ed.select(['c']); SE.ed.restack('up'); });
    assert.equal(await order(page), 'w1 w2 t c');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the same thing copied twice, and Ctrl+D again and again from the original: never one copy on another; what only has the same box does not count', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    const spots = () => page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'part').map(i => i.x + ',' + i.y));
    await page.mouse.click(...await centre(page, 'R2'));
    for (let i = 0; i < 2; i++) { await page.evaluate(() => SE.ed.select(['R2'])); await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v'); }
    for (let i = 0; i < 3; i++) { await page.evaluate(() => SE.ed.select(['R2'])); await page.keyboard.press('Control+d'); }
    const s = await spots();
    assert.equal(new Set(s).size, 7, s.join(' '));
    // cut, and Paste from the keyboard's menu with nothing selected: back where it was
    const was = await item(page, 'R2');
    await page.evaluate(() => SE.ed.select(['R2']));
    await page.keyboard.press('Control+x');
    await page.focus('#canvas');
    await page.keyboard.press('Shift+F10');
    await page.focus('#menu [data-m="paste"]');
    await page.keyboard.press('Enter');
    const it = await one(page);
    assert.deepEqual([it.x, it.y], [was.x, was.y]);
    // the other diagonal of a cross
    await put(page, [{ t: 'arrow', id: 'x', a: [0, 0], b: [6, 6] }, { t: 'arrow', id: 'y', a: [26, 0], b: [20, 6] }, { t: 'text', id: 'far', x: 50, y: 30, text: 'x' }]);
    await page.evaluate(() => SE.ed.select(['y']));
    await page.keyboard.press('Control+c');
    await page.mouse.move(...await screen(page, 3, 3));
    await page.keyboard.press('Control+v');
    assert.deepEqual((await one(page)).a, [6, 0]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a locked picture or filled box over a circuit lets its pins take wires; a wide text typed in a filled box leaves what is drawn on it in sight', async () => {
  const { page, errors, close } = await open();
  try {
    const { sym } = await circuit(page);
    const part = { t: 'part', id: 'p', sym, x: 20, y: 8, r: 0, m: false, name: 'R_1' };
    for (const locked of [true, false]) {
      await put(page, [part, { t: 'box', id: 'b', x: 10, y: -4, w: 24, h: 24, stroke: '@line', fill: '#ffeeaa', z: 4, locked }]);
      const pin = await page.evaluate(() => SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'p'))[0]);
      await drag(page, pin, [pin[0] + 5, pin[1] - 2]);
      assert.equal(await page.evaluate(() => SE.ed.doc.items.some(i => i.t === 'wire')), locked, 'locked: ' + locked);
      assert.deepEqual([(await item(page, 'p')).x, (await item(page, 'p')).y], [20, 8]);
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    }
    const b = (id, x, o) => Object.assign({ t: 'box', id, x, y: 0, w: 10, h: 8, stroke: '@line', fill: '#ffeeaa' }, o || {});
    await put(page, [b('A', 0), { t: 'wire', id: 'w', pts: [[1, 1], [6, 1]] }, b('N', 11, { z: 4 })]);
    const was = await order(page);
    await page.mouse.dblclick(...await screen(page, 5, 4));
    await page.keyboard.type('a text much wider than its box');
    await page.keyboard.press('Enter');
    assert.match((await item(page, 'A')).text, /much wider/);
    assert.equal(await order(page), was);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
