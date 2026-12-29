// Start-up, commands, files, the symbol library and its updates.
(function (SE) {
  'use strict';
  const E = SE.ed, UI = SE.ui, X = SE.exporter, M = SE.model, esc = SE.esc;
  const $ = id => document.getElementById(id);
  const A = SE.app = {};

  // ------------------------------------------------------------ the library
  // Built-in symbols the sheet has no single symbol for.
  const BUILTIN = [
    { id: 'se:terminal', name: 'Terminal', group: 'Connections', pins: [[0, 0]], box: [-0.41, -0.41, 0.41, 0.41],
      markup: `<circle cx="0" cy="0" r="${SE.STYLE.dot}" style="fill:#ffffff;stroke:#000000;stroke-width:${SE.STYLE.stroke}"/>` },
  ];
  async function userFixes() { try { return (await SE.store.get('pinFixes')) || {}; } catch (e) { return {}; } }
  async function buildLib(sheet) {
    const t0 = performance.now();
    const fixes = Object.assign({}, window.SE_PIN_FIX || {}, await userFixes());
    const lib = SE.symlib.build(sheet.svg, { sha: sheet.sha, date: sheet.date, message: sheet.message, source: sheet.source }, fixes);
    for (const b of BUILTIN.slice().reverse()) { lib.symbols.unshift(b); lib.byId[b.id] = b; }
    lib.svg = sheet.svg;                                  // the examples are built from it when first wanted
    lib.ms = Math.round(performance.now() - t0);
    return lib;
  }
  function libLabel() {
    const m = E.lib.meta;
    // at the end of the status bar; its date goes on a narrow window (the title has it)
    $('libBtn').innerHTML = `Symbols ${esc(String(m.sha || '').slice(0, 7))}<span class="date"> · ${esc(String(m.date || '').slice(0, 10))}</span>`;
    $('libBtn').title = `Symbol library: ${SE.update.REPO}, ${m.source === 'pulled' ? 'pulled from GitHub' : 'bundled with the editor'}\n${m.message || ''}\n${E.lib.symbols.length} symbols`;
  }
  function setLib(lib) {
    E.lib = lib;
    UI.buildPalette();
    libLabel();
  }

  // ------------------------------------------------------------ banner
  // One bar per kind of news (key): the symbol library's and the editor's releases are both shown, each closed alone.
  function banner(html, buttons, key) {
    const box = $('banner');
    key = key || 'note';
    let bar = [...box.children].find(n => n.dataset.key === key);
    if (!bar) { bar = document.createElement('div'); bar.className = 'bar'; bar.dataset.key = key; box.appendChild(bar); }
    bar.innerHTML = `<span class="msg">${html}</span>` + buttons.map((x, i) => `<button type="button" data-i="${i}"${i === 0 ? ' class="primary"' : ''}>${esc(x[0])}</button>`).join('');
    box.hidden = false;
    bar.onclick = ev => {
      const n = ev.target.closest('button');
      if (!n) return;
      const fn = buttons[+n.dataset.i][1];
      if (!fn || fn() !== false) unbanner(key);
    };
  }
  function unbanner(key) {
    const box = $('banner');
    for (const n of [...box.children]) if (n.dataset.key === key) n.remove();
    box.hidden = !box.children.length;
  }
  A.banner = banner;

  // ------------------------------------------------------------ symbol library updates
  let checking = false;
  async function checkUpdates(manual) {
    if (checking) return;
    checking = true;
    try {
      const m = E.lib.meta;
      const { newer, info } = await SE.update.check({ sha: m.sha, date: m.date });
      if (!newer) { if (manual) UI.toast(`The symbol library is up to date (${String(m.sha).slice(0, 7)}, ${String(m.date).slice(0, 10)}).`); return; }
      const what = `<b>The symbol library has an update</b>: “${esc(info.message)}” (${esc(info.date.slice(0, 10))}).`;
      if (UI.settings.autoUpdate === 'pull' || manual === 'pull') { await pullUpdate(info); return; }
      // asked first (Settings): a download that fails says why, and offers to try again
      const offer = why => banner(what + (why ? ` <b>It could not be downloaded</b>: ${esc(why)}.` : ''),
        [[why ? 'Try again' : 'Update now', () => { pullUpdate(info).catch(e => offer(e.message || String(e))); }],
          ['What changed', () => { window.open(SE.update.COMPARE(m.sha, info.sha)); return false; }], ['Later', null]], 'symbols');
      offer('');
    } catch (e) {
      if (manual) UI.toast('Could not check for symbol updates: ' + e.message, 5000);
      else console.warn('symbol update check:', e.message);
    } finally { checking = false; }
  }
  A.checkUpdates = checkUpdates;
  async function pullUpdate(info) {
    const old = E.lib;
    const sheet = await SE.update.pull(info);
    let lib;
    try { lib = await buildLib(Object.assign({ source: 'pulled' }, sheet)); }
    catch (e) { UI.toast('The new symbol sheet could not be read; keeping the current one. ' + e.message, 7000); return; }
    if (!lib.symbols.length) { UI.toast('The new symbol sheet has no symbols; keeping the current one.', 7000); return; }
    await SE.store.set('sheet', { sha: sheet.sha, date: sheet.date, message: sheet.message, svg: sheet.svg });
    const d = SE.update.diff(old, lib);
    setLib(lib);
    const list = (k, l) => l.length ? `${l.length} ${k}${l.length <= 6 ? ` (${l.map(esc).join(', ')})` : ''}` : '';
    const parts = [list('new', d.added), list('changed', d.changed), list('removed', d.removed)].filter(Boolean).join(', ') || 'no symbol changed';
    // the symbols this drawing uses, as the library has them: by their own id, or by the one a copy was kept beside
    // (base); an example's own drawing of a symbol (drawn) is not the library's. Changed: their drawing or their pins.
    const used = new Set(E.doc.items.filter(i => i.t === 'part').map(i => i.sym));
    const libId = id => { const k = E.doc.symbols[id] || {}; return k.drawn ? null : lib.byId[id] ? id : k.base && lib.byId[k.base] ? k.base : null; };
    const differs = (a, b) => a.markup !== b.markup || JSON.stringify(a.pins) !== JSON.stringify(b.pins);
    const touches = d.changed.length && [...used].some(id => { const k = libId(id); return k && old.byId[k] && differs(lib.byId[k], old.byId[k]); });
    banner(`<b>Symbol library updated</b> to “${esc(info.message)}” (${esc(info.date.slice(0, 10))}): ${parts}.` +
      (touches ? ' This drawing keeps its own copies of the symbols it uses.' : ''),
      (touches ? [['Use the new symbols in this drawing', () => { UI.refreshSymbols(); }]] : []).concat([['What changed', () => { window.open(SE.update.COMPARE(old.meta.sha, info.sha)); return false; }], ['OK', null]]), 'symbols');
  }

  // ------------------------------------------------------------ the editor's releases
  // The editor asks its repository for its latest release: at start (unless its launcher has just asked and says what
  // it found), twice a day while it is open, and from About. The installed editor's launcher (launcher=auto) installs a
  // newer release when the editor starts and, while it is open, within the hour: it says so in ../status.js, which the
  // editor reads every minute, and the editor offers to restart into it. A copy that is not installed, or whose
  // updates are off, is shown where to get a newer release.
  const started = new URLSearchParams(location.search);
  // launchers before 0.3.0 name no launcher=; they say updated= after installing a release (their updates were on)
  const launcher = /^(auto|off)$/.test(started.get('launcher') || '') ? started.get('launcher') : started.get('updated') ? 'auto' : null;
  // its launcher stays while it is open and says so in ../status.js (launcher=auto)
  const watching = started.get('launcher') === 'auto';
  // What the launcher found a moment ago, at this start (not on a reload, nor from an address kept since: a window
  // restored by Edge)
  const known = started.get('latest'), knownAt = +started.get('at');
  const nav = ((performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {}).type;
  const fresh = launcher === 'auto' && !!known && SE.update.VERSION_RE.test(known) && nav !== 'reload' && nav !== 'back_forward' && knownAt > 0 && Math.abs(Date.now() - knownAt) < 10 * 60 * 1000;
  const t0 = Date.now();
  let status = null;                    // what ../status.js said last (null: none read)
  // Started by its launcher now (not a reload, nor a window Edge restored with the address of an earlier start)
  const byLauncher = watching && nav !== 'reload' && nav !== 'back_forward' && (fresh || !started.has('at'));
  let sawWatcher = false;               // a watcher has said it is there since the editor started
  const GRACE = 3 * 60e3;               // the first minutes after the launcher started the editor (see 'starting')
  // The launcher's watcher writes status.js at each of its checks (hourly): when it checks next ('next') and when
  // GitHub last answered it ('checked'). It is there while it says it watches and its next check is not long overdue.
  const there = (s, now) => {
    if (!s || s.watching !== true) return false;
    const next = +s.next || 0, every = Math.min(3600e3, Math.max(60e3, next - (+s.checked || 0)));
    return now <= next + Math.max(every, 10 * 60e3);
  };
  // The watcher's checks as the editor has seen them: its next check and its last answer at the last read (seen), and
  // whether it has since asked (its next check moved on) without an answer (missed).
  let seen = null, missed = false;
  // What the launcher's watcher does while the editor is open, from status.js:
  //  'live': it is there and GitHub answered it lately (within about two of its intervals), or it may not have asked
  //    yet: its next check is not overdue and the editor has not seen it ask without an answer (a fresh install, or
  //    its launcher could not ask at the start: its first check is still to come): it installs a new release, within
  //    the hour;
  //  'failing': it is there, GitHub has not answered it lately, and its last ask got no answer (status.js 'tried' is
  //    later than 'checked'), the editor saw it ask and get no answer, or its check is overdue (a proxy lets Edge
  //    through but not it, GitHub refuses): it installs nothing until it gets through;
  //  'starting': none yet, in the first minutes after the launcher started the editor: status.js is still the last
  //    session's (watching: false), the new watcher writes its own in a few seconds;
  //  '': none (it has ended, or the window was opened without its launcher).
  function watcher() {
    if (!watching) return '';
    const s = status, now = Date.now();
    if (there(s, now)) {
      const checked = +s.checked || 0, next = +s.next || 0, every = Math.min(3600e3, Math.max(60e3, next - checked));
      if (checked > 0 && now - checked <= 2 * every + 5 * 60e3) return 'live';
      // its last ask got no answer (tried, from launchers that say so: its launcher's own at the start too), or the
      // editor saw one go unanswered, or its check is overdue (a check takes a moment: a few minutes after it was due)
      return missed || (+s.tried || 0) > checked || now > next + 5 * 60e3 ? 'failing' : 'live';
    }
    return byLauncher && !sawWatcher && now - t0 < GRACE ? 'starting' : '';
  }
  // A read of status.js: the watcher's checks since the last one (a new next check: it asked; answered if its last
  // answer is newer too)
  function sawChecks(st) {
    if (!there(st, Date.now())) { seen = null; missed = false; return; }
    const next = +st.next || 0, checked = +st.checked || 0;
    if (seen && next > seen.next) missed = checked <= seen.checked;
    else if (seen && checked > seen.checked) missed = false;
    seen = { next, checked };
  }
  // It installs a new release while the editor is open (or is about to be there): nothing to tell of one meanwhile
  const watched = () => { const w = watcher(); return w === 'live' || w === 'starting'; };
  const rel = { out: null, installed: '', installing: '', failed: '' };
  const told = new Set();
  let appChecking = false;
  async function checkApp(manual) {
    const v = window.SE_VERSION;
    if (!v || appChecking) return;
    appChecking = true;
    try {
      const { newer, info } = await SE.update.checkApp(v);
      found(newer ? info : null, manual);
      if (!newer && manual) UI.toast(`Schematic Editor ${v} is the latest release.`);
    } catch (e) {
      if (manual) UI.toast('Could not check for a newer editor: ' + e.message, 6000);
      else console.warn('editor release check:', e.message);
    } finally { appChecking = false; }
  }
  A.checkApp = checkApp;
  // The version in the header: and what is coming
  function label() {
    const b = $('ver'), v = window.SE_VERSION;
    const news = rel.installed ? `${rel.installed} installed: restart` : rel.installing ? `installing ${rel.installing}…` : rel.out ? `${rel.out.version} is out` : '';
    b.textContent = 'v' + v + (news ? ' · ' + news : '');
    b.classList.toggle('new', !!news);
    // the header shows it as a small pill, cut off when long: its title has all of it
    b.title = news ? `Schematic Editor ${v} · ${news}: about and updates` : `Schematic Editor ${v}: about and updates`;
  }
  const releasePage = version => `${SE.update.RELEASES(SE.update.appRepo())}/tag/v${version}`;
  const openPage = url => () => { window.open(url, '_blank', 'noopener'); return false; };
  // What was found: a newer release (info) or none. failed: the launcher found it and could not install it.
  let statusRead = !watching, waiting = null;
  function found(info, manual, failed) {
    rel.out = info;
    label();
    if (!info || rel.installed) return;
    // what to say depends on whether the launcher's watcher is there: its status.js is read first
    if (!statusRead && !manual) { waiting = [info, manual, failed]; return; }
    const key = (failed ? 'failed ' : 'out ') + info.version, w = watcher();
    // its launcher installs it while the editor is open (or its watcher is about to start: told of later, if it does
    // not), and the editor then asks to restart: nothing to do now
    if (launcher === 'auto' && (w === 'live' || w === 'starting') && !failed && !manual) return;
    if (told.has(key) && !manual) return;
    told.add(key);
    const what = `<b>Schematic Editor ${esc(info.version)} is out</b> (this is ${esc(window.SE_VERSION)}).`;
    const download = [['Download', openPage(info.url)], ['Later', null]];
    if (launcher === 'auto' && !failed && w === 'failing') banner(`${what} Its launcher has not reached GitHub lately (launch.log says why): it tries again within the hour and at the next start. Or download it from the release page.`, download, 'app');
    // (a watcher there: being installed only while status.js says so; else at its next check, up to an hour away, or
    // by the launcher of the next start)
    else if (launcher === 'auto' && !failed) banner(`${what} ${w === 'live' ? (rel.installing.replace(/^v/, '') === info.version ? 'It is being installed: the editor asks you to restart when it is ready.'
      : 'It installs itself within the hour while the editor is open (it then asks you to restart), or the next time you start the editor.')
      : w === 'starting' ? 'It installs itself within the hour, or the next time you start the editor.' : 'It installs itself the next time you start the editor.'}`, [['What’s new', openPage(info.url)], ['OK', null]], 'app');
    else banner(`${what} ${failed ? `It could not be installed (launch.log says why); it is tried again ${w === 'live' || w === 'failing' ? 'within the hour' : w === 'starting' ? 'within the hour or at the next start' : 'at the next start'}.`
      : launcher === 'off' ? 'Updates are off for this install: download it from the release page.' : 'Download it from the release page.'}`, download, 'app');
  }
  // A release found and not told of while a watcher was to install it (or was about to be there): told of once none
  // is, or it fails (at each read of status.js, also one that cannot be read, and as the first minutes end)
  function retell() { if (rel.out && statusRead && !watched() && !told.has('failed ' + rel.out.version)) found(rel.out, false); }
  // The automatic backup of the drawing, written now: its time ('at') when it holds the drawing as it is, else 0 (a
  // drawing too large for the browser's storage leaves the backup from before).
  function backupNow() {
    const t = Date.now();
    if (E.saveNow() === false) return 0;
    try {
      const a = JSON.parse(localStorage.getItem('se:autosave') || 'null');
      return a && a.doc && +a.at >= t ? +a.at : 0;
    } catch (e) { return 0; }
  }
  let restarting = false;
  // Restart into the release the launcher installed. The drawing comes back from the automatic backup, and the file
  // it is saved to with it, when the backup holds it as it is (its time is kept to tell). One too large for the
  // backup is saved to its file first (else the restart would lose its changes), and opened from it again.
  // Returns false when it does not restart.
  async function restart() {
    if (restarting) return true;
    let at = backupNow();
    if (!at && E.dirty && E.doc.items.length) {
      const v = await UI.dialog(`<h2>Save the drawing first</h2><p>Save the drawing first: it is too large for the automatic backup (big pictures?), and ${esc(E.fileName || 'it')} has changes that are not saved to a file. A restart now would lose them.</p>
        <div class="foot"><button value="">Cancel</button><button value="save" class="primary">Save, then restart</button></div>`);
      if (v !== 'save' || !(await save(false))) return false;
      at = backupNow();
    }
    try {
      if (E.fileHandle || (!at && E.fileName)) await SE.store.set('reopen', { handle: E.fileHandle || null, name: E.fileName, at, when: Date.now() });
    } catch (e) { /* saved as a new file then */ }
    restarting = true;                  // the backup is written: not again as the page goes (its time would change)
    const q = new URLSearchParams();
    for (const k of ['launcher', 'repo']) if (started.has(k)) q.set(k, started.get(k));
    q.set('updated', rel.installed);
    location.replace(location.href.split(/[?#]/)[0] + '?' + q);
    return true;
  }
  A.restart = restart;
  // What a restart does with the drawing, as the bar that offers it says: the automatic backup keeps it as it is; one
  // too large for it is saved first (when it has changes) and opened again from its file. From this window's last
  // backup (backedUp): working it out never writes the backup.
  function restartKeeps() {
    if (backedUp || !E.doc.items.length) return 'Restart the editor to use it: your drawing stays as it is.';
    return `Restart the editor to use it. ${esc(E.fileName || 'The drawing')} is too large for the automatic backup: ${E.dirty
      ? 'you are asked to save it first, and it is opened again from its file' : E.fileHandle ? 'it is opened again from its file' : 'open it again from its file'} after the restart.`;
  }
  // The bar that offers to restart into release v: shown (show), else what it says brought up to date while it is
  // there (the drawing may have grown too large for the backup since), and nothing else changed.
  let restartMsg = '';
  function restartBar(v, show) {
    const bar = $('banner').querySelector('.bar[data-key="app"]');
    if (!show && !bar) return;
    const msg = `<b>Schematic Editor ${esc(v)} is installed.</b> ${restartKeeps()}`;
    if (show) banner(msg, [['Restart now', () => { restart(); return false; }], ['What’s new', openPage(releasePage(v))], ['Later', null]], 'app');
    else if (msg !== restartMsg) bar.querySelector('.msg').innerHTML = msg;
    restartMsg = msg;
  }
  // Whether this window's automatic backup held its drawing the last time it was written (E.saveNow: after each change
  // of the drawing, a Save, the restart, the window closing): false when it was too large for it. Only these write it;
  // never a timer or a read of status.js, which in a window left open would put its drawing over the one another
  // window (of the same install) backed up. The restart bar, if shown, follows it.
  let backedUp = true;
  const saveNow = E.saveNow;
  E.saveNow = () => {
    const r = saveNow();
    backedUp = r !== false;
    if (rel.installed && told.has('installed ' + rel.installed)) restartBar(rel.installed, false);
    return r;
  };
  // After a restart into a new release (?updated=): the file the drawing is saved to, as before, when the drawing the
  // backup gave back is the one the restart kept (the same time); else the drawing from its file again (the editor
  // may still read it). Failing that, what the backup gave back is an older drawing: shown as an unsaved copy (no
  // file, changed), never as the file (Save would write it over the file), and the user is told to open the file.
  async function reopenAfterRestart(restoredAt) {
    let r = null;
    try { r = await SE.store.get('reopen'); if (r) await SE.store.del('reopen'); } catch (e) { return; }
    if (!r || !(Date.now() - (r.when || r.at) < 10 * 60 * 1000)) return;
    if (r.at && r.at === restoredAt) { if (r.handle && r.name === E.fileName) E.fileHandle = r.handle; return; }
    try {
      const file = await r.handle.getFile();
      await openText(await file.text(), file.name, r.handle);
      UI.toast(`Opened ${file.name} again (too large for the automatic backup).`, 6000);
      return;
    } catch (e) { /* not read: below */ }
    E.fileName = ''; E.fileHandle = null; E.dirty = E.doc.items.length > 0;
    E.emit('file'); E.emit('dirty');
    E.saveNow();                        // the backup too: no longer under the file's name
    banner(`<b>Open ${esc(r.name || 'the drawing')} again.</b> The restart did not open it again: it is too large for the automatic backup (it is saved in its file). What is shown is an older backup, as an unsaved copy.`,
      [['Open…', () => { open(); }], ['OK', null]], 'reopen');
  }
  // What the launcher says (../status.js): a release installed while the editor is open, being installed, or failed;
  // and whether it still watches (a release found but not told of while it did is told of once it no longer does).
  function fromLauncher(st) {
    const v = window.SE_VERSION, ok = x => typeof x === 'string' && SE.update.VERSION_RE.test(x) && SE.update.newerVersion(x, v);
    if (!st || typeof st !== 'object') return;
    status = st;
    if (there(st, Date.now())) sawWatcher = true;
    sawChecks(st);
    rel.installed = ok(st.version) ? st.version : '';
    rel.installing = ok(st.installing) && !rel.installed ? st.installing : '';
    label();
    if (rel.installed) {
      const key = 'installed ' + rel.installed;
      // told of already: its bar stays until it is answered (Later) or the editor restarts (Restart now keeps it: a
      // drawing too large for the backup may want saving first); what it says of the drawing follows the drawing's
      // backups (E.saveNow above), not these reads
      if (told.has(key)) return;
      told.add(key);
      unbanner('app');                  // the bar of the release found before, now installed
      restartBar(rel.installed, true);
    } else if (ok(st.failed) && st.failed !== rel.failed) {
      rel.failed = st.failed;
      found({ version: st.failed, url: releasePage(st.failed), date: '', repo: SE.update.appRepo() }, false, true);
    } else retell();
  }
  let reads = 0, unread = 0;
  function readLauncher() {
    const s = document.createElement('script');
    const done = ok => {
      s.remove();
      const st = window.SE_LAUNCHER;
      delete window.SE_LAUNCHER;
      // none: no watcher says it is there (one seen before is gone at the second read in a row that fails: a read
      // may fail as its launcher writes it)
      if (!ok || !st) { status = null; if (++unread > 1 || !sawWatcher) retell(); }
      else { unread = 0; fromLauncher(st); }
      if (!statusRead) { statusRead = true; const w = waiting; waiting = null; if (w) found(...w); }
    };
    s.onload = () => done(true); s.onerror = () => done(false);
    s.src = `../status.js?${Date.now()}-${++reads}`;        // never the copy in the browser's cache
    document.head.appendChild(s);
  }
  A.readLauncher = readLauncher;
  // At start: what the launcher found a moment ago (fresh), else GitHub is asked; then twice a day. The launcher's
  // status.js: at once, then every minute.
  function releasesAtStart() {
    const v = window.SE_VERSION;
    if (!v || started.has('offline')) { statusRead = true; return; }
    if (watching) {
      readLauncher(); setInterval(readLauncher, 60 * 1000);
      if (byLauncher) setTimeout(retell, GRACE - (Date.now() - t0) + 1000);   // the first minutes over: no watcher came?
    }
    if (UI.settings.appUpdates !== 'off') {
      if (fresh) {
        const repo = SE.update.appRepo(), version = known.replace(/^v/, '');
        const info = { version, url: releasePage(version), date: '', repo };
        SE.store.set('lastAppCheck', { at: knownAt, info }).catch(() => {});
        if (SE.update.newerVersion(version, v)) found(info, false, true);
      } else setTimeout(() => checkApp(false), 2000);
    }
    setInterval(() => { if (UI.settings.appUpdates !== 'off') checkApp(false); }, 12 * 3600 * 1000);
  }

  // A commit's day, as people write it (17 Nov 2026)
  const day = d => { const t = new Date(String(d || '').slice(0, 10) + 'T12:00:00Z'); return isNaN(t) ? String(d || '').slice(0, 10) : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };
  async function libraryDialog() {
    const m = E.lib.meta;
    let last = null;
    try { last = await SE.store.get('lastCheck'); } catch (e) { /* none */ }
    const html = `<h2>Symbol library</h2>
      <p>Symbols from <b>${esc(SE.update.REPO)}</b> (CC0 1.0, Paderborn University LEA), file ${esc(SE.update.FILE)}.</p>
      <table>
        <tr><td>Version</td><td><a href="${esc(SE.update.COMMIT(m.sha))}" target="_blank" rel="noopener">${esc(String(m.sha).slice(0, 7))}</a> (${esc(day(m.date))}), ${m.source === 'pulled' ? 'downloaded from GitHub' : 'bundled with the editor'} · ${E.lib.symbols.length} symbols</td></tr>
        <tr><td>Its change</td><td>${esc(String(m.message || '').split('\n')[0])}</td></tr>
        <tr><td>Last check</td><td>${last ? esc(new Date(last.at).toLocaleString()) : 'never'}</td></tr>
      </table>
      <p class="hint">Updates: ${esc({ pull: 'checked at every start, downloaded, and you are told what changed', ask: 'checked at every start; you are asked before one is downloaded', off: 'not checked' }[UI.settings.autoUpdate])} (Settings). Drawings keep copies of their symbols.</p>
      <div class="foot">${m.source === 'pulled' ? '<button type="submit" value="bundled">Use the bundled sheet</button>' : ''}<button type="submit" value="check">Check now</button><button type="submit" value="" class="primary">Close</button></div>`;
    const v = await UI.dialog(html);
    if (v === 'check') checkUpdates('pull');
    if (v === 'bundled') {
      await SE.store.del('sheet');
      setLib(await buildLib({ sha: SE_SHEET.sha, date: SE_SHEET.date, message: SE_SHEET.message, svg: SE_SHEET.svg, source: 'bundled' }));
      UI.toast('Using the symbol sheet bundled with the editor.');
    }
  }

  // ------------------------------------------------------------ files
  const JSON_TYPES = [{ description: 'Schematic', accept: { 'application/json': ['.schematic.json', '.json'] } }];
  function title() {
    const n = E.fileName || E.doc.title || 'Untitled';
    document.title = `${E.dirty ? '• ' : ''}${n} — Schematic Editor`;
  }
  async function save(as) {
    const data = JSON.stringify(E.docForSave(), null, 1);
    const blob = new Blob([data], { type: 'application/json' });
    let name = E.fileName && /\.json$/i.test(E.fileName) ? E.fileName : X.baseName() + '.schematic.json';
    try {
      const h = await X.saveFile(blob, name, JSON_TYPES, as ? null : (E.fileHandle && /\.json$/i.test(E.fileHandle.name) ? E.fileHandle : null));
      if (!h) return false;
      if (h !== 'download') { E.fileHandle = h; name = h.name; }
      E.fileName = name; E.dirty = false; title(); E.saveNow();
      UI.toast('Saved ' + name);
      return true;
    } catch (e) { UI.toast('Could not save: ' + e.message, 6000); return false; }
  }
  async function confirmDiscard() {
    if (!E.dirty || !E.doc.items.length) return true;
    const v = await UI.dialog(`<h2>Unsaved changes</h2><p>${esc(E.fileName || 'This drawing')} has changes that are not saved to a file.</p>
      <div class="foot"><button value="">Cancel</button><button value="discard">Don’t save</button><button value="save" class="primary">Save first</button></div>`);
    if (v === 'save') return save(false);
    return v === 'discard';
  }
  // What is drawn while a file is still being read (one that is only in the cloud, say) is asked about as well.
  // Called before the read; what it returns, after it: true to go on.
  function asDrawn() {
    const d = E.doc, h = E.hist, n = h.length, last = h[n - 1];
    return async () => (E.doc === d && E.hist === h && h.length === n && h[n - 1] === last) || confirmDiscard();
  }
  async function openText(text, name, handle) {
    let d;
    if (/^\s*</.test(text)) {
      d = X.extract(text);
      if (!d) throw new Error(`${name} is an SVG without editor data (export it from this editor with "Keep the drawing in the SVG")`);
    } else d = JSON.parse(text);
    E.load(d, name, handle);
    // Symbols that are not in the drawing file come from the library
    const miss = E.doc.items.filter(i => i.t === 'part' && !E.doc.symbols[i.sym]);
    for (const i of miss) E.useSymbol(i.sym);
    if (miss.length) E.redraw();
    title();
  }
  // rest: names of the other drawings chosen with it
  async function openFile(file, handle, rest) {
    try {
      const goOn = asDrawn(), text = await file.text();
      if (!(await goOn())) return;
      await openText(text, file.name, handle);
      UI.toast(`Opened ${file.name}${restOf(rest)}`, rest && rest.length ? 7000 : undefined);
    } catch (e) { UI.toast('Could not open: ' + e.message, 7000); }
  }
  // Several files chosen or dropped: one of them is opened (LTspice's symbol files go with their schematic)
  const isSym = f => /\.asy$/i.test(f.name);
  const others = (files, f) => files.filter(q => q !== f && (/\.(json|svg|plecs|asc)$/i.test(q.name) || (isSym(q) && !/\.asc$/i.test(f.name)))).map(q => q.name);
  const restOf = a => (a && a.length ? `. One drawing opens at a time; not opened: ${a.length > 3 ? `${a.slice(0, 3).join(', ')} and ${a.length - 3} more` : a.join(', ')}` : '');
  // hs: their handles, for Save
  async function openFiles(files, hs) {
    if (files.some(foreign)) return importFiles(files);
    const f = files.find(f => !isSym(f));
    if (f) return openFile(f, hs && hs[files.indexOf(f)], others(files, f));
    if (files.length) symbolAlone(files[0]);
  }
  const symbolAlone = f => UI.toast(`${f.name} is an LTspice symbol: open it together with the schematic (.asc) that uses it.`, 7000);
  async function open() {
    if (!(await confirmDiscard())) return;
    if (window.showOpenFilePicker) {
      try {
        const hs = await window.showOpenFilePicker({ id: 'schematic', multiple: true, types: [
          { description: 'Drawings, PLECS and LTspice schematics', accept: { 'application/json': ['.json'], 'image/svg+xml': ['.svg'], 'text/plain': ['.plecs', '.asc', '.asy'] } }] });
        const files = await Promise.all(hs.map(h => h.getFile()));
        await openFiles(files, hs);
        return;
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    const inp = $('fileIn');
    inp.value = '';
    inp.onchange = () => { openFiles([...inp.files]); };
    inp.click();
  }

  // ------------------------------------------------------------ PLECS and LTspice schematics
  const foreign = f => /\.(plecs|asc)$/i.test(f.name);
  const textOf = async f => SE.importer.decode(new Uint8Array(await f.arrayBuffer()));
  const pickFiles = accept => new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.multiple = true; inp.accept = accept;
    inp.onchange = () => resolve([...inp.files]);
    inp.oncancel = () => resolve([]);
    inp.click();
  });
  const many = (n, one, more) => `${n} ${n === 1 ? one : more || one + 's'}`;
  // The schematic among the files as a drawing of its own: it has no file yet, so that saving never writes over the
  // schematic. LTspice keeps the symbols of its parts in files of their own (.asy): those given with it are drawn.
  async function importFiles(files) {
    const main = files.find(foreign);
    let goOn = asDrawn();
    try {
      const I = SE.importer, text = await textOf(main), kind = I.kindOf(text), opts = { lib: E.lib.byId, sha: E.lib.meta.sha };
      let name = main.name.replace(/\.[^.]*$/, ''), R;
      const say = { rest: others(files, main), bad: [], unused: [] };
      if (kind === 'plecs') {
        const P = I.plecs(text);
        if (!(await goOn())) return;
        const i = await pickSheet(P.sheets, main.name);
        if (i < 0) return;
        R = P.build(i, Object.assign({ base: newDoc() }, opts));
        if (i > 0) name += ' - ' + P.sheets[i].name;
        use(R, name);
        await tellImport(R.report, main.name, kind, say);
        return;
      }
      if (kind !== 'ltspice') throw new Error('it is not a PLECS or an LTspice schematic');
      // (its symbols by name; a file that is none of LTspice's, or that no part here uses, is said to be so)
      const symbols = {}, used = new Set(I.parseAsc(text).symbols.map(s => I.ltName(s.sym).toLowerCase()));
      const add = async list => {
        say.bad = []; say.unused = [];
        for (const f of list) {
          if (!isSym(f)) continue;
          const t = await textOf(f), key = f.name.replace(/\.asy$/i, '').toLowerCase();
          if (I.kindOf(t) !== 'asy') say.bad.push(f.name); else if (!used.has(key)) say.unused.push(f.name); else symbols[key] = t;
        }
      };
      await add(files);
      for (;;) {
        if (!(await goOn())) return;
        R = I.ltspice(text, Object.assign({ base: newDoc(), symbols }, opts));
        use(R, name);
        if (!(await tellImport(R.report, main.name, kind, say))) return;
        goOn = asDrawn();
        const more = (await pickFiles('.asy')).filter(isSym);
        if (!more.length) return;
        await add(more);
      }
    } catch (e) { UI.toast(`Could not import ${main.name}: ${e.message}`, 7000); }
  }
  function use(R, name) {
    E.load(R.doc, name);
    E.dirty = E.doc.items.length > 0;               // it is in no file of the editor's yet
    title();
  }
  // The sheet of a PLECS model to draw: the model's own or one of its subsystems'. -1: none
  async function pickSheet(sheets, file) {
    const list = sheets.map((s, i) => ({ s, i })).filter(o => o.s.parts);
    if (!list.length) throw new Error('the model has no components');
    if (list.length === 1) return list[0].i;
    let i = list[0].i;
    const v = await UI.dialog(`<h2>Import ${esc(file)}</h2>
      <p>This model has ${list.length} sheets. Each becomes a drawing of its own: which one do you want?</p>
      <select id="shPick" size="${Math.min(14, list.length)}" autofocus aria-label="Sheet">${list.map(o => `<option value="${o.i}"${o.i === i ? ' selected' : ''}>${'&nbsp;'.repeat(4 * Math.min(o.s.depth, 8))}${o.s.depth ? esc(o.s.name || 'Subsystem') : 'Top level'} (${many(o.s.parts, 'part')})</option>`).join('')}</select>
      <div class="foot"><button value="">Cancel</button><button value="ok" class="primary">Import</button></div>`, (form, dlg) => {
      const sel = form.querySelector('#shPick');
      sel.onchange = () => { i = +sel.value; };
      sel.ondblclick = () => dlg.close('ok');
      sel.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); dlg.close('ok'); } };
    });
    return v === 'ok' ? i : -1;
  }
  // What was imported, and what to look at. True: symbol files are to be added.
  async function tellImport(r, file, kind, say) {
    const L = [], names = (a, n) => a.slice(0, n).map(s => `<b>${esc(s)}</b>`).join(', ') + (a.length > n ? ` and ${a.length - n} more` : '');
    const missing = [...new Set(r.missing || [])], n = r.boxes.length, one = n === 1;
    if (missing.length) L.push(`${one ? `${names(missing, 1)} is drawn as a box` : `${n} parts are drawn as boxes: ${names(missing, 8)}`}, with ${one ? 'its' : 'their'} connections worked out from where the wires end: <b>check them</b>. ${missing.length === 1 ? 'The symbol is a file' : 'The symbols are files'} of LTspice’s (${missing.length === 1 ? esc(missing[0]) + '.asy' : '.asy'}), not part of the schematic. Add ${missing.length === 1 ? 'it' : 'them'} to have the real outline, pins and pin names; LTspice keeps ${missing.length === 1 ? 'it' : 'them'} below <code>%LOCALAPPDATA%\\LTspice\\lib\\sym</code>.`);
    else if (n) L.push(`${one ? 'A part has' : n + ' parts have'} no symbol here and ${one ? 'is' : 'are'} drawn as a box: ${names(r.boxes, 8)}.`);
    if (missing.length && r.open) L.push(`${many(r.open, 'wire end')} could not be given to a part and ${r.open === 1 ? 'leads' : 'lead'} nowhere.`);
    if (r.off) L.push(`${many(r.off, 'component')} ${r.off === 1 ? 'is' : 'are'} commented out in the model and drawn in grey.`);
    const misfit = r.misfit || [];
    if (misfit.length) L.push(`${names(misfit.map(s => s + '.asy'), 5)} ${misfit.length === 1 ? 'does' : 'do'} not fit the wires here (another version of the symbol?) and ${misfit.length === 1 ? 'was' : 'were'} left out.`);
    if (say.bad.length) L.push(`${names(say.bad, 5)} ${say.bad.length === 1 ? 'is not an LTspice symbol and was' : 'are not LTspice symbols and were'} left out.`);
    if (say.unused.length && missing.length) L.push(`${names(say.unused, 5)} ${say.unused.length === 1 ? 'is' : 'are'} not used by this schematic.`);
    if (r.joined) L.push(`<b>Check the wires:</b> in ${many(r.joined, 'place')} wires run on top of each other that are not connected in ${kind === 'plecs' ? 'PLECS' : 'LTspice'}, but are in this drawing.`);
    if (r.split) L.push(`<b>Check the wires:</b> ${many(r.split, 'connection')} of the schematic ${r.split === 1 ? 'is' : 'are'} drawn in pieces.`);
    const more = [r.directives ? `${many(r.directives, 'SPICE directive')} left out` : '', r.cut ? `${many(r.cut, 'part')} ${r.cut === 1 ? 'has' : 'have'} a long value that is not shown` : ''].filter(Boolean);
    const rest = restOf(say.rest).slice(2);
    if (!L.length) { UI.toast(`Imported ${file}: ${[many(r.parts, 'part'), ...more].join('. ')}.${rest ? ` ${rest}.` : ''}`, rest || r.cut ? 7000 : 5000); return false; }
    for (const t of more) L.push(t + '.');
    if (rest) L.push(esc(rest) + '.');
    const v = await UI.dialog(`<h2>Imported ${esc(file)}</h2><p>${many(r.parts, 'part')}.</p><ul class="notes">${L.map(s => `<li>${s}</li>`).join('')}</ul>
      <div class="foot">${missing.length ? '<button value="asy">Add symbol files …</button>' : ''}<button value="" class="primary">OK</button></div>`);
    return v === 'asy';
  }
  function newDoc() {
    const s = UI.settings, d = M.newDoc();
    d.scheme = s.newScheme || 'sheet';
    d.font.family = s.newFont || 'sans-serif';
    d.font.size = s.newFontSize || SE.STYLE.font;
    d.page.size = s.newPage || 'Letter';
    return d;
  }
  async function cmdNew() {
    if (!(await confirmDiscard())) return;
    E.load(newDoc(), '');
    title();
  }
  // Dropped files: drawings open, PLECS and LTspice schematics are imported (with the symbol files dropped with them),
  // a picture is inserted.
  async function dropped(files) {
    if (files.some(foreign)) { if (await confirmDiscard()) await importFiles(files); return; }
    const file = files.find(f => !isSym(f));
    if (!file) { if (files.length) symbolAlone(files[0]); return; }
    if (/\.json$/i.test(file.name) || (/\.svg$/i.test(file.name) && (await file.text()).includes('schematic-editor-data'))) {
      if (await confirmDiscard()) openFile(file, null, others(files, file));
      return;
    }
    UI.addImageFile(file);
  }

  // ------------------------------------------------------------ about
  async function about() {
    const v = window.SE_VERSION || 'dev', repo = SE.update.appRepo();
    let last = null;
    try { last = await SE.store.get('lastAppCheck'); } catch (e) { /* none */ }
    const when = last ? esc(new Date(last.at).toLocaleString()) : '';
    const status = rel.installed ? `<b>${esc(rel.installed)} is installed</b>: restart the editor to use it (<a href="${esc(releasePage(rel.installed))}" target="_blank" rel="noopener">what’s new</a>).`
      : rel.installing ? `<b>${esc(rel.installing)} is being installed.</b>`
      : !last || !last.info ? 'Not checked yet.'
      : SE.update.newerVersion(last.info.version, v) ? `<b>${esc(last.info.version)} is out</b>: <a href="${esc(last.info.url)}" target="_blank" rel="noopener">what’s new</a> (checked ${when}).`
      : `This is the latest release (checked ${when}).`;
    const w = watcher();
    const how = launcher === 'auto' ? (w === 'live' || w === 'starting' ? 'This installed editor installs a new release itself: when it starts, and within the hour while it is open (it then asks you to restart).'
      : w === 'failing' ? 'This installed editor installs a new release itself when it starts, and within the hour while it is open; but its launcher has not reached GitHub lately (launch.log says why).'
      : 'This installed editor installs a newer release itself when it starts.')
      : launcher === 'off' ? 'Updates are off for this install (config.json): new releases are on the release page.'
      : 'This copy is not installed: new releases are on the release page.';
    const checks = UI.settings.appUpdates === 'off' ? 'New releases are not checked at start (Settings).' : 'New releases are checked at start and twice a day.';
    const r = await UI.dialog(`<h2>Schematic Editor ${esc(v)}</h2>
      <p>Draw power electronics schematics with the symbols of <a href="https://github.com/${SE.update.REPO}" target="_blank" rel="noopener">${esc(SE.update.REPO)}</a> (CC0 1.0).</p>
      <p>Your drawings stay on this PC; the editor only asks GitHub whether there is a newer symbol sheet or a newer editor.</p>
      <p>${status}</p>
      <p class="hint">Releases: <a href="${esc(SE.update.RELEASES(repo))}" target="_blank" rel="noopener">github.com/${esc(repo)}/releases</a>. ${how} ${checks}</p>
      <div class="foot">${rel.installed ? '<button type="submit" value="restart">Restart now</button>' : ''}<button type="submit" value="check">Check now</button><button type="submit" value="" class="primary">Close</button></div>`);
    if (r === 'check') checkApp(true);
    if (r === 'restart') restart();
  }

  // ------------------------------------------------------------ commands
  const CMDS = {
    new: cmdNew, open, save: () => save(false), saveAs: () => save(true), export: () => X.dialog(),
    undo: () => E.undo(), redo: () => E.redo(), rotate: () => E.turnSel(1), rotateBack: () => E.turnSel(-1), mirrorH: () => E.turnSel('h'), mirrorV: () => E.turnSel('v'),
    lock: () => E.lockSel(), unlockAll: () => E.unlockAll(), group: () => E.groupSel(), ungroup: () => E.ungroupSel(), selAround: () => E.selectAround(),
    toFront: () => E.restack('front'), forward: () => E.restack('up'), backward: () => E.restack('down'), toBack: () => E.restack('back'), copy: () => E.copySel(false), cut: () => E.copySel(true), paste: () => E.paste(),
    duplicate: () => E.duplicate(), selectAll: () => E.select(E.doc.items.map(i => i.id)),
    delete: () => E.deleteSel(), grid: () => E.toggleGrid(), fit: () => E.fit(), settings: () => UI.settingsDialog(), help: () => UI.help(),
    image: () => UI.pickImage(), library: libraryDialog, about,
  };
  A.run = name => { const fn = CMDS[name]; if (fn) fn(); };

  // ------------------------------------------------------------ start
  A.start = async () => {
    UI.applySettings();
    $('ver').textContent = window.SE_VERSION ? 'v' + window.SE_VERSION : '';
    let sheet = await SE.update.activeSheet();
    let lib;
    try { lib = await buildLib(sheet); }
    catch (e) {
      console.error(e);
      sheet = { sha: SE_SHEET.sha, date: SE_SHEET.date, message: SE_SHEET.message, svg: SE_SHEET.svg, source: 'bundled' };
      lib = await buildLib(sheet);
    }
    E.lib = lib;
    E.init(); UI.init();
    setLib(lib);
    document.querySelectorAll('[data-cmd]').forEach(b => { if (!b.closest('#props')) b.addEventListener('click', () => A.run(b.dataset.cmd)); });
    document.querySelectorAll('.top [data-tool]').forEach(b => b.addEventListener('click', () => E.setTool(b.dataset.tool)));
    $('libBtn').addEventListener('click', libraryDialog);
    $('ver').addEventListener('click', about);
    E.on('cmd', A.run);
    E.on('menu', UI.menu);
    let said = null;                                   // the editor's newest message in place of its last
    E.on('toast', msg => { if (said) said.remove(); said = UI.toast(msg, 3500); });       // what the editor says (locked, grouped, nothing to group …)
    E.on('dirty', title);
    E.on('file', title);
    E.on('dropFiles', dropped);
    E.on('storageFull', () => UI.toast('This drawing is too large for the automatic backup (big pictures?). Save it to a file.', 7000));
    // the last drawing (autosaved), or a new one
    let restored = false, restoredAt = 0;
    try {
      const a = JSON.parse(localStorage.getItem('se:autosave') || 'null');
      if (a && a.doc) { E.load(a.doc, a.name || ''); E.dirty = a.dirty !== false && a.doc.items && a.doc.items.length > 0; restored = true; restoredAt = +a.at || 0; }
    } catch (e) { console.warn('autosave not restored:', e.message); }
    if (!restored) E.load(newDoc(), '');
    UI.renderProps();
    title();
    const q = new URLSearchParams(location.search);
    if (q.get('updated')) {
      UI.toast(`Updated to ${q.get('updated')}.`, 4000);
      await reopenAfterRestart(restoredAt);       // restarted into a new release: the file the drawing is saved to
    }
    if (UI.settings.autoUpdate !== 'off' && !q.has('offline')) setTimeout(() => checkUpdates(false), 1500);
    releasesAtStart();
    window.addEventListener('beforeunload', () => { if (!restarting) E.saveNow(); });
    A.ready = true;
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', A.start); else A.start();
})(window.SE = window.SE || {});
