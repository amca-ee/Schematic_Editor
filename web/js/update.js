// The link to the symbol repo: which sheet is in use, whether GitHub has a newer one, and pulling it.
// Network: two GET requests to GitHub's public API and raw files, nothing about the drawing is sent.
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
    const r = await fetch(RAW(info.sha), { cache: 'no-store' });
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

  SE.update = { REPO, FILE, activeSheet, check, pull, diff, COMPARE, COMMIT };
})(window.SE = window.SE || {});
