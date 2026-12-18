// tools/make_release.py: what goes into the zip the launcher downloads, the setup exe for new PCs (on Windows), and
// their checksums.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { ROOT } = require('./_load');

const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const version = fs.readFileSync(path.join(ROOT, 'web', 'version.js'), 'utf8').match(/'(\d+\.\d+\.\d+)'/)[1];
const WIN = process.platform === 'win32';
const run = (...args) => spawnSync(PY, [path.join(ROOT, 'tools', 'make_release.py'), ...args], { encoding: 'utf8' });

test('the release zip has the installer, the app and a matching checksum', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'se-rel-'));
  try {
    const r = run('--out', out, '--tag', 'v' + version);
    assert.equal(r.status, 0, r.stderr);
    const zip = fs.readFileSync(path.join(out, `SchematicEditor-${version}.zip`));
    const names = zip.toString('latin1');
    for (const n of ['Install.cmd', 'installer/install.ps1', 'installer/launch.ps1', 'installer/launch.vbs', 'installer/edge.ps1',
      'installer/shelllink.ps1', 'installer/uninstall.ps1', 'installer/schematic.ico', 'app/index.html', 'app/version.js', 'app/vendor/sheet.js', 'app/js/editor.js']) {
      assert.ok(names.includes(n), n);
    }
    assert.ok(!names.includes('check.html'), 'the developer page stays out');
    const sums = fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'ascii').split('\n');
    // the zip's line first: installed editors look for theirs by name
    assert.equal(sums[0], crypto.createHash('sha256').update(zip).digest('hex') + `  SchematicEditor-${version}.zip`);
    if (WIN) {
      const exe = fs.readFileSync(path.join(out, `SchematicEditor-Setup-${version}.exe`));
      assert.equal(exe.subarray(0, 2).toString('latin1'), 'MZ');
      assert.equal(sums[1], crypto.createHash('sha256').update(exe).digest('hex') + `  SchematicEditor-Setup-${version}.exe`);
      assert.equal(sums.length, 3);
    }
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('the setup exe installs the editor for this user, passing its options on to install.ps1', { skip: !WIN && 'Windows only' }, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'se-rel-'));
  try {
    assert.equal(run('--out', out, '--exe').status, 0);
    const exe = path.join(out, `SchematicEditor-Setup-${version}.exe`), root = path.join(out, 'installed');
    // no shortcuts, no entry in Settings > Apps, no editor started: only the files
    const r = spawnSync(exe, ['-Root', root, '-NoShortcuts', '-NoLaunch'], { encoding: 'utf8', input: '' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`Schematic Editor ${version.replace(/\./g, '\\.')} is installed`));
    assert.equal(fs.readFileSync(path.join(root, 'version.txt'), 'ascii').trim(), version);
    for (const f of ['app/index.html', 'app/js/model.js', 'launch.ps1', 'launch.vbs', 'uninstall.ps1', 'schematic.ico', 'config.json']) {
      assert.ok(fs.existsSync(path.join(root, f)), f);
    }
    // an option install.ps1 does not have: it fails, the exe says so and passes the failure on (no wait for a key)
    const bad = spawnSync(exe, ['-Root', root, '-NoSuchOption'], { encoding: 'utf8', input: '' });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stdout, /The installation failed/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('the setup exe builds into a folder with a comma in its name, and no old checksum file stays', { skip: !WIN && 'Windows only' }, () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'se-rel-')), 'rel two, x');
  try {
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), 'old\n');
    const r = run('--out', out, '--exe');
    assert.equal(r.status, 0, r.stderr);
    const exe = fs.readFileSync(path.join(out, `SchematicEditor-Setup-${version}.exe`));
    assert.match(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'ascii'),
      new RegExp(crypto.createHash('sha256').update(exe).digest('hex') + '  SchematicEditor-Setup-'));
  } finally { fs.rmSync(path.dirname(out), { recursive: true, force: true }); }
});

test('the setup exe: the log it names on a failure is the one written (under -Root), or none; it clears what it left in %TEMP%', { skip: !WIN && 'Windows only' }, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'se-rel-'));
  try {
    assert.equal(run('--out', out, '--exe').status, 0);
    const exe = path.join(out, `SchematicEditor-Setup-${version}.exe`), root = path.join(out, 'installed');
    // its own %TEMP%: a folder a stopped setup left a day ago, and one of a setup running now
    const tmp = path.join(out, 'tmp'), old = path.join(tmp, 'SchematicEditor-setup-old'), now = path.join(tmp, 'SchematicEditor-setup-now');
    fs.mkdirSync(old, { recursive: true }); fs.mkdirSync(now);
    const day = new Date(Date.now() - 24 * 3600e3);
    fs.utimesSync(old, day, day);
    const env = Object.assign({}, process.env, { TEMP: tmp, TMP: tmp });
    const go = (...a) => spawnSync(exe, a, { encoding: 'utf8', input: '', env });
    // version.txt a folder: the install fails after its log is started, in -Root
    fs.mkdirSync(path.join(root, 'version.txt'), { recursive: true });
    const late = go('-Root', root, '-NoShortcuts', '-NoLaunch');
    assert.notEqual(late.status, 0);
    // (the temp folder may come by its short 8.3 name; the exe names the log by its long one)
    const log = late.stdout.match(/Log: (.+)/);
    assert.ok(log, late.stdout);
    assert.equal(fs.realpathSync.native(log[1].trim()), fs.realpathSync.native(path.join(root, 'install.log')));
    // a bad option fails before any log: none is named
    const early = go('-Root', path.join(out, 'nowhere'), '-NoSuchOption');
    assert.notEqual(early.status, 0);
    assert.match(early.stdout, /The installation failed/);
    assert.doesNotMatch(early.stdout, /Log:/);
    // the old leftover is gone, the running one stays, and the runs left nothing of their own
    assert.deepEqual(fs.readdirSync(tmp), ['SchematicEditor-setup-now']);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('an install over one from before the move to amca-ee points its updates at amca-ee, and keeps its settings', { skip: !WIN && 'Windows only' }, () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'se-rel-'));
  try {
    assert.equal(run('--out', out, '--exe').status, 0);
    const exe = path.join(out, `SchematicEditor-Setup-${version}.exe`);
    const cfgOf = root => JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
    // a new install
    const fresh = path.join(out, 'fresh');
    assert.equal(spawnSync(exe, ['-Root', fresh, '-NoShortcuts', '-NoLaunch'], { input: '' }).status, 0);
    assert.deepEqual(cfgOf(fresh), { repo: 'amca-ee/Schematic_Editor', autoUpdate: true });
    // version 0.1.0 wrote the old address; this user had turned updates off
    const old = path.join(out, 'old');
    fs.mkdirSync(old);
    fs.writeFileSync(path.join(old, 'config.json'), '{ "repo": "emre-gurpinar/Schematic_Editor", "autoUpdate": false }\r\n');
    assert.equal(spawnSync(exe, ['-Root', old, '-NoShortcuts', '-NoLaunch', '-Update'], { input: '' }).status, 0);
    assert.deepEqual(cfgOf(old), { repo: 'amca-ee/Schematic_Editor', autoUpdate: false });
    // another repository someone chose (a fork) stays
    const fork = path.join(out, 'fork');
    fs.mkdirSync(fork);
    fs.writeFileSync(path.join(fork, 'config.json'), '{ "repo": "someone/Schematic_Editor", "autoUpdate": true }');
    assert.equal(spawnSync(exe, ['-Root', fork, '-NoShortcuts', '-NoLaunch', '-Update'], { input: '' }).status, 0);
    assert.equal(cfgOf(fork).repo, 'someone/Schematic_Editor');
    // a config.json it cannot read as text (empty) or cannot write (read-only): the install goes on, the file stays
    const empty = path.join(out, 'empty');
    fs.mkdirSync(empty);
    fs.writeFileSync(path.join(empty, 'config.json'), '');
    let r = spawnSync(exe, ['-Root', empty, '-NoShortcuts', '-NoLaunch', '-Update'], { input: '', encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(fs.readFileSync(path.join(empty, 'config.json'), 'utf8'), '');
    const ro = path.join(out, 'readonly'), roCfg = path.join(ro, 'config.json');
    fs.mkdirSync(ro);
    fs.writeFileSync(roCfg, '{ "repo": "emre-gurpinar/Schematic_Editor", "autoUpdate": true }');
    fs.chmodSync(roCfg, 0o444);
    try {
      r = spawnSync(exe, ['-Root', ro, '-NoShortcuts', '-NoLaunch', '-Update'], { input: '', encoding: 'utf8' });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /config\.json/, 'it says the file was left as it was');
      assert.equal(cfgOf(ro).repo, 'emre-gurpinar/Schematic_Editor');
    } finally { fs.chmodSync(roCfg, 0o666); }
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('nothing in the editor or its installer names the repository by its old address', () => {
  const found = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(js|ps1|vbs|cmd|html|css|md|yml|py|cs)$/.test(e.name) && !/vendor/.test(f)) {
        fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
          // install.ps1 may name it once more: to move an old install's config to the new address
          if (/emre-gurpinar\/Schematic_Editor/i.test(l) && !/old address/i.test(l)) found.push(`${path.relative(ROOT, f)}:${i + 1}`);
        });
      }
    }
  };
  for (const d of ['web', 'installer', '.github']) walk(path.join(ROOT, d));
  for (const f of ['README.md', 'RELEASING.md']) {
    fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((l, i) => { if (/emre-gurpinar\/Schematic_Editor/i.test(l)) found.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(found, []);
});

test('a tag that does not match web/version.js is refused', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'se-rel-'));
  try {
    const r = run('--out', out, '--tag', 'v9.9.9');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /does not match/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});
