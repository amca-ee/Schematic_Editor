// The editor's last fixes before 0.3.0: a paste or a duplicate comes into view; a wire between two points on one row
// or column is straight when nothing is in the way; a double-click inside a box edits its text; the palette keeps its
// keys; Enter places a symbol armed from the keys; F2 puts a wire's label clear of a junction; a selected box is
// marked outside its outline; Ctrl+F and F1 from a text field; the loose-end rings and count follow a drag as it goes.
// Real mouse and keys; Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, screen, centre, item, circuit } = require('./_page');

const open = browserFor(test);
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const canvasRect = page => page.evaluate(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
// An item's click area on screen, and whether all of it is in the drawing area
const inView = (page, id) => page.evaluate(i => {
  const r = document.querySelector(`#drawing [data-id="${i}"] .hit`).getBoundingClientRect(), c = document.getElementById('canvas').getBoundingClientRect();
  return r.left >= c.left && r.right <= c.right && r.top >= c.top && r.bottom <= c.bottom;
}, id);
const editBox = page => page.evaluate(() => {
  const n = document.querySelector('textarea.inplace');
  return n ? { value: n.value, label: n.getAttribute('aria-label'), focused: document.activeElement === n } : null;
});
const symId = (page, re) => page.evaluate(s => SE.ed.lib.symbols.find(x => new RegExp(s).test(x.name)).id, re.source);

test('a paste or a duplicate out of view comes into view (Ctrl+V into a new drawing at 200 %); Paste here stays where the menu was; an example inserted beside what is drawn too', async () => {
  const { page, errors, close } = await open();
  try {
    const sym = await symId(page, /^Resistor/);
    // a resistor on the right of a Letter page (about 212 mm across), copied
    await page.evaluate(sym => {
      const E = SE.ed;
      E.useSymbol(sym);
      E.doc.items.push({ t: 'part', id: 'R', sym, x: 160, y: 60, r: 0, m: false, name: 'R_1' });
      E.changed('test'); E.fit('page'); E.select(['R']);
    }, sym);
    await page.focus('#canvas');
    await page.keyboard.press('Control+c');
    // a new drawing: 200 % on the page's top left corner, far from where the copy was
    await page.evaluate(() => SE.ed.load(SE.model.newDoc(), ''));
    await settle(page);
    assert.equal(await page.textContent('#stZoom'), '200 %');
    await page.focus('#canvas');
    await page.keyboard.press('Control+v');
    const pasted = await page.evaluate(() => [...SE.ed.sel][0]);
    assert.ok(pasted, 'pasted and selected');
    assert.deepEqual(await page.evaluate(i => { const it = SE.model.byId(SE.ed.doc, i); return [it.x, it.y]; }, pasted), [162, 62], 'where a paste goes');
    assert.equal(await inView(page, pasted), true, 'the paste is in view');
    assert.equal(await page.textContent('#stZoom'), '200 %', 'it fits: the view pans, the zoom stays');
    // the view away from it: a duplicate comes into view
    await page.evaluate(() => { SE.ed.view.x -= 400; SE.ed.setView(); });
    assert.equal(await inView(page, pasted), false);
    await page.keyboard.press('Control+d');
    const dup = await page.evaluate(() => [...SE.ed.sel][0]);
    assert.notEqual(dup, pasted);
    assert.equal(await inView(page, dup), true, 'the duplicate is in view');
    // Paste here (the right-click menu on the empty drawing): the paste where the menu was, the view as it was
    const cv = await canvasRect(page);
    const at = [cv[0] + 200, cv[1] + 150];
    await page.mouse.click(at[0], at[1], { button: 'right' });
    const view = await page.evaluate(() => Object.assign({}, SE.ed.view));
    await page.click('#menu [data-m="pasteHere"]');
    const here = await page.evaluate(() => [...SE.ed.sel][0]);
    assert.ok(here && here !== dup, 'pasted');
    assert.deepEqual(await page.evaluate(() => Object.assign({}, SE.ed.view)), view, 'the view stays');
    const c = await centre(page, here);
    assert.ok(Math.hypot(c[0] - at[0], c[1] - at[1]) < 20, `where the menu was: ${c} vs ${at}`);
    // an example inserted beside a drawing that is out of view comes into view
    await page.evaluate(() => { SE.ed.view.x -= 400; SE.ed.view.y -= 300; SE.ed.setView(); });
    const ids = await page.evaluate(() => SE.ed.insertExample(SE.ed.exampleById('buck')));
    const part = await page.evaluate(ids => ids.find(i => SE.model.byId(SE.ed.doc, i).t === 'part'), ids);
    assert.equal(await inView(page, part), true, 'the example is in view');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a wire drawn between two points on one row or column is straight when nothing is in the way (a flat inductor to an upright capacitor); over a pin or through a body it still goes round', async () => {
  const { page, errors, close } = await open();
  try {
    // the parts as the palette places them, then W and real clicks (inductor's pins (16,10) (24,10), the capacitor's
    // top pin (30,10), the resistor's (38,10))
    await page.evaluate(() => { for (const d of document.querySelectorAll('#groups details')) d.open = true; });
    const click = async (gx, gy) => { const [x, y] = await screen(page, gx, gy); await page.mouse.move(x, y, { steps: 2 }); await page.mouse.click(x, y); };
    await page.click('#groups .tile[data-sym="g6472"]'); await page.keyboard.press('r'); await click(20, 10);
    await page.click('#groups .tile[data-sym="g8210"]'); await click(30, 14);
    await page.click('#groups .tile[data-sym="use3315"]'); await click(38, 14);
    const pins = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'part').map(p => SE.model.pinsOf(SE.ed.doc, p)));
    assert.deepEqual(pins, [[[16, 10], [24, 10]], [[30, 10], [30, 18]], [[38, 18], [38, 10]]]);
    await page.keyboard.press('w');
    await click(24, 10); await click(30, 10);
    await click(30, 10); await click(38, 10);
    await page.keyboard.press('Escape');
    const wires = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'wire').map(w => w.pts));
    assert.deepEqual(wires, [[[24, 10], [30, 10]], [[30, 10], [38, 10]]], 'straight, no notch: ' + JSON.stringify(wires));
    // dragged out of a pin: the same
    await page.evaluate(() => { SE.ed.doc.items = SE.ed.doc.items.filter(i => i.t !== 'wire'); SE.ed.changed('test'); SE.ed.setTool('select'); });
    const a = await screen(page, 24, 10), b = await screen(page, 30, 10);
    await page.mouse.move(a[0], a[1]); await page.mouse.down();
    await page.mouse.move(b[0], b[1], { steps: 6 }); await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'wire').map(w => w.pts)), [[[24, 10], [30, 10]]], 'dragged from the pin');
    // a straight leg over another pin (a short) or through a body is not taken
    const r = await page.evaluate(() => {
      const E = SE.ed;
      return { overPin: E.routeTo({ pts: [[24, 10]] }, [12, 10]), body: E.routeTo({ pts: [[30, 10]] }, [30, 22]), across: E.routeTo({ pts: [[24, 10]] }, [16, 10]) };
    });
    // nor one from the inductor's pin to its other pin, along the coil's base on its box's edge: the short goes round,
    // in sight
    assert.ok(r.across.length > 1 && r.across.every(p => p[1] !== 10 || p[0] <= 16 || p[0] >= 24), 'not over the coil: ' + JSON.stringify(r.across));
    assert.notDeepEqual(r.overPin, [[12, 10]], 'not over the inductor\'s other pin');
    assert.notDeepEqual(r.body, [[30, 22]], 'not through the capacitor');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a double-click inside a box (where its text goes) edits its text; on a part inside it the part\'s name; a band inside it still selects', async () => {
  const { page, errors, close } = await open();
  try {
    const sym = await symId(page, /^Resistor/);
    await page.evaluate(sym => {
      const E = SE.ed;
      E.useSymbol(sym);
      E.doc.items.push({ t: 'box', id: 'B', x: 10, y: 30, w: 30, h: 16, stroke: '@line', fill: 'none' });
      E.doc.items.push({ t: 'part', id: 'R', sym, x: 32, y: 38, r: 1, m: false, name: 'R_1' });
      E.doc.page.size = 'fit';
      E.changed('test'); E.select([]); E.fit();
    }, sym);
    // inside, away from the part: the box's text
    let [x, y] = await screen(page, 18, 38);
    await page.mouse.dblclick(x, y);
    let box = await editBox(page);
    assert.ok(box && box.focused, 'an edit box opens');
    assert.equal(box.label, 'Text');
    await page.keyboard.type('Gate driver');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'B')).text, 'Gate driver', 'typed into the box, not taken as keys');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'select', 'no tool changed by the letters');
    assert.deepEqual(await page.evaluate(() => [...SE.ed.sel]), ['B']);
    // the part inside it: its name
    const c = await centre(page, 'R');
    await page.mouse.dblclick(c[0], c[1]);
    box = await editBox(page);
    assert.equal(box && box.value, 'R_1', 'the part\'s name');
    await page.keyboard.press('Escape');
    // a band drawn inside the box round the part selects the part
    await page.evaluate(() => SE.ed.select([]));
    const p = await screen(page, 27.5, 32), q = await screen(page, 37, 44);     // (the part is from 28 to 36)
    await page.mouse.move(p[0], p[1]); await page.mouse.down();
    await page.mouse.move(q[0], q[1], { steps: 5 }); await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => [...SE.ed.sel]), ['R'], 'the band selects what it holds');
    // outside every box: nothing
    [x, y] = await screen(page, 50, 38);
    await page.mouse.dblclick(x, y);
    assert.equal(await editBox(page), null);
    // a locked box: nothing
    await page.evaluate(() => { SE.model.byId(SE.ed.doc, 'B').locked = true; SE.ed.changed('test'); SE.ed.select([]); });
    [x, y] = await screen(page, 18, 38);
    await page.mouse.dblclick(x, y);
    assert.equal(await editBox(page), null, 'a locked box is not edited');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the palette keeps its keys: Space opens a group\'s heading, the arrows, R, H, V and Delete there leave the drawing alone, Esc gives the keys to the drawing', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => SE.ed.select(['R2']));
    const before = await item(page, 'R2');
    const head = '#groups details[data-g="Magnetics"] > summary';
    const isOpen = () => page.evaluate(h => document.querySelector(h).parentNode.open, head);
    // reached by the keys: a key pressed, then the focus moved there (as Tab moves it)
    const keyFocus = async sel => { await page.keyboard.press('Shift'); await page.focus(sel); };
    await keyFocus(head);
    assert.equal(await isOpen(), false);
    await page.keyboard.press(' ');
    assert.equal(await isOpen(), true, 'Space opens the group');
    await page.keyboard.press(' ');
    assert.equal(await isOpen(), false, 'and closes it');
    for (const k of ['ArrowDown', 'ArrowRight', 'r', 'h', 'v', 'Delete', 'Backspace', 'Control+r', 'Control+d', 'w', 'F2']) {
      await keyFocus(head);
      await page.keyboard.press(k);
      assert.deepEqual(await item(page, 'R2'), before, `${k} on a group's heading leaves the part as it was`);
      assert.equal(await page.evaluate(() => SE.ed.doc.items.length), 3, `${k}: nothing added or deleted`);
      assert.equal(await page.evaluate(() => SE.ed.tool), 'select', `${k}: the tool stays`);
      assert.equal(await editBox(page), null, `${k}: no edit box`);
    }
    // on a tile too (its arrows go along the tiles)
    await page.evaluate(() => { document.querySelector('#groups details[data-g="Passive"]').open = true; });
    const tile = '#groups details[data-g="Passive"] .tile[tabindex="0"]';
    for (const k of ['r', 'Delete', 'h']) {
      await keyFocus(tile);
      await page.keyboard.press(k);
      assert.deepEqual(await item(page, 'R2'), before, `${k} on a tile leaves the part as it was`);
    }
    // the window's commands still work: undo (a change made before), help
    await page.evaluate(() => { SE.ed.checkpoint(); SE.model.byId(SE.ed.doc, 'R').name = 'R_9'; SE.ed.changed('test'); SE.ed.select(['R2']); });
    await keyFocus(head);
    await page.keyboard.press('Control+z');
    assert.equal((await item(page, 'R')).name, 'R', 'Ctrl+Z undoes');
    await page.keyboard.press('F1');
    assert.ok(await page.evaluate(() => !!document.querySelector('dialog[open]')), 'F1: Help');
    await page.keyboard.press('Escape');
    // Esc: the keys back to the drawing, the selection kept
    // Ctrl+A: everything in the drawing, not Edge's select-all of the window's text
    await keyFocus(head);
    await page.keyboard.press('Control+a');
    assert.equal(await page.evaluate(() => SE.ed.sel.size), 3, 'Ctrl+A selects the drawing');
    assert.equal(await page.evaluate(() => String(getSelection())), '', 'no text selected');
    await page.evaluate(() => SE.ed.select(['R2']));
    await keyFocus(head);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'canvas');
    assert.deepEqual(await page.evaluate(() => [...SE.ed.sel]), ['R2'], 'still selected');
    await page.keyboard.press('ArrowRight');
    assert.equal((await item(page, 'R2')).x, before.x + 1, 'from the drawing the arrows move it');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a heading the pointer clicked leaves the keys to the drawing (Space pans, it does not close the group); a symbol dragged in from a tile takes the keys at once (R turns it, Delete deletes it)', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    // a click on a heading opens its group; then Space held and a drag pan the view, the group stays open
    const head = '#groups details[data-g="Magnetics"] > summary';
    const isOpen = () => page.evaluate(h => document.querySelector(h).parentNode.open, head);
    assert.equal(await isOpen(), false);
    await page.click(head);
    assert.equal(await isOpen(), true, 'the click opened it');
    const v0 = await page.evaluate(() => ({ x: SE.ed.view.x, y: SE.ed.view.y }));
    const [cx, cy] = await page.evaluate(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await page.mouse.move(cx, cy);
    await page.keyboard.down(' ');
    await page.mouse.down();
    await page.mouse.move(cx + 80, cy + 40, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up(' ');
    const v1 = await page.evaluate(() => ({ x: SE.ed.view.x, y: SE.ed.view.y }));
    assert.ok(v1.x < v0.x && v1.y < v0.y, `Space and a drag pan the view: ${JSON.stringify([v0, v1])}`);
    assert.equal(await isOpen(), true, 'Space did not close the group');
    // reached by the keys first (Tab), then clicked: the pointer's, as well (no focus change: R turns the selection)
    await page.evaluate(() => SE.ed.select(['R2']));
    await page.keyboard.press('Shift');
    await page.focus(head);
    await page.click(head);
    const r0 = (await item(page, 'R2')).r;
    await page.keyboard.press('r');
    assert.equal((await item(page, 'R2')).r, (r0 + 1) % 4, 'R turns the selected part');
    // a resistor dragged in from its tile: selected, and the keys act on it
    await page.evaluate(() => { document.querySelector('#groups details[data-g="Passive"]').open = true; });
    const n0 = await page.evaluate(() => SE.ed.doc.items.length);
    const box = await page.evaluate(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return { width: r.width, height: r.height }; });
    await page.dragAndDrop('#groups details[data-g="Passive"] .tile[data-sym]', '#canvas', { targetPosition: { x: box.width / 2, y: box.height / 2 } });
    const placed = await page.evaluate(() => { const s = SE.ed.selected(); return s.length === 1 ? { id: s[0].id, r: s[0].r } : null; });
    assert.ok(placed && placed.r === 0, 'dropped and selected');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), n0 + 1);
    await page.keyboard.press('r');
    assert.equal((await item(page, placed.id)).r, 1, 'R turns what was dropped');
    await page.keyboard.press('Delete');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), n0, 'Delete deletes it');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Enter places a symbol armed from the keys in the middle of the view, on the grid, selected: the arrows then move it; a logo too', async () => {
  const { page, errors, close } = await open();
  try {
    await page.focus('#search');
    await page.keyboard.type('resistor');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'place');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'canvas');
    const exact = await page.evaluate(() => {
      const r = document.getElementById('canvas').getBoundingClientRect(), v = SE.ed.view;
      return [(v.x + r.width / 2 / v.s) / SE.G, (v.y + r.height / 2 / v.s) / SE.G];
    });
    const mid = exact.map(Math.round);
    await page.keyboard.press('Enter');
    const parts = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'part').map(p => ({ id: p.id, x: p.x, y: p.y, name: p.name })));
    assert.equal(parts.length, 1, 'placed');
    assert.deepEqual([parts[0].x, parts[0].y], mid, 'in the middle of the view, on the grid');
    assert.equal(parts[0].name, 'R_1');
    assert.deepEqual(await page.evaluate(() => [...SE.ed.sel]), [parts[0].id], 'selected');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'select');
    await page.keyboard.press('ArrowRight');
    assert.equal((await item(page, parts[0].id)).x, mid[0] + 1, 'the arrows move it');
    // a logo armed from its tile by the keys (the search emptied: all the groups)
    await page.fill('#search', '');
    await page.evaluate(() => { document.querySelector('#groups details[data-g="Amca logos"]').open = true; });
    await page.focus('#groups .tiles.logos .tile[tabindex="0"]');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'place');
    assert.match(await page.getAttribute('#stHint', 'title'), /Enter: in the middle of the view/, 'the hint says so');
    await page.keyboard.press('Enter');
    const logo = await page.evaluate(() => { const it = SE.ed.doc.items.find(i => i.t === 'image'); return it && { id: it.id, c: [it.x + it.w / 2, it.y + it.h / 2] }; });
    assert.ok(logo, 'the logo placed');
    assert.ok(Math.hypot(logo.c[0] - exact[0], logo.c[1] - exact[1]) < 0.2, `by its middle: ${logo.c} vs ${exact}`);
    assert.deepEqual(await page.evaluate(() => [...SE.ed.sel]), [logo.id]);
    // a click still places where it is clicked
    await page.focus('#search');
    await page.fill('#search', 'resistor');
    await page.keyboard.press('Enter');
    const at = await screen(page, mid[0] - 6, mid[1] - 4);
    await page.mouse.move(at[0], at[1]); await page.mouse.click(at[0], at[1]);
    assert.deepEqual(await page.evaluate(() => { const p = SE.ed.selected()[0]; return [p.x, p.y]; }), [mid[0] - 6, mid[1] - 4]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('F2 on a wire puts its label in the middle of the longest stretch clear of junctions (the buck\'s bottom wire: not over the diode\'s wire)', async () => {
  const { page, errors, close } = await open();
  try {
    const w = await page.evaluate(() => {
      const E = SE.ed, M = SE.model;
      E.insertExample(E.exampleById('buck'));
      const js = M.junctions(E.doc).map(j => j.p);
      // the wire whose longest segment has a junction at its middle
      for (const w of E.doc.items.filter(i => i.t === 'wire')) {
        let m = null, len = -1;
        for (let i = 1; i < w.pts.length; i++) {
          const a = w.pts[i - 1], b = w.pts[i], l = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
          if (l > len) { len = l; m = [a, b]; }
        }
        const mid = [(m[0][0] + m[1][0]) / 2, (m[0][1] + m[1][1]) / 2];
        const j = js.find(p => M.onSegment(p, m[0], m[1]) && Math.hypot(p[0] - mid[0], p[1] - mid[1]) <= 1);
        if (j && m[0][1] === m[1][1]) { E.select([w.id]); return { id: w.id, seg: m, j }; }
      }
      return null;
    });
    assert.ok(w, 'the buck has a wire with a T in the middle of its longest segment');
    await page.focus('#canvas');
    await page.keyboard.press('F2');
    await page.keyboard.type('i_L');
    await page.keyboard.press('Enter');
    const t = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'text').pop());
    const xs = [w.seg[0][0], w.seg[1][0]].sort((a, b) => a - b), jx = w.j[0];
    const want = jx - xs[0] >= xs[1] - jx ? (xs[0] + jx) / 2 : (jx + xs[1]) / 2;
    assert.equal(t.text, 'i_L');
    assert.ok(near(t.x, want, 0.25), `in the middle of the longer stretch: x ${t.x}, want ${want} (junction at ${jx})`);
    assert.ok(Math.abs(t.x - jx) > 3, 'clear of the junction');
    assert.ok(t.y < w.seg[0][1], 'above the wire');
    // a wire crossed at its middle by another (no junction): the label clear of the crossing too
    await page.evaluate(() => {
      const E = SE.ed;
      E.load(SE.model.newDoc(), '');
      E.doc.items.push({ t: 'wire', id: 'a', pts: [[0, 10], [20, 10]] }, { t: 'wire', id: 'b', pts: [[10, 2], [10, 18]] });
      E.changed('test'); E.select(['a']); E.fit();
    });
    await page.focus('#canvas');
    await page.keyboard.press('F2');
    await page.keyboard.type('i_L');
    await page.keyboard.press('Enter');
    const t2 = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'text').pop());
    assert.ok(t2 && t2.text === 'i_L' && Math.abs(t2.x - 10) >= 4, `clear of the crossing wire: x ${t2 && t2.x}`);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a selected box is marked outside its outline at any zoom: the selection\'s dashes 2 px out of its line, also among others', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => {
      const E = SE.ed;
      E.doc.items.push({ t: 'box', id: 'B', x: -4, y: -8, w: 20, h: 18, stroke: '@line', fill: 'none', sw: 0.5 });
      E.changed('test'); E.select(E.doc.items.map(i => i.id));
    });
    for (const pct of [100, 400, 1200]) {
      await page.evaluate(p => SE.ed.zoomTo(p), pct);
      const r = await page.evaluate(() => {
        const E = SE.ed, px = 1 / E.view.s, b = E.itemBoxMm(SE.model.byId(E.doc, 'B'));
        // the dashed outline round the box: the one whose middle is the box's
        const rs = [...document.querySelectorAll('#overlay .selbox')].map(n => ['x', 'y', 'width', 'height'].map(k => +n.getAttribute(k)));
        const s = rs.find(q => Math.abs(q[0] + q[2] / 2 - (b[0] + b[2]) / 2) < 1e-3 && Math.abs(q[1] + q[3] / 2 - (b[1] + b[3]) / 2) < 1e-3);
        return { px, gap: s && (b[0] - s[0]) / px, n: rs.length };
      });
      assert.equal(r.n, 3, 'a dashed outline for each part and the box');
      // the outline's inner edge (half its 1 px line in) 1.5 px out of the box's line (0.25 mm out of its box)
      assert.ok(r.gap != null && near(r.gap, 0.25 / r.px + 2, 0.01), `at ${pct} %: ${r.gap} px out of the box (${0.25 / r.px + 2})`);
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Ctrl+F and F1 from a text field (a property, a select, the search, the edit box on the drawing): the symbol search and Help, never Edge\'s', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => {
      SE.ed.select(['R2']);
      // what the window's keys came to after the editor (registered last: runs last)
      window.addEventListener('keydown', ev => { window.lastKey = { key: ev.key, prevented: ev.defaultPrevented }; });
    });
    const last = () => page.evaluate(() => window.lastKey);
    // the Name field: Ctrl+F goes to the search, its text selected; what was typed is kept
    await page.fill('#search', 'mosfet');
    await page.focus('#props [data-k="name"]');
    await page.keyboard.press('End');
    await page.keyboard.type('x');
    await page.keyboard.press('Control+f');
    assert.deepEqual(await last(), { key: 'f', prevented: true }, 'not Edge\'s find bar');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search');
    assert.equal(await page.evaluate(() => { const n = document.getElementById('search'); return n.value.slice(n.selectionStart, n.selectionEnd); }), 'mosfet', 'its text selected');
    assert.equal((await item(page, 'R2')).name, 'R_2x', 'the name typed is kept');
    // in the search itself: its text selected
    await page.keyboard.press('End');
    await page.keyboard.press('Control+f');
    assert.equal(await page.evaluate(() => { const n = document.getElementById('search'); return n.value.slice(n.selectionStart, n.selectionEnd); }), 'mosfet');
    // F1 from the search and from a property: Help
    await page.keyboard.press('F1');
    assert.deepEqual(await last(), { key: 'F1', prevented: true }, 'not Edge\'s help');
    assert.match(await page.evaluate(() => (document.querySelector('dialog[open]') || {}).textContent || ''), /Keys and tips/);
    await page.keyboard.press('Escape');
    await page.focus('#props [data-k="name"]');
    await page.keyboard.press('F1');
    await page.waitForSelector('dialog[open]');              // (once the browser has said that the one before is closed)
    assert.match(await page.evaluate(() => (document.querySelector('dialog[open]') || {}).textContent || ''), /Keys and tips/, 'from the Name field');
    await page.keyboard.press('Escape');
    // a select of the panel
    await page.evaluate(() => SE.ed.select([]));
    const sel = '#props select';
    await page.waitForSelector(sel);
    await page.focus(sel);
    await page.keyboard.press('Control+f');
    assert.deepEqual(await last(), { key: 'f', prevented: true });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search', 'from a select');
    // the edit box on the drawing: it closes with what was typed
    await page.evaluate(() => SE.ed.select(['R2']));
    await page.focus('#canvas');
    await page.keyboard.press('F2');
    await page.keyboard.press('End');
    await page.keyboard.type('y');
    await page.keyboard.press('Control+f');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search');
    assert.equal(await editBox(page), null, 'the edit box closed');
    assert.equal((await item(page, 'R2')).name, 'R_2xy', 'with what was typed');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the loose-end rings and the count follow a drag as it goes (a pin moved away from a wire\'s end: both clear at once, together); undo and Escape bring them back', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    // a wire that stops one step short of R2's free pin: one loose end, ringed and counted
    const q = await page.evaluate(() => SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R2'))[1]);
    await page.evaluate(q => {
      SE.ed.doc.items.push({ t: 'wire', id: 'w3', pts: [[q[0] - 1, q[1] - 4], [q[0] - 1, q[1]]] });
      SE.ed.changed('test'); SE.ed.select([]); SE.ed.fit();
    }, q);
    const st = () => page.evaluate(() => ({ text: document.getElementById('stFree').textContent, hidden: document.getElementById('stFree').hidden, rings: document.querySelectorAll('#overlay .loose:not(.free):not(.open)').length }));
    // R2 dragged away from the wire's end
    const c = await centre(page, 'R2');
    await page.mouse.move(c[0], c[1]);
    await page.mouse.down();
    const before = await st();
    assert.deepEqual(before, { text: '1 loose end', hidden: false, rings: 1 }, 'pressed: the ring is there');
    for (let k = 1; k <= 6; k++) await page.mouse.move(c[0] + 12 * k, c[1] + 6 * k);
    // still pressed: the ring and the count have gone together
    assert.deepEqual(await st(), { text: '0 loose ends', hidden: true, rings: 0 }, 'during the drag, the ring and the count agree');
    assert.ok((await item(page, 'R2')).x > 10, 'R2 moved');
    await page.mouse.up();
    const after = await st();
    assert.deepEqual([after.text, after.hidden, after.rings], ['0 loose ends', true, 0], 'R2 is away from the wire\'s end: nothing next to a pin');
    // undo: worked out again, the ring back
    await page.keyboard.press('Control+z');
    assert.deepEqual(await st().then(s => [s.text, s.hidden, s.rings]), ['1 loose end', false, 1]);
    // Escape during a drag: as it was, the ring back
    const c2 = await centre(page, 'R2');
    await page.mouse.move(c2[0], c2[1]);
    await page.mouse.down();
    for (let k = 1; k <= 6; k++) await page.mouse.move(c2[0] + 12 * k, c2[1] + 6 * k);
    assert.deepEqual(await st().then(s => [s.hidden, s.rings]), [true, 0]);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.deepEqual(await st().then(s => [s.text, s.hidden, s.rings]), ['1 loose end', false, 1], 'cancelled: the ring back');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
