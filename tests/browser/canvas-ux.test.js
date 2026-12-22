// The drawing area: keys (Ctrl+R rotates and never reloads, F2 and Enter edit and bring the item into view, T is the
// Text tool, Ctrl+F and / search), fit and zoom (F the drawing, Shift+F the page, the status bar's zoom control and its
// menu by keys, a new drawing at 200 %), the edit box kept inside the drawing area, pins shown on hover with a
// crosshair over them, a selected part's pins wired from though its corners are near, handles that take presses only
// in their 16 px, wire ends that just miss a pin or a wire marked (never exported) and counted in the status bar,
// free pins ringed on the part under the pointer or selected, a status bar that fits its width, hints that follow the selection, label places that
// leave room for indices (0.2.0's sides for parts drawn before), automatic names for sources (an example's parts left
// unnamed), and the Export dialog's areas.
// Real mouse and keys; Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, screen, centre, item, circuit } = require('./_page');

const open = browserFor(test);
const PX100 = 96 / 25.4;                 // px per mm at 100 %
const SE_G = 1.3229167;                  // mm per grid step (SE.G)
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// Items put into the drawing by the script, nothing selected, all in view.
const put = (page, items, page_) => page.evaluate(([list, size]) => {
  const E = SE.ed;
  for (const it of list) E.doc.items.push(it);
  if (size) E.doc.page.size = size;
  E.changed('test'); E.select([]); E.fit();
}, [items, page_ || null]);
const editBox = page => page.evaluate(() => {
  const n = document.querySelector('textarea.inplace');
  if (!n) return null;
  const r = n.getBoundingClientRect();
  return { value: n.value, focused: document.activeElement === n, rect: [r.left, r.top, r.right, r.bottom] };
});
const canvasRect = page => page.evaluate(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
// A box (mm) on screen
const onScreen = (page, b) => page.evaluate(b => {
  const m = document.getElementById('drawing').getScreenCTM();
  const p = new DOMPoint(b[0], b[1]).matrixTransform(m), q = new DOMPoint(b[2], b[3]).matrixTransform(m);
  return [p.x, p.y, q.x, q.y];
}, b);
const symId = (page, re) => page.evaluate(s => SE.ed.lib.symbols.find(x => new RegExp(s).test(x.name)).id, re.source);
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

test('Ctrl+R rotates and never reloads the window, Shift+Ctrl+R turns back, and Ctrl+R turns a part while it is dragged', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => { window.stillHere = true; SE.ed.select(['R2']); });
    await page.keyboard.press('Control+r');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.stillHere), true, 'the window is not reloaded');
    assert.equal((await item(page, 'R2')).r, 1, 'a quarter turn clockwise');
    await page.keyboard.press('Control+Shift+R');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.stillHere), true, 'nor by Shift+Ctrl+R');
    assert.equal((await item(page, 'R2')).r, 0, 'and back');
    // in a field too, Ctrl+R does not reload
    await page.focus('#search');
    await page.keyboard.press('Control+r');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.stillHere), true, 'not from a field either');
    // during a move: the part turns where it is and the move goes on; one undo step
    const n = await page.evaluate(() => SE.ed.hist.length);
    const c = await centre(page, 'R2');
    await page.mouse.move(c[0], c[1]);
    await page.mouse.down();
    await page.mouse.move(c[0] + 25, c[1] + 25, { steps: 4 });
    await page.keyboard.press('Control+r');
    await page.mouse.move(c[0] + 40, c[1] + 25, { steps: 3 });
    await page.mouse.up();
    const r2 = await item(page, 'R2');
    assert.equal(r2.r, 1, 'turned during the drag');
    assert.notDeepEqual([r2.x, r2.y], [10, 4], 'and moved');
    assert.equal(await page.evaluate(() => SE.ed.hist.length), n + 1, 'one undo step');
    assert.equal(await page.evaluate(() => window.stillHere), true);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('F2 and Enter edit the one item selected where it is (a part\'s name, a text, a label beside a wire); Ctrl+F and / go to the symbol search', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => { SE.ed.doc.items.push({ t: 'text', id: 'T1', x: 4, y: -3, text: 'U_{in}', italic: true }); SE.ed.changed('test'); });
    // F2 on a part: its name
    await page.evaluate(() => SE.ed.select(['R2']));
    await page.keyboard.press('F2');
    let box = await editBox(page);
    assert.ok(box && box.focused, 'F2 opens the edit box');
    assert.equal(box.value, 'R_2', 'on its name');
    await page.keyboard.press('Escape');
    assert.equal(await editBox(page), null);
    // its value when only the value is shown
    await page.evaluate(() => { const R = SE.model.byId(SE.ed.doc, 'R2'); R.value = '10 k\\Omega'; R.showName = false; SE.ed.changed('test'); SE.ed.select(['R2']); });
    await page.keyboard.press('F2');
    assert.equal((await editBox(page)).value, '10 k\\Omega', 'the value it shows');
    await page.keyboard.press('Escape');
    // Enter on a text (the canvas has the keys)
    await page.focus('#canvas');
    await page.evaluate(() => SE.ed.select(['T1']));
    await page.keyboard.press('Enter');
    box = await editBox(page);
    assert.ok(box && box.focused, 'Enter opens the edit box');
    assert.equal(box.value, 'U_{in}');
    await page.keyboard.press('Escape');
    // Enter on a focused button presses the button, it edits nothing
    await page.focus('#zoomIn');
    await page.evaluate(() => SE.ed.select(['T1']));
    await page.keyboard.press('Enter');
    assert.equal(await editBox(page), null, 'Enter on a button is the button\'s');
    // F2 on a wire: a label beside it, above its longest (horizontal) segment
    await page.focus('#canvas');
    await page.evaluate(() => SE.ed.select(['w']));
    const before = await page.evaluate(() => SE.ed.doc.items.length);
    await page.keyboard.press('F2');
    assert.ok((await editBox(page)).focused, 'F2 on a wire opens a new label');
    await page.keyboard.type('i_1');
    await page.keyboard.press('Enter');
    const lbl = await page.evaluate(() => SE.ed.doc.items.find(i => i.t === 'text' && i.text === 'i_1'));
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), before + 1);
    const wy = await page.evaluate(() => SE.model.byId(SE.ed.doc, 'w').pts[0][1]);
    assert.ok(lbl && lbl.anchor === 'middle' && near(lbl.x, 5, 0.25) && lbl.y < wy, `above the middle of the wire: ${JSON.stringify(lbl)}`);
    // Ctrl+F and /: the search, its text selected; the / is not typed into it
    await page.fill('#search', 'mosfet');
    await page.focus('#canvas');
    await page.keyboard.press('Control+f');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search', 'Ctrl+F');
    assert.equal(await page.evaluate(() => { const n = document.getElementById('search'); return n.value.slice(n.selectionStart, n.selectionEnd); }), 'mosfet', 'its text selected');
    await page.focus('#canvas');
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search', '/');
    assert.equal(await page.inputValue('#search'), 'mosfet', 'nothing typed into it');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('T is always the Text tool, also with one item selected; F2 and Enter on an item out of view bring it into view (the zoom stays) and edit it there', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => { SE.ed.doc.items.push({ t: 'text', id: 'T1', x: 4, y: -3, text: 'U_{in}', italic: true }); SE.ed.changed('test'); });
    for (const id of ['R2', 'T1', 'w']) {
      await page.focus('#canvas');
      await page.evaluate(id => { SE.ed.setTool('select'); SE.ed.select([id]); }, id);
      await page.keyboard.press('t');
      assert.equal(await page.evaluate(() => SE.ed.tool), 'text', `${id} selected: T is the Text tool`);
      assert.equal(await editBox(page), null, `${id} selected: T edits nothing`);
      await page.keyboard.press('Escape');
    }
    const cv = await canvasRect(page);
    const inView = async id => {
      const b = await onScreen(page, await page.evaluate(i => SE.ed.itemBoxMm(SE.model.byId(SE.ed.doc, i)), id));
      return b[0] >= cv[0] && b[2] <= cv[2] && b[1] >= cv[1] && b[3] <= cv[3];
    };
    for (const [id, k, value] of [['T1', 'F2', 'U_{in}'], ['R2', 'Enter', 'R_2']]) {
      // panned well away, at 400 %
      await page.evaluate(() => { SE.ed.zoomTo(400); SE.ed.view.x += 400; SE.ed.view.y += 300; SE.ed.setView(); });
      await page.focus('#canvas');
      await page.evaluate(id => SE.ed.select([id]), id);
      assert.equal(await inView(id), false, `${id} out of view`);
      const s = await page.evaluate(() => SE.ed.view.s);
      await page.keyboard.press(k);
      const box = await editBox(page);
      assert.ok(box && box.focused && box.value === value, `${k} edits ${id}: ${JSON.stringify(box)}`);
      assert.equal(await inView(id), true, `${k}: ${id} brought into view`);
      assert.equal(await page.evaluate(() => SE.ed.view.s), s, 'the zoom stays');
      assert.ok(box.rect[0] > cv[0] + 4 && box.rect[2] < cv[2] - 4 && box.rect[1] > cv[1] + 4 && box.rect[3] < cv[3] - 4, `the edit box over it, not at an edge: ${box.rect}`);
      await page.keyboard.press('Escape');
    }
    // in view already: the view does not move
    const v0 = await page.evaluate(() => ({ ...SE.ed.view }));
    await page.keyboard.press('F2');
    assert.deepEqual(await page.evaluate(() => ({ ...SE.ed.view })), v0, 'in view: no pan');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the zoom menu by keys: Space opens it on the % button the keys went to, F and Shift+F work in it, Escape and a pick give the keys back to the button', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'box', id: 'b', x: 20, y: 20, w: 60, h: 30 }]);
    const st = () => page.evaluate(() => {
      const b = document.getElementById('stZoom'), m = document.getElementById('menu');
      return { open: !m.hidden && !!m.querySelector('[data-m="zoomFit"]'), expanded: b.getAttribute('aria-expanded'), popup: b.getAttribute('aria-haspopup'), opener: m.dataset.opener || null, focus: document.activeElement.id || document.activeElement.tagName };
    });
    let s = await st();
    assert.deepEqual([s.popup, s.expanded], ['menu', 'false']);
    // to the % button by Tab, as the keys get there
    await page.focus('#zoomOut');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'stZoom');
    await page.keyboard.press('Space');
    s = await st();
    assert.ok(s.open, 'Space opens the menu');
    assert.equal(s.expanded, 'true');
    assert.equal(s.opener, 'stZoom', 'the menu knows who opened it');
    assert.equal(await page.evaluate(() => SE.ed.space), false, 'and does not pan');
    // F in the menu: Fit drawing
    await page.evaluate(() => SE.ed.zoomTo(100));
    await page.keyboard.press('f');
    s = await st();
    assert.equal(s.open, false, 'F closes it');
    assert.equal(s.expanded, 'false');
    const fitS = await page.evaluate(() => SE.ed.view.s);
    assert.ok(fitS > 100 / 25.4 * 96 / 100 * 1.5, `and fits the drawing: ${fitS}`);
    // Shift+F in the menu: the whole page
    await page.focus('#stZoom');
    await page.keyboard.press('Enter');
    assert.ok((await st()).open, 'Enter opens it');
    await page.keyboard.press('Shift+F');
    assert.ok(await page.evaluate(() => SE.ed.view.s) < fitS, 'Shift+F: the whole page');
    // Escape gives the keys back to the % button
    await page.focus('#stZoom');
    await page.keyboard.press('Space');
    assert.ok((await st()).open);
    await page.keyboard.press('Escape');
    s = await st();
    assert.deepEqual([s.open, s.expanded, s.focus], [false, 'false', 'stZoom'], 'Escape: closed, the keys on the % button');
    // and so does a pick
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    s = await st();
    assert.equal(await page.textContent('#stZoom'), '100 %', 'a pick zooms');
    assert.deepEqual([s.open, s.focus], [false, 'stZoom'], 'and gives the keys back');
    // a button clicked with the mouse keeps Space for panning
    await page.click('#zoomIn');
    await page.keyboard.down('Space');
    assert.equal(await page.evaluate(() => SE.ed.space), true, 'Space pans after a click on a button');
    await page.keyboard.up('Space');
    assert.equal((await st()).open, false);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a new drawing opens at 200 % with the page\'s corner just inside; F fits the drawing, Shift+F the page; the zoom control steps and its menu zooms', async () => {
  const { page, errors, close } = await open();
  try {
    await settle(page);
    const view = () => page.evaluate(() => {
      const r = document.getElementById('canvas').getBoundingClientRect();
      const p = new DOMPoint(0, 0).matrixTransform(document.getElementById('drawing').getScreenCTM());
      return { s: SE.ed.view.s, dx: p.x - r.left, dy: p.y - r.top, zoom: document.getElementById('stZoom').textContent };
    });
    let v = await view();
    assert.ok(near(v.s, 2 * PX100, 1e-6), `200 %: ${v.s}`);
    assert.equal(v.zoom, '200 %');
    assert.ok(near(v.dx, 20, 1) && near(v.dy, 20, 1), `the page's top left corner 20 px inside: ${v.dx}, ${v.dy}`);
    const cv = await canvasRect(page);
    const inside = (b, tol = 1) => b[0] >= cv[0] - tol && b[1] >= cv[1] - tol && b[2] <= cv[2] + tol && b[3] <= cv[3] + tol;
    // F with nothing drawn: the whole page (US Letter landscape)
    await page.focus('#canvas');
    await page.keyboard.press('f');
    assert.ok(inside(await onScreen(page, [0, 0, 279.4, 215.9])), 'F, nothing drawn: the whole page');
    // something drawn: F fits it (and 5 mm round it), not the page
    await put(page, [{ t: 'box', id: 'b', x: 20, y: 20, w: 60, h: 30 }]);
    await page.evaluate(() => SE.ed.setView());
    await page.keyboard.press('Shift+F');
    assert.ok(inside(await onScreen(page, [0, 0, 279.4, 215.9])), 'Shift+F: the whole page');
    await page.keyboard.press('f');
    const bb = await page.evaluate(() => SE.ed.drawingBBox());
    const s = await page.evaluate(() => SE.ed.view.s);
    const fitS = Math.min((cv[2] - cv[0]) / (bb[2] - bb[0] + 10), (cv[3] - cv[1]) / (bb[3] - bb[1] + 10));
    assert.ok(near(s, fitS, 1e-6), `F: the drawing and 5 mm fill the view (${s} px/mm, ${fitS} expected)`);
    assert.ok(inside(await onScreen(page, bb)), 'all of the drawing in view');
    await page.keyboard.press('Shift+F');
    await page.keyboard.press('Control+0');
    assert.ok(near(await page.evaluate(() => SE.ed.view.s), fitS, 1e-6), 'Ctrl+0 as F');
    await page.keyboard.press('Shift+F');
    await page.evaluate(() => SE.ed.fit());
    assert.ok(near(await page.evaluate(() => SE.ed.view.s), fitS, 1e-6), 'E.fit(): the drawing');
    // a small drawing is not blown up past 800 %
    await page.evaluate(() => { SE.ed.doc.items = [{ t: 'box', id: 'b', x: 2, y: 2, w: 2, h: 1 }]; SE.ed.changed('test'); SE.ed.fit(); });
    assert.ok(near(await page.evaluate(() => SE.ed.view.s), 8 * PX100, 1e-6), 'at most 800 %');
    // the zoom control: − and + step, the percentage opens the menu
    await page.evaluate(() => SE.ed.zoomTo(100));
    assert.equal(await page.textContent('#stZoom'), '100 %');
    await page.click('#zoomIn');
    assert.equal(await page.textContent('#stZoom'), '125 %');
    await page.click('#zoomOut');
    assert.equal(await page.textContent('#stZoom'), '100 %');
    await page.evaluate(() => SE.ed.zoomBy(2));
    assert.equal(await page.textContent('#stZoom'), '200 %', 'E.zoomBy');
    await page.click('#stZoom');
    const items = await page.$$eval('#menu:not([hidden]) button[role="menuitem"]', ns => ns.map(n => n.textContent));
    assert.deepEqual(items, ['Fit drawingF', 'Whole pageShift+F', '100 %', '200 %', '400 %']);
    assert.equal(await page.evaluate(() => document.activeElement.closest('#menu') !== null), true, 'the menu has the keys');
    await page.click('#menu button[data-m="zoom400"]');
    assert.equal(await page.textContent('#stZoom'), '400 %');
    assert.ok(await page.evaluate(() => document.getElementById('menu').hidden), 'and closes');
    await page.click('#stZoom');
    await page.click('#menu button[data-m="zoomPage"]');
    assert.ok(inside(await onScreen(page, [0, 0, 279.4, 215.9])), 'Whole page');
    // a second click on the percentage closes its menu
    await page.click('#stZoom');
    assert.equal(await page.evaluate(() => document.getElementById('menu').hidden), false);
    await page.click('#stZoom');
    assert.equal(await page.evaluate(() => document.getElementById('menu').hidden), true, 'a second click closes it');
    // the wheel still zooms about the pointer
    const z0 = await page.evaluate(() => SE.ed.view.s);
    await page.mouse.move((cv[0] + cv[2]) / 2, (cv[1] + cv[3]) / 2);
    await page.mouse.wheel(0, -200);
    assert.ok(await page.evaluate(() => SE.ed.view.s) > z0, 'the wheel zooms in');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the edit box stays inside the drawing area: never over the properties panel, also as it grows', async () => {
  const { page, errors, close } = await open();
  try {
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('stage')).overflow), 'hidden');
    await put(page, [{ t: 'box', id: 'b', x: 0, y: 0, w: 40, h: 20 }]);
    const cv = await canvasRect(page);
    // a text that starts 40 px from the right edge of the drawing area
    const at = await page.evaluate(([x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(document.getElementById('drawing').getScreenCTM().inverse());
      return [Math.round(p.x / SE.G * 4) / 4, Math.round(p.y / SE.G * 4) / 4];
    }, [cv[2] - 40, (cv[1] + cv[3]) / 2]);
    await page.evaluate(at => { SE.ed.doc.items.push({ t: 'text', id: 'T1', x: at[0], y: at[1], text: 'A long label that runs on to the right', italic: false }); SE.ed.changed('test'); }, at);
    const p = await screen(page, at[0], at[1]);
    await page.mouse.dblclick(p[0] + 8, p[1] - 4);
    let box = await editBox(page);
    assert.ok(box && box.focused, 'the edit box opens');
    assert.ok(box.rect[2] <= cv[2] + 0.5 && box.rect[0] >= cv[0] - 0.5, `inside the drawing area: ${box.rect} in ${cv}`);
    await page.keyboard.press('End');
    await page.keyboard.type(' and on and on and on');
    box = await editBox(page);
    assert.ok(box.rect[2] <= cv[2] + 0.5 && box.rect[0] >= cv[0] - 0.5, `still inside as it grows: ${box.rect} in ${cv}`);
    const props = await page.evaluate(() => document.getElementById('props').getBoundingClientRect().left);
    assert.ok(box.rect[2] <= props, 'not over the properties');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'T1')).text, 'A long label that runs on to the right and on and on and on');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('with the Select tool a part shows its pins under the pointer; over a pin the pin is lit and the cursor is a crosshair; handles take the pointer 16 px wide', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    const marks = () => page.$$eval('#overlay .pinmark', ns => ns.length);
    const freeRings = () => page.$$eval('#overlay .loose.free', ns => ns.length);
    assert.equal(await freeRings(), 0, 'free pins are not ringed on every part');
    const c = await centre(page, 'R2');
    await page.mouse.move(c[0], c[1]);
    assert.equal(await marks(), 2, 'the part under the pointer shows its two pins');
    assert.equal(await freeRings(), 1, 'and rings the one connected to nothing');
    assert.equal(await page.evaluate(() => document.getElementById('canvas').classList.contains('onpin')), false, 'on its body: no crosshair');
    // over a pin: lit, and a crosshair
    const pin = await page.evaluate(() => SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R2'))[1]);
    const pp = await screen(page, pin[0], pin[1]);
    await page.mouse.move(pp[0], pp[1]);
    assert.equal(await page.$$eval('#overlay .pinhot', ns => ns.length), 1, 'the pin is lit');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('canvas')).cursor), 'crosshair');
    assert.equal(await marks(), 2, 'its part\'s pins still shown');
    // away from everything: nothing
    const cv = await canvasRect(page);
    await page.mouse.move(cv[0] + 10, cv[1] + 10);
    assert.equal(await marks(), 0);
    assert.equal(await freeRings(), 0);
    assert.equal(await page.$$eval('#overlay .pinhot', ns => ns.length), 0);
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.getElementById('canvas')).cursor), 'crosshair');
    // the handles of a selected wire: 16 px hit areas, the cursor of each kind
    await page.evaluate(() => SE.ed.select(['w']));
    const hits = await page.$$eval('#overlay .hhit', ns => ns.map(n => { const r = n.getBoundingClientRect(); return { h: n.closest('[data-h]').getAttribute('data-h'), w: r.width, cursor: getComputedStyle(n).cursor }; }));
    assert.equal(await page.$$eval('#overlay [data-h]', ns => ns.length), 3, 'one element per handle carries its name');
    assert.deepEqual(hits.map(h => h.h), ['seg:w:0', 'end:w:0', 'end:w:1']);
    for (const h of hits) assert.ok(near(h.w, 16, 0.5), `${h.h}: ${h.w} px`);
    assert.deepEqual(hits.map(h => h.cursor), ['ns-resize', 'move', 'move'], 'a horizontal segment moves up and down; its ends move');
    // a press 6 px beside the end's handle (outside the handle drawn, inside its hit area) drags that end
    const end = await page.evaluate(() => { const r = document.querySelector('#overlay [data-h="end:w:1"] .handle').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    const to = await screen(page, 10, -4);
    await page.mouse.move(end[0] + 6, end[1]);
    await page.mouse.down();
    await page.mouse.move(to[0], to[1], { steps: 5 });
    await page.mouse.up();
    const w = await item(page, 'w');
    assert.deepEqual(w.pts[w.pts.length - 1], [10, -4], 'the end went where it was dragged');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a press on a pin of the selected part draws a wire though its corner handles are near (Resistor, Diode, Inductor at 100, 200 and 400 %), with a crosshair over it; its corners still size it; a handle takes presses only in its 16 px', async () => {
  const { page, errors, close } = await open();
  try {
    // the part alone, selected, in the middle of the view at a zoom
    const part = (name, pct) => page.evaluate(([name, pct]) => {
      const E = SE.ed, s = E.lib.symbols.find(x => x.name === name);
      E.useSymbol(s.id);
      E.doc.items = [{ t: 'part', id: 'P', sym: s.id, x: 40, y: 30, r: 0, m: false, name: 'X', lp: 2 }];
      E.changed('test'); E.select(['P']); E.zoomTo(pct);
      const r = document.getElementById('canvas').getBoundingClientRect();
      E.view.x = 40 * SE.G - r.width / 2 / E.view.s; E.view.y = 30 * SE.G - r.height / 2 / E.view.s; E.setView();
      return SE.model.pinsOf(E.doc, SE.model.byId(E.doc, 'P'));
    }, [name, pct]);
    const state = () => page.evaluate(() => { const E = SE.ed; return { s: SE.model.byId(E.doc, 'P').s || 1, wires: E.doc.items.filter(i => i.t === 'wire').map(w => w.pts[0]) }; });
    const cursorAt = (x, y) => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [x, y]);
    for (const name of ['Resistor', 'Diode', 'Inductor']) for (const pct of [100, 200, 400]) {
      const pins = await part(name, pct);
      for (const p of pins) {
        await page.evaluate(() => SE.ed.select(['P']));
        const [x, y] = await screen(page, p[0], p[1]);
        await page.mouse.move(x + 2, y + 2);
        await page.mouse.move(x, y);
        assert.equal(await cursorAt(x, y), 'crosshair', `${name} at ${pct} %: a crosshair over its pin ${p}`);
        const out = p[1] < 30 ? -1 : 1;                 // away from the part
        await page.mouse.down();
        await page.mouse.move(x, y + out * 40, { steps: 4 });
        await page.mouse.move(x + 40, y + out * 40, { steps: 4 });
        await page.mouse.up();
        const r = await state();
        assert.equal(r.s, 1, `${name} at ${pct} %: its size stays`);
        assert.deepEqual(r.wires, [p], `${name} at ${pct} %: a wire from its pin ${p}`);
        await page.evaluate(() => SE.ed.undo());
      }
    }
    // a corner away from the pins sizes it, with its cursor: the Resistor's bottom right, the Inductor's (its pins are
    // its left corners) top right
    for (const [name, k] of [['Resistor', 2], ['Inductor', 1]]) {
      await part(name, 200);
      const c = await page.evaluate(k => { const r = document.querySelector(`#overlay [data-h="ps:P:${k}"] .handle`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, k);
      await page.mouse.move(c[0], c[1]);
      assert.match(await cursorAt(c[0], c[1]), /resize/, `${name}: a resize cursor on its corner`);
      await page.mouse.down();
      await page.mouse.move(c[0] + 30, c[1] + (k === 1 ? -30 : 30), { steps: 6 });
      await page.mouse.up();
      const r = await state();
      assert.ok(r.s > 1, `${name}: the corner sizes it (${r.s})`);
      assert.deepEqual(r.wires, [], 'and draws no wire');
    }
    // a handle's press area: its 16 px circle at any zoom (no stroke that grows with the zoom)
    const radius = await page.evaluate(() => {
      const E = SE.ed, out = {};
      E.doc.items = [{ t: 'wire', id: 'W', pts: [[0, 0], [60, 0]] }];
      E.changed('test'); E.select(['W']);
      for (const pct of [100, 400, 800, 1600]) {
        E.zoomTo(pct);
        const r = document.getElementById('canvas').getBoundingClientRect();
        E.view.x = -r.width / 2 / E.view.s; E.view.y = -r.height / 2 / E.view.s; E.setView();
        const bb = document.querySelector('#overlay [data-h="end:W:0"] .hhit').getBoundingClientRect(), cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
        let far = 0;
        for (let d = 0; d <= 60; d++) { const e = document.elementFromPoint(cx, cy - d); if (e && e.closest('[data-h="end:W:0"]')) far = d; else break; }
        out[pct] = far;
      }
      return out;
    });
    for (const [pct, d] of Object.entries(radius)) assert.ok(d >= 7 && d <= 8.5, `at ${pct} % a handle takes presses ${d} px from its middle`);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a wire end that stops next to a pin or a wire is ringed (sized with the zoom) and counted in the status bar, a click there selects and shows it; ends out in the open get a quiet ring only; free pins are ringed only on the part under the pointer or selected; exports have none of the marks', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    // R and R2: wired at their first pins; their second pins are free, but no wire end is open
    const st = () => page.evaluate(() => { const b = document.getElementById('stFree'); return { hidden: b.hidden, text: b.textContent, ends: document.querySelectorAll('#overlay .loose:not(.free):not(.open)').length, open: document.querySelectorAll('#overlay .loose.open').length, free: document.querySelectorAll('#overlay .loose.free').length }; });
    assert.deepEqual(await st(), { hidden: true, text: '0 loose ends', ends: 0, open: 0, free: 0 }, 'free pins alone: no chip, no rings');
    const free = await page.evaluate(() => SE.model.freePins(SE.ed.doc).map(o => o.id).sort());
    assert.deepEqual(free, ['R', 'R2']);
    // selected: its free pin ringed
    await page.evaluate(() => SE.ed.select(['R2']));
    assert.equal((await st()).free, 1, 'a selected part rings its free pin');
    await page.evaluate(() => SE.ed.select(['R', 'R2']));
    assert.equal((await st()).free, 2);
    await page.evaluate(() => SE.ed.select([]));
    // a wire from R's free pin (its top) up into the open (an outside connection): a quiet ring, not counted
    const pins = await page.evaluate(() => [SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R'))[1], SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R2'))[1]]);
    const [p, q] = pins;
    await page.evaluate(p => { SE.ed.doc.items.push({ t: 'wire', id: 'w2', pts: [p, [p[0], p[1] - 4]] }); SE.ed.changed('test'); }, p);
    assert.deepEqual(await st(), { hidden: true, text: '0 loose ends', ends: 0, open: 1, free: 0 }, 'an end in the open');
    // a wire that stops one grid step short of R2's free pin: that end is counted, its other end is in the open
    await page.evaluate(q => { SE.ed.doc.items.push({ t: 'wire', id: 'w3', pts: [[q[0] - 1, q[1] - 4], [q[0] - 1, q[1]]] }); SE.ed.changed('test'); }, q);
    assert.deepEqual(await st(), { hidden: false, text: '1 loose end', ends: 1, open: 2, free: 0 }, 'one end next to a pin');
    const title = await page.getAttribute('#stFree', 'title');
    assert.match(title, /^1 wire end stops next to a pin or a wire without joining it \(x -?\d+\.\d y -?\d+\.\d mm\): click/, title);
    assert.match(title, /\n2 wire ends end in the open \(an outside connection\): not counted\./, 'and the ends left open');
    assert.match(title, /\n1 pin of parts is free/, 'and how many pins of parts are free');
    // more than six: six places, then how many more (the unit after the places); ends near a wire count too
    await page.evaluate(() => {
      SE.ed.doc.items.push({ t: 'wire', id: 'lb', pts: [[55, 45], [90, 45]] });
      for (let k = 0; k < 7; k++) SE.ed.doc.items.push({ t: 'wire', id: 'lw' + k, pts: [[60 + 3 * k, 40], [60 + 3 * k, 44.5]] });
      SE.ed.changed('test');
    });
    const many = await page.getAttribute('#stFree', 'title');
    assert.match(many, /^8 wire ends stop next to a pin or a wire without joining it \((x -?\d+\.\d y -?\d+\.\d; ){5}x -?\d+\.\d y -?\d+\.\d mm; 2 more\): click/, many);
    await page.evaluate(() => { SE.ed.doc.items = SE.ed.doc.items.filter(i => !/^l[wb]/.test(i.id)); SE.ed.changed('test'); });
    // the ring grows with the zoom: half a grid step on screen, 2.5 to 6 px; the quiet one stays 3 px
    for (const [pct, want] of [[50, 2.5], [100, 2.5], [150, 0.5 * SE_G * 1.5 * PX100], [200, 5], [800, 6]]) {
      await page.evaluate(p => SE.ed.zoomTo(p), pct);
      const r = await page.evaluate(() => ['.loose:not(.open)', '.loose.open'].map(c => +document.querySelector('#overlay ' + c).getAttribute('r') * SE.ed.view.s));
      assert.ok(near(r[0], want, 0.05), `at ${pct} %: a ring of ${r[0]} px (${want})`);
      assert.ok(near(r[1], 3, 0.05), `at ${pct} %: the quiet ring ${r[1]} px`);
    }
    // the click: that wire selected and in view
    await page.evaluate(() => { SE.ed.select([]); SE.ed.zoomTo(1500); });
    await page.click('#stFree');
    assert.deepEqual(await page.evaluate(() => [...SE.ed.sel].sort()), ['w3'], 'the wire with the loose end');
    const cv = await canvasRect(page);
    const b = await onScreen(page, await page.evaluate(() => SE.ed.itemBoxMm(SE.model.byId(SE.ed.doc, 'w3'))));
    assert.ok(b[0] >= cv[0] && b[2] <= cv[2] && b[1] >= cv[1] && b[3] <= cv[3], 'in view');
    // joined: the count goes
    await page.evaluate(q => {
      const E = SE.ed;
      E.checkpoint();
      SE.model.byId(E.doc, 'w3').pts.push(q);
      E.changed('test'); E.select([]);
    }, q);
    assert.deepEqual(await st(), { hidden: true, text: '0 loose ends', ends: 0, open: 2, free: 0 });
    assert.match(await page.getAttribute('#stFree', 'title'), /^2 wire ends end in the open/, 'only what is open on purpose');
    // and back: exports have no marks (SVG and PNG), whatever is selected
    await page.evaluate(() => { SE.ed.undo(); SE.ed.select(['R', 'R2', 'w2']); });
    assert.deepEqual(await st(), { hidden: false, text: '1 loose end', ends: 1, open: 2, free: 1 });
    const svg = await page.evaluate(() => SE.exporter.svg(SE.ed.doc, { scope: 'drawing', embed: false }).svg);
    assert.doesNotMatch(svg, /class="[^"]*(loose|pinmark|pinhot|hhit)|data-id=|data-h=/, 'no editor marks in the SVG');
    const red = await page.evaluate(async () => {
      const { blob, W, H } = await SE.exporter.png(SE.ed.doc, { scope: 'drawing', margin: 2, background: 'white', dpi: 300 });
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'); g.drawImage(await createImageBitmap(blob), 0, 0);
      const px = g.getImageData(0, 0, W, H).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i] > 150 && px[i] - px[i + 1] > 60 && px[i] - px[i + 2] > 60) n++;
      return n;
    });
    assert.equal(red, 0, 'no red in the PNG');
    // the sheet's B6 bridges: their outside connections are open on purpose, nothing counted
    await page.evaluate(() => { const E = SE.ed; E.load(SE.model.newDoc(), ''); E.insertExample(E.exampleById('b6-inv-igbt')); E.select([]); });
    assert.deepEqual(await st(), { hidden: true, text: '0 loose ends', ends: 0, open: 5, free: 0 }, 'the B6 inverter');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a wire being drawn goes round another part\'s pin (a wire over it would join it); that pin is lit, so it is clear why', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    const r = await page.evaluate(() => {
      const E = SE.ed;
      // a third resistor, its top pin at (5, -6): on the way of a wire up out of R's top pin (0, 0) and right to (10, -6)
      E.doc.items.push({ t: 'part', id: 'R3', sym: SE.model.byId(E.doc, 'R').sym, x: 5, y: -2, r: 0, m: false, name: 'R_3' });
      E.changed('test'); E.fit();
      const top = SE.model.pinsOf(E.doc, SE.model.byId(E.doc, 'R3'))[1];
      E.wire = { pts: [[0, 0]] }; E.cursor = [10, -6];
      E.drawOverlay();
      const lit = [...document.querySelectorAll('#overlay .pinhot.blocked')].map(n => { const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
      const route = E.routeTo(E.wire, E.cursor);
      // nothing in the way (to (10, -8)): nothing lit
      E.cursor = [10, -8];
      E.drawOverlay();
      const none = document.querySelectorAll('#overlay .pinhot.blocked').length;
      E.wire = null; E.cursor = null; E.drawOverlay();
      return { top, lit, route, none };
    });
    assert.deepEqual(r.top, [5, -6]);
    assert.equal(r.lit.length, 1, 'the pin in the way is lit');
    const at = await screen(page, 5, -6);
    assert.ok(Math.hypot(r.lit[0][0] - at[0], r.lit[0][1] - at[1]) < 1.5, 'on the pin');
    assert.notDeepEqual(r.route, [[0, -6], [10, -6]], `the wire goes round it: ${JSON.stringify(r.route)}`);
    assert.equal(r.none, 0);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the status bar\'s hint is short and follows the selection, its tooltip says it in full; the position is in mm', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => { SE.ed.doc.items.push({ t: 'text', id: 'T1', x: 4, y: -3, text: 'x', italic: true }); SE.ed.changed('test'); SE.ed.select([]); });
    const hint = () => page.evaluate(() => { const n = document.getElementById('stHint'); return { text: n.textContent, title: n.title }; });
    let h = await hint();
    assert.match(h.text, /drag from a pin to wire/i, 'nothing selected: how to wire');
    assert.ok(h.title.length > h.text.length, 'the tooltip says more');
    await page.evaluate(() => SE.ed.select(['R2']));
    assert.match((await hint()).text, /R rotate/);
    await page.evaluate(() => SE.ed.select(['w']));
    assert.match((await hint()).text, /double-click to add a label/);
    await page.evaluate(() => SE.ed.select(['T1']));
    assert.equal((await hint()).text, 'F2 or double-click to edit · _ subscript, ^ superscript, \\alpha');
    await page.evaluate(() => SE.ed.select(['R', 'R2']));
    assert.match((await hint()).text, /^2 selected/);
    await page.evaluate(() => SE.ed.select([]));
    await page.keyboard.press('w');
    assert.match((await hint()).text, /click a pin or a wire to end/i);
    await page.keyboard.press('Escape');
    for (const k of ['a', 't', 'b']) { await page.keyboard.press(k); assert.ok((await hint()).text.length > 0 && (await hint()).text.length <= 70, `${k}: short`); await page.keyboard.press('Escape'); }
    // the position: mm only
    const cv = await canvasRect(page);
    await page.mouse.move((cv[0] + cv[2]) / 2, (cv[1] + cv[3]) / 2);
    assert.match(await page.textContent('#stPos'), /^x -?\d+\.\d\u2002y -?\d+\.\d mm$/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the status bar fits its width with a busy drawing (examples, locked parts, open wire ends, library news): nothing cut off; the main hints whole from 1280 px; less useful read-outs left out first', async () => {
  const { page, errors, close } = await open();
  try {
    const bar = () => page.evaluate(() => {
      const st = document.getElementById('status'), shown = n => !n.hidden && getComputedStyle(n).display !== 'none';
      const hn = document.getElementById('stHint'), lib = document.getElementById('libBtn');
      return {
        over: st.scrollWidth - st.clientWidth,
        cut: [...st.children].filter(n => n !== hn && shown(n) && n.scrollWidth > n.clientWidth + 0.5).map(n => n.id || n.className),
        hint: { whole: hn.scrollWidth <= hn.clientWidth, text: hn.textContent, title: hn.title },
        pos: shown(document.getElementById('stPos')), size: document.getElementById('stSize').innerText, lib: getComputedStyle(lib, '::after').content, libW: lib.getBoundingClientRect().width,
        dot: getComputedStyle(lib, '::before').width, free: document.getElementById('stFree').textContent,
      };
    });
    const setup = busy => page.evaluate(busy => {
      const E = SE.ed;
      E.load(SE.model.newDoc(), '');
      if (busy) {
        for (const id of ['npc', 'tnpc', 'b6-thyristor', 'dab', 'llc']) E.insertExample(E.exampleById(id));
        const ids = E.doc.items.filter(i => i.t === 'part').slice(0, 3).map(i => i.id);
        for (const it of E.doc.items) if (ids.includes(it.id)) it.locked = true;
        E.doc.items.push({ t: 'wire', id: 'L1', pts: [[300, 80], [310, 80]] }, { t: 'wire', id: 'L2', pts: [[303, 84], [303, 81]] }, { t: 'wire', id: 'L3', pts: [[307, 84], [307, 81]] });
        document.getElementById('libBtn').classList.add('new');
      } else E.insertExample(E.exampleById('buck'));
      E.changed('test'); E.select([]);
    }, busy);
    for (const w of [1024, 1280, 1440]) {
      await page.setViewportSize({ width: w, height: 800 });
      for (const busy of [false, true]) {
        await setup(busy);
        await settle(page);
        const cv = await canvasRect(page);
        await page.mouse.move((cv[0] + cv[2]) / 2, cv[1] + 40);
        for (const sel of ['none', 'part']) {
          await page.evaluate(sel => SE.ed.select(sel === 'none' ? [] : [SE.ed.doc.items.find(i => i.t === 'part' && !i.locked).id]), sel);
          const b = await bar();
          const tag = `${w} px, ${busy ? 'busy' : 'plain'}, ${sel} selected`;
          assert.ok(b.over <= 0, `${tag}: nothing beyond the bar (${b.over} px)`);
          assert.deepEqual(b.cut, [], `${tag}: no read-out cut off`);
          assert.ok(b.hint.title.length >= b.hint.text.length, `${tag}: the hint's tooltip has it all`);
          if (w >= 1280) assert.ok(b.hint.whole, `${tag}: the hint whole: ${b.hint.text}`);
          if (busy) {
            assert.match(b.size, /3 locked$/, `${tag}: what is locked stays`);
            assert.ok(b.libW > 0 && b.dot === '6px', `${tag}: the library's chip and its dot for news stay`);
            assert.match(b.free, /^\d+ loose ends$/);
          }
          if (w === 1440 || !busy) assert.match(b.size, /^Drawing \d/, `${tag}: the drawing's size`);
          if (w >= 1280) assert.ok(b.pos, `${tag}: the pointer's place`);
          if (w === 1280 && busy) assert.match(b.lib, /^"Symbols"/, `${tag}: the library's name only`);
        }
      }
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('labels leave room for indices: above a wide part, an arrow and a wire their indices clear the line; a part\'s label goes on a side no pin leaves from', async () => {
  const { page, errors, close } = await open();
  try {
    const r = await page.evaluate(async () => {
      const E = SE.ed, R = SE.render, M = SE.model, G = SE.G, lib = E.lib;
      const sym = re => lib.symbols.find(s => re.test(s.name));
      const doc = M.newDoc();
      for (const s of [sym(/^Resistor$/), sym(/^Inductor$/), sym(/^MOSFET normally off$/), sym(/^Thyristor$/)]) doc.symbols[s.id] = s;
      const font = R.fontOf(doc, {});
      // ink (mm) of markup drawn in mm, from pixels at 200 px/mm: [x0, y0, x1, y1]
      async function ink(markup, b) {
        const K = 200, w = b[2] - b[0], h = b[3] - b[1];
        const img = new Image();
        img.src = URL.createObjectURL(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${w * K}" height="${h * K}" viewBox="${b[0]} ${b[1]} ${w} ${h}">${markup}</svg>`], { type: 'image/svg+xml' }));
        await img.decode();
        const c = document.createElement('canvas'); c.width = w * K; c.height = h * K;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, c.width, c.height).data;
        let y0 = 1e9, y1 = -1, x0 = 1e9, x1 = -1;
        for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) if (px[(j * c.width + i) * 4 + 3] > 60) { y0 = Math.min(y0, j); y1 = Math.max(y1, j); x0 = Math.min(x0, i); x1 = Math.max(x1, i); }
        return [b[0] + x0 / K, b[1] + y0 / K, b[0] + (x1 + 1) / K, b[1] + (y1 + 1) / K];
      }
      const place = it => { const m = R.partLabels(doc, it, 'export').match(/<text x="([-\d.e]+)" y="([-\d.e]+)"[^>]*?text-anchor:(\w+)/); return { x: +m[1], y: +m[2], anchor: m[3] }; };
      const out = {};
      // a resistor turned a quarter (wide): its name and value above, the value's µ and the name's index clear it
      const res = { t: 'part', id: 'r', sym: sym(/^Resistor$/).id, x: 0, y: 0, r: 1, m: false, name: 'R_1', value: '10 \\mu H' };
      const ind = { t: 'part', id: 'l', sym: sym(/^Inductor$/).id, x: 0, y: 0, r: 1, m: false, name: 'L_1' };
      for (const [k, it] of [['resistor', res], ['inductor', ind]]) {
        const box = M.bounds(doc, it).map(v => v * G);
        const body = await ink(R.items(Object.assign({}, doc, { items: [Object.assign({}, it, { name: '', value: '' })] }), 'export'), [box[0] - 2, box[1] - 2, box[2] + 2, box[3] + 2]);
        const lbl = await ink(R.partLabels(doc, it, 'export'), [box[0] - 10, box[1] - 15, box[2] + 10, box[1]]);
        out[k] = { side: R.labelPlace(doc, it).side, gap: +(body[1] - lbl[3]).toFixed(3), anchor: place(it).anchor };
      }
      // placed from now on (lp 2): a MOSFET as drawn (pins top, bottom, left): right; turned a quarter (pins right,
      // left, top): below; a thyristor (its gate right): left
      const T = { t: 'part', id: 't', sym: sym(/^MOSFET normally off$/).id, x: 0, y: 0, r: 0, m: false, name: 'T_1', lp: 2 };
      out.mosfet = { side: R.labelPlace(doc, T).side, anchor: place(T).anchor };
      const T1 = Object.assign({}, T, { r: 1 });
      const tb = M.bounds(doc, T1).map(v => v * G), tp = place(T1);
      out.mosfetTurned = { side: R.labelPlace(doc, T1).side, anchor: tp.anchor, below: tp.y - font.size * 0.72 - tb[3] };
      const Th = { t: 'part', id: 'h', sym: sym(/^Thyristor$/).id, x: 0, y: 0, r: 0, m: false, name: 'Th_1', lp: 2 };
      out.thyristor = R.labelPlace(doc, Th).side;
      // a drawing made with 0.2.0 (no lp): its labels where 0.2.0 drew them, right of a tall part at mid-height, above
      // a wide one; one dragged (lo) stays where it was put
      const old = it => { const o = Object.assign({}, it); delete o.lp; return o; };
      out.old = { mosfetTurned: R.labelPlace(doc, old(T1)).side, thyristor: R.labelPlace(doc, old(Th)).side, resistor: R.labelPlace(doc, res).side };
      const T2 = Object.assign(old(T1), { name: 'T_2', lo: [0, -2] }), b2 = M.bounds(doc, T2), lh = font.size * 1.25;
      out.dragged = { at: place(T2), was: { x: (b2[2] + 0.5) * G, y: (b2[1] + b2[3]) / 2 * G - lh / 2 + font.size * 0.85 - 2 * G, anchor: 'start' } };
      // a horizontal arrow with nothing near: its label above, the index clear of the shaft
      const A = { t: 'arrow', id: 'a', a: [0, 0], b: [10, 0], label: 'i_L' };
      const lp = R.arrowLabelPlace(doc, A);
      const al = await ink(R.textBlock(doc, [{ t: 'i_L', italic: true }], lp.x, lp.y, lp.anchor, lp.font, '#000'), [-2, -8, 16, 0]);
      out.arrow = +(-SE.STYLE.stroke / 2 - al[3]).toFixed(3);
      return out;
    });
    for (const k of ['resistor', 'inductor']) {
      assert.equal(r[k].side, 'above', k);
      assert.equal(r[k].anchor, 'middle', k);
      assert.ok(r[k].gap >= 0.3, `${k}: ${r[k].gap} mm between the label's ink and the symbol's`);
    }
    assert.deepEqual(r.mosfet, { side: 'right', anchor: 'start' });
    assert.equal(r.mosfetTurned.side, 'below', 'a turned MOSFET: below, where no wire leaves');
    assert.equal(r.mosfetTurned.anchor, 'middle');
    assert.ok(r.mosfetTurned.below > 0.3, `its capitals ${r.mosfetTurned.below} mm under the symbol`);
    assert.equal(r.thyristor, 'left', 'a thyristor placed now: left, away from its gate');
    assert.deepEqual(r.old, { mosfetTurned: 'right', thyristor: 'right', resistor: 'above' }, 'a 0.2.0 drawing: the sides 0.2.0 drew');
    assert.equal(r.dragged.at.anchor, r.dragged.was.anchor);
    assert.ok(near(r.dragged.at.x, r.dragged.was.x, 1e-3) && near(r.dragged.at.y, r.dragged.was.y, 1e-3), `a 0.2.0 label dragged (lo) stays where it was: ${JSON.stringify(r.dragged)}`);
    assert.ok(r.arrow >= 0.3, `the arrow's index ${r.arrow} mm above its shaft`);
    // a label typed above a wire (double-click on it): its index clears the wire too
    await put(page, [{ t: 'wire', id: 'W1', pts: [[0, 10], [16, 10]] }], 'fit');
    const [x, y] = await screen(page, 8, 10);
    await page.mouse.dblclick(x, y);
    await page.keyboard.type('U_{DC}');
    await page.keyboard.press('Enter');
    const gap = await page.evaluate(() => {
      const t = SE.ed.doc.items.find(i => i.t === 'text'), G = SE.G, f = SE.render.fontOf(SE.ed.doc, t);
      return 10 * G - SE.STYLE.stroke / 2 - (t.y * G + 0.21 * f.size);
    });
    assert.ok(gap >= 0.3, `the wire label's index ${gap} mm above the wire`);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('sources get names (U for a voltage, I for a current, M for a motor); an example\'s parts stay unnamed, as 0.2.0 inserted them; parts placed now carry lp 2 (their label\'s side), copies too, older drawings not', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'box', id: 'frame', x: 0, y: 0, w: 70, h: 30 }], 'fit');
    const names = [];
    const kinds = [/^Voltage source$/, /^Current source$/, /^Motor$/, /^PV$/, /^Grid$/, /^Generator$/, /^Voltage source AC$/];
    for (let i = 0; i < kinds.length; i++) {
      const id = await symId(page, kinds[i]);
      await page.evaluate(id => SE.ed.setTool('place', { id, r: 0, m: false }), id);
      const [x, y] = await screen(page, 5 + 9 * i, 12);
      await page.mouse.move(x, y);
      await page.mouse.click(x, y);
      names.push(await page.evaluate(() => SE.ed.selected()[0].name));
    }
    assert.deepEqual(names, ['U_1', 'I_1', 'M_1', 'U_2', 'U_3', 'U_4', 'U_5']);
    assert.deepEqual(await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'part').map(i => i.lp)), [2, 2, 2, 2, 2, 2, 2], 'placed now: lp 2');
    // the buck converter: its parts as the sheet draws them, unnamed (no labels drawn over the circuit), lp 2
    const ex = () => page.evaluate(() => { const ids = SE.ed.insertExample(SE.ed.exampleById('buck')); return ids.map(i => SE.model.byId(SE.ed.doc, i)).filter(i => i.t === 'part').map(i => [i.name, i.lp]); });
    const parts = await ex();
    assert.equal(parts.length, 5);
    assert.deepEqual(parts.filter(p => p[0] !== '' || p[1] !== 2), [], 'unnamed, lp 2');
    assert.equal(await page.evaluate(() => SE.ed.selected().filter(i => i.t === 'part').every(i => !document.querySelector(`#drawing text[data-id="${i.id}"]`))), true, 'no labels drawn');
    // a copy keeps it
    await page.evaluate(() => { SE.ed.select([SE.ed.doc.items.find(i => i.name === 'U_1').id]); SE.ed.duplicate(); });
    assert.deepEqual(await page.evaluate(() => SE.ed.selected().map(i => [i.name, i.lp])), [['U_6', 2]], 'renumbered, lp kept');
    // a drawing of 0.2.0 opens as it was: no lp on its parts
    const opened = await page.evaluate(() => {
      const d = JSON.parse(JSON.stringify(SE.ed.docForSave()));
      for (const it of d.items) delete it.lp;
      SE.ed.load(d, 'old.schematic.json');
      return SE.ed.doc.items.filter(i => i.t === 'part').map(i => 'lp' in i);
    });
    assert.ok(opened.length > 5 && opened.every(x => !x), 'model.migrate adds no lp');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Export: the drawing cropped is the area at first, each area shows its size, the dpi number only for Other…, the last area chosen is kept', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'box', id: 'b', x: 0, y: 0, w: 30, h: 15 }, { t: 'box', id: 'c', x: 40, y: 0, w: 10, h: 10 }]);
    const dialog = async () => { await page.keyboard.press('Control+e'); await page.waitForSelector('#xInfo'); };
    const areas = () => page.$$eval('[data-area]', ns => ns.map(n => [n.dataset.area, n.textContent]));
    await dialog();
    assert.equal(await page.evaluate(() => document.querySelector('input[name="scope"]:checked').value), 'drawing', 'the drawing, cropped');
    let a = await areas();
    assert.deepEqual(a.map(x => x[0]), ['drawing', 'page'], 'no selection: no Selection');
    assert.match(a[0][1], /^Drawing, cropped \(\d+ × \d+ mm\)$/);
    assert.equal(a[1][1], 'Whole page (279 × 216 mm)');
    assert.equal(await page.textContent('#xCopy'), 'Copy to clipboard');
    const w0 = +a[0][1].match(/\((\d+) ×/)[1];
    await page.fill('#xMargin', '7');
    a = await areas();
    assert.equal(+a[0][1].match(/\((\d+) ×/)[1], w0 + 10, 'the size follows the margin');
    // PNG: the dpi's own number only for Other…
    await page.check('input[name="format"][value="png"]');
    assert.equal(await page.isVisible('#xDpiN'), false);
    await page.selectOption('#xDpi', 'custom');
    assert.equal(await page.isVisible('#xDpiN'), true);
    await page.fill('#xDpiN', '450');
    assert.match(await page.textContent('#xInfo'), /pixels/);
    await page.selectOption('#xDpi', '600');
    assert.equal(await page.isVisible('#xDpiN'), false);
    // the whole page chosen: kept for the next time
    await page.check('input[name="scope"][value="page"]');
    await page.keyboard.press('Escape');
    await page.evaluate(() => SE.ed.select(['c']));
    await dialog();
    assert.equal(await page.evaluate(() => document.querySelector('input[name="scope"]:checked').value), 'page', 'kept');
    a = await areas();
    assert.deepEqual(a.map(x => x[0]), ['drawing', 'selection', 'page']);
    assert.match(a[1][1], /^Selection \(\d+ × \d+ mm\)$/);
    // the three areas line up, one under another in the column of the fields (none under the row's label)
    for (const w of [1280, 1440]) {
      await page.setViewportSize({ width: w, height: 800 });
      const lay = await page.evaluate(() => {
        const row = document.querySelector('[data-area]').closest('.row'), lbl = row.querySelector(':scope > label').getBoundingClientRect();
        return { label: [lbl.left, lbl.right, lbl.top], opts: [...row.querySelectorAll('input[name="scope"]')].map(n => { const r = n.closest('label').getBoundingClientRect(); return [r.left, r.top, r.bottom]; }) };
      });
      assert.ok(lay.opts.every(o => near(o[0], lay.opts[0][0], 0.5) && o[0] > lay.label[1]), `${w} px: lined up right of the label: ${JSON.stringify(lay)}`);
      assert.ok(lay.opts.every((o, i) => !i || o[1] >= lay.opts[i - 1][2] - 0.5), `${w} px: one under another`);
      assert.ok(near(lay.opts[0][1], lay.label[2], 3), `${w} px: the first beside the label`);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
    // a choice kept by 0.2.0 (it kept the page whenever the dialog was open): the drawing, cropped
    await page.evaluate(() => localStorage.setItem('se:export', JSON.stringify({ format: 'svg', scope: 'page', bg: 'page', background: 'page', custom: '#ffffff', margin: 2, dpi: 300, embed: true })));
    await page.reload();
    await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
    await dialog();
    assert.equal(await page.evaluate(() => document.querySelector('input[name="scope"]:checked').value), 'drawing');
    await page.keyboard.press('Escape');
    // nothing drawn: the whole page, as is exported; the drawing cannot be chosen; the choice kept comes back once
    // there is a drawing
    await page.evaluate(() => SE.ed.load(SE.model.newDoc(), ''));
    await dialog();
    const empty = await page.evaluate(() => ({
      checked: document.querySelector('input[name="scope"]:checked').value,
      drawing: document.querySelector('input[name="scope"][value="drawing"]').disabled,
      text: document.querySelector('[data-area="drawing"]').textContent,
      margin: document.getElementById('xMarginRow').hidden, info: document.getElementById('xInfo').textContent,
    }));
    assert.deepEqual(empty, { checked: 'page', drawing: true, text: 'Drawing, cropped (nothing drawn)', margin: true, info: '279.4 × 215.9 mm' });
    await page.check('input[name="format"][value="png"]');      // a change of another choice keeps the area kept
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('se:export')).scope), 'drawing', 'the choice kept stays');
    await put(page, [{ t: 'box', id: 'b', x: 0, y: 0, w: 30, h: 15 }]);
    await dialog();
    assert.deepEqual(await page.evaluate(() => [document.querySelector('input[name="scope"]:checked').value, document.querySelector('input[name="scope"][value="drawing"]').disabled]), ['drawing', false], 'and comes back with a drawing');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
