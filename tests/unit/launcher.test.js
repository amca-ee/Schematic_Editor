// The launcher of an installed editor (installer/launch.ps1) against a GitHub answered here by a local server: it asks
// this repository (or the one config.json names) for its latest release, installs a newer one once it matches
// SHA256SUMS.txt, follows GitHub's redirect from the repository's old address (installs of 0.1.0 still name it), and
// tells the editor what it found. A release that comes slowly does not keep the editor from opening: it is installed
// once it is here. While the editor is open it installs new releases, gives up on a download that stalls or takes far
// too long, and waits when GitHub says there were too many requests; a connection that drops, or another error answer,
// is logged with its cause and address. A second window's launcher that installs a release tells the open editor. The
// uninstaller stops it and what it runs.
// Windows only (Windows PowerShell 5.1 and the setup exe).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { ROOT } = require('./_load');

const WIN = process.platform === 'win32';
const SKIP = { skip: !WIN && 'Windows only' };
const PY = process.env.PYTHON || (WIN ? 'python' : 'python3');
const version = fs.readFileSync(path.join(ROOT, 'web', 'version.js'), 'utf8').match(/'(\d+\.\d+\.\d+)'/)[1];
const NEXT = '9.9.9';
const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const REPO_ID = '/repositories/1498184033/releases/latest';       // where GitHub sends the old address

let out, exe, zip, zipNext, zipSlow;
test.before(() => {
  if (!WIN) return;
  out = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'se-launch-')));     // its long name (TEMP may be 8.3)
  const r = spawnSync(PY, [path.join(ROOT, 'tools', 'make_release.py'), '--out', out, '--exe'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  exe = path.join(out, `SchematicEditor-Setup-${version}.exe`);
  zip = fs.readFileSync(path.join(out, `SchematicEditor-${version}.zip`));
  // release NEXT: this build, its version.js saying NEXT (an installed NEXT is then not installed again). With a
  // number of seconds: its installer first writes its process id to installing.txt in the install, then waits that
  // long (a slow install, as when a virus scanner holds a folder)
  const py = path.join(out, 'renumber.py'), next = path.join(out, `SchematicEditor-${NEXT}.zip`), slow = path.join(out, 'slow.zip');
  fs.writeFileSync(py, [
    'import re, sys, zipfile',
    'src, dst, v = sys.argv[1:4]',
    'secs = sys.argv[4] if len(sys.argv) > 4 else None',
    "with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as b:",
    '    for i in a.infolist():',
    '        d = a.read(i)',
    "        if i.filename == 'app/version.js': d = re.sub(rb\"'[0-9.]+'\", (\"'\" + v + \"'\").encode(), d)",
    "        if secs and i.filename == 'installer/install.ps1':",
    "            s = \"Set-Content -LiteralPath (Join-Path $Root 'installing.txt') -Value $PID -Encoding ASCII; Start-Sleep -Seconds \" + secs + \"\\n\"",
    "            e = d.replace(b\"Step 'Copying the editor'\", s.encode() + b\"Step 'Copying the editor'\", 1)",
    '            assert e != d',
    '            d = e',
    '        b.writestr(i, d)',
  ].join('\n'));
  const n = spawnSync(PY, [py, path.join(out, `SchematicEditor-${version}.zip`), next, NEXT], { encoding: 'utf8' });
  assert.equal(n.status, 0, n.stderr);
  zipNext = fs.readFileSync(next);
  assert.match(String(spawnSync(PY, ['-c', 'import sys, zipfile; print(zipfile.ZipFile(sys.argv[1]).read("app/version.js").decode())', next], { encoding: 'utf8' }).stdout), new RegExp(`'${NEXT}'`));
  const s = spawnSync(PY, [py, path.join(out, `SchematicEditor-${version}.zip`), slow, NEXT, '30'], { encoding: 'utf8' });
  assert.equal(s.status, 0, s.stderr);
  zipSlow = fs.readFileSync(slow);
});
test.after(() => { if (out && !process.env.SE_KEEP) fs.rmSync(out, { recursive: true, force: true }); else if (out) console.log('kept: ' + out); });   // SE_KEEP=1: kept, for a look

// GitHub, answered here. gh.latest: the latest release's version (its zip: this build's, numbered NEXT for NEXT, or
// gh.zip); gh.tag: its tag, when it is not v and the version (v0.3.1-hotfix); gh.badSums: SHA256SUMS.txt does not match
// it. gh.asked: what was asked, in order; gh.times: when the latest release was asked for (ms). An answer carries an
// ETag, and a request that names it is answered 304 Not Modified (gh.notModified), as GitHub does. gh.refuse: answers
// given instead to the next questions for the latest release ({ status, headers or a function giving them }: too many
// requests, a server error). gh.stall: the number of zip downloads to stall (their headers and a little, then nothing;
// gh.stalled: when the last one began). gh.slow: the seconds a zip takes to come, at a steady pace (a slow connection
// that works). gh.drop: the number of zip downloads whose connection drops half way, gh.dropAfter ms after half the
// zip came (a mobile or VPN link lost); gh.resetApi: while true, the connection of a question for the latest release
// is reset before an answer (Windows asks again once). gh.goneSums: SHA256SUMS.txt answers 404 (an asset deleted after
// the release's answer).
function github() {
  const gh = { latest: NEXT, badSums: false, goneSums: false, asked: [], times: [], notModified: 0, refuse: [], stall: 0, stalled: 0, slow: 0, drop: 0, dropAfter: 0, resetApi: false };
  const srv = http.createServer((req, res) => {
    gh.asked.push(req.url);
    const base = `http://127.0.0.1:${srv.address().port}`, name = `SchematicEditor-${gh.latest}.zip`;
    const file = gh.zip || (gh.latest === NEXT ? zipNext : zip), etag = `"${gh.latest}"`;
    if (req.url === '/repos/emre-gurpinar/Schematic_Editor/releases/latest') {
      res.writeHead(301, { Location: base + REPO_ID });
      return res.end();
    }
    if (req.url === '/repos/amca-ee/Schematic_Editor/releases/latest' || req.url === REPO_ID) {
      gh.times.push(Date.now());
      if (gh.resetApi) return req.socket.resetAndDestroy();
      if (gh.refuse.length) {
        const a = gh.refuse.shift();
        res.writeHead(a.status, { 'Content-Type': 'application/json', ...(typeof a.headers === 'function' ? a.headers() : a.headers) });
        return res.end(a.body != null ? a.body : '{"message":"API rate limit exceeded"}');
      }
      if (req.headers['if-none-match'] === etag) { gh.notModified++; res.writeHead(304, { ETag: etag }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      return res.end(JSON.stringify({
        tag_name: gh.tag || 'v' + gh.latest, html_url: `https://github.com/amca-ee/Schematic_Editor/releases/tag/v${gh.latest}`,
        assets: [{ name, browser_download_url: `${base}/dl/${name}` }, { name: 'SHA256SUMS.txt', browser_download_url: `${base}/dl/SHA256SUMS.txt` }],
      }));
    }
    if (req.url === `/dl/${name}` && gh.stall > 0) {
      gh.stall--;
      gh.stalled = Date.now();
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': file.length });
      return res.write(file.subarray(0, 1000));
    }
    if (req.url === `/dl/${name}` && gh.drop > 0) {
      gh.drop--;
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': file.length });
      res.write(file.subarray(0, file.length >> 1));
      const t = setTimeout(() => req.socket.destroy(), gh.dropAfter);
      res.on('close', () => clearTimeout(t));
      return;
    }
    if (req.url === `/dl/${name}` && gh.slow > 0) {
      // a piece every quarter of a second
      const step = Math.ceil(file.length / (gh.slow * 4));
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': file.length });
      let i = 0;
      const t = setInterval(() => {
        res.write(file.subarray(i, i + step));
        i += step;
        if (i >= file.length) { clearInterval(t); res.end(); }
      }, 250);
      res.on('close', () => clearInterval(t));
      return;
    }
    if (req.url === `/dl/${name}`) { res.writeHead(200, { 'Content-Type': 'application/zip' }); return res.end(file); }
    if (req.url === '/dl/SHA256SUMS.txt' && !gh.goneSums) {
      const h = gh.badSums ? '0'.repeat(64) : crypto.createHash('sha256').update(file).digest('hex');
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(`${h}  ${name}\n`);
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{"message":"Not Found"}');
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => {
    gh.api = `http://127.0.0.1:${srv.address().port}`;
    gh.close = () => new Promise(c => { srv.close(c); srv.closeAllConnections(); });     // a stalled download too
    r(gh);
  }));
}
// An editor installed by the setup exe (no shortcuts), with this config.json
function install(name, cfg) {
  const root = path.join(out, name);
  const r = spawnSync(exe, ['-Root', root, '-NoShortcuts', '-NoLaunch'], { input: '', encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify(cfg));
  return root;
}
const read = (root, f) => { try { return fs.readFileSync(path.join(root, f), 'utf8').replace(/^\uFEFF/, ''); } catch (e) { return ''; } };
// The launcher's update step (-NoStart: the editor is not opened); the address it would open the editor at. Its
// process: .child.
function launch(root, ...args) {
  const before = read(root, 'launch.log').length;
  const p = spawn(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'launch.ps1'), '-NoStart', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  const run = new Promise(resolve => {
    let o = '';
    p.stdout.on('data', d => { o += d; });
    p.stderr.on('data', d => { o += d; });
    p.on('close', code => {
      const log = read(root, 'launch.log').slice(before);
      const m = log.match(/not started \(-NoStart\): (\S+)/);
      resolve({ code, out: o, log, url: m ? new URL(m[1]) : null });
    });
  });
  run.child = p;
  return run;
}
// The address's query; at (when the launcher asked GitHub, ms) is checked to be of this run, and left out
const query = u => {
  const q = Object.fromEntries(u.searchParams);
  if ('at' in q) { assert.ok(Math.abs(Date.now() - +q.at) < 120e3, `at: ${q.at}`); delete q.at; }
  return q;
};

test('the launcher asks amca-ee for the latest release, installs a newer one and tells the editor what it found', SKIP, async () => {
  const gh = await github();
  try {
    const root = install('fresh', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    const r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.equal(gh.asked[0], '/repos/amca-ee/Schematic_Editor/releases/latest');
    assert.deepEqual(gh.asked.slice(1), [`/dl/SchematicEditor-${NEXT}.zip`, '/dl/SHA256SUMS.txt']);
    assert.match(r.log, new RegExp(`updated to ${NEXT.replace(/\./g, '\\.')}`));
    assert.ok(r.url, 'it says where it would open the editor:\n' + r.log);
    assert.match(r.url.pathname, /\/app\/index\.html$/);
    assert.deepEqual(query(r.url), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor', latest: NEXT, updated: NEXT });
  } finally { await gh.close(); }
});

test('an install from before the move asks the old address, follows GitHub to amca-ee, updates, and then asks amca-ee', SKIP, async () => {
  const gh = await github();
  try {
    // 0.1.0 wrote the old address (its launcher differs from this one only in the address it names by default)
    const root = install('old', { repo: 'emre-gurpinar/Schematic_Editor', autoUpdate: true, api: gh.api });
    let r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.deepEqual(gh.asked.slice(0, 2), ['/repos/emre-gurpinar/Schematic_Editor/releases/latest', REPO_ID]);
    assert.match(r.log, new RegExp(`updated to ${NEXT.replace(/\./g, '\\.')}`));
    // the release's installer moved the config to the new address, and kept the rest
    assert.deepEqual(JSON.parse(read(root, 'config.json')), { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    // the next start asks amca-ee; the latest is the one installed
    gh.latest = version;
    gh.asked.length = 0;
    r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.deepEqual(gh.asked, ['/repos/amca-ee/Schematic_Editor/releases/latest']);
    assert.deepEqual(query(r.url), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor', latest: version });
  } finally { await gh.close(); }
});

test('a release that does not match its SHA256SUMS.txt is not installed, and the editor is told the latest', SKIP, async () => {
  const gh = await github();
  gh.badSums = true;
  try {
    const root = install('badsums', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    const r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, /does not match SHA256SUMS\.txt/);
    assert.doesNotMatch(r.log, /updated to/);
    assert.equal(read(root, 'version.txt').trim(), version);
    assert.deepEqual(query(r.url), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor', latest: NEXT });
  } finally { await gh.close(); }
});

test('with updates off in config.json the launcher does not ask GitHub, and tells the editor so', SKIP, async () => {
  const gh = await github();
  try {
    const root = install('off', { repo: 'amca-ee/Schematic_Editor', autoUpdate: false, api: gh.api });
    const r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.deepEqual(gh.asked, []);
    assert.deepEqual(query(r.url), { launcher: 'off', repo: 'amca-ee/Schematic_Editor' });
  } finally { await gh.close(); }
});

// ------------------------------------------------------------ the editor swapped in safely
// Holds a folder for ms, as a virus scanner or the indexer does for a moment: a handle on it that does not share
// delete access, so Windows refuses to rename it meanwhile. Resolves once it is held, with { done, got() }: its end,
// and whether it was held. appears: a folder that does not exist yet, held from the moment it does (the new editor
// being copied); it then resolves at once.
function hold(dir, ms, appears) {
  const q = dir.replace(/'/g, "''");
  const script = `Add-Type -Namespace SeTest -Name K -MemberDefinition '[DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] public static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sa, uint disposition, uint flags, IntPtr template);'
${appears ? `'waiting'; $t = Get-Date; while (-not (Test-Path -LiteralPath '${q}')) { if (((Get-Date) - $t).TotalSeconds -gt 60) { 'not held'; exit 1 }; Start-Sleep -Milliseconds 5 }` : ''}
$h = [SeTest.K]::CreateFile('${q}', [uint32]2147483648, 1, [IntPtr]::Zero, 3, 0x02000000, [IntPtr]::Zero)
if (-not $h -or $h.IsInvalid) { 'not held'; exit 1 }
'held'; Start-Sleep -Milliseconds ${ms}; $h.Close()`;
  return new Promise((resolve, reject) => {
    const p = spawn(PS, ['-NoProfile', '-Command', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    let got = false;
    const done = new Promise(r => p.on('close', r));
    p.stdout.on('data', d => {
      const t = String(d);
      if (/^held/m.test(t)) got = true;
      if (/not held/.test(t)) { if (appears) return; reject(new Error('could not hold ' + dir)); }
      if (/^held/m.test(t) || (appears && /^waiting/m.test(t))) resolve({ done, got: () => got });
    });
  });
}
// The setup exe over an install, as an update (async: the holder runs meanwhile)
function update(root) {
  return new Promise(resolve => {
    const p = spawn(exe, ['-Root', root, '-NoShortcuts', '-NoLaunch', '-Update'], { stdio: ['pipe', 'pipe', 'pipe'] });
    p.stdin.end();
    let o = '';
    p.stdout.on('data', d => { o += d; });
    p.stderr.on('data', d => { o += d; });
    p.on('close', code => resolve({ code, out: o }));
  });
}

test('an update goes through while the editor\'s folder is held for a moment (a virus scan, the indexer)', SKIP, async () => {
  const root = install('held', { repo: 'amca-ee/Schematic_Editor', autoUpdate: false });
  fs.writeFileSync(path.join(root, 'app', 'old.txt'), 'the editor before');
  const held = await hold(path.join(root, 'app'), 3000);
  assert.throws(() => fs.renameSync(path.join(root, 'app'), path.join(root, 'app.x')), /EPERM|EBUSY|EACCES/, 'held: Windows refuses to rename it');
  const r = await update(root);
  await held.done;
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.existsSync(path.join(root, 'app', 'index.html')), 'the new editor is in place');
  assert.ok(!fs.existsSync(path.join(root, 'app', 'old.txt')));
  assert.ok(fs.existsSync(path.join(root, 'app.prev', 'old.txt')), 'the one before is kept in app.prev');
  assert.ok(!fs.existsSync(path.join(root, 'app.new')));
});

test('an install whose editor folder is missing (an update that failed half way) starts the previous editor again', SKIP, async () => {
  const root = install('halfway', { repo: 'amca-ee/Schematic_Editor', autoUpdate: false });
  fs.renameSync(path.join(root, 'app'), path.join(root, 'app.prev'));
  const r = await launch(root);
  assert.equal(r.code, 0, r.out + r.log);
  assert.ok(fs.existsSync(path.join(root, 'app', 'index.html')), 'app.prev is the editor again');
  assert.match(r.log, /app\.prev/);
});

test('started without asking GitHub (-NoUpdate, as after a fresh install), the editor is told updates are on but nothing was found', SKIP, async () => {
  const gh = await github();
  try {
    const root = install('noupdate', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    const r = await launch(root, '-NoUpdate');
    assert.equal(r.code, 0, r.out + r.log);
    assert.deepEqual(gh.asked, []);
    assert.deepEqual(Object.fromEntries(r.url.searchParams), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor' });
  } finally { await gh.close(); }
});

test('what the launcher found is stamped with when it asked', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  try {
    const root = install('stamped', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    const t = Date.now();
    const r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    const at = +r.url.searchParams.get('at');
    assert.ok(at >= t - 5000 && at <= Date.now() + 5000, `at: ${r.url.searchParams.get('at')}`);
  } finally { await gh.close(); }
});

// ------------------------------------------------------------ new releases while the editor is open
// What the launcher tells the open editor (status.js)
function status(root) {
  const m = read(root, 'status.js').match(/window\.SE_LAUNCHER = (\{.*\});/);
  return m ? JSON.parse(m[1]) : null;
}
// A root's first launcher, started to watch: status.js says it watches, and its start's line (the editor's address,
// noted just after) is in launch.log, so that a launcher started next does not take that line for its own
const watcherUp = async root => {
  await until(() => (status(root) || {}).watching === true, 60e3);
  await until(() => /not started \(-NoStart\)/.test(read(root, 'launch.log')), 60e3);
};
const until = async (fn, ms) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out: ' + fn); await new Promise(r => setTimeout(r, 100)); } };
// A process standing in for the open editor's window (-WatchPid)
const editorWindow = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });

test('while the editor is open the launcher stays, installs a new release as soon as GitHub has it, and tells the editor', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  const win = editorWindow();
  try {
    const root = install('watch', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api, checkEvery: 1 });
    const run = launch(root, '-WatchPid', String(win.pid));
    await until(() => (status(root) || {}).watching === true, 60e3);
    const st0 = status(root);
    assert.deepEqual([st0.version, st0.latest, st0.installing, st0.failed], [version, version, '', '']);
    // nothing new: asked again with the ETag; GitHub answers 304 (the release known, not a failed check); nothing is
    // downloaded
    await until(() => gh.notModified >= 2, 30e3);
    assert.ok(!gh.asked.some(u => u.startsWith('/dl/')), gh.asked.join(' '));
    assert.doesNotMatch(read(root, 'launch.log'), /update check/);
    // a release comes out
    gh.latest = NEXT;
    await until(() => (status(root) || {}).version === NEXT, 120e3);
    const st = status(root);
    assert.deepEqual([st.latest, st.installing, st.failed, st.watching], [NEXT, '', '', true]);
    assert.ok(st.checked > Date.now() - 120e3 && st.next >= st.checked, JSON.stringify(st));
    assert.equal(read(root, 'version.txt').trim(), NEXT);
    assert.ok(fs.existsSync(path.join(root, 'app', 'index.html')));
    await new Promise(r => setTimeout(r, 3000));
    assert.equal(gh.asked.filter(u => u === `/dl/SchematicEditor-${NEXT}.zip`).length, 1, 'installed once: ' + gh.asked.join(' '));
    // the editor is closed: the launcher ends, and says so
    win.kill();
    const r = await run;
    assert.equal(r.code, 0, r.out + r.log);
    assert.equal(status(root).watching, false);
    assert.match(r.log, /watching for new releases/);
    assert.match(r.log, /updated to 9\.9\.9/);
  } finally { win.kill(); await gh.close(); }
});

test('a release that cannot be installed while the editor is open is reported to it, and the editor in use is kept', SKIP, async () => {
  const gh = await github();
  gh.latest = NEXT;
  gh.badSums = true;
  const win = editorWindow();
  try {
    const root = install('watchbad', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api, checkEvery: 1 });
    const run = launch(root, '-WatchPid', String(win.pid), '-NoUpdate');
    await until(() => (status(root) || {}).failed === NEXT, 60e3);
    assert.equal(status(root).version, version);
    assert.equal(read(root, 'version.txt').trim(), version);
    assert.ok(fs.existsSync(path.join(root, 'app', 'index.html')));
    win.kill();
    const r = await run;
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, /does not match SHA256SUMS\.txt/);
  } finally { win.kill(); await gh.close(); }
});

test('one launcher watches an install: a second one (a second window) leaves it to the first', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  const win = editorWindow();
  try {
    const root = install('watch2', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api, checkEvery: 1 });
    const first = launch(root, '-WatchPid', String(win.pid), '-NoUpdate');
    await watcherUp(root);
    const second = await launch(root, '-WatchPid', String(win.pid), '-NoUpdate');
    assert.equal(second.code, 0, second.out + second.log);
    assert.match(second.log, /another launcher watches for new releases/);
    win.kill();
    assert.equal((await first).code, 0);
  } finally { win.kill(); await gh.close(); }
});

test('with updates off the launcher does not stay', SKIP, async () => {
  const win = editorWindow();
  try {
    const root = install('watchoff', { repo: 'amca-ee/Schematic_Editor', autoUpdate: false, checkEvery: 1 });
    const t = Date.now();
    const r = await launch(root, '-WatchPid', String(win.pid));
    assert.equal(r.code, 0, r.out + r.log);
    assert.ok(Date.now() - t < 30e3);
    assert.equal(status(root), null);
  } finally { win.kill(); }
});

test('an update goes through while the new editor\'s folder is held just after it was copied', SKIP, async () => {
  const root = install('heldnew', { repo: 'amca-ee/Schematic_Editor', autoUpdate: false });
  fs.writeFileSync(path.join(root, 'app', 'old.txt'), 'the editor before');
  const held = await hold(path.join(root, 'app.new'), 3000, true);
  const r = await update(root);
  await held.done;
  assert.ok(held.got(), 'app.new was held');
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.existsSync(path.join(root, 'app', 'index.html')), 'the new editor is in place');
  assert.ok(!fs.existsSync(path.join(root, 'app', 'old.txt')));
  assert.ok(fs.existsSync(path.join(root, 'app.prev', 'old.txt')));
  assert.ok(!fs.existsSync(path.join(root, 'app.new')));
});

test('a new editor that cannot be put in place: the one before is, also after an update that failed half way', SKIP, async () => {
  for (const halfway of [false, true]) {
    const root = install(halfway ? 'stuckhalf' : 'stuck', { repo: 'amca-ee/Schematic_Editor', autoUpdate: false });
    fs.writeFileSync(path.join(root, 'app', 'old.txt'), 'the editor before');
    if (halfway) fs.renameSync(path.join(root, 'app'), path.join(root, 'app.prev'));       // left by an old installer
    const held = await hold(path.join(root, 'app.new'), 25000, true);
    const r = await update(root);
    assert.ok(held.got(), 'app.new was held');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /the editor before is kept/);
    assert.ok(fs.existsSync(path.join(root, 'app', 'old.txt')), `the editor before is in app (${halfway ? 'from app.prev' : 'put back'})`);
    await held.done;
  }
});

test('the launcher brings app.prev back while it is held for a moment, and says so only once it is', SKIP, async () => {
  const root = install('prevheld', { repo: 'amca-ee/Schematic_Editor', autoUpdate: false });
  fs.renameSync(path.join(root, 'app'), path.join(root, 'app.prev'));
  const held = await hold(path.join(root, 'app.prev'), 3000);
  const r = await launch(root);
  await held.done;
  assert.equal(r.code, 0, r.out + r.log);
  assert.ok(fs.existsSync(path.join(root, 'app', 'index.html')));
  assert.match(r.log, /the one in app\.prev is back/);
});

// ------------------------------------------------------------ downloads that stall, uninstalls, too many requests
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// When the launcher wrote a line of launch.log that matches re (ms; its clock has whole seconds)
const loggedAt = (root, re) => {
  const line = read(root, 'launch.log').split(/\r?\n/).find(l => re.test(l));
  return line ? new Date(line.slice(0, 19).replace(' ', 'T')).getTime() : 0;
};

test('a release download that stalls: the watcher gives up once no data came for a while and says why, and a launcher started meanwhile does not wait for it', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  const win = editorWindow();
  let watcher;
  try {
    const root = install('stall', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api, checkEvery: 1, stallSeconds: 8 });
    watcher = launch(root, '-WatchPid', String(win.pid), '-NoUpdate');
    await until(() => (status(root) || {}).watching === true, 60e3);
    // a release comes out, and the watcher's download of it stalls (a dead connection, a proxy that holds it)
    gh.stall = 1;
    gh.latest = NEXT;
    await until(() => gh.stalled, 60e3);
    // the editor is closed and started again meanwhile: its launcher does not wait for the watcher's download, and
    // installs the release itself
    const t = Date.now();
    const r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.ok(Date.now() - t < 40e3, `the launcher waited ${Date.now() - t} ms:\n${r.log}`);
    assert.doesNotMatch(r.log, /another launcher/);
    assert.match(r.log, /updated to 9\.9\.9/);
    // the watcher gives up on its download once no data came for a while (8 s here; 30 by default), and says why
    const why = /update while open: no data for 8 s \(the connection stalled\)/;
    await until(() => loggedAt(root, why), 60e3);
    const gaveUp = loggedAt(root, why) - gh.stalled;
    assert.ok(gaveUp > 6e3 && gaveUp < 20e3, `gave up after ${gaveUp} ms:\n${read(root, 'launch.log')}`);
    // the release the other launcher installed is not reported as one that failed; nothing is left of the downloads
    await until(() => { const s = status(root) || {}; return s.version === NEXT && s.failed === '' && s.installing === ''; }, 30e3);
    win.kill();
    assert.equal((await watcher).code, 0);
    assert.ok(!fs.existsSync(path.join(root, 'update')), 'update\\ is removed');
  } finally { win.kill(); if (watcher) watcher.child.kill(); await gh.close(); }
});

test('a connection that drops during a release\'s download or GitHub\'s answer: the launcher says why, and what it was getting', SKIP, async () => {
  const gh = await github();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    const root = install('dropped', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    // the zip's connection drops half way, once the editor is opening with the version it has (the start waits 5 s)
    gh.drop = 1;
    gh.dropAfter = 7000;
    let r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, /9\.9\.9 is still downloading/);
    // the cause and the file, not WebClient's own words ('An exception occurred during a WebClient request.')
    assert.match(r.log, new RegExp('update check: Unable to read data from the transport connection: The connection was closed: ' +
      esc(`${gh.api}/dl/SchematicEditor-${NEXT}.zip`) + '\\r?$', 'm'), r.log);
    assert.doesNotMatch(r.log, /WebClient request/);
    assert.equal(read(root, 'version.txt').trim(), version);
    assert.ok(!fs.existsSync(path.join(root, 'update')), 'update\\ is removed');
    // GitHub's answer: its connection is reset before it came
    gh.resetApi = true;
    r = await launch(root);
    gh.resetApi = false;
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, new RegExp('update check: An existing connection was forcibly closed by the remote host: ' +
      esc(`${gh.api}/repos/amca-ee/Schematic_Editor/releases/latest`) + '\\r?$', 'm'), r.log);
    assert.deepEqual(query(r.url), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor' });
  } finally { await gh.close(); }
});

// When a launcher (-NoStart) would have opened the editor, ms after t, and the address; from the launch.log lines after
// from (its length before the launcher began). Looked for as it goes: the launcher may go on after it.
async function opened(root, t, from = 0) {
  const line = () => read(root, 'launch.log').slice(from).match(/not started \(-NoStart\): (\S+)/);
  await until(line, 60e3);
  return { ms: Date.now() - t, url: new URL(line()[1]) };
}

test('a release that comes slowly at the start (4 KB/s, 90 s): the editor opens in a few seconds with the version it has, and the release is installed meanwhile', SKIP, async () => {
  const gh = await github();
  // at 4.4 KB/s whatever the zip's size is by now (90 s for 396 KB)
  gh.slow = Math.max(90, Math.ceil(zipNext.length / 4.4e3));
  const win = editorWindow();
  const runs = [];
  try {
    const cfg = { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api };
    // the editor started from its shortcut (its launcher stays while it is open; it looks every 2 s, so that it soon
    // sees the editor closed), a launcher alone (no editor open to tell), and one that allows the whole download 12 s
    // (10 minutes by default)
    const roots = [install('slow', { ...cfg, checkEvery: 2 }), install('slowalone', cfg), install('slowcap', { ...cfg, downloadSeconds: 12 })];
    const t = Date.now();
    runs.push(launch(roots[0], '-WatchPid', String(win.pid)), launch(roots[1]), launch(roots[2]));
    for (const s of await Promise.all(roots.map(r => opened(r, t)))) {
      assert.ok(s.ms < 15e3, `the editor opened after ${s.ms} ms`);
      // not told the latest release (latest=): the editor would take it for one that could not be installed
      assert.deepEqual(Object.fromEntries(s.url.searchParams), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor' });
    }
    for (const r of roots) {
      assert.equal(read(r, 'version.txt').trim(), version);
      assert.match(read(r, 'launch.log'), /9\.9\.9 is still downloading/);
    }
    // the open editor is told as it opens that the release is being installed
    const st0 = status(roots[0]);
    assert.deepEqual([st0.version, st0.latest, st0.installing, st0.failed, st0.watching], [version, NEXT, NEXT, '', true]);
    // a download that takes too long in all is given up, and the launcher says why
    const capped = await runs[2];
    assert.equal(capped.code, 0, capped.out + capped.log);
    assert.match(capped.log, /update check: not downloaded within 12 s \(the connection is too slow\)/);
    assert.equal(read(roots[2], 'version.txt').trim(), version);
    // the others go on for the 90 s (the first fix of 0.3.0 cut every download at 60 s) and install the release
    const alone = await runs[1];
    assert.equal(alone.code, 0, alone.out + alone.log);
    assert.match(alone.log, /updated to 9\.9\.9/);
    assert.ok(Date.now() - t > 80e3, `downloaded in ${Date.now() - t} ms`);
    assert.equal(read(roots[1], 'version.txt').trim(), NEXT);
    // and the open editor is told it is installed (it offers to restart into it)
    await until(() => { const s = status(roots[0]) || {}; return s.version === NEXT && s.installing === ''; }, 60e3);
    assert.deepEqual([status(roots[0]).failed, status(roots[0]).watching], ['', true]);
    assert.equal(read(roots[0], 'version.txt').trim(), NEXT);
    assert.ok(!roots.some(r => fs.existsSync(path.join(r, 'update'))), 'update\\ is removed');
    win.kill();
    const watched = await runs[0];
    assert.equal(watched.code, 0, watched.out + watched.log);
    assert.match(watched.log, /updated to 9\.9\.9/);
  } finally { win.kill(); for (const r of runs) r.child.kill(); await gh.close(); }
});

test('a second window\'s launcher, while another watches, installs a release that comes slowly once the editor is open, and tells the editor', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  const win = editorWindow();
  let watcher, second;
  try {
    const root = install('slow2', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    watcher = launch(root, '-WatchPid', String(win.pid), '-NoUpdate');
    await watcherUp(root);
    // a release comes out before the watcher's next check (in an hour), and a second window is opened: its launcher
    // finds the release, which takes 20 s to come
    gh.latest = NEXT;
    gh.slow = 20;
    const from = read(root, 'launch.log').length, t = Date.now();
    second = launch(root, '-WatchPid', String(win.pid));
    const s = await opened(root, t, from);
    assert.ok(s.ms < 15e3, `the editor opened after ${s.ms} ms`);
    assert.equal(read(root, 'version.txt').trim(), version);
    const r = await second;
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, /updated to 9\.9\.9/);
    assert.match(r.log, /another launcher watches for new releases/);
    // status.js as the watcher wrote it, with the version installed now: the open editors offer to restart into it
    const st = status(root);
    assert.deepEqual([st.version, st.installing, st.watching], [NEXT, '', true]);
    assert.ok(!fs.existsSync(path.join(root, 'update')), 'update\\ is removed');
  } finally { win.kill(); if (watcher) watcher.child.kill(); if (second) second.child.kill(); await gh.close(); }
});

test('the uninstaller also stops the installer of a release the launcher is installing, and removes the whole install', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  const win = editorWindow();
  let watcher, child = 0;
  try {
    const root = install('uninst', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api, checkEvery: 1 });
    watcher = launch(root, '-WatchPid', String(win.pid), '-NoUpdate');
    await until(() => (status(root) || {}).watching === true, 60e3);
    // a release comes out whose installer is slow (30 s): it is running when the editor is uninstalled
    gh.zip = zipSlow;
    gh.latest = NEXT;
    await until(() => read(root, 'installing.txt').trim(), 60e3);
    child = +read(root, 'installing.txt').trim();
    assert.ok(alive(child), 'the release\'s installer runs');
    // the uninstaller as Settings > Apps runs it, leaving the shortcuts, the taskbar pin and the Apps entry alone
    // (-NoShortcuts; and APPDATA elsewhere)
    const appdata = path.join(out, 'appdata');
    fs.mkdirSync(appdata, { recursive: true });
    const u = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'uninstall.ps1'), '-Yes', '-NoShortcuts'],
      { cwd: out, encoding: 'utf8', env: { ...process.env, APPDATA: appdata } });
    assert.equal(u.status, 0, u.stdout + u.stderr);
    assert.match(u.stdout, /has been removed/, u.stdout + u.stderr);
    assert.ok(!fs.existsSync(root), 'the install is gone');
    assert.ok(!alive(child), 'the release\'s installer was stopped');
    await until(() => watcher.child.exitCode !== null, 15e3);
  } finally { win.kill(); if (child && alive(child)) process.kill(child); if (watcher) watcher.child.kill(); await gh.close(); }
});

test('when GitHub answers that too many requests were made, the watcher does not ask again before it says, and says so once', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  const win = editorWindow();
  let watcher;
  try {
    const root = install('limit', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api, checkEvery: 1 });
    watcher = launch(root, '-WatchPid', String(win.pid), '-NoUpdate');
    await until(() => gh.notModified >= 1, 60e3);
    // 429 with Retry-After (s), then 403 with none left until X-RateLimit-Reset (s since 1970), as GitHub answers
    const refused = async (answer, why) => {
      gh.refuse.push(answer);
      const n = gh.times.length;
      await until(() => gh.times.length >= n + 2, 30e3);
      const t = gh.times.slice(n), wait = t[1] - t[0];
      assert.ok(wait > 5.5e3, `${why}: asked again after ${wait} ms`);
    };
    await refused({ status: 429, headers: { 'Retry-After': '6' } }, 'Retry-After');
    await refused({ status: 403, headers: () => ({ 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 7) }) }, 'X-RateLimit-Reset');
    // and then as before (304: nothing new)
    const n = gh.notModified;
    await until(() => gh.notModified >= n + 2, 30e3);
    const said = read(root, 'launch.log').match(/GitHub answered (403|429)[^\n]*/g) || [];
    assert.equal(said.length, 2, said.join('\n'));
    win.kill();
    assert.equal((await watcher).code, 0);
  } finally { win.kill(); if (watcher) watcher.child.kill(); await gh.close(); }
});

test('an error answer to a release file names the file in launch.log; status.js says when GitHub was last asked (an ask at the start that got no answer too; none after -NoUpdate)', SKIP, async () => {
  const gh = await github();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  gh.goneSums = true;
  const win = editorWindow();
  try {
    const root = install('gone', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    let r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, new RegExp('update check: The remote server returned an error: \\(404\\) Not Found: ' +
      esc(`${gh.api}/dl/SHA256SUMS.txt`) + '\\r?$', 'm'), r.log);
    assert.equal(read(root, 'version.txt').trim(), version);
    // the start's ask gets no answer (its connection reset): status.js has tried, later than checked (0)
    gh.resetApi = true;
    const t = Date.now();
    const run = launch(root, '-WatchPid', String(win.pid));
    await until(() => (status(root) || {}).watching === true, 60e3);
    const st = status(root);
    assert.equal(st.checked, 0, JSON.stringify(st));
    assert.ok(st.tried >= t - 5000 && st.tried <= Date.now(), JSON.stringify(st));
    win.kill();
    r = await run;
    assert.equal(r.code, 0, r.out + r.log);
    gh.resetApi = false;
    // started without asking (-NoUpdate, after a fresh install): not asked, so not a failed ask
    const win2 = editorWindow();
    try {
      const run2 = launch(root, '-NoUpdate', '-WatchPid', String(win2.pid));
      await until(() => (status(root) || {}).watching === true && status(root).tried === 0, 60e3);
      assert.equal(status(root).checked, 0);
      win2.kill();
      assert.equal((await run2).code, 0);
    } finally { win2.kill(); }
  } finally { win.kill(); await gh.close(); }
});

// ------------------------------------------------------------ what a launcher tells, and what the logs say
test('a second window\'s launcher that installs a release as it starts tells the open editor at once (another launcher watches)', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  const win = editorWindow();
  let watcher;
  try {
    const root = install('fast2', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api, checkEvery: 600 });
    watcher = launch(root, '-WatchPid', String(win.pid), '-NoUpdate');
    await watcherUp(root);
    // a release comes out before the watcher's next check (10 minutes here, an hour by default), and a second window is
    // opened: its launcher installs the release within its start wait (the usual case)
    gh.latest = NEXT;
    const r = await launch(root, '-WatchPid', String(win.pid));
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, /updated to 9\.9\.9/);
    assert.match(r.log, /another launcher watches for new releases/);
    assert.deepEqual(query(r.url), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor', latest: NEXT, updated: NEXT }, r.log);
    // status.js as the watcher wrote it, with the version installed now: the open editor offers to restart into it now,
    // not at the watcher's next check
    const st = status(root);
    assert.deepEqual([st.version, st.installing, st.watching], [NEXT, '', true]);
    assert.equal(gh.times.length, 1, 'only the second launcher asked');
  } finally { win.kill(); if (watcher) watcher.child.kill(); await gh.close(); }
});

test('GitHub answers with a tag that is not a version: the start counts it as an answer (status.js), with no latest', SKIP, async () => {
  const gh = await github();
  gh.latest = version;
  gh.tag = `v${version}-hotfix`;
  const win = editorWindow();
  let run;
  try {
    // (checks 10 minutes apart: status.js is the start's)
    const root = install('hotfix', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api, checkEvery: 600 });
    const t = Date.now();
    run = launch(root, '-WatchPid', String(win.pid));
    const s = await opened(root, t);
    assert.deepEqual(Object.fromEntries(s.url.searchParams), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor' });
    await until(() => (status(root) || {}).watching === true, 60e3);
    const st = status(root);
    assert.equal(gh.times.length, 1);
    // GitHub answered: checked, not later than tried (the editor would say the launcher has not reached GitHub)
    assert.equal(st.latest, '', JSON.stringify(st));
    assert.ok(st.tried >= t - 5000 && st.checked >= st.tried, JSON.stringify(st));
    assert.doesNotMatch(read(root, 'launch.log'), /update check/);
  } finally { win.kill(); if (run) run.child.kill(); await gh.close(); }
});

test('an error answer from GitHub\'s API (a wrong repository, a server error) names the address in launch.log', SKIP, async () => {
  const gh = await github();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    // a config.json that names a repository GitHub does not have: 404
    const root = install('apierr', { repo: 'amca-ee/No_Such_Repo', autoUpdate: true, api: gh.api });
    let r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, new RegExp('update check: The remote server returned an error: \\(404\\) Not Found: ' +
      esc(`${gh.api}/repos/amca-ee/No_Such_Repo/releases/latest`) + '\\r?$', 'm'), r.log);
    assert.deepEqual(query(r.url), { launcher: 'auto', repo: 'amca-ee/No_Such_Repo' });
    // GitHub fails (500)
    fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api }));
    gh.refuse.push({ status: 500, headers: {} });
    r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, new RegExp('update check: The remote server returned an error: \\(500\\) Internal Server Error: ' +
      esc(`${gh.api}/repos/amca-ee/Schematic_Editor/releases/latest`) + '\\r?$', 'm'), r.log);
    assert.deepEqual(query(r.url), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor' });
    // a network's sign-in page answers instead (200, HTML): not GitHub's answer, with the address
    gh.refuse.push({ status: 200, headers: { 'Content-Type': 'text/html' }, body: '<html><body>Sign in to the guest Wi-Fi</body></html>' });
    r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, new RegExp('update check: the answer was not a release from GitHub \\(a sign-in page of the network\\?\\): ' +
      esc(`${gh.api}/repos/amca-ee/Schematic_Editor/releases/latest`) + '\\r?$', 'm'), r.log);
    // an empty answer, and JSON that is no release: not GitHub's answer either
    for (const body of ['', 'null', '{"message":"Please sign in"}']) {
      gh.refuse.push({ status: 200, headers: {}, body });
      r = await launch(root);
      assert.equal(r.code, 0, r.out + r.log);
      assert.match(r.log, /update check: the answer was not a release from GitHub/, body + ': ' + r.log);
      // the editor is told nothing was found (no latest, no time it was asked), as for an error answer
      assert.deepEqual(query(r.url), { launcher: 'auto', repo: 'amca-ee/Schematic_Editor' }, body);
    }
    assert.equal(read(root, 'version.txt').trim(), version);
  } finally { await gh.close(); }
});

test('install.log does not log Edge\'s missing per-user App Paths entry as an error: an install, and an update by the launcher', SKIP, async () => {
  const gh = await github();
  try {
    const root = install('cleanlog', { repo: 'amca-ee/Schematic_Editor', autoUpdate: true, api: gh.api });
    const r = await launch(root);
    assert.equal(r.code, 0, r.out + r.log);
    assert.match(r.log, /updated to 9\.9\.9/);
    // each install's Edge step is followed by where Edge is, and by no 'TerminatingError(Get-ItemProperty)' line that
    // looks like the cause of a failure (a folder held for a moment, tried again, may still log its own)
    const log = read(root, 'install.log');
    assert.equal((log.match(/==> Microsoft Edge\r?\n[^\r\n]*msedge\.exe\r?\n/gi) || []).length, 2, log);
    assert.doesNotMatch(log, /Get-ItemProperty|App Paths|ERROR:/, log);
  } finally { await gh.close(); }
});
