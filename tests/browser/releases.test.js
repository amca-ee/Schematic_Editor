// The editor's own releases: the editor asks this repository (amca-ee/Schematic_Editor, or the fork its launcher names)
// for its latest release, at start (unless the launcher just did and says what it found), twice a day while it is open,
// and from About; a newer one is told of, with how it comes (the installed editor installs it: at start, and while it
// is open its launcher does and says so in status.js, and the editor offers to restart into it) or where to get it.
// GitHub is answered here (nothing goes out). Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from
// file:// as the installed app is, without ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { browserFor } = require('./_page');

const open = browserFor(test);
const RELEASE_API = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/?#]+)\/releases\/latest$/;
const VERSION = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', 'web', 'version.js'), 'utf8').match(/'(\d+\.\d+\.\d+)'/)[1];
const release = v => ({ json: { tag_name: 'v' + v, name: v, html_url: `https://github.com/amca-ee/Schematic_Editor/releases/tag/v${v}`, published_at: '2027-01-15T10:00:00Z', assets: [] } });
const later = () => VERSION.replace(/^(\d+)\.(\d+)\..*$/, (m, a, b) => `${a}.${+b + 1}.0`);      // the next minor version

// The editor with GitHub answered by answer(repo) → { status, json }: the repositories asked for their latest release,
// in order (gh.asked); the symbol sheet's check gets no commit (it then has nothing to say), or more.sheet's.
// more.init: run in the page before it loads (each load); more.page: given the page before it loads; more.url: another
// copy of the editor.
async function openWith(query, answer, more = {}) {
  const gh = { asked: [], answer };
  const r = await open({
    query,
    url: more.url,
    page: more.page,
    context: async ctx => {
      if (more.init) await ctx.addInitScript(more.init);
      await ctx.route(/^https?:\/\//, rt => rt.abort());
      await ctx.route(/^https:\/\/api\.github\.com\/repos\/upb-lea\//, rt => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(more.sheet || []) }));
      await ctx.route(RELEASE_API, rt => {
        const repo = rt.request().url().match(RELEASE_API)[1];
        gh.asked.push(repo);
        const a = gh.answer(repo);
        rt.fulfill({ status: a.status || 200, contentType: 'application/json', body: JSON.stringify(a.json || { message: 'API rate limit exceeded' }) });
      });
    },
  });
  // what window.open is given (the release page)
  await r.page.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; });
  return Object.assign(r, { gh });
}
const until = async (fn, ms = 8000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 50)); } };
const banner = page => page.evaluate(() => { const b = document.getElementById('banner'); return b.hidden ? null : { text: b.textContent, buttons: [...b.querySelectorAll('button')].map(n => n.textContent) }; });
// The launcher's address for what it found at this start (a moment ago)
const found = v => `latest=${v}&at=${Date.now()}`;
const ver = page => page.evaluate(() => { const b = document.getElementById('ver'); return { text: b.textContent, isNew: b.classList.contains('new') }; });
// Real errors: a refused answer is reported by the browser as a resource that failed to load
const real = errors => errors.filter(e => !/Failed to load resource/.test(e));
const quiet = ms => new Promise(r => setTimeout(r, ms));          // the start's checks have had their time

test('the editor asks this repository for its latest release, and tells of a newer one with where to get it', async () => {
  const next = later();
  const { page, errors, close, gh } = await openWith('', () => release(next));
  try {
    await page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    assert.deepEqual(gh.asked, ['amca-ee/Schematic_Editor']);
    const b = await banner(page);
    assert.match(b.text, new RegExp(`Schematic Editor ${next} is out`));
    assert.match(b.text, new RegExp(`this is ${VERSION.replace(/\./g, '\\.')}`));
    assert.deepEqual(b.buttons, ['Download', 'Later']);
    await page.click('#banner button:has-text("Download")');
    assert.deepEqual(await page.evaluate(() => window.__opened), [`https://github.com/amca-ee/Schematic_Editor/releases/tag/v${next}`]);
    const v = await ver(page);
    assert.ok(v.isNew, 'the version in the header says so too');
    assert.match(v.text, new RegExp(next.replace(/\./g, '\\.')));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('started by its launcher, the editor uses what the launcher found; a newer release installs at the next start', async () => {
  const next = later();
  // the launcher asked and this is the latest: GitHub is not asked again
  let r = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(VERSION)}`, () => release(next));
  try {
    await quiet(3500);
    assert.deepEqual(r.gh.asked, []);
    assert.equal(await banner(r.page), null);
    assert.equal((await ver(r.page)).isNew, false);
    assert.deepEqual(real(r.errors), []);
  } finally { await r.close(); }
  // the launcher found a newer one and could not install it
  r = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(next)}`, () => release(next));
  try {
    await r.page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    assert.deepEqual(r.gh.asked, []);
    const b = await banner(r.page);
    assert.match(b.text, new RegExp(`${next.replace(/\./g, '\\.')} is out`));
    assert.match(b.text, /could not be installed/);
    assert.match(b.text, /tried again within the hour/);
    assert.ok(b.buttons.includes('Download'));
    assert.deepEqual(real(r.errors), []);
  } finally { await r.close(); }
  // the launcher could not ask (no network at the start): the editor asks; the launcher's watcher, which stays while
  // the editor is open (its status.js says so), installs it (and the editor then asks to restart): the header says it
  // is out, no bar yet
  const app = installed();
  app.status({});
  r = await openWith('launcher=auto&repo=amca-ee%2FSchematic_Editor', () => release(next), { url: app.url });
  try {
    await until(() => r.gh.asked.length === 1);
    assert.deepEqual(r.gh.asked, ['amca-ee/Schematic_Editor']);
    await r.page.waitForFunction(() => document.getElementById('ver').classList.contains('new'), null, { timeout: 8000 });
    assert.match((await ver(r.page)).text, new RegExp(`${next.replace(/\./g, '\\.')} is out`));
    await quiet(300);
    assert.equal(await banner(r.page), null);
    await r.page.click('#ver');
    assert.match(await r.page.textContent('dialog[open]'), /within the hour while it is open/);
    assert.deepEqual(real(r.errors), []);
  } finally { await r.close(); app.remove(); }
  // updates off for this install (config.json): the editor asks, and says where to get it
  r = await openWith('launcher=off&repo=amca-ee%2FSchematic_Editor', () => release(next));
  try {
    await r.page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    assert.deepEqual(r.gh.asked, ['amca-ee/Schematic_Editor']);
    const b = await banner(r.page);
    assert.match(b.text, /Updates are off for this install/);
    assert.ok(b.buttons.includes('Download'));
    assert.deepEqual(r.errors, []);
  } finally { await r.close(); }
});

test('a fork the launcher names is asked instead; a name that is not owner/name is not', async () => {
  let r = await openWith('launcher=auto&repo=someone%2FSchematic_Editor', () => release(VERSION));
  try {
    await until(() => r.gh.asked.length === 1);
    assert.deepEqual(r.gh.asked, ['someone/Schematic_Editor']);
  } finally { await r.close(); }
  r = await openWith('launcher=auto&repo=..%2F..%2Fusers%2Fx', () => release(VERSION));
  try {
    await until(() => r.gh.asked.length === 1);
    assert.deepEqual(r.gh.asked, ['amca-ee/Schematic_Editor']);
  } finally { await r.close(); }
});

test('the latest release in use: nothing is shown; About says so and checks again when asked', async () => {
  const { page, errors, close, gh } = await openWith('', () => release(VERSION));
  try {
    await until(() => gh.asked.length === 1);
    await quiet(300);
    assert.equal(await banner(page), null);
    assert.equal((await ver(page)).isNew, false);
    await page.click('#ver');
    const about = await page.textContent('dialog[open]');
    assert.match(about, new RegExp(`Schematic Editor ${VERSION.replace(/\./g, '\\.')}`));
    assert.match(about, /This is the latest release/);
    assert.match(about, /amca-ee\/Schematic_Editor/);
    await page.click('dialog[open] button:has-text("Check now")');
    await until(() => gh.asked.length === 2);
    await page.waitForSelector('.toast');
    assert.match(await page.textContent('.toast'), /is the latest release/);
    // a release comes out while the editor is open: Check now tells of it
    const next = later();
    gh.answer = () => release(next);
    await page.click('#ver');
    await page.click('dialog[open] button:has-text("Check now")');
    await page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    assert.match((await banner(page)).text, new RegExp(`${next.replace(/\./g, '\\.')} is out`));
    await page.click('#ver');
    assert.match(await page.textContent('dialog[open]'), new RegExp(`${next.replace(/\./g, '\\.')} is out`));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('with the release check off in Settings, GitHub is not asked for the editor\'s releases but from About', async () => {
  const { page, errors, close, gh } = await openWith('', () => release(VERSION), { page: p => p.clock.install() });
  try {
    await page.clock.runFor(2500);
    await until(() => gh.asked.length === 1);
    await page.click('button[data-cmd="settings"]');
    await page.selectOption('dialog[open] select[data-k="appUpdates"]', 'off');
    await page.keyboard.press('Escape');
    await page.reload();
    await seen(page, () => window.SE && SE.app && SE.app.ready === true);
    await page.clock.runFor(2500);
    await quiet(300);
    assert.equal(gh.asked.length, 1, 'not asked at the start');
    await page.clock.runFor('12:01:00');
    await quiet(300);
    assert.equal(gh.asked.length, 1, 'nor twice a day');
    await page.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; });
    await page.click('#ver');
    assert.match(await page.textContent('dialog[open]'), /not checked/i);
    await page.click('dialog[open] button:has-text("Check now")');
    await until(() => gh.asked.length === 2);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('GitHub refusing (rate limit): nothing is shown at the start; Check now says why', async () => {
  const { page, errors, close, gh } = await openWith('', () => ({ status: 403 }));
  try {
    await until(() => gh.asked.length === 1);
    await quiet(300);
    assert.equal(await banner(page), null);
    await page.click('#ver');
    await page.click('dialog[open] button:has-text("Check now")');
    await page.waitForSelector('.toast');
    const t = await page.textContent('.toast');
    assert.match(t, /Could not check for a newer editor/);
    assert.match(t, /403/);
    assert.deepEqual(real(errors), []);
  } finally { await close(); }
});

test('a window left open asks again twice a day, and tells of a release once', async () => {
  const next = later();
  const { page, errors, close, gh } = await openWith('', () => release(VERSION), { page: p => p.clock.install() });
  try {
    await until(() => gh.asked.length === 1);
    assert.equal(await banner(page), null);
    gh.answer = () => release(next);
    await page.clock.runFor('11:58:00');
    await quiet(300);
    assert.equal(gh.asked.length, 1, 'not before 12 hours');
    await page.clock.runFor('00:04:00');
    await until(() => gh.asked.length === 2);
    await page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    await page.click('#banner button:has-text("Later")');
    await page.clock.runFor('12:00:00');
    await until(() => gh.asked.length === 3);
    await quiet(300);
    assert.equal(await banner(page), null, 'the same release is not told of again');
    assert.ok((await ver(page)).isNew, 'the header still says so');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('versions compare part by part', async () => {
  const { page, close } = await open();
  try {
    const r = await page.evaluate(() => [['0.10.0', '0.9.9'], ['0.2.0', '0.2.0'], ['1.0.0', '0.9.9'], ['0.2.0', '0.10.0'], ['v0.3.0', '0.2.0'], ['0.2.1', '0.2']]
      .map(([a, b]) => SE.update.newerVersion(a, b)));
    assert.deepEqual(r, [true, false, true, false, true, true]);
  } finally { await close(); }
});

test('a reload, or a launcher answer from long ago, is not taken for what the launcher found: the editor asks GitHub', async () => {
  const next = later();
  // started by the launcher, which found a newer release it could not install
  let r = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(next)}`, () => release(VERSION));
  try {
    await r.page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    assert.deepEqual(r.gh.asked, []);
    // a reload (the address is the same): GitHub now says this is the latest
    await r.page.reload();
    await r.page.waitForFunction(() => window.SE && SE.app && SE.app.ready === true);
    await until(() => r.gh.asked.length === 1);
    await quiet(300);
    assert.equal(await banner(r.page), null);
    assert.equal((await ver(r.page)).isNew, false);
    await r.page.click('#ver');
    assert.match(await r.page.textContent('dialog[open]'), /This is the latest release/);
    assert.deepEqual(real(r.errors), []);
  } finally { await r.close(); }
  // an address from an hour ago (a window restored by Edge)
  r = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&latest=${next}&at=${Date.now() - 3600e3}`, () => release(VERSION));
  try {
    await until(() => r.gh.asked.length === 1);
    await quiet(300);
    assert.equal(await banner(r.page), null);
  } finally { await r.close(); }
});

test('an editor just updated by an older launcher (it says only ?updated=) knows it is installed and updates itself', async () => {
  const next = later();
  const { page, errors, close, gh } = await openWith(`updated=${VERSION}`, () => release(next));
  try {
    await page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    assert.deepEqual(gh.asked, ['amca-ee/Schematic_Editor']);
    assert.match((await banner(page)).text, /installs itself the next time you start the editor/);
    await page.click('#ver');
    assert.match(await page.textContent('dialog[open]'), /installs a newer release itself when it starts/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a newer editor and a newer symbol sheet: both are told of, and closing one leaves the other', async () => {
  const next = later();
  const sheet = [{ sha: 'f00dfeedf00dfeedf00dfeedf00dfeedf00dfeed', commit: { committer: { date: '2099-01-01T00:00:00Z' }, message: 'More symbols' } }];
  const { page, errors, close } = await openWith('', () => release(next), {
    sheet, init: () => localStorage.setItem('se:settings', JSON.stringify({ autoUpdate: 'ask', v: 2 })),
  });
  try {
    await page.waitForFunction(() => document.querySelectorAll('#banner .bar').length === 2, null, { timeout: 8000 });
    const bars = await page.evaluate(() => [...document.querySelectorAll('#banner .bar')].map(b => b.textContent));
    assert.ok(bars.some(t => /symbol library has an update/.test(t)), bars.join(' | '));
    assert.ok(bars.some(t => new RegExp(`Schematic Editor ${next.replace(/\./g, '\\.')} is out`).test(t)), bars.join(' | '));
    await page.click('#banner .bar:has-text("is out") button:has-text("Later")');
    const left = await page.evaluate(() => [...document.querySelectorAll('#banner .bar')].map(b => b.textContent));
    assert.equal(left.length, 1);
    assert.match(left[0], /symbol library has an update/);
    await page.click('#banner .bar button:has-text("Later")');
    assert.equal(await banner(page), null, 'none left: the banner area goes');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

// An installed editor: a copy of web/ as <root>\app, with <root>\status.js as its launcher writes it while it watches
// for new releases; version(v) puts release v in app\ (as the launcher's installer does).
function installed() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'se-app-')));
  fs.cpSync(path.join(__dirname, '..', '..', 'web'), path.join(root, 'app'), { recursive: true });
  const status = st => fs.writeFileSync(path.join(root, 'status.js'), `// written by launch.ps1 for the open editor\r\nwindow.SE_LAUNCHER = ${JSON.stringify(Object.assign(
    { version: VERSION, latest: VERSION, checked: Date.now(), next: Date.now() + 3600e3, installing: '', failed: '', watching: true }, st))};\r\n`);
  const version = v => fs.writeFileSync(path.join(root, 'app', 'version.js'),
    fs.readFileSync(path.join(root, 'app', 'version.js'), 'utf8').replace(/'\d+\.\d+\.\d+'/, `'${v}'`));
  return { root, url: pathToFileURL(path.join(root, 'app', 'index.html')).href, status, version, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}
const minute = page => page.evaluate(() => SE.app.readLauncher());       // what the editor does every minute
// Wait for fn(arg) to be true in the page, asking from here (the page's own timers are fake under page.clock)
async function seen(page, fn, arg, ms = 8000) {
  const t = Date.now();
  while (!(await page.evaluate(fn, arg).catch(() => false))) { if (Date.now() - t > ms) throw new Error('timed out: ' + fn); await quiet(50); }
}

test('while the editor is open its launcher installs a new release: the editor offers to restart into it, and keeps the drawing', async () => {
  const next = later(), app = installed();
  app.status({});
  const { page, errors, close, gh } = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(VERSION)}`, () => release(next), { url: app.url, page: p => p.clock.install() });
  try {
    await page.clock.runFor(1500);
    await quiet(300);
    assert.equal(await banner(page), null);
    assert.equal((await ver(page)).isNew, false);
    // a drawing, saved to a file (its handle: a stand-in here, as file:// pages have no file system of their own to
    // make one in without asking; a real FileSystemFileHandle is stored the same way)
    await page.evaluate(() => {
      const E = SE.ed;
      E.addItem({ t: 'text', x: 4, y: 4, text: 'kept across the restart' });
      E.fileName = 'buck.schematic.json';
      E.fileHandle = { kind: 'file', name: 'buck.schematic.json' };
    });
    // being installed
    app.status({ installing: next });
    await minute(page);
    await seen(page, v => document.getElementById('ver').textContent.includes(`installing ${v}`), next);
    assert.equal(await banner(page), null);
    // installed
    app.version(next);
    app.status({ version: next, latest: next });
    await page.clock.runFor(61e3);
    await seen(page, () => !document.getElementById('banner').hidden);
    const b = await banner(page);
    assert.match(b.text, new RegExp(`Schematic Editor ${next.replace(/\./g, '\\.')} is installed`));
    assert.deepEqual(b.buttons, ['Restart now', 'What’s new', 'Later']);
    assert.match((await ver(page)).text, new RegExp(`${next.replace(/\./g, '\\.')} installed`));
    await page.click('#ver');
    assert.match(await page.textContent('dialog[open]'), new RegExp(`${next.replace(/\./g, '\\.')} is installed`));
    await page.keyboard.press('Escape');
    // restart
    await Promise.all([page.waitForURL(/updated=/), page.click('#banner button:has-text("Restart now")')]);
    await seen(page, () => window.SE && SE.app && SE.app.ready === true);
    const u = new URL(page.url());
    assert.deepEqual(Object.fromEntries(u.searchParams), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor', updated: next });
    const after = await page.evaluate(() => ({ v: window.SE_VERSION, texts: SE.ed.doc.items.filter(i => i.t === 'text').map(i => i.text),
      file: SE.ed.fileName, handle: SE.ed.fileHandle && SE.ed.fileHandle.name }));
    assert.deepEqual(after, { v: next, texts: ['kept across the restart'], file: 'buck.schematic.json', handle: 'buck.schematic.json' });
    assert.match(await page.textContent('.toast'), new RegExp(`Updated to ${next.replace(/\./g, '\\.')}`));
    await page.clock.runFor(61e3);
    await quiet(300);
    assert.equal(await banner(page), null, 'the release running is the one installed: nothing to tell');
    assert.deepEqual(real(errors), []);
    assert.ok(gh.asked.length <= 1, gh.asked.join(' '));
  } finally { await close(); app.remove(); }
});

test('Check now with a watcher there says what is true: a release found is installed within the hour or at the next start; being installed only while status.js says so', async () => {
  const next = later(), app = installed();
  app.status({});
  const { page, errors, close, gh } = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(VERSION)}`, () => release(VERSION), { url: app.url });
  try {
    await minute(page); await quiet(400);
    assert.deepEqual(gh.asked, [], 'its launcher found this release a moment ago');
    // a release comes out between two of the watcher's checks (status.js: nothing being installed)
    gh.answer = () => release(next);
    await page.click('#ver');
    await page.click('dialog[open] button:has-text("Check now")');
    await page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    let b = await banner(page);
    assert.match(b.text, new RegExp(`${next.replace(/\./g, '\\.')} is out.*It installs itself within the hour while the editor is open \\(it then asks you to restart\\), or the next time you start the editor\\.`));
    assert.doesNotMatch(b.text, /being installed/);
    assert.deepEqual(b.buttons, ['What’s new', 'OK']);
    await page.click('#banner button:has-text("OK")');
    // its watcher has it in hand: status.js says so
    app.status({ latest: next, installing: next });
    await minute(page);
    await seen(page, v => document.getElementById('ver').textContent.includes(`installing ${v}`), next);
    await page.click('#ver');
    await page.click('dialog[open] button:has-text("Check now")');
    await page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    b = await banner(page);
    assert.match(b.text, new RegExp(`${next.replace(/\./g, '\\.')} is out.*It is being installed: the editor asks you to restart when it is ready\\.`));
    assert.deepEqual(real(errors), []);
  } finally { await close(); app.remove(); }
});

test('a release the launcher could not install while the editor is open is told of once, with where to get it', async () => {
  const next = later(), app = installed();
  app.status({});
  const { page, errors, close } = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(VERSION)}`, () => release(next), { url: app.url });
  try {
    await quiet(1500);
    assert.equal(await banner(page), null);
    app.status({ latest: next, failed: next });
    await minute(page);
    await page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    await minute(page);
    await quiet(300);
    const bars = await page.evaluate(() => [...document.querySelectorAll('#banner .bar')].map(b => b.textContent));
    assert.equal(bars.length, 1, bars.join(' | '));
    assert.match(bars[0], /could not be installed \(launch\.log says why\); it is tried again within the hour/);
    await page.click('#banner button:has-text("Later")');
    await minute(page);
    await quiet(300);
    assert.equal(await banner(page), null);
    assert.deepEqual(real(errors), []);
  } finally { await close(); app.remove(); }
});

test('a copy that is not installed, or an install started by an older launcher, does not look for status.js', async () => {
  for (const q of ['', `updated=${VERSION}`, 'launcher=off&repo=amca-ee%2FSchematic_Editor']) {
    const { page, errors, close } = await openWith(q, () => release(VERSION));
    try {
      await quiet(2500);
      assert.deepEqual(errors, [], q);
    } finally { await close(); }
  }
});

test('with no watcher while the editor is open (it has ended, or Edge restored the window without its launcher), a newer release is told of: it installs at the next start', async () => {
  const next = later();
  const day = 86400e3;
  for (const [name, st] of [['ended', { watching: false }], ['long gone', { checked: Date.now() - day, next: Date.now() - day + 3600e3 }], ['none', null]]) {
    const app = installed();
    if (st) app.status(st);
    // the address the launcher gave a day ago (a window restored by Edge): GitHub is asked
    const r = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&latest=${VERSION}&at=${Date.now() - day}`, () => release(next), { url: app.url });
    try {
      await r.page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
      assert.deepEqual(r.gh.asked, ['amca-ee/Schematic_Editor'], name);
      const b = await banner(r.page);
      assert.match(b.text, new RegExp(`${next.replace(/\./g, '\\.')} is out`), name);
      assert.match(b.text, /It installs itself the next time you start the editor/, name);
      await r.page.click('#ver');
      const about = await r.page.textContent('dialog[open]');
      assert.match(about, /installs a newer release itself when it starts/, name);
      assert.doesNotMatch(about, /within the hour/, name);
      assert.deepEqual(real(r.errors), [], name);
    } finally { await r.close(); app.remove(); }
  }
});

test('a watcher that ends while the editor is open: the release it was to install is told of then, once', async () => {
  const next = later(), app = installed();
  app.status({});
  const { page, errors, close, gh } = await openWith('launcher=auto&repo=amca-ee%2FSchematic_Editor', () => release(next), { url: app.url });
  try {
    await until(() => gh.asked.length === 1);
    await page.waitForFunction(() => document.getElementById('ver').classList.contains('new'), null, { timeout: 8000 });
    await minute(page);
    await quiet(300);
    assert.equal(await banner(page), null, 'its watcher installs it');
    app.status({ watching: false });
    await minute(page);
    await page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
    assert.match((await banner(page)).text, /It installs itself the next time you start the editor/);
    await page.click('#banner button:has-text("OK")');
    await minute(page);
    await quiet(300);
    assert.equal(await banner(page), null, 'told of once');
    assert.deepEqual(real(errors), []);
  } finally { await close(); app.remove(); }
});

// A drawing with a picture too large for the automatic backup (this file:// page keeps about 5 M characters): a text
// backed up first, the picture (an SVG of 6 M characters) and a text after it; saved to a file (a stand-in handle, as
// above: its createWritable keeps what Save writes, as types, in sessionStorage; a copy of it in IndexedDB keeps only
// its kind and name).
const bigDrawing = (page, saved) => page.evaluate(async saved => {
  const E = SE.ed;
  class Handle {
    constructor(name) { this.kind = 'file'; this.name = name; }
    async createWritable() { return { write: async b => { sessionStorage.setItem('written', JSON.stringify(JSON.parse(await b.text()).items.map(i => i.t))); }, close: async () => {} }; }
  }
  E.fileName = 'buck.schematic.json';
  E.fileHandle = new Handle('buck.schematic.json');
  E.addItem({ t: 'text', x: 4, y: 4, text: 'first, backed up' });
  E.saveNow();
  const src = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/><!--') + 'x'.repeat(6e6) + encodeURIComponent('--></svg>');
  E.addItem({ t: 'image', src, x: 4, y: 10, w: 20, h: 20, name: 'photo' });
  E.addItem({ t: 'text', x: 4, y: 40, text: 'second, after the picture' });
  if (saved) await SE.app.run('save');
  E.saveNow();
}, saved);

test('Restart now with a drawing too large for the automatic backup: the bar says so, it asks to save it first, and after it the older backup is an unsaved copy, not the file', async () => {
  const next = later();
  for (const saved of [false, true]) {
    const app = installed();
    app.status({});
    const { page, errors, close } = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(VERSION)}`, () => release(VERSION), { url: app.url });
    try {
      await bigDrawing(page, saved);
      if (saved) await seen(page, () => SE.ed.dirty === false && !!sessionStorage.getItem('written'));
      await page.waitForSelector('.toast:has-text("too large for the automatic backup")');
      // installed while it is open
      app.version(next);
      app.status({ version: next, latest: next });
      await minute(page);
      await seen(page, () => /is installed/.test(document.getElementById('banner').textContent));
      // the bar promises nothing the backup cannot keep
      const promise = (await banner(page)).text;
      assert.doesNotMatch(promise, /stays as it is/);
      assert.match(promise, saved ? /buck\.schematic\.json is too large for the automatic backup: it is opened again from its file after the restart/
        : /buck\.schematic\.json is too large for the automatic backup: you are asked to save it first, and it is opened again from its file/);
      if (!saved) {
        // changes not saved: not restarted before they are; Cancel leaves everything as it is
        await page.click('#banner button:has-text("Restart now")');
        await page.waitForSelector('dialog[open]');
        assert.match(await page.textContent('dialog[open]'), /Save the drawing first: it is too large for the automatic backup/);
        await page.click('dialog[open] button:has-text("Cancel")');
        await quiet(300);
        assert.ok(!/updated=/.test(page.url()), 'not restarted');
        assert.deepEqual(await page.evaluate(() => [SE.ed.doc.items.map(i => i.t), SE.ed.dirty]), [['text', 'image', 'text'], true]);
        assert.match((await banner(page)).text, /is installed/, 'the bar stays');
        await page.click('#banner button:has-text("Restart now")');
        await Promise.all([page.waitForURL(/updated=/), page.click('dialog[open] button:has-text("Save, then restart")')]);
      } else await Promise.all([page.waitForURL(/updated=/), page.click('#banner button:has-text("Restart now")')]);
      await seen(page, () => window.SE && SE.app && SE.app.ready === true);
      // the file has all of it (it cannot be read here: a stand-in handle); the editor shows the older backup as an
      // unsaved copy, not as the file: no file name, changed, and Save asks where (not over the file)
      await seen(page, () => /Open buck\.schematic\.json again/.test(document.getElementById('banner').textContent));
      const after = await page.evaluate(() => ({ v: window.SE_VERSION, written: JSON.parse(sessionStorage.getItem('written')), texts: SE.ed.doc.items.map(i => i.text || i.t),
        handle: SE.ed.fileHandle, file: SE.ed.fileName, dirty: SE.ed.dirty, title: document.title, backup: JSON.parse(localStorage.getItem('se:autosave')).name }));
      assert.deepEqual(after, { v: next, written: ['text', 'image', 'text'], texts: ['first, backed up'], handle: null, file: '', dirty: true, title: '• Untitled — Schematic Editor', backup: '' }, `saved: ${saved}`);
      assert.match((await banner(page)).text, /did not open it again.*older backup, as an unsaved copy/);
      await page.evaluate(() => { window.__picks = []; window.showSaveFilePicker = async o => { window.__picks.push(o.suggestedName); const e = new Error('cancelled'); e.name = 'AbortError'; throw e; }; });
      await page.evaluate(() => SE.app.run('save'));
      await seen(page, () => window.__picks.length === 1);
      assert.notEqual(await page.evaluate(() => window.__picks[0]), 'buck.schematic.json');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('written')), JSON.stringify(['text', 'image', 'text']), 'the file as it was');
      assert.deepEqual(real(errors), []);
    } finally { await close(); app.remove(); }
  }
});

test('Settings ask before the symbol library is downloaded: a download that fails says why, and can be tried again', async () => {
  const sheet = [{ sha: 'f00dfeedf00dfeedf00dfeedf00dfeedf00dfeed', commit: { committer: { date: '2099-01-01T00:00:00Z' }, message: 'More symbols' } }];
  const { page, errors, close } = await openWith('', () => release(VERSION), {
    sheet, init: () => localStorage.setItem('se:settings', JSON.stringify({ autoUpdate: 'ask', v: 2 })),
  });
  try {
    await page.waitForFunction(() => /symbol library has an update/.test(document.getElementById('banner').textContent), null, { timeout: 8000 });
    await page.click('#banner button:has-text("Update now")');
    // raw.githubusercontent.com does not answer here
    await page.waitForFunction(() => /could not be downloaded/.test(document.getElementById('banner').textContent), null, { timeout: 8000 });
    const b = await banner(page);
    assert.match(b.text, /More symbols/);
    assert.match(b.text, /GitHub could not be reached/);
    assert.deepEqual(b.buttons, ['Try again', 'What changed', 'Later']);
    assert.deepEqual(real(errors), []);
  } finally { await close(); }
});

test('the bar of a release installed while the editor is open stays at the next reads of status.js until it is answered; Later hides it for good', async () => {
  const next = later(), app = installed();
  app.status({});
  const { page, errors, close } = await openWith(`launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(VERSION)}`, () => release(VERSION), { url: app.url });
  try {
    app.version(next);
    app.status({ version: next, latest: next });
    await minute(page);
    await seen(page, () => /is installed/.test(document.getElementById('banner').textContent));
    const b = await banner(page);
    assert.match(b.text, new RegExp(`Schematic Editor ${next.replace(/\./g, '\\.')} is installed\\. Restart the editor to use it: your drawing stays as it is\\.`));
    // the same status.js read twice more (a minute apart): the same bar, as it was (the keys on its button stay)
    await page.evaluate(() => { document.querySelector('#banner .bar').dataset.mark = 'first'; document.querySelector('#banner button').focus(); });
    for (let i = 0; i < 2; i++) { await minute(page); await quiet(400); }
    assert.deepEqual(await banner(page), b);
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#banner .bar').dataset.mark, document.activeElement.textContent]), ['first', 'Restart now']);
    // answered: Later; the next read does not bring it back (the header still says so)
    await page.click('#banner button:has-text("Later")');
    assert.equal(await banner(page), null);
    await minute(page); await quiet(400);
    assert.equal(await banner(page), null);
    assert.match((await ver(page)).text, new RegExp(`${next.replace(/\./g, '\\.')} installed: restart`));
    assert.deepEqual(real(errors), []);
  } finally { await close(); app.remove(); }
});

test('a watcher that has not asked GitHub yet installs the release within the hour: nothing is told; one seen asking with no answer, or overdue, installs nothing: the release is told of, with why and where to get it; About says so', async () => {
  const next = later();
  // never answered (a fresh install: its launcher started with -NoUpdate, so it has not asked: no 'tried'), its first
  // check an hour away; not answered for a day, its next check in 20 minutes; never answered, its check 10 minutes
  // overdue
  for (const [name, st, asks] of [['never', { checked: 0, latest: '', next: Date.now() + 60 * 60e3 }, true],
    ['not for a day', { checked: Date.now() - 86400e3, latest: VERSION, next: Date.now() + 20 * 60e3 }, true],
    ['overdue', { checked: 0, latest: '', next: Date.now() - 10 * 60e3 }, false],
    // its launcher asked at the start and got no answer (a proxy lets Edge through but not it): told at once
    ['not answered at the start', { checked: 0, tried: Date.now() - 60e3, latest: '', next: Date.now() + 59 * 60e3 }, false],
    ['answered, then not', { checked: Date.now() - 3 * 86400e3, tried: Date.now() - 30e3, latest: VERSION, next: Date.now() + 60 * 60e3 }, false]]) {
    const app = installed();
    app.status(st);
    // its launcher could not ask either (no latest= in the address); the editor (Edge) gets through
    const r = await openWith('launcher=auto&repo=amca-ee%2FSchematic_Editor', () => release(next), { url: app.url });
    try {
      if (asks) {
        await until(() => r.gh.asked.length === 1);
        await r.page.waitForFunction(() => document.getElementById('ver').classList.contains('new'), null, { timeout: 8000 });
        await minute(r.page); await quiet(300);
        assert.equal(await banner(r.page), null, `${name}: its watcher has not asked yet, it installs it within the hour`);
        await r.page.click('#ver');
        assert.match(await r.page.textContent('dialog[open]'), /within the hour while it is open/, name);
        await r.page.keyboard.press('Escape');
        // it asks, and GitHub does not answer it: its next check moves on, its last answer stays
        app.status(Object.assign({}, st, { next: Date.now() + 60 * 60e3 }));
        await minute(r.page);
      }
      await r.page.waitForFunction(() => !document.getElementById('banner').hidden, null, { timeout: 8000 });
      const b = await banner(r.page);
      assert.match(b.text, new RegExp(`${next.replace(/\./g, '\\.')} is out`), name);
      assert.match(b.text, /Its launcher has not reached GitHub lately \(launch\.log says why\)/, name);
      assert.deepEqual(b.buttons, ['Download', 'Later'], name);
      await r.page.click('#ver');
      const about = await r.page.textContent('dialog[open]');
      assert.match(about, /its launcher has not reached GitHub lately/, name);
      assert.doesNotMatch(about, /it then asks you to restart/, name);
      assert.deepEqual(real(r.errors), [], name);
    } finally { await r.close(); app.remove(); }
  }
});

test('started by its launcher while status.js is still the last session\'s: nothing is said for the first minutes (its new watcher is starting), then as the watcher is', async () => {
  const next = later(), day = 86400e3;
  for (const comes of [true, false]) {
    const app = installed();
    app.status({ watching: false, checked: Date.now() - day, next: Date.now() - day + 3600e3 });
    // the launcher's own check failed (no latest=): the editor asks GitHub, which has a newer release
    const r = await openWith('launcher=auto&repo=amca-ee%2FSchematic_Editor', () => release(next), { url: app.url, page: p => p.clock.install() });
    try {
      await r.page.clock.runFor(2500);
      await until(() => r.gh.asked.length === 1);
      await seen(r.page, () => document.getElementById('ver').classList.contains('new'));
      await quiet(300);
      assert.equal(await banner(r.page), null, 'not told yet');
      await r.page.click('#ver');
      assert.match(await r.page.textContent('dialog[open]'), /within the hour while it is open/);
      await r.page.keyboard.press('Escape');
      if (comes) {
        // its watcher writes status.js: it has the release in hand
        app.status({});
        await minute(r.page); await quiet(300);
        await r.page.clock.runFor(5 * 60e3);
        await minute(r.page); await quiet(400);
        assert.equal(await banner(r.page), null, 'its watcher installs it');
      } else {
        // none comes: after the first minutes, the release is told of
        await r.page.clock.runFor(60e3);
        await minute(r.page); await quiet(400);
        assert.equal(await banner(r.page), null, 'still the first minutes');
        await r.page.clock.runFor(3 * 60e3);
        await minute(r.page);
        await seen(r.page, () => !document.getElementById('banner').hidden);
        assert.match((await banner(r.page)).text, /It installs itself the next time you start the editor/);
        await r.page.click('#ver');
        assert.match(await r.page.textContent('dialog[open]'), /installs a newer release itself when it starts/);
      }
      assert.deepEqual(real(r.errors), []);
    } finally { await r.close(); app.remove(); }
  }
});

test('started by its launcher with no status.js to read: after the first minutes the release is told of (it installs at the next start)', async () => {
  const next = later(), app = installed();
  // none written (launch.log: status.js not written), the launcher's own check failed (no latest=)
  const r = await openWith('launcher=auto&repo=amca-ee%2FSchematic_Editor', () => release(next), { url: app.url, page: p => p.clock.install() });
  try {
    await r.page.clock.runFor(2500);
    await until(() => r.gh.asked.length === 1);
    await seen(r.page, () => document.getElementById('ver').classList.contains('new'));
    await quiet(300);
    assert.equal(await banner(r.page), null, 'the first minutes: its watcher may be starting');
    await r.page.clock.runFor(60e3); await quiet(300);
    assert.equal(await banner(r.page), null, 'still the first minutes');
    await r.page.clock.runFor(2 * 60e3);
    await seen(r.page, () => !document.getElementById('banner').hidden);
    assert.match((await banner(r.page)).text, new RegExp(`${next.replace(/\./g, '\\.')} is out.*It installs itself the next time you start the editor`));
    await r.page.click('#ver');
    assert.match(await r.page.textContent('dialog[open]'), /installs a newer release itself when it starts/);
    assert.deepEqual(real(r.errors), []);
  } finally { await r.close(); app.remove(); }
});

test('two windows of one install, a release installed while both are open: a read of status.js writes no backup, so a window left open never puts its drawing over the one worked in; each bar follows its own drawing', async () => {
  const next = later(), app = installed();
  app.status({});
  const q = `launcher=auto&repo=amca-ee%2FSchematic_Editor&${found(VERSION)}`;
  const { page: A, errors, close } = await openWith(q, () => release(VERSION), { url: app.url });
  try {
    const B = await A.context().newPage();
    B.on('pageerror', e => errors.push(String(e)));
    await B.goto(app.url + '?' + q);
    await seen(B, () => window.SE && SE.app && SE.app.ready === true);
    const backup = () => A.evaluate(() => { const a = JSON.parse(localStorage.getItem('se:autosave') || 'null'); return a && [a.doc.items.map(i => i.text).join('|'), a.at]; });
    await B.evaluate(() => { SE.ed.load(SE.model.newDoc(), ''); SE.ed.addItem({ t: 'text', x: 4, y: 4, text: 'B: left open' }); SE.ed.saveNow(); });
    await A.evaluate(() => { SE.ed.load(SE.model.newDoc(), ''); SE.ed.addItem({ t: 'text', x: 4, y: 4, text: 'A: work' }); SE.ed.saveNow(); });
    // installed: both windows read status.js and show the bar
    app.version(next);
    app.status({ version: next, latest: next });
    for (const p of [A, B]) { await minute(p); await seen(p, () => /is installed/.test(document.getElementById('banner').textContent)); }
    await A.evaluate(() => { SE.ed.addItem({ t: 'text', x: 4, y: 10, text: 'A: more work' }); SE.ed.saveNow(); });
    const kept = await backup();
    assert.equal(kept[0], 'A: work|A: more work');
    // B's reads, a minute apart: the backup is A's still, as it was
    for (let i = 0; i < 2; i++) { await minute(B); await quiet(300); }
    assert.deepEqual(await backup(), kept);
    for (const p of [A, B]) assert.match((await banner(p)).text, /is installed\. Restart the editor to use it: your drawing stays as it is\./);
    // A's drawing grows too large for the backup: A's bar says so at once (no read of status.js), B's is as it was
    await bigDrawing(A, false);
    await seen(A, () => /too large for the automatic backup: you are asked to save it first/.test(document.getElementById('banner').textContent));
    const last = await backup();
    assert.equal(last[0], 'A: work|A: more work|first, backed up');
    await minute(B); await quiet(300);
    assert.deepEqual(await backup(), last);
    assert.match((await banner(B)).text, /your drawing stays as it is/);
    assert.deepEqual(real(errors), []);
  } finally { await close(); app.remove(); }
});
