// tools/make_release.py: what goes into the zip the launcher downloads, and its checksum.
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
    const sums = fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'ascii');
    assert.equal(sums, crypto.createHash('sha256').update(zip).digest('hex') + `  SchematicEditor-${version}.zip\n`);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('a tag that does not match web/version.js is refused', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'se-rel-'));
  try {
    const r = run('--out', out, '--tag', 'v9.9.9');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /does not match/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});
