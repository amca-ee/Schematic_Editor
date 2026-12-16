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
    $('libBtn').textContent = `Symbols ${String(m.sha || '').slice(0, 7)} · ${String(m.date || '').slice(0, 10)}`;
    $('libBtn').title = `Symbol library: ${SE.update.REPO}, ${m.source === 'pulled' ? 'pulled from GitHub' : 'bundled with the editor'}\n${m.message || ''}\n${E.lib.symbols.length} symbols`;
  }
  function setLib(lib) {
    E.lib = lib;
    UI.buildPalette();
    libLabel();
  }

  // ------------------------------------------------------------ banner
  function banner(html, buttons) {
    const b = $('banner');
    b.innerHTML = `<span class="msg">${html}</span>` + buttons.map((x, i) => `<button type="button" data-i="${i}"${i === 0 ? ' class="primary"' : ''}>${esc(x[0])}</button>`).join('');
    b.hidden = false;
    b.onclick = ev => {
      const n = ev.target.closest('button');
      if (!n) return;
      const fn = buttons[+n.dataset.i][1];
      if (!fn || fn() !== false) b.hidden = true;
    };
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
      if (UI.settings.autoUpdate === 'pull' || manual === 'pull') await pullUpdate(info);
      else banner(what, [['Update now', () => { pullUpdate(info); }], ['What changed', () => { window.open(SE.update.COMPARE(m.sha, info.sha)); return false; }], ['Later', null]]);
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
      (touches ? [['Use the new symbols in this drawing', () => { UI.refreshSymbols(); }]] : []).concat([['What changed', () => { window.open(SE.update.COMPARE(old.meta.sha, info.sha)); return false; }], ['OK', null]]));
  }

  async function libraryDialog() {
    const m = E.lib.meta;
    let last = null;
    try { last = await SE.store.get('lastCheck'); } catch (e) { /* none */ }
    const html = `<h2>Symbol library</h2>
      <p>Symbols from <b>${esc(SE.update.REPO)}</b> (CC0 1.0, Paderborn University LEA), file ${esc(SE.update.FILE)}.</p>
      <table>
        <tr><td>In use</td><td><a href="${SE.update.COMMIT(m.sha)}" target="_blank" rel="noopener">${esc(String(m.sha).slice(0, 7))}</a> · ${esc(String(m.date).slice(0, 10))} · ${m.source === 'pulled' ? 'pulled from GitHub' : 'bundled with the editor'}</td></tr>
        <tr><td>Change</td><td>${esc(m.message || '')}</td></tr>
        <tr><td>Symbols</td><td>${E.lib.symbols.length} (read in ${E.lib.ms} ms)</td></tr>
        <tr><td>Last check</td><td>${last ? new Date(last.at).toLocaleString() : 'never'}</td></tr>
      </table>
      <p class="hint">Updates: ${esc({ pull: 'checked at every start, pulled, and you are told what changed', ask: 'checked at every start; you are asked first', off: 'not checked' }[UI.settings.autoUpdate])} (Settings). Drawings keep copies of their symbols.</p>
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
      <div class="foot"><button value="">Cancel</button><button value="discard">Discard them</button><button value="save" class="primary">Save first</button></div>`);
    if (v === 'save') return save(false);
    return v === 'discard';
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
  async function openFile(file, handle) {
    try { await openText(await file.text(), file.name, handle); UI.toast('Opened ' + file.name); }
    catch (e) { UI.toast('Could not open: ' + e.message, 7000); }
  }
  async function open() {
    if (!(await confirmDiscard())) return;
    if (window.showOpenFilePicker) {
      try {
        const [h] = await window.showOpenFilePicker({ id: 'schematic', types: [{ description: 'Schematic or SVG', accept: { 'application/json': ['.json'], 'image/svg+xml': ['.svg'] } }] });
        await openFile(await h.getFile(), h);
        return;
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    const inp = $('fileIn');
    inp.value = '';
    inp.onchange = () => { if (inp.files[0]) openFile(inp.files[0]); };
    inp.click();
  }
  function newDoc() {
    const s = UI.settings, d = M.newDoc();
    d.scheme = s.newScheme || 'sheet';
    d.font.family = s.newFont || 'sans-serif';
    d.font.size = s.newFontSize || SE.STYLE.font;
    d.page.size = s.newPage || 'fit';
    return d;
  }
  async function cmdNew() {
    if (!(await confirmDiscard())) return;
    E.load(newDoc(), '');
    title();
  }
  // A dropped file: drawings open, pictures are inserted.
  async function dropped(file) {
    if (/\.json$/i.test(file.name)) { if (await confirmDiscard()) openFile(file); return; }
    if (/\.svg$/i.test(file.name)) {
      const t = await file.text();
      if (t.includes('schematic-editor-data')) { if (await confirmDiscard()) openFile(file); return; }
    }
    UI.addImageFile(file);
  }

  // ------------------------------------------------------------ about
  function about() {
    const v = window.SE_VERSION || 'dev';
    UI.dialog(`<h2>Schematic Editor ${esc(v)}</h2>
      <p>Draw power electronics schematics with the symbols of <a href="https://github.com/${SE.update.REPO}" target="_blank" rel="noopener">${esc(SE.update.REPO)}</a> (CC0 1.0).</p>
      <p>Your drawings stay on this PC; the editor only asks GitHub whether there is a newer symbol sheet or a newer editor.</p>
      <p class="hint">Editor: <a href="https://github.com/emre-gurpinar/Schematic_Editor/releases" target="_blank" rel="noopener">github.com/emre-gurpinar/Schematic_Editor</a>. The installed app updates itself when it starts.</p>
      <div class="foot"><button value="" class="primary">Close</button></div>`);
  }

  // ------------------------------------------------------------ commands
  const CMDS = {
    new: cmdNew, open, save: () => save(false), saveAs: () => save(true), export: () => X.dialog(),
    undo: () => E.undo(), redo: () => E.redo(), rotate: () => E.turnSel(1), rotateBack: () => E.turnSel(-1), mirrorH: () => E.turnSel('h'), mirrorV: () => E.turnSel('v'),
    lock: () => E.lockSel(), unlockAll: () => E.unlockAll(), copy: () => E.copySel(false), cut: () => E.copySel(true), paste: () => E.paste(),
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
    E.on('dirty', title);
    E.on('file', title);
    E.on('dropFile', dropped);
    E.on('storageFull', () => UI.toast('This drawing is too large for the automatic backup (big pictures?). Save it to a file.', 7000));
    // the last drawing (autosaved), or a new one
    let restored = false;
    try {
      const a = JSON.parse(localStorage.getItem('se:autosave') || 'null');
      if (a && a.doc) { E.load(a.doc, a.name || ''); E.dirty = a.dirty !== false && a.doc.items && a.doc.items.length > 0; restored = true; }
    } catch (e) { console.warn('autosave not restored:', e.message); }
    if (!restored) E.load(newDoc(), '');
    UI.renderProps();
    title();
    const q = new URLSearchParams(location.search);
    if (q.get('updated')) UI.toast(`Updated to ${q.get('updated')}.`, 4000);
    if (UI.settings.autoUpdate !== 'off' && !q.has('offline')) setTimeout(() => checkUpdates(false), 1500);
    window.addEventListener('beforeunload', () => E.saveNow());
    A.ready = true;
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', A.start); else A.start();
})(window.SE = window.SE || {});
