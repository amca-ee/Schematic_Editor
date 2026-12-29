// The window around the drawing: the toolbar on one row with its states, Help and the dialogs, the compact colour
// control and the rest of the properties panel, the right-click menu (also from the keys), the palette's search and
// keys, F6 and the empty drawing's cue. Real mouse and keys; Edge by default (PW_CHANNEL=chromium for Playwright's
// own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, centre, item, circuit } = require('./_page');

const open = browserFor(test);

// Items put into the drawing by the script, nothing selected, all in view.
const put = (page, items) => page.evaluate(list => {
  const E = SE.ed;
  for (const it of list) E.doc.items.push(it);
  E.changed('test'); E.select([]); E.fit();
}, items);
// A part of the library put into the drawing (its first symbol whose name matches).
const part = (page, id, re, x, y, more = {}) => page.evaluate(([id, re, x, y, more]) => {
  const E = SE.ed, s = E.lib.symbols.find(s => new RegExp(re).test(s.name));
  E.useSymbol(s.id);
  E.doc.items.push(Object.assign({ t: 'part', id, sym: s.id, x, y, r: 0, m: false, name: '' }, more));
  E.changed('test'); E.select([]); E.fit();
}, [id, re, x, y, more]);
const header = page => page.evaluate(() => {
  const h = document.querySelector('.top'), r = h.getBoundingClientRect();
  const kids = [...h.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect());
  return { height: r.height, rows: new Set(kids.map(k => Math.round((k.top + k.bottom) / 2 / 6))).size, right: Math.max(...kids.map(k => k.right)), width: innerWidth };
});
const swatches = (page, key) => page.evaluate(k => [...document.querySelectorAll(`#props [data-color="${k}"] .sw`)].filter(n => n.offsetParent).map(n => n.dataset.v), key);

test('the toolbar keeps to one row at 1280 and 1440 px, with a long version chip too; the library chip ends the status bar', async () => {
  const { page, errors, close } = await open();
  try {
    for (const w of [1280, 1440]) {
      await page.setViewportSize({ width: w, height: 800 });
      // what app.js shows when a release is out (its text as the tests of releases read it)
      await page.evaluate(() => { const b = document.getElementById('ver'); b.textContent = 'v0.2.0 · 0.3.0 installed: restart'; b.classList.add('new'); });
      const h = await header(page);
      assert.equal(h.rows, 1, `${w} px: one row of buttons`);
      assert.ok(h.height <= 40, `${w} px: ${h.height} px high`);
      assert.ok(h.right <= w, `${w} px: nothing beyond the window (${h.right})`);
      const ver = await page.evaluate(() => { const b = document.getElementById('ver'); return { text: b.textContent, title: b.title, cut: b.scrollWidth > b.clientWidth }; });
      assert.equal(ver.text, 'v0.2.0 · 0.3.0 installed: restart', 'the chip keeps its text');
      assert.equal(ver.cut, false, `${w} px: the chip shows all of it`);
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.brand b')).display === 'none'), w < 1360, 'the name hides on a narrow window');
    }
    // the library: quiet text at the end of the status bar, after the zoom
    const lib = await page.evaluate(() => {
      const b = document.getElementById('libBtn'), st = document.getElementById('status');
      return { inStatus: b.parentNode === st, last: st.lastElementChild === b, afterZoom: !!(st.querySelector('.zoom').compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING), text: b.textContent, border: getComputedStyle(b).borderTopWidth };
    });
    assert.ok(lib.inStatus && lib.last && lib.afterZoom, JSON.stringify(lib));
    assert.match(lib.text, /^Symbols /);
    assert.equal(lib.border, '0px');
    // Settings and Help: icons that say what they are
    const icons = await page.evaluate(() => ['settings', 'help'].map(c => { const b = document.querySelector(`.top [data-cmd="${c}"]`); return [b.getAttribute('aria-label'), b.title, !!b.querySelector('svg'), b.textContent.trim()]; }));
    assert.deepEqual(icons, [['Settings', 'Settings', true, ''], ['Keys and tips', 'Keys and tips (F1)', true, '']]);
    await page.click('.top [data-cmd="help"]');
    assert.ok(await page.isVisible('dialog[open] .help'));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the toolbar says what is on and what can be done: the tool and Grid pressed, Undo, Redo and Arrange off when they would do nothing', async () => {
  const { page, errors, close } = await open();
  try {
    const st = () => page.evaluate(() => {
      const q = s => document.querySelector('.top ' + s);
      return {
        tool: [...document.querySelectorAll('.top [data-tool][aria-pressed="true"]')].map(b => b.dataset.tool),
        grid: q('#gridBtn').getAttribute('aria-pressed'),
        undo: q('[data-cmd="undo"]').disabled, redo: q('[data-cmd="redo"]').disabled,
        arrange: ['rotateBack', 'rotate', 'mirrorH', 'mirrorV', 'lock', 'delete'].map(c => q(`[data-cmd="${c}"]`).disabled),
      };
    });
    const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await frame();
    let s = await st();
    assert.deepEqual(s.tool, ['select']);
    assert.equal(s.grid, String(await page.evaluate(() => SE.ed.grid)));
    assert.deepEqual([s.undo, s.redo], [true, true], 'a new drawing: nothing to undo or redo');
    assert.ok(s.arrange.every(Boolean), 'nothing selected: Arrange and Delete are off');
    await page.keyboard.press('w');
    await frame();
    assert.deepEqual((await st()).tool, ['wire']);
    await page.keyboard.press('Escape');
    await page.click('#gridBtn');
    await frame();
    assert.equal((await st()).grid, String(await page.evaluate(() => SE.ed.grid)));
    // the solid accent is the tool's alone: Grid on is a tint
    if (!(await page.evaluate(() => SE.ed.grid))) await page.click('#gridBtn');
    const bg = await page.evaluate(() => [getComputedStyle(document.querySelector('.top [data-tool="select"]')).backgroundColor, getComputedStyle(document.getElementById('gridBtn')).backgroundColor, getComputedStyle(document.querySelector('.top [data-tool="wire"]')).backgroundColor]);
    assert.notEqual(bg[1], bg[0], 'Grid is not the tool\'s accent');
    assert.notEqual(bg[1], bg[2], 'nor as a button that is off');
    await circuit(page);
    await page.mouse.click(...await centre(page, 'R2'));
    await frame();
    s = await st();
    assert.ok(s.arrange.every(b => !b), 'a part selected: Arrange and Delete are on');
    await page.click('.top [data-cmd="rotate"]');
    assert.equal((await item(page, 'R2')).r, 1);
    await frame();
    assert.equal((await st()).undo, false, 'something to undo');
    await page.click('.top [data-cmd="undo"]');
    await frame();
    assert.equal((await item(page, 'R2')).r, 0);
    assert.equal((await st()).redo, false, 'something to redo');
    // the icons have names and keys for screen readers
    const named = await page.evaluate(() => ['undo', 'redo', 'rotateBack', 'rotate', 'mirrorH', 'mirrorV', 'lock', 'delete'].map(c => {
      const b = document.querySelector(`.top [data-cmd="${c}"]`);
      return !!(b.getAttribute('aria-label') && b.getAttribute('aria-keyshortcuts') && b.querySelector('svg') && !b.textContent.trim());
    }));
    assert.ok(named.every(Boolean), String(named));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('dialogs open at their top with the main button focused and a footer that stays; Help lists every key under headings', async () => {
  const { page, errors, close } = await open();
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.click('.top [data-cmd="help"]');
    const d = await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]'), a = document.activeElement;
      return { top: dlg.scrollTop, focus: a.textContent, primary: a.classList.contains('primary'), foot: getComputedStyle(dlg.querySelector('.foot')).position,
        heads: [...dlg.querySelectorAll('.help h4')].map(h => h.textContent), text: dlg.textContent,
        // one width for the key column of every table; a combination of keys never broken over two lines
        widths: [...new Set([...dlg.querySelectorAll('.help td:first-child')].map(td => Math.round(td.getBoundingClientRect().width)))],
        broken: [...dlg.querySelectorAll('.help .k')].filter(k => k.getClientRects().length > 1).map(k => k.textContent),
        rows: [...dlg.querySelectorAll('.help tr')].map(tr => [tr.cells[0].textContent.replace(/\s+/g, ' ').trim(), tr.cells[1].textContent.replace(/\s+/g, ' ').trim()]) };
    });
    assert.equal(d.top, 0, 'Help opens at its top');
    assert.deepEqual([d.focus, d.primary], ['Close', true]);
    assert.equal(d.foot, 'sticky');
    assert.deepEqual(d.heads, ['Tools', 'Edit', 'Arrange', 'Text and labels', 'View', 'File', 'Tips']);
    assert.equal(d.widths.length, 1, `one key column: ${d.widths}`);
    assert.deepEqual(d.broken, []);
    const row = k => (d.rows.find(r => r[0] === k) || [])[1] || '';
    // Esc as the editor does it: a wire being drawn is kept up to its last click; a drag goes back; then Select
    assert.match(row('Esc'), /^Ends the wire being drawn at its last click and keeps it/);
    assert.match(row('Esc'), /Cancels a drag: what moved goes back/);
    assert.match(row('Esc'), /In an edit box: leaves the text as it was/);
    assert.equal(row('Shift+R Shift+Ctrl+R'), 'Rotate 90° anticlockwise.');
    // T is the Text tool; F2 and Enter edit what is selected
    assert.match(row('Double-click F2'), /F2 or Enter edits the selected item \(T is always the Text tool\)/);
    const flat = d.text.replace(/\s+/g, '');
    for (const k of ['F2', 'Ctrl+R', 'Ctrl+F', 'Shift+F', 'Ctrl+0', 'Del', 'Ctrl+Shift+Z', 'Ctrl+Shift+S', 'Ctrl+Alt+N', 'F1', 'Shift+F10', '\\alpha', '\\mathrm{rms}', 'Lockthe selection'.replace(/\s/g, ''), 'Mirrorhorizontally'])
      assert.ok(flat.includes(k.replace(/\s/g, '')), k);
    assert.match(d.text, /plain black frame without a fill/, 'the B row says what a new box looks like');
    await page.keyboard.press('Escape');
    // About: no focus ring on its first link
    await page.click('#ver');
    await page.waitForSelector('dialog[open]');
    assert.equal(await page.evaluate(() => document.activeElement.tagName + ':' + document.activeElement.textContent), 'BUTTON:Close');
    await page.keyboard.press('Escape');
    // Help at Text and labels, from a part's LaTeX line
    await circuit(page);
    await page.mouse.click(...await centre(page, 'R2'));
    await page.click('#props [data-act="texHelp"]');
    await page.waitForSelector('dialog[open] #help-text');
    const at = await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]'), h = dlg.querySelector('#help-text').getBoundingClientRect(), r = dlg.getBoundingClientRect();
      return { top: dlg.scrollTop, inView: h.top >= r.top && h.top < r.top + 120 };
    });
    assert.ok(at.inView, JSON.stringify(at));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a colour is one row of round swatches on its label\'s line: the item\'s roles, More colours, any colour; one tab stop, arrow keys', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => SE.ed.select(['R2']));
    // the colour on its label's row: Lines, Control lines, Accent; the palette closed
    assert.equal(await page.evaluate(() => document.querySelector('#props [data-color="color"]').parentNode.querySelector('label').textContent), 'Colour');
    assert.deepEqual(await swatches(page, 'color'), ['@line', '@accent', '@muted']);
    assert.equal(await page.evaluate(() => document.querySelector('#props [data-color="color"] [data-v="@line"]').getAttribute('aria-pressed')), 'true');
    // More colours opens the palette, and it stays open when the panel is drawn anew
    await page.click('#props [data-color="color"] .more');
    const n = (await swatches(page, 'color')).length;
    assert.ok(n > 20, `${n} swatches with the palette`);
    const red = await page.evaluate(() => [...document.querySelectorAll('#props [data-color="color"] .pal .sw')][9].dataset.v);
    await page.click(`#props [data-color="color"] .pal [data-v="${red}"]`);
    assert.equal((await item(page, 'R2')).color, red);
    assert.ok(await page.evaluate(() => document.querySelector('#props [data-color="color"]').classList.contains('open')), 'still open');
    // the label: as the part (it followed the part's colour)
    assert.equal(await page.inputValue('#props [data-k="labelMode"]'), 'same');
    assert.equal((await item(page, 'R2')).labelColor, red);
    assert.deepEqual(await swatches(page, 'labelColor'), [], 'no label swatches while it is the part\'s');
    await page.selectOption('#props [data-k="labelMode"]', 'other');
    assert.deepEqual((await swatches(page, 'labelColor')).slice(0, 3), ['@line', '@accent', '@muted']);
    await page.click('#props [data-color="labelColor"] [data-v="@line"]');
    assert.equal((await item(page, 'R2')).labelColor, '@line');
    await page.click('#props [data-color="color"] [data-v="@accent"]');
    assert.equal((await item(page, 'R2')).labelColor, '@line', 'a label of another colour stays');
    await page.selectOption('#props [data-k="labelMode"]', 'same');
    assert.equal((await item(page, 'R2')).labelColor, '@accent');
    // one tab stop for the row: the colour in use; the arrows move along it
    const stops = await page.evaluate(() => [...document.querySelectorAll('#props [data-color="color"] [tabindex="0"]')].map(n => n.dataset.v));
    assert.deepEqual(stops, ['@accent']);
    await page.focus('#props [data-color="color"] [data-v="@accent"]');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.v), '@muted');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'R2')).color, '@muted');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.v), '@muted', 'the keys stay on the swatch picked');
    // the selected swatch and the focused one look different
    const look = await page.evaluate(() => { const n = document.activeElement, c = getComputedStyle(n); return [c.boxShadow !== 'none', c.outlineStyle]; });
    assert.deepEqual(look, [true, 'solid']);
    // an arrow: Lines, Voltage, Current 1–3; a box's fill: None, Box fill, Paper
    await put(page, [{ t: 'arrow', id: 'A1', a: [0, 12], b: [6, 12] }, { t: 'box', id: 'B1', x: 0, y: 16, w: 8, h: 4 }]);
    await page.evaluate(() => SE.ed.select(['A1']));
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#props [data-color="color"] > .sw')].map(n => n.dataset.v)), ['@line', '@voltage', '@current']);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#props [data-color="color"] .pal .sw')].slice(0, 2).map(n => n.dataset.v)), ['@current2', '@current3']);
    await page.evaluate(() => SE.ed.select(['B1']));
    assert.deepEqual(await swatches(page, 'fill'), ['none', '@fill', '@paper']);
    // the drawing's background: None, Paper, White and any colour
    await page.evaluate(() => SE.ed.select([]));
    assert.deepEqual(await swatches(page, 'doc.background'), ['none', '@paper', '#ffffff']);
    assert.equal(await page.evaluate(() => !!document.querySelector('#props [data-color="doc.background"] .more')), false);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the properties panel: the symbol under the heading, sections, units after fields, placeholders for the part, the LaTeX line', async () => {
  const { page, errors, close } = await open();
  try {
    await part(page, 'C1', '^Capacitor$', 0, 0);
    await part(page, 'L1', '^Inductor$', 8, 0);
    await part(page, 'V1', '^Voltage source$', 16, 0);
    await part(page, 'T1', '^MOSFET$', 24, 0);
    await part(page, 'R1', '^Resistor$', 32, 0);
    const panel = id => page.evaluate(i => {
      SE.ed.select([i]);
      const p = document.getElementById('props');
      return { h3: p.querySelector('h3').textContent, sub: (p.querySelector('h3 + .sub') || {}).textContent, heads: [...p.querySelectorAll('h4')].map(h => h.textContent),
        name: p.querySelector('[data-k="name"]').placeholder, value: p.querySelector('[data-k="value"]').placeholder, latex: !!p.querySelector('.latex [data-act="texHelp"]'),
        units: [...p.querySelectorAll('.unit')].map(u => u.textContent), arrange: p.querySelectorAll('.arrange button.ico svg').length };
    }, id);
    const c = await panel('C1');
    assert.deepEqual([c.h3, c.sub], ['Part', 'Capacitor']);
    assert.deepEqual(c.heads, ['Label', 'Arrange', 'Appearance', 'Text style']);
    assert.deepEqual([c.name, c.value], ['e.g. C_1', 'e.g. 22 \\mu F']);
    assert.ok(c.latex);
    assert.deepEqual(c.units, ['%', 'mm', 'pt']);
    assert.equal(c.arrange, 5, 'one Arrange row of icons');
    assert.equal((await panel('L1')).value, 'e.g. 10 \\mu H');
    assert.equal((await panel('V1')).value, 'e.g. 48 V');
    assert.equal((await panel('T1')).value, 'e.g. 650 V / 30 A');
    assert.equal((await panel('R1')).value, 'e.g. 10 k\\Omega');
    // a text: its placeholder and the LaTeX line; one wording for italic
    await put(page, [{ t: 'text', id: 'X1', x: 0, y: 10, text: '' }]);
    const t = await page.evaluate(() => { SE.ed.select(['X1']); const p = document.getElementById('props'); return [p.querySelector('[data-k="text"]').placeholder, !!p.querySelector('.latex'), p.querySelector('[data-k="italic"]').parentNode.textContent.trim()]; });
    assert.deepEqual(t, ['e.g. U_{in} = 400 V', true, 'Italic (variables)']);
    // many: what they are
    const m = await page.evaluate(() => { SE.ed.select(['C1', 'L1', 'X1']); const p = document.getElementById('props'); return [p.querySelector('h3').textContent, p.querySelector('.sub').textContent, p.querySelector('[data-k="size"]').closest('.row').querySelector('label').textContent]; });
    assert.deepEqual(m, ['3 items', '2 parts, 1 text', 'Size of parts']);
    // the drawing: the LaTeX line is not there (only the font guidance), short names
    const d = await page.evaluate(() => { SE.ed.select([]); const p = document.getElementById('props'); return [p.textContent, p.querySelector('[data-k="doc.scheme"] option:checked').textContent, p.querySelector('[data-k="doc.font.family"] option:checked').textContent]; });
    assert.ok(!/Labels: U_/.test(d[0]) && /draw at the final size/.test(d[0]));
    assert.ok(!/Crossed out/.test(d[0]));
    assert.deepEqual(d.slice(1), ['Symbol sheet', 'Sans-serif (sheet)']);
    // a new drawing has no Symbols section
    await page.evaluate(() => { SE.ed.load(SE.model.newDoc(), ''); });
    assert.ok(!(await page.evaluate(() => document.getElementById('props').textContent)).includes('keeps copies'));
    // a picture: its file, sizes to 0.1 mm, opacity in %
    await page.evaluate(() => {
      const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      SE.ed.doc.items.push({ t: 'image', id: 'P1', src: px, name: 'logo', x: 0, y: 0, w: 30.2468, h: 15.1234, opacity: 0.5 });
      SE.ed.changed('test'); SE.ed.select(['P1']);
    });
    const pic = await page.evaluate(() => { const p = document.getElementById('props'); return [p.querySelector('.val').textContent, p.querySelector('[data-k="img.w"]').value, p.querySelector('[data-k="opacity"]').value]; });
    assert.deepEqual(pic, ['logo', '40', '50']);
    await page.fill('#props [data-k="opacity"]', '80');
    assert.equal((await item(page, 'P1')).opacity, 0.8);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the right-click menu: Edit first on an item, paste or add a text on the empty drawing, a checkable grid; Shift+F10 opens it', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.mouse.click(...await centre(page, 'R2'), { button: 'right' });
    const items = () => page.evaluate(() => [...document.querySelectorAll('#menu button')].map(b => (b.querySelector('span') || { textContent: b.getAttribute('aria-label') }).textContent));
    assert.deepEqual((await items()).slice(0, 2), ['Edit name …', 'Edit value …']);
    assert.ok(!/Consolas|monospace/.test(await page.evaluate(() => getComputedStyle(document.querySelector('#menu kbd')).fontFamily)), 'shortcuts in the menu\'s font');
    await page.getByRole('menuitem', { name: 'Edit value' }).click();
    const box = await page.evaluate(() => { const n = document.querySelector('textarea.inplace'); return n && { label: n.getAttribute('aria-label'), focused: document.activeElement === n }; });
    assert.deepEqual(box, { label: 'Value', focused: true });
    await page.keyboard.type('10 k\\Omega');
    await page.keyboard.press('Enter');
    assert.equal((await item(page, 'R2')).value, '10 k\\Omega');
    // the empty drawing: paste here, add a text here, the view and the grid
    const c = await page.locator('#canvas').boundingBox();
    await page.mouse.click(c.x + 30, c.y + c.height - 40, { button: 'right' });
    const empty = await items();
    assert.deepEqual(empty.slice(0, 2), ['Paste here', 'Add text here']);
    assert.ok(empty.includes('Whole page') && empty.includes('Show grid'));
    assert.equal(await page.evaluate(() => document.querySelector('#menu [data-m="grid"]').getAttribute('aria-checked')), String(await page.evaluate(() => SE.ed.grid)));
    await page.getByRole('menuitem', { name: 'Add text here' }).click();
    assert.ok(await page.evaluate(() => document.activeElement.matches('textarea.inplace')), 'an edit box for a new text');
    await page.keyboard.type('U_{DC}');
    await page.keyboard.press('Enter');
    assert.ok(await page.evaluate(() => SE.ed.doc.items.some(i => i.t === 'text' && i.text === 'U_{DC}')));
    // from the keys: at the selection
    await page.evaluate(() => SE.ed.select(['R']));
    await page.focus('#canvas');
    await page.keyboard.press('Shift+F10');
    assert.ok(await page.isVisible('#menu'), 'Shift+F10 opens it');
    assert.equal(await page.evaluate(() => document.activeElement.closest('#menu') && document.activeElement.textContent), 'Edit name …F2');
    const near = await page.evaluate(() => {
      const m = document.getElementById('menu').getBoundingClientRect(), h = document.querySelector('#drawing [data-id="R"] .hit').getBoundingClientRect();
      return Math.abs(m.left - h.left) < 80 && m.top >= h.top && m.top < h.bottom + 80;
    });
    assert.ok(near, 'at the selection');
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#menu'), false);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the palette: search words engineers type, names under what is found; one tab stop for a group and the arrow keys', async () => {
  const { page, errors, close } = await open();
  try {
    const found = async q => { await page.fill('#search', q); return page.evaluate(() => [...document.querySelectorAll('#groups .tile[data-sym]')].map(t => t.title)); };
    assert.ok((await found('gnd')).includes('GND'));
    assert.ok((await found('earth')).includes('GND'));
    assert.ok((await found('op amp')).some(n => /^Opamp/.test(n)));
    assert.ok((await found('nmos')).includes('MOSFET'));
    const dc = await found('dc source');
    assert.ok(dc.includes('Voltage source') && !dc.includes('Current source'), dc.join(', '));
    const diode = await found('diode');
    assert.equal(diode[0], 'Diode', 'name hits first');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#groups .tile[data-sym]')].every(t => t.querySelector('span'))), 'what is found has its name under it');
    await page.fill('#search', 'zzzz');
    assert.match(await page.textContent('#groups'), /No symbol matches/);
    await page.fill('#search', '');
    // one tab stop for the tiles of a group; arrows move, Enter arms
    const passive = '#groups details[data-g="Passive"]';
    await page.evaluate(s => { document.querySelector(s).open = true; }, passive);
    await page.waitForSelector(`${passive} .tile`);
    assert.equal(await page.evaluate(s => document.querySelectorAll(`${s} .tile[tabindex="0"]`).length, passive), 1);
    await page.focus(`${passive} .tile[tabindex="0"]`);
    const first = await page.evaluate(() => document.activeElement.dataset.sym);
    await page.keyboard.press('ArrowRight');
    const second = await page.evaluate(() => document.activeElement.dataset.sym);
    assert.notEqual(second, first);
    await page.keyboard.press('ArrowDown');
    const below = await page.evaluate(() => { const t = document.activeElement, all = [...t.parentNode.children]; return all.indexOf(t); });
    assert.equal(below, 5, 'a row down: four along');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => SE.ed.tool), 'place');
    // dark: the tiles are not white
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    assert.notEqual(await page.evaluate(s => getComputedStyle(document.querySelector(`${s} .tile`)).backgroundColor, passive), 'rgb(255, 255, 255)');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('F6 goes round the toolbar, the search, the drawing and the properties; an empty drawing says how to start', async () => {
  const { page, errors, close } = await open();
  try {
    const where = () => page.evaluate(() => { const a = document.activeElement; return a.closest('.top') ? 'toolbar' : a.id === 'search' ? 'search' : a.id === 'canvas' ? 'drawing' : a.closest('#props') ? 'properties' : a.tagName; });
    await page.focus('#canvas');
    const seen = [];
    for (let i = 0; i < 4; i++) { await page.keyboard.press('F6'); seen.push(await where()); }
    assert.deepEqual(seen, ['properties', 'toolbar', 'search', 'drawing']);
    await page.keyboard.press('Shift+F6');
    assert.equal(await where(), 'search');
    // the cue: on the empty drawing; its link opens the examples
    assert.equal(await page.isVisible('#emptyHint'), true);
    await page.click('#emptyHint [data-act="examples"]');
    assert.ok(await page.evaluate(() => document.querySelector('#groups details[data-g="Examples"]').open));
    await circuit(page);
    assert.equal(await page.isVisible('#emptyHint'), false, 'gone once something is drawn');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a button clicked with the pointer gives the keys to the drawing: Space pans and does not press it again; a button the keys reached keeps Space and Enter', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await put(page, [{ t: 'arrow', id: 'A1', a: [0, 10], b: [6, 10] }]);
    const c = await page.locator('#canvas').boundingBox();
    const view = () => page.evaluate(() => [SE.ed.view.x, SE.ed.view.y].join());
    const spaceDrag = async () => {
      await page.mouse.move(c.x + 40, c.y + c.height - 40);
      await page.keyboard.down(' ');
      await page.mouse.down(); await page.mouse.move(c.x + 160, c.y + c.height - 110, { steps: 6 }); await page.mouse.up();
      await page.keyboard.up(' ');
    };
    // Wire clicked: Space+drag pans, it draws no wire
    await page.click('.top [data-tool="wire"]');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'canvas', 'the keys on the drawing');
    let v = await view();
    await spaceDrag();
    assert.notEqual(await view(), v, 'Space+drag pans');
    assert.equal(await page.evaluate(() => !!SE.ed.wire), false, 'no wire started');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    // Undo clicked, then Space: no second undo
    await page.evaluate(() => SE.ed.select(['R2']));
    await page.keyboard.press('h'); await page.keyboard.press('h');
    await page.click('.top [data-cmd="undo"]');
    const h = await page.evaluate(() => SE.ed.hist.length);
    await page.keyboard.press(' ');
    assert.equal(await page.evaluate(() => SE.ed.hist.length), h, 'Space did not undo again');
    // Rotate clicked, then Space: no second turn
    await page.click('.top [data-cmd="rotate"]');
    const r = (await item(page, 'R2')).r;
    await page.keyboard.press(' ');
    assert.equal((await item(page, 'R2')).r, r, 'Space did not turn it again');
    // an arrow's Reverse (the panel is not drawn anew): Space neither reverses it back nor stops the pan
    await page.evaluate(() => SE.ed.select(['A1']));
    await page.click('#props [data-act="flip"]');
    assert.deepEqual((await item(page, 'A1')).a, [6, 10]);
    await page.keyboard.press(' ');
    assert.deepEqual((await item(page, 'A1')).a, [6, 10], 'Space did not reverse it back');
    v = await view();
    await spaceDrag();
    assert.notEqual(await view(), v, 'Space+drag pans');
    // the keys: F6 to the toolbar (the tool's button), Tab to Wire, Space presses it; Tab to Arrow, Enter presses it
    await page.keyboard.press('Escape');
    await page.focus('#canvas');
    await page.keyboard.press('Shift+F6'); await page.keyboard.press('Shift+F6');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tool), 'select');
    await page.keyboard.press('Tab');
    await page.keyboard.press(' ');
    assert.deepEqual(await page.evaluate(() => [SE.ed.tool, document.activeElement.dataset.tool]), ['wire', 'wire'], 'Space pressed Wire, the keys stay on it');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => [SE.ed.tool, document.activeElement.dataset.tool]), ['arrow', 'arrow'], 'Enter pressed Arrow');
    // a dialog opened with the pointer gives the keys back to the drawing
    await page.click('.top [data-cmd="help"]');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'canvas');
    // a press on Rotate released off it (no click): Space and Enter do not press it later
    await page.evaluate(() => SE.ed.select(['R2']));
    const r0 = (await item(page, 'R2')).r;
    const rb = await page.locator('.top [data-cmd="rotate"]').boundingBox();
    await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
    await page.mouse.down(); await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height + 60, { steps: 4 }); await page.mouse.up();
    await page.waitForTimeout(50);
    await page.keyboard.press(' '); await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
    assert.equal((await item(page, 'R2')).r, r0, 'not turned by Space or Enter');
    // a banner's button that keeps the bar (What's new): Space neither presses it again nor stops the pan
    await page.evaluate(() => { window.newsN = 0; SE.app.banner('<b>Schematic Editor 9.9.9 is installed.</b>', [['What\u2019s new', () => { window.newsN++; return false; }], ['Later', null]], 'app'); });
    await page.click('#banner button:has-text("What")');
    assert.equal(await page.evaluate(() => window.newsN), 1);
    await page.keyboard.press(' ');
    assert.equal(await page.evaluate(() => window.newsN), 1, 'Space did not press it again');
    v = await view();
    await spaceDrag();
    assert.notEqual(await view(), v, 'Space+drag pans after a banner button');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the toolbar on a narrow window: a second row, every control in the window, nothing overlapping, the version in full', async () => {
  const { page, errors, close } = await open();
  try {
    for (const w of [960, 1024, 1100, 1280]) {
      await page.setViewportSize({ width: w, height: 800 });
      for (const text of ['v0.2.0', 'v0.2.0 · 0.3.0 installed: restart']) {
        await page.evaluate(t => { const b = document.getElementById('ver'); b.textContent = t; b.classList.toggle('new', t.length > 8); }, text);
        const m = await page.evaluate(() => {
          const top = document.querySelector('.top'), ver = document.getElementById('ver');
          const els = [top.querySelector('.brand .logo'), ...top.querySelectorAll('button')].filter(n => n.offsetParent);    // (the version is a button)
          const R = els.map(n => n.getBoundingClientRect()), name = n => n.dataset.cmd || n.dataset.tool || n.id || n.className;
          const out = els.filter((n, i) => R[i].left < 0 || R[i].right > innerWidth || R[i].bottom > top.getBoundingClientRect().bottom).map(name);
          const over = [];
          for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
            const a = R[i], b = R[j];
            if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) over.push(name(els[i]) + '/' + name(els[j]));
          }
          return { out, over, cut: ver.scrollWidth > ver.clientWidth, rows: new Set(R.map(r => Math.round((r.top + r.bottom) / 16))).size };
        });
        assert.deepEqual(m.out, [], `${w} px, ${text}: all in the window`);
        assert.deepEqual(m.over, [], `${w} px, ${text}: nothing overlaps`);
        assert.equal(m.cut, false, `${w} px, ${text}: the version in full`);
        if (w >= 1280) assert.equal(m.rows, 1, `${w} px: one row`);
        else assert.ok(m.rows <= 2, `${w} px: ${m.rows} rows`);
      }
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the colour row shows the colour in use after the picker and after More colours; More is round; selected is a ring, not the accent', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await page.evaluate(() => SE.ed.select(['R2']));
    const row = () => page.evaluate(() => {
      const w = document.querySelector('#props [data-color="color"]');
      return { pressed: [...w.querySelectorAll('.sw[aria-pressed="true"]')].filter(n => n.offsetParent).map(n => n.dataset.v + (n.classList.contains('palcur') ? ' beside' : '')),
        any: w.querySelector('.any').classList.contains('on'), dot: getComputedStyle(w.querySelector('.any i')).backgroundColor,
        stops: [...w.querySelectorAll('[tabindex="0"]')].length };
    });
    // any colour, as the picker sends it (input while it is dragged, change at its end)
    await page.evaluate(() => { const n = document.querySelector('#props [data-color="color"] input[data-any]'); n.value = '#12ab34'; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal((await item(page, 'R2')).color, '#12ab34');
    assert.deepEqual(await row(), { pressed: [], any: true, dot: 'rgb(18, 171, 52)', stops: 1 }, 'the picker is ringed, its dot green');
    // a colour of the palette: ringed in it; More closed, beside the roles; open again, in it
    await page.click('#props [data-color="color"] .more');
    const c = await page.evaluate(() => [...document.querySelectorAll('#props [data-color="color"] .pal .sw')][9].dataset.v);
    await page.click(`#props [data-color="color"] .pal [data-v="${c}"]`);
    assert.deepEqual((await row()).pressed, [c]);
    await page.click('#props [data-color="color"] .more');
    assert.deepEqual(await row(), { pressed: [c + ' beside'], any: false, dot: await page.evaluate(() => getComputedStyle(document.querySelector('#props [data-color="color"] .any i')).backgroundColor), stops: 1 });
    await page.click('#props [data-color="color"] .more');
    assert.deepEqual((await row()).pressed, [c], 'open again: in the palette');
    // More colours is round as the swatches; the selected swatch keeps its own border (the ring says it)
    const look = await page.evaluate(() => {
      const w = document.querySelector('#props [data-color="color"]'), m = w.querySelector('.more').getBoundingClientRect();
      const on = getComputedStyle(w.querySelector('.sw.on')), off = getComputedStyle(w.querySelector('.sw:not(.on)'));
      return [m.width, m.height, on.borderTopColor === off.borderTopColor, on.boxShadow !== 'none'];
    });
    assert.deepEqual(look, [18, 18, true, true]);
    // an arrow's row on its label's line: Lines, Voltage, Current, then More colours (Current 2 and 3 under it)
    await put(page, [{ t: 'arrow', id: 'A1', a: [0, 12], b: [6, 12] }]);
    await page.evaluate(() => SE.ed.select(['A1']));
    await page.click('#props [data-color="color"] .more');           // (open for R2: closed again)
    const fit = await page.evaluate(() => {
      const w = document.querySelector('#props [data-color="color"]'), label = w.closest('.row').querySelector('label').getBoundingClientRect();
      const kids = [...w.children].filter(n => n.offsetParent && !n.classList.contains('pal')).map(n => n.getBoundingClientRect());
      return { open: w.classList.contains('open'), oneLine: kids.every(r => r.top < label.bottom && r.bottom > label.top), right: Math.max(...kids.map(r => r.right)) <= document.getElementById('props').getBoundingClientRect().right };
    });
    assert.deepEqual(fit, { open: false, oneLine: true, right: true });
    // an arrow with a part, and everything: three roles beside the label, the rest under More; still one line
    for (const ids of [['A1', 'R2'], null]) {
      await page.evaluate(ids => SE.ed.select(ids || SE.ed.doc.items.map(i => i.id)), ids);
      const m = await page.evaluate(() => {
        const w = document.querySelector('#props [data-color="color"]'), label = w.closest('.row').querySelector('label').getBoundingClientRect();
        const kids = [...w.children].filter(n => n.offsetParent && !n.classList.contains('pal')).map(n => n.getBoundingClientRect());
        return { roles: [...w.children].filter(n => n.matches('.sw:not(.palcur)') && n.offsetParent).length, oneLine: kids.every(r => r.top < label.bottom && r.bottom > label.top) };
      });
      assert.ok(m.roles <= 3 && m.oneLine, `${ids || 'all'}: ${JSON.stringify(m)}`);
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Cloud White logos on a dark tile in both themes; the drawing panel\'s selects show their text; the rotate buttons name both keys', async () => {
  const { page, errors, close } = await open();
  try {
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; const d = document.querySelector('#groups details[data-g="Amca logos"]'); d.open = true; }, theme);
      const bg = await page.evaluate(() => [...document.querySelectorAll('.tiles.logos .tile.dark')].map(t => getComputedStyle(t).backgroundColor));
      assert.ok(bg.length >= 2 && bg.every(c => c === 'rgb(61, 56, 70)'), `${theme}: ${bg}`);
    }
    // Text in symbols: its text fits beside the select's arrow
    const fits = await page.evaluate(() => {
      const n = document.querySelector('#props [data-k="doc.symbolFont"]'), c = document.createElement('canvas').getContext('2d');
      c.font = getComputedStyle(n).font;
      return [n.selectedOptions[0].textContent, c.measureText(n.selectedOptions[0].textContent).width + 30 <= n.clientWidth];
    });
    assert.deepEqual(fits, ['As in the sheet', true]);
    // every choice of the page size and the fonts fits too (the details in the list's headings and tooltips)
    const cut = await page.evaluate(() => {
      const out = [];
      for (const k of ['doc.page.size', 'doc.font.family', 'doc.symbolFont']) {
        const n = document.querySelector(`#props [data-k="${k}"]`), c = document.createElement('canvas').getContext('2d');
        c.font = getComputedStyle(n).font;
        for (const o of n.options) if (c.measureText(o.textContent).width + 30 > n.clientWidth) out.push(o.textContent);
      }
      return out;
    });
    assert.deepEqual(cut, [], 'options cut off in the selects');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#props [data-k="doc.page.size"] option[title]')].map(o => o.title)).then(t => t.some(x => /IEEE two columns, 181\.9 mm/.test(x))), true, 'the full name in a tooltip');
    const keys = await page.evaluate(() => ['rotateBack', 'rotate', 'fit'].map(c => { const b = document.querySelector(`.top [data-cmd="${c}"]`); return [b.title, b.getAttribute('aria-keyshortcuts')]; }));
    assert.deepEqual(keys, [['Rotate 90° anticlockwise (Shift+R or Shift+Ctrl+R)', 'Shift+R Control+Shift+R'], ['Rotate 90° clockwise (R or Ctrl+R)', 'R Control+R'], ['Zoom to the drawing (F) · whole page (Shift+F)', 'F']]);
    await circuit(page);
    await page.evaluate(() => SE.ed.select(['R2']));
    assert.deepEqual(await page.evaluate(() => ['rotateBack', 'rotate'].map(c => document.querySelector(`#props .arrange [data-cmd="${c}"]`).title)), ['Rotate 90° anticlockwise (Shift+R or Shift+Ctrl+R)', 'Rotate 90° clockwise (R or Ctrl+R)']);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a symbol dropped on the empty drawing\'s link is placed; the menu\'s Add label on a wire puts it where F2 does', async () => {
  const { page, errors, close } = await open();
  try {
    const mid = (page, sel) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
    await page.mouse.move(...await mid(page, '#groups details[data-g="Passive"] .tile'));
    await page.mouse.down();
    await page.mouse.move(...await mid(page, '#emptyHint [data-act="examples"]'), { steps: 10 });
    await page.mouse.up();
    await page.waitForFunction(() => SE.ed.doc.items.length > 0, null, { timeout: 3000 }).catch(() => {});
    assert.equal(await page.evaluate(() => SE.ed.doc.items.filter(i => i.t === 'part').length), 1, 'placed');
    // the link still takes a click
    await page.evaluate(() => SE.ed.load(SE.model.newDoc(), ''));
    await page.click('#emptyHint [data-act="examples"]');
    assert.ok(await page.evaluate(() => document.querySelector('#groups details[data-g="Examples"]').open));
    // a wire's label from the menu and from F2: the same place
    await circuit(page);
    const at = await page.evaluate(() => {
      const w = SE.model.byId(SE.ed.doc, 'w'), m = [(w.pts[0][0] + w.pts[1][0]) / 2, (w.pts[0][1] + w.pts[1][1]) / 2];
      const q = new DOMPoint(m[0] * SE.G, m[1] * SE.G).matrixTransform(document.getElementById('drawing').getScreenCTM());
      return [q.x, q.y];
    });
    await page.mouse.click(at[0], at[1], { button: 'right' });
    assert.equal(await page.evaluate(() => [...SE.ed.sel].join()), 'w');
    assert.equal(await page.textContent('#menu [data-m="wireLabel"] kbd'), 'F2');
    await page.click('#menu [data-m="wireLabel"]');
    await page.keyboard.type('i_L'); await page.keyboard.press('Enter');
    const label = () => page.evaluate(() => { const t = SE.ed.doc.items.filter(i => i.t === 'text').pop(); return t && [t.text, t.x, t.y, t.anchor || 'start']; });
    const byMenu = await label();
    await page.keyboard.press('Control+z');
    assert.equal(await label(), undefined);
    await page.evaluate(() => SE.ed.select(['w']));
    await page.focus('#canvas');
    await page.keyboard.press('F2');
    await page.keyboard.type('i_L'); await page.keyboard.press('Enter');
    assert.deepEqual(await label(), byMenu);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the zoom menu gives the keys back to the percentage when the keys opened it, to the drawing when the pointer did; the right-click menu has no opener', async () => {
  const { page, errors, close } = await open();
  try {
    const at = () => page.evaluate(() => { const a = document.activeElement; return (a.closest('#menu') ? 'menu ' : '') + (a.id || a.dataset.m); });
    const expanded = () => page.evaluate(() => document.getElementById('stZoom').getAttribute('aria-expanded'));
    await page.focus('#zoomOut');
    await page.keyboard.press('Tab');
    assert.equal(await at(), 'stZoom');
    await page.keyboard.press('Enter');
    assert.equal(await at(), 'menu zoomFit');
    await page.keyboard.press('Escape');
    assert.deepEqual([await at(), await expanded()], ['stZoom', 'false'], 'Esc: back on the percentage');
    assert.equal(await page.evaluate(() => document.getElementById('menu').dataset.opener), undefined);
    await page.keyboard.press(' ');
    assert.equal(await at(), 'menu zoomFit', 'Space opens it');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    assert.deepEqual([await at(), await expanded(), await page.textContent('#stZoom')], ['stZoom', 'false', '400 %'], 'a pick with the keys: back on it');
    // with the pointer: the keys go to the drawing (Space then pans)
    await page.click('#stZoom');
    await page.keyboard.press('Escape');
    assert.deepEqual([await at(), await expanded()], ['canvas', 'false']);
    await page.click('#stZoom');
    await page.click('#menu [data-m="zoom100"]');
    assert.deepEqual([await at(), await page.textContent('#stZoom')], ['canvas', '100 %']);
    // the right-click menu over the open zoom menu: not the percentage's
    await page.click('#stZoom');
    const c = await page.locator('#canvas').boundingBox();
    await page.mouse.click(c.x + 40, c.y + 40, { button: 'right' });
    assert.deepEqual([await page.evaluate(() => document.getElementById('menu').dataset.opener), await expanded()], [undefined, 'false']);
    await page.keyboard.press('Escape');
    assert.equal(await at(), 'canvas');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('colours and ids from a drawing are shown, never run: a crafted custom scheme, palette or item id runs no script in the panel, More colours or the menu', async () => {
  const { page, errors, close } = await open();
  try {
    await put(page, [{ t: 'box', id: 'B1', x: 0, y: 0, w: 8, h: 4 }]);
    // as a drawing file could hold them (a file is cleaned when it is opened; the panel does not count on that)
    await page.evaluate(() => {
      const evil = k => `#fff"><img src=x onerror="window.__ran=(window.__ran||[]).concat('${k}')">`;
      const E = SE.ed;
      E.doc.scheme = 'custom';
      E.doc.customScheme = { roles: { paper: evil('paper'), accent: evil('accent'), muted: 'red;background-image:url(x)' }, palette: [evil('palette'), '#123456', 42] };
      E.select([]); SE.ui.renderProps();
    });
    // the drawing's panel: the custom scheme's colour fields show a colour, not the text
    assert.deepEqual(await page.evaluate(() => ['paper', 'accent', 'line'].map(r => document.querySelector(`#props [data-role="${r}"]`).value)), ['#000000', '#000000', '#000000']);
    // a box: its colour row, then More colours (the scheme's palette)
    await page.evaluate(() => SE.ed.select(['B1']));
    await page.click('#props [data-color="color"] .more');
    const row = await page.evaluate(() => {
      const w = document.querySelector('#props [data-color="color"]'), sw = v => w.querySelector(`.sw[data-v="${CSS.escape(v)}"]`);
      return { muted: sw('@muted').getAttribute('style'), accent: sw('@accent').getAttribute('style'), mine: sw('#123456').getAttribute('style'),
        pal: [...w.querySelectorAll('.pal .sw')].map(n => [n.dataset.v.slice(0, 5), n.getAttribute('style')]) };
    });
    // a colour that is not one shows none; the palette's texts only (not the number)
    assert.deepEqual(row, { muted: null, accent: null, mine: 'background:#123456', pal: [['#fff"', null], ['#1234', 'background:#123456']] });
    // a locked item with a crafted id: the menu's Unlock this keeps the id as text, and unlocks it
    const id = 'q" autofocus onfocus="window.__ran=(window.__ran||[]).concat(\'menu\')';
    await page.evaluate(id => { SE.ed.doc.items.push({ t: 'text', id, x: 2, y: 8, text: 'locked', locked: true }); SE.ed.changed('test'); SE.ui.menu({ x: 300, y: 300, lockedId: id }); }, id);
    assert.equal(await page.evaluate(() => document.querySelector('#menu button').dataset.m), 'unlock:' + id);
    await page.click('#menu button');
    assert.equal(await page.evaluate(id => SE.model.byId(SE.ed.doc, id).locked, id), undefined);
    await page.waitForTimeout(200);
    assert.deepEqual(await page.evaluate(() => [window.__ran || [], document.querySelectorAll('#props img, #menu img').length]), [[], 0]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a change from the keys in the panel keeps the keys there (a select, a checkbox, the Arrange row); Esc gives them to the drawing with the selection; arrows on buttons go along the row', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await put(page, [{ t: 'text', id: 'X1', x: 0, y: 12, text: 'hello' }]);
    const at = () => page.evaluate(() => { const a = document.activeElement; return (a.closest('#props') ? 'props ' : a.closest('.top') ? 'top ' : '') + (a.dataset.k || a.dataset.cmd || a.dataset.v || a.id || a.tagName); });
    // a select: ArrowDown twice steps it twice, the text stays where it is
    await page.evaluate(() => SE.ed.select(['X1']));
    await page.focus('#props [data-k="anchor"]');
    await page.keyboard.press('ArrowDown');
    assert.equal(await at(), 'props anchor');
    await page.keyboard.press('ArrowDown');
    assert.deepEqual([(await item(page, 'X1')).anchor, (await item(page, 'X1')).y, await at()], ['end', 12, 'props anchor']);
    // a checkbox: Space, then Backspace does not delete the part
    await page.evaluate(() => SE.ed.select(['R2']));
    await page.focus('#props [data-k="showValue"]');
    await page.keyboard.press(' ');
    assert.deepEqual([(await item(page, 'R2')).showValue, await at()], [false, 'props showValue']);
    await page.keyboard.press('Backspace');
    assert.ok(await item(page, 'R2'), 'the part is still there');
    // the Arrange row: Enter twice on Rotate turns it twice (no edit box)
    await page.focus('#props .arrange [data-cmd="rotateBack"]');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.deepEqual([(await item(page, 'R2')).r, await at(), await page.evaluate(() => !!document.querySelector('textarea.inplace'))], [2, 'props rotate', false]);
    // arrows on the row's buttons: along the row; the part stays
    const x = (await item(page, 'R2')).x;
    await page.keyboard.press('ArrowRight');
    assert.equal(await at(), 'props mirrorH');
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
    assert.deepEqual([await at(), (await item(page, 'R2')).x], ['props rotateBack', x]);
    // and on the toolbar's
    await page.focus('.top [data-cmd="mirrorH"]');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    assert.deepEqual([await at(), (await item(page, 'R2')).x, (await item(page, 'R2')).y], ['top mirrorV', x, 4]);
    // Esc on a button or a swatch of the panel: the keys to the drawing, the selection stays
    await page.focus('#props .arrange [data-cmd="rotate"]');
    await page.keyboard.press('Escape');
    assert.deepEqual([await at(), await page.evaluate(() => [...SE.ed.sel].join())], ['canvas', 'R2']);
    await page.focus('#props [data-color="color"] .sw[tabindex="0"]');
    await page.keyboard.press('Escape');
    assert.deepEqual([await at(), await page.evaluate(() => [...SE.ed.sel].join())], ['canvas', 'R2']);
    // Delete from the panel's keys: the part goes, the keys to the drawing (not the page)
    await page.focus('#props [data-cmd="delete"]');
    await page.keyboard.press('Enter');
    assert.deepEqual([await item(page, 'R2'), await at()], [null, 'canvas']);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Other font asks for its name once; the search gives back the groups open before it; Ctrl+R in a menu turns the selection, never reloads', async () => {
  const { page, errors, close } = await open();
  try {
    let prompts = 0, answer = 'Bahnschrift';
    page.on('dialog', d => { prompts++; if (answer) d.accept(answer); else d.dismiss(); });
    await page.focus('#props [data-k="doc.font.family"]');
    await page.keyboard.press('End');
    assert.deepEqual([prompts, await page.evaluate(() => SE.ed.doc.font.family), await page.evaluate(() => document.activeElement.dataset.k)], [1, 'Bahnschrift', 'doc.font.family']);
    answer = '';
    await page.keyboard.press('End');
    assert.deepEqual([prompts, await page.evaluate(() => SE.ed.doc.font.family), await page.inputValue('#props [data-k="doc.font.family"]')], [2, 'Bahnschrift', 'Bahnschrift'], 'dismissed: as it was');
    // the palette: a group closed and another opened, then searches
    const groups = () => page.evaluate(() => [...document.querySelectorAll('#groups details')].filter(d => d.open).map(d => d.dataset.g));
    await page.evaluate(() => { document.querySelector('#groups details[data-g="Passive"]').open = false; document.querySelector('#groups details[data-g="Switches"]').open = true; });
    const before = await groups();
    assert.ok(before.includes('Switches') && !before.includes('Passive'), before.join());
    await page.click('#search'); await page.keyboard.type('mosfet'); await page.keyboard.press('Escape');
    assert.deepEqual(await groups(), before, 'Esc');
    await page.click('#search'); await page.keyboard.type('cap');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
    assert.deepEqual(await groups(), before, 'typed away');
    await page.fill('#search', 'zzzz'); await page.fill('#search', '');
    assert.deepEqual(await groups(), before, 'a search that found nothing');
    // Ctrl+R in the right-click menu and in the zoom menu: not a reload (the key's default is prevented)
    await circuit(page);
    await page.evaluate(() => { window.__ctrlR = []; window.addEventListener('keydown', ev => { if (ev.ctrlKey && ev.key === 'r') setTimeout(() => window.__ctrlR.push(ev.defaultPrevented)); }, true); });
    await page.mouse.click(...await centre(page, 'R2'), { button: 'right' });
    assert.ok(await page.evaluate(() => document.activeElement.closest('#menu')), 'the menu has the keys');
    await page.keyboard.press('Control+r');
    await page.waitForTimeout(50);
    assert.deepEqual([await page.evaluate(() => window.__ctrlR), (await item(page, 'R2')).r, await page.isVisible('#menu')], [[true], 1, false], 'turned, the menu closed');
    await page.click('#stZoom');
    await page.keyboard.press('Control+r');
    await page.waitForTimeout(50);
    assert.deepEqual(await page.evaluate(() => window.__ctrlR), [true, true]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a change with the pointer in the panel gives the keys to the drawing: Space pans (the box stays ticked), R turns the part, the arrows move the item, not the select', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    await put(page, [{ t: 'box', id: 'B1', x: 0, y: 12, w: 8, h: 4 }, { t: 'text', id: 'X1', x: 12, y: 14, text: 'hello' }]);
    const at = () => page.evaluate(() => { const a = document.activeElement; return (a.closest('#props') ? 'props ' : '') + (a.dataset.k || a.id || a.tagName); });
    const c = await page.locator('#canvas').boundingBox();
    const view = () => page.evaluate(() => [SE.ed.view.x, SE.ed.view.y].join());
    // a box: Dashed ticked with the mouse, then Space+drag pans; Space neither ticks it off nor adds an undo step
    await page.evaluate(() => SE.ed.select(['B1']));
    await page.click('#props [data-k="dash"]');
    assert.deepEqual([(await item(page, 'B1')).dash, await at()], [true, 'canvas']);
    const h = await page.evaluate(() => SE.ed.hist.length), v = await view();
    await page.mouse.move(c.x + 40, c.y + c.height - 40);
    await page.keyboard.down(' ');
    assert.equal(await page.evaluate(() => SE.ed.space), true, 'Space is the drawing\'s');
    await page.mouse.down(); await page.mouse.move(c.x + 160, c.y + c.height - 110, { steps: 6 }); await page.mouse.up();
    await page.keyboard.up(' ');
    assert.notEqual(await view(), v, 'Space+drag pans');
    assert.deepEqual([(await item(page, 'B1')).dash, await page.evaluate(() => SE.ed.hist.length)], [true, h], 'still ticked');
    // a text: Align chosen with the mouse; R does not choose Right, ArrowLeft moves the text (not to Left)
    await page.evaluate(() => SE.ed.select(['X1']));
    await page.click('#props [data-k="anchor"]');
    await page.selectOption('#props [data-k="anchor"]', 'middle');
    assert.equal(await at(), 'canvas');
    await page.keyboard.press('r');
    await page.keyboard.press('ArrowLeft');
    assert.deepEqual([(await item(page, 'X1')).anchor, (await item(page, 'X1')).x], ['middle', 11]);
    // clicked, its list closed (Esc), then stepped from the keys: a change from the keys, they stay on it
    await page.click('#props [data-k="anchor"]');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowDown');
    assert.deepEqual([(await item(page, 'X1')).anchor, await at()], ['end', 'props anchor']);
    await page.keyboard.press('ArrowUp');
    assert.deepEqual([(await item(page, 'X1')).anchor, (await item(page, 'X1')).x, await at()], ['middle', 11, 'props anchor']);
    // a part: its font chosen with the mouse, then R turns it, ArrowLeft moves it, Delete deletes it
    await page.evaluate(() => SE.ed.select(['R2']));
    await page.click('#props [data-k="ff"]');
    await page.selectOption('#props [data-k="ff"]', 'Arial');
    assert.deepEqual([(await item(page, 'R2')).ff, await at()], ['Arial', 'canvas']);
    await page.keyboard.press('r');
    await page.keyboard.press('ArrowLeft');
    assert.deepEqual([(await item(page, 'R2')).r, (await item(page, 'R2')).x, (await item(page, 'R2')).ff], [1, 9, 'Arial']);
    await page.keyboard.press('Delete');
    assert.equal(await item(page, 'R2'), null);
    // a box reached by the keys, then ticked with the mouse: a pointer change too
    await page.evaluate(() => SE.ed.select(['B1']));
    await page.focus('#props [data-k="dash"]');
    await page.keyboard.press('Shift');
    await page.click('#props [data-k="dash"]');
    assert.deepEqual([(await item(page, 'B1')).dash, await at()], [false, 'canvas']);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a colour the drawing draws shows in its swatch: hsl() with deg units in the role row and under More colours', async () => {
  const { page, errors, close } = await open();
  try {
    const r = await page.evaluate(() => {
      const d = { format: 'amca-schematic-editor', version: 1, page: { size: 'Letter' }, scheme: 'custom',
        customScheme: { roles: { accent: 'hsl(120deg, 50%, 50%)', line: 'rgb(10, 20, 30)' }, palette: ['hsl(200deg 80% 40%)'] },
        items: [{ t: 'box', id: 'B1', x: 0, y: 0, w: 8, h: 4, text: 'x', color: '@accent' }] };
      SE.ed.load(d, 'x.schematic.json');
      SE.ed.select(['B1']);
      document.querySelector('#props [data-color="color"] .more').click();
      const w = document.querySelector('#props [data-color="color"]'), sw = v => w.querySelector(`.sw[data-v="${CSS.escape(v)}"]`).getAttribute('style');
      return { kept: [SE.ed.doc.customScheme.roles.accent, SE.ed.doc.customScheme.palette[0]], accent: sw('@accent'), line: sw('@line'), pal: sw('hsl(200deg 80% 40%)') };
    });
    assert.deepEqual(r.kept, ['hsl(120deg, 50%, 50%)', 'hsl(200deg 80% 40%)'], 'the drawing keeps them');
    assert.deepEqual([r.accent, r.line, r.pal], ['background:hsl(120deg, 50%, 50%)', 'background:rgb(10, 20, 30)', 'background:hsl(200deg 80% 40%)']);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a dialog opened from the panel and answered from the keys gives the keys back to its button (Start from …); answered with the pointer, to the drawing', async () => {
  const { page, errors, close } = await open();
  try {
    const at = () => page.evaluate(() => { const a = document.activeElement; return (a.closest('#props') ? 'props ' : '') + (a.dataset.act || a.dataset.k || a.id || a.tagName); });
    const line = () => page.evaluate(() => SE.ed.doc.customScheme.roles.line);
    await page.evaluate(() => { SE.ed.select([]); SE.ed.doc.scheme = 'custom'; SE.ed.doc.customScheme = { roles: { line: '#000001' }, palette: [] }; SE.ed.changed('test'); });
    // reached with Tab, pressed with Enter; in the dialog, Tab to the first scheme and Enter
    await page.evaluate(() => { const s = [...document.querySelectorAll('#props input, #props select, #props button')].filter(n => n.offsetParent); s[s.indexOf(document.querySelector('#props [data-act="customFrom"]')) - 1].focus(); });
    await page.keyboard.press('Tab');
    assert.equal(await at(), 'props customFrom');
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[open]');
    await page.keyboard.press('Tab');
    const pick = await page.evaluate(() => document.activeElement.value);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    await page.waitForFunction(() => SE.ed.doc.customScheme.roles.line !== '#000001');
    assert.equal(await line(), await page.evaluate(k => SE.schemes.SCHEMES[k].roles.line, pick), 'the scheme chosen');
    assert.equal(await at(), 'props customFrom', 'the panel drawn anew: the keys on the button still');
    // Space is the button's (it opens the dialog again), not the drawing's (a pan); Esc: back on the button
    await page.keyboard.down(' ');
    assert.equal(await page.evaluate(() => SE.ed.space), false);
    await page.keyboard.up(' ');
    await page.waitForSelector('dialog[open]');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    assert.equal(await at(), 'props customFrom');
    // with the pointer: the keys to the drawing
    await page.evaluate(() => { SE.ed.doc.customScheme.roles.line = '#000001'; SE.ed.changed('test'); });
    await page.click('#props [data-act="customFrom"]');
    await page.waitForSelector('dialog[open]');
    await page.click(`dialog[open] button[value="${pick}"]`);
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    await page.waitForFunction(() => SE.ed.doc.customScheme.roles.line !== '#000001');
    assert.deepEqual([await line() !== '#000001', await at()], [true, 'canvas']);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a picture with a logo this version does not have is a Picture in the panel; a name of Object\'s own (toString, constructor) is no logo', async () => {
  const { page, errors, close } = await open();
  try {
    const head = () => page.evaluate(() => [document.querySelector('#props h3').textContent, (document.querySelector('#props .sub') || {}).textContent || '']);
    // as a drawing could hold them (the panel does not count on the file being cleaned when it is opened)
    await put(page, [{ t: 'image', id: 'L0', logo: 'wordmark', color: '#3263CD', x: 0, y: 0, w: 30, h: 6 }]);
    await page.evaluate(() => SE.ed.select(['L0']));
    assert.deepEqual(await head(), ['Amca wordmark', 'Amca logo']);
    for (const logo of ['a-later-mark', 'toString', 'constructor', '__proto__']) {
      await page.evaluate(logo => { SE.ed.doc.items = SE.ed.doc.items.filter(i => i.id !== 'L1'); SE.ed.doc.items.push({ t: 'image', id: 'L1', logo, color: '#3263CD', x: 0, y: 10, w: 30, h: 6 }); SE.ed.changed('test'); SE.ed.select(['L1']); }, logo);
      assert.deepEqual(await head(), ['Picture', 'A logo of a later version of the editor: not drawn here'], logo);
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a picture that holds both a later version\'s logo and a file is drawn, and the panel says so; U+000B in a text is a space in its fields, as in the drawing', async () => {
  const { page, errors, close } = await open();
  try {
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    await put(page, [{ t: 'image', id: 'L2', logo: 'a-later-mark', src: PNG, name: 'pic.png', x: 0, y: 0, w: 10, h: 10 },
      { t: 'text', id: 'T1', x: 0, y: 20, text: 'Input\u000bvoltage' }]);
    await page.evaluate(() => SE.ed.select(['L2']));
    const p = await page.evaluate(() => ({ h3: document.querySelector('#props h3').textContent, sub: (document.querySelector('#props .sub') || {}).textContent || '',
      file: document.querySelector('#props .val') && document.querySelector('#props .val').textContent,
      drawn: !!document.querySelector('#drawing [data-id="L2"] image') }));
    assert.deepEqual(p, { h3: 'Picture', sub: '', file: 'pic.png', drawn: true });
    // the text's field and its edit box show the line break of Word and PowerPoint as the space the drawing draws
    await page.evaluate(() => SE.ed.select(['T1']));
    assert.equal(await page.inputValue('#props textarea[data-k="text"]'), 'Input voltage');
    await page.click('#canvas', { position: { x: 5, y: 5 } }).catch(() => {});
    await page.evaluate(() => { SE.ed.select(['T1']); document.getElementById('canvas').focus(); });
    await page.keyboard.press('F2');
    await page.waitForSelector('textarea.inplace');
    assert.equal(await page.inputValue('textarea.inplace'), 'Input voltage');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => SE.model.byId(SE.ed.doc, 'T1').text), 'Input\u000bvoltage', 'nothing typed: nothing changed');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a box\'s colours: line, fill and text each under its own heading, an open palette in a box of its own that says whose it is, every row on one line beside a scrollbar', async () => {
  const { page, errors, close } = await open();
  try {
    await page.setViewportSize({ width: 1280, height: 1400 });
    const b = { t: 'box', x: 0, y: 0, w: 10, h: 6, stroke: '@line', fill: '#FBF5F0', text: 'A' };
    await put(page, [{ ...b, id: 'B' }, { ...b, id: 'C', x: 14, form: 'ellipse', keep: true }, { t: 'text', id: 'T', x: 0, y: 10, text: 'x' }]);
    // [heading, the label or aria-label of what is under it]
    const layout = id => page.evaluate(i => {
      SE.ed.select([i]);
      const out = [];
      for (const n of document.querySelectorAll('#props h4, #props .row, #props .chk')) {
        if (n.tagName === 'H4') { out.push([n.textContent]); continue; }
        const w = n.querySelector('.swatches');
        out[out.length - 1].push(w ? w.getAttribute('aria-label') : (n.matches('.chk') ? n : n.querySelector('label')).textContent.trim().split(' (')[0]);
      }
      return out.filter(x => !['Label', 'Text', 'Arrange'].includes(x[0]));
    }, id);
    assert.deepEqual(await layout('C'), [['Shape', 'Type', 'Width', 'Height', 'Keep the proportions'], ['Line', 'Line colour', 'Line width', 'Dashed'], ['Fill', 'Fill colour'], ['Text style', 'Text colour', 'Size', 'Font']]);
    assert.deepEqual((await layout('B'))[0], ['Shape', 'Type', 'Width', 'Height', 'Keep the proportions', 'Corners']);
    assert.deepEqual(await layout('T'), [['Text style', 'Text colour', 'Size', 'Font']]);
    // all three palettes open: each in its box, captioned, under its own row; the label on the line of the swatches
    await page.evaluate(() => { SE.ed.doc.scheme = 'amca'; SE.ed.changed('test'); SE.ed.select(['B']); });
    for (const k of ['stroke', 'fill', 'color']) await page.click(`#props [data-color="${k}"] .more`);
    const rows = await page.evaluate(() => [...document.querySelectorAll('#props .swatches[data-color]')].map(w => {
      const R = n => n.getBoundingClientRect(), pal = w.querySelector('.pal'), row = w.closest('.row'), label = R(row.querySelector('label')), sw = R(w.querySelector('.sw'));
      const next = row.nextElementSibling, inBox = [...pal.children].every(n => { const r = R(n), p = R(pal); return r.left > p.left && r.right < p.right && r.top > p.top && r.bottom < p.bottom; });
      return { cap: pal.querySelector('.cap').textContent, level: Math.abs((label.top + label.bottom) / 2 - (sw.top + sw.bottom) / 2) < 2, inBox, framed: parseFloat(getComputedStyle(pal).borderTopWidth) > 0,
        left: Math.round(R(pal).left - label.left), apart: Math.round((next ? R(next).top : 1e4) - R(pal).bottom) >= 10 };
    }));
    assert.deepEqual(rows, ['line', 'fill', 'text'].map(k => ({ cap: `More ${k} colours`, level: true, inBox: true, framed: true, left: 0, apart: true })));
    // closed again, a palette colour in use beside the roles, as narrow as with a scrollbar: still one line each
    const pick = await page.evaluate(() => [...document.querySelectorAll('#props [data-color="stroke"] .pal .sw')][5].dataset.v);
    for (const k of ['stroke', 'fill', 'color']) {
      await page.click(`#props [data-color="${k}"] .pal [data-v="${pick}"]`);
      await page.click(`#props [data-color="${k}"] .more`);
    }
    const lines = await page.evaluate(() => {
      document.getElementById('props').style.paddingRight = '29px';
      return [...document.querySelectorAll('#props .swatches[data-color]')].map(w => { const k = [...w.children].filter(n => n.offsetParent && !n.matches('.sep')).map(n => n.getBoundingClientRect().top); return [!!w.querySelector('.palcur'), new Set(k.map(Math.round)).size]; });
    });
    assert.deepEqual(lines, [[true, 1], [true, 1], [true, 1]]);
    assert.deepEqual([(await item(page, 'B')).stroke, (await item(page, 'B')).fill, (await item(page, 'B')).color], [pick, pick, pick]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
