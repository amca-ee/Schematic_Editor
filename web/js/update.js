// The link to the symbol repo: which sheet is in use, whether GitHub has a newer one, and pulling it. And the editor's
// own repository: its latest release.
// Network: GET requests to GitHub's public API and raw files, nothing about the drawing is sent.
(function (SE) {
  'use strict';
  const REPO = 'upb-lea/Inkscape_electric_Symbols';
  const FILE = 'Inkscape_Symbols_All.svg';
  const API = `https://api.github.com/repos/${REPO}/commits?path=${encodeURIComponent(FILE)}&per_page=1`;
  const RAW = sha => `https://raw.githubusercontent.com/${REPO}/${sha}/${FILE}`;
  const COMPARE = (a, b) => `https://github.com/${REPO}/compare/${a}...${b}`;
  const COMMIT = sha => `https://github.com/${REPO}/commit/${sha}`;

  // The sheet to start from: the newer of the one bundled with the editor and the one pulled before.
  async function activeSheet() {
    const bundled = window.SE_SHEET ? { sha: SE_SHEET.sha, date: SE_SHEET.date, message: SE_SHEET.message, svg: SE_SHEET.svg, source: 'bundled' } : null;
    let pulled = null;
    try { pulled = await SE.store.get('sheet'); } catch (e) { /* no storage */ }
    if (pulled && pulled.svg && (!bundled || new Date(pulled.date) > new Date(bundled.date))) return Object.assign(pulled, { source: 'pulled' });
    return bundled;
  }

  async function latest() {
    const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}${r.status === 403 ? ' (rate limit: try again in an hour)' : ''}`);
    const c = (await r.json())[0];
    if (!c) throw new Error('no commit found');
    return { sha: c.sha, date: c.commit.committer.date, message: c.commit.message.split('\n')[0] };
  }

  // { newer: bool, info } — newer when GitHub's last change of the sheet is not the one in use and is later.
  async function check(current) {
    const info = await latest();
    const newer = info.sha !== current.sha && new Date(info.date) > new Date(current.date);
    await SE.store.set('lastCheck', { at: Date.now(), info });
    return { newer, info };
  }

  async function pull(info) {
    let r;
    try { r = await fetch(RAW(info.sha), { cache: 'no-store' }); }
    catch (e) { throw new Error('GitHub could not be reached (offline, or blocked by a proxy?)'); }   // the browser says only "Failed to fetch"
    if (!r.ok) throw new Error(`download failed (${r.status})`);
    const svg = await r.text();
    if (!/<svg[\s>]/.test(svg) || !/<symbol[\s>]/.test(svg)) throw new Error('the file is not the symbol sheet');
    return Object.assign({}, info, { svg });
  }

  // What changed between two libraries, by symbol id.
  function diff(oldLib, newLib) {
    const added = [], removed = [], changed = [];
    for (const s of newLib.symbols) {
      const o = oldLib.byId[s.id];
      if (!o) added.push(s.name);
      else if (o.markup !== s.markup || JSON.stringify(o.pins) !== JSON.stringify(s.pins)) changed.push(s.name);
    }
    for (const s of oldLib.symbols) if (!newLib.byId[s.id]) removed.push(s.name);
    return { added, removed, changed };
  }

  // ------------------------------------------------------------ the editor's releases
  // The editor's repository: the one its launcher names (config.json may name a fork), else this one.
  const APP_REPO = 'amca-ee/Schematic_Editor';
  function appRepo() {
    let r = null;
    try { r = new URLSearchParams(location.search).get('repo'); } catch (e) { /* no address */ }
    return r && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(r) && !/^\.+$/.test(r.split('/')[1]) ? r : APP_REPO;
  }
  const RELEASES = repo => `https://github.com/${repo}/releases`;
  const VERSION_RE = /^v?\d+(\.\d+){1,3}$/;
  // a newer than b (versions as x.y.z, a leading v allowed; a part left out is 0)
  function newerVersion(a, b) {
    const p = s => String(s).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
    const x = p(a), y = p(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0;
    }
    return false;
  }
  // The latest release of the editor: { version, url, date, repo }
  async function latestRelease(repo) {
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}${r.status === 403 || r.status === 429 ? ' (rate limit: try again in an hour)' : r.status === 404 ? ' (no release yet)' : ''}`);
    const j = await r.json();
    const tag = String(j.tag_name || '');
    if (!VERSION_RE.test(tag)) throw new Error(`the latest release is not a version (${tag || 'no tag'})`);
    const version = tag.replace(/^v/, '');
    const own = `${RELEASES(repo)}/tag/${encodeURIComponent(tag)}`;
    const url = typeof j.html_url === 'string' && j.html_url.startsWith(`https://github.com/`) ? j.html_url : own;
    return { version, url, date: String(j.published_at || ''), repo };
  }
  // { newer: bool, info } for the version in use
  async function checkApp(current) {
    const info = await latestRelease(appRepo());
    try { await SE.store.set('lastAppCheck', { at: Date.now(), info }); } catch (e) { /* no storage */ }
    return { newer: newerVersion(info.version, current), info };
  }

  SE.update = { REPO, FILE, activeSheet, check, pull, diff, COMPARE, COMMIT, APP_REPO, appRepo, RELEASES, VERSION_RE, newerVersion, latestRelease, checkApp };
})(window.SE = window.SE || {});
