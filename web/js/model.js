// The drawing: its items, their geometry, junctions, wires that follow moved parts, the page.
// Positions in grid units (1 grid = SE.G mm). Pure functions: no page access (Node runs them in the tests).
(function (SE) {
  'use strict';
  const FORMAT = 'amca-schematic-editor';
  const VERSION = 1;

  function newDoc() {
    return {
      format: FORMAT, version: VERSION,
      title: '',
      scheme: 'sheet', customScheme: null,
      font: { family: 'sans-serif', size: SE.STYLE.font },   // labels and text (mm)
      symbolFont: '',                                         // '' = as drawn in the sheet
      lineWidth: SE.STYLE.stroke,                             // wires, arrows, boxes (mm)
      symbolLineWidth: null,                                  // symbols' lines (mm); null = as drawn (0.265 mm)
      page: { size: 'Letter', orient: 'landscape', w: 160, h: 100, margin: 2 },   // US Letter, 11 x 8.5 in
      background: '@paper',                                   // the page's colour; 'none' = transparent
      symbols: {},                                            // copies of the symbols used: a drawing keeps its own
      items: [],
    };
  }

  // A file from this editor, older versions included, as the current form, cleaned (see below).
  function migrate(d) {
    if (!d || d.format !== FORMAT) throw new Error('not a drawing of this editor');
    if (d.version > VERSION) throw new Error(`saved by a newer version of the editor (format ${d.version})`);
    const base = newDoc();
    const out = Object.assign(base, ownCopy(d));
    out.font = Object.assign(base.font, ownCopy(d.font));
    out.page = Object.assign(newDoc().page, { size: 'fit' }, ownCopy(d.page));   // with no size named: fitted, as it was drawn
    out.items = (Array.isArray(d.items) ? d.items : []).filter(it => it && it.id && it.t);
    out.symbols = d.symbols || {};
    out.version = VERSION;
    return cleanDoc(out);
  }

  // ------------------------------------------------------------ what a drawing may hold
  // A drawing from outside (a file, an SVG that keeps its drawing, the automatic backup, the clipboard) is cleaned as
  // it comes in: its values go into the page's markup as they are, and one made to end an attribute there would run
  // script. Colours as colours (else the default), ids plain (else new ones: nothing in a drawing refers to an item's
  // id), anchors start, middle or end, font names as drawn (without quotes or what would end the CSS: the name
  // stays), numbers as numbers, pictures as data: images (what the editor writes), logo names (one a later version
  // may add draws as the missing box), markup as plain drawing (symlib.cleanMarkup), symbols of any size (how much of
  // them is drawn has a budget in render.js). What the editor wrote comes through as it was.
  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  // a key '__proto__' (JSON.parse makes it an own one) would set an object's prototype when copied: left out
  function noProto(o) { if (own(o, '__proto__')) delete o['__proto__']; return o; }
  function ownCopy(o) {
    const r = {};
    if (isObj(o)) for (const k of Object.keys(o)) if (k !== '__proto__') r[k] = o[k];
    return r;
  }
  const ID_OK = /^[A-Za-z0-9_.:-]{1,64}$/;
  const TYPES = new Set(['part', 'wire', 'arrow', 'box', 'text', 'image', 'shape']);
  const IMG_SRC = /^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i;
  const ANCHORS = new Set(['start', 'middle', 'end']);
  const LABEL_SIDES = new Set(['left', 'right', 'above', 'below', 'in']);      // a part's labels where an import has them (render.js labelPlace)
  const COLOR_KEYS = ['color', 'labelColor', 'stroke', 'fill'];
  const NUM_KEYS = ['x', 'y', 'w', 'h', 'r', 's', 'rx', 'sw', 'fs', 'opacity', 'lp', 'side', 'z'];
  const TEXT_KEYS = ['text', 'label', 'name', 'value'];
  const safeColor = c => SE.schemes.safeColor(c);
  // A font's name as the page draws it (schemes.fontName: its quotes and whatever else would end the CSS it goes in
  // left out, so "Segoe UI" typed in quotes, as Windows lists it, or "Consolas"; copied from CSS, keeps the font it
  // is drawn in now), or null when nothing is left of it (or it is too long to be a font's name).
  const fontKept = f => typeof f === 'string' && f.length <= 100 && SE.schemes.fontName(f) || null;
  const num = v => typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? +v : NaN;
  const point = p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(num(v))) ? p.map(num) : null;
  const numbers = (a, n) => Array.isArray(a) && a.length === n && a.every(v => Number.isFinite(num(v))) ? a.map(num) : null;
  const markup = m => SE.symlib.cleanMarkup(typeof m === 'string' ? m : '');
  // An item as it may be drawn, or null when it cannot be (no type the editor has, no points).
  function cleanItem(it, ids) {
    if (!isObj(it) || !TYPES.has(it.t)) return null;
    noProto(it);
    if (typeof it.id !== 'string' || !ID_OK.test(it.id) || (ids && ids.has(it.id))) it.id = SE.uid(it.t[0]);
    if (ids) ids.add(it.id);
    for (const k of COLOR_KEYS) if (it[k] && !safeColor(it[k])) delete it[k];
    for (const k of NUM_KEYS) {
      if (it[k] == null) continue;
      const v = num(it[k]);
      if (Number.isFinite(v)) it[k] = v; else delete it[k];
    }
    for (const k of TEXT_KEYS) {
      if (it[k] == null || typeof it[k] === 'string') continue;
      if (typeof it[k] === 'number' || typeof it[k] === 'boolean') it[k] = String(it[k]); else delete it[k];
    }
    for (const k of ['sym', 'kind']) if (it[k] != null && typeof it[k] !== 'string') delete it[k];
    if (it.sym != null && it.sym in Object.prototype) delete it.sym;      // (symbols[sym] would be one of its methods)
    // a logo's name: one this editor does not have is kept (a later version may add it; drawn as the missing box,
    // as 0.2.0 did), but not one every object has ('constructor': SE.LOGOS[it.logo] would be a function)
    if (it.logo != null && !(typeof it.logo === 'string' && /^[\w-]{1,40}$/.test(it.logo) && it.logo !== '__proto__' &&
      !own(Object.prototype, it.logo))) delete it.logo;
    if (it.anchor != null && !ANCHORS.has(it.anchor)) delete it.anchor;
    if (it.ls != null && !LABEL_SIDES.has(it.ls)) delete it.ls;
    for (const k of ['vi', 'ni']) if (it[k] != null && it[k] !== true) delete it[k];
    if (it.ff != null) { const ff = fontKept(it.ff); if (ff) it.ff = ff; else delete it.ff; }
    if (it.src != null && !(typeof it.src === 'string' && IMG_SRC.test(it.src))) delete it.src;
    if (it.lo != null) { const p = point(it.lo); if (p) it.lo = p; else delete it.lo; }
    // a box's outline: one this editor does not have is kept (a later version may add it; drawn as a rectangle)
    if (it.form != null && !(typeof it.form === 'string' && /^[a-z]{1,20}$/.test(it.form))) delete it.form;
    if (it.keep != null && it.keep !== true) delete it.keep;
    if (it.grp != null) {                       // the groups it is in (see groups, below)
      const g = Array.isArray(it.grp) ? [...new Set(it.grp.filter(x => typeof x === 'string' && ID_OK.test(x)))].slice(0, GROUPS_DEEP) : [];
      if (g.length) it.grp = g; else delete it.grp;
    }
    if (it.t === 'wire') {
      const pts = Array.isArray(it.pts) ? it.pts.map(point) : null;
      if (!pts || pts.some(p => !p)) return null;
      it.pts = pts;
    }
    if (it.t === 'arrow') {
      const a = point(it.a), b = point(it.b);
      if (!a || !b) return null;
      it.a = a; it.b = b;
    }
    if (it.t === 'shape') {
      it.markup = markup(it.markup);
      it.box = numbers(it.box, 4) || [0, 0, 0, 0];
      if (it.pins != null) it.pins = Array.isArray(it.pins) ? it.pins.map(point).filter(Boolean) : [];
    }
    return it;
  }
  function cleanItems(items) {
    const ids = new Set();
    return cleanGroups((Array.isArray(items) ? items : []).map(it => cleanItem(it, ids)).filter(Boolean));
  }
  // The drawing's copies of its symbols: their markup as plain drawing, their pins and box as numbers. (How much of
  // them is drawn has a budget in render.js: a symbol's size alone says nothing, as a sheet may bring a large one.)
  function cleanSymbols(syms) {
    const out = {};
    if (!isObj(syms)) return out;
    for (const k of Object.keys(syms)) {
      const s = syms[k];
      if (k in Object.prototype || !isObj(s)) continue;
      noProto(s);
      s.markup = markup(s.markup);
      s.pins = Array.isArray(s.pins) ? s.pins.map(point).filter(Boolean) : [];
      s.box = numbers(s.box, 4) || [-1, -1, 1, 1];
      if (s.inner != null && !(s.inner = numbers(s.inner, 4))) delete s.inner;       // the block itself, in an imported symbol: its box without its leads
      if (s.upright != null && s.upright !== true) delete s.upright;                      // its texts are groups that stay upright (render.js)
      for (const f of ['name', 'group', 'sha', 'base']) if (s[f] != null && typeof s[f] !== 'string') delete s[f];
      out[k] = s;
    }
    return out;
  }
  function cleanScheme(cs) {
    if (!isObj(cs)) return null;
    noProto(cs);
    const roles = {};
    if (isObj(cs.roles)) for (const k of Object.keys(cs.roles)) if (/^[a-z][a-z0-9]*$/i.test(k) && safeColor(cs.roles[k]) && cs.roles[k][0] !== '@') roles[k] = cs.roles[k];
    cs.roles = roles;
    if (cs.palette != null) cs.palette = Array.isArray(cs.palette) ? cs.palette.filter(c => safeColor(c) && c[0] !== '@') : [];
    if (cs.names != null) {
      const names = {};
      if (isObj(cs.names)) for (const k of Object.keys(cs.names)) if (safeColor(k) && typeof cs.names[k] === 'string') names[k] = cs.names[k].replace(/[<>"'&]/g, '');
      cs.names = names;
    }
    return cs;
  }
  function cleanDoc(doc) {
    const d0 = newDoc();
    if (typeof doc.title !== 'string') doc.title = doc.title == null ? '' : String(doc.title);
    if (!own(SE.schemes.SCHEMES, doc.scheme)) doc.scheme = 'sheet';
    doc.customScheme = cleanScheme(doc.customScheme);
    doc.font.family = fontKept(doc.font.family) || d0.font.family;
    doc.font.size = num(doc.font.size) > 0 && Number.isFinite(num(doc.font.size)) ? num(doc.font.size) : d0.font.size;
    doc.symbolFont = fontKept(doc.symbolFont) || '';
    doc.lineWidth = num(doc.lineWidth) > 0 ? num(doc.lineWidth) : d0.lineWidth;
    doc.symbolLineWidth = num(doc.symbolLineWidth) > 0 ? num(doc.symbolLineWidth) : null;
    const pg = doc.page;
    if (typeof pg.size !== 'string') pg.size = 'fit';
    if (pg.orient !== 'portrait') pg.orient = 'landscape';
    for (const k of ['w', 'h', 'margin']) {
      if (pg[k] == null || pg[k] === '') continue;                 // none: as the page has it (pageRect)
      const v = num(pg[k]);
      pg[k] = Number.isFinite(v) ? v : d0.page[k];
    }
    if (!safeColor(doc.background)) doc.background = d0.background;
    doc.symbols = cleanSymbols(doc.symbols);
    doc.items = cleanItems(doc.items);
    return doc;
  }

  const byId = (doc, id) => doc.items.find(i => i.id === id);

  // ------------------------------------------------------------ groups
  // An item says which groups it is in: it.grp, their ids from the outermost to the innermost (none: not in one). The
  // groups are what the items say, and nothing else is kept: what is deleted leaves its group, and editors before
  // groups keep the field as it is. A unit of a group is an item right in it or a whole group in it; a group left with
  // one unit is no longer one (tidyGroups takes it out; until then the functions here pass over it).
  const GROUPS_DEEP = 64;                       // groups in groups: more than anyone makes
  const unitKey = (it, path, k) => k < path.length ? 'g:' + path[k] : 'i:' + it.id;
  // The groups of the items: paths (it => its groups, those of one unit left out) and ids (group => the ids of its
  // items that are not locked: what a click, a move or a copy of it takes).
  function groupsOf(items) {
    const units = new Map(), ids = new Map();
    for (const it of items) {
      if (!it.grp) continue;
      it.grp.forEach((g, k) => {
        if (!units.has(g)) { units.set(g, new Set()); ids.set(g, []); }
        units.get(g).add(unitKey(it, it.grp, k + 1));
        if (!it.locked) ids.get(g).push(it.id);
      });
    }
    const live = g => units.get(g).size > 1;
    return { path: it => (it.grp ? it.grp.filter(live) : []), ids: g => ids.get(g) || [] };
  }
  // Groups of one unit out of the items' paths.
  function tidyGroups(items) {
    if (!items.some(it => it.grp)) return items;
    const G0 = groupsOf(items), paths = items.map(G0.path);
    items.forEach((it, i) => setPath(it, paths[i]));
    return items;
  }
  function setPath(it, p) { if (p.length) it.grp = p; else delete it.grp; }
  // From a file: a group is in one place, so where an item has it in another group than the first item that names it
  // does, the item is in neither it nor what is below it.
  function cleanGroups(items) {
    const under = new Map();
    for (const it of items) {
      if (!it.grp) continue;
      const k = it.grp.findIndex((g, i) => { const p = it.grp.slice(0, i).join(' '); if (!under.has(g)) under.set(g, p); return under.get(g) !== p; });
      if (k >= 0) setPath(it, it.grp.slice(0, k));
    }
    return tidyGroups(items);
  }
  const unitIds = (G0, it, k) => { const p = G0.path(it); return k < p.length ? G0.ids(p[k]) : [it.id]; };
  // The items of doc that sel (a Set of ids) holds and that are not locked.
  const chosen = (doc, sel) => doc.items.filter(i => sel.has(i.id) && !i.locked);
  // Does the group with the items m hold all n selected ones?
  const holds = (m, sel, n) => m.length >= n && m.filter(i => sel.has(i)).length === n;
  // The innermost of the groups of an item (path) that holds all of what is selected (n items) and more, -1: none.
  function insideAt(G0, sel, n, path) {
    if (!n) return -1;
    for (let k = path.length - 1; k >= 0; k--) { const m = G0.ids(path[k]); if (m.length > n && holds(m, sel, n)) return k; }
    return -1;
  }
  // What a click on the item id takes, the selection being sel: the whole of its outermost group; with something in
  // one of its groups selected (so inside that group), the unit of that group it is in.
  function pickOf(doc, sel, id) {
    const it = byId(doc, id);
    if (!it) return [];
    const G0 = groupsOf(doc.items);
    return unitIds(G0, it, insideAt(G0, sel, chosen(doc, sel).length, G0.path(it)) + 1);
  }
  // What a second click on the item id takes when sel is one of its groups, whole: the unit in it the item is in, one
  // step further in. null: sel is not one, or there is nothing further in.
  function pickInto(doc, sel, id) {
    const it = byId(doc, id);
    if (!it || !it.grp || sel.size < 2) return null;
    const G0 = groupsOf(doc.items), p = G0.path(it), n = chosen(doc, sel).length;
    for (let k = p.length - 1; k >= 0; k--) { const m = G0.ids(p[k]); if (m.length === n && holds(m, sel, n)) return unitIds(G0, it, k + 1); }
    return null;
  }
  // What a selection band that holds the items ids takes: of a group, all of it or nothing.
  function pickBand(doc, ids) {
    const G0 = groupsOf(doc.items), has = new Set(ids);
    return ids.filter(id => { const it = byId(doc, id), p = G0.path(it); return !p.length || G0.ids(p[0]).every(i => has.has(i)); });
  }
  // The group what is selected is inside of (some of it selected, not all): { id, ids }, or null.
  function groupAround(doc, sel) {
    const S = chosen(doc, sel);
    if (!S.length || !S[0].grp) return null;
    const G0 = groupsOf(doc.items), p = G0.path(S[0]), k = insideAt(G0, sel, S.length, p);
    return k < 0 ? null : { id: p[k], ids: G0.ids(p[k]) };
  }
  // The groups that are selected whole, the outer one where one is in another: [{ id, ids }].
  function groupsIn(doc, sel) {
    const S = chosen(doc, sel), out = new Map();
    if (!S.some(i => i.grp)) return [];
    const G0 = groupsOf(doc.items), whole = new Map();
    const isWhole = g => { if (!whole.has(g)) whole.set(g, G0.ids(g).every(i => sel.has(i))); return whole.get(g); };
    for (const it of S) { const g = G0.path(it).find(isWhole); if (g != null && !out.has(g)) out.set(g, { id: g, ids: G0.ids(g) }); }
    return [...out.values()];
  }
  // The units a group of what is selected would hold: { path: the groups it would be in, keys }, or null when there
  // are fewer than two or they are a group already. A group some of which is selected goes in as a whole.
  function unitsFor(doc, sel, G0) {
    const S = chosen(doc, sel);
    if (S.length < 2) return null;
    const paths = S.map(G0.path);
    let k = 0;
    while (paths.every(p => k < p.length && p[k] === paths[0][k])) k++;
    const path = paths[0].slice(0, k), keys = new Set(S.map((it, i) => unitKey(it, paths[i], k)));
    if (keys.size < 2 || Math.max(...paths.map(p => p.length)) >= GROUPS_DEEP) return null;
    if (k && doc.items.every(it => { const p = G0.path(it); return it.locked || p[k - 1] !== path[k - 1] || keys.has(unitKey(it, p, k)); })) return null;
    return { path, keys };
  }
  const canGroup = (doc, sel) => !!unitsFor(doc, sel, groupsOf(doc.items));
  // Groups what is selected. Returns the ids of the group's items (not the locked ones), or null: nothing to group.
  function group(doc, sel) {
    const G0 = groupsOf(doc.items), u = unitsFor(doc, sel, G0), k = u && u.path.length;
    if (!u) return null;
    const id = SE.uid('g'), ids = [];
    for (const [it, p] of doc.items.map(i => [i, G0.path(i)])) {
      if (!u.keys.has(unitKey(it, p, k))) continue;
      it.grp = p.slice(0, k).concat([id], p.slice(k));
      if (!it.locked) ids.push(it.id);
    }
    tidyGroups(doc.items);
    return ids;
  }
  // The groups that ungrouping takes apart: those selected whole, else the one what is selected is inside of.
  function groupsToOpen(doc, sel) {
    const g = groupsIn(doc, sel), a = g.length ? null : groupAround(doc, sel);
    return a ? [a] : g;
  }
  // Takes them apart, one level (the groups in them stay). Returns how many there were.
  function ungroup(doc, sel) {
    const gone = new Set(groupsToOpen(doc, sel).map(g => g.id));
    if (!gone.size) return 0;
    for (const it of doc.items) if (it.grp) setPath(it, it.grp.filter(g => !gone.has(g)));
    tidyGroups(doc.items);
    return gone.size;
  }
  // Copies of items (all of what was selected in doc) as they stand on their own: in the groups that were selected
  // whole, not in one they were only some of.
  function groupsKept(doc, sel, copies) {
    const G0 = groupsOf(doc.items);
    for (const it of copies) if (it.grp) setPath(it, G0.path(it).filter(g => G0.ids(g).every(i => sel.has(i))));
    return copies;
  }
  // Copied items' groups under new ids: the copies are groups of their own.
  function renewGroups(items) {
    const as = new Map();
    for (const it of items) if (it.grp) it.grp = it.grp.map(g => { if (!as.has(g)) as.set(g, SE.uid('g')); return as.get(g); });
    return items;
  }
  // The groups a wire with these points is in: those that both what its one end is on and what its other end is on are
  // in (so a wire drawn between two parts of a group belongs to it); [] when there are none.
  function groupsAtEnds(doc, pts, stays) {
    if (pts.length < 2 || !doc.items.some(i => i.grp)) return [];
    const G0 = groupsOf(doc.items);
    const at = (p, ok) => {
      const on = doc.items.filter(i => (!ok || ok(i)) && (i.t === 'wire' ? i.pts.length >= 2 && i.pts !== pts && touchOf(i, p) : pinned(i) && pinsOf(doc, i).some(q => same(q, p))));
      const parts = on.filter(i => i.t !== 'wire');
      return (parts.length ? parts : on).map(G0.path);
    };
    let best = [];
    const B = at(pts[pts.length - 1]);
    for (const a of at(pts[0], stays)) for (const b of B) {
      let k = 0;
      while (k < a.length && k < b.length && a[k] === b[k]) k++;
      if (k > best.length) best = a.slice(0, k);
    }
    return best;
  }

  // ------------------------------------------------------------ geometry
  // Items with pins: parts, and drawings whose line ends met wires in the sheet (it.pins).
  const pinned = it => it.t === 'part' || (it.t === 'shape' && !!(it.pins && it.pins.length));
  function pinsOf(doc, it) {
    const s = it.t === 'shape' ? { pins: it.pins || [] } : it.t === 'part' ? doc.symbols[it.sym] : null;
    if (!s) return [];
    const k = it.s || 1;
    return s.pins.map(p => { const q = SE.xform(p, it.r || 0, it.m); return [+(q[0] * k + it.x).toFixed(4), +(q[1] * k + it.y).toFixed(4)]; });
  }
  // Box of an item in grid units [x0, y0, x1, y1] (labels not included).
  function bounds(doc, it) {
    switch (it.t) {
      case 'part': {
        const s = doc.symbols[it.sym];
        if (!s) return [it.x - 1, it.y - 1, it.x + 1, it.y + 1];
        const b = SE.partBox(s.box, it);
        return [b[0] + it.x, b[1] + it.y, b[2] + it.x, b[3] + it.y];
      }
      case 'shape': {
        const b = SE.partBox(it.box, it);
        return [b[0] + it.x, b[1] + it.y, b[2] + it.x, b[3] + it.y];
      }
      case 'wire': {
        const xs = it.pts.map(p => p[0]), ys = it.pts.map(p => p[1]);
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }
      case 'arrow': return [Math.min(it.a[0], it.b[0]), Math.min(it.a[1], it.b[1]), Math.max(it.a[0], it.b[0]), Math.max(it.a[1], it.b[1])];
      case 'box': case 'image': return [it.x, it.y, it.x + it.w, it.y + it.h];
      case 'text': return [it.x, it.y - 1, it.x + 1, it.y];   // refined by the page from the drawn text
      default: return null;
    }
  }

  // ------------------------------------------------------------ what is drawn over what
  // Items are drawn level by level, and within a level in the order of the drawing's list. An item's level is its
  // type's (boxes under wires, wires under parts, texts on top), or its own (it.z) once it was brought forward or sent
  // back: then it is on the level of what it was put next to. So only what was moved says anything, what is drawn
  // later goes where its type goes, and an editor from before this draws each item on its type's level.
  const LEVEL = { image: 0, box: 0, wire: 1, part: 2, shape: 2, arrow: 3, text: 4 };
  const levelOf = it => (Number.isFinite(it.z) ? it.z : LEVEL[it.t]);
  // The items in the order they are drawn, the lowest first.
  const drawOrder = items => items.slice().sort((a, b) => levelOf(a) - levelOf(b));
  // Puts the items ids (a Set) into the order with: 'front', 'back', or one step 'up' or 'down': past the next thing
  // over (under) one of them that it overlaps (over(a, b): do they?), a group of which none is in ids as a whole.
  // Returns whether anything changed.
  function restack(doc, ids, to, over) {
    const L = drawOrder(doc.items), mine = i => ids.has(i.id), sel = L.filter(mine);
    if (!sel.length) return false;
    let next;
    if (to === 'front') next = L.filter(i => !mine(i)).concat(sel);
    else if (to === 'back') next = sel.concat(L.filter(i => !mine(i)));
    else {
      // down: as up, in the order from the top
      const A = to === 'up' ? L : L.slice().reverse();
      const j = A.findIndex((x, k) => !mine(x) && A.some((s, m) => m < k && mine(s) && over(s, x)));
      if (j < 0) return false;
      const { path } = groupsOf(doc.items);
      const taken = new Set([].concat(...sel.map(path))), g = path(A[j]).find(x => !taken.has(x));
      let end = j;
      if (g != null) for (let k = j + 1; k < A.length; k++) {
        // as far as the group's things are overlapped, and nothing else that is comes between
        const x = A[k];
        if (mine(x) || !A.some((s, m) => m < k && mine(s) && over(s, x))) continue;
        // (nor past where one of them goes by its type, on its way back there: a wire between a group's box and its text)
        if (!path(x).includes(g) || sel.some(s => (levelOf(s) - LEVEL[s.t]) * (LEVEL[s.t] - levelOf(x)) > 0)) break;
        end = k;
      }
      const low = A.filter((x, k) => k < end && mine(x));
      next = A.slice(0, end + 1).filter(x => !low.includes(x)).concat(low, A.slice(end + 1));
      if (to === 'down') next.reverse();
    }
    if (next.every((x, i) => x === L[i])) return false;
    // each moved item right after what is now under it (the lowest right before what is over it), on its level
    const put = (it, by, after) => {
      const lv = levelOf(by);
      doc.items.splice(doc.items.indexOf(it), 1);
      doc.items.splice(doc.items.indexOf(by) + (after ? 1 : 0), 0, it);
      if (lv === LEVEL[it.t]) delete it.z; else it.z = lv;
    };
    const first = next.findIndex(x => !mine(x));
    if (first < 0) return false;                     // all of the drawing: nothing to be over or under
    for (let i = first - 1; i >= 0; i--) put(next[i], next[i + 1], false);
    for (let i = first + 1; i < next.length; i++) if (mine(next[i])) put(next[i], next[i - 1], true);
    // one that is over and under the same things on its type's level (of those it overlaps; at the front and the back,
    // of all) goes there again: nothing left to say
    for (const s of sel) if (s.z != null) {
      const N = LEVEL[s.t], D = drawOrder(doc.items), k = D.indexOf(s);
      const met = x => x !== s && (to === 'front' || to === 'back' || over(s, x)), U = D.slice(0, k).filter(met), O = D.slice(k + 1).filter(met);
      if (U.some(x => levelOf(x) > N) || O.some(x => levelOf(x) < N)) continue;
      const u = U.filter(x => levelOf(x) === N).pop(), o = O.find(x => levelOf(x) === N), at = doc.items.indexOf(s);
      doc.items.splice(at, 1);
      doc.items.splice(u ? doc.items.indexOf(u) + 1 : o ? doc.items.indexOf(o) : at, 0, s);
      delete s.z;
    }
    return true;
  }

  // ------------------------------------------------------------ basic shapes
  // A basic shape is a box with another outline (it.form; none: a rectangle, its corners rounded by rx): it has a
  // box's text, line, fill and dashes, and an editor from before shapes draws the box. it.keep: its corners size it in
  // proportion (a square, a circle). A triangle points up, and by it.r quarter turns clockwise from there.
  // Sizes in grid steps: about a part's, 8 mm (even, so that the middle is on the grid).
  const SHAPES = [
    { id: 'square', name: 'Square', words: 'box', w: 6, h: 6, keep: true },
    { id: 'rectangle', name: 'Rectangle', words: 'box block', w: 10, h: 6 },
    { id: 'rounded', name: 'Rounded rectangle', words: 'box block', w: 10, h: 6, rx: 1.5 },
    { id: 'circle', name: 'Circle', words: 'round ring', w: 6, h: 6, form: 'ellipse', keep: true },
    { id: 'ellipse', name: 'Ellipse', words: 'oval circle', w: 10, h: 6, form: 'ellipse' },
    { id: 'triangle', name: 'Triangle', words: '', w: 6, h: 6, form: 'triangle' },
    { id: 'diamond', name: 'Diamond', words: 'rhombus decision', w: 6, h: 6, form: 'diamond' },
  ];
  // The shape in the box from a to b (grid points; even: as wide as high), or at its usual size with its middle at a.
  // r: quarter turns.
  function shapeItem(id, a, b, r, even) {
    const S = SHAPES.find(s => s.id === id), t = ((r || 0) % 4 + 4) % 4;
    if (!S) return null;
    let [w, h] = t % 2 ? [S.h, S.w] : [S.w, S.h], x = a[0] - w / 2, y = a[1] - h / 2;
    if (b && !SE.same(a, b)) {
      w = Math.max(1, Math.abs(b[0] - a[0])); h = Math.max(1, Math.abs(b[1] - a[1]));
      if (S.keep || even) w = h = Math.max(w, h);
      x = b[0] < a[0] ? a[0] - w : a[0]; y = b[1] < a[1] ? a[1] - h : a[1];
    }
    const it = { t: 'box', x, y, w, h, stroke: '@line', fill: 'none' };
    if (S.form) it.form = S.form;
    if (S.rx) it.rx = S.rx;
    if (S.keep) it.keep = true;
    if (S.form === 'triangle' && t) it.r = t;
    return it;
  }
  const quarter = it => ((Math.round(it.r || 0) % 4) + 4) % 4;
  // The corners of a triangle or a diamond (grid); null: a rectangle or an ellipse.
  function corners(it) {
    const { x, y, w, h } = it, X = x + w, Y = y + h, mx = x + w / 2, my = y + h / 2;
    if (it.form === 'diamond') return [[mx, y], [X, my], [mx, Y], [x, my]];
    if (it.form !== 'triangle') return null;
    return [[[mx, y], [X, Y], [x, Y]], [[X, my], [x, Y], [x, y]], [[mx, Y], [x, y], [X, y]], [[x, my], [X, y], [X, Y]]][quarter(it)];
  }
  // Is the point (grid) inside the outline of a box?
  function inBox(it, p) {
    if (!(p[0] > it.x && p[0] < it.x + it.w && p[1] > it.y && p[1] < it.y + it.h)) return false;
    if (it.form === 'ellipse') return Math.hypot((p[0] - it.x) / it.w * 2 - 1, (p[1] - it.y) / it.h * 2 - 1) < 1;
    const c = corners(it);
    if (!c) return true;
    const s = c.map((a, i) => { const b = c[(i + 1) % c.length]; return Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])); });
    return s.every(v => v > 0) || s.every(v => v < 0);
  }
  // The middle of a box's text (grid): the box's, in a triangle nearer its wide side, where there is room.
  function boxMid(it) {
    const at = it.form === 'triangle' ? [[0.5, 0.65], [0.35, 0.5], [0.5, 0.35], [0.65, 0.5]][quarter(it)] : [0.5, 0.5];
    return [it.x + it.w * at[0], it.y + it.h * at[1]];
  }

  // ------------------------------------------------------------ wires
  const isH = (a, b) => Math.abs(a[1] - b[1]) < 1e-9;
  const isV = (a, b) => Math.abs(a[0] - b[0]) < 1e-9;
  // No repeated points, no straight-through corners.
  function simplify(pts) {
    const out = [];
    for (const p of pts) if (!out.length || !SE.same(out[out.length - 1], p)) out.push([p[0], p[1]]);
    for (let i = 1; i < out.length - 1;) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      if ((isH(a, b) && isH(b, c)) || (isV(a, b) && isV(b, c))) out.splice(i, 1); else i++;
    }
    return out;
  }
  // simplify(C.slice(0, d + 1).concat(tail)), but with C's own points (tail's are copied).
  function simplifyOf(C, d, tail) {
    const out = [];
    for (let i = 0; i <= d + tail.length; i++) {
      const p = i <= d ? C[i] : tail[i - d - 1];
      if (!out.length || !SE.same(out[out.length - 1], p)) out.push(i <= d ? p : [p[0], p[1]]);
    }
    for (let i = 1; i < out.length - 1;) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      if ((isH(a, b) && isH(b, c)) || (isV(a, b) && isV(b, c))) out.splice(i, 1); else i++;
    }
    return out;
  }
  // Point p strictly inside segment ab (an axis-parallel one)?
  function onSegment(p, a, b) {
    if (isH(a, b) && Math.abs(p[1] - a[1]) < 1e-9) return p[0] > Math.min(a[0], b[0]) + 1e-9 && p[0] < Math.max(a[0], b[0]) - 1e-9;
    if (isV(a, b) && Math.abs(p[0] - a[0]) < 1e-9) return p[1] > Math.min(a[1], b[1]) + 1e-9 && p[1] < Math.max(a[1], b[1]) - 1e-9;
    return false;
  }
  // Move a wire's end (0 or last) to q; the wire stays orthogonal and keeps the direction it had at that end.
  function moveEnd(pts, which, q) {
    pts = pts.map(p => p.slice());
    const n = pts.length;
    const i = which === 0 ? 0 : n - 1, j = which === 0 ? 1 : n - 2;
    if (n < 2) return pts;
    const horiz = isH(pts[i], pts[j]) && !isV(pts[i], pts[j]);
    if (n === 2) {
      const o = pts[j];
      pts[i] = q.slice();
      if (isH(o, q) || isV(o, q)) return simplify(pts);
      const elbow = horiz ? [o[0], q[1]] : [q[0], o[1]];
      return simplify(which === 0 ? [q.slice(), elbow, o] : [o, elbow, q.slice()]);
    }
    pts[i] = q.slice();
    if (horiz) pts[j][1] = q[1]; else pts[j][0] = q[0];
    return simplify(pts);
  }
  // Drag the segment k (pts[k]–pts[k+1]) sideways by d; its ends stay attached through new short segments.
  function moveSegment(pts, k, d) {
    pts = pts.map(p => p.slice());
    const a = pts[k], b = pts[k + 1];
    const horiz = isH(a, b);
    const off = horiz ? [0, d[1]] : [d[0], 0];
    if (!off[0] && !off[1]) return pts;
    const na = [a[0] + off[0], a[1] + off[1]], nb = [b[0] + off[0], b[1] + off[1]];
    const out = pts.slice(0, k + 1);
    if (k === 0) out.push(na); else out[k] = na;
    if (k + 1 === pts.length - 1) { out.push(nb, b); }
    else { out.push(nb); out.push(...pts.slice(k + 2)); }
    return simplify(out);
  }

  // ------------------------------------------------------------ connections
  // Points where three or more things meet: wire ends, wire corners and passes (count 2), pins.
  function junctions(doc) {
    const wires = doc.items.filter(i => i.t === 'wire');
    const count = new Map(), color = new Map();
    const bump = (p, n, w) => {
      const k = SE.key(p);
      count.set(k, (count.get(k) || 0) + n);
      if (w && !color.has(k)) color.set(k, w);
    };
    const cand = [];
    for (const w of wires) {
      const P = w.pts;
      if (P.length < 2) continue;
      bump(P[0], 1, w); bump(P[P.length - 1], 1, w);
      for (let i = 1; i < P.length - 1; i++) bump(P[i], 2, w);
      cand.push(P[0], P[P.length - 1]);
    }
    for (const it of doc.items) if (pinned(it)) for (const p of pinsOf(doc, it)) { bump(p, 1, null); cand.push(p); }
    // A wire end or a pin on a wire's segment (a T): the segment counts 2 there. Only an axis-parallel segment can
    // have one: those are found by the unit row (or column) they lie in, then taken in the order of the wires.
    const rows = new Map(), cols = new Map();
    const put = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
    wires.forEach((w, j) => {
      for (let i = 0; i < w.pts.length - 1; i++) {
        const a = w.pts[i], b = w.pts[i + 1];
        if (isH(a, b)) put(rows, Math.floor(a[1]), [j, i]); else if (isV(a, b)) put(cols, Math.floor(a[0]), [j, i]);
      }
    });
    const seen = new Set();
    for (const p of cand) {
      const k = SE.key(p);
      if (seen.has(k)) continue;
      seen.add(k);
      const hits = [];
      const look = (m, v) => {
        const k0 = Math.floor(v - 1e-9), k1 = Math.floor(v + 1e-9);
        for (const key of k0 === k1 ? [k0] : [k0, k1]) for (const x of m.get(key) || []) {
          const w = wires[x[0]];
          if (onSegment(p, w.pts[x[1]], w.pts[x[1] + 1]) && !hits.includes(x)) hits.push(x);
        }
      };
      look(rows, p[1]); look(cols, p[0]);
      hits.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      for (const x of hits) bump(p, 2, wires[x[0]]);
    }
    const out = [];
    for (const [k, n] of count) {
      if (n >= 3) { const [x, y] = k.split(',').map(Number); out.push({ p: [x, y], wire: color.get(k) || null }); }
    }
    return out;
  }
  // The checks below run at every redraw, so what lies near a point is found through an index, not by going through
  // the whole drawing for each point (that took 15 ms at 2000 items); they give what going through all of it gives.
  // inside(wires)(p): does p lie inside one of the wires' segments (onSegment)? Only an axis-parallel segment can have
  // it, so they are filed by the unit row (or column) they lie in, as junctions() does.
  function inside(wires) {
    const rows = new Map(), cols = new Map();
    const put = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
    for (const w of wires) {
      for (let i = 0; i < w.pts.length - 1; i++) {
        const a = w.pts[i], b = w.pts[i + 1];
        if (isH(a, b)) put(rows, Math.floor(a[1]), [a, b]); else if (isV(a, b)) put(cols, Math.floor(a[0]), [a, b]);
      }
    }
    const look = (m, v, p) => {
      const k0 = Math.floor(v - 1e-9), k1 = Math.floor(v + 1e-9);
      return (m.get(k0) || []).some(s => onSegment(p, s[0], s[1])) || (k1 !== k0 && (m.get(k1) || []).some(s => onSegment(p, s[0], s[1])));
    };
    return p => look(rows, p[1], p) || look(cols, p[0], p);
  }
  // A grid of buckets of 4 x 4 grid steps, in a Map (only those with something in them are made): put(x0, y0, x1, y1, v)
  // files v under every bucket its box touches (one that touches very many, a long slanted wire, or lies a hundred
  // million steps out, a made-up file's, goes in a list every look goes through; one that is not numbers is near
  // nothing and is left out); some(p, r, fn): fn is true for something filed within r of point p (and a little more:
  // what is r away by the arithmetic is found; for a point that far out, or not numbers, anything filed is looked at).
  function buckets() {
    const C = 4, N = 2 ** 25, m = new Map(), all = [];
    const cell = v => Math.floor(v / C);
    const inRange = (i0, j0, i1, j1) => Math.abs(i0) < N && Math.abs(j0) < N && Math.abs(i1) < N && Math.abs(j1) < N;
    const key = (i, j) => i * 2 * N + j;          // one bucket each
    return {
      put(x0, y0, x1, y1, v) {
        if (!(Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1))) return;
        const i0 = cell(x0), j0 = cell(y0), i1 = cell(x1), j1 = cell(y1);
        if (!inRange(i0, j0, i1, j1) || (i1 - i0 + 1) * (j1 - j0 + 1) > 256) { all.push(v); return; }
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j), l = m.get(k); if (l) l.push(v); else m.set(k, [v]); }
      },
      some(p, r, fn) {
        if (all.length && all.some(fn)) return true;
        const i0 = cell(p[0] - r - 0.01), j0 = cell(p[1] - r - 0.01), i1 = cell(p[0] + r + 0.01), j1 = cell(p[1] + r + 0.01);
        if (!inRange(i0, j0, i1, j1)) { for (const l of m.values()) if (l.some(fn)) return true; return false; }
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = m.get(key(i, j)); if (l && l.some(fn)) return true; }
        return false;
      },
    };
  }
  // Wire ends that touch nothing (shown in the editor, not exported).
  function looseEnds(doc) {
    const pts = new Map();
    const add = p => pts.set(SE.key(p), (pts.get(SE.key(p)) || 0) + 1);
    const wires = doc.items.filter(i => i.t === 'wire');
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach(add);
    for (const w of wires) { add(w.pts[0]); add(w.pts[w.pts.length - 1]); for (let i = 1; i < w.pts.length - 1; i++) add(w.pts[i]); }
    const onWire = inside(wires);
    const out = [];
    for (const w of wires) {
      for (const e of [w.pts[0], w.pts[w.pts.length - 1]]) {
        if (pts.get(SE.key(e)) > 1) continue;
        if (onWire(e)) continue;
        out.push(e);
      }
    }
    return out;
  }
  // Of the loose wire ends, those that stop next to something they were most likely meant to join: a pin within 2 grid
  // steps, another wire within 1, or inside a part's box. Ends out in the open are left open on purpose (a converter's
  // outside connections, as the sheet's B6 bridges draw them). So is an end whose near pin is one its own wire reaches
  // (it starts there, bends there or runs over it) or lies straight back the way the wire came (on its line, behind
  // the end): the wire goes out from there, as the B2 bridge's terminals do (2 steps on from a pin they start at or run
  // over, or from the pin a hop jumps). A pin beside that line (one step across, one back) is a near miss: a wire let
  // go one step past the pin it was aimed at.
  function missedEnds(doc, loose) {
    const keys = new Set((loose || looseEnds(doc)).map(SE.key));
    if (!keys.size) return [];
    const pins = buckets(), boxes = buckets(), segs = buckets();
    const wires = doc.items.filter(i => i.t === 'wire' && i.pts && i.pts.length > 1);
    for (const it of doc.items) {
      if (!pinned(it)) continue;
      for (const p of pinsOf(doc, it)) pins.put(p[0], p[1], p[0], p[1], p);
      const b = bounds(doc, it);
      if (b) boxes.put(b[0], b[1], b[2], b[3], b);
    }
    for (const w of wires) {
      for (let i = 0; i < w.pts.length - 1; i++) {
        const a = w.pts[i], c = w.pts[i + 1];
        segs.put(Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1]), [w, a, c]);
      }
    }
    const dSeg = (p, a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    };
    // the way the wire goes at its end e (from the last point before it), or null
    const way = (P, e, last) => {
      for (let i = 1; i < P.length; i++) {
        const q = last ? P[P.length - 1 - i] : P[i];
        if (!SE.same(q, e)) return [e[0] - q[0], e[1] - q[1]];
      }
      return null;
    };
    const reaches = (w, p) => { const k = SE.key(p); return w.pts.some((q, i) => SE.key(q) === k || (i < w.pts.length - 1 && onSegment(p, q, w.pts[i + 1]))); };
    const back = (p, e, d) => {
      if (!d) return false;
      const x = p[0] - e[0], y = p[1] - e[1], a = x * d[0] + y * d[1];
      return a < 0 && Math.abs(x * d[1] - y * d[0]) <= 1e-9 * -a;
    };
    const out = [];
    for (const w of wires) {
      for (const last of [false, true]) {
        const e = last ? w.pts[w.pts.length - 1] : w.pts[0];
        if (!keys.has(SE.key(e))) continue;
        const d = way(w.pts, e, last);
        const near = pins.some(e, 2, p => Math.hypot(p[0] - e[0], p[1] - e[1]) <= 2 && !reaches(w, p) && !back(p, e, d)) ||
          boxes.some(e, 0, b => e[0] > b[0] + 0.25 && e[0] < b[2] - 0.25 && e[1] > b[1] + 0.25 && e[1] < b[3] - 0.25) ||
          segs.some(e, 1, s => s[0] !== w && dSeg(e, s[1], s[2]) <= 1);
        if (near && !out.some(q => SE.same(q, e))) out.push(e);
      }
    }
    return out;
  }
  // Pins of parts and Graphics that nothing is connected to: no wire ends, bends or runs over them, and no other pin
  // is on them (shown in the editor, not exported): [{ p, id }].
  function freePins(doc) {
    const at = new Map();
    const add = p => at.set(SE.key(p), (at.get(SE.key(p)) || 0) + 1);
    const wires = [], pins = [];
    for (const w of doc.items) {
      if (w.t !== 'wire' || !w.pts || !w.pts.length) continue;
      w.pts.forEach(add);
      wires.push(w);
    }
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach(p => { add(p); pins.push({ p, id: it.id }); });
    const onWire = inside(wires);
    return pins.filter(({ p }) => at.get(SE.key(p)) === 1 && !onWire(p));
  }

  // Wire ends that sit on the given points (pins of moving parts …): [{wire, end: 0|1}].
  function endsAt(doc, points, skip) {
    const keys = new Set(points.map(SE.key));
    const out = [];
    for (const w of doc.items) {
      if (w.t !== 'wire' || (skip && skip.has(w.id))) continue;
      if (keys.has(SE.key(w.pts[0]))) out.push({ wire: w, end: 0 });
      if (keys.has(SE.key(w.pts[w.pts.length - 1]))) out.push({ wire: w, end: 1 });
    }
    return out;
  }

  // ------------------------------------------------------------ wires that follow moved items
  // A move, turn, mirror or sizing keeps every connection the moving items (parts, Graphics, wires) had, in the
  // spirit of KiCad's drag:
  //  - a wire whose end is held by moving things only stretches. The stretch reaches back along the wire, and on
  //    through wires joined end to end, to the first point where something else is attached (a pin, a junction, a T),
  //    which stays; when that point moves too, the wires move along whole.
  //  - where moving things meet fixed ones in any other way (a pin in the middle or at a corner of a wire, pins that
  //    touch, a junction on a pin) the point stays and a new wire joins it to where the moving thing went.
  //  - new wire has right angles, keeps what it can of the old path, keeps out of the moved items' bodies and off
  //    their other pins, goes around other parts where it can, and does not touch a pin or wire of another net.
  // followPlan reads the drawing once, when the gesture starts; followApply rebuilds the wires from the plan on each
  // step (map: where a point of the moving items goes), so every step starts from the drawing as it was.
  const same = (a, b) => SE.same(a, b);
  const vsub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const axisDir = v => (Math.abs(v[0]) < 1e-9 && Math.abs(v[1]) < 1e-9) ? null : Math.abs(v[0]) >= Math.abs(v[1]) ? [Math.sign(v[0]), 0] : [0, Math.sign(v[1])];
  const styleOf = w => `${w.color || ''}|${w.w || ''}|${w.dash ? 1 : 0}`;
  const ends = w => [w.pts[0], w.pts[w.pts.length - 1]];

  // The net of every wire ('w:' + id) and pin ('p:' + item id + ':' + k): a wire end or a pin connects to what lies
  // on its point (a pin, a wire's end, corner or segment); two corners on one point connect too (a dot is drawn).
  // apart (optional): (key, key, point's key) -> true where two things on one point do not connect (see followPlan).
  function netsOf(doc, apart) {
    const parent = new Map();
    const find = k => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (k !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
    const add = k => { if (!parent.has(k)) parent.set(k, k); };
    const uni = (a, b) => { add(a); add(b); const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };
    const wires = doc.items.filter(i => i.t === 'wire' && i.pts && i.pts.length >= 2);
    const at = new Map(), probes = [];
    const put = (p, id) => { const k = SE.key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(id); };
    for (const w of wires) {
      const id = 'w:' + w.id; add(id);
      for (const p of w.pts) put(p, id);
      for (const e of ends(w)) probes.push([e, id]);
    }
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach((p, k) => { const id = 'p:' + it.id + ':' + k; add(id); put(p, id); probes.push([p, id]); });
    for (const [k, ids] of at) for (let i = 1; i < ids.length; i++) {
      if (!apart) uni(ids[0], ids[i]);
      else for (let j = 0; j < i; j++) if (!apart(ids[i], ids[j], k)) uni(ids[i], ids[j]);
    }
    const boxes = wires.map(w => bboxOf(w.pts));
    for (const [p, id] of probes) {
      wires.forEach((w, j) => {
        const b = boxes[j];
        if (p[0] < b[0] - 1e-6 || p[0] > b[2] + 1e-6 || p[1] < b[1] - 1e-6 || p[1] > b[3] + 1e-6) return;
        for (let i = 0; i < w.pts.length - 1; i++) if (onSegment(p, w.pts[i], w.pts[i + 1])) { if (!apart || !apart(id, 'w:' + w.id, SE.key(p))) uni(id, 'w:' + w.id); break; }
      });
    }
    const net = k => (parent.has(k) ? find(k) : k);
    net.has = k => parent.has(k);                      // a wire or pin of doc?
    return net;
  }

  // How a wire touches point p: 'end', 'corner', 'mid' (inside a segment) or null.
  function touchOf(w, p) {
    const P = w.pts, n = P.length;
    if (same(P[0], p) || same(P[n - 1], p)) return 'end';
    for (let i = 1; i < n - 1; i++) if (same(P[i], p)) return 'corner';
    for (let i = 0; i < n - 1; i++) if (onSegment(p, P[i], P[i + 1])) return 'mid';
    return null;
  }
  // Two things on one point connect when one of them is a pin or a wire end, or both are wire corners.
  const joins = (a, b) => a === 'pin' || a === 'end' || b === 'pin' || b === 'end' || (a === 'corner' && b === 'corner');
  // Where pins point: from the middle of the item's box to the pin (the side its lead leaves).
  function leadDir(doc, it, p) {
    const b = bounds(doc, it);
    return b ? axisDir([p[0] - (b[0] + b[2]) / 2, p[1] - (b[1] + b[3]) / 2]) : null;
  }

  // A wire that passes through a moving pin stays where it is (a new wire joins the pin's new place), unless a moving
  // pin of another net is to land on the wiring there (a part turned, mirrored or moved onto its own wiring): then the
  // wire is cut at the pin, so that its two halves follow the pin as wire ends do.
  // throughOf: the moving pins with one such wire (not locked, no fixed pin there) and the wiring on their points.
  function throughOf(doc, moving, pins) {
    const out = [];
    for (const q of pins) {
      if (!q.moving || pins.some(o => !o.moving && same(o.p, q.p))) continue;
      const at = doc.items.filter(w => w.t === 'wire' && w.pts.length >= 2 && !moving.has(w.id) && touchOf(w, q.p));
      const through = at.filter(w => touchOf(w, q.p) !== 'end');
      if (through.length === 1 && !through[0].locked) out.push({ q, at: at.map(w => w.pts.map(p => p.slice())) });
    }
    return out;
  }
  const landsOn = (c, to) => to.some(t => t.net !== c.q.net && c.at.some(P => touchOf({ pts: P }, t.p)));
  // map: where the moving points go. Returns the cuts, for followRestore to undo.
  function cutWhereLanded(doc, moving, map) {
    const netOf = netsOf(doc), pins = [], cuts = [];
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach((p, k) => pins.push({ p, moving: moving.has(it.id), net: netOf('p:' + it.id + ':' + k) }));
    const to = pins.filter(q => q.moving).map(q => ({ p: map(q.p), net: q.net }));
    for (const c of throughOf(doc, moving, pins)) {
      if (!landsOn(c, to)) continue;
      const q = c.q.p, w = doc.items.find(x => x.t === 'wire' && !moving.has(x.id) && x.pts.length >= 2 && touchOf(x, q) && touchOf(x, q) !== 'end');
      if (!w) continue;
      const P = w.pts;
      let a = null, b = null;
      for (let i = 1; i < P.length - 1 && !a; i++) if (same(P[i], q)) { a = P.slice(0, i + 1); b = P.slice(i); }
      for (let i = 0; i < P.length - 1 && !a; i++) if (onSegment(q, P[i], P[i + 1])) { a = P.slice(0, i + 1).concat([q]); b = [q].concat(P.slice(i + 1)); }
      if (!a) continue;
      const w2 = Object.assign(JSON.parse(JSON.stringify(w)), { id: SE.uid('w'), pts: b.map(p => p.slice()) });
      cuts.push({ w, pts: P.map(p => p.slice()), w2 });
      w.pts = a.map(p => p.slice());
      doc.items.splice(doc.items.indexOf(w) + 1, 0, w2);
    }
    return cuts;
  }
  // Which cuts a plan made without them would want for this map ('' none): a drag switches plans when this changes.
  function followCuts(plan, map) {
    const to = plan.movPins.map(q => ({ p: map(q.p), net: q.net }));
    return plan.cutCand.map((c, i) => (landsOn(c, to) ? i : -1)).filter(i => i >= 0).join(',');
  }

  // map (optional): where the moving points will go, when that is known before (a turn, a mirror, a step of the keys);
  // with it the wires that need it are cut first (see cutWhereLanded), and which held wiring cannot move whole is
  // decided then (see rigidRoutes). ahead (optional): items as they will be after this step (others sized after it,
  // say): new wire keeps off their pins and bodies there too. was (optional): the nets before a change made in steps
  // began (netsOf then; several items sized one after the other, say).
  function followPlan(doc, ids, map, ahead, was) {
    const moving = new Set(ids);
    const cuts = map ? cutWhereLanded(doc, moving, map) : [];
    // a moving pin with a pin on it that was of another net before the change began: that one came down there in an
    // earlier step, on its way, where this one was (and is to leave). That is no connection to keep: on that point only
    // what was of one net then connects (a wire made since: see wasOf).
    let landed = null;
    if (was) {
      const on = new Map();
      // (an item sized later in this change is to leave its points too: what came down on it is no connection either)
      const later = new Set((ahead || []).map(it => it.id));
      for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach((p, k) => { const key = SE.key(p); if (!on.has(key)) on.set(key, []); on.get(key).push({ mov: moving.has(it.id) || later.has(it.id), net: was('p:' + it.id + ':' + k) }); });
      // (and a pin on a point of a wire of another net then: it came down there in an earlier step, where that wiring is
      // to leave now, held by what moves)
      if (was.has) for (const it of doc.items) if (it.t === 'wire' && it.pts && was.has('w:' + it.id)) it.pts.forEach(p => { const key = SE.key(p); if (on.has(key)) on.get(key).push({ mov: false, wire: true, net: was('w:' + it.id) }); });
      landed = new Set([...on].filter(([, l]) => l.some(a => (a.mov && l.some(b => !b.mov && b.net !== a.net)) || (a.wire && l.some(b => !b.wire && b.net !== a.net)))).map(([key]) => key));
      // and a pin that stays on a wire of another net then that runs between moving pins (that wire moves whole: the
      // pin came down on it in an earlier step, on its way)
      if (was.has) {
        const movAt = new Set();
        for (const [key, l] of on) if (l.some(a => a.mov)) movAt.add(key);
        for (const w of doc.items) {
          if (w.t !== 'wire' || !w.pts || w.pts.length < 2 || !was.has('w:' + w.id) || !movAt.has(SE.key(w.pts[0])) || !movAt.has(SE.key(w.pts[w.pts.length - 1]))) continue;
          for (const it of doc.items) if (pinned(it) && !moving.has(it.id)) pinsOf(doc, it).forEach((p, k) => {
            if (was('p:' + it.id + ':' + k) !== was('w:' + w.id) && touchOf(w, p)) landed.add(SE.key(p));
          });
        }
      }
    }
    // a wire made since (in an earlier step) was of the net of what it joins away from those points
    // (a group of things away from those points holds one net then and the wires made since that join it: two things
    // of known nets join only if they were of one net; a wire made since is of all the nets then of its group)
    let wasOf = k => [was(k)];
    if (landed && landed.size && was.has) {
      const pre = netsOf(doc, (a, b, key) => (was.has(a) && was.has(b) ? was(a) !== was(b) : landed.has(key))), of = new Map();
      const learn = id => { if (!was.has(id)) return; const g = pre(id); if (!of.has(g)) of.set(g, new Set()); of.get(g).add(was(id)); };
      for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach((p, k) => learn('p:' + it.id + ':' + k));
      for (const it of doc.items) if (it.t === 'wire') learn('w:' + it.id);
      // (one with nothing known joined to it away from those points: of the nets then that are at each of its ends)
      const endsOf = new Map();
      const netsAt = p => {
        const S = new Set();
        for (const it of doc.items) {
          if (pinned(it)) pinsOf(doc, it).forEach((q, k) => { if (same(q, p) && was.has('p:' + it.id + ':' + k)) S.add(was('p:' + it.id + ':' + k)); });
          else if (it.t === 'wire' && it.pts && it.pts.length >= 2 && was.has('w:' + it.id) && touchOf(it, p)) S.add(was('w:' + it.id));
        }
        return S;
      };
      const byEnds = k => {
        if (endsOf.has(k)) return endsOf.get(k);
        const w = k.startsWith('w:') ? byId(doc, k.slice(2)) : null;
        let out = [k];
        if (w && w.pts && w.pts.length >= 2) { const A = netsAt(w.pts[0]), B = netsAt(w.pts[w.pts.length - 1]), I = [...A].filter(x => B.has(x)); if (I.length) out = I; }
        endsOf.set(k, out);
        return out;
      };
      wasOf = k => (was.has(k) ? [was(k)] : of.has(pre(k)) ? [...of.get(pre(k))] : byEnds(k));
    }
    // two things on such a point join when they were of one net then (a wire made since: one of its nets)
    const netOf = netsOf(doc, landed && landed.size ? (a, b, key) => { if (!landed.has(key)) return false; const B = wasOf(b); return !wasOf(a).some(x => B.includes(x)); } : null);
    const wires = doc.items.filter(i => i.t === 'wire' && i.pts && i.pts.length >= 2);
    const pins = [];
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach((p, k) => pins.push({ p, it, k, net: netOf('p:' + it.id + ':' + k) }));
    // what lies on each point: pins, wire ends and corners; segments are looked up through the wires' boxes
    const at = new Map();
    const put = (p, x) => { const k = SE.key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(x); };
    for (const q of pins) put(q.p, { kind: 'pin', pin: q });
    for (const w of wires) w.pts.forEach((p, i) => put(p, { kind: i === 0 || i === w.pts.length - 1 ? 'end' : 'corner', w }));
    const wbox = new Map(wires.map(w => [w, bboxOf(w.pts)]));
    const isMoving = x => moving.has(x.pin ? x.pin.it.id : x.w.id);
    const netOfX = x => (x.pin ? x.pin.net : netOf('w:' + x.w.id));
    // what touches p, other than wire `self`: [{ kind: 'pin' | 'end' | 'corner' | 'mid', pin?, w? }]
    const touches = (p, self) => {
      const out = (at.get(SE.key(p)) || []).filter(x => x.w !== self && (x.pin ? same(x.pin.p, p) : true));
      for (const w of wires) {
        if (w === self) continue;
        const b = wbox.get(w);
        if (p[0] < b[0] - 1e-6 || p[0] > b[2] + 1e-6 || p[1] < b[1] - 1e-6 || p[1] > b[3] + 1e-6) continue;
        for (let i = 0; i < w.pts.length - 1; i++) if (onSegment(p, w.pts[i], w.pts[i + 1])) { out.push({ kind: 'mid', w }); break; }
      }
      return out;
    };
    const endPt = (w, e) => (e === 0 ? w.pts[0] : w.pts[w.pts.length - 1]);
    // a point is held when something on it moves and all else on it moves too or is a wire end that follows (as an end
    // of a wire that stays does, below: a junction on a moving pin goes along with it)
    // (what came down there on its way, of another net, counts for nothing: see landed)
    const held = (p, self) => { const net = netOf('w:' + self.id), t = touches(p, self).filter(x => netOfX(x) === net); return t.some(isMoving) && t.every(x => isMoving(x) || (x.kind === 'end' && !x.w.locked)); };
    // the next wire through a joint where exactly two wire ends of the same look meet and nothing else
    const joint = (X, w, seen) => {
      const t = touches(X, w);
      if (t.length !== 1 || t[0].kind !== 'end') return null;
      const nx = t[0].w;
      if (moving.has(nx.id) || nx.locked || seen.has(nx) || styleOf(nx) !== styleOf(w)) return null;
      return nx;
    };
    // wires held at both ends by moving things (also through such joints) move along (whole, where they can)
    const rigid = [], runs0 = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const w of wires) {
        if (moving.has(w.id) || w.locked) continue;
        for (const e of [0, 1]) {
          if (!held(endPt(w, e), w)) continue;
          const chain = [w], from = [e], seen = new Set(chain);
          let cur = w, f = e, ok = false;
          for (;;) {
            const X = endPt(cur, 1 - f);
            if (held(X, cur)) { ok = true; break; }
            const nx = joint(X, cur, seen);
            if (!nx) break;
            f = same(nx.pts[0], X) ? 0 : 1;
            chain.push(nx); from.push(f); seen.add(nx); cur = nx;
          }
          if (ok) { for (const c of chain) { moving.add(c.id); rigid.push(c); } runs0.push({ wires: chain, from }); grew = true; break; }
        }
      }
    }
    const movW = wires.filter(w => moving.has(w.id)), fixW = wires.filter(w => !moving.has(w.id));
    const movPins = pins.filter(q => moving.has(q.it.id)), fixPins = pins.filter(q => !moving.has(q.it.id));
    const bridges = new Map();       // where a fixed thing stays and a new wire goes to the moving one
    const addBridge = (p, net, x, style) => {
      const k = SE.key(p);
      if (!bridges.has(k)) {
        bridges.set(k, {
          at: p.slice(), net, movers: [], style: style || null, id: SE.uid ? SE.uid('w') : 'w' + k,
          // what stays there, of the net
          fixed: touches(p, null).filter(y => !isMoving(y) && netOfX(y) === net).map(y => ({ kind: y.kind, w: y.w || null })),
        });
      }
      const b = bridges.get(k);
      b.movers.push(x);
      if (!b.style && style) b.style = style;
    };
    const follow = [];
    // the held wiring each held wire is part of (it may go its own way: around another net, say)
    const runOf = new Map();
    runs0.forEach((r, j) => r.wires.forEach(w => runOf.set(w, j)));
    for (const w of fixW) {
      const P = w.pts, n = P.length, net = netOf('w:' + w.id);
      for (let i = 0; i < n; i++) {
        const end = i === 0 || i === n - 1;
        // (what is on its point joins it, but for what came down there on its way: of another net, see landed)
        const t = touches(P[i], w).filter(x => joins(end ? 'end' : 'corner', x.kind) && netOfX(x) === net);
        const mov = t.filter(isMoving);
        if (!mov.length) continue;
        // an end follows when all else on its point moves or is another wire's end (that follows too: a junction on a
        // pin goes along with it); a pin, corner or middle of a wire that stays keeps it there, and so do the middles or
        // corners of moving wires that may go different ways (two held wirings, or one and wires the user moves: it
        // joins them there, and new wire goes from it to each)
        const ways = new Set(mov.filter(x => x.kind === 'mid' || x.kind === 'corner').map(x => (runOf.has(x.w) ? runOf.get(x.w) : -1)));
        if (end && !w.locked && ways.size < 2 && t.every(x => isMoving(x) || (x.kind === 'end' && !x.w.locked))) follow.push({ w, end: i === 0 ? 0 : 1, mover: mov[0], movers: mov });
        else for (const x of mov) addBridge(P[i], net, x, w);
      }
      // moving pins and wire ends inside a segment: a T that stays; but not where an end of this same wire lies too and
      // follows them: the wire stays joined to them through that end, and a new wire from its middle there would be a
      // second way to the same place, which starts where moved wiring of another net may now pass
      const follows = p => follow.some(f => f.w === w && same(endPt(w, f.end), p));
      for (let i = 0; i < n - 1; i++) {
        for (const q of movPins) if (onSegment(q.p, P[i], P[i + 1]) && q.net === net && !follows(q.p)) addBridge(q.p, net, { kind: 'pin', pin: q }, w);
        for (const o of movW) for (const e of ends(o)) if (onSegment(e, P[i], P[i + 1]) && netOf('w:' + o.id) === net && !follows(e)) addBridge(e, net, { kind: 'end', w: o }, w);
      }
    }
    for (const q of fixPins) for (const x of touches(q.p, null)) if (isMoving(x) && netOfX(x) === q.net) addBridge(q.p, q.net, x, x.w || null);

    // what a point of a wire must stay, for what stays attached there to stay connected: an end of the wire ('end':
    // the middle of another wire is there), a point of it ('corner': only other wires' corners are) or on it ('any')
    const reqAt = (p, self) => {
      const t = touches(p, self).filter(x => !isMoving(x));
      if (!t.length || t.some(x => x.kind === 'pin' || x.kind === 'end')) return 'any';
      return t.some(x => x.kind === 'mid') ? 'end' : 'corner';
    };
    // the stretches: from each following end to the first point where something else is attached
    const nodeCache = new Map();
    // the wire's points, with the points where things attach inside segments added; node: something is attached
    // there; req: what the point must stay (see reqAt; null: nothing is attached)
    const augOf = w => {
      if (nodeCache.has(w)) return nodeCache.get(w);
      const P = w.pts, n = P.length, pts = [], node = [], req = [];
      for (let i = 0; i < n; i++) {
        pts.push(P[i].slice());
        const t = i > 0 && i < n - 1 ? touches(P[i], w).filter(x => joins('corner', x.kind)) : [];
        node.push(t.length > 0);
        req.push(i === 0 || i === n - 1 ? reqAt(P[i], w) : !t.length ? null : t.every(x => x.kind === 'corner') ? 'corner' : 'any');
        if (i === n - 1) break;
        const ins = [];
        for (const q of pins) if (onSegment(q.p, P[i], P[i + 1])) ins.push(q.p);
        for (const o of wires) if (o !== w) for (const e of ends(o)) if (onSegment(e, P[i], P[i + 1])) ins.push(e);
        const d = p => Math.abs(p[0] - P[i][0]) + Math.abs(p[1] - P[i][1]);
        ins.sort((a, b) => d(a) - d(b));
        for (const p of ins) if (!same(p, pts[pts.length - 1])) { pts.push(p.slice()); node.push(true); req.push('any'); }
      }
      const r = { pts, node, req };
      nodeCache.set(w, r);
      return r;
    };
    const claimed = new Set(), chains = [];
    for (const f of follow) {
      if (claimed.has(f.w.id + ':' + f.end)) continue;
      claimed.add(f.w.id + ':' + f.end);
      const runs = [];                  // from the moving end: [{ w, from: aug index, to: aug index }]
      const seen = new Set();
      let w = f.w, from = f.end, far = null;
      for (;;) {
        seen.add(w);
        const A = augOf(w), n = A.pts.length;
        const i0 = from === 0 ? 0 : n - 1, step = from === 0 ? 1 : -1;
        let i = i0, node = false;
        do { i += step; if (i > 0 && i < n - 1 && A.node[i]) { node = true; break; } } while (i > 0 && i < n - 1);
        runs.push({ w, from: i0, to: i });
        if (node) { far = { w, i }; break; }
        const X = A.pts[i];
        const nx = joint(X, w, seen);
        if (nx) { w = nx; from = same(nx.pts[0], X) ? 0 : 1; continue; }
        claimed.add(w.id + ':' + (i === 0 ? 0 : 1));
        far = { w, i };
        break;
      }
      // C runs from the point that stays to the moving end
      const cover = [];
      const C = [];
      for (let r = runs.length - 1; r >= 0; r--) {
        const { w: rw, from: a, to: b } = runs[r];
        const A = augOf(rw);
        const c0 = C.length ? C.length - 1 : 0;
        const step = a < b ? -1 : 1;           // walk from `to` back to `from`
        for (let i = b; ; i += step) { if (!(C.length && i === b)) C.push(A.pts[i].slice()); if (i === a) break; }
        cover.push({ w: rw, x: b, side: a === 0 ? 0 : 1, c0, c1: C.length - 1 });
      }
      // the rest of the far wire, beyond the point that stays (for the case of a pin coming back onto it), and the way
      // it goes from there: a new path that leaves that way runs back over it, which is right only when it goes on
      // past its far end (when that is a plain end of a straight piece; the end is then on the new path)
      const A = augOf(far.w), last = runs.find(r => r.w === far.w), n = A.pts.length;
      const rest = last.from === 0 ? A.pts.slice(far.i) : A.pts.slice(0, far.i + 1);
      const out = last.from === 0 ? rest : rest.slice().reverse();
      let back = null;
      if (out.length > 1) {
        const d = axisDir(vsub(out[1], out[0])), E = out[out.length - 1];
        const straight = out.length === 2 && (isH(out[0], E) || isV(out[0], E)) && A.req[last.from === 0 ? n - 1 : 0] === 'any';
        back = { d, l: straight ? Math.abs(E[0] - out[0][0]) + Math.abs(E[1] - out[0][1]) : Infinity };
      }
      const p0 = C[C.length - 1], m = C.length - 1;
      const mover = f.mover;
      // bare: the point that stays is inside its wire, and what was attached there all moves (pins and wire ends only):
      // nothing that stays needs the wire to reach it (see endsShort in followApplyIn)
      const bare = far.i > 0 && far.i < n - 1 && touches(C[0], far.w).every(x => !joins('corner', x.kind) || (isMoving(x) && x.kind !== 'corner'));
      chains.push({
        C, cover, rest, back, net: netOf('w:' + f.w.id), mover, bare,
        // on the middle or a corner of a moving wire: that wire's path as it was (see stretchesOld)
        onW: mover.w && (mover.kind === 'mid' || mover.kind === 'corner') ? mover.w.pts.map(p => p.slice()) : null,
        // the other wires the user moves whose middle or corner is there too, which only this end joins to that wire
        // there (a middle crossing it, or a corner on its middle): with their paths as they were. The end stays where
        // it is only while they all still pass it, or they would come apart (see staysFor and Ts in followApplyIn)
        also: f.movers.filter(x => x.w && x.w !== mover.w && !runOf.has(x.w) && (x.kind === 'mid' || x.kind === 'corner') && !(x.kind === 'corner' && mover.kind === 'corner'))
          .map(x => ({ w: x.w, pts: x.w.pts.map(p => p.slice()) })),
        wires: [...seen], dirP0: m > 0 ? axisDir(vsub(C[m - 1], p0)) : null,
        lead: mover.kind === 'pin' ? { it: mover.pin.it, k: mover.pin.k } : null,
      });
    }
    // wires the steps change, and what they keep where no stretch reaches (for the routing)
    const touched = new Map();
    for (const w of rigid) touched.set(w, { pts: w.pts.map(p => p.slice()), index: doc.items.indexOf(w) });
    for (const ch of chains) for (const w of ch.wires) if (!touched.has(w)) touched.set(w, { pts: w.pts.map(p => p.slice()), index: doc.items.indexOf(w) });
    const keptOf = new Map();
    for (const ch of chains) {
      for (const c of ch.cover) {
        const n = augOf(c.w).pts.length;
        const k = keptOf.has(c.w) ? keptOf.get(c.w) : [0, n - 1];
        if (!k) continue;
        if (c.side === 0) k[0] = Math.max(k[0], c.x); else k[1] = Math.min(k[1], c.x);
        keptOf.set(c.w, k[0] >= k[1] ? null : k);
      }
    }
    const bridgeList = [...bridges.values()];
    for (const b of bridgeList) {
      const x = b.movers.find(m => m.kind === 'pin');
      b.lead = x ? { it: x.pin.it, k: x.pin.k } : null;
    }
    // the held wiring as paths (its wires joined end to end), with the points where other moving things attach to
    // it (split): where it cannot move whole, each part between two of them is routed between where they go
    const rigidSet = new Set(rigid);
    const rig = runs0.map(({ wires: ws, from }) => {
      const own = new Set(ws), path = [], ranges = [], split = new Map(), lead = new Map(), held = new Map();
      const other = x => isMoving(x) && !own.has(x.w);
      const multi = p => bridgeList.some(b => same(b.at, p) && b.movers.some(x => x.w && !own.has(x.w)));
      const mark = (i, t) => {     // t: the moving things there; a corner of another moving wire keeps it a corner
        const k = t.some(x => x.kind === 'corner') ? 'corner' : 'any';
        split.set(i, split.get(i) === 'corner' ? 'corner' : k);
        held.set(i, (held.get(i) || []).concat(t));
        const q = t.find(x => x.kind === 'pin');
        if (q && !lead.has(i)) lead.set(i, { it: q.pin.it, k: q.pin.k });
      };
      ws.forEach((w, k) => {
        const P = from[k] === 0 ? w.pts : w.pts.slice().reverse(), a = path.length ? path.length - 1 : 0;
        P.forEach((p, i) => {
          const endOfChain = (k === 0 && i === 0) || (k === ws.length - 1 && i === P.length - 1);
          if (!(path.length && i === 0)) {
            path.push(p.slice());
            if (endOfChain) mark(path.length - 1, touches(p, w).filter(isMoving));
            else if (i > 0 && i < P.length - 1) {
              const t = touches(p, w).filter(x => other(x) && joins('corner', x.kind));
              if (t.length || multi(p)) mark(path.length - 1, t);
            }
          }
          if (i === P.length - 1) return;
          const ins = [];
          for (const q of movPins) if (onSegment(q.p, p, P[i + 1])) ins.push(q.p);
          for (const o of movW) if (!own.has(o)) for (const e of ends(o)) if (onSegment(e, p, P[i + 1])) ins.push(e);
          for (const b of bridgeList) if (onSegment(b.at, p, P[i + 1]) && b.movers.some(x => x.w && !own.has(x.w))) ins.push(b.at);
          const d = x => Math.abs(x[0] - p[0]) + Math.abs(x[1] - p[1]);
          ins.sort((u, v) => d(u) - d(v));
          for (const x of ins) {
            if (same(x, path[path.length - 1])) continue;
            path.push(x.slice());
            mark(path.length - 1, touches(x, w).filter(other));
          }
        });
        ranges.push([a, path.length - 1]);
      });
      const at = [...split.keys()].sort((u, v) => u - v);
      // free: a joint held by other held wiring only (no pin, no wire the user moves), whose place is the engine's
      const free = at.map(i => { const t = held.get(i) || []; return t.length > 0 && t.every(x => x.w && rigidSet.has(x.w)); });
      // along: at an end of the held wiring, the one wire the user moves whose middle or corner is there (with held
      // wiring only besides): the end may slide along that wire, joined to it anywhere on it (null: none)
      const along = at.map(i => {
        if (i !== 0 && i !== path.length - 1) return null;
        const t = held.get(i) || [], mw = t.filter(x => x.w && !rigidSet.has(x.w));
        return mw.length === 1 && (mw[0].kind === 'mid' || mw[0].kind === 'corner') && t.every(x => x.w) ? mw[0].w : null;
      });
      // keeps: a moving pin there, or a wire the user moves that joins the wiring there (any of it at an end of the
      // wiring; its end or corner inside): the joint stays where that goes; else nothing that moves holds it there
      const keeps = at.map(i => { const end = i === 0 || i === path.length - 1; return (held.get(i) || []).some(x => x.kind === 'pin' || (x.w && !rigidSet.has(x.w) && (end || x.kind === 'end' || x.kind === 'corner'))); });
      return { wires: ws, from, path, ranges, split: at, req: at.map(i => split.get(i)), lead, free, along, keeps, net: netOf('w:' + ws[0].id) };
    });
    const isBody = i => i.t === 'part' || (i.t === 'shape' && pinned(i));
    const plan = {
      doc, moving, netOf, chains, bridges: bridgeList, touched, keptOf, augOf, rigid, rig, cuts,
      movPins: movPins.map(q => ({ p: q.p, net: q.net })),
      cutCand: map ? [] : throughOf(doc, moving, pins.map(q => ({ p: q.p, net: q.net, moving: moving.has(q.it.id) }))),
      movItems: doc.items.filter(i => moving.has(i.id) && i.t !== 'wire'), movW,
      fixPins: fixPins.map(q => ({ p: q.p, net: q.net })).concat(...(ahead || []).filter(pinned).map(it => pinsOf(doc, it).map((p, k) => ({ p, net: netOf('p:' + it.id + ':' + k) })))),
      fixBodies: doc.items.filter(i => !moving.has(i.id) && isBody(i)).concat((ahead || []).filter(isBody)).map(i => bodyOf(doc, i, false)),
      staticWires: fixW.filter(w => !touched.has(w)).map(w => ({ pts: w.pts, net: netOf('w:' + w.id), bb: wbox.get(w), fixed: true, w })),
      added: [], removed: [],
      // the points where the pins of items sized after this step are now (they leave them in their own step)
      laterAt: new Set((ahead || []).filter(pinned).flatMap(it => { const o = byId(doc, it.id); return o ? pinsOf(doc, o).map(p => SE.key(p)) : []; })),
    };
    // with the map known now, which held wiring cannot move whole is decided now (the moving items are not moved yet;
    // the nets they join where they come down count as one, as when it is decided in followApply)
    if (map && rig.length) {
      const ob = obstacles(doc, plan, map, true);
      joinedNets = landingsOf(ob, plan);
      try { plan.decided = { map, routes: rigidRoutes(plan, map, ob) }; } finally { joinedNets = null; }
    }
    return plan;
  }

  // ---- routing new wire
  // The nets that the move being followed joins itself, where it puts a pin (or an end of a wire it moves) on another
  // net (null: none), and the points where it does (.at): new wire counts them as one there (set while followApply
  // runs). Anywhere else they are still two: new wire that touched one of them there would join them itself, and that
  // join would stay when the part is moved off again.
  let joinedNets = null;
  // Are nets a and b two for what touches at point p (no p: anywhere)?
  const otherNet = (a, b, p) => a !== b && !(joinedNets !== null && !!p && joinedNets.has(a) && joinedNets.get(a) === joinedNets.get(b) && joinedNets.at.has(SE.key(p)));
  // Are nets a and b two but joined by the move (somewhere)? Then only what joins them by the net rule (an end on the
  // other, a corner on a corner) joins them anew: a corner on the other's middle, or a run whose ends are such, does not.
  const joinedBy = (a, b) => a !== b && joinedNets !== null && joinedNets.has(a) && joinedNets.get(a) === joinedNets.get(b);
  function bboxOf(P) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of P) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return [x0, y0, x1, y1];
  }
  const bbHit = (a, b, e) => a[0] <= b[2] + e && b[0] <= a[2] + e && a[1] <= b[3] + e && b[1] <= a[3] + e;
  // What does not move during a gesture (fixed pins, bodies, wires), in buckets of a grid: the ones near a path are
  // found without looking at all (in the order of the list).
  const CELL = 8;
  const cellOf = v => Math.floor(v / CELL);
  function bucketsOf(list, boxOf) {
    const boxes = list.map(boxOf);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of boxes) {
      if (!(Math.abs(b[0]) + Math.abs(b[1]) + Math.abs(b[2]) + Math.abs(b[3]) < 1e9)) continue;
      x0 = Math.min(x0, cellOf(b[0])); y0 = Math.min(y0, cellOf(b[1])); x1 = Math.max(x1, cellOf(b[2])); y1 = Math.max(y1, cellOf(b[3]));
    }
    const B = { list, mark: new Uint32Array(list.length), stamp: 0, x0, y0, nx: Math.max(0, x1 - x0 + 1), ny: Math.max(0, y1 - y0 + 1), always: [] };
    B.cells = new Array(B.nx * B.ny);
    boxes.forEach((b, i) => {
      if (!(Math.abs(b[0]) + Math.abs(b[1]) + Math.abs(b[2]) + Math.abs(b[3]) < 1e9)) { B.always.push(i); return; }      // looked at always
      for (let x = cellOf(b[0]); x <= cellOf(b[2]); x++) for (let y = cellOf(b[1]); y <= cellOf(b[3]); y++) {
        const k = (x - x0) * B.ny + (y - y0);
        if (B.cells[k]) B.cells[k].push(i); else B.cells[k] = [i];
      }
    });
    return B;
  }
  // Puts the items of buckets B whose cells meet box bb grown by e (and some more near it) in out, once (B.stamp).
  function collect(B, bb, e, out) {
    const x0 = Math.max(B.x0, cellOf(bb[0] - e - 1e-3)), x1 = Math.min(B.x0 + B.nx - 1, cellOf(bb[2] + e + 1e-3));
    const y0 = Math.max(B.y0, cellOf(bb[1] - e - 1e-3)), y1 = Math.min(B.y0 + B.ny - 1, cellOf(bb[3] + e + 1e-3));
    const cells = B.cells, mark = B.mark, stamp = B.stamp;
    for (let x = x0; x <= x1; x++) {
      const row = (x - B.x0) * B.ny - B.y0;
      for (let y = y0; y <= y1; y++) {
        const c = cells[row + y];
        if (c) for (let j = 0; j < c.length; j++) { const i = c[j]; if (mark[i] !== stamp) { mark[i] = stamp; out.push(i); } }
      }
    }
    for (const i of B.always) if (mark[i] !== stamp) { mark[i] = stamp; out.push(i); }
  }
  const stampOf = B => { if (++B.stamp >= 4294967295) { B.mark.fill(0); B.stamp = 1; } };
  // a few numbers in order (as sort((a, b) => a - b) puts them)
  function sortNums(a) {
    for (let i = 1; i < a.length; i++) { const x = a[i]; let j = i - 1; while (j >= 0 && a[j] > x) { a[j + 1] = a[j]; j--; } a[j + 1] = x; }
    return a;
  }
  const listed = (B, out) => {
    if (out.length > 1) { if (out.length < 64) sortNums(out); else out.sort((a, b) => a - b); }
    for (let j = 0; j < out.length; j++) out[j] = B.list[out[j]];
    return out;
  };
  // The items of buckets B near box bb grown by e, in the order of the list.
  function inBuckets(B, bb, e) {
    if (!B.list.length) return [];
    stampOf(B);
    const out = [];
    collect(B, bb, e, out);
    return listed(B, out);
  }
  // The items of buckets B near one of the boxes grown by e.
  function inBucketsAny(B, boxes, e) {
    if (!B.list.length) return [];
    stampOf(B);
    const out = [];
    for (const bb of boxes) collect(B, bb, e, out);
    return listed(B, out);
  }
  // The obstacles of kind k ('pins', 'bodies', 'wires') that may come within e of box bb: those that do not move (from
  // the buckets: ob.base), those that stay while the stretches are routed (ob.mid, if any), then the rest (ob[k]).
  function near(ob, k, bb, e) {
    if (!ob.base) return ob[k];
    const out = inBuckets(ob.base[k], bb, e);
    if (ob.mid) for (const o of inBuckets(ob.mid[k], bb, e)) out.push(o);
    for (const o of ob[k]) out.push(o);
    return out;
  }
  // The boxes of segments [[a, b], ...].
  const segBoxes = segs => segs.map(([a, b]) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
  // The same, near one of the boxes (of the segments of a path).
  function nearSegs(ob, k, boxes, e) {
    if (!ob.base) return ob[k];
    const out = inBucketsAny(ob.base[k], boxes, e);
    if (ob.mid) for (const o of inBucketsAny(ob.mid[k], boxes, e)) out.push(o);
    for (const o of ob[k]) out.push(o);
    return out;
  }
  // Do two lists of wire pieces have the same points?
  const samePieces = (a, b) => a === b || (a.length === b.length && a.every((o, i) => o.pts.length === b[i].pts.length && o.pts.every((p, j) => p[0] === b[i].pts[j][0] && p[1] === b[i].pts[j][1])));
  const crossZ = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  function onClosed(p, a, b) {
    const L = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    if (Math.abs(crossZ(a, b, p)) > 1e-7 * (1 + L)) return false;
    return p[0] >= Math.min(a[0], b[0]) - 1e-7 && p[0] <= Math.max(a[0], b[0]) + 1e-7 && p[1] >= Math.min(a[1], b[1]) - 1e-7 && p[1] <= Math.max(a[1], b[1]) + 1e-7;
  }
  // Two segments: null, { len } (lying on each other) or { x } (one point in common).
  function meet(a, b, c, d) {
    const r0 = b[0] - a[0], r1 = b[1] - a[1], s0 = d[0] - c[0], s1 = d[1] - c[1];
    const den = r0 * s1 - r1 * s0;
    if (Math.abs(den) < 1e-12) {
      if (Math.abs(crossZ(a, b, c)) > 1e-9 * (1 + Math.abs(r0) + Math.abs(r1))) return null;
      const ax = Math.abs(r0) >= Math.abs(r1) ? 0 : 1;
      const lo = Math.max(Math.min(a[ax], b[ax]), Math.min(c[ax], d[ax])), hi = Math.min(Math.max(a[ax], b[ax]), Math.max(c[ax], d[ax]));
      if (hi < lo - 1e-9) return null;
      if (hi - lo > 1e-9) return { len: (hi - lo) * Math.hypot(r0, r1) / (Math.abs(ax === 0 ? r0 : r1) || 1) };
      if (Math.abs(a[ax] - lo) < 1e-9) return { x: a };
      if (Math.abs(b[ax] - lo) < 1e-9) return { x: b };
      if (Math.abs(c[ax] - lo) < 1e-9) return { x: c };
      if (Math.abs(d[ax] - lo) < 1e-9) return { x: d };
      return null;
    }
    const q0 = c[0] - a[0], q1 = c[1] - a[1];
    const t = (q0 * s1 - q1 * s0) / den, u = (q0 * r1 - q1 * r0) / den;
    if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
    const x0 = a[0] + t * r0, x1 = a[1] + t * r1;
    const at = p => Math.abs(p[0] - x0) < 1e-6 && Math.abs(p[1] - x1) < 1e-6;
    if (at(a)) return { x: a };
    if (at(b)) return { x: b };
    if (at(c)) return { x: c };
    if (at(d)) return { x: d };
    return { x: [x0, x1] };
  }
  // Length of segment ab inside the open box (shrunk by e).
  function clipLen(a, b, box, e) {
    const x0 = box[0] + e, y0 = box[1] + e, x1 = box[2] - e, y1 = box[3] - e;
    if (x1 <= x0 || y1 <= y0) return 0;
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    // the four sides in turn (Liang-Barsky): p, q
    for (let k = 0; k < 4; k++) {
      const p = k === 0 ? -dx : k === 1 ? dx : k === 2 ? -dy : dy;
      const q = k === 0 ? a[0] - x0 : k === 1 ? x1 - a[0] : k === 2 ? a[1] - y0 : y1 - a[1];
      if (Math.abs(p) < 1e-12) { if (!(q > 0)) return 0; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return 0; if (r > t0) t0 = r; } else { if (r < t0) return 0; if (r < t1) t1 = r; }
    }
    return t1 > t0 ? (t1 - t0) * Math.hypot(dx, dy) : 0;
  }
  // What a drawing (a symbol's or a Graphic's markup, in mm) draws, in grid units: its straight lines and all its
  // lines (curves and circles as short straight pieces): { straight: [[a, b], ...], all: [...] } (null when it cannot
  // be read).
  const LINES = new Map();
  function drawnLines(markup) {
    if (LINES.has(markup)) return LINES.get(markup);
    const L = SE.symlib;
    let out = { straight: [], all: [] };
    if (!L || !L.parsePath) out = null;
    else try {
      const stack = [[1, 0, 0, 1, 0, 0]], re = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
      const nums = s => (String(s || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(Number);
      const ring = (cx, cy, rx, ry) => { const P = []; for (let i = 0; i <= 32; i++) { const t = i * Math.PI / 16; P.push([[cx + rx * Math.cos(t), cy + ry * Math.sin(t)], 'C']); } P[0][1] = null; return P; };
      for (let m; (m = re.exec(markup));) {
        if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
        const tag = m[2].replace(/^.*:/, ''), A = {};
        m[3].replace(/([^\s=]+)\s*=\s*"([^"]*)"/g, (x, k, v) => { A[k] = v; return x; });
        const M = L.mul(stack[stack.length - 1], L.parseTransform(A.transform));
        if (!m[4]) stack.push(M);
        const polys = [];          // [[point, how it is drawn from the one before: 'L' straight, 'C' curved], ...]
        if (tag === 'path') for (const s of L.parsePath(A.d)) polys.push(s.pts.map((p, i) => [p, i > 0 ? s.kinds[i - 1] : null]));
        else if (tag === 'line') polys.push([[[+A.x1 || 0, +A.y1 || 0], null], [[+A.x2 || 0, +A.y2 || 0], 'L']]);
        else if (tag === 'polyline' || tag === 'polygon') {
          const v = nums(A.points), P = [];
          for (let i = 0; i + 1 < v.length; i += 2) P.push([[v[i], v[i + 1]], P.length ? 'L' : null]);
          if (tag === 'polygon' && P.length > 2) P.push([P[0][0], 'L']);
          polys.push(P);
        } else if (tag === 'rect') {
          const x = +A.x || 0, y = +A.y || 0, w = +A.width || 0, h = +A.height || 0;
          polys.push([[[x, y], null], [[x + w, y], 'L'], [[x + w, y + h], 'L'], [[x, y + h], 'L'], [[x, y], 'L']]);
        } else if (tag === 'circle') polys.push(ring(+A.cx || 0, +A.cy || 0, +A.r || 0, +A.r || 0));
        else if (tag === 'ellipse') polys.push(ring(+A.cx || 0, +A.cy || 0, +A.rx || 0, +A.ry || 0));
        for (const P of polys) for (let i = 1; i < P.length; i++) {
          if (!P[i][1]) continue;
          const p = L.ap(M, P[i - 1][0]), q = L.ap(M, P[i][0]), seg = [[p[0] / SE.G, p[1] / SE.G], [q[0] / SE.G, q[1] / SE.G]];
          out.all.push(seg);
          if (P[i][1] === 'L') out.straight.push(seg);
        }
      }
    } catch (e) { out = null; }
    LINES.set(markup, out);
    return out;
  }
  // The leads a drawing draws: from each pin (grid units from the item's origin) the straight line it draws from there
  // into its box, as far as where the rest of the drawing meets it, [{ d (the way in), len }, or null] (null for all
  // when the drawing cannot be read).
  function leadsOfDrawing(markup, pins, box) {
    const g = drawnLines(markup || '');
    if (!g) return null;
    const tol = 0.1, cx = box ? (box[0] + box[2]) / 2 : 0, cy = box ? (box[1] + box[3]) / 2 : 0;
    const near = (a, b) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;
    return pins.map(p => {
      let best = null;
      for (const [a0, b0] of g.straight) for (const [a, b] of [[a0, b0], [b0, a0]]) {
        if (!near(a, p)) continue;
        const d = axisDir(vsub(b, a)), ax = d ? (d[0] ? 0 : 1) : 0;
        if (!d || Math.abs(b[1 - ax] - a[1 - ax]) > tol || (cx - p[0]) * d[0] + (cy - p[1]) * d[1] <= 1e-9) continue;
        // on along the same line, through the lines that go on from its end
        let len = Math.abs(b[ax] - p[ax]);
        for (let grew = true; grew;) {
          grew = false;
          const e = [p[0] + d[0] * len, p[1] + d[1] * len];
          for (const [c0, c1] of g.straight) for (const [c, q] of [[c0, c1], [c1, c0]]) {
            if (!near(c, e) || Math.abs(q[1 - ax] - p[1 - ax]) > tol) continue;
            const l2 = (q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1];
            if (l2 > len + 1e-6) { len = l2; grew = true; }
          }
        }
        // where another part of the drawing crosses or touches it, the lead ends
        for (const [c, q] of g.all) {
          const u = c[1 - ax] - p[1 - ax], v = q[1 - ax] - p[1 - ax];
          if (Math.abs(u) < tol && Math.abs(v) < tol) continue;          // on the line: the line itself
          if (u * v > 0 && Math.abs(u) >= tol && Math.abs(v) >= tol) continue;
          const t = Math.abs(u - v) < 1e-12 ? 0 : u / (u - v), x = c[ax] + (q[ax] - c[ax]) * Math.min(1, Math.max(0, t));
          const at = (x - p[ax]) * d[ax];
          if (at > tol && at < len) len = at;
        }
        if (!best || len > best.len) best = { d, len };
      }
      return best;
    });
  }
  const LEADS = new Map();
  // An item's body for the routing: its box, its pins and the leads its drawing draws, where they are now.
  function bodyOf(doc, it, moved) {
    const pins = pinned(it) ? pinsOf(doc, it) : [];
    const src = it.t === 'part' ? doc.symbols[it.sym] : it;
    let leads = null;
    if (src && src.markup != null) {
      const local = (it.t === 'part' ? src.pins : it.pins) || [], box = it.t === 'part' ? src.box : it.box;
      const key = src.markup + '|' + JSON.stringify(local) + '|' + JSON.stringify(box || null);
      if (!LEADS.has(key)) LEADS.set(key, leadsOfDrawing(src.markup, local, box));
      const ls = LEADS.get(key), k = it.s || 1;
      if (ls) {
        leads = [];
        ls.forEach((L, i) => { if (L && pins[i]) { const d = SE.xform(L.d, it.r || 0, it.m); leads.push({ p: pins[i], d: [d[0] + 0, d[1] + 0], len: L.len * k }); } });
      }
    }
    return { b: bounds(doc, it), moved, pins, leads };
  }
  // The way the wire on each of an item's pins leaves it, a step [dx, dy] out of it: back along the lead its drawing
  // draws to the pin, else from the middle of its box to the pin; null for a pin in the middle of its box.
  function pinOut(doc, it) {
    const B = bodyOf(doc, it);
    return B.pins.map(p => {
      const L = B.leads && B.leads.find(l => same(l.p, p));
      return L ? [-L.d[0] || 0, -L.d[1] || 0] : leadDir(doc, it, p);
    });
  }
  // Does segment ab lie on a lead of body B: on the straight line its drawing draws from one of its pins inwards, as
  // far as the middle of its box (the line from the pin to the middle, when the drawing is not known)? A pin in the
  // middle of its box, a terminal's, takes the segments that end on it.
  function alongLead(a, b, B) {
    const cx = (B.b[0] + B.b[2]) / 2, cy = (B.b[1] + B.b[3]) / 2;
    for (const P of B.pins || []) if (Math.abs(P[0] - cx) < 1e-6 && Math.abs(P[1] - cy) < 1e-6 && (same(a, P) || same(b, P))) return true;
    if (B.leads) {
      for (const L of B.leads) {
        const lim = Math.min(L.len, (cx - L.p[0]) * L.d[0] + (cy - L.p[1]) * L.d[1]);
        if (lim <= 1e-9) continue;
        const u0 = a[0] - L.p[0], u1 = a[1] - L.p[1], v0 = b[0] - L.p[0], v1 = b[1] - L.p[1];
        if (Math.abs(u0 * L.d[1] - u1 * L.d[0]) > 1e-9 || Math.abs(v0 * L.d[1] - v1 * L.d[0]) > 1e-9) continue;
        if (u0 * L.d[0] + u1 * L.d[1] <= lim + 1e-6 && v0 * L.d[0] + v1 * L.d[1] <= lim + 1e-6) return true;
      }
      return false;
    }
    for (const P of B.pins || []) {
      const dx = P[0] - cx, dy = P[1] - cy;
      if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) continue;
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (Math.abs(a[1] - P[1]) < 1e-9 && Math.abs(b[1] - P[1]) < 1e-9 && (a[0] - cx) * dx >= -1e-9 && (b[0] - cx) * dx >= -1e-9) return true;
      } else if (Math.abs(a[0] - P[0]) < 1e-9 && Math.abs(b[0] - P[0]) < 1e-9 && (a[1] - cy) * dy >= -1e-9 && (b[1] - cy) * dy >= -1e-9) return true;
    }
    return false;
  }
  // Length of the axis-parallel segment ab that runs along an edge of the box, leaving out one grid step on each side
  // of the pins on that edge (a wire leaving a pin sideways runs there).
  function edgeRun(a, b, box, pins) {
    let ax, line, e0, e1;
    if (isH(a, b) && (Math.abs(a[1] - box[1]) < 1e-9 || Math.abs(a[1] - box[3]) < 1e-9)) { ax = 0; line = a[1]; e0 = box[0]; e1 = box[2]; }
    else if (isV(a, b) && (Math.abs(a[0] - box[0]) < 1e-9 || Math.abs(a[0] - box[2]) < 1e-9)) { ax = 1; line = a[0]; e0 = box[1]; e1 = box[3]; }
    else return 0;
    const lo = Math.max(Math.min(a[ax], b[ax]), e0), hi = Math.min(Math.max(a[ax], b[ax]), e1);
    if (hi - lo <= 1e-9) return 0;
    let onIt = false;
    if (pins) for (let i = 0; i < pins.length && !onIt; i++) if (!(Math.abs(pins[i][1 - ax] - line) > 1e-9)) onIt = true;
    if (!onIt) return 0 + Math.max(0, hi - lo);
    let ivs = [[lo, hi]];
    for (const p of pins || []) {
      if (Math.abs(p[1 - ax] - line) > 1e-9) continue;
      const c0 = p[ax] - 1, c1 = p[ax] + 1, next = [];
      for (const [l, h] of ivs) { if (c1 <= l || c0 >= h) { next.push([l, h]); continue; } if (c0 > l) next.push([l, c0]); if (c1 < h) next.push([c1, h]); }
      ivs = next;
    }
    return ivs.reduce((s, [l, h]) => s + Math.max(0, h - l), 0);
  }
  // What segment ab adds to a path's cost for body B (as pathCost adds it; 0: nothing).
  function bodyTerm(a, b, B) {
    const l = clipLen(a, b, B.b, 0.05);
    if (l > 1e-6) return alongLead(a, b, B) ? 2 + 0.5 * l : B.moved ? 40 + 4 * l : 15 + 2 * l;
    const e = edgeRun(a, b, B.b, B.pins);
    return e > 1e-6 ? 1 + 0.5 * e : 0;
  }
  const inBody = (p, B) => p[0] > B.b[0] + 0.05 && p[0] < B.b[2] - 0.05 && p[1] > B.b[1] + 0.05 && p[1] < B.b[3] - 0.05;
  const onLine = (P, p) => P.some(q => same(q, p)) || P.some((q, i) => i < P.length - 1 && onClosed(p, q, P[i + 1]));
  const isCornerOf = (P, x) => { for (let i = 1; i < P.length - 1; i++) if (same(P[i], x)) return true; return false; };
  // The ends of the run where segments a-b and c-d lie along one another (where the two wires join, if they do).
  const runEnds = (a, b, c, d) => [a, b, c, d].filter(p => onClosed(p, a, b) && onClosed(p, c, d));
  // What wire o adds to the cost of path R of net `net` (segs: its segments, bb: its box): add(x, tag) for each touch.
  function wireTerms(R, segs, bb, net, o, add) {
    if (!bbHit(bb, o.bb, 1e-6)) return;
    const A = R[0], T = R[R.length - 1], P = o.pts, seen = [];
    for (let j = 0; j < P.length - 1; j++) {
      const c = P[j], d = P[j + 1];
      if (same(c, d)) continue;
      for (const [a, b] of segs) {
        const m = meet(a, b, c, d);
        if (!m) continue;
        if (m.len) { const jb = joinedBy(o.net, net), other = runEnds(a, b, c, d).some(p => (!jb || same(p, A) || same(p, T) || same(p, P[0]) || same(p, P[P.length - 1]) || (isCornerOf(R, p) && isCornerOf(P, p))) && otherNet(o.net, net, p)); add(other ? 1000 : 3 * m.len, other ? 'SHORT along' : 'along own'); continue; }
        const X = m.x;
        if (seen.length) { const fx = SE.f(X[0]), fy = SE.f(X[1]); if (seen.some(x => SE.f(x[0]) === fx && SE.f(x[1]) === fy)) continue; }
        seen.push(X);
        if (same(X, A) || same(X, T)) continue;
        const oEnd = same(X, P[0]) || same(X, P[P.length - 1]), oCorner = !oEnd && isCornerOf(P, X), rCorner = isCornerOf(R, X), other = (oEnd || (oCorner && rCorner) || !joinedBy(o.net, net)) && otherNet(o.net, net, X);
        if (oEnd || (oCorner && rCorner)) add(other ? 1000 : 2, other ? 'SHORT end' : 'own end');
        else if (oCorner || rCorner) add(other ? 1000 : 3, other ? 'SHORT corner' : 'own corner');
        else add(1.5, 'crossing');
      }
    }
  }
  // The last of pathCost's terms: the direction path R enters T, the corners of the old path C it gives up.
  function postTerms(R, info, add) {
    if (info && info.allowT && info.allowT.length) {
      const dv = axisDir(vsub(R[R.length - 2], R[R.length - 1]));
      if (!dv || !info.allowT.some(d => d[0] === dv[0] && d[1] === dv[1])) add(1.5, 'side at T');
    }
    if (info && info.C) for (let i = 1; i < info.C.length - 1; i++) if (!onLine(R, info.C[i])) add(0.3, 'old corner');
  }
  // What a path of net `net` costs among the obstacles: 1000 for each touch of another net (a short), then bodies
  // crossed or turned in (the moved items' most), pins and wires passed, folds onto wires of its own net, crossings,
  // bends, length, the direction it leaves the moving end, and corners of the old path given up. info.bound: no more
  // is looked at once the cost is past it (it is then more than that, not all of it); info.pre: without postTerms.
  const MID_TERMS = [], MID_ENDS = [];      // pathCost's (it is not called from within itself)
  function pathCost(R, net, ob, info) {
    let segs = info && info.segs;
    if (!segs) { segs = []; for (let i = 0; i < R.length - 1; i++) if (!same(R[i], R[i + 1])) segs.push([R[i], R[i + 1]]); }
    if (!segs.length) return 0;
    const boxes = ob.base ? (info && info.boxes) || segBoxes(segs) : null;
    const A = R[0], T = R[R.length - 1], bb = (info && info.bb) || bboxOf(R), why = info && info.why;
    const bound = info && info.bound != null ? info.bound : Infinity;
    let cost = 0;
    const add = (x, tag) => { cost += x; if (why) why.push(`${tag} ${+x.toFixed(2)}`); };
    add(segs.length - 1, 'bends');
    let len = 0;
    for (const [a, b] of segs) len += Math.hypot(b[0] - a[0], b[1] - a[1]);
    add(0.05 * len, 'length');
    if (cost > bound) return cost;
    // the bodies that stay while the stretches are routed (ob.mid: the moved ones, few) first: what each adds, in
    // order (kept to be added in turn below); past the bound with them already: no more
    let midTerms = null, midEnds = null;
    if (ob.mid && !why && !ob.bodies.length) {
      let lb = cost;
      midTerms = MID_TERMS; midEnds = MID_ENDS; midTerms.length = 0; midEnds.length = 0;
      const L = ob.mid.bodies.list;
      for (let j = 0; j < L.length; j++) {
        const B = L[j];
        if (!bbHit(bb, B.b, 0)) continue;
        for (let i = 0; i < segs.length; i++) { const x = bodyTerm(segs[i][0], segs[i][1], B); if (x) { midTerms.push(x); lb += x; } }
        for (let i = 1; i < R.length - 1; i++) if (inBody(R[i], B)) { const x = B.moved ? 40 : 15; midTerms.push(x); lb += x; }
        midEnds.push(midTerms.length);
        if (lb > bound) return lb;
      }
    }
    for (const B of midTerms ? inBucketsAny(ob.base.bodies, boxes, 0) : nearSegs(ob, 'bodies', boxes, 0)) {
      if (!bbHit(bb, B.b, 0)) continue;
      for (const [a, b] of segs) {
        const l = clipLen(a, b, B.b, 0.05);
        if (l > 1e-6) {
          if (alongLead(a, b, B)) add(2 + 0.5 * l, 'on a lead');       // hidden under the lead the symbol draws
          else add(B.moved ? 40 + 4 * l : 15 + 2 * l, B.moved ? 'moved body' : 'body');
          continue;
        }
        const e = edgeRun(a, b, B.b, B.pins);        // along the edge of a body: on its drawing, maybe
        if (e > 1e-6) add(1 + 0.5 * e, 'body edge');
      }
      // a turn inside a body leaves a lead sideways through it: as bad as crossing it
      for (let i = 1; i < R.length - 1; i++) {
        const p = R[i];
        if (p[0] > B.b[0] + 0.05 && p[0] < B.b[2] - 0.05 && p[1] > B.b[1] + 0.05 && p[1] < B.b[3] - 0.05) add(B.moved ? 40 : 15, B.moved ? 'turn in moved body' : 'turn in body');
      }
      if (cost > bound) return cost;
    }
    if (midTerms) for (let j = 0, i = 0; j < midEnds.length; j++) { for (; i < midEnds[j]; i++) add(midTerms[i]); if (cost > bound) return cost; }
    for (const q of nearSegs(ob, 'pins', boxes, 1e-6)) {
      if (q.p[0] < bb[0] - 1e-6 || q.p[0] > bb[2] + 1e-6 || q.p[1] < bb[1] - 1e-6 || q.p[1] > bb[3] + 1e-6) continue;
      if (same(q.p, A) || same(q.p, T) || (q.stay && !otherNet(q.net, net, q.p))) continue;
      if (segs.some(([a, b]) => onClosed(q.p, a, b))) { const x = otherNet(q.net, net, q.p); add(x ? 1000 : 6, x ? 'SHORT pin' : 'own pin'); if (cost > bound) return cost; }
    }
    for (const o of nearSegs(ob, 'wires', boxes, 1e-6)) {
      wireTerms(R, segs, bb, net, o, add);
      if (cost > bound) return cost;
    }
    if (!(info && info.pre)) postTerms(R, info, add);
    return cost;
  }
  // Does path R (of net `net`) touch a pin or wire of another net anywhere but at its ends (a short, for pathCost)?
  function touchesOther(R, net, ob) {
    const segs = [];
    for (let i = 0; i < R.length - 1; i++) if (!same(R[i], R[i + 1])) segs.push([R[i], R[i + 1]]);
    if (!segs.length) return false;
    const A = R[0], T = R[R.length - 1], bb = bboxOf(R);
    const isCorner = (P, x) => { for (let i = 1; i < P.length - 1; i++) if (same(P[i], x)) return true; return false; };
    for (const q of near(ob, 'pins', bb, 1e-6)) {
      if (!otherNet(q.net, net, q.p) || q.p[0] < bb[0] - 1e-6 || q.p[0] > bb[2] + 1e-6 || q.p[1] < bb[1] - 1e-6 || q.p[1] > bb[3] + 1e-6) continue;
      if (same(q.p, A) || same(q.p, T)) continue;
      if (segs.some(([a, b]) => onClosed(q.p, a, b))) return true;
    }
    for (const o of near(ob, 'wires', bb, 1e-6)) {
      if (!otherNet(o.net, net) || !bbHit(bb, o.bb, 1e-6)) continue;
      const P = o.pts;
      for (let j = 0; j < P.length - 1; j++) {
        if (same(P[j], P[j + 1])) continue;
        for (const [a, b] of segs) {
          const m = meet(a, b, P[j], P[j + 1]);
          if (!m) continue;
          if (m.len) { const jb = joinedBy(o.net, net); if (runEnds(a, b, P[j], P[j + 1]).some(p => (!jb || same(p, A) || same(p, T) || same(p, P[0]) || same(p, P[P.length - 1]) || (isCorner(R, p) && isCorner(P, p))) && otherNet(o.net, net, p))) return true; continue; }
          const X = m.x;
          if (same(X, A) || same(X, T)) continue;
          const xEnd = same(X, P[0]) || same(X, P[P.length - 1]);
          if ((xEnd || isCorner(P, X) || isCorner(R, X)) && (xEnd || (isCorner(P, X) && isCorner(R, X)) || !joinedBy(o.net, net)) && otherNet(o.net, net, X)) return true;
        }
      }
    }
    return false;
  }
  // Is point p free for the end of a new wire of net `net`: no pin or wire of another net on it? joined (optional):
  // what is of a net the move joins with this one (somewhere) does not count.
  function freeAt(p, net, ob, joined) {
    const other = n => otherNet(n, net, p) && !(joined && joinedBy(n, net));
    const bb = [p[0], p[1], p[0], p[1]];
    for (const q of near(ob, 'pins', bb, 1e-6)) if (other(q.net) && same(q.p, p)) return false;
    for (const o of near(ob, 'wires', bb, 1e-6)) {
      if (!other(o.net) || p[0] < o.bb[0] - 1e-6 || p[0] > o.bb[2] + 1e-6 || p[1] < o.bb[1] - 1e-6 || p[1] > o.bb[3] + 1e-6) continue;
      if (onLine(o.pts, p)) return false;
    }
    return true;
  }
  // Where on path W (a moved wire) a new wire of net `net` ends: m0 (where the point it was on went) when that is
  // free, else the free point of W on the grid nearest to it (m0 when there is none). also (optional): the paths of
  // other moved wires the end joins to W there, which it must stay on too, or they come apart: the free point on them
  // all nearest to m0; where none is free, the nearest one where what is of another net is of a net the move joins
  // with this one anyway (the end joins no nets there that are not one already); else as without them.
  function attachPoint(W, m0, net, ob, also) {
    const cand = [];
    if (onLine(W, m0)) cand.push(m0);
    for (let i = 0; i < W.length; i++) {
      cand.push(W[i]);
      if (i === W.length - 1) break;
      const a = W[i], b = W[i + 1];
      if (isH(a, b) && Math.abs(a[1] - Math.round(a[1])) < 1e-9) {
        for (let x = Math.ceil(Math.min(a[0], b[0]) + 1e-9); x < Math.max(a[0], b[0]) - 1e-9; x++) cand.push([x, a[1]]);
      } else if (isV(a, b) && Math.abs(a[0] - Math.round(a[0])) < 1e-9) {
        for (let y = Math.ceil(Math.min(a[1], b[1]) + 1e-9); y < Math.max(a[1], b[1]) - 1e-9; y++) cand.push([a[0], y]);
      }
    }
    const dist = p => Math.abs(p[0] - m0[0]) + Math.abs(p[1] - m0[1]);
    cand.sort((p, q) => dist(p) - dist(q));
    if (also && also.length) {
      const onAll = p => also.every(P => onLine(P, p));
      for (const joined of [false, true]) for (const p of cand) if (onAll(p) && freeAt(p, net, ob, joined)) return p.slice();
    }
    for (const p of cand) if (freeAt(p, net, ob)) return p.slice();
    return m0;
  }
  // Does the path C[0..d] + tail go back over itself somewhere from C[d - 1] on? back: the way { d, l } from C[0]
  // along what stays of its wire, and how far a path that leaves that way must go (not as far: it goes back over it);
  // back.t: the way the wiring goes on from the path's end (a part of held wiring): a path that comes in along it
  // goes back over it there.
  function turnsBack(C, d, tail, back) {
    // the points C[d - 1], C[d], then tail, without repeats (as dedupe): does one step go back along the one before?
    const k0 = d > 0 ? 2 : 1, n = k0 + tail.length;
    let kept = 0, lx = 0, ly = 0, prev = 0, fx = 0, fy = 0, sx = 0, sy = 0;
    for (let i = 0; i < n; i++) {
      const p = i < k0 ? C[d - k0 + 1 + i] : tail[i - k0];
      if (kept && Math.abs(lx - p[0]) < 1e-6 && Math.abs(ly - p[1]) < 1e-6) continue;
      if (kept) {
        const dx = p[0] - lx, dy = p[1] - ly;
        // axisDir as a number: 1 +x, 2 -x, 3 +y, 4 -y (0: none); a step back: 1 and 2, or 3 and 4
        const code = Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9 ? 0 : Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : dx < 0 ? 2 : 0) : (dy > 0 ? 3 : dy < 0 ? 4 : 0);
        if (kept >= 2 && prev && code && prev !== code && (prev + 1 >> 1) === (code + 1 >> 1)) return true;
        prev = code;
        if (kept === 1) { sx = p[0]; sy = p[1]; }
      } else { fx = p[0]; fy = p[1]; }
      lx = p[0]; ly = p[1]; kept++;
    }
    if (d === 0 && back && back.d && kept > 1) {
      const v = [sx - fx, sy - fy], u = axisDir(v);
      if (u && u[0] === back.d[0] && u[1] === back.d[1] && Math.abs(v[0]) + Math.abs(v[1]) < back.l - 1e-9) return true;
    }
    // the old path may go back on itself before C[d] (where two of its wires met, one back along the other): kept past
    // there, the path (as simplify leaves it) goes straight from C[0] to the last point of its first line, and that
    // may be the way back where the old path did not leave so
    if (d > 1 && back && back.d) {
      const x0 = C[0][0], y0 = C[0][1];
      let ax = -1, ex = x0, ey = y0, u0 = null;          // ax: the first line runs along x (0) or y (1); e: its last point
      for (let i = 1; i <= d + tail.length; i++) {
        const p = i <= d ? C[i] : tail[i - d - 1];
        if (Math.abs(p[0] - ex) < 1e-6 && Math.abs(p[1] - ey) < 1e-6) continue;
        if (ax < 0) {
          ax = Math.abs(p[1] - y0) < 1e-9 ? 0 : Math.abs(p[0] - x0) < 1e-9 ? 1 : 2;
          if (ax === 2) break;
          u0 = axisDir([p[0] - x0, p[1] - y0]);
        } else if (ax === 0 ? Math.abs(p[1] - y0) >= 1e-9 : Math.abs(p[0] - x0) >= 1e-9) break;
        ex = p[0]; ey = p[1];
      }
      const v = [ex - x0, ey - y0], u = ax < 2 ? axisDir(v) : null;
      if (u && u[0] === back.d[0] && u[1] === back.d[1] && !(u0[0] === u[0] && u0[1] === u[1]) && Math.abs(v[0]) + Math.abs(v[1]) < back.l - 1e-9) return true;
    }
    if (back && back.t && prev === (back.t[0] > 0 ? 2 : back.t[0] < 0 ? 1 : back.t[1] > 0 ? 4 : 3)) return true;
    return false;
  }
  // When every path the candidates give touches another net: a path from A to T on the grid of whole steps (of half
  // steps, step 0.5) and of the lines through what is near (for points between them) within margin of their box, that
  // touches no pin or wire of another net (it may cross a wire straight, as that does not join it): no point on a pin,
  // on an end or corner of such a wire, no run along one and no turn on one. The fewest bends, then the shortest, out
  // of bodies where it can (as pathCost weighs them). null: there is none within the margin. back (optional, see
  // turnsBack): it does not leave A the way back.d, nor come into T against back.t.
  const MAZE_CELLS = 400000;                 // a window bigger than this is not searched (memory, and time on each step of a drag)
  function mazeRoute(A, T, net, ob, margin, step, back) {
    const bb0 = bboxOf([A, T]);
    const win = [Math.floor(bb0[0]) - margin, Math.floor(bb0[1]) - margin, Math.ceil(bb0[2]) + margin, Math.ceil(bb0[3]) + margin];
    const inWin = p => p[0] >= win[0] - 1e-9 && p[0] <= win[2] + 1e-9 && p[1] >= win[1] - 1e-9 && p[1] <= win[3] + 1e-9;
    const pins = near(ob, 'pins', win, 0).filter(q => otherNet(q.net, net, q.p) && inWin(q.p));
    const wires = near(ob, 'wires', win, 0).filter(o => otherNet(o.net, net) && bbHit(o.bb, win, 0));
    const bodies = near(ob, 'bodies', win, 0).filter(B => bbHit(B.b, win, 0));
    const xset = new Set([A[0], T[0]]), yset = new Set([A[1], T[1]]);
    for (let x = win[0]; x <= win[2]; x += step || 1) xset.add(x);
    for (let y = win[1]; y <= win[3]; y += step || 1) yset.add(y);
    for (const q of pins) { xset.add(q.p[0]); yset.add(q.p[1]); }
    for (const o of wires) for (const p of o.pts) if (inWin(p)) { xset.add(p[0]); yset.add(p[1]); }
    const xs = [...xset].filter(x => x >= win[0] - 1e-9 && x <= win[2] + 1e-9).sort((a, b) => a - b);
    const ys = [...yset].filter(y => y >= win[1] - 1e-9 && y <= win[3] + 1e-9).sort((a, b) => a - b);
    const nx = xs.length, ny = ys.length, N = nx * ny;
    if (N > MAZE_CELLS) return null;
    const ix = v => { let lo = 0, hi = nx - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (Math.abs(xs[m] - v) < 1e-9) return m; if (xs[m] < v) lo = m + 1; else hi = m - 1; } return -1; };
    const iy = v => { let lo = 0, hi = ny - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (Math.abs(ys[m] - v) < 1e-9) return m; if (ys[m] < v) lo = m + 1; else hi = m - 1; } return -1; };
    const cell = (i, j) => i * ny + j;
    const a = cell(ix(A[0]), iy(A[1])), t = cell(ix(T[0]), iy(T[1]));
    const blocked = new Uint8Array(N), noTurn = new Uint8Array(N), hRun = new Uint8Array(N), vRun = new Uint8Array(N);   // hRun[c]: the step from c to x + 1 runs along one
    for (const q of pins) { const i = ix(q.p[0]), j = iy(q.p[1]); if (i >= 0 && j >= 0) blocked[cell(i, j)] = 1; }
    for (const o of wires) {
      // (a wire of a net the move joins with this one is of this net at the points where the move joins them, as pathCost
      // has it, and of another net elsewhere: the end the path goes to may lie on that wire, every way into it along it)
      const two = joinedNets === null ? () => true : (x, y) => otherNet(o.net, net, [x, y]);
      const P = o.pts;
      for (const p of P) { const i = ix(p[0]), j = iy(p[1]); if (i >= 0 && j >= 0 && two(p[0], p[1])) blocked[cell(i, j)] = 1; }
      for (let k = 0; k + 1 < P.length; k++) {
        const p = P[k], q = P[k + 1];
        if (isH(p, q)) {
          const j = iy(p[1]); if (j < 0) continue;
          const lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]);
          for (let i = 0; i < nx; i++) {
            if (xs[i] > lo + 1e-9 && xs[i] < hi - 1e-9 && two(xs[i], p[1])) noTurn[cell(i, j)] = 1;
            if (i + 1 < nx && xs[i] >= lo - 1e-9 && xs[i + 1] <= hi + 1e-9 && (two(xs[i], p[1]) || two(xs[i + 1], p[1]))) hRun[cell(i, j)] = 1;
          }
        } else if (isV(p, q)) {
          const i = ix(p[0]); if (i < 0) continue;
          const lo = Math.min(p[1], q[1]), hi = Math.max(p[1], q[1]);
          for (let j = 0; j < ny; j++) {
            if (ys[j] > lo + 1e-9 && ys[j] < hi - 1e-9 && two(p[0], ys[j])) noTurn[cell(i, j)] = 1;
            if (j + 1 < ny && ys[j] >= lo - 1e-9 && ys[j + 1] <= hi + 1e-9 && (two(p[0], ys[j]) || two(p[0], ys[j + 1]))) vRun[cell(i, j)] = 1;
          }
        } else {                                          // slanted: no turn on it either (pathCost counts one)
          const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
          for (let i = 0; i < nx; i++) if (xs[i] >= x0 - 1e-9 && xs[i] <= x1 + 1e-9) for (let j = 0; j < ny; j++) {
            if (ys[j] < y0 - 1e-9 || ys[j] > y1 + 1e-9) continue;
            if (Math.abs((xs[i] - p[0]) * (q[1] - p[1]) - (ys[j] - p[1]) * (q[0] - p[0])) < 1e-6 && two(xs[i], ys[j])) noTurn[cell(i, j)] = 1;
          }
        }
      }
    }
    blocked[a] = 0; blocked[t] = 0;
    // the ways it may not leave A by and come into T by (0 +x, 1 -x, 2 +y, 3 -y; -1: none)
    const dirOf = v => (v[0] > 0 ? 0 : v[0] < 0 ? 1 : v[1] > 0 ? 2 : 3);
    const noOut = back && back.d ? dirOf(back.d) : -1, noIn = back && back.t ? dirOf(back.t) ^ 1 : -1;
    // what a step through bodies costs (its middle inside one), as pathCost weighs a body crossed: hBody[c] for the step
    // from c to x + 1, vBody[c] to y + 1
    const hBody = new Float32Array(N), vBody = new Float32Array(N);
    const inside = (v, lo, hi) => v > lo + 0.05 && v < hi - 0.05;
    const lb = (a, v) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; } return lo; };
    for (const B of bodies) {
      const c = B.moved ? 40 : 15, [b0, b1, b2, b3] = B.b;
      const i1 = Math.min(nx, lb(xs, b2) + 1), j1 = Math.min(ny, lb(ys, b3) + 1);
      for (let i = Math.max(0, lb(xs, b0) - 1); i < i1; i++) for (let j = Math.max(0, lb(ys, b1) - 1); j < j1; j++) {
        if (i + 1 < nx && inside((xs[i] + xs[i + 1]) / 2, b0, b2) && inside(ys[j], b1, b3)) hBody[cell(i, j)] += c;
        if (j + 1 < ny && inside(xs[i], b0, b2) && inside((ys[j] + ys[j + 1]) / 2, b1, b3)) vBody[cell(i, j)] += c;
      }
    }
    // Dijkstra over (cell, the way it came in: 0 +x, 1 -x, 2 +y, 3 -y, 4 none)
    const S = N * 5, dist = new Float64Array(S).fill(Infinity), prev = new Int32Array(S).fill(-1);
    const heap = [], push = (d, s) => { heap.push([d, s]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    dist[a * 5 + 4] = 0; push(0, a * 5 + 4);
    let end = -1;
    while (heap.length) {
      const [d, st] = pop();
      if (d > dist[st]) continue;
      const c = (st / 5) | 0, din = st % 5;
      if (c === t) { end = st; break; }
      const i = (c / ny) | 0, j = c % ny;
      for (let dir = 0; dir < 4; dir++) {
        if (din !== 4 && dir !== din) {
          if ((din >> 1) === (dir >> 1)) continue;                  // no going back
          if (c !== a && noTurn[c]) continue;                       // no turn on a wire of another net
        }
        const i2 = dir === 0 ? i + 1 : dir === 1 ? i - 1 : i, j2 = dir === 2 ? j + 1 : dir === 3 ? j - 1 : j;
        if (i2 < 0 || i2 >= nx || j2 < 0 || j2 >= ny) continue;
        const c2 = cell(i2, j2);
        if (blocked[c2] || (c === a && din === 4 && dir === noOut) || (c2 === t && dir === noIn)) continue;
        if (dir < 2 ? hRun[cell(Math.min(i, i2), j)] : vRun[cell(i, Math.min(j, j2))]) continue;    // along a wire of another net
        const nd = d + (din !== 4 && dir !== din ? 1 : 0) + 0.05 * (Math.abs(xs[i2] - xs[i]) + Math.abs(ys[j2] - ys[j])) + (dir < 2 ? hBody[cell(Math.min(i, i2), j)] : vBody[cell(i, Math.min(j, j2))]);
        const s2 = c2 * 5 + dir;
        if (nd < dist[s2] - 1e-12) { dist[s2] = nd; prev[s2] = st; push(nd, s2); }
      }
    }
    if (end < 0) return null;
    const R = [];
    for (let st = end; st >= 0; st = prev[st]) { const c = (st / 5) | 0; R.push([xs[(c / ny) | 0], ys[c % ny]]); }
    return simplify(R.reverse());
  }
  // A hash of a path (and a number), to find it again.
  function pathHash(r, h) {
    for (const p of r) { h = Math.imul(h ^ Math.round(p[0] * 4096), 16777619); h = Math.imul(h ^ Math.round(p[1] * 4096), 16777619); }
    return h;
  }
  const samePath = (q, r) => q.length === r.length && q.every((p, i) => p[0] === r[i][0] && p[1] === r[i][1]);
  // Paths from C[0] to T: the old path C up to one of its points (from dmin on), then one bend (L) or two (Z, U) to
  // T; lanes: more x and y to try (beside the bodies on the way). emit(r, d, tail) for each: the path, the point of C
  // it leaves C at, the points after that (only for the call: copied to be kept).
  function routeCandidates(C, T, lanes, dmin, back, emit) {
    const seen = new Map();
    const p0 = [0, 0], p1 = [0, 0], p2 = [0, 0], t1 = [p0], t2 = [p0, p1], t3 = [p0, p1, p2];
    const add = (d, tail) => {
      // a path that turns back on itself is the same as one that leaves the old path earlier: that one is tried
      if (turnsBack(C, d, tail, back)) return;
      const r = simplifyOf(C, d, tail);
      const h = pathHash(r, r.length), like = seen.get(h);
      if (like) { for (let j = 0; j < like.length; j++) if (samePath(like[j], r)) return; like.push(r); } else seen.set(h, [r]);
      emit(r, d, tail);
    };
    const set = (p, x, y) => { p[0] = x; p[1] = y; };
    const m = C.length - 1;
    // a slanted last piece (drawn so on purpose) stays slanted: its end just goes to T
    if (m >= 1 && !dmin && !isH(C[m - 1], C[m]) && !isV(C[m - 1], C[m])) { set(p0, T[0], T[1]); add(m - 1, t1); }
    for (let d = m; d >= (dmin || 0); d--) {
      if (d < m - 3 && d > 0) continue;
      const S = C[d];
      set(p0, T[0], S[1]); set(p1, T[0], T[1]); add(d, t2);
      set(p0, S[0], T[1]); set(p1, T[0], T[1]); add(d, t2);
      const xs = new Set([S[0], T[0], Math.round((S[0] + T[0]) / 2)]);
      const ys = new Set([S[1], T[1], Math.round((S[1] + T[1]) / 2)]);
      for (let k = 1; k <= 3; k++) { xs.add(T[0] - k); xs.add(T[0] + k); ys.add(T[1] - k); ys.add(T[1] + k); }
      for (let k = 1; k <= 2; k++) { xs.add(S[0] - k); xs.add(S[0] + k); ys.add(S[1] - k); ys.add(S[1] + k); }
      for (let i = 0; i < C.length; i++) { xs.add(C[i][0]); ys.add(C[i][1]); }
      if (lanes) { for (let i = 0; i < lanes.xa.length; i++) xs.add(lanes.xa[i]); for (let i = 0; i < lanes.ya.length; i++) ys.add(lanes.ya[i]); }
      xs.forEach(x => { set(p0, x, S[1]); set(p1, x, T[1]); set(p2, T[0], T[1]); add(d, t3); });
      ys.forEach(y => { set(p0, S[0], y); set(p1, T[0], y); set(p2, T[0], T[1]); add(d, t3); });
    }
  }
  // The cheapest of those paths (pathCost) among the obstacles ob; allowT: the directions T is best entered from; back:
  // see turnsBack. cache (optional, for calls with the same C, T, allowT, back and obstacles but for the last wires,
  // cache.view: those, by stretch): the paths tried, in order, and the costs found, with the view they were found in;
  // a cost is kept while nothing that changed since comes near the path.
  function bestRoute(C, T, net, ob, allowT, back, cache) {
    // lanes one and two grid steps outside the bodies near the way (the moved ones always)
    const bb = bboxOf(C.slice(Math.max(0, C.length - 4)).concat([T]));
    const xs = new Set(), ys = new Set();
    const Bs = ob.base ? inBuckets(ob.base.bodies, bb, 3).concat(ob.mid ? ob.mid.bodies.list : [], ob.bodies) : ob.bodies;
    for (const B of Bs) {
      if (!B.moved && !bbHit(bb, B.b, 3)) continue;
      for (const k of [1, 2]) { xs.add(Math.floor(B.b[0] - k + 1e-9)); xs.add(Math.ceil(B.b[2] + k - 1e-9)); ys.add(Math.floor(B.b[1] - k + 1e-9)); ys.add(Math.ceil(B.b[3] + k - 1e-9)); }
    }
    const lanes = { xs, ys, xa: [...xs], ya: [...ys] };
    const dirs = [];
    for (const v of allowT || []) if (!dirs.some(u => u[0] === v[0] && u[1] === v[1])) dirs.push(v);
    // a path that leaves the old path where one tried before does, the same way, is the same (as for pathCost and
    // the choice): once (seen: those tried, by a hash of them)
    // the path is r's first k points, then U (if any); tail: the points after where it leaves the old path (after E,
    // if any), as routeCandidates gives them
    const once = (seen, out, r, k, U, d, tail, E) => {
      let h = d;
      for (let i = 0; i < k; i++) { h = Math.imul(h ^ Math.round(r[i][0] * 4096), 16777619); h = Math.imul(h ^ Math.round(r[i][1] * 4096), 16777619); }
      if (U) { h = Math.imul(h ^ Math.round(U[0] * 4096), 16777619); h = Math.imul(h ^ Math.round(U[1] * 4096), 16777619); }
      const n = k + (U ? 1 : 0), like = seen.get(h);
      if (like) for (let j = 0; j < like.length; j++) {
        const q = like[j];
        if (q.d !== d || q.r.length !== n) continue;
        let eq = true;
        for (let i = 0; i < k && eq; i++) if (q.r[i][0] !== r[i][0] || q.r[i][1] !== r[i][1]) eq = false;
        if (eq && (!U || (q.r[k][0] === U[0] && q.r[k][1] === U[1]))) return;
      }
      let R = r;
      if (U || k < r.length) { R = []; for (let i = 0; i < k; i++) R.push([r[i][0], r[i][1]]); if (U) R.push([U[0], U[1]]); }
      const t = E ? [E] : [];
      for (const p of tail) t.push([p[0], p[1]]);
      const c = { r: R, d, tail: t };
      if (like) like.push(c); else seen.set(h, [c]);
      out.push(c);
    };
    // simplify(r.concat([U])), as once takes it: when r has no repeats and no point it goes straight through (as
    // simplify mostly leaves it), only its end can change
    const onTo = (seen, out, r, U, d, tail, E) => {
      const n = r.length, z = r[n - 1];
      let clean = true;
      for (let i = 1; i < n && clean; i++) if (same(r[i - 1], r[i]) || (i + 1 < n && ((isH(r[i - 1], r[i]) && isH(r[i], r[i + 1])) || (isV(r[i - 1], r[i]) && isV(r[i], r[i + 1]))))) clean = false;
      if (!clean) { const R = simplify(r.concat([U])); once(seen, out, R, R.length, null, d, tail, E); return; }
      if (same(z, U)) { const R = r.map(p => [p[0], p[1]]); once(seen, out, R, n, null, d, tail, E); return; }
      if (n >= 2 && ((isH(r[n - 2], z) && isH(z, U)) || (isV(r[n - 2], z) && isV(z, U)))) once(seen, out, r, n - 1, U, d, tail, E);
      else once(seen, out, r, n, U, d, tail, E);
    };
    // the paths: from the old path straight on (L, Z, U), the same to a point one or two steps out from T in a
    // direction it may be entered from, then on to T
    const mainList = back => {
      const out = [], seen = new Map();
      routeCandidates(C, T, lanes, 0, back, (r, d, tail) => once(seen, out, r, r.length, null, d, tail, null));
      const bq = back && back.t ? { d: back.d, l: back.l } : back;      // to Q: how it comes into T is seen with T, below
      for (const v of dirs) for (const k of [1, 2]) {
        const Q = [T[0] + v[0] * k, T[1] + v[1] * k];
        routeCandidates(C, Q, lanes, 0, bq, (r, d, tq) => {
          const tail = tq.concat([T]);
          if (!turnsBack(C, d, tail, back)) onTo(seen, out, r, T, d, tail, null);
        });
      }
      out.seen = seen;
      return out;
    };
    // hemmed in (every way so far shorts or crosses a body): leave the start, or the end of the old path, one or two
    // steps to a side first
    const hemList = (back, seen) => {
      const out = [], m = C.length - 1, bt = back && back.t ? { t: back.t } : undefined;
      for (const d of m > 0 ? [0, m] : [0]) for (const v of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = d > 0 ? axisDir(vsub(C[d], C[d - 1])) : null;
        if (u && u[0] === -v[0] && u[1] === -v[1]) continue;
        if (d === 0 && back && back.d && back.d[0] === v[0] && back.d[1] === v[1]) continue;
        for (const k of [1, 2]) {
          const E = [C[d][0] + v[0] * k, C[d][1] + v[1] * k], C2 = C.slice(0, d + 1).concat([E]);
          routeCandidates(C2, T, lanes, d + 1, bt, (r, dd, tail) => once(seen, out, r, r.length, null, d, tail, E));
          for (const w of dirs) {
            const Q = [T[0] + w[0], T[1] + w[1]];
            routeCandidates(C2, Q, lanes, d + 1, undefined, (r, dd, tq) => {
              const tail = tq.concat([T]);
              if (!turnsBack(C2, dd, tail, bt)) onTo(seen, out, r, T, d, tail, E);
            });
          }
        }
      }
      return out;
    };
    const lists = cache && (cache.lists || (cache.lists = new Map()));
    const listOf = (tag, make) => {
      if (!lists) return make();
      let L = lists.get(tag);
      if (!L) lists.set(tag, (L = make()));
      return L;
    };
    // with a cache, a path's cost in parts, added up in pathCost's order: what is found among all but the last wires
    // (kept, unless it was cut short at a lower bound), what each other stretch's wires add, the last terms (kept)
    const view = cache && cache.view, obPre = cache && Object.assign({}, ob, { wires: [] });
    const info = { allowT, C, bb: null, bound: 0, pre: true, segs: null, boxes: null }, sum = { k: 0 };
    const addK = x => { sum.k += x; };
    const costOf = (c, bound) => {
      if (!c.segs) { c.segs = []; for (let i = 0; i < c.r.length - 1; i++) if (!same(c.r[i], c.r[i + 1])) c.segs.push([c.r[i], c.r[i + 1]]); }
      if (c.pre === undefined || (!c.preFull && c.pre <= bound)) {
        if (!c.boxes) c.boxes = segBoxes(c.segs);
        info.bb = c.bb; info.bound = bound; info.segs = c.segs; info.boxes = c.boxes;
        c.pre = pathCost(c.r, net, obPre, info);
        c.preFull = c.pre <= bound;
      }
      if (!c.preFull || c.pre > bound) return c.pre;
      if (!c.post) { c.post = []; if (c.segs.length) postTerms(c.r, { allowT, C }, x => c.post.push(x)); }
      if (!c.segs.length) return 0;
      sum.k = c.pre;
      for (let j = 0; j < view.length; j++) {
        const v = view[j];
        if (!v || !bbHit(c.bb, v.bb, 1e-6)) continue;
        for (let i = 0; i < v.length; i++) wireTerms(c.r, c.segs, c.bb, net, v[i], addK);
        if (sum.k > bound) return sum.k;
      }
      let k = sum.k;
      for (let i = 0; i < c.post.length; i++) k += c.post[i];
      return k;
    };
    let best = null, region = null;
    const consider = c => {
      const bound = best ? best.k + 1e-9 : Infinity;
      const k = cache ? costOf(c, bound) : pathCost(c.r, net, ob, { allowT, C, bb: c.bb, bound });
      if (!best || k < best.k - 1e-9 || (Math.abs(k - best.k) < 1e-9 && c.d > best.d)) best = { r: c.r, d: c.d, tail: c.tail, k };
    };
    // the paths of a list in turn (where they go: the region it looked in); one whose cost is known to be past the
    // best so far (its first part is) is passed over, as consider would
    const run = L => {
      if (!L.region) for (const c of L) {
        const bb = c.bb || (c.bb = bboxOf(c.r));
        if (!L.region) L.region = bb.slice();
        else { const g = L.region; if (bb[0] < g[0]) g[0] = bb[0]; if (bb[1] < g[1]) g[1] = bb[1]; if (bb[2] > g[2]) g[2] = bb[2]; if (bb[3] > g[3]) g[3] = bb[3]; }
      }
      if (L.region) region = region ? [Math.min(region[0], L.region[0]), Math.min(region[1], L.region[1]), Math.max(region[2], L.region[2]), Math.max(region[3], L.region[3])] : L.region.slice();
      for (const c of L) {
        if (best && c.pre !== undefined && c.pre > best.k + 1e-9) continue;
        consider(c);
      }
    };
    const search = back => {
      const main = listOf(back ? 'main+' : 'main', () => mainList(back));
      run(main);
      if (!best || best.k >= 15) run(listOf(back ? 'hem+' : 'hem', () => hemList(back, main.seen)));
    };
    search(back);
    if (!best && back) search(null);         // no other way at all: back over what stays, then
    if (!best) best = { r: simplify(C.concat([T.slice()])), d: C.length - 1, tail: [T.slice()], k: Infinity };
    // every way so far touches another net: the grid, wider if need be; then the grid of half steps, as a pin with
    // things of other nets on the four points next to it can be left only between them (the way back over what
    // stays counts as one of those things: a path that turns back on itself is taken only where there is no other)
    if (best.k >= 1000) {
      const take = (R, k) => { const bb = bboxOf(R); best = { r: R, d: 0, tail: R.slice(1).map(p => p.slice()), k }; region = region ? [Math.min(region[0], bb[0]), Math.min(region[1], bb[1]), Math.max(region[2], bb[2]), Math.max(region[3], bb[3])] : bb; };
      let turned = null;                       // the first path found that turns back on itself, for want of another
      for (const [margin, step] of [[4, 1], [12, 1], [4, 0.5], [12, 0.5]]) {
        let R = mazeRoute(C[0], T, net, ob, margin, step);
        if (R && R.length >= 2 && back && turnsBack([C[0]], 0, R.slice(1), back)) { turned = turned || R; R = mazeRoute(C[0], T, net, ob, margin, step, back); }
        if (!R || R.length < 2) continue;
        const k = pathCost(R, net, ob, { allowT, C, bb: bboxOf(R) });
        if (k < best.k) take(R, k);
        if (k < 1000) break;
      }
      if (best.k >= 1000 && turned) { const k = pathCost(turned, net, ob, { allowT, C, bb: bboxOf(turned) }); if (k < best.k) take(turned, k); }
    }
    best.region = region;        // where it looked
    return best;
  }
  // pts without repeats, points it goes straight through and ends that turn back on it, but with the points that must
  // stay as they must (req: [{ p, kind }]; kind 'end': an end of it, 'corner': a point of it, 'any': on it).
  function tidy(pts, req) {
    const ok = P => P.length >= 2 && req.every(r => r.kind === 'end' ? same(P[0], r.p) || same(P[P.length - 1], r.p) : r.kind === 'corner' ? P.some(q => same(q, r.p)) : onLine(P, r.p));
    let P = dedupe(pts);
    if (!ok(P)) return P;
    const line = (a, b, c) => (isH(a, b) && isH(b, c)) || (isV(a, b) && isV(b, c));
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 1; i < P.length - 1 && !changed; i++) {
        if (!line(P[i - 1], P[i], P[i + 1])) continue;
        const Q = dedupe(P.slice(0, i).concat(P.slice(i + 1)));
        if (ok(Q)) { P = Q; changed = true; }
      }
      // an end that turns back on the wire: the wire ends at the far point instead
      for (const s of [0, 1]) {
        if (changed || P.length < 3) continue;
        const [a, b, c] = s === 0 ? [P[0], P[1], P[2]] : [P[P.length - 1], P[P.length - 2], P[P.length - 3]];
        if (!line(a, b, c) || !onClosed(a, b, c)) continue;
        const Q = s === 0 ? P.slice(1) : P.slice(0, -1);
        if (ok(Q)) { P = Q; changed = true; }
      }
    }
    return P;
  }

  // The plan's wires back as they were when it was made (uncut too: whole: true), the moving items left as they are.
  function followRestore(doc, plan, whole) {
    if (plan.doc !== doc) return;
    if (plan.added.length) { const a = new Set(plan.added); doc.items = doc.items.filter(i => !a.has(i)); plan.added = []; }
    for (const [w, t] of plan.touched) w.pts = t.pts.map(p => p.slice());
    if (plan.removed.length) {
      for (const w of plan.removed.sort((a, b) => plan.touched.get(a).index - plan.touched.get(b).index)) doc.items.splice(Math.min(plan.touched.get(w).index, doc.items.length), 0, w);
      plan.removed = [];
    }
    if (whole) for (const c of plan.cuts.slice().reverse()) { c.w.pts = c.pts.map(p => p.slice()); doc.items = doc.items.filter(i => i !== c.w2); }
  }
  // What does not move during the plan's gesture, made once: fixed pins and the points where stretches stay (end: the
  // stretched wire ends there, and that end stays), fixed bodies, wires that stay and what the stretched ones keep (in
  // buckets).
  function baseOf(plan) {
    if (plan.base) return plan.base;
    const endOf = ch => ch.cover[0].x === 0 || ch.cover[0].x === plan.augOf(ch.cover[0].w).pts.length - 1;
    const pins = plan.fixPins.concat(plan.chains.map(ch => ({ p: ch.C[0], net: ch.net, stay: true, end: endOf(ch) })));
    const wires = plan.staticWires.slice();
    for (const [w, k] of plan.keptOf) if (k) { const P = plan.augOf(w).pts.slice(k[0], k[1] + 1); if (P.length >= 2) wires.push({ pts: P, net: plan.netOf('w:' + w.id), bb: bboxOf(P), fixed: true, w }); }
    plan.base = { pins: bucketsOf(pins, q => [q.p[0], q.p[1], q.p[0], q.p[1]]), bodies: bucketsOf(plan.fixBodies, B => B.b), wires: bucketsOf(wires, o => o.bb) };
    return plan.base;
  }
  // What the routing keeps clear of, for map: what does not move (base), the moving pins, bodies and wires where they
  // go (pre: they are not moved yet; then without the bodies), and the points new wires start from.
  function obstacles(doc, plan, map, pre) {
    const netOf = plan.netOf, rigid = new Set(plan.rigid);
    const pins = [], bodies = [], wires = [];
    for (const it of plan.movItems) {
      if (pinned(it)) pinsOf(doc, it).forEach((p, k) => pins.push({ p: pre ? map(p) : p, net: netOf('p:' + it.id + ':' + k), moving: true }));
      if (!pre && (it.t === 'part' || (it.t === 'shape' && pinned(it)))) bodies.push(bodyOf(doc, it, true));
    }
    for (const w of plan.movW) {
      if (rigid.has(w)) continue;
      const P = pre ? w.pts.map(p => map(p)) : w.pts;
      wires.push({ pts: P, net: netOf('w:' + w.id), bb: bboxOf(P), moving: true, w });
    }
    for (const b of plan.bridges) if (!same(map(b.at), b.at)) pins.push({ p: b.at, net: b.net, anchor: true });
    return { base: baseOf(plan), pins, bodies, wires };
  }
  // The held wiring moved whole, as obstacles: [chain][wire].
  const rigidWhole = (plan, map) => plan.rig.map(rc => rc.wires.map(w => { const P = plan.touched.get(w).pts.map(p => map(p)); return { pts: P, net: rc.net, bb: bboxOf(P), moving: true, w }; }));
  // The stretches whose moving end stays where it is for map (they stay as they are; the others are routed after the
  // held wiring, around it): the point does not move, or it is on the middle or a corner of a moving wire that still
  // passes it, moved whole, and so do the other moving wires only this end joins to it there (as Ts in followApplyIn
  // decides).
  const staysFor = (ch, map) => { const p0 = ch.C[ch.C.length - 1]; return same(map(p0), p0) || (!!ch.onW && [ch.onW].concat(ch.also.map(x => x.pts)).every(P => onLine(P.map(p => map(p)), p0))); };
  const stretchesOld = (plan, map) => plan.chains.filter(ch => staysFor(ch, map)).map(ch => ({ pts: ch.C, net: ch.net, bb: bboxOf(ch.C), fixed: true, piece: true }));
  // Which parts of the held wiring cannot move whole for map, as they would touch another net there: [chain][part]
  // (the parts between its split points). ob: the obstacles but the held wiring.
  function rigidRoutes(plan, map, ob) {
    const whole = rigidWhole(plan, map);
    return plan.rig.map((rc, c) => {
      const P = rc.path.map(p => map(p)), o = { base: ob.base, pins: ob.pins, bodies: [], wires: ob.wires.concat(stretchesOld(plan, map), ...whole.filter((_, j) => j !== c)) };
      const out = [];
      for (let j = 0; j + 1 < rc.split.length; j++) out.push(touchesOther(P.slice(rc.split[j], rc.split[j + 1] + 1), rc.net, o));
      return out;
    });
  }
  // The nets the moving things join where they come down (see joinedNets), for the obstacles ob0 (moved): a moving pin
  // on a pin or wire that stays; an end of a moving wire on a pin or wire that stays (as netsOf joins them: not on the
  // inside of a slanted segment); what stays on a moving wire: a pin, the end of a wire that stays as it is (or of a
  // stretched wire where its stretch stays), or its corner on the moving wire's corner. Two moving pins meet after a
  // move only where they met before: one net already.
  // With them (.at) the points where they do, and where a moving pin or a point of a moving wire comes down on the old
  // path of one of the plan's stretches, of a net joined with its own so: the stretch may keep that path there. Where
  // the pins of an item sized later in this change still are (plan.laterAt), nothing is joined: they leave there.
  function landingsOf(ob0, plan) {
    const root = new Map(), where = new Set();
    const find = x => { while (root.get(x) !== x) x = root.get(x); return x; };
    const uni = (a, b, p) => { if (a === b) return; where.add(SE.key(p)); if (!root.has(a)) root.set(a, a); if (!root.has(b)) root.set(b, b); const x = find(a), y = find(b); if (x !== y) root.set(x, y); };
    const mov = ob0.pins.filter(q => q.moving), at = p => [p[0], p[1], p[0], p[1]];
    const onFixed = (p, net) => {
      if (plan.laterAt.has(SE.key(p))) return;
      for (const r of inBuckets(ob0.base.pins, at(p), 1e-6)) if (same(r.p, p)) uni(net, r.net, p);
      for (const o of inBuckets(ob0.base.wires, at(p), 1e-6)) if (touchOf(o, p)) uni(net, o.net, p);
    };
    for (const q of mov) onFixed(q.p, q.net);
    for (const o of ob0.wires) if (o.moving) for (const p of [o.pts[0], o.pts[o.pts.length - 1]]) onFixed(p, o.net);
    // (not the points where stretches stay, nor what is kept of a stretched wire: those are no pins or ends that stay;
    // but where the stretched wire ends at the point that stays, that end stays there, and joins the moving wire)
    for (const o of ob0.wires) if (o.moving) {
      for (const r of inBuckets(ob0.base.pins, o.bb, 1e-6)) if ((!r.stay || r.end) && touchOf(o, r.p)) uni(o.net, r.net, r.p);
      for (const f of inBuckets(ob0.base.wires, o.bb, 1e-6)) {
        if (!f.w || f.pts !== f.w.pts) continue;
        for (const e of [f.pts[0], f.pts[f.pts.length - 1]]) if (touchOf(o, e)) uni(o.net, f.net, e);
        o.pts.forEach((p, i) => { if (i > 0 && i < o.pts.length - 1 && touchOf(f, p) === 'corner') uni(o.net, f.net, p); });
      }
    }
    if (!root.size) return null;
    const one = (a, b) => a !== b && root.has(a) && root.has(b) && find(a) === find(b);
    const downs = mov.map(q => [q.p, q.net]);
    for (const o of ob0.wires) if (o.moving) for (const p of o.pts) downs.push([p, o.net]);
    for (const [p, net] of downs) if (plan.chains.some(ch => one(net, ch.net) && touchOf({ pts: ch.C }, p))) where.add(SE.key(p));
    const out = new Map();
    for (const k of root.keys()) out.set(k, find(k));
    out.at = where;
    return out;
  }
  // Rebuilds the plan's wires for the moving items' new places (they are already moved): map(p) is where a point of
  // the moving items went.
  function followApply(doc, plan, map) {
    if (plan.doc !== doc) return plan;
    try { return followApplyIn(doc, plan, map); } finally { joinedNets = null; }
  }
  function followApplyIn(doc, plan, map) {
    followRestore(doc, plan);                         // back to the drawing as it was
    const ob0 = obstacles(doc, plan, map);
    joinedNets = landingsOf(ob0, plan);
    const base = ob0.base, pins = ob0.pins, bodies = ob0.bodies, wires = ob0.wires;
    const lin = (p, v) => (v ? axisDir(vsub(map([p[0] + v[0], p[1] + v[1]]), map(p))) : null);
    const leadOf = (L, p) => { if (!L) return null; const it = L.it; return leadDir(doc, it, pinsOf(doc, it)[L.k] || p); };
    // the held wiring: moved whole, but for the parts that would touch another net so; those are routed between where
    // the points where moving things attach to it went, as a stretch is
    const finalOf = new Map();                        // a moving wire: the path it now has (for what attaches to it)
    for (const w of plan.movW) finalOf.set(w, w.pts);
    const goneAt = new Map();                         // a held wire that is gone: the point its wiring shrank to
    // a joint of held wiring held by other held wiring only (see rig.free) that would come down on another net goes to
    // the nearest free point instead, for each held wire at it and for what goes to it; an end of held wiring on the
    // middle or a corner of a wire the user moves (see rig.along), to the nearest free point of that wire
    const sub = new Map();
    if (plan.rig.length) {
      // the joints by point: each held wiring's say there (a joint may be one wiring's end and another's corner)
      const at = new Map();
      for (const rc of plan.rig) rc.split.forEach((i, s) => {
        const k = SE.key(rc.path[i]);
        if (!at.has(k)) at.set(k, { p: rc.path[i], net: rc.net, says: [] });
        at.get(k).says.push(rc.free[s] ? 'free' : rc.along[s] || (rc.keeps[s] ? null : 'free'));
      });
      const chosen = [];                                 // the points chosen so far, as pins of their nets
      const obX = { base, pins: pins.concat(chosen), bodies: [], wires: wires.concat(stretchesOld(plan, map), ...rigidWhole(plan, map)) };
      const allBodies = near({ base, pins: [], bodies, wires: [] }, 'bodies', [-Infinity, -Infinity, Infinity, Infinity], 0);
      const inBodyAt = p => allBodies.some(B => p[0] > B.b[0] + 0.05 && p[0] < B.b[2] - 0.05 && p[1] > B.b[1] + 0.05 && p[1] < B.b[3] - 0.05);
      for (const [k, { p, net, says }] of at) {
        // something there keeps the joint (a pin, a wire the user moves at a corner of it): no; a wire the user moves
        // there: a point of that wire; else the nearest free point
        if (says.some(x => x === null)) continue;
        const X = map(p);
        obX.pins = pins.concat(chosen);
        if (freeAt(X, net, obX)) continue;
        const along = says.find(x => x !== 'free');
        let best = null;
        if (along) { const Y = attachPoint(finalOf.get(along) || along.pts, X, net, obX); if (!same(Y, X)) best = Y; }
        else for (let r = 1; r <= 4 && !best; r++) for (let dx = -r; dx <= r && !best; dx++) for (const dy of dx === -r || dx === r ? [0] : [r - Math.abs(dx), -(r - Math.abs(dx))]) {
          const Y = [X[0] + dx, X[1] + (Math.abs(dx) === r ? 0 : dy)];
          if (freeAt(Y, net, obX) && !inBodyAt(Y)) { best = Y; break; }
        }
        if (best) { sub.set(k, best); chosen.push({ p: best, net }); }
      }
    }
    const subOf = p => sub.get(SE.key(p)) || null;
    // where the new wire from a point that stays goes, to reach what moved off it (see the bridges): where the point
    // went; but where a wire end was there and the joint of held wiring there went to another point (see sub), to that
    // point: the held wiring meets there (the end, and held wiring that passed the point: it has a joint there too),
    // and where the point went may lie on another net now
    const awayOf = b => (b.movers.some(x => x.kind === 'end') && subOf(b.at)) || map(b.at);
    if (plan.rig.length) {
      const dec0 = plan.decided && plan.decided.map === map ? plan.decided.routes : rigidRoutes(plan, map, ob0);
      // a part with a joint moved off its place cannot move whole
      const dec = dec0.map((d, c) => d.map((x, j) => x || !!subOf(plan.rig[c].path[plan.rig[c].split[j]]) || !!subOf(plan.rig[c].path[plan.rig[c].split[j + 1]])));
      const mine = rigidWhole(plan, map);
      plan.rig.forEach((rc, c) => {
        const P = rc.path.map(p => map(p));
        rc.split.forEach(i => { const Y = subOf(rc.path[i]); if (Y) P[i] = Y.slice(); });
        if (!dec[c].some(Boolean)) {
          rc.wires.forEach((w, k) => { w.pts = mine[c][k].pts; finalOf.set(w, P); });
          return;
        }
        const ob = { base, pins, bodies, wires: wires.concat(stretchesOld(plan, map), ...mine.filter((_, j) => j !== c)) };
        const out = rc.wires.map(() => []);
        // the last point before p of path Q that is not p (keep: none)
        const lastOff = (Q, p, keep) => { for (let i = Q.length - 1; i >= 0; i--) if (!same(Q[i], p)) return Q[i]; return keep; };
        let prior = null;              // the point the wiring made so far comes into the next joint from (null: none)
        for (let j = 0; j + 1 < rc.split.length; j++) {
          const i0 = rc.split[j], i1 = rc.split[j + 1];
          if (!dec[c][j]) {
            rc.wires.forEach((w, k) => { const lo = Math.max(rc.ranges[k][0], i0), hi = Math.min(rc.ranges[k][1], i1); if (lo <= hi) out[k].push(...P.slice(lo, hi + 1)); });
            prior = lastOff(P.slice(i0, i1 + 1), P[i1], prior);
            continue;
          }
          const Pm = P.slice(i0, i1 + 1), m = Pm.length - 1;
          // from a joint moved off its place the old path is no guide (it would start slanted): from the joint alone
          const s0 = !!subOf(rc.path[i0]), s1 = !!subOf(rc.path[i1]);
          const Cm = s0 ? [Pm[0]] : s1 ? Pm.slice(0, Math.max(1, m)) : Pm;
          const allow = [m > 0 && !s1 ? axisDir(vsub(Pm[m - 1], Pm[m])) : null, leadOf(rc.lead.get(i1), Pm[m])].filter(Boolean);
          // the part goes on from the wiring made before it, and into the part after it when that moves whole: it
          // leaves its first joint, and comes into its last, other ways than back along them, or the wire would turn
          // back on itself there (where its old path leaves back along the wiring before, that is no guide either);
          // only where every such way touches another net does it turn back
          const u0 = prior ? axisDir(vsub(prior, Pm[0])) : null;
          // (a part after it whose two joints both went to its last joint shrinks to that point: a wire along the
          // wiring that both its ends held, say. The wiring goes on from there as the part after that goes)
          let jn = j + 1;
          while (jn + 1 < rc.split.length && dec[c][jn] && same(P[rc.split[jn + 1]], Pm[m])) jn++;
          const nx = jn + 1 < rc.split.length && !dec[c][jn] ? P.slice(rc.split[jn] + 1, rc.split[jn + 1] + 1).find(p => !same(p, Pm[m])) : null;
          const u1 = nx ? axisDir(vsub(nx, Pm[m])) : null;
          const c1 = Cm.find(p => !same(p, Pm[0])), v1 = c1 ? axisDir(vsub(c1, Pm[0])) : null;
          const bk = u0 || u1 ? { d: u0, l: Infinity, t: u1 } : null;
          let R = bestRoute(u0 && v1 && u0[0] === v1[0] && u0[1] === v1[1] ? [Pm[0]] : Cm, Pm[m], rc.net, ob, allow, bk);
          if (bk && R.k >= 1000) { const R2 = bestRoute(Cm, Pm[m], rc.net, ob, allow); if (R2.k < R.k) R = R2; }
          const F = R.r;
          prior = lastOff(F, Pm[m], prior);
          const k0 = rc.ranges.findIndex(([a, b]) => a <= i0 && i0 < b);
          out[k0].push(...F);
          rc.wires.forEach((w, k) => { if (k !== k0 && rc.ranges[k][0] < i1 && i1 < rc.ranges[k][1]) out[k].push(F[F.length - 1].slice()); });
        }
        const full = [];
        rc.wires.forEach((w, k) => {
          const req = [];
          rc.split.forEach((i, s) => { if (i >= rc.ranges[k][0] && i <= rc.ranges[k][1] && onLine(out[k], P[i])) req.push({ p: P[i], kind: rc.req[s] }); });
          const Q = out[k].length ? tidy(out[k], req) : [];
          if (Q.length < 2) { plan.removed.push(w); doc.items = doc.items.filter(i => i !== w); return; }
          full.push(...Q);
          w.pts = rc.from[k] === 0 ? Q : Q.slice().reverse();
        });
        const F = dedupe(full);
        for (const w of rc.wires) finalOf.set(w, F.length > 1 ? F : null);       // null: the held wiring is gone
        // gone: it shrank to the one point where what held it went (a loop from a pin back to it, say); what was
        // attached to it goes there
        if (F.length < 2) for (const w of rc.wires) goneAt.set(w, F.length ? F[0] : (subOf(rc.path[rc.split[0] || 0]) || map(rc.path[rc.split[0] || 0])));
        mine[c] = rc.wires.filter(w => doc.items.includes(w)).map(w => ({ pts: w.pts, net: rc.net, bb: bboxOf(w.pts), moving: true, w }));
      });
      for (const list of mine) wires.push(...list);
    }
    const ob = { base, pins, bodies, wires };
    const ops = new Map(), gone = new Set(), cutsAt = new Map();
    const opFor = w => { if (!ops.has(w)) ops.set(w, {}); return ops.get(w); };
    // where each stretch goes: where its moving end went; on a moved wire's middle or corner, the same point while the
    // wire still passes it, else the point of the wire that went with it (or the nearest one with nothing of another
    // net on it)
    const reqOf = { pin: 'any', end: 'any', corner: 'corner', mid: 'end' };
    // what the moving thing is at T, where the stretch goes: a pin or a wire's end, or the moved wire's corner or middle
    // there now (which may not be what it was before: the point that went with it may have become another)
    const Tk = new Array(plan.chains.length), onWs = [];
    const Ts = plan.chains.map((ch, i) => {
      const p0 = ch.C[ch.C.length - 1], mv = ch.mover;
      Tk[i] = mv.kind;
      if (mv.kind !== 'mid' && mv.kind !== 'corner') return ((mv.kind === 'end' && subOf(p0)) || map(p0)).slice();
      const W = finalOf.has(mv.w) ? finalOf.get(mv.w) : mv.w.pts;
      if (!W) { Tk[i] = 'end'; return (goneAt.get(mv.w) || map(p0)).slice(); }   // the wire it was on is gone: to where it shrank
      if (!onLine(W, p0)) { onWs[i] = W; return null; }                         // a point of W: below
      // another wire the user moves that only this end joined to W there has left the point: the end goes with them
      // (they moved whole, as W did: where the point went is on them all; see attachPoint)
      if (ch.also.some(x => !onLine(finalOf.has(x.w) ? finalOf.get(x.w) : x.w.pts, p0))) { onWs[i] = W; return null; }
      Tk[i] = touchOf({ pts: W }, p0) || mv.kind;
      return p0;
    });
    // a point found on a moved wire keeps off the stretches that stay as they are too (not among the obstacles yet: an
    // end of new wire on one of another net would join it)
    const obT = { base, pins, bodies, wires: wires.concat(plan.chains.filter((ch, i) => Ts[i] && same(Ts[i], ch.C[ch.C.length - 1])).map(ch => ({ pts: ch.C, net: ch.net, bb: bboxOf(ch.C), fixed: true, piece: true }))) };
    onWs.forEach((W, i) => {
      const ch = plan.chains[i];
      // (and on the other wires the user moves that only this end joins to W there, as they are now)
      Ts[i] = attachPoint(W, map(ch.C[ch.C.length - 1]), ch.net, obT, ch.also.map(x => (finalOf.has(x.w) ? finalOf.get(x.w) : x.w.pts)));
      Tk[i] = touchOf({ pts: W }, Ts[i]) || ch.mover.kind;
    });
    // Each stretch is routed among the others: first against those routed so far and the old paths of the rest, then
    // once more against the others' new paths. Its wires (with their real ends) are what the others see.
    const N = plan.chains.length;
    const coverAt = (ch, d) => { const k = ch.cover.findIndex(c => d >= c.c0 && d < c.c1); return k < 0 ? ch.cover.length - 1 : k; };
    const piecesOf = (ch, r) => {
      const out = [], C = ch.C;
      const k = r ? r.k : ch.cover.length;
      for (let j = 0; j < k; j++) out.push(C.slice(ch.cover[j].c0, ch.cover[j].c1 + 1));
      if (r) out.push(simplify((r.best.off ? [r.best.off] : C.slice(ch.cover[k].c0, r.best.d + 1)).concat(r.best.tail)));
      return out.filter(P => P.length >= 2).map(P => ({ pts: P, net: ch.net, bb: bboxOf(P), fixed: true, piece: true }));
    };
    // one list of pieces for the same points (found again: the same object), with the box of them all
    const canon = plan.chains.map(() => []);
    const canonOf = (i, P) => {
      const e = canon[i].find(Q => samePieces(Q, P));
      if (e) return e;
      P.bb = P.length ? P.map(o => o.bb).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : [Infinity, Infinity, -Infinity, -Infinity];
      canon[i].push(P);
      return P;
    };
    // the old paths of the stretches, as the others see them before they are routed
    const oldPieces = plan.chains.map((ch, i) => canonOf(i, piecesOf(ch, null)));
    // what stays while they are routed, in buckets too
    const mid = { pins: bucketsOf(pins, q => [q.p[0], q.p[1], q.p[0], q.p[1]]), bodies: bucketsOf(bodies, B => B.b), wires: bucketsOf(wires, o => o.bb) };
    const caches = plan.chains.map(() => ({}));
    // the others (view: their pieces, by stretch) the same as before where a route looked (region), if anywhere
    const sameNear = (view, before, region) => !region || view.every((v, j) => !v || samePieces(v, before[j]) || !v.concat(before[j]).some(o => bbHit(o.bb, region, 1e-3)));
    const memo = plan.chains.map(() => []);           // the routes found for each stretch, with the others it saw
    // would the wire of stretch ch, ending at the point that stays (C[0]), join wiring of another net there that its
    // corner there does not: only corners were there, and something of another net is there now?
    // (view: the other stretches as they lie now)
    const endJoins = (ch, view) => plan.augOf(ch.cover[0].w).req[ch.cover[0].x] === 'corner' && !freeAt(ch.C[0], ch.net, { base, mid, pins: [], bodies: [], wires: [].concat(...view.filter(Boolean)) });
    // the points of the wire after the point that stays, along what is kept of it (not another stretch's), up to T on
    // it, where nothing is attached between that point and T (null: T is not so on it): what the wire gives up when it
    // ends at T instead of at that point
    const givenUp = (ch, T) => {
      const cv = ch.cover[0], s = cv.side === 0 ? 1 : -1, k = plan.keptOf.get(cv.w), A = plan.augOf(cv.w), out = [];
      if (!k || cv.x < k[0] || cv.x > k[1]) return null;
      for (let i = cv.x; i + s >= k[0] && i + s <= k[1]; i += s) {
        if (onClosed(T, A.pts[i], A.pts[i + s])) return out.concat([T.slice()]);
        if (A.node[i + s]) return null;
        out.push(A.pts[i + s].slice());
      }
      return null;
    };
    // the same where what was attached there all moved (ch.bare) and wiring of another net is there now: the wire need
    // not reach that point, so it ends at T instead, where T is on the wire after that point with nothing attached
    // between them (see givenUp: on the piece after that point, or further on; an end at that point would join that
    // wiring all the same), and the new wire to what moved off that point starts from a free point of the wire (see the
    // bridges), when that went off the part given up (and so did what a stretch from the wire's other end goes to: that
    // one may reach it along the wire)
    const endsShort = (ch, T) => {
      const Q = ch.bare ? givenUp(ch, T) : null;
      if (!Q) return false;
      if (freeAt(ch.C[0], ch.net, { base, mid, pins: [], bodies: [], wires: [] })) return false;
      const G = [ch.C[0]].concat(Q);
      if (plan.chains.some((o, j) => o !== ch && o.cover[0].w === ch.cover[0].w && Ts[j] && !same(Ts[j], T) && onLine(G, Ts[j]))) return false;
      return plan.bridges.every(b => {
        if (!same(b.at, ch.C[0])) return true;
        const X = awayOf(b);
        return same(X, T) || !onLine(G, X);
      });
    };
    // where what was attached at the point that stays all moved (ch.bare) and a corner of wiring of another net is on
    // that point now (a moved wire's, say), a wire that turns there would join that wiring, and the routing does not
    // see what is on the point a path starts from: the stretch starts from the free point of the piece after that point
    // nearest to it instead (the old path then runs on from there through the point: the new path may leave it before
    // the point, giving the point up, or after it), when what moved off the point did not go onto the piece between
    // them; the new wire to that starts from a free point of the wire (see the bridges). null: from C[0]
    const offAt = plan.chains.map(ch => {
      const cv = ch.cover[0], j = cv.side === 0 ? cv.x + 1 : cv.x - 1, k = plan.keptOf.get(cv.w), p = ch.C[0];
      if (!ch.bare || !k || Math.min(cv.x, j) < k[0] || Math.max(cv.x, j) > k[1]) return null;
      const obS = { base, mid, pins: [], bodies: [], wires: [] };
      if (!near(obS, 'wires', [p[0], p[1], p[0], p[1]], 1e-6).some(o => otherNet(o.net, ch.net, p) && isCornerOf(o.pts, p))) return null;
      const B = plan.augOf(cv.w).pts[j], S = attachPoint([p, B], p, ch.net, obS), b = plan.bridges.find(x => same(x.at, p));
      if (!b || same(S, p) || same(S, B)) return null;
      const X = awayOf(b);
      return same(X, S) || !onClosed(X, p, S) ? S : null;
    });
    const routeAll = order => {
      const routes = new Array(N).fill(null), seen = new Array(N).fill(null);
      for (let pass = 0; pass < (N > 1 ? 2 : 1); pass++) {
        for (const i of order) {
          const ch = plan.chains[i], C = ch.C, p0 = C[C.length - 1], T = Ts[i];
          const view = plan.chains.map((x, j) => (j === i ? null : routes[j] ? routes[j].pieces : oldPieces[j]));
          // routed before among the same others where it looked (the others changed elsewhere, if at all): the same
          if (routes[i] && sameNear(view, seen[i], routes[i].region)) continue;
          let r;
          if (same(T, p0)) r = { still: true, pieces: oldPieces[i], region: null };
          else {
            let best;
            // T on what stays of the wire beyond the point that stays: joined there already; where the two would not
            // join so (the moved wire's corner or middle on that wire's middle), that wire is cut at T (two ends there).
            // The wire then ends at the point that stays, where it went on before: where only corners met there (they
            // join only each other) and wiring of another net passes it now, an end there would join that wiring, so
            // the stretch is routed as any other (the point stays a point of the wire); where nothing that stays needs
            // the point (see endsShort), the wire ends at T instead
            if (same(T, C[0]) || (onLine(ch.rest, T) && !endJoins(ch, view) && !endsShort(ch, T))) best = { d: 0, tail: [], r: [C[0]], k: 0, region: null, cutAt: same(T, C[0]) || joins(Tk[i], touchOf({ pts: ch.rest }, T) || 'mid') ? null : T };
            else if (onLine(ch.rest, T) && endsShort(ch, T)) { const Q = givenUp(ch, T); best = { d: 0, tail: Q, r: [C[0]].concat(Q), k: 0, region: null, cutAt: null, short: true }; }
            else {
              const e = memo[i].find(e => sameNear(view, e.view, e.best.region));
              if (e) best = e.best;
              else {
                const others = [];
                for (const v of view) if (v) others.push(...v);
                const S = offAt[i], ob = { base, mid, pins: [], bodies: [], wires: others }, allow = [lin(p0, ch.dirP0), leadOf(ch.lead, T)].filter(Boolean);
                // a path that leaves the point that stays back along what stays of its wire, past its far end, takes
                // that piece in: the wire then ends at the point. Where an end there would join wiring of another net
                // that its corner there does not (see endJoins), no path may leave it that way, as if it went back over
                // it (the paths tried then differ: kept apart)
                const shut = !S && !!ch.back && endJoins(ch, view), cache = shut ? caches[i].shut || (caches[i].shut = {}) : caches[i];
                cache.view = view;
                if (!S) best = bestRoute(C, T, ch.net, ob, allow, shut ? { d: ch.back.d, l: Infinity } : ch.back, cache);
                else {
                  // (from S: a path that leaves the old path at S gives the point up; one that leaves it later passes it)
                  const l = Math.abs(S[0] - C[0][0]) + Math.abs(S[1] - C[0][1]);
                  const b = bestRoute([S].concat(C), T, ch.net, ob, allow, ch.back && { d: ch.back.d, l: ch.back.l - l }, caches[i]);
                  best = b.d > 0 ? Object.assign({}, b, { d: b.d - 1 }) : Object.assign({}, b, { off: S });
                }
                memo[i].push({ view, best });
              }
            }
            r = { best, k: coverAt(ch, best.d), region: best.region };
            r.pieces = canonOf(i, piecesOf(ch, r));
          }
          routes[i] = r;
          seen[i] = view;
        }
      }
      return routes;
    };
    const total = rs => rs.reduce((s, r) => s + (r.still ? 0 : r.best.k), 0);
    let routes = routeAll(plan.chains.map((ch, i) => i));
    // a stretch hemmed in (through a body, or worse): the others may have taken its way; routed first it may find one
    let w = -1;
    routes.forEach((r, i) => { if (!r.still && r.best.k >= 15 && (w < 0 || r.best.k > routes[w].best.k)) w = i; });
    if (N > 1 && w >= 0) {
      const alt = routeAll([w].concat(plan.chains.map((ch, i) => i).filter(i => i !== w)));
      if (total(alt) < total(routes) - 1e-9) routes = alt;
    }
    // where a stretch keeps two of its wires end to end (it leaves its old path past their joint), the joint stays: two
    // wire ends there join whatever passes it, so where wiring of another net now passes it the stretch leaves the old
    // path at the start of the first of those wires instead (one wire, no ends there; the same path)
    for (let i = 0; i < N; i++) {
      const ch = plan.chains[i], r = routes[i];
      if (r.still || !r.best.d) continue;
      const others = [];
      routes.forEach((x, j) => { if (j !== i) others.push(...x.pieces); });
      const obJ = { base, mid, pins: [], bodies: [], wires: others };
      for (let j = 0; j < r.k; j++) {
        const X = ch.C[ch.cover[j].c1];
        if (freeAt(X, ch.net, obJ)) continue;
        const d = ch.cover[j].c0, C = ch.C;
        r.best = Object.assign({}, r.best, { d, tail: C.slice(d + 1, r.best.d + 1).map(p => p.slice()).concat(r.best.tail) });
        r.k = coverAt(ch, d);
        r.pieces = piecesOf(ch, r);
        r.pieces.bb = r.pieces.length ? r.pieces.map(o => o.bb).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : [Infinity, Infinity, -Infinity, -Infinity];
        break;
      }
    }
    for (let i = 0; i < N; i++) {
      const ch = plan.chains[i], r = routes[i];
      wires.push(...r.pieces);
      if (r.still) continue;
      // the wires up to where the new path leaves the old one stay; that one takes the new path; the rest go
      const cv = ch.cover[r.k], P = (r.best.off ? [r.best.off.slice()] : ch.C.slice(cv.c0, r.best.d + 1)).concat(r.best.tail);
      // (a stretch that ends short gives up the point that stays: its wire ends at T; so does one that leaves the
      // piece after that point before it: see offAt. Where T is further on, it gives up the points of the wire up to
      // the piece T is on too: see givenUp)
      const back = r.best.short ? r.best.tail.length - 1 : 0;
      opFor(cv.w)[cv.side] = { x: cv.side === 0 ? cv.x + back : cv.x - back, P: P.slice(back), req: same(P[P.length - 1], Ts[i]) ? { p: Ts[i], kind: r.best.short ? 'end' : reqOf[Tk[i]] || 'any' } : null, short: !!r.best.short || !!r.best.off };
      for (let j = r.k + 1; j < ch.cover.length; j++) gone.add(ch.cover[j].w);
      if (r.best.cutAt) { if (!cutsAt.has(cv.w)) cutsAt.set(cv.w, []); cutsAt.get(cv.w).push({ p: r.best.cutAt, id: ch.cutId || (ch.cutId = SE.uid ? SE.uid('w') : 'w' + i) }); }
    }
    // the new wires from the points that stay are routed among these (the pins and bodies from their buckets)
    const obB = { base, mid: { pins: mid.pins, bodies: mid.bodies, wires: bucketsOf([], o => o.bb) }, pins: [], bodies: [], wires };
    // a point of wire w where only moving pins and wire ends were attached, which all leave it, while wiring of another
    // net lies on it now: the new wire to them starts from the free point of w nearest to it (see the bridges below),
    // so the point need not stay on w (where w can go on from it no other way, it would turn back on itself there).
    // K: what w keeps of its old path. Where they went onto that, they are on w still, and the point stays; a part of
    // the old path that a stretch gave up is no longer w's (where they went onto it, the new wire goes to them)
    const leftAt = (w, p, K) => {
      const b = plan.bridges.find(x => same(x.at, p));
      if (!b || b.fixed.length !== 1 || b.fixed[0].w !== w || b.fixed[0].kind === 'end' || cutsAt.has(w) || !b.movers.every(x => x.kind === 'pin' || x.kind === 'end')) return false;
      const T = awayOf(b);
      return !same(T, b.at) && !onLine(K, T) && !freeAt(p, b.net, obB);
    };
    for (const [w, op] of ops) {
      if (gone.has(w)) continue;
      const aug = plan.augOf(w), A = aug.pts, n = A.length;
      const x0 = op[0] ? op[0].x : 0, x1 = op[1] ? op[1].x : n - 1;
      const pts = (op[0] ? op[0].P.slice().reverse() : [A[0]]).concat(A.slice(x0 + 1, x1), op[1] ? op[1].P : [A[n - 1]]);
      // the points where something stays attached stay on the wire, as they must (see reqAt), and so do the new ends
      // on what moved; the rest is tidied
      // (a stretch that ends short gives up the point that stays: see endsShort)
      const req = [], left = [], K = A.slice(x0, x1 + 1);
      for (let i = x0; i <= x1; i++) {
        if (!aug.req[i] || (op[0] && op[0].short && i === x0) || (op[1] && op[1].short && i === x1)) continue;
        (leftAt(w, A[i], K) ? left : req).push({ p: A[i], kind: aug.req[i] });
      }
      for (const s of [0, 1]) if (op[s] && op[s].req) req.push(op[s].req);
      w.pts = tidy(pts, req.concat(left));
      // without the points left (see leftAt), if the new wires find a free point on it to start from
      if (left.length) {
        const Q = tidy(pts, req), net = plan.netOf('w:' + w.id);
        if (Q.length >= 2 && left.every(r => onLine(Q, attachPoint(Q, r.p, net, obB)))) w.pts = Q;
      }
      if (w.pts.length < 2) gone.add(w);
    }
    // the wires cut where a stretch ends on their middle: the part beyond the cut is a wire of its own
    for (const [w, list] of cutsAt) {
      if (gone.has(w)) continue;
      for (const { p, id } of list) {
        const P = w.pts;
        let k = -1;
        for (let j = 1; j < P.length - 1 && k < 0; j++) if (same(P[j], p)) k = j;
        let a, b;
        if (k > 0) { a = P.slice(0, k + 1); b = P.slice(k); }
        else for (let j = 0; j < P.length - 1 && !a; j++) if (onSegment(p, P[j], P[j + 1])) { a = P.slice(0, j + 1).concat([p.slice()]); b = [p.slice()].concat(P.slice(j + 1)); }
        if (!a) continue;
        w.pts = a.map(q => q.slice());
        const w2 = Object.assign(JSON.parse(JSON.stringify(w)), { id, pts: b.map(q => q.slice()) });
        doc.items.splice(doc.items.indexOf(w) + 1, 0, w2);
        plan.added.push(w2);
        wires.push({ pts: w2.pts, net: plan.netOf('w:' + w.id), bb: bboxOf(w2.pts), fixed: true, w: w2 });
      }
    }
    if (gone.size) { doc.items = doc.items.filter(i => !gone.has(i)); plan.removed.push(...gone); }
    // new wires from the points that stay to where the moving things went (routed among obB)
    for (const b of plan.bridges) {
      let T = awayOf(b).slice(), Tl = null;
      if (b.movers.every(x => x.kind === 'mid' || x.kind === 'corner')) {
        // only moved wires were there: nothing to add for one that still passes the point, joining what stays there;
        // to each other a new wire goes, to the point that went with it on the wire (or the nearest free one)
        // (a held wiring that is gone passes nothing: the new wire goes to where the point went)
        // (the wires of one held wiring share its path: one path, counted once)
        const Ws = [...new Set([...new Set(b.movers.map(x => x.w))].map(w => (finalOf.has(w) ? finalOf.get(w) : w.pts)))].filter(Boolean);
        const away = Ws.filter(W => { const t = touchOf({ pts: W }, b.at); return !(t && (!b.fixed.length || b.fixed.some(f => joins(f.kind, t)))); });
        if (Ws.length && !away.length) continue;
        if (away.length) Tl = away.map(W => attachPoint(W, T, b.net, ob));
        else { const g = b.movers.map(x => goneAt.get(x.w)).find(Boolean); if (g) T = g.slice(); }
      } else if (same(T, b.at)) continue;
      // it slid along a wire of its net that stays: still on it, and so is what stays there (joined to that wire
      // there, as the whole wire is now: what is kept of a stretched one may end there while the wire goes on; and as
      // netsOf joins them: a point inside a slanted segment of it is on it, but not joined to it)
      else if (near(ob, 'wires', bboxOf([T, b.at]), 1e-6).some(o => o.fixed && o.w && !o.piece && !o.bridge && !gone.has(o.w) && o.net === b.net && onLine(o.pts, T) && onLine(o.pts, b.at) &&
          touchOf(o.w, T) && touchOf(o.w, b.at) && b.fixed.every(f => f.w === o.w || joins(f.kind, touchOf(o.w, b.at))))) continue;
      // each point once (moved wires that went the same way meet there: one new wire joins them all)
      const targets = (Tl || [T]).filter((p, k, a) => a.findIndex(q => same(q, p)) === k);
      // where wiring of another net now lies on the point that stays (a moved wire passes it, which the corners or
      // middles of the wires that stay there do not join, but an end of the new wire would), the new wire starts from
      // the free point of a wire that stays there nearest to it instead: one start for the corners there (they join
      // each other), one for each wire whose middle is there (it joins nothing else there)
      let starts = [b.at];
      if (b.fixed.length && b.fixed.every(f => f.w && (f.kind === 'corner' || f.kind === 'mid')) && !freeAt(b.at, b.net, obB)) {
        const live = b.fixed.filter(f => !gone.has(f.w) && doc.items.includes(f.w)), cw = live.find(f => f.kind === 'corner');
        const ws = [...new Set((cw ? [cw.w] : []).concat(live.filter(f => f.kind === 'mid').map(f => f.w)))];
        if (ws.length) starts = ws.map(w => attachPoint(w.pts, b.at, b.net, obB));
      }
      // a new wire from the first start to each point, and from each other start to the first point
      const legs = targets.map(T => [starts[0], T]).concat(starts.slice(1).map(A => [A, targets[0]]));
      legs.forEach(([A, T], k) => {
        if (same(T, b.at) || same(T, A)) return;
        const best = bestRoute([A.slice()], T, b.net, obB, [leadOf(b.lead, T)].filter(Boolean));
        if (!best || best.r.length < 2) return;
        // the same id at every step of a drag (the first new wire has the bridge's)
        const id = k === 0 ? b.id : ((b.more || (b.more = []))[k] || (b.more[k] = SE.uid ? SE.uid('w') : b.id + '-' + k));
        const w = { t: 'wire', id, pts: best.r };
        if (b.style) { if (b.style.color) w.color = b.style.color; if (b.style.w) w.w = b.style.w; if (b.style.dash) w.dash = true; }
        const gs = groupsAtEnds(doc, w.pts, i => !i.locked && !plan.moving.has(i.id));
        if (gs.length) w.grp = gs;                     // between two things of a group: in the group
        // not under what its ends' things were brought in front of
        const bb = bboxOf(w.pts), up = doc.items.filter(i => i.z > LEVEL.wire && bbHit(bounds(doc, i) || [Infinity, Infinity, -Infinity, -Infinity], bb, 0));
        if (up.length) {
          // over the things near it that were brought forward and are under the topmost thing at its ends
          const L = drawOrder(doc.items), ends = [w.pts[0], w.pts[w.pts.length - 1]];
          const top = L.reduce((n, i, j) => (ends.some(p => (i.t === 'wire' ? i.pts.length >= 2 && touchOf(i, p) : pinned(i) && pinsOf(doc, i).some(q => same(q, p)))) ? j : n), -1);
          const zs = up.filter(i => L.indexOf(i) < top).map(i => i.z);
          if (zs.length) w.z = Math.max(...zs);
        }
        doc.items.push(w);
        plan.added.push(w);
        wires.push({ pts: w.pts, net: b.net, bb: bboxOf(w.pts), fixed: true, bridge: true });
      });
    }
    return plan;
  }
  function dedupe(pts) {
    const out = [];
    for (const p of pts) if (!out.length || !same(out[out.length - 1], p)) out.push([p[0], p[1]]);
    return out;
  }

  // ------------------------------------------------------------ transforms of items
  function translate(it, d) {
    switch (it.t) {
      case 'part': case 'shape': case 'text': case 'box': case 'image': it.x += d[0]; it.y += d[1]; break;
      case 'wire': it.pts = it.pts.map(p => [p[0] + d[0], p[1] + d[1]]); break;
      case 'arrow': it.a = [it.a[0] + d[0], it.a[1] + d[1]]; it.b = [it.b[0] + d[0], it.b[1] + d[1]]; break;
    }
  }
  // Turn a point a quarter clockwise (k = 1) about c, or mirror it (k = 'h' about the vertical, 'v' the horizontal).
  function turnPoint(p, c, k) {
    const x = p[0] - c[0], y = p[1] - c[1];
    if (k === 'h') return [c[0] - x, c[1] + y];
    if (k === 'v') return [c[0] + x, c[1] - y];
    return [c[0] - y, c[1] + x];
  }
  const SIDE_TURNED = { h: { left: 'right', right: 'left' }, v: { above: 'below', below: 'above' }, r: { right: 'below', below: 'left', left: 'above', above: 'right' } };
  function turnItem(doc, it, c, k) {
    switch (it.t) {
      case 'part': case 'shape': {
        const p = turnPoint([it.x, it.y], c, k);
        it.x = p[0]; it.y = p[1];
        const r = it.r || 0;
        if (k === 'h') { it.r = (4 - r) % 4; it.m = !it.m; }
        else if (k === 'v') { it.r = (6 - r) % 4; it.m = !it.m; }
        else it.r = (r + 1) % 4;
        it.lo = null;     // the labels go back to their place beside the part
        if (it.ls && it.ls !== 'in') it.ls = SIDE_TURNED[k === 'h' || k === 'v' ? k : 'r'][it.ls] || it.ls;     // (on the same side of the part as before)
        it.vo = null;
        break;
      }
      case 'wire': it.pts = it.pts.map(p => turnPoint(p, c, k)); break;
      case 'arrow': it.a = turnPoint(it.a, c, k); it.b = turnPoint(it.b, c, k); break;
      case 'text': { const p = turnPoint([it.x, it.y], c, k); it.x = p[0]; it.y = p[1]; break; }
      case 'box': {
        const p1 = turnPoint([it.x, it.y], c, k), p2 = turnPoint([it.x + it.w, it.y + it.h], c, k);
        it.x = Math.min(p1[0], p2[0]); it.y = Math.min(p1[1], p2[1]);
        it.w = Math.abs(p2[0] - p1[0]); it.h = Math.abs(p2[1] - p1[1]);
        if (it.form === 'triangle') {
          const r = quarter(it), to = (k === 'h' ? 4 - r : k === 'v' ? 6 - r : r + 1) % 4;
          if (to) it.r = to; else delete it.r;
        }
        break;
      }
      case 'image': {     // logos and pictures keep their orientation: only their place turns
        const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
        const p = turnPoint([cx, cy], c, k);
        it.x = p[0] - it.w / 2; it.y = p[1] - it.h / 2;
        break;
      }
    }
  }

  // ------------------------------------------------------------ the page
  // The page in mm: [x, y, w, h]. 'fit' and the column widths wrap the drawing (bbox in mm) with the margin.
  function pageRect(doc, bboxMm) {
    const pg = doc.page || {};
    const m = +pg.margin || 0;
    const b = bboxMm || [0, 0, 100, 70];
    const def = SE.schemes.PAGES.find(p => p.id === pg.size) || SE.schemes.PAGES[0];
    let w, h;
    if (def.id === 'fit') return [b[0] - m, b[1] - m, b[2] - b[0] + 2 * m, b[3] - b[1] + 2 * m];
    if (def.id === 'custom') { w = +pg.w || 100; h = +pg.h || 100; return [0, 0, w, h]; }
    w = def.w; h = def.h;
    if (h == null) {             // a figure width: the height wraps the drawing
      const hh = b[3] - b[1] + 2 * m;
      return [b[0] - m, b[1] - m, w, hh];
    }
    if (pg.orient === 'landscape') [w, h] = [h, w];
    return [0, 0, w, h];
  }

  SE.model = {
    pinned, LABEL_SIDES,
    FORMAT, VERSION, newDoc, migrate, cleanItems, cleanSymbols, byId, pinsOf, bounds, simplify, onSegment, moveEnd, moveSegment,
    junctions, looseEnds, missedEnds, freePins, pinOut, endsAt, translate, turnPoint, turnItem, pageRect, isH, isV,
    followPlan, followApply, followRestore, followCuts, netsOf, pathCost,
    LEVEL, levelOf, drawOrder, restack,
    SHAPES, shapeItem, corners, inBox, boxMid,
    pickOf, pickInto, pickBand, groupAround, groupsIn, groupsToOpen, canGroup, group, ungroup, groupsKept, renewGroups, groupsAtEnds, tidyGroups,
  };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
