// The page a new drawing starts on: US Letter, landscape, in the drawing and as the Settings' default for new
// drawings; settings saved by an older version (which hold the old default, fitted to the drawing) take the new one,
// a page chosen since is kept. Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with
// ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor } = require('./_page');

const open = browserFor(test);
const ready = page => page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && SE.app && SE.app.ready === true && document.querySelectorAll('#groups .tile').length > 0);
// The page as the drawing has it and as the editor shows it
const state = page => page.evaluate(() => {
  const E = SE.ed, pg = E.doc.page;
  const r = document.getElementById('page').getBoundingClientRect(), c = document.getElementById('canvas').getBoundingClientRect();
  const size = document.querySelector('#props select[data-k="doc.page.size"]');
  return {
    size: pg.size, orient: pg.orient, rect: SE.model.pageRect(E.doc, null),
    panel: size ? size.value : null, setting: SE.ui.settings.newPage,
    inView: r.width > 50 && r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1,
    corner: [r.left - c.left, r.top - c.top], zoom: E.view.s * 25.4 / 96,
  };
});
// A start with these settings saved (and no drawing to bring back)
async function restart(page, settings) {
  await page.evaluate(s => {
    window.onbeforeunload = null;
    SE.ed.saveNow = () => {};
    localStorage.removeItem('se:autosave');
    if (s) localStorage.setItem('se:settings', JSON.stringify(s)); else localStorage.removeItem('se:settings');
  }, settings);
  await page.reload();
  await ready(page);
}

test('a new drawing starts on a US Letter page, landscape, at 200 % from its top left corner; Shift+F shows all of it', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    let s = await state(page);
    assert.equal(s.size, 'Letter');
    assert.equal(s.orient, 'landscape');
    assert.deepEqual(s.rect, [0, 0, 279.4, 215.9]);
    assert.equal(s.panel, 'Letter', 'the Drawing panel shows it');
    assert.ok(Math.abs(s.zoom - 2) < 1e-6, `at 200 %: ${s.zoom}`);
    assert.ok(s.corner.every(v => Math.abs(v - 20) <= 1), `the page's top left corner 20 px inside the drawing area: ${s.corner}`);
    await page.focus('#canvas');
    await page.keyboard.press('Shift+F');
    s = await state(page);
    assert.ok(s.inView, 'Shift+F: the whole page is in view');
    // the Settings' default for new drawings
    assert.equal(s.setting, 'Letter');
    await page.click('button[data-cmd="settings"]');
    assert.equal(await page.evaluate(() => document.querySelector('dialog[open] select[data-k="newPage"]').value), 'Letter');
    await page.keyboard.press('Escape');
    // New: Letter again
    await page.evaluate(() => { SE.ed.doc.page.size = 'A3'; SE.ed.changed('page'); SE.ed.dirty = false; });
    await page.click('button[data-cmd="new"]');
    assert.equal((await state(page)).size, 'Letter');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('settings saved by an older version take US Letter for new drawings; a page chosen since stays', async () => {
  const { page, errors, close } = await open();
  try {
    // from before: every setting saved, the page as it was by default, a theme that was chosen
    await restart(page, { theme: 'dark', autoUpdate: 'pull', newScheme: 'sheet', newFont: 'sans-serif', newPage: 'fit', pngDpi: 300 });
    let s = await state(page);
    assert.equal(s.setting, 'Letter');
    assert.equal(s.size, 'Letter', 'the new drawing at the start');
    assert.equal(await page.evaluate(() => SE.ui.settings.theme), 'dark', 'the other settings kept');
    // an older version's settings with another page chosen: kept
    await restart(page, { theme: 'light', newPage: 'A4' });
    assert.equal((await state(page)).size, 'A4');
    // fitted to the drawing, chosen in this version's Settings: kept
    await page.click('button[data-cmd="settings"]');
    await page.selectOption('dialog[open] select[data-k="newPage"]', 'fit');
    await page.keyboard.press('Escape');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('se:settings')));
    await restart(page, saved);
    s = await state(page);
    assert.equal(s.setting, 'fit');
    assert.equal(s.size, 'fit');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
