// Opening PLECS and LTspice schematics in the editor: the Open button, files dropped on the drawing, the sheet
// chooser, the summary with its symbol files, and that the imported file itself is never the one saved to.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { browserFor, doc } = require('./_page.js');

const open = browserFor(test);
const FIX = path.join(__dirname, '..', 'fixtures');
const fix = f => path.join(FIX, f);
// Without the file picker of its own (which a test cannot answer), the editor asks with a plain file input
const page = o => open(Object.assign({ context: ctx => ctx.addInitScript(() => { delete window.showOpenFilePicker; delete Window.prototype.showOpenFilePicker; }) }, o));
async function choose(p, press, files) {
  const [c] = await Promise.all([p.waitForEvent('filechooser'), press()]);
  await c.setFiles(files.map(fix));
}
const openFiles = (p, ...files) => choose(p, () => p.click('[data-cmd="open"]'), files);
const drop = (p, files) => p.evaluate(list => {
  const dt = new DataTransfer();
  for (const [name, data] of list) dt.items.add(new File([data], name));
  const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: 700, clientY: 400 };
  document.getElementById('canvas').dispatchEvent(new DragEvent('drop', at));
}, files.map(f => [f, /\.json$/.test(f) ? JSON.stringify({ format: 'amca-schematic-editor', version: 1, items: [{ t: 'text', id: 't', x: 10, y: 10, text: 'theirs' }] }) : fs.readFileSync(fix(f), 'utf8')]));
const framed = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => r())));      // the view of a new drawing is set in a frame
const toast = (p, re) => p.waitForFunction(s => new RegExp(s).test(document.body.innerText), re.source);
const state = p => p.evaluate(() => ({ dirty: SE.ed.dirty, name: SE.ed.fileName, handle: SE.ed.fileHandle, title: document.title, dialog: document.getElementById('dlg').open }));
const names = d => d.items.filter(i => i.t === 'part' && i.name).map(i => i.name.replace(/[_{}]/g, '')).sort();

test('an LTspice schematic opens as a drawing with the sheet’s symbols', async () => {
  const { page: p, errors, close } = await page();
  await openFiles(p, 'buck.asc');
  await toast(p, /Imported buck\.asc: 6 parts\. 1 SPICE directive left out/);
  const d = await doc(p), s = await state(p);
  assert.deepEqual(names(d).filter(n => /\d$/.test(n)), ['C1', 'D1', 'L1', 'M1', 'R1', 'V1']);
  const of = n => d.symbols[d.items.find(i => i.name === n).sym].name;
  assert.match(of('L_1'), /Inductor/); assert.match(of('C_1'), /Capacitor/); assert.match(of('M_1'), /MOSFET/);
  assert.deepEqual([s.dirty, s.name, s.handle, s.dialog], [true, 'buck', null, false], 'in no file yet: Save asks for a new one');
  assert.ok(await p.evaluate(() => SE.exporter.baseName()) === 'buck');
  // it is a drawing like any other: a part moves with its wires, and one undo takes that back
  const before = JSON.stringify(d.items);
  await p.evaluate(() => { const E = SE.ed, it = E.doc.items.find(i => i.name === 'C_1'); E.sel = new Set([it.id]); E.emit('sel'); });
  await p.focus('#canvas'); await p.keyboard.press('ArrowDown');
  assert.notEqual(JSON.stringify((await doc(p)).items), before);
  await p.keyboard.press('Control+z');
  assert.equal(JSON.stringify((await doc(p)).items), before);
  assert.deepEqual(errors, []);
  await close();
});

test('a symbol LTspice keeps in a file of its own: a box, until its .asy file is added', async () => {
  const { page: p, errors, close } = await page();
  await openFiles(p, 'chip.asc');
  await p.waitForSelector('#dlg button[value="asy"]');
  assert.match(await p.textContent('#dlg'), /MyChip is drawn as a box.*MyChip\.asy/s);
  await choose(p, () => p.click('#dlg button[value="asy"]'), ['MyChip.asy']);
  await toast(p, /Imported chip\.asc: 1 part\./);
  const d = await doc(p), chip = d.items.find(i => i.name === 'U_1');
  assert.ok(d.symbols[chip.sym].markup.includes('>VOUT<'));
  assert.equal((await state(p)).dialog, false);
  assert.deepEqual(errors, []);
  await close();
});

test('a PLECS model with subsystems asks which sheet', async () => {
  const { page: p, errors, close } = await page();
  await openFiles(p, 'buck.plecs');
  await p.waitForSelector('#shPick');
  assert.deepEqual((await p.$$eval('#shPick option', o => o.map(x => x.textContent.trim()))), ['Top level (7 parts)', 'PWM control (5 parts)']);
  await p.click('#dlg button:text("Cancel")');
  assert.equal((await doc(p)).items.length, 0, 'cancelled: the drawing stays as it was');
  await openFiles(p, 'buck.plecs');
  await p.waitForSelector('#shPick'); await p.keyboard.press('Enter');
  await toast(p, /Imported buck\.plecs: 7 parts\./);
  assert.ok(names(await doc(p)).includes('Q1'));
  assert.equal((await state(p)).name, 'buck');
  await p.evaluate(() => { SE.ed.dirty = false; });
  await openFiles(p, 'buck.plecs');
  await p.waitForSelector('#shPick'); await p.selectOption('#shPick', '1'); await p.click('#dlg .primary');
  await p.waitForFunction(() => SE.ed.fileName === 'buck - PWM control');
  assert.deepEqual(names(await doc(p)), ['Gain', 'Sum', 'Vref', 's', 'v'].sort());
  assert.deepEqual(errors, []);
  await close();
});

test('files dropped on the drawing: the schematic with its symbol files, a drawing with changes asked about first', async () => {
  const { page: p, errors, close } = await page();
  await drop(p, ['MyChip.asy', 'chip.asc']);
  await toast(p, /Imported chip\.asc: 1 part\./);
  assert.ok(Object.values((await doc(p)).symbols).some(s => s.markup.includes('>VOUT<')));
  await drop(p, ['buck.asc']);
  await p.waitForSelector('#dlg button[value="discard"]');
  await p.click('#dlg button:text("Cancel")');
  assert.deepEqual(names(await doc(p)).filter(n => /\d$/.test(n)), ['U1']);
  await drop(p, ['buck.asc']);
  await p.waitForSelector('#dlg button[value="discard"]'); await p.click('#dlg button[value="discard"]');
  await toast(p, /Imported buck\.asc/);
  await drop(p, ['MyChip.asy']);
  await toast(p, /MyChip\.asy is an LTspice symbol/);
  assert.ok(names(await doc(p)).includes('M1'), 'the drawing stays');
  assert.deepEqual(errors, []);
  await close();
});

test('a file that is none of these says so, and leaves the drawing', async () => {
  const { page: p, errors, close } = await page();
  await p.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['-----BEGIN PGP MESSAGE-----'], 'mail.asc'));
    document.getElementById('canvas').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await toast(p, /Could not import mail\.asc: it is not a PLECS or an LTspice schematic/);
  assert.equal((await doc(p)).items.length, 0);
  assert.deepEqual(errors, []);
  await close();
});

test('the name of a block is dragged by itself, its value stays in it; turned, the names stay on their side', async () => {
  const { page: p, errors, close } = await page();
  await openFiles(p, 'buck.plecs');
  await p.waitForSelector('#shPick'); await p.selectOption('#shPick', '1'); await p.click('#dlg .primary');
  await p.waitForFunction(() => SE.ed.fileName === 'buck - PWM control');
  await framed(p);
  const at = (id, line) => p.evaluate(([id, line]) => { const r = document.querySelector(`#drawing text[data-id="${id}"] tspan[data-line="${line}"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [id, line]);
  const part = async n => (await doc(p)).items.find(i => i.name === n);
  const drag = async (from, dx, dy) => { await p.mouse.move(from[0], from[1]); await p.mouse.down(); await p.mouse.move(from[0] + dx / 2, from[1] + dy / 2, { steps: 3 }); await p.mouse.move(from[0] + dx, from[1] + dy, { steps: 3 }); await p.mouse.up(); };
  const c = await part('Vref'), name = await at(c.id, 'name'), value = await at(c.id, 'value');
  await drag(name, -60, 30);
  const name2 = await at(c.id, 'name'), value2 = await at(c.id, 'value'), c2 = await part('Vref');
  assert.ok(Math.abs(name2[0] - name[0] + 60) < 12 && Math.abs(name2[1] - name[1] - 30) < 12, `${name} -> ${name2}`);
  assert.deepEqual([value2.map(Math.round), c2.x, c2.y], [value.map(Math.round), c.x, c.y]);
  await drag(value2, -80, 0);
  const c3 = await part('Vref');
  assert.ok(c3.x < c.x, 'dragged by its value, the block moves');
  assert.deepEqual(c3.lo, c2.lo);
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z');
  // the value is in the middle of its block, not of the block with its lead
  const off = await p.evaluate(id => { const it = SE.model.byId(SE.ed.doc, id), s = SE.ed.doc.symbols[it.sym], b = SE.render.labelBlocks(SE.ed.doc, it).find(k => k.lines[0].k === 'value'); return b.x / SE.G - it.x - (s.inner[0] + s.inner[2]) / 2; }, c.id);
  assert.ok(Math.abs(off) < 1e-6);
  // mirrored and turned, a port's name is still away from its wire
  const side = async n => (await part(n)).ls, before = [await side('v'), await side('s')];
  assert.deepEqual(before, ['left', 'right']);
  await p.focus('#canvas'); await p.keyboard.press('Control+a'); await p.keyboard.press('h');
  assert.deepEqual([await side('v'), await side('s')], ['right', 'left']);
  await p.keyboard.press('r');
  assert.deepEqual([await side('v'), await side('s')], ['below', 'above']);
  await p.keyboard.press('v');
  assert.deepEqual([await side('v'), await side('s')], ['above', 'below']);
  assert.deepEqual(errors, []);
  await close();
});

test('what is not opened or not used is said', async () => {
  const { page: p, errors, close } = await page();
  await openFiles(p, 'buck.asc', 'buck.plecs');
  await toast(p, /Imported buck\.asc: 6 parts.*not opened: buck\.plecs/);
  await p.evaluate(() => { SE.ed.dirty = false; });
  const put = files => p.evaluate(list => {
    const dt = new DataTransfer();
    for (const [name, data] of list) dt.items.add(new File([data], name));
    document.getElementById('canvas').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, files);
  const chip = fs.readFileSync(fix('chip.asc'), 'utf8'), asy = fs.readFileSync(fix('MyChip.asy'), 'utf8');
  await put([['chip.asc', chip], ['MyChip.asy', 'import graph;\nsize(100);\n']]);
  await p.waitForSelector('#dlg button[value="asy"]');
  assert.match(await p.textContent('#dlg'), /MyChip\.asy is not an LTspice symbol and was left out/);
  await p.click('#dlg .primary');
  const d = await doc(p), chipOf = d.items.find(i => i.name === 'U_1');
  assert.equal(d.symbols[chipOf.sym].pins.length, 4, 'still a box with its connections');
  await p.evaluate(() => { SE.ed.dirty = false; });
  await put([['chip.asc', chip], ['Other.asy', asy]]);
  await p.waitForSelector('#dlg button[value="asy"]');
  assert.match(await p.textContent('#dlg'), /Other\.asy is not used by this schematic/);
  assert.deepEqual(errors, []);
  await close();
});

test('a block’s own name stands in it: it is edited there, and what is pressed on it moves the block', async () => {
  const { page: p, errors, close } = await page();
  const model = fs.readFileSync(fix('buck.plecs'), 'utf8').replace(/(Name\s+"PWM\\ncontrol"[\s\S]*?LabelPosition) south/, '$1 none');
  await p.evaluate(text => {
    const dt = new DataTransfer(); dt.items.add(new File([text], 'inside.plecs'));
    document.getElementById('canvas').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, model);
  await p.waitForSelector('#shPick'); await p.click('#dlg .primary');
  await p.waitForFunction(() => SE.ed.fileName === 'inside');
  await framed(p);
  const block = async () => (await doc(p)).items.find(i => i.t === 'part' && i.ni);
  const b = await block(), at = () => p.evaluate(id => { const r = document.querySelector(`#drawing text[data-id="${id}"] tspan[data-line="name"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, b.id);
  assert.equal(b.name, 'PWM\ncontrol');
  let q = await at();
  await p.mouse.move(q[0], q[1]); await p.mouse.down(); await p.mouse.move(q[0] - 30, q[1], { steps: 3 }); await p.mouse.move(q[0] - 60, q[1], { steps: 3 }); await p.mouse.up();
  const moved = await block();
  assert.ok(moved.x < b.x && !moved.lo, 'the block moved, its name in it');
  q = await at();
  await p.mouse.dblclick(q[0], q[1]);
  await p.waitForSelector('textarea.inplace');
  assert.equal(await p.inputValue('textarea.inplace'), 'PWM\ncontrol');
  await p.keyboard.type('Modulator'); await p.keyboard.press('Enter');
  assert.equal((await block()).name, 'Modulator');
  const shown = await p.evaluate(() => [document.getElementById('drawing').textContent.includes('Modulator'), /PWM/.test(document.getElementById('drawing').textContent)]);
  assert.deepEqual(shown, [true, false]);
  // in the properties, a name of two lines is on two, and stays so when it is typed in; the hint says what a drag does
  await p.keyboard.press('Control+z');
  const F = '#props textarea[data-k="name"]';
  assert.equal(await p.inputValue(F), 'PWM\ncontrol');
  assert.match(await p.textContent('#props'), /Its label is written in it and moves with it\./);
  await p.focus(F); await p.keyboard.press('Control+End'); await p.keyboard.type('ler');
  assert.equal((await block()).name, 'PWM\ncontroller');
  await p.keyboard.press('Enter');
  assert.equal((await block()).name, 'PWM\ncontroller', 'an empty last line is none');
  // a part whose label is beside it: the hint as ever, its name in a plain field
  await p.evaluate(() => { const E = SE.ed, it = E.doc.items.find(i => i.t === 'part' && i.name && !i.name.includes('\n') && !i.ni && !i.vi); E.sel = new Set([it.id]); E.emit('sel'); });
  assert.match(await p.textContent('#props'), /Drag the label to move it\./);
  assert.equal(await p.locator('#props input[data-k="name"]').count(), 1);
  assert.deepEqual(errors, []);
  await close();
});

test('a drawing with a symbol file beside it opens; a symbol file alone asks nothing', async () => {
  const { page: p, errors, close } = await page();
  const saved = JSON.stringify(await p.evaluate(() => Object.assign(SE.model.newDoc(), { items: [{ t: 'text', id: 't1', x: 5, y: 5, text: 'mine' }] })));
  const asy = fs.readFileSync(fix('MyChip.asy'), 'utf8');
  const put = files => p.evaluate(list => {
    const dt = new DataTransfer();
    for (const [name, data] of list) dt.items.add(new File([data], name));
    document.getElementById('canvas').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, files);
  await put([['MyChip.asy', asy], ['a.schematic.json', saved]]);
  await toast(p, /Opened a\.schematic\.json.*not opened: MyChip\.asy/);
  assert.equal((await doc(p)).items[0].text, 'mine');
  await p.evaluate(() => { SE.ed.dirty = true; });
  await put([['MyChip.asy', asy]]);
  await toast(p, /MyChip\.asy is an LTspice symbol/);
  assert.equal((await state(p)).dialog, false);
  assert.deepEqual(errors, []);
  await close();
});

test('what is commented out in a PLECS model is grey, and the summary says so', async () => {
  const { page: p, errors, close } = await page();
  const model = fs.readFileSync(fix('buck.plecs'), 'utf8').replace(/(Name\s+"R1"\s+Show\s+on)/, '$1\n      CommentOut DisabledOpenCircuit');
  await p.evaluate(text => {
    const dt = new DataTransfer(); dt.items.add(new File([text], 'off.plecs'));
    document.getElementById('canvas').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, model);
  await p.waitForSelector('#shPick'); await p.click('#dlg .primary');
  await toast(p, /1 component is commented out in the model and drawn in grey\./);
  const grey = (await doc(p)).items.filter(i => i.t === 'part' && i.color).map(i => [i.name, i.color, i.labelColor]);
  assert.deepEqual(grey, [['R_1', '@muted', '@muted']]);
  assert.deepEqual(errors, []);
  await close();
});

test('a question asked in the frame in which the one before was closed waits for its own answer', async () => {
  const { page: p, errors, close } = await page();
  await openFiles(p, 'buck.asc');
  await toast(p, /Imported buck\.asc/);
  // a file dropped again right after Cancel, as on a slow PC: before the browser has said that the first one is closed
  await drop(p, ['chip.asc']);
  await p.waitForSelector('#dlg button[value="discard"]');
  await p.evaluate(text => {
    [...document.querySelectorAll('#dlg button')].find(b => b.textContent === 'Cancel').click();
    const dt = new DataTransfer(); dt.items.add(new File([text], 'again.asc'));
    document.getElementById('canvas').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, fs.readFileSync(fix('buck.asc'), 'utf8'));
  await p.waitForSelector('#dlg button[value="discard"]'); await p.click('#dlg button[value="discard"]');
  await p.waitForFunction(() => SE.ed.fileName === 'again', null, { timeout: 5000 });
  // each has its own answer, and what belongs to the export dialog ends with it, not with the one before
  const got = await p.evaluate(async () => {
    const dlg = document.getElementById('dlg'), H = '<div class="foot"><button value="a">A</button><button value="b">B</button></div>';
    const until = (is, what) => new Promise((yes, no) => { const t0 = Date.now(), look = () => (is() ? yes() : Date.now() - t0 > 10000 ? no(new Error('never: ' + what)) : requestAnimationFrame(look)); look(); });
    const shown = () => until(() => dlg.open, 'a dialog');
    const press = v => dlg.querySelector(`button[value="${v}"]`).click(), out = [];
    const one = SE.ui.dialog(H); press('a'); const two = SE.ui.dialog(H);
    out.push(await one); await shown(); press('b'); out.push(await two);
    // the first one's answer opens another: that one first, then the one asked for meanwhile
    let next = null; SE.ui.dialog(H).then(() => { next = SE.ui.dialog(H.replace('>A<', '>Next<')); }); press('a');
    const last = SE.ui.dialog(H.replace('>A<', '>Last<')), first = () => dlg.querySelector('button').textContent;
    await until(() => next, 'the next one');
    await shown(); out.push(first()); press('a'); out.push(await next);
    await shown(); out.push(first()); press('b'); out.push(await last);
    const three = SE.ui.dialog(H); press('a'); SE.exporter.dialog();
    await three; await shown();
    const m = document.getElementById('xMargin'), size = () => document.getElementById('xInfo').textContent, was = size();
    m.value = 40; m.dispatchEvent(new Event('input', { bubbles: true }));
    out.push(size() !== was);
    document.getElementById('xCancel').click();
    return out;
  });
  assert.deepEqual(got, ['a', 'b', 'Next', 'a', 'Last', 'b', true]);
  assert.deepEqual(errors, []);
  await close();
});

test('what is drawn while a file is still being read is not lost without a question', async () => {
  const { page: p, errors, close } = await page();
  // a file that takes long to read, as one that is only in the cloud: until the test lets it go
  await p.evaluate(() => {
    window.gates = [];
    const slow = f => function () { return new Promise(r => gates.push(r)).then(() => f.call(this)); };
    for (const k of ['text', 'arrayBuffer']) File.prototype[k] = slow(Blob.prototype[k]);
  });
  const draw = t => p.evaluate(t => { const E = SE.ed; E.checkpoint(); E.doc.items.push({ t: 'text', id: SE.uid(), x: 10, y: 10, text: t }); E.changed('test'); }, t);
  const texts = async () => (await doc(p)).items.filter(i => i.t === 'text').map(i => i.text);
  const read = async () => { await p.waitForFunction(() => gates.length); await p.evaluate(() => { while (gates.length) gates.pop()(); }); };
  await p.evaluate(() => { SE.ed.load(SE.model.newDoc(), ''); });
  await drop(p, ['buck.asc']);
  await p.waitForFunction(() => gates.length);
  await draw('mine');
  await read();
  await p.waitForSelector('#dlg button[value="discard"]'); await p.click('#dlg button:text("Cancel")');
  assert.deepEqual([await texts(), await p.evaluate(() => document.getElementById('dlg').open)], [['mine'], false]);
  // nothing drawn meanwhile: no question but the one before the read
  await drop(p, ['buck.asc']);
  await p.waitForSelector('#dlg button[value="discard"]'); await p.click('#dlg button[value="discard"]');
  await read();
  await toast(p, /Imported buck\.asc/);
  assert.equal((await state(p)).dialog, false);
  // the same for a drawing
  await p.evaluate(() => { SE.ed.load(SE.model.newDoc(), ''); });
  await drop(p, ['other.schematic.json']);
  await p.waitForFunction(() => gates.length);
  await draw('mine too');
  await read();
  await p.waitForSelector('#dlg button[value="discard"]'); await p.click('#dlg button[value="discard"]');
  await p.waitForFunction(() => SE.ed.fileName === 'other.schematic.json');
  assert.deepEqual(await texts(), ['theirs']);
  assert.deepEqual(errors, []);
  await close();
});
