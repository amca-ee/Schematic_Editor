// Editing text where it is drawn (a double-click on a text, a box, an arrow's label or a part opens an edit box over
// it; Enter keeps it, Shift+Enter starts a new line, Escape leaves it as it was, a click elsewhere keeps it), and the
// arrow: one plain kind, no voltage or current setting. Real mouse and keys; Edge by default (PW_CHANNEL=chromium for
// Playwright's own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, screen, centre, item, circuit } = require('./_page');

const open = browserFor(test);

// Items put into the drawing by the script, nothing selected, all in view.
const put = (page, items) => page.evaluate(list => {
  const E = SE.ed;
  for (const it of list) E.doc.items.push(it);
  E.changed('test'); E.select([]); E.fit();
}, items);
// The centre of what the drawing shows for a selector (on screen).
const mid = (page, sel) => page.evaluate(s => {
  const r = document.querySelector(s).getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}, sel);
// The edit box over the drawing, if one is open: its value, where it is, whether it has the keys.
const editBox = page => page.evaluate(() => {
  const n = document.querySelector('textarea.inplace');
  if (!n || n.hidden) return null;
  const r = n.getBoundingClientRect();
  return { value: n.value, focused: document.activeElement === n, rect: [r.x, r.y, r.x + r.width, r.y + r.height] };
});
const steps = page => page.evaluate(() => SE.ed.hist.length);

test('double-clicking a text edits it where it is: Enter keeps it as one undo step, Escape leaves it, Shift+Enter starts a line', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'text', id: 'T1', x: 4, y: 6, text: 'U_{in}', italic: false }]);
    const at = await mid(page, '#drawing text[data-id="T1"]');
    const before = await steps(page);
    await page.mouse.dblclick(at[0], at[1]);
    let box = await editBox(page);
    assert.ok(box, 'an edit box opens');
    assert.equal(box.value, 'U_{in}', 'with the text as typed (its markup)');
    assert.ok(box.focused, 'and the keys');
    assert.ok(at[0] >= box.rect[0] && at[0] <= box.rect[2] && at[1] >= box.rect[1] && at[1] <= box.rect[3], 'over the text');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#drawing text[data-id="T1"]')).visibility), 'hidden',
      'the drawn text is hidden while it is edited');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('V_{out}');
    assert.equal((await item(page, 'T1')).text, 'V_{out}', 'the drawing has it as it is typed');
    assert.equal(await steps(page), before + 1, 'as one undo step');
    await page.keyboard.press('Enter');
    assert.equal(await editBox(page), null, 'Enter closes the box');
    assert.equal((await item(page, 'T1')).text, 'V_{out}');
    assert.equal(await steps(page), before + 1, 'one undo step');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#drawing text[data-id="T1"]')).visibility), 'visible');
    await page.keyboard.press('Control+z');
    assert.equal((await item(page, 'T1')).text, 'U_{in}', 'Ctrl+Z brings the old text back');
    // Escape: as it was, no step, the step undone still there to redo
    const n = await steps(page);
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.type('xyz');
    await page.keyboard.press('Escape');
    assert.equal(await editBox(page), null);
    assert.equal((await item(page, 'T1')).text, 'U_{in}');
    assert.equal(await steps(page), n, 'Escape adds no step');
    assert.equal(await page.evaluate(() => SE.ed.redoStack.length), 1, 'and keeps what there was to redo');
    assert.ok(await page.evaluate(() => SE.ed.sel.has('T1')), 'Escape leaves the text selected');
    // a second line
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('i_L');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'T1')).text, 'U_{in}\ni_L');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a text emptied in its edit box goes; a click elsewhere keeps what was typed', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'text', id: 'T1', x: 4, y: 6, text: 'first', italic: false }, { t: 'text', id: 'T2', x: 4, y: 14, text: 'second', italic: false }]);
    let at = await mid(page, '#drawing text[data-id="T1"]');
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.press('Control+a');
    await page.keyboard.type('changed');
    // a click on the empty page: the box closes and keeps it
    const [ex, ey] = await screen(page, 30, 30);
    await page.mouse.click(ex, ey);
    assert.equal(await editBox(page), null);
    assert.equal((await item(page, 'T1')).text, 'changed');
    at = await mid(page, '#drawing text[data-id="T2"]');
    const n = await steps(page);
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Enter');
    assert.equal(await item(page, 'T2'), null, 'an emptied text is deleted');
    assert.equal(await steps(page), n + 1, 'in one step');
    await page.keyboard.press('Control+z');
    assert.equal((await item(page, 'T2')).text, 'second');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the Text tool opens an edit box where you click: what you type becomes the text, nothing if you type nothing', async () => {
  const { page, errors, close } = await open();
  try {
    // two texts far apart: the view (fitted to them) holds the points clicked below
    await put(page, [{ t: 'text', id: 'T0', x: 0, y: 0, text: 'corner', italic: false }, { t: 'text', id: 'T9', x: 32, y: 28, text: 'far', italic: false }]);
    assert.ok(await page.evaluate(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return r.width > 0; }));
    const count = () => page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'text').length);
    await page.keyboard.press('t');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'text');
    const [x, y] = await screen(page, 8, 10);
    const n = await steps(page);
    await page.mouse.click(x, y);
    let box = await editBox(page);
    assert.ok(box && box.focused, 'an edit box opens at the click');
    assert.equal(box.value, '');
    await page.keyboard.type('Hello');
    await page.keyboard.press('Enter');
    const made = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'text' && i.text === 'Hello').map(i => ({ id: i.id, x: i.x, y: i.y })));
    assert.equal(made.length, 1);
    assert.deepEqual([made[0].x, made[0].y], [8, 10], 'where it was clicked (on the grid)');
    assert.deepEqual(await page.evaluate(() => [...SE.ed.sel]), [made[0].id], 'selected');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'select');
    assert.equal(await steps(page), n + 1, 'one undo step');
    // typing nothing: nothing (Escape first: with one item selected, T edits that item's text)
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'text');
    const [x2, y2] = await screen(page, 20, 20);
    await page.mouse.click(x2, y2);
    assert.ok(await editBox(page));
    await page.keyboard.press('Escape');
    assert.equal(await editBox(page), null);
    assert.equal(await count(), 3, 'Escape adds no text');
    await page.keyboard.press('t');
    await page.mouse.click(x2, y2);
    await page.keyboard.press('Enter');
    assert.equal(await count(), 3, 'Enter with nothing typed adds none');
    assert.equal(await steps(page), n + 1);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('double-clicking a box, an arrow\'s label or a part edits its text, label or name in place', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await put(page, [
      { t: 'box', id: 'B1', x: 0, y: 12, w: 12, h: 6, text: 'Driver' },
      { t: 'arrow', id: 'A1', a: [20, 12], b: [20, 20], label: 'i_L' },
    ]);
    // the box
    let at = await centre(page, 'B1');
    await page.mouse.dblclick(at[0], at[1]);
    let box = await editBox(page);
    assert.equal(box && box.value, 'Driver');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Gate driver');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'B1')).text, 'Gate driver');
    // the arrow's label
    at = await mid(page, '#drawing [data-id="A1"] [data-part="label"]');
    await page.mouse.dblclick(at[0], at[1]);
    box = await editBox(page);
    assert.equal(box && box.value, 'i_L');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('i_{out}');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'A1')).label, 'i_{out}');
    // a part: its name, where its label goes; R typed is a letter, not a turn
    at = await centre(page, 'R2');
    await page.mouse.dblclick(at[0], at[1]);
    box = await editBox(page);
    assert.ok(box && box.focused);
    assert.equal(box.value, 'R_2');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('R_9');
    await page.keyboard.press('Enter');
    const r2 = await item(page, 'R2');
    assert.equal(r2.name, 'R_9');
    assert.equal(r2.r, 0, 'typing R did not turn it');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('an arrow is just an arrow: one Arrow tool, no voltage or current setting, U and I are no tools', async () => {
  const { page, errors, close } = await open();
  try {
    assert.deepEqual(await page.evaluate(() => ['voltage', 'current', 'arrow'].map(t => !!document.querySelector(`button[data-tool="${t}"]`))),
      [false, false, true], 'the toolbar has Arrow only');
    for (const k of ['u', 'i']) {
      await page.keyboard.press(k);
      assert.equal(await page.evaluate(() => SE.ed.tool), 'select', `${k} picks no tool`);
    }
    await page.keyboard.press('a');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'arrow');
    const [ax, ay] = await screen(page, 4, 4), [bx, by] = await screen(page, 4, 12);
    await page.mouse.move(ax, ay);
    await page.mouse.down();
    await page.mouse.move(bx, by, { steps: 5 });
    await page.mouse.up();
    const arrows = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'arrow').map(i => JSON.parse(JSON.stringify(i))));
    assert.equal(arrows.length, 1);
    assert.equal(arrows[0].kind, undefined, 'no kind');
    assert.equal(arrows[0].color, undefined, 'the line colour, as a wire');
    await page.evaluate(id => SE.ed.select([id]), arrows[0].id);
    assert.equal(await page.evaluate(() => !!document.querySelector('#props [data-k="kind"]')), false, 'no Kind in its properties');
    assert.ok(await page.evaluate(() => !!document.querySelector('#props [data-k="label"]')), 'a label it can have');
    assert.equal(await page.evaluate(() => /Voltage arrow|current arrow/i.test(document.body.innerHTML)), false, 'nothing speaks of voltage or current arrows');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('voltage and current arrows of a drawing made before keep their colours', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'arrow', id: 'AV', kind: 'voltage', a: [2, 2], b: [2, 8], label: 'U' }, { t: 'arrow', id: 'AI', kind: 'current', a: [8, 2], b: [14, 2], label: 'I' }]);
    const c = await page.evaluate(() => ['AV', 'AI'].map(id => document.querySelector(`#drawing [data-id="${id}"] path:not(.hit)`).style.stroke)
      .concat(['@voltage', '@current'].map(r => SE.schemes.color(SE.ed.doc, r))));
    const rgb = h => { const n = parseInt(h.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
    assert.equal(c[0], rgb(c[2]));
    assert.equal(c[1], rgb(c[3]));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

// ------------------------------------------------------------ the edit box and the rest of the editor
test('with an edit box open, a click in the properties does what it is for, and what was typed is kept', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'text', id: 'T1', x: 4, y: 6, text: 'abc', italic: false }, { t: 'box', id: 'B1', x: 0, y: 14, w: 12, h: 6, text: 'Driver' },
      { t: 'arrow', id: 'A1', a: [20, 4], b: [20, 12], label: '' }]);
    // a text: its Italic box, in one click
    let at = await mid(page, '#drawing text[data-id="T1"]');
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.press('Control+a');
    await page.keyboard.type('xyz');
    await page.click('#props input[data-k="italic"]');
    let t1 = await item(page, 'T1');
    assert.equal(t1.text, 'xyz', 'what was typed is kept');
    assert.equal(t1.italic, true, 'the click ticked Italic');
    // a box: its Text field takes the keys that follow, none of them is a shortcut
    at = await centre(page, 'B1');
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Gate');
    await page.click('#props textarea[data-k="text"]');
    await page.keyboard.press('End');
    await page.keyboard.type(' driver v');
    await page.keyboard.press('Backspace');
    const b1 = await item(page, 'B1');
    assert.ok(b1, 'the box is still there');
    assert.equal(b1.text, 'Gate driver ');
    assert.equal(b1.m || false, false, 'V mirrored nothing');
    // an arrow's label, then its colour: one click
    await page.evaluate(() => SE.ed.select(['A1']));
    await page.keyboard.press('t');
    assert.ok(await editBox(page), 'T opens the box for the selected arrow');
    await page.keyboard.type('U_{in}');
    await page.click('#props [data-v="@voltage"]');
    const a1 = await item(page, 'A1');
    assert.equal(a1.label, 'U_{in}');
    assert.equal(a1.color, '@voltage');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a new text being typed, then a click in its properties: the text is added and the click counts', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'text', id: 'T0', x: 0, y: 0, text: 'corner', italic: false }, { t: 'text', id: 'T9', x: 32, y: 28, text: 'far', italic: false }]);
    await page.keyboard.press('t');
    const [x, y] = await screen(page, 8, 10);
    await page.mouse.click(x, y);
    await page.keyboard.type('Hi');
    await page.click('#props input[data-k="italic"]');
    const st = await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'text').map(i => i.text + (i.italic ? ' (italic)' : '')));
    assert.deepEqual(st.sort(), ['Hi (italic)', 'corner', 'far']);
    assert.equal(await page.evaluate(() => SE.ed.tool), 'select');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('closing the window with an edit box open keeps what was typed', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'text', id: 'T1', x: 4, y: 6, text: 'abc', italic: false }]);
    const at = await mid(page, '#drawing text[data-id="T1"]');
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.press('Control+a');
    await page.keyboard.type('a long note');
    await page.reload();
    await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && SE.app && SE.app.ready === true);
    assert.equal((await item(page, 'T1')).text, 'a long note');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('another drawing opened while an edit box is open: the box goes, the new drawing is left as it is', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'text', id: 'T1', x: 4, y: 6, text: 'old drawing', italic: false }]);
    const at = await mid(page, '#drawing text[data-id="T1"]');
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.type(' typed');
    await page.evaluate(() => {
      const d = SE.model.newDoc();
      d.items = [{ t: 'text', id: 'T1', x: 4, y: 6, text: 'new file', italic: false }];
      SE.ed.load(d, 'other.json');
    });
    assert.equal(await editBox(page), null);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#drawing text[data-id="T1"]')).visibility), 'visible');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'T1')).text, 'new file');
    assert.equal(await page.evaluate(() => SE.ed.dirty), false);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a part\'s name and an arrow\'s label stay on one line: Shift+Enter ends them as Enter does, pasted lines are joined', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await put(page, [{ t: 'arrow', id: 'A1', a: [20, 12], b: [20, 20], label: 'i' }]);
    const at = await centre(page, 'R2');
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Enter');
    assert.equal(await editBox(page), null, 'Shift+Enter ends a name');
    assert.equal((await item(page, 'R2')).name, 'R_2');
    const lp = await mid(page, '#drawing [data-id="A1"] [data-part="label"]');
    await page.mouse.dblclick(lp[0], lp[1]);
    await page.fill('textarea.inplace', 'i_L\nflows');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'A1')).label, 'i_L flows');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the window losing the focus leaves the edit box open, to type on when it comes back', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'text', id: 'T1', x: 4, y: 6, text: 'abc', italic: false }]);
    const at = await mid(page, '#drawing text[data-id="T1"]');
    await page.mouse.dblclick(at[0], at[1]);
    await page.keyboard.type('µ');
    // what the browser does when another window comes to the front: a blur, the page no longer focused
    await page.evaluate(() => {
      const n = document.querySelector('textarea.inplace'), own = document.hasFocus;
      document.hasFocus = () => false;
      n.dispatchEvent(new FocusEvent('blur'));
      document.hasFocus = own;
    });
    assert.ok(await editBox(page), 'still open');
    await page.keyboard.type('s');
    assert.equal((await editBox(page)).value, 'µs', 'and typed on');
    assert.equal((await item(page, 'T1')).text, 'µs');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
