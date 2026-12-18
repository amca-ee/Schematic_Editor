// The editor: the canvas, tools, selection, moving with wires that follow, undo, clipboard, keys.
(function (SE) {
  'use strict';
  const G = SE.G, M = SE.model, f = SE.f;
  const $ = id => document.getElementById(id);
  const E = SE.ed = {
    doc: M.newDoc(), lib: null, sel: new Set(), tool: 'select', place: null,
    view: { x: -10, y: -10, s: 6 }, grid: true, hist: [], redoStack: [], clip: null, pasteN: 0,
    drag: null, wire: null, cursor: null, hot: null, space: false, listeners: {}, fileName: '', fileHandle: null,
  };
  const on = (ev, fn) => { (E.listeners[ev] = E.listeners[ev] || []).push(fn); };
  const emit = (ev, a) => (E.listeners[ev] || []).forEach(fn => fn(a));
  E.on = on; E.emit = emit;

  let svg, drawing, overlay, symdefs, lastDefs = '';

  // ------------------------------------------------------------ view
  function setView() {
    const r = svg.getBoundingClientRect();
    const w = Math.max(10, r.width), h = Math.max(10, r.height);
    const v = E.view;
    svg.setAttribute('viewBox', `${f(v.x)} ${f(v.y)} ${f(w / v.s)} ${f(h / v.s)}`);
    const px = 1 / v.s;
    const show = E.grid && v.s * G >= 4;
    svg.classList.toggle('nogrid', !show);
    const gm = $('gridMinor'), gM = $('gridMajor');
    gm.setAttribute('width', G); gm.setAttribute('height', G);
    gM.setAttribute('width', 5 * G); gM.setAttribute('height', 5 * G);
    $('gridDot').setAttribute('r', f(Math.min(0.9 * px, G * 0.12)));
    $('gridDot5').setAttribute('r', f(Math.min(1.5 * px, G * 0.2)));
    for (const id of ['gridMinorRect', 'gridMajorRect']) {
      const el = $(id);
      el.setAttribute('x', f(Math.floor(v.x / (5 * G)) * 5 * G)); el.setAttribute('y', f(Math.floor(v.y / (5 * G)) * 5 * G));
      el.setAttribute('width', f(w / v.s + 10 * G)); el.setAttribute('height', f(h / v.s + 10 * G));
    }
    $('stZoom').textContent = `${Math.round(v.s / 3.7795 * 100)} %`;
    drawOverlay();
  }
  function zoomAt(cx, cy, k) {
    const v = E.view;
    const ns = Math.min(80, Math.max(0.5, v.s * k));
    const wx = v.x + cx / v.s, wy = v.y + cy / v.s;
    v.s = ns; v.x = wx - cx / ns; v.y = wy - cy / ns;
    setView();
  }
  function drawingBBox() {          // mm, from what is drawn (labels and text included)
    try {
      const b = drawing.getBBox();
      if (b.width || b.height) return [b.x, b.y, b.x + b.width, b.y + b.height];
    } catch (e) { /* not drawn yet */ }
    return null;
  }
  E.drawingBBox = drawingBBox;
  function fit() {
    const r = svg.getBoundingClientRect();
    let b = drawingBBox();
    const pg = M.pageRect(E.doc, b);
    b = b ? SE.union(b, [pg[0], pg[1], pg[0] + pg[2], pg[1] + pg[3]]) : [pg[0], pg[1], pg[0] + pg[2], pg[1] + pg[3]];
    const w = b[2] - b[0] || 50, h = b[3] - b[1] || 50;
    const s = Math.min(r.width / (w * 1.1), r.height / (h * 1.1), 40);
    E.view.s = Math.max(0.5, s);
    E.view.x = (b[0] + b[2]) / 2 - r.width / 2 / E.view.s;
    E.view.y = (b[1] + b[3]) / 2 - r.height / 2 / E.view.s;
    setView();
  }
  E.fit = fit;

  // ------------------------------------------------------------ drawing
  function redraw() {
    const d = SE.render.defs(E.doc);
    if (d !== lastDefs) { symdefs.innerHTML = d; lastDefs = d; }
    drawing.innerHTML = SE.render.items(E.doc, 'editor');
    // the page
    const b = drawingBBox();
    const pg = M.pageRect(E.doc, b);
    const bg = E.doc.background === 'none' ? '#ffffff' : SE.schemes.color(E.doc, E.doc.background, '#ffffff');
    for (const [id, dx] of [['page', 0], ['pageShadow', 0.6]]) {
      const el = $(id);
      el.setAttribute('x', f(pg[0] + dx)); el.setAttribute('y', f(pg[1] + dx));
      el.setAttribute('width', f(pg[2])); el.setAttribute('height', f(pg[3]));
    }
    $('page').style.fill = bg;
    $('page').classList.toggle('transparent', E.doc.background === 'none');
    const nl = E.lockedCount();
    $('stSize').textContent = (b ? `Drawing ${(b[2] - b[0]).toFixed(1)} × ${(b[3] - b[1]).toFixed(1)} mm · page ${pg[2].toFixed(1)} × ${pg[3].toFixed(1)} mm` : `Page ${pg[2].toFixed(1)} × ${pg[3].toFixed(1)} mm`) + (nl ? ` · ${nl} locked` : '');
    drawOverlay();
  }
  E.redraw = redraw;

  const el = (tag, attrs) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };
  function itemBoxMm(it) {
    let b = null;
    const mb = M.bounds(E.doc, it);
    if (mb && it.t !== 'text') b = [mb[0] * G, mb[1] * G, mb[2] * G, mb[3] * G];
    for (const n of drawing.querySelectorAll(`[data-id="${it.id}"]`)) {
      // a part's or a drawing's own group is turned and scaled: getBBox() gives its box before that (bounds has it)
      if ((it.t === 'part' && n.classList.contains('part')) || (it.t === 'shape' && n.classList.contains('shape'))) continue;
      if (it.t === 'wire' || it.t === 'box') continue;
      try { const bb = n.getBBox(); b = SE.union(b, [bb.x, bb.y, bb.x + bb.width, bb.y + bb.height]); } catch (e) { /* hidden */ }
    }
    return b;
  }
  E.itemBoxMm = itemBoxMm;

  function drawOverlay() {
    if (!overlay) return;
    overlay.textContent = '';
    const px = 1 / E.view.s;
    const doc = E.doc;
    // loose wire ends
    for (const p of M.looseEnds(doc)) overlay.appendChild(el('circle', { class: 'loose', cx: f(p[0] * G), cy: f(p[1] * G), r: f(3 * px), 'stroke-width': f(1.2 * px) }));
    // selection
    for (const id of E.sel) {
      const it = M.byId(doc, id);
      if (!it) continue;
      if (it.t === 'wire') {
        const d = 'M' + it.pts.map(p => `${f(p[0] * G)},${f(p[1] * G)}`).join(' L');
        overlay.appendChild(el('path', { class: 'selwire', d, 'stroke-width': f(5 * px) }));
        if (E.sel.size === 1) {
          it.pts.slice(0, -1).forEach((p, k) => {
            const q = it.pts[k + 1];
            const mx = (p[0] + q[0]) / 2 * G, my = (p[1] + q[1]) / 2 * G;
            overlay.appendChild(el('rect', { class: 'seghandle', x: f(mx - 3 * px), y: f(my - 3 * px), width: f(6 * px), height: f(6 * px), 'data-h': `seg:${id}:${k}` }));
          });
          [0, it.pts.length - 1].forEach((k, e) => overlay.appendChild(el('circle', { class: 'handle', cx: f(it.pts[k][0] * G), cy: f(it.pts[k][1] * G), r: f(4 * px), 'stroke-width': f(1.2 * px), 'data-h': `end:${id}:${e}` })));
        }
        continue;
      }
      const b = itemBoxMm(it);
      if (b) overlay.appendChild(el('rect', { class: 'selbox', x: f(b[0] - 2 * px), y: f(b[1] - 2 * px), width: f(b[2] - b[0] + 4 * px), height: f(b[3] - b[1] + 4 * px), 'stroke-width': f(px), 'stroke-dasharray': `${f(4 * px)} ${f(3 * px)}` }));
      if (E.sel.size === 1 && it.t === 'arrow') {
        for (const k of ['a', 'b']) overlay.appendChild(el('circle', { class: 'handle', cx: f(it[k][0] * G), cy: f(it[k][1] * G), r: f(4 * px), 'stroke-width': f(1.2 * px), 'data-h': `${k}:${id}` }));
      }
      if (E.sel.size === 1 && (it.t === 'box' || it.t === 'image')) {
        overlay.appendChild(el('rect', { class: 'handle', x: f((it.x + it.w) * G - 4 * px), y: f((it.y + it.h) * G - 4 * px), width: f(8 * px), height: f(8 * px), 'stroke-width': f(1.2 * px), 'data-h': `rs:${id}` }));
      }
      const sb = E.sel.size === 1 && (it.t === 'part' || it.t === 'shape') && !it.locked ? M.bounds(doc, it) : null;
      if (sb) {
        // the corners of the symbol itself (not of its labels) size it (Shift: in 1 % steps)
        [[sb[0], sb[1]], [sb[2], sb[1]], [sb[2], sb[3]], [sb[0], sb[3]]].map(c => [c[0] * G, c[1] * G]).forEach((c, k) => overlay.appendChild(el('rect', {
          class: 'handle corner', x: f(c[0] - 3.5 * px), y: f(c[1] - 3.5 * px), width: f(7 * px), height: f(7 * px), 'stroke-width': f(1.2 * px),
          'data-h': `ps:${id}:${k}`, style: `cursor:${k % 2 ? 'nesw' : 'nwse'}-resize`,
        })));
      }
      if (M.pinned(it)) for (const p of M.pinsOf(doc, it)) overlay.appendChild(el('circle', { class: 'pinmark', cx: f(p[0] * G), cy: f(p[1] * G), r: f(2.5 * px), 'stroke-width': f(px) }));
    }
    // pins of all parts while wiring
    if (E.tool === 'wire') {
      for (const it of doc.items) if (M.pinned(it)) for (const p of M.pinsOf(doc, it)) overlay.appendChild(el('circle', { class: 'pinmark', cx: f(p[0] * G), cy: f(p[1] * G), r: f(2.5 * px), 'stroke-width': f(px) }));
    }
    if (E.hot) overlay.appendChild(el('circle', { class: 'pinhot', cx: f(E.hot[0] * G), cy: f(E.hot[1] * G), r: f(5 * px), 'stroke-width': f(px) }));
    // tool previews
    const D = E.drag;
    if (D && D.type === 'band' && D.cur) {
      const x0 = Math.min(D.start[0], D.cur[0]), y0 = Math.min(D.start[1], D.cur[1]);
      overlay.appendChild(el('rect', { class: 'band', x: f(x0), y: f(y0), width: f(Math.abs(D.cur[0] - D.start[0])), height: f(Math.abs(D.cur[1] - D.start[1])), 'stroke-width': f(px) }));
    }
    if (E.wire && E.cursor) {
      const pts = E.wire.pts.concat(routeTo(E.wire, E.cursor));
      overlay.appendChild(el('path', { class: 'preview', d: 'M' + pts.map(p => `${f(p[0] * G)},${f(p[1] * G)}`).join(' L'), 'stroke-width': f(Math.max(1.5 * px, E.doc.lineWidth)) }));
    }
    if (D && (D.type === 'newArrow' || D.type === 'newBox') && D.cur) {
      const a = D.a, b = D.cur;
      if (D.type === 'newBox') {
        overlay.appendChild(el('rect', { class: 'preview', x: f(Math.min(a[0], b[0]) * G), y: f(Math.min(a[1], b[1]) * G), width: f(Math.abs(b[0] - a[0]) * G), height: f(Math.abs(b[1] - a[1]) * G), 'stroke-width': f(1.5 * px) }));
      } else overlay.appendChild(el('path', { class: 'preview', d: `M${f(a[0] * G)},${f(a[1] * G)} L${f(b[0] * G)},${f(b[1] * G)}`, 'stroke-width': f(1.5 * px) }));
    }
    if (E.tool === 'place' && E.place && E.place.logo && E.cursor) {
      const g = el('g', { class: 'ghost' });
      g.innerHTML = SE.render.image(E.doc, logoItem(E.place, snap(E.cursor, 0.25)), 'export');
      overlay.appendChild(g);
    } else if (E.tool === 'place' && E.place && E.cursor) {
      const s = E.lib.byId[E.place.id];
      if (s) {
        const g = el('g', { class: 'ghost', transform: SE.partTransform({ x: Math.round(E.cursor[0]), y: Math.round(E.cursor[1]), r: E.place.r, m: E.place.m }) });
        g.innerHTML = s.markup;
        overlay.appendChild(g);
      }
    }
  }
  E.drawOverlay = drawOverlay;

  // ------------------------------------------------------------ history
  const snapshot = () => JSON.stringify(E.doc);
  // How many undo steps and changes were made so far (the history stops growing at 300 steps): to tell whether
  // something else was done since a moment.
  let steps = 0, edits = 0;
  let run = null;                                  // the arrow keys' run of moves (E.nudge)
  const selKey = () => [...E.sel].sort().join('\n');
  // Returns the oldest step when it had to go to make room.
  function checkpoint() {
    steps++;
    E.hist.push(snapshot());
    const out = E.hist.length > 300 ? E.hist.shift() : null;
    E.redoStack = [];
    return out;
  }
  function changed(what) {
    edits++;
    if (what !== 'load') { E.dirty = true; emit('dirty'); }
    redraw();
    emit('doc', what);
    scheduleSave();
  }
  E.checkpoint = checkpoint; E.changed = changed;
  function undo() {
    if (!E.hist.length) return;
    E.redoStack.push(snapshot());
    E.doc = JSON.parse(E.hist.pop());
    pruneSel(); changed('undo'); emit('sel');
  }
  function redo() {
    if (!E.redoStack.length) return;
    E.hist.push(snapshot());
    E.doc = JSON.parse(E.redoStack.pop());
    pruneSel(); changed('redo'); emit('sel');
  }
  // After undo or redo: what is gone or locked is no longer selected.
  function pruneSel() { for (const id of [...E.sel]) { const it = M.byId(E.doc, id); if (!it || it.locked) E.sel.delete(id); } }
  E.undo = undo; E.redo = redo;

  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      E.saveNow();
    }, 400);
  }
  // The drawing in this browser's storage, for the next start; 'dirty' says it has changes not saved to its file.
  E.saveNow = () => {
    clearTimeout(saveTimer);
    try { localStorage.setItem('se:autosave', JSON.stringify({ doc: E.doc, name: E.fileName, dirty: !!E.dirty, at: Date.now() })); }
    catch (e) { if (!E.warnedFull) { E.warnedFull = true; emit('storageFull', e); } }
  };

  // ------------------------------------------------------------ selection
  function select(ids, add) {
    if (!add) E.sel.clear();
    for (const id of ids) { const it = M.byId(E.doc, id); if (it && !it.locked) E.sel.add(id); }
    if (run && run.key !== selKey()) run = null;     // another selection: the keys' run of moves ends
    drawOverlay(); emit('sel');
  }
  E.select = select;
  E.selected = () => [...E.sel].map(id => M.byId(E.doc, id)).filter(it => it && !it.locked);

  // ------------------------------------------------------------ symbols into the drawing
  function useSymbol(id) {
    const s = E.lib.byId[id];
    if (!s) return null;
    if (!E.doc.symbols[id]) E.doc.symbols[id] = { name: s.name, group: s.group, markup: s.markup, pins: s.pins, box: s.box, sha: E.lib.meta.sha || '' };
    return E.doc.symbols[id];
  }
  E.useSymbol = useSymbol;
  // A symbol for new parts whose wires were drawn to its pins (an example's, a pasted one's): the drawing's own copy
  // when it has the same pins, else this one under an id of its own (g7138~1x2y3z), so the new parts' wires stay on
  // their pins and the drawing's other parts keep their copy. Returns the id the new parts use.
  const samePins = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
  function adoptSymbol(id, s) {
    if (!s) return id;
    const have = E.doc.symbols[id];
    if (have && samePins(have.pins, s.pins)) return id;
    const rec = { name: s.name, group: s.group, markup: s.markup, pins: s.pins, box: s.box, sha: s.sha || (E.lib && E.lib.meta.sha) || '' };
    if (s.base) rec.base = s.base;
    if (s.drawn) rec.drawn = true;
    if (!have) { E.doc.symbols[id] = rec; return id; }
    const base = s.base || id.replace(/~.*$/, ''), h = SE.hash(rec.markup + JSON.stringify(rec.pins));
    let alt = `${base}~${h}`;
    for (let n = 2; E.doc.symbols[alt] && !samePins(E.doc.symbols[alt].pins, rec.pins); n++) alt = `${base}~${h}-${n}`;
    if (!E.doc.symbols[alt]) E.doc.symbols[alt] = Object.assign(rec, { base });
    return alt;
  }
  E.adoptSymbol = adoptSymbol;
  // Designators as the examples write them: L_1, C_1, D_1, T_1 (transistors) …
  function prefixFor(sym) {
    const n = sym.name.toLowerCase(), g = sym.group;
    if (/^transformer/.test(n)) return 'Tr';
    if (/resistor|varistor|potentiometer|load r$/.test(n)) return 'R';
    if (/capacitor/.test(n)) return 'C';
    if (/inductor/.test(n)) return 'L';
    if (/fuse/.test(n)) return 'F';
    if (/relay/.test(n)) return 'K';
    if (/battery/.test(n)) return 'B';
    if (g === 'Diodes and thyristors') return /thyristor|triac|diac/.test(n) ? 'Th' : 'D';
    if (g === 'Transistors') return 'T';
    if (g === 'Switches') return 'S';
    return '';
  }
  function autoName(sym) {
    const p = prefixFor(sym);
    if (!p) return '';
    let k = 1;
    const used = new Set(E.doc.items.filter(i => i.t === 'part').map(i => i.name));
    while (used.has(`${p}_${k}`)) k++;
    return `${p}_${k}`;
  }

  // ------------------------------------------------------------ examples
  // The sheet's worked examples, built from the active library when first wanted.
  E.examples = () => {
    const lib = E.lib;
    if (!lib) return [];
    if (!lib.examples) {
      try { lib.examples = lib.svg && SE.examples ? SE.examples.build(lib.svg, lib) : []; }
      catch (e) { console.error('examples', e); lib.examples = []; }
    }
    return lib.examples;
  };
  // The sheet's drawings that are not symbols (lab equipment, waveforms, hardware, icons, ladder logic), built from
  // the active library when first wanted.
  E.drawings = () => {
    const lib = E.lib;
    if (!lib) return [];
    if (!lib.drawings) {
      try { lib.drawings = lib.svg && SE.drawings ? SE.drawings.build(lib.svg, lib) : []; }
      catch (e) { console.error('drawings', e); lib.drawings = []; }
    }
    return lib.drawings;
  };
  // An example or a drawing by its id (a drawing's starts with d:); both go in the same way.
  E.exampleById = id => (String(id).startsWith('d:') ? E.drawings() : E.examples()).find(x => x.id === id);
  // An example into the drawing, new and selected: centred on a point (grid), else beside what is drawn (or in the
  // view's middle when nothing is), so that none of its pins meets something already there.
  function insertExample(ex, at) {
    if (!ex || !ex.items.length) return [];
    let o;
    if (at) o = [Math.round(at[0] - ex.w / 2), Math.round(at[1] - ex.h / 2)];
    else {
      const b = E.doc.items.length ? drawingBBox() : null;
      if (b) o = [Math.ceil(b[2] / G) + 4, Math.floor(b[1] / G)];
      else {
        const r = svg.getBoundingClientRect();
        const c = gridOf([E.view.x + r.width / 2 / E.view.s, E.view.y + r.height / 2 / E.view.s]);
        o = [Math.round(c[0] - ex.w / 2), Math.round(c[1] - ex.h / 2)];
      }
    }
    checkpoint();
    const as = {};
    for (const id of ex.syms) as[id] = adoptSymbol(id, (ex.symbols && ex.symbols[id]) || E.lib.byId[id]);
    const ids = [];
    for (const src of ex.items) {
      const it = SE.clone(src);
      it.id = SE.uid(it.t[0]);
      if (it.t === 'part' && as[it.sym]) it.sym = as[it.sym];
      M.translate(it, o);
      E.doc.items.push(it); ids.push(it.id);
    }
    if (E.tool !== 'select') setTool('select');
    changed('example'); select(ids);
    reveal([o[0] * G, o[1] * G, (o[0] + ex.w) * G, (o[1] + ex.h) * G]);
    return ids;
  }
  E.insertExample = insertExample;
  // Brings a box (mm) into view: pans to it, and zooms out only when it does not fit.
  function reveal(b) {
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const vw = r.width / E.view.s, vh = r.height / E.view.s;
    if (b[0] >= E.view.x && b[1] >= E.view.y && b[2] <= E.view.x + vw && b[3] <= E.view.y + vh) return;
    E.view.s = Math.max(0.5, Math.min(E.view.s, r.width / ((b[2] - b[0]) * 1.15), r.height / ((b[3] - b[1]) * 1.15)));
    E.view.x = (b[0] + b[2]) / 2 - r.width / 2 / E.view.s;
    E.view.y = (b[1] + b[3]) / 2 - r.height / 2 / E.view.s;
    setView();
  }
  E.reveal = reveal;

  // ------------------------------------------------------------ items
  function addItem(it, keepTool) {
    checkpoint();
    it.id = it.id || SE.uid(it.t[0]);
    E.doc.items.push(it);
    changed('add');
    select([it.id]);
    if (!keepTool) setTool('select');
    return it;
  }
  E.addItem = addItem;
  // A logo item at a point (its top-left), sized as the logo's usual width.
  function logoItem(pl, at) {
    const L = SE.LOGOS[pl.logo];
    const w = +(L.width / G).toFixed(2), h = +(w * L.vb[3] / L.vb[2]).toFixed(3);
    return { t: 'image', logo: pl.logo, color: pl.color, x: at[0], y: at[1], w, h };
  }
  // A picture from a file: data URL and its pixel size; 40 mm wide at most, in the view's centre.
  E.insertImage = (src, pw, ph, name) => {
    const r = svg.getBoundingClientRect();
    const c = gridOf([E.view.x + r.width / 2 / E.view.s, E.view.y + r.height / 2 / E.view.s]);
    const wmm = Math.min(40, pw * 25.4 / 96), w = +(wmm / G).toFixed(2), h = +(w * ph / pw).toFixed(3);
    const at = snap([c[0] - w / 2, c[1] - h / 2], 0.25);
    return addItem({ t: 'image', src, name: name || '', x: at[0], y: at[1], w, h });
  };
  function placePart(at, shift) {
    if (E.place.logo) {
      addItem(logoItem(E.place, snap(E.cursor || at, 0.25)), true);
      if (!shift) setTool('select');
      return;
    }
    const s = E.lib.byId[E.place.id];
    if (!s) return;
    useSymbol(s.id);
    const it = { t: 'part', sym: s.id, x: at[0], y: at[1], r: E.place.r, m: E.place.m, name: autoName(s), value: '' };
    addItem(it, true);
    if (!shift) setTool('select');
  }

  function deleteSel() {
    if (!E.sel.size) return;
    checkpoint();
    E.doc.items = E.doc.items.filter(i => !E.sel.has(i.id));
    E.sel.clear();
    changed('delete'); emit('sel');
  }
  E.deleteSel = deleteSel;

  // Turn or mirror the selection (k: 1 = 90° clockwise, 'h', 'v'); wires on its pins follow.
  // k: 1 = a quarter turn clockwise, -1 = anticlockwise, 'h' / 'v' = mirror.
  function turnSel(k) {
    if (E.tool === 'place' && E.place && E.place.logo) return;
    if (E.tool === 'place' && E.place) {
      if (k === 'h') { E.place.r = (4 - E.place.r) % 4; E.place.m = !E.place.m; }
      else if (k === 'v') { E.place.r = (6 - E.place.r) % 4; E.place.m = !E.place.m; }
      else E.place.r = (E.place.r + (k === -1 ? 3 : 1)) % 4;
      drawOverlay(); return;
    }
    const items = E.selected();
    if (!items.length) return;
    // a lone text or picture keeps its orientation, so turned about its own place it stays as it is
    if (items.length === 1 && (items[0].t === 'text' || items[0].t === 'image')) return;
    let c;
    if (items.length === 1 && items[0].t === 'part') c = [items[0].x, items[0].y];      // about its own origin
    else {                                                // a drawing's origin is its corner: about the middle
      let b = null;
      for (const it of items) b = SE.union(b, M.bounds(E.doc, it));
      c = [Math.round((b[0] + b[2]) / 2), Math.round((b[1] + b[3]) / 2)];
    }
    const turns = k === -1 ? 3 : 1, kk = k === -1 ? 1 : k;
    // a turn while dragging is part of the drag: what is moved turns where it is now and the move goes on, and the
    // wires follow the whole of it from where the drag began (a pin that passed over a wire on the way is not wired to
    // it); one undo step for the drag, turns and all, and Escape puts everything back
    const D = E.drag && E.drag.type === 'move' ? E.drag : null;
    if (D) {
      if (D.doc !== E.doc) return;
      if (!D.cp) dragStep(D);
      D.turns.push({ at: D.d.slice(), c, k: kk, n: turns });
      applyMove(D.d, D);
      changed('turn'); drawOverlay();
      return;
    }
    if (E.drag && E.drag.type === 'handle') E.drag = null;                // a drag of a handle ends
    const before = snapshot(), redo0 = E.redoStack, out = checkpoint();
    const mapPoint = p => { for (let i = 0; i < turns; i++) p = M.turnPoint(p, c, kk); return p; };
    const plan = M.followPlan(E.doc, items.map(i => i.id), mapPoint);
    for (const it of items) for (let i = 0; i < turns; i++) M.turnItem(E.doc, it, c, kk);
    M.followApply(E.doc, plan, mapPoint);
    if (snapshot() === before) {                          // nothing changed (a mirror of what is its own mirror): no step
      E.hist.pop(); if (out != null) E.hist.unshift(out); E.redoStack = redo0;
      drawOverlay(); return;
    }
    changed('turn'); drawOverlay();
  }
  E.turnSel = turnSel;
  // Lock: the selection cannot be clicked, moved, turned or deleted until it is unlocked.
  E.lockSel = () => {
    const items = E.selected();
    if (!items.length) { emit('toast', 'Select what to lock first (Ctrl+L locks the selection).'); return; }
    checkpoint();
    for (const it of items) it.locked = true;
    E.sel.clear();
    changed('lock'); emit('sel');
    emit('toast', `Locked ${items.length} item${items.length > 1 ? 's' : ''}. Ctrl+Shift+L unlocks everything.`);
  };
  E.lockedCount = () => E.doc.items.filter(i => i.locked).length;
  // the smallest locked item whose box holds the point (mm)
  function lockedAt(mm) {
    let best = null, area = Infinity;
    for (const it of E.doc.items) {
      if (!it.locked) continue;
      const b = itemBoxMm(it);
      if (!b) continue;
      const pad = it.t === 'wire' ? 0.6 : 0.2;
      if (mm[0] < b[0] - pad || mm[0] > b[2] + pad || mm[1] < b[1] - pad || mm[1] > b[3] + pad) continue;
      const a = (b[2] - b[0] + 2 * pad) * (b[3] - b[1] + 2 * pad);
      if (a < area) { area = a; best = it.id; }
    }
    return best;
  }
  E.unlock = id => {
    const it = M.byId(E.doc, id);
    if (!it || !it.locked) return;
    checkpoint(); delete it.locked; changed('unlock'); select([id]);
  };
  E.unlockAll = () => {
    const list = E.doc.items.filter(i => i.locked);
    if (!list.length) { emit('toast', 'Nothing is locked.'); return; }
    checkpoint();
    for (const it of list) delete it.locked;
    changed('unlock');
    select(list.map(i => i.id));
    emit('toast', `Unlocked ${list.length} item${list.length > 1 ? 's' : ''} (now selected).`);
  };
  // ------------------------------------------------------------ clipboard
  function clipOf(items) {
    const syms = {};
    for (const it of items) if (it.t === 'part' && E.doc.symbols[it.sym]) syms[it.sym] = E.doc.symbols[it.sym];
    return { items: SE.clone(items), symbols: SE.clone(syms) };
  }
  function copySel(cut) {
    const items = E.selected();
    if (!items.length) return;
    E.clip = clipOf(items);
    E.pasteN = cut ? -1 : 0;             // what was cut pastes back where it was; a copy comes beside it
    try { localStorage.setItem('se:clip', JSON.stringify(E.clip)); } catch (e) { /* ok */ }
    if (cut) deleteSel();
  }
  // Items from a clipboard into the drawing, moved by d, new and selected.
  function insertClip(clip, d) {
    checkpoint();
    const as = {};
    for (const [k, s] of Object.entries(clip.symbols || {})) as[k] = adoptSymbol(k, s);
    const added = clip.items.map(src => {
      const it = SE.clone(src);
      it.id = SE.uid(it.t[0]);
      if (it.t === 'part' && as[it.sym]) it.sym = as[it.sym];
      M.translate(it, d);
      return it;
    });
    renumber(added.filter(i => i.t === 'part'));
    E.doc.items.push(...added);
    changed('paste'); select(added.map(i => i.id));
  }
  // A part whose designator is taken gets the next free number: R_2 → R_3, M1 → M2, C_{12} → C_{13}.
  function renumber(parts) {
    const used = new Set(E.doc.items.filter(i => i.t === 'part' && i.name).map(i => i.name));
    for (const it of parts) {
      const m = it.name && used.has(it.name) && /^(.*?)(\d+)(\}?)$/.exec(it.name);
      if (m) { let k = +m[2] + 1; while (used.has(m[1] + k + m[3])) k++; it.name = m[1] + k + m[3]; }
      if (it.name) used.add(it.name);
    }
  }
  function paste() {
    let clip = E.clip;
    try { const c = localStorage.getItem('se:clip'); if (c) clip = JSON.parse(c); } catch (e) { /* ok */ }
    if (!clip || !clip.items.length) return;
    E.pasteN = (E.pasteN || 0) + 1;
    insertClip(clip, [2 * E.pasteN, 2 * E.pasteN]);
  }
  // A copy of the selection beside it; the clipboard keeps what it holds.
  function duplicate() { const items = E.selected(); if (items.length) insertClip(clipOf(items), [2, 2]); }

  // ------------------------------------------------------------ tools
  function setTool(t, place) {
    if (E.wire) finishWire();
    E.tool = t; E.place = place || null; E.drag = null;
    svg.className.baseVal = svg.className.baseVal.replace(/\btool-\w+/g, '').trim() + ' tool-' + t;
    if (!E.grid) svg.classList.add('nogrid');
    document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    $('stHint').textContent = HINTS[t] || '';
    drawOverlay(); emit('tool', t);
  }
  E.setTool = setTool;
  const HINTS = {
    select: 'Click to select, drag to move. Drag from a pin to draw a wire. Double-click a text, a label or a part to edit it.',
    wire: 'Click to start and to bend; click a pin or a wire to end. Esc or double-click ends here.',
    arrow: 'Drag from the tail to the head (or click twice), then type its label.',
    text: 'Click where the text starts and type; Enter ends it. _ for an index, ^ for an exponent: U_{in}, i_L.',
    box: 'Drag a box.',
    place: 'Click to place; R rotates, H and V mirror; Shift keeps placing; Esc stops.',
  };

  // ------------------------------------------------------------ pointer
  function world(ev) {
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [p.x, p.y];                    // mm
  }
  const gridOf = mm => [mm[0] / G, mm[1] / G];
  const snap = (g, step) => { step = step || 1; return [Math.round(g[0] / step) * step, Math.round(g[1] / step) * step]; };

  // The nearest pin, wire end or wire corner within reach (grid units).
  function hotPoint(g) {
    let best = null, bd = 0.6;
    const consider = p => { const d = Math.hypot(p[0] - g[0], p[1] - g[1]); if (d < bd) { bd = d; best = p; } };
    for (const it of E.doc.items) {
      if (M.pinned(it)) M.pinsOf(E.doc, it).forEach(consider);
      else if (it.t === 'wire') it.pts.forEach(consider);
    }
    return best;
  }
  function onWire(p) {
    return E.doc.items.some(w => w.t === 'wire' && w.pts.some((q, i) => (SE.same(q, p)) || (i < w.pts.length - 1 && M.onSegment(p, q, w.pts[i + 1]))));
  }
  const isPin = p => E.doc.items.some(it => M.pinned(it) && M.pinsOf(E.doc, it).some(q => SE.same(q, p)));

  // Wire routing. The pin at p: the part or Graphic it is on, that item's box, and the pin's lead, the axis it runs along
  // ('h' or 'v') and the side of the box it leaves to (1 or -1 on that axis). The lead is told by the box edge the pin
  // is on (a thyristor's gate turned a quarter points down, not sideways); a pin on a corner of the box, or off its
  // edges, by where it is from the middle of the box, for the box's size. null: no pin at p.
  function pinAt(p) {
    for (const it of E.doc.items) {
      if (!M.pinned(it) || !M.pinsOf(E.doc, it).some(q => SE.same(q, p))) continue;
      const b = M.bounds(E.doc, it), e = 1e-6;
      if (!b) return { it, b: null, dir: null, side: 0 };
      const l = Math.abs(p[0] - b[0]) < e, r = Math.abs(p[0] - b[2]) < e, t = Math.abs(p[1] - b[1]) < e, u = Math.abs(p[1] - b[3]) < e;
      if ((l || r) && !(t || u)) return { it, b, dir: 'h', side: l ? -1 : 1 };
      if ((t || u) && !(l || r)) return { it, b, dir: 'v', side: t ? -1 : 1 };
      const dx = (p[0] - (b[0] + b[2]) / 2) / Math.max(b[2] - b[0], e), dy = (p[1] - (b[1] + b[3]) / 2) / Math.max(b[3] - b[1], e);
      if (Math.abs(dx) < e && Math.abs(dy) < e) return { it, b, dir: null, side: 0 };
      return Math.abs(dx) >= Math.abs(dy) ? { it, b, dir: 'h', side: Math.sign(dx) } : { it, b, dir: 'v', side: Math.sign(dy) };
    }
    return null;
  }
  // The direction of a pin's lead ('h' or 'v'); null for no pin, or one in the middle of its item.
  function pinDir(p) { const P = pinAt(p); return P ? P.dir : null; }
  E.pinDir = pinDir;
  // From the wire's last point to c: the points to add. Out of a pin along its lead, on at right angles to the last
  // leg (or on along it), and into a pin along its lead, from the side the lead leaves its part. Of the routes with up
  // to three bends, the one that runs over no other pin (a short), no other wire's end or corner (a join) and through
  // no part's body; then the one with the fewest bends, then the shortest. The usual route (one bend, or a Z through
  // the middle) wins when it is as good.
  function routeTo(W, c) {
    const last = W.pts[W.pts.length - 1];
    if (SE.same(last, c)) return [];
    const prev = W.pts.length >= 2 ? W.pts[W.pts.length - 2] : null;
    const P0 = prev ? null : pinAt(last), P1 = pinAt(c);
    let a = prev ? (M.isH(prev, last) ? 'v' : 'h') : P0 && P0.dir;         // the first leg
    const b = P1 && P1.dir;                                                 // the last leg
    if (!a && !b) a = Math.abs(c[0] - last[0]) >= Math.abs(c[1] - last[1]) ? 'h' : 'v';
    if (!a) a = b === 'h' ? 'v' : 'h';
    // what is in the way, near the routes
    const R0 = [Math.min(last[0], c[0]), Math.min(last[1], c[1]), Math.max(last[0], c[0]), Math.max(last[1], c[1])];
    for (const P of [P0, P1]) if (P && P.b) { R0[0] = Math.min(R0[0], P.b[0]); R0[1] = Math.min(R0[1], P.b[1]); R0[2] = Math.max(R0[2], P.b[2]); R0[3] = Math.max(R0[3], P.b[3]); }
    const reg = [R0[0] - 4, R0[1] - 4, R0[2] + 4, R0[3] + 4];
    const hitR = B => B[0] <= reg[2] && B[2] >= reg[0] && B[1] <= reg[3] && B[3] >= reg[1];
    const inR = q => q[0] >= reg[0] && q[0] <= reg[2] && q[1] >= reg[1] && q[1] <= reg[3];
    const free = q => !SE.same(q, last) && !SE.same(q, c);
    const pins = [], boxes = [], ends = [], corners = [], segs = [];
    for (const it of E.doc.items) {
      if (M.pinned(it)) {
        if (it.t === 'part' || it.t === 'shape') { const B = M.bounds(E.doc, it); if (B && hitR(B)) boxes.push(B); }
        for (const q of M.pinsOf(E.doc, it)) if (inR(q) && free(q)) pins.push(q);
      } else if (it.t === 'wire' && it.pts.length >= 2) {
        const P = it.pts, n = P.length;
        P.forEach((q, i) => { if (inR(q) && free(q)) (i === 0 || i === n - 1 ? ends : corners).push(q); });
        for (let i = 0; i < n - 1; i++) {
          const u = P[i], v = P[i + 1];
          if (hitR([Math.min(u[0], v[0]), Math.min(u[1], v[1]), Math.max(u[0], v[0]), Math.max(u[1], v[1])])) segs.push([u, v]);
        }
      }
    }
    const e = 1e-6;
    const axis = (p, q) => (Math.abs(p[1] - q[1]) < e ? 'h' : 'v');
    const on = (o, p, q) => M.onSegment(o, p, q) || SE.same(o, p) || SE.same(o, q);
    // how long segment pq runs strictly inside box B
    const inside = (p, q, B) => {
      if (Math.abs(p[1] - q[1]) < e) return p[1] > B[1] + e && p[1] < B[3] - e ? Math.max(0, Math.min(Math.max(p[0], q[0]), B[2]) - Math.max(Math.min(p[0], q[0]), B[0])) : 0;
      return p[0] > B[0] + e && p[0] < B[2] - e ? Math.max(0, Math.min(Math.max(p[1], q[1]), B[3]) - Math.max(Math.min(p[1], q[1]), B[1])) : 0;
    };
    // how long two segments run on one another
    const overlap = (p, q, u, v) => {
      const k = axis(p, q) === 'h' ? 0 : 1;
      if (axis(u, v) !== axis(p, q) || (Math.abs(u[1] - v[1]) < e && Math.abs(u[0] - v[0]) < e) || Math.abs(p[1 - k] - u[1 - k]) > e) return 0;
      return Math.max(0, Math.min(Math.max(p[k], q[k]), Math.max(u[k], v[k])) - Math.max(Math.min(p[k], q[k]), Math.min(u[k], v[k])));
    };
    function costOf(P) {
      let k = 0, len = 0;
      for (let i = 0; i + 1 < P.length; i++) {
        const p = P[i], q = P[i + 1];
        len += Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]);
        for (const o of pins) if (on(o, p, q)) k += 1000;                         // over another pin: a short
        for (const o of ends) if (on(o, p, q)) k += 500;                          // over a wire's end: joined to it
        for (const o of corners) if (on(o, p, q)) k += (i > 0 && SE.same(o, p)) || (i + 2 < P.length && SE.same(o, q)) ? 500 : 50;
        for (const [u, v] of segs) {
          if (overlap(p, q, u, v) > e) k += 300;                                   // along another wire
          else if (i + 2 < P.length && M.onSegment(q, u, v)) k += 50;              // a corner on another wire
        }
        for (const B of boxes) { const l = inside(p, q, B); if (l > e) k += 30 + 5 * l; }   // through a body
        if (i > 0) {
          const o = P[i - 1];
          if (axis(o, p) !== axis(p, q)) k += 2;                                   // a bend
          else if ((p[0] - o[0]) * (q[0] - p[0]) + (p[1] - o[1]) * (q[1] - p[1]) < 0) k += 1000;   // back on itself
        }
      }
      const f = axis(P[0], P[1]);
      if (prev) {                                                                  // on along the last leg, or back
        if (f === axis(prev, last)) k += (last[0] - prev[0]) * (P[1][0] - last[0]) + (last[1] - prev[1]) * (P[1][1] - last[1]) > 0 ? 1 : 60;
      } else if (P0 && P0.dir && f !== P0.dir) k += 20;                          // out of the pin across its lead
      if (b && axis(P[P.length - 2], c) !== b) k += 20;                           // into the pin across its lead
      return k + 0.02 * len;
    }
    // the routes, by bends: none, one, two (a Z), three (around a part)
    const groups = [[], [], [], []];
    const add = R => {
      const P = [last];
      for (const q of R) if (!SE.same(q, P[P.length - 1])) {
        const n = P.length;
        if (n >= 2 && axis(P[n - 2], P[n - 1]) === axis(P[n - 1], q) && (P[n - 1][0] - P[n - 2][0]) * (q[0] - P[n - 1][0]) + (P[n - 1][1] - P[n - 2][1]) * (q[1] - P[n - 1][1]) > 0) P[n - 1] = q;
        else P.push(q);
      }
      if (P.length < 2 || !SE.same(P[P.length - 1], c) || P.some((q, i) => i && Math.abs(q[0] - P[i - 1][0]) > e && Math.abs(q[1] - P[i - 1][1]) > e)) return;
      groups[Math.min(3, P.length - 2)].push(P);
    };
    if (last[0] === c[0] || last[1] === c[1]) add([c]);
    // the usual ones first: on along the leg and one turn into the pin, the Z through the middle, the one bend
    if (b === a && prev) { const ax = a === 'v' ? 0 : 1; add([ax === 0 ? [c[0], last[1]] : [last[0], c[1]], c]); }
    const mx = Math.round((last[0] + c[0]) / 2), my = Math.round((last[1] + c[1]) / 2);
    if (b === a) { if (a === 'h') add([[mx, last[1]], [mx, c[1]], c]); else add([[last[0], my], [c[0], my], c]); }
    add([a === 'h' ? [c[0], last[1]] : [last[0], c[1]], c]);
    add([a === 'h' ? [last[0], c[1]] : [c[0], last[1]], c]);
    // a Z or a route around, its legs just outside the boxes of the parts at either end
    const xs = [mx], ys = [my];
    for (const P of [P1, P0]) if (P && P.b) for (const k of [1, 2]) { xs.push(Math.floor(P.b[0]) - k, Math.ceil(P.b[2]) + k); ys.push(Math.floor(P.b[1]) - k, Math.ceil(P.b[3]) + k); }
    for (const x of xs) add([[x, last[1]], [x, c[1]], c]);
    for (const y of ys) add([[last[0], y], [c[0], y], c]);
    for (const x of xs) for (const y of ys) { add([[x, last[1]], [x, y], [c[0], y], c]); add([[last[0], y], [x, y], [x, c[1]], c]); }
    let best = null, bk = Infinity;
    for (let g = 0; g < groups.length; g++) {
      if (bk < 2 * g) break;                                                       // no route with more bends can do better
      for (const P of groups[g]) { const k = costOf(P); if (k < bk - 1e-9) { bk = k; best = P; } }
    }
    return best ? best.slice(1) : [c];
  }
  E.routeTo = routeTo;
  function startWire(p) {
    E.wire = { pts: [p.slice()] };
    drawOverlay();
  }
  function wireClick(p, dbl) {
    if (!E.wire) { startWire(p); return; }
    const add = routeTo(E.wire, p);
    E.wire.pts.push(...add);
    const ends = add.length && (isPin(p) || onWire(p));
    if (dbl || ends) finishWire();
    drawOverlay();
  }
  function finishWire() {
    const W = E.wire;
    E.wire = null;
    if (!W) return;
    const pts = M.simplify(W.pts);
    if (pts.length >= 2) {
      checkpoint();
      const it = { t: 'wire', id: SE.uid('w'), pts };
      E.doc.items.push(it);
      changed('wire');
    }
    drawOverlay();
  }
  E.finishWire = finishWire;

  // What is to happen once the button that is down comes up: an edit box opened while it is down would lose the
  // focus to the drawing (the press puts it there), and the keys typed right after the click with it.
  let pressing = false, onUp = null;
  const afterClick = fn => { if (pressing) onUp = fn; else fn(); };
  function down(ev) {
    pressing = true; onUp = null;
    // What was clicked, read before the focus moves: leaving a field of the panel commits it, which redraws the
    // drawing and takes the clicked element out of it.
    const tg = ev.target;
    const hitEl = tg.closest && tg.closest('#drawing [data-id]');
    const hEl = tg.closest && tg.closest('[data-h]');
    const hit = hitEl && { id: hitEl.getAttribute('data-id'), label: hitEl.getAttribute('data-part') === 'label' };
    const handle = hEl && hEl.getAttribute('data-h');
    svg.focus({ preventScroll: true });
    const mm = world(ev), g = gridOf(mm);
    if (ev.button === 1 || ev.button === 2 || (ev.button === 0 && E.space)) {
      E.drag = { type: 'pan', sx: ev.clientX, sy: ev.clientY, vx: E.view.x, vy: E.view.y, right: ev.button === 2, moved: false, hitId: hit && hit.id };
      svg.classList.add('panning');
      svg.setPointerCapture(ev.pointerId);
      ev.preventDefault();
      return;
    }
    if (ev.button !== 0) return;
    run = null;                                     // a press that selects, drags or draws ends the keys' run of moves
    svg.setPointerCapture(ev.pointerId);
    const sg = snap(g);
    const t = E.tool;
    if (t === 'place') { placePart(sg, ev.shiftKey); return; }
    if (t === 'wire') { wireClick(E.hot || sg, ev.detail >= 2); return; }
    if (t === 'arrow') {
      const p = snap(g, 0.5);
      if (E.drag && E.drag.type === 'newArrow') { makeArrow(E.drag.a, p); E.drag = null; return; }
      E.drag = { type: 'newArrow', a: p, cur: p, moved: false };
      return;
    }
    if (t === 'box') { E.drag = { type: 'newBox', a: sg, cur: sg }; return; }
    if (t === 'text') {
      const p = snap(g, 0.25);
      afterClick(() => editInPlace(null, p));
      return;
    }
    // select tool
    if (handle && M.byId(E.doc, handle.split(':')[1])) { startHandle(handle, g); return; }
    const hot = hotPoint(g);
    if (hot && (!hit || Math.hypot(hot[0] - g[0], hot[1] - g[1]) < 0.35) && !ev.shiftKey) {
      E.drag = { type: 'pinWire', from: hot, start: g, hitId: hit && hit.id };
      return;
    }
    if (hit && M.byId(E.doc, hit.id)) {
      const id = hit.id;
      if (hit.label) {
        if (!E.sel.has(id)) select([id], ev.shiftKey);
        const it = M.byId(E.doc, id);
        // lo0: the label's offset as the item has it (none, null or a place), for a drag that ends where it began
        E.drag = { type: 'label', id, start: g, doc: E.doc, orig: (it.lo || [0, 0]).slice(), lo0: it.lo && it.lo.slice ? it.lo.slice() : it.lo };
        return;
      }
      if (ev.shiftKey) { if (E.sel.has(id)) E.sel.delete(id); else select([id], true); drawOverlay(); emit('sel'); return; }
      if (!E.sel.has(id)) select([id]);
      startMove(g, ev.altKey);
      return;
    }
    E.drag = { type: 'band', start: mm, cur: mm, add: ev.shiftKey };
    if (!ev.shiftKey && E.sel.size) select([]);
  }

  function startHandle(h, g) {
    const [kind, id, k] = h.split(':');
    const it = M.byId(E.doc, id);
    if (!it) return;
    E.drag = { type: 'handle', kind, id, k: +k, start: g, doc: E.doc, orig: SE.clone(it), cp: false };
    if (kind === 'ps') E.drag.plan = M.followPlan(E.doc, [id]);
  }
  // Size a part or drawing to s (1 = standard) with its origin at o; the wires on its pins follow (plan: from
  // M.followPlan before the sizing started). Its pins go exactly where they now are, not by a ratio rounded on the
  // way, so the wires on them stay on them however often it is sized.
  function sizeTo(it, orig, s, o, plan) {
    const s0 = orig.s || 1, ratio = s / s0, before = M.pinsOf(E.doc, orig);
    it.x = o[0]; it.y = o[1];
    if (Math.abs(s - 1) < 1e-9) delete it.s; else it.s = s;
    const now = M.pinsOf(E.doc, it), pin = new Map(before.map((p, i) => [SE.key(p), now[i]]));
    const map = p => pin.get(SE.key(p)) || [+(o[0] + (p[0] - orig.x) * ratio).toFixed(4), +(o[1] + (p[1] - orig.y) * ratio).toFixed(4)];
    if (plan) M.followApply(E.doc, plan, map);
  }
  // An item exactly as o again, its fields in o's order too (so that the drawing reads as it did).
  function resetItem(it, o) { for (const k of Object.keys(it)) delete it[k]; Object.assign(it, SE.clone(o)); }
  // The selection's parts and drawings to size s (1 = standard), each about its own origin. s may be a function of
  // the item: each to a size of its own (an item it gives no size stays as it is).
  E.sizeSel = (s, noCheckpoint) => {
    const items = E.selected().filter(i => i.t === 'part' || i.t === 'shape');
    const to = items.map(it => { const v = typeof s === 'function' ? s(it) : s; return v > 0 ? Math.min(8, Math.max(0.1, v)) : 0; });
    const changes = (it, i) => to[i] > 0 && Math.abs(to[i] - (it.s || 1)) > 1e-9;
    if (!items.some(changes)) return;                     // each at that size already: nothing to do, no step
    if (!noCheckpoint) checkpoint();
    // each in turn, as each will be: the wire one moves keeps off where the ones after it go
    const will = items.map((it, i) => { if (!changes(it, i)) return null; const c = SE.clone(it); if (Math.abs(to[i] - 1) < 1e-9) delete c.s; else c.s = to[i]; return c; });
    // and none before one whose pin, or the wiring that follows it, is where a pin of it will be: it would come down on
    // that while it is still there, and the wiring would keep the two joined when that one goes on (a ring of them: as
    // selected)
    // (the wiring that follows one: what follows it alone, and the wiring it holds with others, which moves only when
    // they all have)
    const left = items.map((it, i) => i).filter(i => changes(items[i], i)), oldAt = new Map(), wiring = new Map();
    // (only what of it moves: the stretches' paths, not the wire beyond where they end; one alone waits for none)
    const withPins = left.filter(j => M.pinned(items[j]));
    const all = withPins.length > 1 ? M.followPlan(E.doc, withPins.map(j => items[j].id)) : null;
    for (const j of withPins) {
      const ps = M.pinsOf(E.doc, items[j]);
      for (const p of ps) { const k = SE.key(p); if (!oldAt.has(k)) oldAt.set(k, []); oldAt.get(k).push(j); }
      if (!all) continue;
      const held = all.rig.filter(rc => rc.path.some(q => ps.some(p => SE.same(p, q)))).flatMap(rc => rc.wires);
      const pj = M.followPlan(E.doc, [items[j].id]);
      wiring.set(j, [...pj.chains.map(ch => ({ pts: ch.C })), ...pj.rigid, ...held]);
    }
    const onWiring = (p, ws) => ws.some(w => w.pts.some((q, n) => SE.same(q, p) || (n > 0 && M.onSegment(p, w.pts[n - 1], q))));
    const waits = new Map(left.map(i => {
      if (!M.pinned(will[i])) return [i, []];
      const to = M.pinsOf(E.doc, will[i]);
      const on = new Set(to.flatMap(p => oldAt.get(SE.key(p)) || []));
      for (const [j, ws] of wiring) if (j !== i && to.some(p => onWiring(p, ws))) on.add(j);
      on.delete(i);
      return [i, [...on]];
    }));
    const order = [];
    while (left.length) {
      let k = left.findIndex(i => waits.get(i).every(j => !left.includes(j)));
      if (k < 0) k = 0;
      order.push(left.splice(k, 1)[0]);
    }
    // the nets as they are before any is sized: what one comes down on in its turn, where one after it still is, is
    // no connection to keep when that one goes on
    const was = order.length > 1 ? M.netsOf(E.doc) : null;
    order.forEach((i, n) => {
      const it = items[i];
      // nothing moves as a whole here: every wire on its pins follows, selected or not
      const plan = M.pinned(it) ? M.followPlan(E.doc, [it.id], null, order.slice(n + 1).map(j => will[j]), was) : null;
      sizeTo(it, SE.clone(it), to[i], [it.x, it.y], plan);
    });
    changed('size');
  };
  // A move of the selection (by the pointer from grid point g, or by the keys).
  function moveOf(items, g, fine) {
    const onlyText = items.every(i => i.t === 'text');
    // the wires' plan is made at the first step (a click that does not move needs none)
    return { type: 'move', start: g, doc: E.doc, items: items.map(i => ({ it: i, orig: SE.clone(i) })), plan: null, step: (fine || onlyText) ? 0.25 : 1, cp: false, d: [0, 0], turns: [] };
  }
  function startMove(g, fine) { E.drag = moveOf(E.selected(), g, fine); }
  // The moved items to their first places moved by d, and the wires as the plan of the move says (D: the move).
  // Where a point of the moved items goes with the move at offset d: the turns made during it (each about where its
  // middle was then), and the rest of the offset.
  function moveMap(D, d) {
    if (!D.turns.length) return p => [p[0] + d[0], p[1] + d[1]];
    return p => {
      let q = p, at = [0, 0];
      for (const t of D.turns) {
        q = [q[0] + t.at[0] - at[0], q[1] + t.at[1] - at[1]];
        for (let i = 0; i < t.n; i++) q = M.turnPoint(q, t.c, t.k);
        at = t.at;
      }
      return [q[0] + d[0] - at[0], q[1] + d[1] - at[1]];
    };
  }
  // The moved items from where they were, moved and turned as the move is at offset d. A part turned there and back
  // keeps its labels where they were (a turn puts them back beside the part).
  function placeMoved(D, d) {
    for (const { it, orig } of D.items) {
      if (!D.turns.length) { Object.assign(it, SE.clone(orig)); M.translate(it, d); continue; }
      resetItem(it, orig);
      let at = [0, 0];
      for (const t of D.turns) {
        M.translate(it, [t.at[0] - at[0], t.at[1] - at[1]]);
        for (let i = 0; i < t.n; i++) M.turnItem(E.doc, it, t.c, t.k);
        at = t.at;
      }
      M.translate(it, [d[0] - at[0], d[1] - at[1]]);
      if ((it.t === 'part' || it.t === 'shape') && (it.r || 0) === (orig.r || 0) && !it.m === !orig.m) {
        for (const k of ['lo', 'vo']) { if (k in orig) it[k] = SE.clone(orig[k]); else delete it[k]; }
      }
    }
  }
  function applyMove(d, D) {
    D = D || E.drag;
    if (D.doc !== E.doc || D.items.some(({ it }) => !E.doc.items.includes(it))) return;    // undone or deleted meanwhile
    const ids = D.items.map(({ it }) => it.id), map = moveMap(D, d);
    if (!D.plan) { D.plan = D.plan0 = M.followPlan(E.doc, ids); D.cuts = ''; }
    // a pin about to land on the wiring through another moved pin: that wiring is cut there and follows, for as long
    // as this place needs it (then the drawing goes back to as it was, and the plan for this place is made)
    const cuts = M.followCuts(D.plan0, map);
    if (cuts !== D.cuts) {
      for (const { it, orig } of D.items) resetItem(it, orig);
      M.followRestore(E.doc, D.plan, true);
      D.plan = cuts ? M.followPlan(E.doc, ids, map) : D.plan0; D.cuts = cuts;
    }
    placeMoved(D, d);
    M.followApply(E.doc, D.plan, map);
  }
  // The arrow keys move the selection a step, each press an undo step of its own. The presses of a run are one move
  // for the wires, as a drag is: each takes the run's whole offset from where the run began, with the plan of its
  // first press, so a part that passes over a wire on the way is not wired to it; only where it comes to rest can
  // land. A run ends when the selection changes, the drawing is replaced (undo, redo, open), anything else is
  // changed, or the pointer is pressed on the drawing.
  E.nudge = d => {
    if (!E.sel.size) return;
    const key = selKey();
    if (!run || run.doc !== E.doc || run.key !== key || run.steps !== steps || run.edits !== edits) {
      const items = E.selected();
      if (!items.length) { run = null; return; }
      run = { D: moveOf(items, [0, 0]), doc: E.doc, key, d: [0, 0] };
    }
    checkpoint();
    run.d = [run.d[0] + d[0], run.d[1] + d[1]];
    applyMove(run.d, run.D);
    changed('move');
    run.steps = steps; run.edits = edits;
  };

  function move(ev) {
    const mm = world(ev), g = gridOf(mm);
    E.cursor = E.tool === 'place' ? g : snap(g);
    const D = E.drag;
    $('stPos').textContent = `x ${(g[0]).toFixed(1)}  y ${(g[1]).toFixed(1)} grid · ${mm[0].toFixed(1)}, ${mm[1].toFixed(1)} mm`;
    if (D && D.type === 'pan') {
      if (Math.hypot(ev.clientX - D.sx, ev.clientY - D.sy) > 4) D.moved = true;
      E.view.x = D.vx - (ev.clientX - D.sx) / E.view.s;
      E.view.y = D.vy - (ev.clientY - D.sy) / E.view.s;
      setView(); return;
    }
    if (E.tool === 'wire' || E.tool === 'select') {
      const hp = (E.tool === 'wire' || !D) ? hotPoint(g) : null;
      E.hot = hp;
      if (E.tool === 'wire' && hp) E.cursor = hp;
    } else E.hot = null;
    if (!D) { drawOverlay(); return; }
    if (D.type === 'band') { D.cur = mm; drawOverlay(); return; }
    if (D.type === 'newArrow') { D.cur = snap(g, 0.5); D.moved = D.moved || !SE.same(D.cur, D.a); drawOverlay(); return; }
    if (D.type === 'newBox') { D.cur = snap(g); drawOverlay(); return; }
    if (D.type === 'pinWire') {
      if (Math.hypot(g[0] - D.start[0], g[1] - D.start[1]) > 0.4) {
        E.drag = null;
        setTool('wire');
        startWire(D.from);
        E.wireByDrag = true;
        E.cursor = hotPoint(g) || snap(g);
        drawOverlay();
      }
      return;
    }
    if (D.type === 'move') {
      const d = snap([g[0] - D.start[0], g[1] - D.start[1]], D.step);
      if (SE.same(d, D.d)) return;
      if (!D.cp) dragStep(D);
      D.d = d;
      applyMove(d);
      redraw(); return;
    }
    if (D.type === 'label') {
      const it = M.byId(E.doc, D.id);
      if (!it || D.doc !== E.doc) return;               // deleted or undone meanwhile
      const d = snap([g[0] - D.start[0], g[1] - D.start[1]], 0.25);
      if (!D.cp && (d[0] || d[1])) dragStep(D);
      if (d[0] || d[1]) it.lo = [D.orig[0] + d[0], D.orig[1] + d[1]];
      else if (D.lo0 === undefined) delete it.lo;      // back where it began: exactly as it was
      else it.lo = D.lo0 && D.lo0.slice();
      redraw(); return;
    }
    if (D.type === 'handle') {
      const it = M.byId(E.doc, D.id);
      if (!it || D.doc !== E.doc) return;               // deleted or undone meanwhile
      if (!D.cp) dragStep(D);
      const sg = snap(g), o = D.orig;
      // the pointer back in the step of the handle's grid it was pressed in: the item exactly as it was, also when it
      // was off that grid (a logo's own width, a part typed to 110 %, a box or an arrow moved by a quarter step); a wire
      // end there goes back too, unless it is brought onto another pin or wire point near by
      const st = D.kind === 'a' || D.kind === 'b' ? 0.5 : D.kind === 'rs' && it.t === 'image' ? 0.25 : 1;
      if (D.kind !== 'ps' && SE.same(snap(g, st), snap(D.start, st))) {
        resetItem(it, o);
        const h = D.kind === 'end' ? hotPoint(g) : null;
        if (!h || SE.same(h, o.pts[D.k === 0 ? 0 : o.pts.length - 1])) { redraw(); return; }
      }
      if (D.kind === 'end') {
        // back on the end it began at: the wire exactly as it was (moveEnd would also take out straight-through points)
        const q = hotPoint(g) || sg, end = o.pts[D.k === 0 ? 0 : o.pts.length - 1];
        it.pts = SE.same(q, end) ? SE.clone(o.pts) : M.moveEnd(o.pts, D.k, q);
      }
      else if (D.kind === 'seg') it.pts = M.moveSegment(o.pts, D.k, [sg[0] - Math.round(D.start[0]), sg[1] - Math.round(D.start[1])]);
      else if (D.kind === 'a' || D.kind === 'b') it[D.kind] = snap(g, 0.5);
      else if (D.kind === 'rs' && it.t === 'image') {
        const q = snap(g, 0.25), ratio = o.w / o.h;
        if (ev.shiftKey) { it.w = Math.max(0.25, q[0] - o.x); it.h = Math.max(0.25, q[1] - o.y); }
        else { it.w = Math.max(0.5, q[0] - o.x); it.h = +(it.w / ratio).toFixed(3); }
      }
      else if (D.kind === 'rs') { it.w = Math.max(1, sg[0] - o.x); it.h = Math.max(1, sg[1] - o.y); }
      else if (D.kind === 'ps') {
        // the opposite corner stays; the size follows the pointer along the diagonal, in quarter steps
        const box = it.t === 'part' ? (E.doc.symbols[it.sym] || {}).box : it.box;
        if (!box) return;
        const s0 = o.s || 1, lb = SE.xbox(box, o.r || 0, o.m);
        const cx = i => (i === 0 || i === 3) ? 0 : 2, cy = i => i < 2 ? 1 : 3;
        const j = (D.k + 2) % 4;
        const F = [o.x + lb[cx(j)] * s0, o.y + lb[cy(j)] * s0], C = [o.x + lb[cx(D.k)] * s0, o.y + lb[cy(D.k)] * s0];
        const d0 = [C[0] - F[0], C[1] - F[1]], v = [g[0] - F[0], g[1] - F[1]];
        let s = s0 * (v[0] * d0[0] + v[1] * d0[1]) / ((d0[0] * d0[0] + d0[1] * d0[1]) || 1);
        // within half a step of the size it began with (110 %, say, typed in): that size, not the step's
        if (Math.abs(s - s0) < (ev.shiftKey ? 0.005 : 0.125)) s = s0;
        else s = Math.min(8, Math.max(ev.shiftKey ? 0.1 : 0.25, ev.shiftKey ? Math.round(s * 100) / 100 : Math.round(s * 4) / 4));
        let x = F[0] - lb[cx(j)] * s, y = F[1] - lb[cy(j)] * s;
        // the origin moves in whole grid steps, so it keeps its place on (or off) the grid; at the size it began with
        // it is where it began
        const back = Math.abs(s - s0) < 1e-9;
        if (back) { x = o.x; y = o.y; }
        else if (!ev.shiftKey) { x = o.x + Math.round(x - o.x); y = o.y + Math.round(y - o.y); }
        sizeTo(it, o, s, [x, y], D.plan);
        if (back) resetItem(it, o);
        emit('sized', s);
      }
      redraw(); return;
    }
  }

  function up(ev) {
    pressing = false;
    if (onUp) { const fn = onUp; onUp = null; fn(); }
    const D = E.drag;
    if (svg.hasPointerCapture && svg.hasPointerCapture(ev.pointerId)) svg.releasePointerCapture(ev.pointerId);
    if (E.wireByDrag && E.wire) {        // a wire dragged out of a pin ends where the button is released
      E.wireByDrag = false;
      const g = gridOf(world(ev)), end = hotPoint(g) || snap(g);
      E.wire.pts.push(...routeTo(E.wire, end));
      finishWire();
      E.hot = null;
      setTool('select');
      return;
    }
    E.wireByDrag = false;
    if (!D) return;
    const mm = world(ev), g = gridOf(mm);
    if (D.type === 'pan') {
      svg.classList.remove('panning'); E.drag = null;
      if (D.right && !D.moved) {                      // a right click: the menu, for what is under the pointer
        if (D.hitId && !E.sel.has(D.hitId)) select([D.hitId]);
        else if (!D.hitId && E.sel.size) select([]);
        emit('menu', { x: ev.clientX, y: ev.clientY, lockedId: D.hitId ? null : lockedAt(mm) });
      }
      return;
    }
    if (D.type === 'band') {
      const x0 = Math.min(D.start[0], mm[0]), x1 = Math.max(D.start[0], mm[0]);
      const y0 = Math.min(D.start[1], mm[1]), y1 = Math.max(D.start[1], mm[1]);
      E.drag = null;
      if (x1 - x0 < 0.3 && y1 - y0 < 0.3) { drawOverlay(); return; }
      const ids = E.doc.items.filter(it => {
        const b = itemBoxMm(it);
        return b && b[0] >= x0 && b[2] <= x1 && b[1] >= y0 && b[3] <= y1;
      }).map(it => it.id);
      select(ids, D.add); return;
    }
    if (D.type === 'newArrow') {
      if (D.moved) { makeArrow(D.a, snap(g, 0.5)); E.drag = null; }
      return;                         // a click: the next click sets the head
    }
    if (D.type === 'newBox') {
      E.drag = null;
      const a = D.a, b = snap(g);
      const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
      const w = Math.max(1, Math.abs(b[0] - a[0])), h = Math.max(1, Math.abs(b[1] - a[1]));
      addItem({ t: 'box', x, y, w, h, stroke: '@line', fill: 'none' });
      return;
    }
    if (D.type === 'pinWire') {         // a click on a pin: select what is under it
      E.drag = null;
      if (D.hitId) select([D.hitId], ev.shiftKey);
      return;
    }
    E.drag = null;
    // a wire whose end was dragged onto its other end is gone (not left in the drawing as a wire of one point)
    if (D.type === 'handle' && D.cp) {
      const w = M.byId(E.doc, D.id);
      if (w && w.t === 'wire' && w.pts.every(p => SE.same(p, w.pts[0]))) { E.doc.items.splice(E.doc.items.indexOf(w), 1); E.sel.delete(w.id); }
    }
    // a drag that ends where it began leaves nothing to undo
    const gs = D.g;
    if (D.cp && E.hist[E.hist.length - 1] === snapshot()) { dropSteps(gs, 1); D.cp = false; }
    // nor does a gesture that changed nothing at all (turned there and back, say); then the redo list and the saved
    // state are as they were too
    if (gs && gs.n && snapshot() === gs.snap) { dropSteps(gs, gs.n); D.cp = false; }
    if (gs && !gs.n) {
      E.redoStack = gs.redo;
      if (E.dirty !== gs.dirty) { E.dirty = gs.dirty; emit('dirty'); }
      scheduleSave();                               // an autosave during the gesture may hold where it went
    }
    if (D.cp) { changed('drag'); emit('sel'); }
    drawOverlay();
  }
  // A drag's gesture, from its first change to the end (turns during a move included, as they carry it on): the
  // drawing, the redo list and the saved state where it began (snap, redo, dirty), its n undo steps, and the oldest
  // steps of the history those pushed out (out), so that Escape leaves the history exactly as it was, full or not.
  function gestureOf(D) {
    if (!D.g) D.g = { snap: snapshot(), redo: E.redoStack, dirty: E.dirty, n: 0, out: [] };
    return D.g;
  }
  function gestureStep(g) { const out = checkpoint(); if (out != null) g.out.push(out); g.n++; }
  // The gesture's last k undo steps out of the history, and the old steps they pushed out back in.
  function dropSteps(g, k) {
    for (; k > 0 && g.n > 0; k--) { E.hist.pop(); g.n--; if (g.out.length) E.hist.unshift(g.out.pop()); }
  }
  // The undo step of a drag, taken when it first changes something.
  function dragStep(D) { gestureStep(gestureOf(D)); D.cp = true; }
  // Escape during a drag: the drawing goes back to where the gesture began (turns during it included), with no undo
  // step left, the redo list and the saved state as they were; a wire being drawn out of a pin is dropped.
  function cancelDrag() {
    const D = E.drag;
    if (E.wireByDrag) { E.wire = null; E.wireByDrag = false; E.hot = null; setTool('select'); return; }
    E.drag = null;
    const g = D && D.g;
    if (g) {
      dropSteps(g, g.n);
      E.doc = JSON.parse(g.snap); E.redoStack = g.redo;
      pruneSel(); changed('cancel');
      E.dirty = g.dirty; emit('dirty');
      emit('sel');
    }
    drawOverlay();
  }

  function makeArrow(a, b) {
    if (SE.same(a, b)) return;
    const it = addItem({ t: 'arrow', a, b, label: '' });
    afterClick(() => editInPlace(it));                 // its label, typed where it goes
  }

  // ------------------------------------------------------------ editing a text where it is drawn
  // A double-click on a text, a box, an arrow or a part opens an edit box over its text, label or name. What is typed
  // goes into the drawing as it is typed, so that it is saved and the properties show it, as one undo step: Enter or a
  // click elsewhere ends it, Escape puts it back as it was. Shift+Enter starts a new line in a text or a box; a name
  // and a label are one line. The Text tool opens one where it is clicked: what is typed there becomes a new text,
  // nothing if nothing is.
  const FIELD = { text: 'text', box: 'text', arrow: 'label', part: 'name' };
  const ONE_LINE = { name: true, label: true };
  let ip = null;                                     // the edit box that is open
  // The text as the drawing draws it, hidden while the edit box is over it
  const hideRule = it => {
    const id = `[data-id="${CSS.escape(it.id)}"]`;
    return (it.t === 'text' ? `#drawing text${id}` : it.t === 'part' ? `#drawing text${id}[data-part="label"]`
      : it.t === 'arrow' ? `#drawing ${id} text[data-part="label"]` : `#drawing ${id} text`) + ' { visibility: hidden; }';
  };
  // Where an item's text goes: its first baseline (mm), its anchor and font, as the drawing draws it.
  function textPlace(it) {
    const R = SE.render, doc = E.doc;
    if (it.t === 'text') return { x: it.x * G, y: it.y * G, anchor: it.anchor || 'start', font: R.fontOf(doc, it) };
    if (it.t === 'box') {
      const font = R.fontOf(doc, it), lh = font.size * 1.25, n = Math.max(1, String(it.text || '').split('\n').length);
      return { x: (it.x + it.w / 2) * G, y: (it.y + it.h / 2) * G - (n * lh) / 2 + font.size * 0.85, anchor: 'middle', font };
    }
    if (it.t === 'arrow') return R.arrowLabelPlace(doc, it);
    // a part: where its name goes, the first line of its label (drawn here with a name, if it has none)
    const m = R.partLabels(doc, Object.assign({}, it, { name: it.name || 'X', showName: true }), 'export')
      .match(/<text x="([-\d.e]+)" y="([-\d.e]+)"[^>]*?text-anchor:(\w+)/);
    return m ? { x: +m[1], y: +m[2], anchor: m[3], font: R.fontOf(doc, it) } : null;
  }
  // The edit box over an item's text (it), or for a new text at a point (at, grid). False if it has no text to edit.
  function editInPlace(it, at) {
    closeInPlace(true);
    const key = it ? FIELD[it.t] : 'text';
    if (it && (!key || it.locked || !M.byId(E.doc, it.id))) return false;
    const p = textPlace(it || { t: 'text', x: at[0], y: at[1] });
    if (!p) return false;
    const ctm = svg.getScreenCTM();
    if (!ctm) return false;
    const pt = svg.createSVGPoint();
    pt.x = p.x; pt.y = p.y;
    const c = pt.matrixTransform(ctm), stage = svg.parentNode.getBoundingClientRect();
    const px = Math.max(12, p.font.size * ctm.a);
    const n = document.createElement('textarea');
    n.className = 'inplace';
    n.spellcheck = false;
    n.setAttribute('aria-label', it ? (key === 'name' ? 'Name' : key === 'label' ? 'Label' : 'Text') : 'New text');
    n.value = it ? String(it[key] || '') : '';
    n.rows = Math.max(1, n.value.split('\n').length);
    const shift = p.anchor === 'middle' ? 'translateX(-50%)' : p.anchor === 'end' ? 'translateX(-100%)' : '';
    Object.assign(n.style, { left: `${c.x - stage.left}px`, top: `${c.y - stage.top - px * 1.02}px`, fontSize: `${px}px`, fontFamily: p.font.css,
      textAlign: p.anchor === 'middle' ? 'center' : p.anchor === 'end' ? 'right' : 'left', transform: shift });
    svg.parentNode.appendChild(n);
    const hide = document.createElement('style');
    if (it) hide.textContent = hideRule(it);
    document.head.appendChild(hide);
    const s = ip = { id: it && it.id, key, at, n, hide, step: null, made: false };
    n.addEventListener('input', () => {
      if (ONE_LINE[key] && /[\r\n]/.test(n.value)) {   // a name or a label is one line: lines pasted into it are joined
        const end = n.value.length - n.selectionEnd;
        n.value = n.value.replace(/[ \t]*[\r\n]+[ \t]*/g, ' ');
        const c = Math.max(0, n.value.length - end);
        n.setSelectionRange(c, c);
      }
      n.rows = Math.max(1, n.value.split('\n').length);
      typed(s);
    });
    n.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' && (!ev.shiftKey || ONE_LINE[key]) && !ev.isComposing) { ev.preventDefault(); closeInPlace(true); svg.focus({ preventScroll: true }); }
      else if (ev.key === 'Escape') { ev.preventDefault(); closeInPlace(false); svg.focus({ preventScroll: true }); }
    });
    // A click elsewhere ends it; another window coming to the front does not (the box has the keys again when this
    // one is back)
    n.addEventListener('blur', () => { if (ip === s && document.hasFocus()) closeInPlace(true); });
    n.focus({ preventScroll: true });
    n.select();
    return true;
  }
  // What the edit box holds, into the drawing. The first change makes the undo step, and a new text's item (selected,
  // so that the properties are its own).
  function typed(s) {
    if (ip !== s) return;
    const v = s.n.value.replace(/\n+$/, '');
    let it = s.id ? M.byId(E.doc, s.id) : null;
    if (s.id ? !it || String(it[s.key] || '') === v : !v.trim()) return;
    if (!s.step) {
      const st = { redo: E.redoStack, dirty: E.dirty, sel: [...E.sel] };
      st.out = checkpoint();
      s.step = st;
    }
    if (it) it[s.key] = v;
    else {
      it = { t: 'text', id: SE.uid('t'), x: s.at[0], y: s.at[1], text: v, italic: false };
      E.doc.items.push(it);
      s.id = it.id; s.made = true;
      s.hide.textContent = hideRule(it);
    }
    changed('text');
    if (s.made && !(E.sel.size === 1 && E.sel.has(it.id))) select([it.id]);
  }
  // The undo step an edit made, taken back: it changed nothing (or Escape took it back)
  function dropStep(st) {
    E.hist.pop();
    if (st.out != null) E.hist.unshift(st.out);
    E.redoStack = st.redo;
    if (E.dirty !== st.dirty) { E.dirty = st.dirty; emit('dirty'); }
  }
  // Closes the edit box: keep, what was typed stays (one undo step, none if it is as it was; an emptied text goes in
  // it); else the drawing is as it was before.
  function closeInPlace(keep) {
    const s = ip;
    if (!s) return;
    ip = null;
    s.n.remove(); s.hide.remove();
    const st = s.step;
    if (st && !keep) {
      E.doc = JSON.parse(E.hist[E.hist.length - 1]);
      E.sel.clear(); st.sel.forEach(id => E.sel.add(id)); pruneSel();
      changed('revert'); emit('sel');
      dropStep(st);
    } else if (st) {
      const it = M.byId(E.doc, s.id);
      if (it && it.t === 'text' && !String(it.text || '').trim()) {          // an emptied text goes
        E.doc.items = E.doc.items.filter(i => i !== it);
        E.sel.delete(it.id);
        changed('delete'); emit('sel');
      }
      if (E.hist[E.hist.length - 1] === snapshot()) dropStep(st);           // as it was: no step
    }
    if ((s.made || !s.id) && E.tool === 'text') setTool('select');
  }
  E.editInPlace = editInPlace;
  E.closeInPlace = closeInPlace;

  function dbl(ev) {
    if (E.tool === 'wire') { if (E.wire) finishWire(); return; }
    if (E.tool !== 'select') return;
    // the canvas holds the pointer (pointer capture), so the event's target is the canvas: look under the pointer
    const hit = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => n.closest && n.closest('#drawing [data-id]')).find(Boolean);
    const it = hit && M.byId(E.doc, hit.getAttribute('data-id'));
    if (!it || it.locked) return;
    select([it.id]);
    if (!editInPlace(it)) emit(it.t === 'text' || it.t === 'box' ? 'editText' : 'editLabel');
  }

  function wheel(ev) {
    ev.preventDefault();
    closeInPlace(true);                                // the edit box stays where the text was: keep it, and zoom
    const r = svg.getBoundingClientRect();
    if (ev.shiftKey && !ev.ctrlKey) { E.view.x += ev.deltaY / E.view.s; setView(); return; }
    const k = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.0015));
    zoomAt(ev.clientX - r.left, ev.clientY - r.top, k);
  }

  // ------------------------------------------------------------ keys
  const typing = ev => { const t = ev.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };
  function key(ev) {
    if (typing(ev) || document.querySelector('dialog[open]')) return;
    const k = ev.key, ctrl = ev.ctrlKey || ev.metaKey;
    // While the pointer drags something, Escape cancels the drag and every other key waits for it to end, but for a
    // turn or mirror of what is being moved: it is done where it is, and the move goes on (turnSel).
    if (E.wireByDrag || (E.drag && E.drag.type !== 'pan' && E.drag.type !== 'newArrow')) {
      if (E.drag && E.drag.type === 'move' && !ctrl && /^[rRhHvV]$/.test(k)) {
        ev.preventDefault();
        turnSel(/[rR]/.test(k) ? (ev.shiftKey ? -1 : 1) : k.toLowerCase());
        return;
      }
      if (k === 'Escape' || (ctrl && !ev.shiftKey && k.toLowerCase() === 'z')) cancelDrag();   // Ctrl+Z: the drag is what it undoes
      if (k === 'Escape' || ctrl || k === ' ' || k === 'Delete' || k === 'Backspace' || k.startsWith('Arrow')) ev.preventDefault();
      return;
    }
    const cmd = name => { ev.preventDefault(); emit('cmd', name); };
    if (ctrl) {
      const l = k.toLowerCase();
      if (l === 'z' && ev.shiftKey) { ev.preventDefault(); redo(); return; }
      if (l === 'z') { ev.preventDefault(); undo(); return; }
      if (l === 'y') { ev.preventDefault(); redo(); return; }
      if (l === 'c') { ev.preventDefault(); copySel(false); return; }
      if (l === 'x') { ev.preventDefault(); copySel(true); return; }
      if (l === 'v') { ev.preventDefault(); paste(); return; }
      if (l === 'd') { ev.preventDefault(); duplicate(); return; }
      if (l === 'a') { ev.preventDefault(); select(E.doc.items.map(i => i.id)); return; }
      if (l === 'l') { ev.preventDefault(); if (ev.shiftKey) E.unlockAll(); else E.lockSel(); return; }
      if (l === 's') return cmd(ev.shiftKey ? 'saveAs' : 'save');
      if (l === 'o') return cmd('open');
      if (l === 'e') return cmd('export');
      if (l === 'n' && ev.altKey) return cmd('new');
      if (k === '0') { ev.preventDefault(); fit(); return; }
      if (k === '+' || k === '=') { ev.preventDefault(); zoomCenter(1.25); return; }
      if (k === '-') { ev.preventDefault(); zoomCenter(0.8); return; }
      return;
    }
    if (ev.altKey) return;
    switch (k) {
      case 'Escape':
        if (E.wire) { const W = E.wire; if (W.pts.length >= 2) finishWire(); else { E.wire = null; } drawOverlay(); return; }
        if (E.drag && E.drag.type === 'newArrow') { E.drag = null; drawOverlay(); return; }
        if (E.tool !== 'select') { setTool('select'); return; }
        select([]); return;
      case 'Enter': if (E.wire) { finishWire(); return; } break;
      case 'Delete': case 'Backspace': ev.preventDefault(); deleteSel(); return;
      case 'r': case 'R': turnSel(ev.shiftKey ? -1 : 1); return;
      case 'h': case 'H': turnSel('h'); return;
      case 'v': case 'V': turnSel('v'); return;
      case 'w': case 'W': setTool('wire'); return;
      case 'a': case 'A': setTool('arrow'); return;
      case 'b': case 'B': setTool('box'); return;
      case 't': case 'T': {
        const s = E.selected();
        if (s.length === 1) { ev.preventDefault(); if (!editInPlace(s[0])) emit(s[0].t === 'text' || s[0].t === 'box' ? 'editText' : 'editLabel'); return; }
        setTool('text'); return;
      }
      case '#': toggleGrid(); return;
      case 'f': case 'F': fit(); return;
      case 'F1': case '?': cmd('help'); return;
      case '+': case '=': zoomCenter(1.25); return;
      case '-': zoomCenter(0.8); return;
      case 'ArrowLeft': ev.preventDefault(); E.nudge([-1, 0]); return;
      case 'ArrowRight': ev.preventDefault(); E.nudge([1, 0]); return;
      case 'ArrowUp': ev.preventDefault(); E.nudge([0, -1]); return;
      case 'ArrowDown': ev.preventDefault(); E.nudge([0, 1]); return;
      case ' ': E.space = true; ev.preventDefault(); return;
    }
  }
  function zoomCenter(k) { const r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, k); }
  function toggleGrid(v) {
    E.grid = typeof v === 'boolean' ? v : !E.grid;
    try { localStorage.setItem('se:grid', E.grid ? '1' : '0'); } catch (e) { /* ok */ }
    $('gridBtn').classList.toggle('on', E.grid);
    setView();
  }
  E.toggleGrid = toggleGrid;

  // ------------------------------------------------------------ documents
  function load(doc, name, handle) {
    closeInPlace(true);                                // an edit box open on the drawing before: it ends there
    E.doc = M.migrate(doc);
    E.fileName = name || '';
    E.fileHandle = handle || null;
    E.hist = []; E.redoStack = []; E.sel.clear(); E.wire = null; E.drag = null;
    lastDefs = '';
    E.dirty = false;
    changed('load'); emit('dirty'); emit('sel'); emit('file');
    requestAnimationFrame(fit);
  }
  E.load = load;
  // The drawing to save: only the symbols it uses.
  E.docForSave = () => E.docForSaveOf(E.doc);
  E.docForSaveOf = doc => {
    const d = SE.clone(doc);
    const used = new Set(d.items.filter(i => i.t === 'part').map(i => i.sym));
    for (const k of Object.keys(d.symbols)) if (!used.has(k)) delete d.symbols[k];
    d.savedWith = { editor: window.SE_VERSION || '', library: (E.lib && E.lib.meta.sha) || '' };
    return d;
  };

  E.init = function () {
    svg = $('canvas'); drawing = $('drawing'); overlay = $('overlay'); symdefs = $('symdefs');
    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('dblclick', dbl);
    svg.addEventListener('wheel', wheel, { passive: false });
    svg.addEventListener('contextmenu', ev => ev.preventDefault());
    svg.addEventListener('pointerleave', () => { E.hot = null; E.cursor = E.wire ? E.cursor : null; drawOverlay(); });
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', ev => { if (ev.key === ' ') E.space = false; });
    window.addEventListener('resize', setView);
    new ResizeObserver(setView).observe(svg);
    // placing by drag and drop from the palette
    svg.addEventListener('dragover', ev => {
      const ty = ev.dataTransfer.types;
      if (ty.includes('text/x-symbol') || ty.includes('text/x-logo') || ty.includes('text/x-example') || ty.includes('Files')) { ev.preventDefault(); E.cursor = gridOf(world(ev)); }
    });
    svg.addEventListener('drop', ev => {
      const exId = ev.dataTransfer.getData('text/x-example');
      if (exId) {
        ev.preventDefault();
        insertExample(E.exampleById(exId), gridOf(world(ev)));
        return;
      }
      const lg = ev.dataTransfer.getData('text/x-logo');
      if (lg) {
        ev.preventDefault();
        const [logo, color] = lg.split('|');
        E.cursor = gridOf(world(ev));
        setTool('place', { logo, color });
        placePart(null, false);
        return;
      }
      const file = ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (file) { ev.preventDefault(); emit('dropFile', file); return; }
      const id = ev.dataTransfer.getData('text/x-symbol');
      if (!id) return;
      ev.preventDefault();
      setTool('place', { id, r: 0, m: false });
      placePart(snap(gridOf(world(ev))), false);
    });
    try { E.grid = localStorage.getItem('se:grid') !== '0'; } catch (e) { /* ok */ }
    $('gridBtn').classList.toggle('on', E.grid);
    setTool('select');
    setView();
  };
  E.setView = setView;
  E.copySel = copySel; E.paste = paste; E.duplicate = duplicate;
})(window.SE = window.SE || {});
