// Editing details found by review: selection and locking, naming, fields, keys during a drag, the clipboard, sizing
// and the export area. Real mouse and keys wherever a person would use them.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, screen, centre, item, circuit } = require('./_page');

const open = browserFor(test);
const G = 1.3229167;

test('undo and redo never leave a locked item selected', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  const [x, y] = await centre(page, 'R2');
  await page.mouse.click(x, y);
  await page.keyboard.press('Control+l');            // locked (and let go)
  await page.keyboard.press('Control+Shift+l');      // unlocked, selected
  await page.keyboard.press('Control+z');            // locked again
  let st = await page.evaluate(() => ({ sel: [...SE.ed.sel], locked: !!SE.model.byId(SE.ed.doc, 'R2').locked }));
  assert.ok(st.locked, 'undo locks it again');
  assert.deepEqual(st.sel, [], 'and lets it go');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('r'); await page.keyboard.press('Delete');
  let r2 = await item(page, 'R2');
  assert.ok(r2 && r2.x === 10 && r2.r === 0, 'keys leave it alone: ' + JSON.stringify(r2));
  // the other way: the lock undone, the part selected, the lock redone
  await page.keyboard.press('Control+z');
  await page.mouse.click(x, y);
  assert.deepEqual(await page.evaluate(() => [...SE.ed.sel]), ['R2']);
  await page.keyboard.press('Control+y');
  st = await page.evaluate(() => ({ sel: [...SE.ed.sel], locked: !!SE.model.byId(SE.ed.doc, 'R2').locked }));
  assert.ok(st.locked, 'redo locks it');
  assert.deepEqual(st.sel, [], 'and lets it go');
  await page.keyboard.press('Delete');
  assert.ok(await item(page, 'R2'), 'Delete leaves it');
  assert.deepEqual(errors, []);
  await close();
});

test('double-clicking a part puts the cursor in an edit box over its name', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  const [x, y] = await centre(page, 'R2');
  await page.mouse.dblclick(x, y);
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.className), 'inplace');
  await page.keyboard.type('R_9');
  await page.keyboard.press('Enter');
  const r2 = await item(page, 'R2');
  assert.equal(r2.name, 'R_9');
  assert.equal(r2.r, 0, 'typing R did not turn it');
  assert.deepEqual(errors, []);
  await close();
});

test('keys during a drag: R turns what is moved and the move goes on, other keys wait, Escape cancels it all', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  // a step made and undone: something to redo, which the cancelled drag leaves as it was
  await page.evaluate(() => { SE.ed.select(['R']); SE.ed.nudge([0, -1]); SE.ed.undo(); SE.ed.select([]); });
  assert.equal(await page.evaluate(() => SE.ed.redoStack.length), 1);
  const hist = await page.evaluate(() => SE.ed.hist.length);
  const [x, y] = await centre(page, 'R2');
  const [ax] = await screen(page, 0, 0), [bx] = await screen(page, 1, 0), step = bx - ax;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 3 * step, y, { steps: 4 });
  assert.equal((await item(page, 'R2')).x, 13, 'it follows the pointer');
  await page.keyboard.press('Delete');
  assert.ok(await item(page, 'R2'), 'not deleted while dragged');
  await page.keyboard.press('r');
  let r2 = await item(page, 'R2');
  assert.deepEqual([r2.x, r2.r], [13, 1], 'R turns it where it is');
  await page.mouse.move(x + 5 * step, y, { steps: 2 });
  r2 = await item(page, 'R2');
  assert.deepEqual([r2.x, r2.r], [15, 1], 'and the move goes on');
  await page.keyboard.press('Escape');
  r2 = await item(page, 'R2');
  assert.deepEqual([r2.x, r2.r], [10, 0], 'Escape puts it back as it was, turn and all');
  await page.mouse.move(x + 7 * step, y, { steps: 2 });
  assert.equal((await item(page, 'R2')).x, 10, 'and the drag is over');
  await page.mouse.up();
  assert.equal(await page.evaluate(() => SE.ed.hist.length), hist, 'nothing to undo');
  assert.equal(await page.evaluate(() => SE.ed.redoStack.length), 1, 'and the step to redo still there');
  // a wire drawn out of a free pin, then Escape: no wire, and back to selecting
  const pin = await page.evaluate(() => {
    const M = SE.model, d = SE.ed.doc;
    return M.pinsOf(d, M.byId(d, 'R2')).find(p => !d.items.some(w => w.t === 'wire' && w.pts.some(q => SE.same(q, p))));
  });
  const [px, py] = await screen(page, pin[0], pin[1]);
  await page.mouse.move(px, py); await page.mouse.down();
  await page.mouse.move(px + 3 * step, py, { steps: 4 });
  assert.equal(await page.evaluate(() => SE.ed.tool), 'wire');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  const st = await page.evaluate(() => ({ tool: SE.ed.tool, wire: !!SE.ed.wire, wires: SE.ed.doc.items.filter(i => i.t === 'wire').length }));
  assert.deepEqual(st, { tool: 'select', wire: false, wires: 1 });
  assert.deepEqual(errors, []);
  await close();
});

test('a drag turned on the way that then ends where it was turned: the turn stays, and nothing is left to redo', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  // a step made and undone: something to redo
  await page.evaluate(() => { SE.ed.select(['R']); SE.ed.nudge([0, -1]); SE.ed.undo(); SE.ed.select([]); });
  const hist = await page.evaluate(() => SE.ed.hist.length);
  assert.equal(await page.evaluate(() => SE.ed.redoStack.length), 1);
  const [x, y] = await centre(page, 'R2');
  const [ax] = await screen(page, 0, 0), [bx] = await screen(page, 1, 0), step = bx - ax;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 3 * step, y, { steps: 4 });
  await page.keyboard.press('r');
  await page.mouse.move(x + 5 * step, y, { steps: 2 });
  await page.mouse.move(x + 3 * step, y, { steps: 2 });     // back to where it was turned
  await page.mouse.up();
  const r2 = await item(page, 'R2');
  assert.deepEqual([r2.x, r2.r], [13, 1]);
  assert.deepEqual(await page.evaluate(() => [SE.ed.hist.length, SE.ed.redoStack.length]), [hist + 1, 0], 'one step to undo, the drag with its turn; nothing to redo');
  await page.keyboard.press('Control+y');
  assert.deepEqual(await item(page, 'R2'), r2, 'Ctrl+Y changes nothing');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await item(page, 'R2').then(i => [i.x, i.r]), [10, 0], 'one Ctrl+Z undoes the drag, turn and all');
  assert.deepEqual(errors, []);
  await close();
});

test('a turn during a drag does not wire the part to a wire its pin is passing over; turned there and back and brought back, nothing has changed', async () => {
  const { page, errors, close } = await open();
  // R1 free above the wire from A to B (its pins 4 steps above and below its middle), its label moved by the user
  const items = [part('R1', 'Resistor', 10, 10, { value: '10k', lo: [3, -2] }), part('A', 'Terminal', 0, 20), part('B', 'Terminal', 20, 20), { t: 'wire', id: 'ab', pts: [[0, 20], [20, 20]] }];
  const st = () => page.evaluate(() => {
    const d = SE.ed.doc, M = SE.model, net = M.netsOf(d), r = M.byId(d, 'R1');
    return { at: [r.x, r.y, r.r], wires: d.items.filter(i => i.t === 'wire').map(w => JSON.stringify(w.pts)), onAB: [0, 1].map(k => net('p:R1:' + k) === net('p:A:0')) };
  });
  let step;
  const steps = async () => { const [ax] = await screen(page, 0, 0), [bx] = await screen(page, 1, 0); step = bx - ax; };
  // pressed on R1 and dragged 6 down (its bottom pin on the wire), R, then on to 9 down
  for (const keys of [['r'], ['h'], ['Shift+R']]) {
    await drawing(page, items); await steps();
    const [x, y] = await screen(page, 10, 10);           // on R1's body (its label is elsewhere)
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x, y + 6 * step, { steps: 4 });
    assert.deepEqual((await st()).onAB, [true, false], 'its bottom pin is on the wire');
    for (const k of keys) await page.keyboard.press(k);
    await page.mouse.move(x, y + 9 * step, { steps: 3 });
    await page.mouse.up();
    const s = await st();
    assert.deepEqual([s.wires, s.onAB], [['[[0,20],[20,20]]'], [false, false]], keys + ': ' + JSON.stringify(s));
  }
  // R then Shift+R at 6 down, back to the start: the drawing as it was, its label where the user put it, nothing to
  // undo, the step to redo still there, and a saved drawing still saved
  const thereAndBack = async there => {
    const [x, y] = await screen(page, 10, 10);
    await page.mouse.move(x, y); await page.mouse.down();
    if (there) await page.mouse.move(x, y + there * step, { steps: 4 });
    await page.keyboard.press('r'); await page.keyboard.press('Shift+R');
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.up();
  };
  for (const there of [6, 0]) {
    const what = `R and Shift+R ${there ? 'at ' + there + ' down, then back' : 'without moving'}`;
    await drawing(page, items); await steps();
    assert.equal(await redoOne(page), 1);
    const before = await record(page);
    await thereAndBack(there);
    assert.deepEqual(await record(page), before, what + ': nothing changed, nothing to undo, the step to redo kept');
    // a saved drawing stays saved
    await drawing(page, items);
    await page.evaluate(() => SE.ed.load(JSON.parse(JSON.stringify(SE.ed.doc)), 'saved.json'));
    await page.waitForTimeout(150); await steps();
    await thereAndBack(there);
    assert.deepEqual(await page.evaluate(() => [SE.ed.dirty, document.title.startsWith('•'), JSON.stringify(SE.model.byId(SE.ed.doc, 'R1').lo)]), [false, false, '[3,-2]'], what + ': still saved');
  }
  assert.deepEqual(errors, []);
  await close();
});

test('a drag turned twice on the way, of two parts and a wire whose held wiring goes whole, keeps its wires and can be undone', async () => {
  // the drawing as the engine fuzz had it (the half bridge example after three changes): D2, D3 and w13 dragged 5 left
  // and 5 down, R half way and again at the end. The wiring held between them vanished whole, and what was joined to
  // it looked for its path.
  const { page, errors, close } = await open();
  const items = [
    part('T1', 'Thyristor', 85, 61),
    part('T2', 'Thyristor', 80, 66, {r:  2,  m:  true}),
    part('T3', 'Thyristor', 75, 61),
    part('D1', 'Diode', 75, 53, {r:  2,  m:  true}),
    part('D2', 'Diode', 80, 67),
    part('D3', 'Diode', 85, 76),
    { t: 'wire', id: 'w1', pts: [[75,49],[75,48],[70,48],[70,71],[89,71]] },
    { t: 'wire', id: 'w2', pts: [[75,57],[72,57],[72,73],[80,73],[80,72]] },
    { t: 'wire', id: 'w3', pts: [[80,72],[80,73],[83,73],[83,49],[85,49],[85,50],[89,50]] },
    { t: 'wire', id: 'w4', pts: [[71,58],[73,58],[73,65],[75,65]] },
    { t: 'wire', id: 'w5', pts: [[71,60],[80,60]] },
    { t: 'wire', id: 'w6', pts: [[71,62],[71,72],[85,72]] },
    { t: 'wire', id: 'w7', pts: [[75,65],[78,65],[78,57],[75,57]] },
    { t: 'wire', id: 'w8', pts: [[80,63],[80,59]] },
    { t: 'wire', id: 'w9', pts: [[85,55],[84,55],[84,50],[85,50]] },
    { t: 'wire', id: 'w10', pts: [[85,71],[87,71],[87,81],[85,81],[85,80]] },
    { t: 'wire', id: 'w11', pts: [[85,50],[85,57]] },
    { t: 'wire', id: 'w12', pts: [[85,72],[84,72],[84,50],[85,50]] },
    { t: 'wire', id: 'w13', pts: [[85,65],[85,67],[88,67],[88,55],[85,55]] },
    { t: 'wire', id: 'w14', pts: [[80,63],[81,63],[81,59],[80,59]] },
    { t: 'wire', id: 'w15', pts: [[80,72],[79,72],[79,70],[80,70]] },
  ];
  await drawing(page, items);
  await page.evaluate(sel => SE.ed.select(sel), ['D2', 'D3', 'w13']);
  const before = await page.evaluate(() => JSON.stringify(SE.ed.doc));
  const [ax] = await screen(page, 0, 0), [bx] = await screen(page, 1, 0), step = bx - ax;
  const at = await page.evaluate(() => { const b = SE.model.bounds(SE.ed.doc, SE.model.byId(SE.ed.doc, 'D2')); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; });
  const [x, y] = await screen(page, at[0], at[1]);
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x - 2 * step, y + 3 * step, { steps: 3 });
  await page.keyboard.press('r');
  await page.mouse.move(x - 5 * step, y + 5 * step, { steps: 3 });
  await page.keyboard.press('r');
  await page.mouse.move(x - 5 * step, y + 5 * step + 1);
  await page.mouse.up();
  const st = await page.evaluate(() => ({ hist: SE.ed.hist.length, d2: (({ x, y, r }) => [x, y, r])(SE.model.byId(SE.ed.doc, 'D2')), short: SE.ed.doc.items.filter(i => i.t === 'wire' && i.pts.length < 2).map(i => i.id) }));
  assert.deepEqual(errors, [], 'no error on the way');
  assert.deepEqual(st, { hist: 1, d2: [82, 73, 2], short: [] });
  await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(() => JSON.stringify(SE.ed.doc)), before, 'undone: the drawing as it was');
  await close();
});

test('a gesture that ends as it began leaves the autosave holding the drawing as it is, not as it was during the drag', async () => {
  const { page, errors, close } = await open();
  // a box (a drawing not saved to a file), and a part; each dragged 2 right, turned (an autosave then), turned back and
  // brought back
  for (const it of [{ t: 'box', id: 'X', x: 12, y: 2, w: 6, h: 4 }, part('X', 'Resistor', 10, 10, { value: '10k', lo: [3, -2] })]) {
    await drawing(page, [it]);
    await page.waitForTimeout(700);                     // the drawing's own autosave is done
    const saved = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('se:autosave')).doc.items[0]));
    const was = await saved();
    assert.equal(was, await page.evaluate(() => JSON.stringify(SE.ed.doc.items[0])));
    const [ax] = await screen(page, 0, 0), [bx] = await screen(page, 1, 0), step = bx - ax;
    const [x, y] = it.t === 'box' ? await screen(page, 15, 2) : await screen(page, 10, 10);
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 2 * step, y, { steps: 3 });
    await page.keyboard.press('r');
    await page.waitForTimeout(700);                     // an autosave during the drag
    assert.notEqual(await saved(), was, it.t + ': saved during the drag');
    await page.keyboard.press('Shift+R');
    await page.mouse.move(x, y, { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(700);
    assert.deepEqual([await page.evaluate(() => SE.ed.hist.length), await saved()], [0, was], it.t + ': the drag ended as it began, and the autosave has the drawing as it is');
  }
  assert.deepEqual(errors, []);
  await close();
});

test('a click on a junction dot selects a wire there, with thick lines too', async () => {
  const { page, errors, close } = await open();
  await page.evaluate(() => {
    const E = SE.ed;
    E.doc.lineWidth = 0.7;
    E.doc.items.push({ t: 'wire', id: 'a', pts: [[0, 0], [10, 0]] }, { t: 'wire', id: 'b', pts: [[5, 0], [5, 6]] });
    E.changed('test'); E.fit();
  });
  const [x, y] = await screen(page, 5, 0);
  await page.mouse.click(x, y);
  const sel = await page.evaluate(() => [...SE.ed.sel]);
  assert.equal(sel.length, 1, JSON.stringify(sel));
  assert.ok(['a', 'b'].includes(sel[0]));
  assert.deepEqual(errors, []);
  await close();
});

test('pasted and duplicated parts take a free name; Ctrl+D keeps the clipboard; a cut pastes back in place', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  const names = () => page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'part').map(i => i.name).sort());
  let [x, y] = await centre(page, 'R');
  await page.mouse.click(x, y); await page.keyboard.press('Control+c');
  [x, y] = await centre(page, 'R2');
  await page.mouse.click(x, y); await page.keyboard.press('Control+d');
  assert.deepEqual(await names(), ['R', 'R_2', 'R_3'], 'the duplicate of R_2 is R_3');
  await page.keyboard.press('Control+d');
  assert.deepEqual(await names(), ['R', 'R_2', 'R_3', 'R_4'], 'and again R_4');
  await page.keyboard.press('Control+v');
  const pasted = await page.evaluate(() => SE.ed.selected().map(i => i.name));
  assert.deepEqual(pasted, ['R'], 'Ctrl+V still pastes R, copied before');
  // cut R_2 and paste it: where it was, with its name
  [x, y] = await centre(page, 'R2');
  await page.mouse.click(x, y); await page.keyboard.press('Control+x'); await page.keyboard.press('Control+v');
  const back = await page.evaluate(() => SE.ed.selected().map(i => ({ name: i.name, x: i.x, y: i.y })));
  assert.deepEqual(back, [{ name: 'R_2', x: 10, y: 4 }]);
  await page.keyboard.press('Control+v');
  const again = await page.evaluate(() => SE.ed.selected().map(i => ({ name: i.name, x: i.x, y: i.y })));
  assert.deepEqual(again, [{ name: 'R_5', x: 16, y: 10 }], 'a second paste comes beside it, and not on a duplicate');
  assert.deepEqual(errors, []);
  await close();
});

test('the line-width fields take a click anywhere in them and keep to their range', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  await page.mouse.click(5, 5);                       // nothing selected: the drawing's fields
  await page.evaluate(() => SE.ed.select([]));
  const field = k => page.locator(`#props [data-k="${k}"]`);
  // a click in the middle of the line-width field types into it
  let b = await field('doc.lineWidth').boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.press('Control+a'); await page.keyboard.type('0.5'); await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => SE.ed.doc.lineWidth), 0.5);
  b = await field('doc.lineWidth').boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.press('Control+a'); await page.keyboard.type('50'); await page.keyboard.press('Tab');
  assert.deepEqual(await page.evaluate(() => [SE.ed.doc.lineWidth, document.querySelector('#props [data-k="doc.lineWidth"]').value]), [3, '3'], 'beyond 3 mm');
  assert.deepEqual(errors, []);
  await close();
});

test('the Size field applies when entered, keeps to 10–800 % and steps in quarters', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  const field = k => page.locator(`#props [data-k="${k}"]`);
  // Enter in a field takes the value and goes back to the drawing
  const [x, y] = await centre(page, 'R2');
  await page.mouse.click(x, y);
  const into = async () => { const b = await field('size').boundingBox(); await page.mouse.click(b.x + 12, b.y + b.height / 2); await page.keyboard.press('Control+a'); };
  await into(); await page.keyboard.type('2');
  assert.equal((await item(page, 'R2')).s, undefined, 'not while typing');
  await page.keyboard.type('50'); await page.keyboard.press('Enter');
  assert.equal((await item(page, 'R2')).s, 2.5);
  await into(); await page.keyboard.type('1000'); await page.keyboard.press('Enter');
  assert.deepEqual([(await item(page, 'R2')).s, await field('size').inputValue()], [8, '800'], 'beyond 800 %');
  await into(); await page.keyboard.type('100'); await page.keyboard.press('Enter');
  await into(); await page.keyboard.press('ArrowUp');
  assert.deepEqual([(await item(page, 'R2')).s, await field('size').inputValue()], [1.25, '125'], 'the arrows step in quarters');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  assert.equal((await item(page, 'R2')).s, 0.75);
  assert.deepEqual(errors, []);
  await close();
});

test('sizing to any value and back keeps the wires on the pins', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const E = SE.ed, M = SE.model;
    const sym = E.lib.symbols.find(s => /mosfet/i.test(s.name) && s.pins.length === 3).id;
    E.useSymbol(sym);
    const P = { t: 'part', id: 'P', sym, x: 10, y: 10, r: 0, m: false, name: '' };
    E.doc.items.push(P);
    M.pinsOf(E.doc, P).forEach((p, i) => E.doc.items.push({ t: 'wire', id: 'w' + i, pts: [p, [p[0] + 9, p[1] + 2 * i - 2]] }));
    E.changed('test');
    E.select(['P']);
    // after each size, every wire still starts exactly on its pin (same key: connected)
    const off = () => M.pinsOf(E.doc, P).map((p, i) => SE.key(M.byId(E.doc, 'w' + i).pts[0]) === SE.key(p) ? 0 : 1).reduce((a, b) => a + b, 0);
    const out = [];
    for (const s of [0.12345, 1, 0.37, 2.5, 1, 3.3333, 0.3, 1]) { E.sizeSel(s); out.push(off()); }
    return out;
  });
  assert.deepEqual(r, r.map(() => 0), 'wires off their pins after each size: ' + r.join(' '));
  assert.deepEqual(errors, []);
  await close();
});

test('the wire tool goes on along its last leg and turns once into a pin ahead of it (no Z); behind it, the Z', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const E = SE.ed, M = SE.model, sym = E.lib.symbols.find(s => /^Resistor/.test(s.name)).id;
    E.useSymbol(sym);
    const R = { t: 'part', id: 'R', sym, x: 22, y: 14, r: 0, m: false, name: 'R' };
    E.doc.items.push(R);
    const top = () => M.pinsOf(E.doc, R).sort((a, b) => a[1] - b[1])[0];
    if (E.pinDir(top()) !== 'v') R.r = 1;                       // its leads up and down
    E.changed('test');
    const p = top();
    return {
      dir: E.pinDir(p), p,
      ahead: E.routeTo({ pts: [[p[0] - 12, p[1] - 6], [p[0] - 4, p[1] - 6]] }, p),
      back: E.routeTo({ pts: [[p[0] + 12, p[1] - 6], [p[0] + 4, p[1] - 6]] }, p),
      behind: E.routeTo({ pts: [[p[0] - 12, p[1] - 6], [p[0] + 4, p[1] - 6]] }, p),
    };
  });
  const [x, y] = r.p;
  assert.equal(r.dir, 'v');
  assert.deepEqual(r.ahead, [[x, y - 6], [x, y]], 'heading right: on to above the pin, then down into it');
  assert.deepEqual(r.back, [[x, y - 6], [x, y]], 'heading left: the same');
  assert.equal(r.behind.length, 3, 'past it already: down, across and down into the pin');
  assert.deepEqual(r.behind[r.behind.length - 1], [x, y]);
  assert.deepEqual(errors, []);
  await close();
});

test('a library update that changes only the pins of a symbol in the drawing offers to use the new symbols', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(async () => {
    const E = SE.ed, sym = E.lib.symbols.find(s => /^Resistor/.test(s.name)).id;
    E.useSymbol(sym);
    E.doc.items.push({ t: 'part', id: 'R', sym, x: 10, y: 10, r: 0, m: false, name: 'R' });
    E.changed('test');
    // the same sheet, read with one more pin on the resistor: its drawing unchanged, its pins not
    await SE.store.set('pinFixes', { [sym]: { add: [[0, 0]] } });
    const info = { sha: 'f00dfeedf00dfeedf00dfeedf00dfeedf00dfeed', date: '2026-12-01T00:00:00Z', message: 'pins only' };
    SE.update.check = async () => ({ newer: true, info });
    SE.update.pull = async i => Object.assign({}, i, { svg: E.lib.svg });
    await SE.app.checkUpdates('pull');
    const b = document.getElementById('banner');
    return { shown: !b.hidden, text: b.textContent, buttons: [...b.querySelectorAll('button')].map(x => x.textContent), pins: E.lib.byId[sym].pins.length };
  });
  assert.ok(r.shown, r.text);
  assert.match(r.text, /1 changed/);
  assert.ok(r.buttons.includes('Use the new symbols in this drawing'), r.buttons.join(' | '));
  assert.deepEqual(errors, []);
  await close();
});

test('a wire end dragged onto its other end: the wire is gone, not left invisible; undo brings it back', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  await page.evaluate(() => { SE.ed.doc.items.push({ t: 'wire', id: 'f', pts: [[4, 12], [8, 12]] }); SE.ed.changed('test'); SE.ed.select(['f']); });
  const h = await page.evaluate(() => { const r = document.querySelector('[data-h="end:f:1"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  const [x0, y0] = await screen(page, 4, 12);
  await page.mouse.move(h[0], h[1]); await page.mouse.down();
  await page.mouse.move(x0, y0, { steps: 6 });
  await page.mouse.up();
  assert.equal(await item(page, 'f'), null, 'no wire of one point left in the drawing');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await item(page, 'f')).pts, [[4, 12], [8, 12]]);
  assert.deepEqual(errors, []);
  await close();
});

test('a drag on a handle that changes nothing leaves nothing to undo', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  const [x, y] = await centre(page, 'R2');
  await page.mouse.click(x, y);
  // a step made and undone: something to redo, which the drag that changes nothing leaves as it was
  await page.evaluate(() => { SE.ed.checkpoint(); SE.ed.doc.title = 'one step'; SE.ed.changed('test'); SE.ed.undo(); });
  const h = await page.evaluate(() => { const r = document.querySelector('[data-h^="ps:R2:"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  const n = await page.evaluate(() => SE.ed.hist.length);
  await page.mouse.move(h[0], h[1]); await page.mouse.down();
  await page.mouse.move(h[0] + 1, h[1] + 1); await page.mouse.move(h[0], h[1]);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => SE.ed.hist.length), n);
  assert.equal(await page.evaluate(() => SE.ed.redoStack.length), 1, 'the step to redo still there');
  assert.deepEqual(errors, []);
  await close();
});

test('a handle wobbled and let go where it was pressed leaves the item as it was, also off the handle\'s step: no undo step, redo kept', async () => {
  const { page, errors, close } = await open();
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  // a part typed to 110 %, a picture at a logo's own width (30 mm), a box and an arrow head a quarter step off the grid,
  // a wire end a quarter step off it
  const items = [
    part('P', 'Resistor', 10, 10, { s: 1.1 }),
    { t: 'image', id: 'I', src: PNG, name: 'dot.png', x: 20, y: 2, w: 22.6772, h: 4.331 },
    { t: 'box', id: 'X', x: 0.5, y: 20, w: 10, h: 6 },
    { t: 'arrow', id: 'A', a: [0, 30], b: [10.25, 30] },
    { t: 'wire', id: 'W', pts: [[20, 12.25], [30, 12.25]] },
  ];
  const cases = [['P', 'ps:P:2'], ['P', 'ps:P:0'], ['I', 'rs:I'], ['X', 'rs:X'], ['A', 'b:A'], ['W', 'end:W:0'], ['W', 'end:W:1']];
  for (const [id, h] of cases) {
    for (const wobble of [[1, 1], [2, -2], [-2, 1]]) {
      await drawing(page, items);
      assert.equal(await redoOne(page), 1);
      await page.evaluate(id => SE.ed.select([id]), id);
      const before = await record(page);
      const [x, y] = await handleAt(page, h);
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x + wobble[0], y + wobble[1]);
      await page.mouse.move(x, y);
      await page.mouse.up();
      const after = await record(page);
      assert.deepEqual(after, before, `${h} wobbled by ${wobble}: ${after.doc === before.doc ? '' : JSON.stringify(await item(page, id))}`);
    }
  }
  assert.deepEqual(errors, []);
  await close();
});

test('a turn or a typed value that changes nothing leaves no undo step: a lone text or picture stays where it is, a box mirrored onto itself, a width typed over the same width', async () => {
  const { page, errors, close } = await open();
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const items = [
    { t: 'text', id: 'T', x: 4, y: 4, text: 'Vin' },
    { t: 'image', id: 'I', src: PNG, name: 'dot.png', x: 20, y: 2, w: 22.6772, h: 4.331 },
    { t: 'box', id: 'X', x: 0, y: 20, w: 10, h: 6 },
    { t: 'wire', id: 'W', pts: [[20, 12], [30, 12]], w: 0.35 },
  ];
  // the keys on a lone text or picture (each and then back where it was) and a mirror of a box about its own middle
  for (const [id, keys] of [['T', ['h']], ['T', ['v']], ['T', ['r']], ['I', ['h']], ['I', ['v']], ['X', ['h']], ['X', ['v']], ['W', ['v']]]) {
    await drawing(page, items);
    assert.equal(await redoOne(page), 1);
    await page.evaluate(id => SE.ed.select([id]), id);
    const before = await record(page);
    for (const k of keys) await page.keyboard.press(k);
    assert.deepEqual(await record(page), before, `${keys} on ${id}`);
  }
  // a text turned four times, or mirrored twice: where it was
  await drawing(page, items);
  await page.evaluate(() => SE.ed.select(['T']));
  for (let i = 0; i < 4; i++) await page.keyboard.press('r');
  await page.keyboard.press('h'); await page.keyboard.press('h');
  assert.deepEqual([(await item(page, 'T')).x, (await item(page, 'T')).y], [4, 4], 'the text stays');
  // the width a wire has, typed again into its Line width: no step, redo kept, a saved drawing still saved
  await drawing(page, items);
  assert.equal(await redoOne(page), 1);
  await page.evaluate(() => SE.ed.select(['W']));
  const before = await record(page);
  const b = await page.locator('#props [data-k="line"]').boundingBox();
  await page.mouse.click(b.x + 12, b.y + b.height / 2);
  await page.keyboard.press('Control+a'); await page.keyboard.type('0.35'); await page.keyboard.press('Enter');
  assert.deepEqual(await record(page), before, 'the same width typed again');
  await page.evaluate(() => SE.ed.load(JSON.parse(JSON.stringify(SE.ed.doc)), 'saved.json'));
  await page.waitForTimeout(150);
  await page.evaluate(() => SE.ed.select(['W']));
  const b2 = await page.locator('#props [data-k="line"]').boundingBox();
  await page.mouse.click(b2.x + 12, b2.y + b2.height / 2);
  await page.keyboard.press('Control+a'); await page.keyboard.type('0.35'); await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => [SE.ed.hist.length, SE.ed.dirty, document.title.startsWith('•')]), [0, false, false], 'still saved');
  // a real change still takes its step
  await page.mouse.click(b2.x + 12, b2.y + b2.height / 2);
  await page.keyboard.press('Control+a'); await page.keyboard.type('0.5'); await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => [SE.ed.hist.length, SE.model.byId(SE.ed.doc, 'W').w, SE.ed.dirty]), [1, 0.5, true], 'a new width');
  assert.deepEqual(errors, []);
  await close();
});

test('export: picking a colour chooses Colour, and it stays chosen', async () => {
  const { page, errors, close } = await open();
  await circuit(page);
  await page.keyboard.press('Control+e');
  await page.waitForSelector('#xCustom');
  await page.evaluate(() => {
    const c = document.getElementById('xCustom');
    c.value = '#123456';
    c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const st = await page.evaluate(() => ({ on: document.querySelector('input[name="bg"]:checked').value, bg: JSON.parse(localStorage.getItem('se:export')).background }));
  assert.deepEqual(st, { on: 'custom', bg: '#123456' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+e');
  await page.waitForSelector('#xCustom');
  const again = await page.evaluate(() => ({ on: (document.querySelector('input[name="bg"]:checked') || {}).value, colour: document.getElementById('xCustom').value }));
  assert.deepEqual(again, { on: 'custom', colour: '#123456' });
  assert.deepEqual(errors, []);
  await close();
});

test('the drawing alone exports whole, its outermost lines included', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const d = SE.model.newDoc();
    d.items.push({ t: 'wire', id: 'w', pts: [[0, 0], [10, 0]] });
    const { w, h } = SE.exporter.svg(d, { scope: 'drawing', margin: 0, embed: false });
    return { w, h, lw: d.lineWidth || SE.STYLE.stroke };
  });
  assert.ok(Math.abs(r.h - r.lw) < 0.01, `height ${r.h} mm for a ${r.lw} mm line`);
  assert.ok(Math.abs(r.w - (10 * G + r.lw)) < 0.01, `width ${r.w} mm (round ends)`);
  assert.deepEqual(errors, []);
  await close();
});

test('the example thumbnails show all of each example, labels included', async () => {
  const { page, errors, close } = await open();
  await page.click('details.grp[data-g="Examples"] > summary');
  await page.waitForSelector('.tile[data-ex] img');
  const cut = await page.evaluate(() => {
    const NS = 'http://www.w3.org/2000/svg', out = [];
    for (const ex of SE.ed.examples()) {
      const t = document.querySelector(`.tile[data-ex="${ex.id}"] img`);
      const svg = decodeURIComponent(t.getAttribute('src').replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
      const vb = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
      // laid out 64 times larger, as the exporter measures: at one pixel per unit Edge snaps a text's box to whole
      // pixels, a whole millimetre here
      const Z = 64, host = document.createElementNS(NS, 'svg');
      host.setAttribute('style', 'position:absolute;left:-9999px;top:0;width:10px;height:10px');
      host.innerHTML = `<g transform="scale(${Z})">${svg.replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>`;
      document.body.appendChild(host);
      for (const el of host.querySelectorAll('text')) {
        const b = el.getBBox(), m = el.getCTM();         // its box, in the thumbnail's units (times Z)
        const cs = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([u, v]) => new DOMPoint(u, v).matrixTransform(m)).map(p => ({ x: p.x / Z, y: p.y / Z }));
        const X = cs.map(p => p.x), Y = cs.map(p => p.y);
        if (Math.min(...X) < vb[0] - 0.01 || Math.min(...Y) < vb[1] - 0.01 || Math.max(...X) > vb[0] + vb[2] + 0.01 || Math.max(...Y) > vb[1] + vb[3] + 0.01) out.push(ex.id + ': ' + el.textContent);
      }
      host.remove();
    }
    return out;
  });
  assert.deepEqual(cut, []);
  assert.deepEqual(errors, []);
  await close();
});

// ------------------------------------------------------------ undo around drags, the wire tool, the arrow keys
// The drawing of the given items alone in the editor, nothing to undo or redo (parts by symbol name); view: the grid
// point at the top left and the zoom [gx, gy, px per mm], else fitted.
async function drawing(page, items, view) {
  await page.evaluate(([items, view]) => {
    const E = SE.ed;
    E.doc = SE.model.newDoc(); E.hist = []; E.redoStack = []; E.sel.clear(); E.drag = null;
    for (const it of items) {
      const o = JSON.parse(JSON.stringify(it));
      if (o.t === 'part') { o.sym = E.lib.symbols.find(s => s.name === it.sym).id; E.useSymbol(o.sym); o.r = o.r || 0; o.m = !!o.m; }
      E.doc.items.push(o);
    }
    E.changed('test');
    if (view) { E.view = { x: view[0] * SE.G, y: view[1] * SE.G, s: view[2] }; E.setView(); } else E.fit();
  }, [items, view || null]);
}
const part = (id, sym, x, y, more) => Object.assign({ t: 'part', id, sym, x, y, name: id }, more || {});
// The drawing and its history, to compare before and after.
const record = page => page.evaluate(() => ({ doc: JSON.stringify(SE.ed.doc), hist: SE.ed.hist.length, redo: SE.ed.redoStack.length, oldest: SE.ed.hist[0] || null }));
// A step made and undone: something to redo.
const redoOne = page => page.evaluate(() => { const E = SE.ed; E.checkpoint(); E.doc.title = 'one step'; E.changed('test'); E.undo(); return E.redoStack.length; });
// The real mouse pressed at screen point p and moved along the path: grid offsets from p (4 moves each), or a
// function (keys pressed while the button is down); let go at the end.
async function drag(page, p, path) {
  const [ax] = await screen(page, 0, 0), [bx] = await screen(page, 1, 0), s = bx - ax;
  await page.mouse.move(p[0], p[1]); await page.mouse.down();
  let cur = [0, 0];
  for (const d of path) {
    if (typeof d === 'function') { await d(); continue; }
    for (let i = 1; i <= 4; i++) await page.mouse.move(p[0] + (cur[0] + (d[0] - cur[0]) * i / 4) * s, p[1] + (cur[1] + (d[1] - cur[1]) * i / 4) * s);
    cur = d;
  }
  await page.mouse.up();
}
const handleAt = (page, h) => page.evaluate(h => { const r = document.querySelector(`[data-h="${h}"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, h);
const labelOf = (page, id) => page.evaluate(i => { const r = document.querySelector(`#drawing [data-id="${i}"][data-part="label"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, id);

test('the wire tool turns into a pin only from the side its lead leaves the part: from the far side the Z, never over its other pin', async () => {
  const { page, errors, close } = await open();
  const R = [part('R', 'Resistor', 22, 14)];
  await drawing(page, R, [5, 0, 10]);
  const st = await page.evaluate(() => ({ pins: SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R')), dirs: SE.model.pinsOf(SE.ed.doc, SE.model.byId(SE.ed.doc, 'R')).map(p => SE.ed.pinDir(p)) }));
  assert.deepEqual(st, { pins: [[22, 18], [22, 10]], dirs: ['v', 'v'] }, 'R upright: pins below and on top');
  // with the wire tool, real clicks: a leg on one side of R, then the pin on its other side (and, for the record, the
  // pin on the leg's side, which takes the single turn)
  const cases = [
    { clicks: [[10, 21], [18, 21], [22, 10]], other: [22, 18], what: 'a leg below R, to its top pin' },
    { clicks: [[10, 7], [18, 7], [22, 18]], other: [22, 10], what: 'a leg above R, to its bottom pin' },
    { clicks: [[30, 21], [26, 21], [22, 10]], other: [22, 18], what: 'a leg below R heading left, to its top pin' },
    { clicks: [[10, 6], [18, 6], [22, 10]], other: [22, 18], what: 'a leg above R, to its top pin', one: [[10, 6], [22, 6], [22, 10]] },
  ];
  for (const c of cases) {
    await drawing(page, R, [5, 0, 10]);
    await page.evaluate(() => SE.ed.setTool('wire'));
    for (const [gx, gy] of c.clicks) { const [x, y] = await screen(page, gx, gy); await page.mouse.click(x, y); await page.waitForTimeout(30); }
    const r = await page.evaluate(other => {
      const d = SE.ed.doc, M = SE.model, ws = d.items.filter(i => i.t === 'wire');
      const on = (w, p) => w.pts.some(q => SE.same(q, p)) || w.pts.some((q, i) => i < w.pts.length - 1 && M.onSegment(p, q, w.pts[i + 1]));
      return { open: !!SE.ed.wire, wires: ws.map(w => w.pts), otherOn: ws.some(w => on(w, other)), dotOnOther: M.junctions(d).some(j => SE.same(j.p, other)) };
    }, c.other);
    assert.equal(r.open, false, c.what + ': the wire ends on the pin');
    assert.equal(r.wires.length, 1, c.what + ': ' + JSON.stringify(r.wires));
    assert.deepEqual(r.wires[0][r.wires[0].length - 1], c.clicks[2], c.what);
    assert.equal(r.otherOn, false, `${c.what}: the wire runs over R's other pin, shorting R: ${JSON.stringify(r.wires[0])}`);
    assert.equal(r.dotOnOther, false, c.what + ': a junction dot on the other pin');
    if (c.one) assert.deepEqual(r.wires[0], c.one, c.what + ': on along the leg, one turn into the pin');
  }
  // the route itself (R alone in the drawing), from the far side of either pin: a Z into the pin from outside R, clear
  // of the other pin and of R's body
  await drawing(page, R, [5, 0, 10]);
  const rt = await page.evaluate(() => {
    const M = SE.model, cases = [[[[10, 21], [18, 21]], [22, 10], [22, 18]], [[[10, 7], [18, 7]], [22, 18], [22, 10]]];
    const B = M.bounds(SE.ed.doc, M.byId(SE.ed.doc, 'R'));
    return cases.map(([pts, c, other]) => {
      const r = SE.ed.routeTo({ pts }, c), P = [pts[1]].concat(r);
      const inBody = P.some((q, i) => i < P.length - 1 && [0, 1, 2, 3, 4].some(k => { const t = k / 4, x = q[0] + (P[i + 1][0] - q[0]) * t, y = q[1] + (P[i + 1][1] - q[1]) * t; return x > B[0] + 1e-6 && x < B[2] - 1e-6 && y > B[1] + 1e-6 && y < B[3] - 1e-6; }));
      return { bends: r.length - 1, end: r[r.length - 1], over: P.some(q => SE.same(q, other)) || P.some((q, i) => i < P.length - 1 && M.onSegment(other, q, P[i + 1])), inBody, lastLeg: P[P.length - 2][0] === c[0] ? 'v' : 'h' };
    });
  });
  assert.deepEqual(rt, [{ bends: 2, end: [22, 10], over: false, inBody: false, lastLeg: 'v' }, { bends: 2, end: [22, 18], over: false, inBody: false, lastLeg: 'v' }]);
  assert.deepEqual(errors, []);
  await close();
});

test('the wire tool never runs over another pin of a three-pin part, nor through its body: into a MOSFET, IGBT or thyristor from any side', async () => {
  const { page, errors, close } = await open();
  // a leg (two clicks) and then a pin: the cases rev3 found shorting the gate or the drain, and a sweep of every pin of
  // each part, turned and mirrored every way, from legs on every side
  const r = await page.evaluate(() => {
    const E = SE.ed, M = SE.model, same = SE.same, e = 1e-6;
    const on = (o, p, q) => M.onSegment(o, p, q) || same(o, p) || same(o, q);
    const inside = (p, q, B) => {
      if (Math.abs(p[1] - q[1]) < e) return p[1] > B[1] + e && p[1] < B[3] - e ? Math.max(0, Math.min(Math.max(p[0], q[0]), B[2]) - Math.max(Math.min(p[0], q[0]), B[0])) : 0;
      return p[0] > B[0] + e && p[0] < B[2] - e ? Math.max(0, Math.min(Math.max(p[1], q[1]), B[3]) - Math.max(Math.min(p[1], q[1]), B[1])) : 0;
    };
    const put = (name, r, m) => {
      const sym = E.lib.symbols.find(s => s.name === name).id;
      E.doc = M.newDoc(); E.useSymbol(sym);
      const it = { t: 'part', id: 'P', sym, x: 40, y: 40, r, m, name: 'P' };
      E.doc.items.push(it);
      return { pins: M.pinsOf(E.doc, it), B: M.bounds(E.doc, it) };
    };
    const check = (leg, c, pins, B) => {
      const route = E.routeTo({ pts: leg }, c), P = [leg[1]].concat(route);
      const short = P.some((q, i) => i < P.length - 1 && pins.some(o => !same(o, c) && on(o, q, P[i + 1])));
      const body = P.some((q, i) => i < P.length - 1 && inside(q, P[i + 1], B) > e);
      return { route, short, body, end: same(P[P.length - 1], c) };
    };
    const out = {};
    let p = put('MOSFET normally off', 0, false);
    out.source = check([[24, 39], [29, 39]], [41, 44], p.pins, p.B);
    out.gate = check([[45, 28], [45, 33]], [36, 42], p.pins, p.B);
    p = put('Thyristor', 1, false);
    const gate = p.pins[2];                          // anode, cathode, gate
    out.thyristorGate = Object.assign(check([[26, 25], [26, 30]], gate, p.pins, p.B), { dir: E.pinDir(gate) });
    // the sweep
    let n = 0, bad = [];
    for (const name of ['MOSFET normally off', 'IGBT 2', 'Thyristor', 'Triac']) for (let r = 0; r < 4; r++) for (const m of [false, true]) {
      const { pins, B } = put(name, r, m);
      for (const c of pins) for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let line = -8; line <= 8; line += 2) for (let along = -10; along <= 10; along += 4) {
        const horiz = d[1] === 0, last = horiz ? [c[0] + along, (horiz ? B[1] + B[3] : B[0] + B[2]) / 2 + line] : [(B[0] + B[2]) / 2 + line, c[1] + along];
        last[0] = Math.round(last[0]); last[1] = Math.round(last[1]);
        const prev = [last[0] - 5 * d[0], last[1] - 5 * d[1]];
        if (same(last, c) || inside(prev, last, B) > 0 || pins.some(q => on(q, prev, last)) || (last[0] >= B[0] && last[0] <= B[2] && last[1] >= B[1] && last[1] <= B[3])) continue;
        const x = check([prev, last], c, pins, B);
        n++;
        if (x.short || x.body || !x.end) bad.push(`${name} r${r}${m ? ' m' : ''} pin ${c} from ${JSON.stringify([prev, last])}: ${JSON.stringify(x.route)}`);
      }
    }
    return { out, n, bad: bad.slice(0, 5), nbad: bad.length };
  });
  assert.deepEqual({ short: r.out.source.short, body: r.out.source.body, end: r.out.source.end }, { short: false, body: false, end: true }, 'to the source past the gate: ' + JSON.stringify(r.out.source.route));
  assert.deepEqual({ short: r.out.gate.short, body: r.out.gate.body, end: r.out.gate.end }, { short: false, body: false, end: true }, 'to the gate past the drain: ' + JSON.stringify(r.out.gate.route));
  assert.equal(r.out.thyristorGate.dir, 'v', "a thyristor turned a quarter: its gate's lead points down");
  assert.deepEqual({ short: r.out.thyristorGate.short, body: r.out.thyristorGate.body }, { short: false, body: false }, JSON.stringify(r.out.thyristorGate.route));
  assert.ok(r.n > 3000, `${r.n} routes`);
  assert.deepEqual(r.bad, [], `${r.nbad} of ${r.n} routes short a pin or run through the body`);
  assert.deepEqual(errors, []);
  await close();
});

test('with a full history (300 steps), Escape or Ctrl+Z during a drag still cancels all of it, turns included, and keeps every old step and the redo list', async () => {
  const { page, errors, close } = await open();
  const items = [part('R', 'Resistor', 0, 4), part('R2', 'Resistor', 10, 4)];
  // n undo steps (each changes the drawing's title), then one of them undone if asked (something to redo)
  async function prep(n, undo) {
    await drawing(page, items);
    await page.evaluate(([n, undo]) => {
      const E = SE.ed;
      for (let i = 1; i <= n; i++) { E.checkpoint(); E.doc.title = 'step ' + i; }
      E.changed('test');
      if (undo) E.undo();
    }, [n, undo]);
    return record(page);
  }
  const r2 = async () => { const it = await item(page, 'R2'); return [it.x, it.y, it.r]; };
  const cases = [
    { n: 300, path: [[3, 0], [3, 2], () => page.keyboard.press('Escape'), [5, 2]], what: 'Escape' },
    { n: 300, path: [[3, 0], [3, 2], () => page.keyboard.press('Control+z'), [5, 2]], what: 'Ctrl+Z' },
    { n: 300, undo: true, path: [[2, 0], () => page.keyboard.press('r'), [4, 0], () => page.keyboard.press('Escape')], what: 'R, then Escape (history 299, one step to redo)' },
    { n: 300, path: [[2, 0], () => page.keyboard.press('r'), [4, 1], () => page.keyboard.press('h'), [5, 1], () => page.keyboard.press('Escape')], what: 'R and H, then Escape' },
    { n: 300, path: [[3, 2], [1, -1], [0, 0]], what: 'out and back' },
    { n: 300, undo: true, path: [[3, 2], [0, 0]], what: 'out and back (history 299, one step to redo)' },
  ];
  for (const c of cases) {
    const before = await prep(c.n, c.undo);
    assert.equal(before.hist, c.undo ? 299 : 300);
    await drag(page, await centre(page, 'R2'), c.path);
    assert.deepEqual(await r2(), [10, 4, 0], c.what + ': R2 back where it was');
    const after = await record(page);
    assert.deepEqual({ hist: after.hist, redo: after.redo }, { hist: before.hist, redo: before.redo }, c.what + ': the history as it was');
    assert.ok(after.oldest === before.oldest, c.what + ': the oldest step kept');
    assert.ok(after.doc === before.doc, c.what + ': the drawing exactly as it was');
  }
  assert.deepEqual(errors, []);
  await close();
});

test('Escape, Ctrl+Z during a drag and drags out and back (a label without a place of its own, a wire end next to a straight-through point) keep the redo list and leave nothing to undo', async () => {
  const { page, errors, close } = await open();
  const items = [part('R', 'Resistor', 0, 4), part('R2', 'Resistor', 10, 4),
    { t: 'wire', id: 'g', pts: [[4, 12], [8, 12], [8, 14], [8, 16]] }, { t: 'wire', id: 'f', pts: [[14, 12], [18, 12]] }];
  const cases = [
    { what: 'move R2, Escape', go: async () => drag(page, await centre(page, 'R2'), [[3, 0], [3, 2], () => page.keyboard.press('Escape'), [4, 2]]) },
    { what: 'move R2, Ctrl+Z', go: async () => drag(page, await centre(page, 'R2'), [[3, 0], [3, 2], () => page.keyboard.press('Control+z'), [4, 2]]) },
    { what: 'move R2 out and back', go: async () => drag(page, await centre(page, 'R2'), [[3, 2], [1, -1], [0, 0]]) },
    { what: 'label of R (no lo) out and back', go: async () => drag(page, await labelOf(page, 'R'), [[3, 2], [0, 0]]) },
    { what: 'label of R after a turn (lo null) out and back', prep: () => page.evaluate(() => { SE.ed.select(['R']); SE.ed.turnSel(1); SE.ed.turnSel(-1); SE.ed.select([]); SE.ed.hist = []; }), go: async () => drag(page, await labelOf(page, 'R'), [[3, 2], [0, 0]]) },
    { what: 'end of g (a straight-through point before it) out and back', prep: () => page.evaluate(() => SE.ed.select(['g'])), go: async () => drag(page, await handleAt(page, 'end:g:1'), [[3, 0], [3, 2], [0, 0]]) },
    { what: 'end of f out and back', prep: () => page.evaluate(() => SE.ed.select(['f'])), go: async () => drag(page, await handleAt(page, 'end:f:1'), [[0, 3], [0, 0]]) },
  ];
  for (const c of cases) {
    await drawing(page, items);
    if (c.prep) await c.prep();
    assert.equal(await redoOne(page), 1);
    const before = await record(page);
    await c.go();
    const after = await record(page);
    assert.deepEqual({ hist: after.hist, redo: after.redo }, { hist: before.hist, redo: before.redo }, c.what + ': nothing to undo, the step to redo still there');
    assert.ok(after.doc === before.doc, `${c.what}: the drawing exactly as it was\n${after.doc}\n${before.doc}`);
  }
  assert.deepEqual(errors, []);
  await close();
});

test('a corner handle dragged out and back on a part off the grid leaves it where it was; sized, it keeps its place off the grid', async () => {
  const { page, errors, close } = await open();
  await drawing(page, [part('P', 'Resistor', 10.5, 4)]);
  await page.mouse.click(...await centre(page, 'P'));
  assert.equal(await redoOne(page), 1);
  const before = await record(page);
  const h = await handleAt(page, 'ps:P:2');
  await drag(page, h, [[2, 2], [4, 4], [1, 1], [0, 0]]);
  let after = await record(page);
  assert.deepEqual([(await item(page, 'P')).x, after.hist, after.redo], [10.5, before.hist, 1], 'out and back');
  assert.ok(after.doc === before.doc, 'the drawing exactly as it was');
  // a wiggle of the handle
  await page.mouse.move(h[0], h[1]); await page.mouse.down();
  await page.mouse.move(h[0] + 2, h[1] + 2); await page.mouse.move(h[0], h[1]);
  await page.mouse.up();
  after = await record(page);
  assert.deepEqual([(await item(page, 'P')).x, after.hist, after.redo], [10.5, before.hist, 1], 'a wiggle');
  assert.ok(after.doc === before.doc, 'the drawing exactly as it was');
  // made larger: its origin moves in whole steps, still half a step off the grid
  await drag(page, h, [[2, 2], [4, 4]]);
  const p = await item(page, 'P');
  assert.ok(p.s > 1, JSON.stringify(p));
  assert.ok(Number.isInteger(p.x - 10.5) && Number.isInteger(p.y - 4), JSON.stringify(p));
  assert.deepEqual(errors, []);
  await close();
});

test('Escape or Ctrl+Z during a drag leaves a saved drawing marked as saved (and one with changes as changed)', async () => {
  const { page, errors, close } = await open();
  await drawing(page, [part('R', 'Resistor', 0, 4), part('R2', 'Resistor', 10, 4)]);
  await page.evaluate(() => SE.ed.load(JSON.parse(JSON.stringify(SE.ed.doc)), 'saved.json'));
  await page.waitForTimeout(150);                       // the load's fit runs on the next frame
  const st = () => page.evaluate(() => ({ dirty: !!SE.ed.dirty, title: document.title, x: SE.model.byId(SE.ed.doc, 'R2').x }));
  const saved = await st();
  assert.deepEqual([saved.dirty, saved.title.startsWith('•')], [false, false]);
  for (const key of ['Escape', 'Control+z']) {
    await drag(page, await centre(page, 'R2'), [[3, 0], [3, 2], () => page.keyboard.press(key), [4, 2]]);
    assert.deepEqual(await st(), saved, key);
  }
  // with changes not saved: still marked
  await page.evaluate(() => { SE.ed.select(['R']); SE.ed.nudge([0, -1]); SE.ed.select([]); });
  const changed = await st();
  assert.equal(changed.dirty, true);
  await drag(page, await centre(page, 'R2'), [[3, 0], () => page.keyboard.press('Escape')]);
  assert.deepEqual(await st(), changed);
  assert.deepEqual(errors, []);
  await close();
});

test('arrow keys that take a part across a wire move it as one drag does (it is not wired to what it passed); each press is an undo step; a run of presses ends with undo, another change or a click', async () => {
  const { page, errors, close } = await open();
  // R1 free above the wire from A to B; its pins 4 steps above and below its middle
  const items = [part('R1', 'Resistor', 10, 10), part('A', 'Terminal', 0, 20), part('B', 'Terminal', 20, 20), { t: 'wire', id: 'ab', pts: [[0, 20], [20, 20]] }];
  const st = () => page.evaluate(() => {
    const d = SE.ed.doc, M = SE.model, net = M.netsOf(d);
    return { y: M.byId(d, 'R1').y, wires: d.items.filter(i => i.t === 'wire').map(w => JSON.stringify(w.pts)), onAB: [0, 1].map(k => net('p:R1:' + k) === net('p:A:0')), hist: SE.ed.hist.length };
  });
  const press = async (key, n) => { for (let i = 0; i < n; i++) await page.keyboard.press(key); };
  // 18 presses down: past the wire, unconnected, as one drag over the same path
  await drawing(page, items);
  await page.mouse.click(...await centre(page, 'R1'));
  await press('ArrowDown', 18);
  const keys = await st();
  assert.deepEqual(keys, { y: 28, wires: ['[[0,20],[20,20]]'], onAB: [false, false], hist: 18 });
  await drawing(page, items);
  await drag(page, await centre(page, 'R1'), [[0, 9], [0, 18]]);
  assert.deepEqual(await st(), Object.assign({}, keys, { hist: 1 }), 'one drag');
  // the last press undone, then pressed again
  await drawing(page, items);
  await page.mouse.click(...await centre(page, 'R1'));
  await press('ArrowDown', 18);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await st(), Object.assign({}, keys, { y: 27, hist: 17 }), 'undone');
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await st(), keys, 'pressed again');
  // 7 presses in one run: the bottom pin passes over the wire (on it at the 6th) and is not wired to it
  await drawing(page, items);
  await page.mouse.click(...await centre(page, 'R1'));
  await press('ArrowDown', 6);
  assert.deepEqual((await st()).onAB, [true, false], 'the 6th press puts the pin on the wire');
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await st(), { y: 17, wires: ['[[0,20],[20,20]]'], onAB: [false, false], hist: 7 });
  // the same with another change after the 6th press (its value typed in), a click on R1, or R1 let go (Escape) and
  // selected again: the run has ended there, so where the 6th press put it stays connected
  for (const between of ['value', 'click', 'reselect']) {
    await drawing(page, items);
    await page.mouse.click(...await centre(page, 'R1'));
    await press('ArrowDown', 6);
    if (between === 'value') {
      const b = await page.locator('#props [data-k="value"]').boundingBox();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await page.keyboard.type('1k'); await page.keyboard.press('Enter');
    } else if (between === 'click') await page.mouse.click(...await centre(page, 'R1'));
    else { await page.keyboard.press('Escape'); await page.evaluate(() => SE.ed.select(['R1'])); }
    await page.keyboard.press('ArrowDown');
    const s = await st();
    assert.deepEqual([s.y, s.onAB], [17, [true, false]], between + ': ' + s.wires.join(' '));
  }
  // a pan between the presses (the middle button, the right button, Space and the left button) changes nothing: the
  // run goes on, and the 7th press leaves R1 unconnected as before
  for (const how of ['middle', 'right', 'space']) {
    await drawing(page, items);
    await page.mouse.click(...await centre(page, 'R1'));
    await press('ArrowDown', 6);
    const [x, y] = await screen(page, 4, 4), button = how === 'space' ? 'left' : how;
    assert.ok(await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('#canvas') && !e.closest('[data-id]')); }, [x, y]), 'the pan starts on the empty drawing');
    if (how === 'space') await page.keyboard.down(' ');
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + 40, y + 10, { steps: 4 });
    await page.mouse.up({ button });
    if (how === 'space') await page.keyboard.up(' ');
    const view = await page.evaluate(() => [SE.ed.view.x, SE.ed.view.y].map(v => +v.toFixed(2)));
    await page.keyboard.press('ArrowDown');
    assert.deepEqual(await st(), { y: 17, wires: ['[[0,20],[20,20]]'], onAB: [false, false], hist: 7 }, `${how} pan (view ${view})`);
  }
  assert.deepEqual(errors, []);
  await close();
});

test('the arrows in an empty Size or Line width field step from what it shows: each part from its own size, a line from the drawing\'s width', async () => {
  const { page, errors, close } = await open();
  await drawing(page, [part('A', 'Resistor', 0, 4), part('B', 'Resistor', 10, 4, { s: 1.5 }), { t: 'wire', id: 'W', pts: [[0, 12], [10, 12]] }]);
  const field = k => page.locator(`#props [data-k="${k}"]`);
  const into = async k => { const b = await field(k).boundingBox(); await page.mouse.click(b.x + 12, b.y + b.height / 2); };
  const sizes = () => page.evaluate(() => ['A', 'B'].map(id => SE.model.byId(SE.ed.doc, id).s || 1));
  await page.evaluate(() => SE.ed.select(['A', 'B']));
  assert.deepEqual([await field('size').inputValue(), await field('size').getAttribute('placeholder')], ['', '100'], 'sizes differ: the field is empty');
  const hist = await page.evaluate(() => SE.ed.hist.length);
  await into('size');
  await page.keyboard.press('ArrowUp');
  assert.deepEqual(await sizes(), [1.25, 1.75], 'ArrowUp: each a quarter larger');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  assert.deepEqual(await sizes(), [0.75, 1.25], 'ArrowDown twice: each a quarter smaller twice');
  assert.equal(await page.evaluate(() => SE.ed.hist.length), hist + 1, 'one undo step for the field');
  // a wire at the drawing's width (the field empty, its placeholder the width)
  await page.evaluate(() => SE.ed.select(['W']));
  assert.deepEqual([await field('line').inputValue(), await field('line').getAttribute('placeholder')], ['', '0.265']);
  await into('line');
  await page.keyboard.press('ArrowUp');
  assert.deepEqual([(await item(page, 'W')).w, await field('line').inputValue()], [0.3, '0.3'], 'ArrowUp from 0.265');
  await page.keyboard.press('ArrowDown');
  assert.equal((await item(page, 'W')).w, 0.25);
  // a part at the symbols' width
  await page.evaluate(() => SE.ed.select(['A']));
  await into('line');
  await page.keyboard.press('ArrowDown');
  assert.equal((await item(page, 'A')).sw, 0.25, 'ArrowDown from 0.265');
  assert.deepEqual(errors, []);
  await close();
});

test('the mouse on an empty Size or Line width field steps from what it shows too: its arrows (pressed or held) and the wheel', async () => {
  const { page, errors, close } = await open();
  const items = [part('A', 'Resistor', 0, 4), part('B', 'Resistor', 10, 4, { s: 1.5 }), { t: 'wire', id: 'W', pts: [[0, 12], [10, 12]] }];
  const field = k => page.locator(`#props [data-k="${k}"]`);
  // the field's arrows sit at the right end of its content box; the upper half steps up
  const arrow = async (k, dir) => {
    const [x, y] = await field(k).evaluate((n, dir) => {
      const r = n.getBoundingClientRect(), c = getComputedStyle(n);
      return [r.right - parseFloat(c.borderRightWidth) - parseFloat(c.paddingRight) - 7, r.top + r.height * (dir > 0 ? 0.3 : 0.7)];
    }, dir);
    return [x, y];
  };
  const press = async (k, dir, hold = 0) => { const [x, y] = await arrow(k, dir); await page.mouse.move(x, y); await page.waitForTimeout(60); await page.mouse.down(); await page.waitForTimeout(hold || 20); await page.mouse.up(); };
  const sizes = () => page.evaluate(() => ['A', 'B'].map(id => SE.model.byId(SE.ed.doc, id).s || 1));
  const both = () => page.evaluate(() => SE.ed.select(['A', 'B']));
  await drawing(page, items); await both();
  const hist = await page.evaluate(() => SE.ed.hist.length);
  await press('size', 1);
  assert.deepEqual([await sizes(), await field('size').inputValue()], [[1.25, 1.75], ''], 'its up arrow: each a quarter larger, and the field still empty');
  await press('size', -1); await press('size', -1);
  assert.deepEqual(await sizes(), [0.75, 1.25], 'its down arrow twice');
  assert.equal(await page.evaluate(() => SE.ed.hist.length), hist + 1, 'one undo step for the field');
  // held down: every step goes the same way
  await drawing(page, items); await both();
  await page.evaluate(() => { const f = SE.ed.sizeSel; window.__n = 0; SE.ed.sizeSel = (...a) => { window.__n++; return f(...a); }; });
  await press('size', 1, 900);
  const n = await page.evaluate(() => window.__n), held = await sizes();
  assert.ok(n >= 1, 'it stepped');
  assert.deepEqual(held, [Math.min(8, 1 + 0.25 * n), Math.min(8, 1.5 + 0.25 * n)], `${n} steps, all up`);
  // the wheel on the field (in it to type)
  await drawing(page, items); await both();
  let b = await field('size').boundingBox();
  await page.mouse.click(b.x + 12, b.y + b.height / 2);
  await page.mouse.wheel(0, -100); await page.waitForTimeout(100);
  assert.deepEqual([await sizes(), await field('size').inputValue()], [[1.25, 1.75], ''], 'the wheel up');
  await page.mouse.wheel(0, 100); await page.waitForTimeout(100);
  await page.keyboard.press('Tab');
  assert.deepEqual(await sizes(), [1, 1.5], 'the wheel down, and the field left');
  // a wire at the drawing's width: its arrows and the wheel from 0.265; a press in the field leaves it empty
  for (const how of ['arrow', 'wheel', 'in']) {
    await drawing(page, items);
    await page.evaluate(() => SE.ed.select(['W']));
    if (how === 'arrow') await press('line', 1);
    else {
      b = await field('line').boundingBox();
      await page.mouse.click(b.x + 12, b.y + b.height / 2);
      if (how === 'wheel') { await page.mouse.wheel(0, -100); await page.waitForTimeout(100); }
    }
    assert.deepEqual([(await item(page, 'W')).w, await field('line').inputValue()], how === 'in' ? [undefined, ''] : [0.3, '0.3'], how);
  }
  assert.deepEqual(errors, []);
  await close();
});
