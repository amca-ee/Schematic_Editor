// Groups: Ctrl+G makes one of what is selected, a click takes all of it, another click the thing in it that was
// clicked, Esc goes back out; it moves, turns, copies, locks and deletes as one; Ctrl+Shift+G takes it apart.
// Real mouse and keys; Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, screen, centre, item, circuit } = require('./_page');

const open = browserFor(test);
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const sel = page => page.evaluate(() => [...SE.ed.sel].sort().join(' '));
const wait = page => page.waitForTimeout(550);                // two clicks further apart than a double-click's
const frames = page => page.evaluate(() => [...document.querySelectorAll('#overlay .groupbox')].map(n => n.classList.contains('around') ? 'around' : 'whole').join(' '));
const boxes = page => page.evaluate(() => document.querySelectorAll('#overlay .selbox').length);
// R (0,4), R2 (10,4), the wire w between them, and a third resistor R3 at (20,4), nothing selected
async function three(page) {
  const { sym } = await circuit(page);
  await page.evaluate(sym => {
    const E = SE.ed;
    E.doc.items.push({ t: 'part', id: 'R3', sym, x: 20, y: 4, r: 0, m: false, name: 'R_3' });
    E.changed('test'); E.fit(); E.select([]);
  }, sym);
  await page.focus('#canvas');
}
const group = async (page, ids) => { await page.evaluate(i => SE.ed.select(i), ids); await page.keyboard.press('Control+g'); await page.evaluate(() => SE.ed.select([])); };

test('Ctrl+G groups: a click takes the group, a drag moves all of it, a second click takes one thing in it, Esc goes back', async () => {
  const { page, errors, close } = await open();
  try {
    await three(page);
    await page.mouse.click(...await centre(page, 'R'));
    await page.keyboard.down('Shift');
    await page.mouse.click(...await centre(page, 'R2'));
    await page.keyboard.up('Shift');
    assert.equal(await sel(page), 'R R2');
    assert.equal(await boxes(page), 2);
    await page.keyboard.press('Control+g');
    assert.match(await page.textContent('.toast'), /Grouped 2 items/, 'and it says how to go on');
    assert.equal(await sel(page), 'R R2');
    assert.equal(await frames(page), 'whole');
    assert.equal(await boxes(page), 0, 'one frame, not one round each');
    // elsewhere: nothing selected; a click on one takes both
    await page.keyboard.press('Escape');
    assert.equal(await sel(page), '');
    await wait(page);
    await page.mouse.click(...await centre(page, 'R'));
    assert.equal(await sel(page), 'R R2');
    // a drag on the group that is selected moves it, wires and all
    await wait(page);
    const a = await centre(page, 'R'), s0 = await screen(page, 0, 0), s1 = await screen(page, 0, 3);
    await page.mouse.move(...a); await page.mouse.down();
    await page.mouse.move(a[0], a[1] + (s1[1] - s0[1]) / 2); await page.mouse.move(a[0], a[1] + s1[1] - s0[1]);
    await page.mouse.up();
    assert.deepEqual([(await item(page, 'R')).y, (await item(page, 'R2')).y, (await item(page, 'R3')).y], [7, 7, 4]);
    assert.equal(await sel(page), 'R R2', 'a drag is no click: all of it stays selected');
    // a click on it again: that part alone, the group shown round it, its own handles
    await wait(page);
    await page.mouse.click(...await centre(page, 'R'));
    assert.equal(await sel(page), 'R');
    assert.equal(await frames(page), 'around');
    assert.equal(await page.locator('#overlay [data-h^="ps:R:"]').count(), 4);
    // the other one in the group is then one click away, and moves alone
    await wait(page);
    await page.mouse.click(...await centre(page, 'R2'));
    assert.equal(await sel(page), 'R2');
    await page.keyboard.press('ArrowDown');
    assert.deepEqual([(await item(page, 'R')).y, (await item(page, 'R2')).y], [7, 8]);
    await page.keyboard.press('Escape');
    assert.equal(await sel(page), 'R R2', 'Esc: the group');
    await page.keyboard.press('Escape');
    assert.equal(await sel(page), '', 'and out of it');
    await wait(page);
    await page.mouse.click(...await centre(page, 'R3'));
    assert.equal(await sel(page), 'R3', 'what is not in it is as before');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Shift+click, a band, a right click and Ctrl+A take whole groups; a double-click edits the label in it', async () => {
  const { page, errors, close } = await open();
  try {
    await three(page);
    await group(page, ['R', 'R2', 'w']);
    await page.mouse.click(...await centre(page, 'R3'));
    await page.keyboard.down('Shift');
    await page.mouse.click(...await centre(page, 'R'));
    assert.equal(await sel(page), 'R R2 R3 w');
    await wait(page);
    await page.mouse.click(...await centre(page, 'R2'));
    await page.keyboard.up('Shift');
    assert.equal(await sel(page), 'R3', 'Shift+click again lets go of all of it');
    // a band round R alone takes nothing of the group, one round all of it takes it
    const band = async (a, b) => {
      const p = await screen(page, ...a), q = await screen(page, ...b);
      await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2); await page.mouse.move(...q); await page.mouse.up();
    };
    await band([-4, -3], [5, 11]);
    assert.equal(await sel(page), '');
    await band([-4, -3], [15, 11]);
    assert.equal(await sel(page), 'R R2 w');
    await page.keyboard.press('Escape');
    await page.mouse.click(...await centre(page, 'R'), { button: 'right' });
    assert.equal(await sel(page), 'R R2 w');
    const entries = await page.evaluate(() => [...document.querySelectorAll('#menu button')].map(b => b.dataset.m));
    assert.ok(entries.includes('ungroup') && !entries.includes('group'), entries.join(' '));
    await page.click('#menu [data-m="ungroup"]');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.some(i => 'grp' in i)), false);
    await page.keyboard.press('Control+z');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.filter(i => i.grp).length), 3, 'one undo step');
    await page.keyboard.press('Escape');
    // double-click: the name of the part in the group, in the edit box
    await wait(page);
    await page.mouse.dblclick(...await centre(page, 'R'));
    assert.equal(await page.inputValue('textarea.inplace'), 'R');
    await page.keyboard.type('R_9');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'R')).name, 'R_9');
    assert.equal(await sel(page), 'R');
    await page.keyboard.press('Control+a');
    assert.equal(await sel(page), 'R R2 R3 w');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a group turns, copies, pastes, locks and deletes as one; the copy is a group of its own', async () => {
  const { page, errors, close } = await open();
  try {
    await three(page);
    await group(page, ['R', 'R2', 'w']);
    await page.mouse.click(...await centre(page, 'R'));
    const was = await page.evaluate(() => JSON.stringify(SE.ed.doc));
    await page.keyboard.press('r');
    assert.deepEqual([(await item(page, 'R')).r, (await item(page, 'R2')).r, (await item(page, 'R3')).r], [1, 1, 0]);
    await page.keyboard.press('Control+z');
    assert.equal(await page.evaluate(() => JSON.stringify(SE.ed.doc)), was);
    await page.keyboard.press('Control+d');
    const r = await page.evaluate(() => {
      const E = SE.ed, g = id => (SE.model.byId(E.doc, id).grp || []).join(), copies = E.selected();
      return { n: copies.length, own: g('R'), copy: [...new Set(copies.map(i => (i.grp || []).join()))] };
    });
    assert.equal(r.n, 3);
    assert.equal(r.copy.length, 1);
    assert.ok(r.copy[0] && r.copy[0] !== r.own);
    await page.keyboard.press('Delete');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), 4);
    // locked as one; a right click offers the group, and unlocks all of it
    await page.evaluate(() => SE.ed.select(['R', 'R2', 'w']));
    await page.keyboard.press('Control+l');
    assert.equal(await page.evaluate(() => SE.ed.lockedCount()), 3);
    await page.mouse.click(...await centre(page, 'R'), { button: 'right' });
    assert.equal(await page.textContent('#menu button >> nth=0'), 'Unlock this group');
    await page.click('#menu button >> nth=0');
    assert.equal(await page.evaluate(() => SE.ed.lockedCount()), 0);
    assert.equal(await sel(page), 'R R2 w');
    // one of it deleted: the rest is a group; all but one: no group
    await page.evaluate(() => { SE.ed.select(['w']); SE.ed.deleteSel(); });
    assert.equal(await page.evaluate(() => SE.ed.doc.items.filter(i => i.grp).length), 2);
    await page.evaluate(() => { SE.ed.select(['R2']); SE.ed.deleteSel(); });
    assert.equal(await page.evaluate(() => SE.ed.doc.items.some(i => 'grp' in i)), false);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('what is made in a group is in it: a wire between two of its parts, a label typed beside its wire; both move with it', async () => {
  const { page, errors, close } = await open();
  try {
    await three(page);
    await group(page, ['R', 'R2', 'w']);
    const pins = await page.evaluate(() => ['R', 'R2', 'R3'].map(id => SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, id))[1]));
    const wire = async (a, b) => { await page.keyboard.press('w'); await page.mouse.click(...await screen(page, ...a)); await page.mouse.click(...await screen(page, ...b)); await page.keyboard.press('Escape'); };
    await wire(pins[0], pins[1]);
    await wire(pins[1], pins[2]);
    const w = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'wire' && i.id !== 'w').map(i => !!i.grp));
    assert.deepEqual(w, [true, false], 'the one between two of its parts, not the one to R3');
    await wait(page);
    const m = await page.evaluate(() => { const p = SE.model.byId(SE.ed.doc, 'w').pts; return [(p[0][0] + p[1][0]) / 2, p[0][1]]; });
    await page.mouse.dblclick(...await screen(page, ...m));
    await page.keyboard.type('U_{DC}');
    await page.keyboard.press('Enter');
    const t = await page.evaluate(() => SE.ed.doc.items.find(i => i.t === 'text'));
    assert.equal(t.text, 'U_{DC}');
    assert.deepEqual(t.grp, (await item(page, 'w')).grp);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => SE.ed.sel.size), 5, 'Esc from the label: the group, with it');
    await page.keyboard.press('ArrowUp');
    assert.equal((await item(page, t.id)).y, t.y - 1);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the toolbar and the panel: Group for two things, Ungroup for a group, the way back from a part; Ctrl+G from a field; nothing to group says so', async () => {
  const { page, errors, close } = await open();
  try {
    await three(page);
    const bar = () => page.evaluate(() => ['group', 'ungroup'].map(c => { const b = document.querySelector(`.top [data-cmd="${c}"]`); return b.hidden ? 'hidden' : b.disabled ? 'off' : 'on'; }).join(' '));
    await settle(page);
    assert.equal(await bar(), 'off hidden');
    await page.keyboard.press('Control+g');
    assert.match(await page.textContent('.toast'), /Select two or more/);
    await page.evaluate(() => { document.querySelectorAll('.toast').forEach(n => n.remove()); SE.ed.select(['R', 'R2']); });
    await settle(page);
    assert.equal(await bar(), 'on hidden');
    await page.click('.top [data-cmd="group"]');
    await settle(page);
    assert.equal(await bar(), 'hidden on');
    assert.equal(await page.textContent('#props h3'), 'Group');
    await page.click('#props [data-cmd="ungroup"]');
    await settle(page);
    assert.equal(await bar(), 'on hidden');
    assert.equal(await page.textContent('#props h3'), '2 items');
    await page.click('#props [data-cmd="group"]');
    // a field of the panel has the keys: Ctrl+Shift+G ungroups, what was typed kept
    await page.fill('#props [data-k="size"]', '150');
    await page.keyboard.press('Control+Shift+g');
    assert.equal((await item(page, 'R')).s, 1.5);
    assert.equal(await page.evaluate(() => SE.ed.doc.items.some(i => 'grp' in i)), false);
    await page.keyboard.press('Control+g');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.filter(i => i.grp).length), 2);
    // from a part of it back to all of it
    await page.evaluate(() => SE.ed.select(['R']));
    await page.click('#props [data-cmd="selAround"]');
    assert.equal(await sel(page), 'R R2');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('groups are saved with the drawing and are there when it is opened again; an exported picture does not show them', async () => {
  const { page, errors, close } = await open();
  try {
    await three(page);
    const svg = () => page.evaluate(async () => { const r = SE.exporter.svg(SE.ed.doc, { scope: 'drawing', margin: 2, background: 'white', embed: false }); return typeof r === 'string' ? r : r.svg || JSON.stringify(r); });
    const plain = await svg();
    await group(page, ['R', 'R2']);
    assert.equal(await svg(), plain);
    await page.evaluate(() => { const d = JSON.parse(JSON.stringify(SE.ed.doc)); SE.ed.load(d, 'again'); SE.ed.select([]); });
    await settle(page);
    await page.mouse.click(...await centre(page, 'R'));
    assert.equal(await sel(page), 'R R2');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a group selected whole stays so: a wire drawn in it, undo and redo keep all of it selected; the message for a part of one says so', async () => {
  const { page, errors, close } = await open();
  try {
    await three(page);
    await page.evaluate(() => { SE.ed.doc.items = SE.ed.doc.items.filter(i => i.t !== 'wire'); SE.ed.changed('test'); SE.ed.select(['R', 'R2']); });
    await page.keyboard.press('Control+g');
    // from R's upper pin to R2's
    const [a, b] = await page.evaluate(() => ['R', 'R2'].map(id => SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, id))[0]));
    const p = await screen(page, ...a), q = await screen(page, ...b);
    await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move((p[0] + q[0]) / 2, p[1] - 30); await page.mouse.move(...q); await page.mouse.up();
    assert.equal(await page.evaluate(() => SE.ed.sel.size), 3, 'the wire too');
    assert.equal(await page.textContent('#props h3'), 'Group');
    await page.keyboard.press('Control+z');
    assert.equal(await sel(page), 'R R2');
    await page.keyboard.press('Control+y');
    assert.equal(await page.evaluate(() => SE.ed.sel.size), 3);
    await page.keyboard.press('Delete');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.map(i => i.id).join(' ')), 'R3', 'no wire left behind');
    // Ctrl+G on some things of a group: what it says
    await page.evaluate(() => { const E = SE.ed, T = (id, x, grp) => ({ t: 'text', id, x, y: 0, text: id, grp }); E.doc.items = [T('a', 0, ['o', 'i']), T('b', 5, ['o', 'i']), T('c', 10, ['o'])]; E.changed('test'); E.select(['a', 'c']); });
    await page.keyboard.press('Control+g');
    assert.match(await page.locator('.toast').last().textContent(), /With the rest of their group/);
    await page.keyboard.press('Escape');
    assert.equal(await sel(page), 'a b c');
    await page.keyboard.press('Control+g');
    assert.match(await page.locator('.toast').last().textContent(), /is a group already/);
    assert.equal(await page.locator('.toast').count(), 1, 'the newest message in place of the last');
    // Ungroup from the keys with one thing of a group selected: the keys go to the drawing
    await page.evaluate(() => SE.ed.select(['c']));
    await page.focus('.top [data-cmd="ungroup"]');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement.id === 'canvas');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a group dragged off a pin outside it and back, again and again: the wire that joins them is not the group\'s, none is left behind', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    const wires = async grouped => {
      await page.evaluate(g => { const E = SE.ed; E.select(['R2', 'w']); if (g) E.groupSel(); }, grouped);
      const n = [];
      for (const dx of [-2, 2, -2, 2, -2, 2]) {
        const p = await centre(page, 'R2'), s = await page.evaluate(() => SE.G * SE.ed.view.s);
        await page.mouse.move(...p); await page.mouse.down();
        await page.mouse.move(p[0] + dx * s / 2, p[1]); await page.mouse.move(p[0] + dx * s, p[1]); await page.mouse.up();
        await wait(page);
        n.push(await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'wire').length));
      }
      // R's two pins are not joined by any of them
      const joined = await page.evaluate(() => { const E = SE.ed, M = SE.model, R = M.pinsOf(E.doc, M.byId(E.doc, 'R')), nets = E.doc.items.filter(i => i.t === 'wire' && i.pts.some((p, k) => k && M.onSegment(R[0], i.pts[k - 1], p)) && i.pts.some((p, k) => k && M.onSegment(R[1], i.pts[k - 1], p))); return nets.length; });
      return [...n, joined].join(' ');
    };
    const loose = await wires(false);
    await page.evaluate(() => { while (SE.ed.hist.length) SE.ed.undo(); });
    await page.evaluate(() => { SE.ed.doc.items = []; SE.ed.changed('test'); });
    await circuit(page);
    assert.equal(await wires(true), loose);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a group turned or mirrored back is where it was, a wire drawn in a locked one leaves it one to unlock, and the panel counts a wire that a size makes', async () => {
  const { page, errors, close } = await open();
  try {
    const { sym } = await circuit(page);
    const at = () => page.evaluate(() => SE.ed.doc.items.map(i => [i.id, +i.x.toFixed(3), +i.y.toFixed(3), i.r || 0].join(' ')).join(' | '));
    // parts an odd number of steps apart, a box and a text with them
    await page.evaluate(sym => { const E = SE.ed, P = (id, x, y) => ({ t: 'part', id, sym, x, y, r: 0, m: false, name: id }); E.doc.items = [P('A', 0, 0), P('B', 11, 1), { t: 'box', id: 'b', x: 3, y: 2, w: 5, h: 4 }, { t: 'text', id: 't', x: 5, y: -3, text: 'a long label' }, { t: 'image', id: 'p', src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', x: 14, y: 6.25, w: 13.4, h: 2.7 }]; E.changed('test'); E.fit(); E.select(['A', 'B', 'b', 't', 'p']); }, sym);
    await page.keyboard.press('Control+g');
    const was = await at();
    for (const keys of [['h', 'h'], ['v', 'v'], ['r', 'r', 'r', 'r'], ['r', 'Shift+r'], ['h', 'v', 'h', 'v']]) {
      for (const k of keys) await page.keyboard.press(k);
      assert.equal(await at(), was, keys.join(' '));
    }
    // locked, then a wire from pin to pin
    await circuit(page);
    await page.evaluate(() => { const E = SE.ed; E.doc.items = E.doc.items.filter(i => ['R', 'R2'].includes(i.id)); E.changed('test'); E.fit(); E.select(['R', 'R2']); E.groupSel(); E.lockSel(); });
    const [a, b] = await page.evaluate(() => ['R', 'R2'].map(id => SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, id))[0]));
    const p = await screen(page, ...a), q = await screen(page, ...b);
    await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move((p[0] + q[0]) / 2, p[1] - 30); await page.mouse.move(...q); await page.mouse.up();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), 3);
    await page.mouse.click(...await centre(page, 'R'), { button: 'right' });
    assert.match(await page.locator('#menu button').first().textContent(), /Unlock this group/);
    await page.locator('#menu button').first().click();
    assert.equal(await page.evaluate(() => SE.ed.doc.items.some(i => i.locked)), false);
    // two parts pin on pin, sized apart: a wire comes between them, and the heading says so
    await page.evaluate(() => { const E = SE.ed, M = SE.model, A = M.byId(E.doc, 'R'), B = M.byId(E.doc, 'R2'); E.doc.items = [A, B]; const p = M.pinsOf(E.doc, A)[1], q = M.pinsOf(E.doc, B)[0]; M.translate(B, [p[0] - q[0], p[1] - q[1]]); delete A.grp; delete B.grp; E.changed('test'); E.select(['R', 'R2']); E.groupSel(); });
    await page.fill('#props [data-k="part.size"], #props [data-k="size"], #props [data-k="s"]', '50');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => SE.ed.sel.size), 3);
    assert.match(await page.textContent('#props .kinds'), /1 wire/);
    await page.focus('#props [data-k="part.size"], #props [data-k="size"], #props [data-k="s"]');
    await page.fill('#props [data-k="part.size"], #props [data-k="size"], #props [data-k="s"]', '100');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), 2, 'pin on pin again: the wire is gone');
    assert.doesNotMatch(await page.textContent('#props .kinds'), /wire/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
