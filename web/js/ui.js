// Palette, properties panel, settings, dialogs.
(function (SE) {
  'use strict';
  const E = SE.ed, M = SE.model, G = SE.G, f = SE.f, esc = SE.esc;
  const $ = id => document.getElementById(id);
  const UI = SE.ui = {};

  // ------------------------------------------------------------ app settings (this PC)
  const DEFAULTS = {
    theme: 'auto',              // auto | light | dark
    workspace: '',              // colour around the page; '' = the theme's
    darkPaper: false,           // show the page dark (inverted) in the editor; exports are not affected
    autoUpdate: 'pull',         // symbol library: pull | ask | off
    appUpdates: 'notify',       // the editor's own releases: 'notify' (at start and twice a day) or 'off'
    newScheme: 'sheet', newFont: 'sans-serif', newFontSize: SE.STYLE.font, newPage: 'Letter', newBackground: '@paper',
    pngDpi: 300,
    v: 2,                       // the settings' form: 2 since new drawings start on US Letter
  };
  UI.settings = Object.assign({}, DEFAULTS);
  try {
    const saved = JSON.parse(localStorage.getItem('se:settings') || '{}');
    // Settings saved before hold every setting, the old default page (fitted to the drawing) among them: new drawings
    // now start on US Letter, but on a page chosen there.
    if (!saved.v && saved.newPage === 'fit') delete saved.newPage;
    Object.assign(UI.settings, saved, { v: DEFAULTS.v });
  } catch (e) { /* defaults */ }
  UI.saveSettings = () => { try { localStorage.setItem('se:settings', JSON.stringify(UI.settings)); } catch (e) { /* ok */ } };
  UI.applySettings = () => {
    const s = UI.settings;
    document.documentElement.dataset.theme = s.theme;
    $('canvas').style.background = s.workspace || '';
    const dark = s.theme === 'dark' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    $('canvas').classList.toggle('darkpaper', !!s.darkPaper && dark);
  };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => UI.applySettings());

  UI.toast = (msg, ms) => {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
    // one column at the bottom, the newest lowest, the ones still shown over it; the same words only once
    let col = $('toasts');
    if (!col) { col = document.createElement('div'); col.id = 'toasts'; document.body.appendChild(col); }
    for (const o of [...col.children]) if (o.textContent === t.textContent) o.remove();
    col.appendChild(t);
    setTimeout(() => t.remove(), ms || 2600);
    return t;
  };

  // ------------------------------------------------------------ palette
  // A symbol's tile: one scale for all (a square of at least 6 grid steps around the symbol's middle), so that a small
  // terminal stays small and a framed symbol looks no bolder than a tall one; fit: framed on the symbol alone.
  const tileSvg = (s, fit) => {
    const b = s.box, p = 0.4;
    const w = (b[2] - b[0]) * G, h = (b[3] - b[1]) * G;
    let vb;
    if (fit) vb = [b[0] * G - p, b[1] * G - p, w + 2 * p, h + 2 * p];
    else {
      const S = Math.max(w, h, 6 * G) + 2 * p, cx = (b[0] + b[2]) / 2 * G, cy = (b[1] + b[3]) / 2 * G;
      vb = [cx - S / 2, cy - S / 2, S, S];
    }
    return `<svg viewBox="${vb.map(f).join(' ')}" xmlns="http://www.w3.org/2000/svg">${s.markup}</svg>`;
  };
  // Words engineers type that the sheet's names do not use: [names it applies to, its extra words].
  const KEYWORDS = [
    [/^voltage source(?! ac)|^battery/, 'dc vdc supply source'],
    [/^voltage source ac|^grid|^generator/, 'ac mains supply'],
    [/^gnd/, 'ground earth gnd'],
    [/mosfet|^gan|^bidirectional gan|generic n p mos/, 'nmos pmos n-channel p-channel fet switch transistor'],
    [/^igbt/, 'switch transistor'],
    [/^npn|^pnp|^phototransistor/, 'bjt bipolar transistor'],
    [/^opamp|^ota/, 'opamp op-amp operational amplifier comparator'],
    [/^gain/, 'amplifier'],
    [/^terminal/, 'node dot junction connection pin port'],
    [/measurement/, 'meter voltmeter ammeter sensor probe'],
    [/^inductor/, 'choke coil'],
    [/^capacitor/, 'cap condenser'],
    [/^transformer/, 'xfmr trafo'],
    [/diode|^schottky|^led/, 'rectifier'],
    [/^load/, 'resistor'],
    [/^switch|^opener|^relay/, 'breaker contact'],
    [/^opto/, 'isolator optocoupler'],
    [/^dc ac/, 'inverter converter'], [/^ac dc/, 'rectifier converter'], [/^dc dc|^ac ac|converter block/, 'converter'],
  ];
  const wordsOf = q => q.toLowerCase().replace(/\bop[\s-]+amps?\b/g, 'opamp').split(/[\s,]+/).filter(Boolean);
  // How well a symbol matches every word of a search: 2 for each word in its name or its extra words, 1 in its group
  // only; 0 when a word is in none of them.
  function score(s, words) {
    const name = s.name.toLowerCase(), group = s.group.toLowerCase();
    const extra = KEYWORDS.filter(([re]) => re.test(name)).map(k => k[1]).join(' ');
    let n = 0;
    for (const w of words) {
      if (name.includes(w) || extra.split(' ').some(x => x.startsWith(w)) || s.id.toLowerCase() === w) n += 2;
      else if (group.includes(w)) n += 1;
      else return 0;
    }
    return n;
  }
  UI.searchScore = score;
  UI.tileSvg = tileSvg;
  // An example's picture, as an image (one element, however many parts it has).
  function exampleImg(ex) {
    if (!ex.img) {
      const d = SE.model.newDoc();
      d.items = ex.items.map((it, i) => Object.assign({ id: 'x' + i }, it));
      for (const s of ex.syms) d.symbols[s] = (ex.symbols && ex.symbols[s]) || E.lib.byId[s];
      // framed on what it draws, labels included
      const b = SE.exporter.measure(d) || [0, 0, ex.w * G, ex.h * G], p = 0.5 * G;
      const vb = [b[0] - p, b[1] - p, b[2] - b[0] + 2 * p, b[3] - b[1] + 2 * p].map(f).join(' ');
      ex.img = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${SE.render.items(d, 'export')}</svg>`);
    }
    return ex.img;
  }
  function buildPalette() {
    const lib = E.lib, q = $('search').value.trim().toLowerCase();
    const groups = $('groups');
    // the groups open as they were; a search opens all it finds, so those open before it are kept when it starts, and
    // open again when it is cleared (a search that found nothing shows none: those before it then)
    const had = [...groups.querySelectorAll('details')];
    const now = had.length && !lastQ ? new Set(had.filter(d => d.open).map(d => d.dataset.g)) : lastOpen;
    if (q && !lastQ) beforeSearch = now;
    const open = !q && lastQ && beforeSearch ? beforeSearch : now;
    if (!q) beforeSearch = null;
    lastOpen = open; lastQ = q;
    const first = !groups.children.length;
    groups.textContent = '';
    // The sheet's worked examples: a circuit to start from (built when the group is first opened)
    const exq = q && SE.examples ? SE.examples.TABLE.filter(t => (t[1] + ' example circuit topology').toLowerCase().includes(q)).map(t => t[0]) : null;
    if (SE.examples && (!q || exq.length)) {
      const d = document.createElement('details');
      d.className = 'grp'; d.dataset.g = 'Examples';
      d.open = !!q || open.has('Examples');
      d.innerHTML = `<summary>Examples <span class="hint">${exq ? exq.length : SE.examples.TABLE.length}</span></summary><div class="tiles examples"></div>`;
      const fill = () => {
        const box = d.querySelector('.tiles');
        if (box.children.length) return;
        const list = E.examples().filter(x => !exq || exq.includes(x.id));
        d.querySelector('summary .hint').textContent = list.length;
        box.innerHTML = list.map(x => `<div class="tile${x.w / Math.max(1, x.h) > 2.2 ? ' wide' : ''}" draggable="true" tabindex="-1" role="button" data-ex="${esc(x.id)}" title="${esc(x.name)}: click to add it beside the drawing, or drag it where you want it"><img alt="" draggable="false" src="${exampleImg(x)}"><span>${esc(x.name)}</span></div>`).join('') || '<p class="hint">No examples in this library.</p>';
        rove(box);
      };
      if (d.open) fill();
      d.addEventListener('toggle', () => { if (d.open) fill(); });
      groups.appendChild(d);
    }
    // Basic shapes: at the top; in a search after the symbols (Enter takes the first tile, and "tri" means a triac),
    // unless a word of it is a shape's name
    const shapes = M.SHAPES.filter(s => !q || wordsOf(q).every(w => (s.name + ' ' + s.words + ' basic shapes').toLowerCase().includes(w)));
    const addShapes = () => {
      if (!shapes.length) return;
      const d = document.createElement('details');
      d.className = 'grp'; d.dataset.g = 'Basic shapes';
      d.open = !!q || open.has('Basic shapes') || first;
      d.innerHTML = `<summary>Basic shapes <span class="hint">${shapes.length}</span></summary><div class="tiles${q ? ' named' : ''}">` + shapes.map(s => {
        const it = M.shapeItem(s.id, [0, 0]), S = 11 * G;
        return `<div class="tile${E.place && E.place.shape === s.id ? ' armed' : ''}" draggable="true" tabindex="-1" role="button" data-shape="${s.id}" title="${s.name}" aria-label="${s.name}"><svg viewBox="${[-S / 2, -S / 2, S, S].map(f).join(' ')}" xmlns="http://www.w3.org/2000/svg">${SE.render.box(M.newDoc(), Object.assign(it, { sw: 0.4 }), 'export')}</svg>${q ? `<span>${s.name}</span>` : ''}</div>`;
      }).join('') + '</div>';
      rove(d.querySelector('.tiles'));
      groups.appendChild(d);
    };
    const named = !q || wordsOf(q).some(w => shapes.some(s => s.name.toLowerCase().split(' ').includes(w)));
    if (named) addShapes();
    // symbols: every word of the search in the name, the extra words or the group; the best matches first, and their
    // names under them
    const by = new Map(), words = wordsOf(q), rank = new Map();
    for (const s of lib.symbols) {
      const n = q ? score(s, words) : 1;
      if (!n) continue;
      rank.set(s, n);
      if (!by.has(s.group)) by.set(s.group, []);
      by.get(s.group).push(s);
    }
    let found = [...by];
    if (q) {
      for (const [, list] of found) list.sort((a, b) => rank.get(b) - rank.get(a));
      found.sort((a, b) => rank.get(b[1][0]) - rank.get(a[1][0]));
    }
    for (const [g, list] of found) {
      const d = document.createElement('details');
      d.className = 'grp'; d.dataset.g = g;
      d.open = !!q || open.has(g) || (first && ['Passive', 'Diodes and thyristors', 'Transistors', 'Sources and loads', 'Connections'].includes(g));
      d.innerHTML = `<summary>${esc(g)} <span class="hint">${list.length}</span></summary><div class="tiles${q ? ' named' : ''}"></div>`;
      const fill = () => {
        const box = d.querySelector('.tiles');
        if (box.children.length) return;
        box.innerHTML = list.map(s => `<div class="tile${E.place && E.place.id === s.id ? ' armed' : ''}" draggable="true" tabindex="-1" role="button" data-sym="${esc(s.id)}" title="${esc(s.name)}" aria-label="${esc(s.name)}">${tileSvg(s)}${q ? `<span>${esc(s.name)}</span>` : ''}</div>`).join('');
        rove(box);
      };
      if (d.open) fill();
      d.addEventListener('toggle', () => { if (d.open) fill(); });
      groups.appendChild(d);
    }
    if (!named) addShapes();
    // The sheet's drawings that are not symbols: lab equipment, waveforms and plots, hardware, energy icons, ladder
    // logic (built when a group is first opened)
    if (SE.drawings) for (const g of SE.drawings.GROUPS) {
      const rows = SE.drawings.TABLE.filter(t => t[2] === g && (!q || (t[1] + ' ' + g + ' drawing').toLowerCase().includes(q)));
      if (!rows.length) continue;
      const ids = new Set(rows.map(t => 'd:' + t[0]));
      const d = document.createElement('details');
      d.className = 'grp'; d.dataset.g = g;
      d.open = !!q || open.has(g);
      d.innerHTML = `<summary>${esc(g)} <span class="hint">${rows.length}</span></summary><div class="tiles pics"></div>`;
      const fill = () => {
        const box = d.querySelector('.tiles');
        if (box.children.length) return;
        const list = E.drawings().filter(x => ids.has(x.id));
        d.querySelector('summary .hint').textContent = list.length;
        box.innerHTML = list.map(x => `<div class="tile${x.w / Math.max(1, x.h) > 2.6 ? ' wide' : ''}" draggable="true" tabindex="-1" role="button" data-ex="${esc(x.id)}" title="${esc(x.name)}: click to add it beside the drawing, or drag it where you want it"><img alt="${esc(x.name)}" draggable="false" src="${exampleImg(x)}"></div>`).join('') || '<p class="hint">No drawings in this library.</p>';
        rove(box);
      };
      if (d.open) fill();
      d.addEventListener('toggle', () => { if (d.open) fill(); });
      groups.appendChild(d);
    }
    // Amca logos (vector; any colour in the properties)
    const logos = (SE.LOGO_PRESETS || []).filter(([k, c, cn]) => !q || ('amca logo brand ' + SE.LOGOS[k].name + ' ' + cn).toLowerCase().includes(q));
    if (logos.length) {
      const d = document.createElement('details');
      d.className = 'grp'; d.dataset.g = 'Amca logos';
      d.open = !!q || open.has('Amca logos');
      d.innerHTML = `<summary>Amca logos <span class="hint">${logos.length}</span></summary><div class="tiles logos">` + logos.map(([k, c, cn]) => {
        const L = SE.LOGOS[k];
        const light = /^#(fff|faf5ef|ffffff)$/i.test(c);
        return `<div class="tile${light ? ' dark' : ''}${k === 'wordmark' ? ' wide' : ''}" draggable="true" tabindex="-1" role="button" data-logo="${k}|${c}" title="${esc(L.name)}, ${esc(cn)}" aria-label="${esc(L.name)}, ${esc(cn)}">` +
          `<svg viewBox="${f(-0.06 * L.vb[2])} ${f(-0.08 * L.vb[3])} ${f(1.12 * L.vb[2])} ${f(1.16 * L.vb[3])}" xmlns="http://www.w3.org/2000/svg"><g fill="${c}">${L.paths.map(d => `<path d="${d}"/>`).join('')}</g></svg></div>`;
      }).join('') + '</div>';
      rove(d.querySelector('.tiles'));
      groups.appendChild(d);
    }
    if (!groups.children.length) groups.innerHTML = '<p class="hint">No symbol matches. Try a part’s name (MOSFET, inductor), a group (Sources) or a short word (gnd, dc, op amp).</p>';
  }
  let lastOpen = new Set(), lastQ = '', beforeSearch = null;
  UI.buildPalette = buildPalette;
  // One tab stop for a group's tiles (the armed one, or the first); the arrow keys move along them.
  function rove(box) {
    const tiles = [...box.querySelectorAll('.tile')];
    if (!tiles.length) return;
    const cur = tiles.find(t => t.classList.contains('armed')) || tiles[0];
    for (const t of tiles) t.tabIndex = t === cur ? 0 : -1;
  }
  // Arrow keys on a tile: the next one in its group (left, right; up and down by a row), Home and End.
  function moveTile(t, key) {
    const box = t.parentNode, tiles = [...box.querySelectorAll('.tile')], i = tiles.indexOf(t);
    const cols = Math.max(1, Math.round(box.clientWidth / Math.max(1, t.offsetWidth)));
    const j = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - cols, ArrowDown: i + cols, Home: 0, End: tiles.length - 1 }[key];
    const n = tiles[Math.max(0, Math.min(tiles.length - 1, j))];
    if (!n || n === t) return;
    t.tabIndex = -1; n.tabIndex = 0; n.focus();
  }
  function armTile(id) {
    E.setTool('place', { id, r: 0, m: false });
    document.querySelectorAll('.tile').forEach(t => t.classList.toggle('armed', t.dataset.sym === id));
  }
  function armLogo(v) {
    const [logo, color] = v.split('|');
    E.setTool('place', { logo, color });
    document.querySelectorAll('.tile').forEach(t => t.classList.toggle('armed', t.dataset.logo === v));
  }
  function armShape(id) {
    E.setTool('place', { shape: id, r: 0, m: false });
    document.querySelectorAll('.tile').forEach(t => t.classList.toggle('armed', t.dataset.shape === id));
  }
  E.on('tool', t => { if (t !== 'place') document.querySelectorAll('.tile.armed').forEach(n => n.classList.remove('armed')); });
  // A tile: an example goes in at once; a symbol, a shape or a logo arms the placing tool.
  function arm(t) {
    if (t.dataset.ex) { E.insertExample(E.exampleById(t.dataset.ex)); return; }
    if (t.dataset.shape) armShape(t.dataset.shape); else if (t.dataset.logo) armLogo(t.dataset.logo); else armTile(t.dataset.sym);
  }

  // ------------------------------------------------------------ colour picker
  // The scheme's roles that suit each kind of colour (they follow the scheme); the rest of its colours are under More
  // colours. A role an item already has is shown too.
  const ROLES_FOR = {
    line: ['line', 'muted', 'accent'],
    arrow: ['line', 'voltage', 'current'],
    fill: ['fill', 'paper'],
    logo: ['line', 'accent'],
  };
  // Roles under More colours, before the scheme's palette: an arrow's row then fits beside its label.
  const MORE_FOR = { arrow: ['current2', 'current3'] };
  const rolesFor = types => [...new Set([].concat(...[...types].map(t => ROLES_FOR[t === 'arrow' ? 'arrow' : t === 'image' ? 'logo' : 'line'])))];
  const openRows = new Set();          // colour rows whose More colours is open: kept when the panel is drawn anew
  const hex6 = c => /^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? '#' + c.slice(1).replace(/./g, x => x + x) : '#000000';
  // A colour of the drawing for a style attribute (a role's swatch gets the colour the scheme gives it): a drawing file
  // is not trusted, so only what the drawing draws as a colour goes in (SE.schemes.safeColor: '#…', a name, rgb() or
  // hsl()), escaped; anything else, a role's name among them, shows no colour.
  const paint = c => SE.schemes.safeColor(c) && c[0] !== '@' ? esc(c) : '';
  // A row of round swatches: None (where allowed), the roles that suit the item, then More colours (more roles and
  // the scheme's palette, opened under them) and any colour (the native picker). The colour in use is ringed
  // (aria-pressed); the row keeps it in data-cur. opts: none, noneTitle, roles, more (roles under More colours),
  // palette, names, open (the palette always shown, no More button), dflt, label.
  function colorRow(key, value, opts) {
    opts = opts || {};
    const doc = E.doc, sc = SE.schemes.scheme(doc), more = opts.more || [];
    const v = value ? String(value).toLowerCase() : '';
    const open = !!opts.open || openRows.has(key);
    const sw = (cls, val, bg, title, on) => `<button type="button" class="sw${cls}${on ? ' on' : ''}" data-v="${esc(val)}"${paint(bg) ? ` style="background:${paint(bg)}"` : ''} title="${esc(title)}" aria-label="${esc(title)}" aria-pressed="${on}" tabindex="-1"></button>`;
    let s = `<div class="swatches${open ? ' open' : ''}" data-color="${esc(key)}" data-cur="${esc(value || '')}" role="group" aria-label="${esc(opts.label || 'Colour')}">`;
    let known = false;
    if (opts.none) { s += sw(' none', 'none', '', opts.noneTitle || 'None', v === 'none'); known = v === 'none'; }
    const roleTitle = {};
    for (const [r, label] of SE.schemes.ROLES) {
      roleTitle[r] = `${label} (follows the colour scheme)`;
      const on = v === '@' + r;
      if (more.includes(r) || (opts.roles && !opts.roles.includes(r) && !on)) continue;
      known = known || on;
      s += sw('', '@' + r, sc.roles[r], roleTitle[r], on);
    }
    // under More colours: [value, background, title] (a drawing's own palette: its texts only)
    const pal = [].concat(opts.palette || sc.palette || []).filter(c => typeof c === 'string'), names = opts.names || sc.names || {};
    const extra = more.map(r => ['@' + r, sc.roles[r], roleTitle[r]]).concat(pal.map(c => [c, c, names[c] || c]));
    const inPal = extra.find(x => x[0].toLowerCase() === v);
    const palette = () => extra.map(([c, bg, title]) => sw('', c, bg, title, !!v && v === c.toLowerCase())).join('');
    // a short palette shown always (opts.open) goes beside the roles; a colour of a closed palette in use too
    if (opts.open) s += palette();
    else if (inPal && !open) s += sw(' palcur', ...inPal, true);
    known = known || !!inPal;
    s += '<span class="sep" aria-hidden="true"></span>';
    if (!opts.open) s += `<button type="button" class="more" data-more="1" title="More colours" aria-label="More colours" aria-expanded="${open}" tabindex="-1">⋯</button>`;
    const cur = SE.schemes.color(doc, value && value !== 'none' ? value : null, opts.dflt || '#000000') || '#000000';
    const any = !!v && !known && v[0] === '#';
    s += `<label class="any${any ? ' on' : ''}" title="Any colour${any ? ` (${esc(value)})` : ''}"><input type="color" value="${hex6(cur)}" data-any="1" aria-label="Any colour" tabindex="-1"><i style="background:${hex6(cur)}"></i></label>`;
    // (its caption says whose colours these are, where several palettes are open)
    if (!opts.open) s += `<div class="pal"><span class="cap">More ${esc((opts.label || 'Colour').toLowerCase())}s</span>${palette()}</div>`;
    return s + '</div>';
  }
  UI.colorRow = colorRow;
  // A row's state from the colour in use (data-cur), where the panel is not drawn anew (after the picker, when More
  // colours opens or closes): exactly that colour ringed, a colour under More colours beside the roles while they
  // are closed (.palcur), any other colour on the picker.
  function markRow(w) {
    const v = (w.dataset.cur || '').toLowerCase(), open = !w.querySelector('.more') || w.classList.contains('open');
    const inPal = [...w.querySelectorAll('.pal .sw')].find(n => n.dataset.v.toLowerCase() === v);
    let cur = w.querySelector('.sw.palcur');
    if (cur && (!inPal || open || cur.dataset.v !== inPal.dataset.v)) { cur.remove(); cur = null; }
    if (inPal && !open && !cur) {
      cur = inPal.cloneNode(true);
      cur.classList.add('palcur');
      w.querySelector('.sep').before(cur);
    }
    let known = false;
    for (const n of w.querySelectorAll('.sw')) {
      const on = !!v && n.dataset.v.toLowerCase() === v;
      known = known || on;
      n.classList.toggle('on', on);
      n.setAttribute('aria-pressed', on);
    }
    const any = w.querySelector('.any');
    if (any) {
      const on = !!v && !known && v[0] === '#';
      any.classList.toggle('on', on);
      any.title = 'Any colour' + (on ? ` (${w.dataset.cur})` : '');
    }
    roveRow(w);
  }
  // One tab stop for each row of swatches: the one with the keys, else the colour in use (or the first); the arrow
  // keys move along the row.
  const swatchStops = w => [...w.querySelectorAll('button.sw, button.more, input[data-any]')].filter(n => n.offsetParent !== null || n.matches('input[data-any]'));
  function roveRow(w) {
    const stops = swatchStops(w), a = document.activeElement;
    const cur = stops.includes(a) ? a : stops.find(n => n.classList.contains('on')) || w.querySelector('.any.on input') || stops[0];
    for (const n of w.querySelectorAll('button, input')) n.tabIndex = n === cur ? 0 : -1;     // hidden ones too
  }
  function roveSwatches(root) {
    for (const w of root.querySelectorAll('.swatches[data-color]')) roveRow(w);
  }
  function moveSwatch(n, key) {
    const w = n.closest('.swatches'), stops = swatchStops(w), i = stops.indexOf(n);
    const j = { ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: stops.length - 1 }[key];
    const m = stops[Math.max(0, Math.min(stops.length - 1, j))];
    if (!m || m === n) return;
    n.tabIndex = -1; m.tabIndex = 0; m.focus();
  }

  // ------------------------------------------------------------ properties
  // A labelled row; the label names the row's first field for screen readers.
  const row = (label, html) => {
    const name = String(label).replace(/<[^>]*>/g, '');
    html = html.replace(/<(input|select|textarea)(?![^>]*aria-label)/, `<$1 aria-label="${esc(name)}"`);
    return `<div class="row"><label>${label}</label>${html}</div>`;
  };
  const chk = (key, on, label) => `<label class="chk"><input type="checkbox" data-k="${key}"${on ? ' checked' : ''}> ${label}</label>`;
  const num = (key, v, step, min, max) => `<input type="number" data-k="${key}" value="${v == null ? '' : f(v)}" step="${step || 0.1}"${min != null ? ` min="${min}"` : ''}${max != null ? ` max="${max}"` : ''}>`;
  // (a line break pasted from PowerPoint, U+000B or U+000C, shows as the space the drawing shows; what is stored stays
  // as it is until the field is typed in)
  // (one of several lines, as an imported part can have, keeps them; the newline after the tag is the parser's)
  const txt = (key, v, ph) => (/\n/.test(v || '')
    ? `<textarea data-k="${key}" rows="2" placeholder="${esc(ph || '')}" spellcheck="false">\n${esc(String(v).replace(/[\v\f]/g, ' '))}</textarea>`
    : `<input type="text" data-k="${key}" value="${esc(String(v || '').replace(/[\v\f]/g, ' '))}" placeholder="${esc(ph || '')}" spellcheck="false">`);
  const sel = (key, v, options) => `<select data-k="${key}">${options.map(o => Array.isArray(o) ? `<option value="${esc(o[0])}"${String(o[0]) === String(v) ? ' selected' : ''}>${esc(o[1])}</option>` : o).join('')}</select>`;
  // All of a part's label is written in it: a press on it moves the part (as in the editor's down)
  const inPart = it => {
    const n = it.name && it.showName !== false, v = it.value && it.showValue !== false;
    return it.ls === 'in' ? !it.lo || (!it.lo[0] && !it.lo[1]) : !!(n || v) && (!n || !!it.ni) && (!v || !!it.vi);
  };
  const pt = mm => mm / 0.352778;            // mm → pt
  const mm = p => p * 0.352778;

  // Whether a font is installed, measured once for each name (the panel is drawn anew at every change)
  const fontsThere = new Map();
  const fontThere = css => { if (!fontsThere.has(css)) fontsThere.set(css, SE.schemes.installed(css)); return fontsThere.get(css); };
  // The fonts to choose from: those installed, and the one in use (cur), marked when this PC lacks it (its text is
  // drawn in sans-serif)
  function fontOptions(cur, withDefault) {
    const fonts = SE.schemes.FONTS.filter(x => fontThere(x.css) || x.css === cur);
    const opts = withDefault ? [[ '', withDefault ]] : [];
    const name = (css, label) => css === cur && !fontThere(css) ? label + ' (not installed)' : label;
    let g = '';
    for (const x of fonts) {
      if ((x.group || '') !== g) { if (g) opts.push('</optgroup>'); g = x.group || ''; if (g) opts.push(`<optgroup label="${esc(g)}">`); }
      opts.push(x.title ? `<option value="${esc(x.css)}" title="${esc(x.title)}"${x.css === cur ? ' selected' : ''}>${esc(name(x.css, x.label))}</option>` : [x.css, name(x.css, x.label)]);
    }
    if (g) opts.push('</optgroup>');
    if (cur && !fonts.some(x => x.css === cur)) opts.push([cur, name(cur, cur)]);
    opts.push(['__other', 'Other font …']);
    return opts;
  }
  // Under the selects: the fonts in use this PC lacks (marked in the selects, where the narrow field may cut it off)
  function fontsLacked(list) {
    const l = [...new Set(list.filter(x => x && !fontThere(x)))];
    return l.length ? `<p class="hint">${esc(l.join(', '))} ${l.length > 1 ? 'are' : 'is'} not installed on this PC: text in ${l.length > 1 ? 'them' : 'it'} is drawn in sans-serif.</p>` : '';
  }
  function pageOptions(cur) {
    let s = '', g = null;
    for (const p of SE.schemes.PAGES) {
      if (p.group !== g) { if (g) s += '</optgroup>'; g = p.group; if (g) s += `<optgroup label="${esc(g)}">`; }
      s += `<option value="${p.id}"${p.id === cur ? ' selected' : ''}${p.title ? ` title="${esc(p.title)}"` : ''}>${esc(p.name)}</option>`;
    }
    return [s + (g ? '</optgroup>' : '')];
  }

  // The toolbar's icons, for the panel's Arrange row (16 px, drawn with the current colour).
  const SVG = d => `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICON = {
    rotateBack: SVG('<path d="M4.46 4.96A5 5 0 1 0 8 3.5"/><path d="M10 1.5 8 3.5l2 2"/>'),
    rotate: SVG('<path d="M11.54 4.96A5 5 0 1 1 8 3.5"/><path d="m6 1.5 2 2-2 2"/>'),
    mirrorH: SVG('<path d="M8 1.5v13" stroke-dasharray="1.4 1.8"/><path d="M5.5 4 1.5 12h4z"/><path d="M10.5 4l4 8h-4z" fill="currentColor"/>'),
    mirrorV: SVG('<path d="M1.5 8h13" stroke-dasharray="1.4 1.8"/><path d="M4 5.5 12 1.5v4z"/><path d="M4 10.5l8 4v-4z" fill="currentColor"/>'),
    lock: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="3" y="7" width="10" height="7.5" rx="1.2" fill="currentColor"/><path d="M5.3 7V5a2.7 2.7 0 0 1 5.4 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  };
  const ARRANGE = [['rotateBack', 'Rotate 90° anticlockwise (Shift+R or Shift+Ctrl+R)'], ['rotate', 'Rotate 90° clockwise (R or Ctrl+R)'], ['mirrorH', 'Mirror left–right (H)'],
    ['mirrorV', 'Mirror top–bottom (V)'], ['lock', 'Lock: it can no longer be clicked, moved or deleted (Ctrl+L; Ctrl+Shift+L unlocks)']];
  // Over and under, as the menu has them
  const STACK = [['toFront', 'Bring to front', 'Ctrl+Shift+]', '<path d="M3 1.5h10"/><path d="M8 14V5"/><path d="M4.5 8 8 4.5 11.5 8"/>'],
    ['forward', 'Bring forward', 'Ctrl+]', '<path d="M8 13V3.5"/><path d="M4.5 7 8 3.5 11.5 7"/>'],
    ['backward', 'Send backward', 'Ctrl+[', '<path d="M8 3v9.5"/><path d="M4.5 9 8 12.5 11.5 9"/>'],
    ['toBack', 'Send to back', 'Ctrl+Shift+[', '<path d="M3 14.5h10"/><path d="M8 2v9"/><path d="M4.5 8 8 11.5 11.5 8"/>']];
  const stackRow = () => `<div class="btns icons" role="toolbar" aria-label="Order">${STACK.map(([c, t, k, d]) => `<button type="button" class="ico" data-cmd="${c}" title="${t} (${k})" aria-label="${t}">${SVG(d)}</button>`).join('')}</div>`;
  const arrangeRow = () => `<div class="btns arrange" role="toolbar" aria-label="Arrange">${ARRANGE.map(([c, t]) => `<button type="button" class="ico" data-cmd="${c}" title="${esc(t)}" aria-label="${esc(t.replace(/ \(.*$/, '').replace(/:.*$/, ''))}">${ICON[c]}</button>`).join('')}</div>`;
  // A number field with its unit after it.
  const unit = u => ` <span class="unit">${u}</span>`;
  // The LaTeX of labels, in one line under the fields that take it; More… opens Help at Text and labels.
  const LATEX = '<p class="hint latex"><code>_</code> subscript · <code>^</code> superscript · <code>{…}</code> groups · <code>\\alpha</code>, <code>\\Omega</code>, <code>\\mu</code> … symbols. <button type="button" class="link" data-act="texHelp">More…</button></p>';
  // Examples for a part's name and value, from its kind (its designator: R, C, L, a source, a transistor …).
  function partHints(it) {
    const s = E.doc.symbols[it.sym] || {}, n = String(s.name || '').toLowerCase(), g = s.group || '';
    const d = (String(it.name || '').match(/^\\?([A-Za-z]+)/) || [])[1];
    const kind = /^transformer/.test(n) ? 'Tr' : /resistor|varistor|potentiometer|load r$/.test(n) ? 'R' : /capacitor/.test(n) ? 'C'
      : /inductor/.test(n) ? 'L' : /fuse/.test(n) ? 'F' : /relay/.test(n) ? 'K' : /battery/.test(n) ? 'B'
      : g === 'Diodes and thyristors' ? (/thyristor|triac|diac/.test(n) ? 'Th' : 'D') : g === 'Transistors' ? 'T' : g === 'Switches' ? 'S'
      : /current source/.test(n) ? 'I' : /voltage source|^pv|^grid|generator/.test(n) ? 'U' : /^load/.test(n) ? 'R' : /motor/.test(n) ? 'M' : d || 'X';
    const value = { R: 'e.g. 10 k\\Omega', C: 'e.g. 22 \\mu F', L: 'e.g. 10 \\mu H', U: 'e.g. 48 V', I: 'e.g. 10 A', B: 'e.g. 48 V', T: 'e.g. 650 V / 30 A',
      D: 'e.g. 600 V / 10 A', Th: 'e.g. 1200 V / 50 A', F: 'e.g. 10 A', Tr: 'e.g. 400 V : 24 V', K: 'e.g. 24 V', S: 'e.g. 230 V / 16 A', M: 'e.g. 1.5 kW' }[kind] || '';
    return { name: `e.g. ${kind}_1`, value };
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const NOUNS = { part: ['part', 'parts'], wire: ['wire', 'wires'], arrow: ['arrow', 'arrows'], text: ['text', 'texts'], box: ['box', 'boxes'], basic: ['shape', 'shapes'], image: ['picture', 'pictures'], shape: ['graphic', 'graphics'] };

  function docPanel() {
    const d = E.doc, pg = d.page, sc = SE.schemes.scheme(d);
    const def = SE.schemes.PAGES.find(p => p.id === pg.size) || {};
    let s = '<h3>Drawing</h3>';
    s += row('Title', txt('doc.title', d.title, 'untitled'));
    s += '<h4>Page</h4>';
    s += row('Size', sel('doc.page.size', pg.size, pageOptions(pg.size)));
    if (def.h) s += row('Orientation', sel('doc.page.orient', pg.orient, [['landscape', 'Landscape'], ['portrait', 'Portrait']]));
    // (the size the page is drawn at: also for a drawing that holds none)
    if (pg.size === 'custom') { const r = M.pageRect(d, null); s += row('Width', num('doc.page.w', r[2], 1, 1) + unit('mm')) + row('Height', num('doc.page.h', r[3], 1, 1) + unit('mm')); }
    if (pg.size === 'fit' || def.h === null) s += row('Margin', num('doc.page.margin', pg.margin, 0.5, 0) + unit('mm'));
    s += row('Background', colorRow('doc.background', d.background, { none: true, noneTitle: 'Transparent', roles: ['paper'], palette: ['#ffffff'], names: { '#ffffff': 'White' }, open: true, dflt: '#ffffff', label: 'Background' }));
    s += '<p class="hint">The page colour; exports use it unless you pick another there.</p>';
    s += '<h4>Colours</h4>';
    s += row('Scheme', sel('doc.scheme', d.scheme, Object.entries(SE.schemes.SCHEMES).map(([k, v]) => [k, v.name])));
    s += `<p class="hint">${esc(sc.note)}</p>`;
    if (d.scheme === 'custom') {
      for (const [r, label] of SE.schemes.ROLES) s += row(label, `<input type="color" data-role="${r}" value="${esc(hex6(sc.roles[r]))}">`);
      s += `<div class="btns"><button type="button" data-act="customFrom">Start from …</button></div>`;
    } else {
      s += '<div class="swatches scheme">' + SE.schemes.ROLES.map(([r, l]) => `<span class="sw" style="background:${paint(sc.roles[r])}" title="${esc(l)}"></span>`).join('') + '</div>';
      s += `<div class="btns"><button type="button" data-act="customise">Customise</button></div>`;
    }
    s += '<h4>Text</h4>';
    s += row('Font', sel('doc.font.family', d.font.family, fontOptions(d.font.family)));
    s += row('Size', num('doc.font.pt', +pt(d.font.size).toFixed(2), 0.5, 3, 72) + unit('pt'));
    s += row('Text in symbols', sel('doc.symbolFont', d.symbolFont, fontOptions(d.symbolFont, 'As in the sheet')));
    s += fontsLacked([d.font.family, d.symbolFont]);
    s += '<p class="hint">The sheet\'s guide: draw at the final size (e.g. 160 mm wide with 8–11 pt text).</p>';
    s += '<h4>Line widths</h4>';
    s += row('Wires', num('doc.lineWidth', d.lineWidth, 0.05, 0.05, 3).replace('<input', '<input list="lineWidths"') + unit('mm'));
    s += row('Symbols', num('doc.symbolLineWidth', d.symbolLineWidth, 0.05, 0.05, 3).replace('<input', '<input list="lineWidths" placeholder="0.265"') + unit('mm'));
    s += '<p class="hint">Wires also sets arrows and boxes. Symbols: the width of their lines (as drawn: 0.265 mm); thick parts stay thicker. ISO 128 widths: 0.18, 0.25, 0.35, 0.5, 0.7 mm.</p>';
    const nParts = d.items.filter(i => i.t === 'part').length;
    if (nParts) {
      s += `<h4>Symbols</h4><p class="hint">This drawing keeps copies of the ${plural(Object.keys(d.symbols).length, 'symbol', 'symbols')} it uses, so library updates do not change it.</p>`;
      s += `<div class="btns"><button type="button" data-act="refreshSymbols">Use the library's current symbols</button></div>`;
    }
    return s;
  }

  // What a box is called: by its outline, and its proportions kept (a circle, a square)
  const FORMS = [['', 'Rectangle'], ['ellipse', 'Circle, ellipse'], ['triangle', 'Triangle'], ['diamond', 'Diamond']];
  const boxName = i => i.form === 'ellipse' ? (Math.abs(i.w - i.h) < 1e-6 ? 'Circle' : 'Ellipse') : i.form === 'triangle' ? 'Triangle' : i.form === 'diamond' ? 'Diamond' : i.keep && Math.abs(i.w - i.h) < 1e-6 ? 'Square' : 'Box';
  const KIND = { part: 'Part', wire: 'Wire', arrow: 'Arrow', text: 'Text', box: 'Box', image: 'Picture', shape: 'Graphic' };
  // A picture: an image with no logo, or with a later version's logo and a file (drawn as that file here, so its
  // colour does nothing); only a logo takes a colour
  const asPicture = i => i.t === 'image' && (!i.logo || (!!i.src && !Object.prototype.hasOwnProperty.call(SE.LOGOS, i.logo)));
  function itemPanel(items) {
    const it = items[0], one = items.length === 1;
    const t = items.every(i => i.t === it.t) ? it.t : null;
    const types = new Set(items.map(i => i.t));
    let s;
    // the heading, and under it what it is: the symbol, the picture's file, or what the selection holds
    if (one) {
      // a logo this editor has (one of SE.LOGOS's own, never 'constructor' and the like); another one (a later
      // version's) is a picture it cannot draw
      const logo = it.t === 'image' && typeof it.logo === 'string' && Object.prototype.hasOwnProperty.call(SE.LOGOS, it.logo) ? SE.LOGOS[it.logo] : null;
      s = `<h3>${esc(logo ? logo.name || 'Logo' : it.t === 'box' ? boxName(it) : KIND[it.t])}</h3>`;
      if (it.t === 'part' && E.doc.symbols[it.sym]) s += `<p class="sub">${esc(E.doc.symbols[it.sym].name)}</p>`;
      else if (it.t === 'shape' && it.name) s += `<p class="sub">${esc(it.name)}</p>`;
      else if (logo) s += '<p class="sub">Amca logo</p>';
      else if (it.t === 'image' && it.logo && !it.src) s += '<p class="sub">A logo of a later version of the editor: not drawn here</p>';
    } else {
      // (all of it: on two lines when it needs them, never between a number and its noun, and in its tooltip)
      const noun = i => i.t === 'box' && boxName(i) !== 'Box' ? 'basic' : i.t;
      const count = Object.keys(NOUNS).map(k => [k, items.filter(i => noun(i) === k).length]).filter(x => x[1]);
      const kinds = count.map(([k, n]) => plural(n, ...NOUNS[k]));
      const gs = M.groupsIn(E.doc, E.sel), whole = gs.length === 1 && gs[0].ids.length === items.length;
      s = `<h3>${whole ? 'Group' : `${items.length} items`}</h3><p class="sub kinds" title="${esc(kinds.join(', '))}">${kinds.map(x => `<span>${esc(x)}</span>`).join(', ')}</p>`;
    }
    // groups: into one, or apart; for something in one, the way back to all of it
    const can = E.canGroup(), open = E.canUngroup(), around = !!M.groupAround(E.doc, E.sel);
    if (can || (open && !around)) {
      s += '<div class="btns">' + (can ? '<button type="button" data-cmd="group" title="It is clicked, moved and copied as one (Ctrl+G)">Group</button>' : '')
        + (open && !around ? '<button type="button" data-cmd="ungroup" title="Ctrl+Shift+G">Ungroup</button>' : '') + '</div>';
    }
    if (around) s += '<p class="hint">In a group. <button type="button" class="link" data-cmd="selAround" title="Esc">Select the group</button></p>';
    if (one && it.t === 'part') {
      const ph = partHints(it);
      s += '<h4>Label</h4>';
      s += row('Name', txt('name', it.name, ph.name));
      s += row('Value', txt('value', it.value, ph.value));
      s += LATEX;
      s += chk('nameItalic', it.nameItalic !== false, 'Italic (variables)');
      s += '<div class="row chks">' + chk('showName', it.showName !== false, 'Show name') + chk('showValue', it.showValue !== false, 'Show value') + '</div>';
      s += `<p class="hint">${inPart(it) ? 'Its label is written in it and moves with it.' : 'Drag the label to move it.'}${it.lo ? ' <button type="button" class="link" data-act="resetLabel">Reset label position</button>' : ''}</p>`;
    }
    if (one && it.t === 'arrow') {
      s += '<h4>Label</h4>';
      s += row('Label', txt('label', it.label, 'e.g. U_{in}, i_L'));
      s += LATEX;
      s += chk('italic', it.italic !== false, 'Italic (variables)');
      s += '<div class="btns"><button type="button" data-act="flip">Reverse</button>';
      if (it.lo) s += '<button type="button" data-act="resetLabel">Reset label position</button>';
      s += '</div>';
    }
    if (one && (it.t === 'text' || it.t === 'box')) {
      s += `<h4>${it.t === 'box' ? 'Label' : 'Text'}</h4>`;
      // (a newline right after <textarea>: the HTML parser drops the first one there, a text's empty first line)
      s += row('Text', `<textarea data-k="text" spellcheck="false" placeholder="${it.t === 'box' ? 'e.g. Gate driver' : 'e.g. U_{in} = 400 V'}">\n${esc(String(it.text || '').replace(/[\v\f]/g, ' '))}</textarea>`);
      s += LATEX;
      s += chk('italic', !!it.italic, 'Italic (variables)');
      if (it.t === 'text') {
        s += chk('bold', !!it.bold, 'Bold');
        s += row('Align', sel('anchor', it.anchor || 'start', [['start', 'Left'], ['middle', 'Centre'], ['end', 'Right']]));
      }
    }
    if (one && it.t === 'wire') s += '<p class="hint">Double-click the wire, or press F2, to type a label beside it.</p>';
    if (one && it.t === 'image') {
      s += '<h4>Picture</h4>';
      // (a picture's file; also one held by a later version's logo, which is drawn as that file here)
      if (asPicture(it)) s += row('File', `<span class="val" title="${esc(it.name || '')}">${esc(it.name || '(pasted)')}</span>`);
      s += row('Width', `<input type="number" data-k="img.w" value="${+(it.w * G).toFixed(1)}" step="0.5" min="0.5">` + unit('mm'));
      s += row('Height', `<input type="number" data-k="img.h" value="${+(it.h * G).toFixed(1)}" step="0.5" min="0.5">` + unit('mm'));
      s += chk('img.keep', it.free !== true, 'Keep the proportions');
      if (it.src) {
        s += row('Opacity', `<input type="number" data-k="opacity" value="${Math.round((it.opacity == null ? 1 : it.opacity) * 100)}" step="10" min="10" max="100">` + unit('%'));
        s += '<div class="btns"><button type="button" data-act="replaceImage">Replace picture …</button></div>';
      }
      s += '<p class="hint">Drag the corner handle to resize (Shift: free proportions).</p>';
    }
    // turns, mirrors and the lock, for parts and graphics
    if (types.has('part') || types.has('shape') || items.some(i => i.form === 'triangle')) s += '<h4>Arrange</h4>' + arrangeRow() + stackRow();
    else s += '<h4>Arrange</h4>' + stackRow();
    // Colours, size and lines: under Appearance. A box or shape has three colours: its line and its fill have a section
    // each, and the colour of its text goes with the text's style.
    let ap = '', line = '', fill = '', style = '';
    if (t === 'box') {
      const form = items.every(i => (i.form || '') === (it.form || '')) ? it.form || '' : null;
      ap += row('Type', sel('box.form', form == null ? '*' : form, (form == null ? [['*', 'Several']] : FORMS.some(x => x[0] === form) ? [] : [[form, 'Rectangle (a later version\'s shape)']]).concat(FORMS)));
      if (one) {
        ap += row('Width', `<input type="number" data-k="box.w" value="${+(it.w * G).toFixed(1)}" step="0.5" min="0.5">` + unit('mm'));
        ap += row('Height', `<input type="number" data-k="box.h" value="${+(it.h * G).toFixed(1)}" step="0.5" min="0.5">` + unit('mm'));
      }
      ap += chk('box.keep', items.every(i => i.keep), 'Keep the proportions');
      line += row('Colour', colorRow('stroke', it.stroke || '@line', { none: true, roles: ROLES_FOR.line, label: 'Line colour' }));
      fill += row('Colour', colorRow('fill', it.fill || 'none', { none: true, noneTitle: 'None (transparent)', roles: ROLES_FOR.fill, label: 'Fill colour' }));
    }
    // colour
    const coloured = items.filter(i => !asPicture(i));
    if (coloured.length) {
      const c0 = coloured[0];
      const cur = coloured.every(i => i.color === c0.color) ? c0.color : null;
      const dflt = c0.t === 'arrow' ? (c0.kind === 'voltage' ? '@voltage' : c0.kind === 'current' ? '@current' : '@line') : c0.t === 'image' ? '#3263CD' : '@line';
      const amca = SE.schemes.SCHEMES.amca;
      const brand = t === 'image' ? { palette: amca.palette, names: amca.names, open: true } : {};
      const types = new Set(coloured.map(i => i.t));
      // at most three roles beside the label, so the row fits on its line (an arrow with a part: the rest under More)
      const roles = rolesFor(types), more = roles.slice(3).concat(types.has('arrow') ? MORE_FOR.arrow : []);
      const c = row('Colour', colorRow('color', cur || (coloured.length === 1 ? dflt : null), Object.assign({ dflt, roles: roles.slice(0, 3), more, label: t === 'box' || t === 'text' ? 'Text colour' : 'Colour' }, brand)));
      if (t === 'box' || t === 'text') style += c; else ap += c;
      if (t === 'image') ap += '<p class="hint">The Amca brand colours (hover for their names). The wordmark comes in Royal Blue, Midnight Moon, Dusk Red, Aero Teal and Cloud White.</p>';
    }
    // a part's label: as the part (it follows the part's colour), or another colour
    const parts = items.filter(i => i.t === 'part');
    if (parts.length) {
      const same = i => (i.labelColor || '@line') === (i.color || '@line');
      const other = labelOther || !parts.every(same);
      ap += row('Label colour', sel('labelMode', other ? 'other' : 'same', [['same', 'Same as the part'], ['other', 'Other …']]));
      if (other) {
        const lc = parts.every(i => (i.labelColor || '@line') === (parts[0].labelColor || '@line')) ? parts[0].labelColor || '@line' : null;
        ap += row('', colorRow('labelColor', lc, { roles: ROLES_FOR.line, label: 'Label colour' }));
      }
    }
    if (t === 'box' && items.every(i => !i.form)) ap += row('Corners', num('rx', it.rx || 0, 0.25, 0) + unit('mm'));
    // size: the sheet's standard size, or larger / smaller (the corners of the selection, or here)
    const sized = items.filter(i => i.t === 'part' || i.t === 'shape');
    if (sized.length) {
      const sv = sized.every(i => (i.s || 1) === (sized[0].s || 1)) ? (sized[0].s || 1) : null;
      // min 0 puts the arrows' steps on quarters (75, 100, 125); data-lo is the smallest size taken
      ap += row(sized.length < items.length ? 'Size of parts' : 'Size', `<input type="number" data-k="size" value="${sv ? +(sv * 100).toFixed(1) : ''}" step="25" min="0" data-lo="10" max="800" placeholder="100">` + unit('%')
        + (sized.some(i => (i.s || 1) !== 1) ? ' <button type="button" class="link" data-act="stdSize">Standard size</button>' : ''));
    }
    // line width: wires and arrows (it.w), boxes and parts (it.sw); empty = the drawing's
    const lined = items.filter(i => i.t !== 'text' && i.t !== 'image');
    if (lined.length) {
      const lw = i => (i.t === 'wire' || i.t === 'arrow') ? i.w : i.sw;
      const same = lined.every(i => lw(i) === lw(lined[0]));
      const dflt = lined.every(i => i.t === 'part' || i.t === 'shape') ? (E.doc.symbolLineWidth || SE.STYLE.stroke) : E.doc.lineWidth;
      line += row('Line width', `<input type="number" list="lineWidths" data-k="line" value="${same && lw(lined[0]) ? f(lw(lined[0])) : ''}" step="0.05" min="0.05" max="3" placeholder="${f(dflt)}" title="Empty: the drawing's width (${f(dflt)} mm)">` + unit('mm'));
    }
    // lines
    if (items.some(i => i.t === 'wire' || i.t === 'arrow' || i.t === 'box')) {
      line += chk('dash', items.every(i => i.dash), 'Dashed (as the sheet\'s control lines)');
    }
    if (t === 'box') s += '<h4>Shape</h4>' + ap + '<h4>Line</h4>' + line + '<h4>Fill</h4>' + fill;
    else if (ap || line) s += '<h4>Appearance</h4>' + ap + line;
    // text
    if (items.some(i => i.t !== 'wire' && i.t !== 'image' && i.t !== 'shape')) {
      const fs = items.every(i => i.fs === it.fs) ? it.fs : null;
      s += '<h4>Text style</h4>' + style;
      s += row('Size', `<input type="number" data-k="fs.pt" value="${fs ? +pt(fs).toFixed(2) : ''}" step="0.5" min="3" max="72" placeholder="${+pt(E.doc.font.size).toFixed(1)}" title="Empty: the drawing's size">` + unit('pt'));
      s += row('Font', sel('ff', items.every(i => i.ff === it.ff) ? (it.ff || '') : '', fontOptions(it.ff, 'As the drawing')));
      s += fontsLacked(items.map(i => i.ff));
    }
    s += '<div class="btns end"><button type="button" data-cmd="delete">Delete</button><button type="button" data-act="dup">Duplicate</button></div>';
    return s;
  }
  let labelOther = false;              // Other … chosen for a part's label colour (its swatches shown though it is the part's)

  let editing = false, shown = '';
  function renderProps(focus) {
    if (editing) return;
    const items = E.selected();
    const p = $('props');
    const ids = items.map(i => i.id).join(' ');
    const same = ids === shown;
    if (!same) { shown = ids; labelOther = false; }      // another selection: its label colour as it is
    const a = document.activeElement, inPanel = a && a !== p && p.contains(a);
    const had = inPanel && (typing(a) || a === keysOn) ? keysAt(p, a) : null;
    p.innerHTML = items.length ? itemPanel(items) : docPanel();
    roveSwatches(p);
    if (focus) {
      const n = p.querySelector(`[data-k="${focus}"]`);
      if (n) { n.focus(); if (n.select) n.select(); }
    } else if (had) giveKeysBack(p, had, same);
    else if (inPanel) $('canvas').focus({ preventScroll: true });
  }
  UI.renderProps = renderProps;
  // The panel drawn anew while it had the keys: they go back to the same control (its field, command, action or
  // swatch), else to the control now where it was (the same selection), else to the drawing; never to the page, where
  // the next key would act on the drawing unseen (Backspace deleting the part). So only when the keys were there: a
  // field being typed in, or a select, a checkbox, an Arrange button or a colour changed from the keys (keysOn). One
  // changed with the pointer gives them to the drawing, as a button clicked does: Space then pans (and does not tick
  // the box again), R, H, V, Delete and the arrows act on the selection (not on the select's choice).
  const CONTROLS = 'input, select, textarea, button';
  const typing = n => n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && !/^(checkbox|radio|color|range|button|submit|reset|file)$/i.test(n.type));
  const controlId = n => {
    const w = n.closest('[data-color]');
    return [n.tagName, n.dataset.k, n.dataset.role, n.dataset.cmd, n.dataset.act, w && w.dataset.color, n.dataset.v, n.dataset.more, n.dataset.any].join('|');
  };
  const tabStops = p => [...p.querySelectorAll(CONTROLS)].filter(n => !n.disabled && n.tabIndex >= 0 && n.offsetParent);
  function keysAt(p, a) {
    let sel = null;
    try { if (typeof a.selectionStart === 'number') sel = [a.selectionStart, a.selectionEnd, a.value]; } catch (e) { /* none */ }
    return { id: controlId(a), at: tabStops(p).indexOf(a), sel, keys: a === keysOn };
  }
  function giveKeysBack(p, had, same) {
    let n = [...p.querySelectorAll(CONTROLS)].find(x => x.offsetParent && controlId(x) === had.id);
    if (!n && same) { const s = tabStops(p); n = s[Math.max(0, Math.min(s.length - 1, had.at))]; }
    if (!n) { $('canvas').focus({ preventScroll: true }); return; }
    n.focus();
    if (had.keys) keysOn = n;                           // still from the keys (the panel may be drawn anew again)
    const w = n.closest('.swatches[data-color]');
    if (w) roveRow(w);                                  // a swatch: the row's tab stop
    if (had.sel && n.value === had.sel[2]) try { n.setSelectionRange(had.sel[0], had.sel[1]); } catch (e) { /* not a text */ }
  }

  // One change from the panel, as one undo step (typing in a field: one step per field visit).
  let fieldCp = null, visit = null;
  function fieldStep(n) {
    if (fieldCp === n) return;
    endVisit();
    const redo = E.redoStack, dirty = E.dirty, out = E.checkpoint();
    fieldCp = n; visit = { redo, dirty, out, len: E.hist.length };
  }
  // A visit to a field that left the drawing as it was (the value it had typed again): no undo step for it, and the
  // redo list and the saved state as they were.
  function endVisit() {
    const v = visit;
    visit = null;
    if (!v || E.hist.length !== v.len || E.hist[E.hist.length - 1] !== JSON.stringify(E.doc)) return;
    E.hist.pop();
    if (v.out != null) E.hist.unshift(v.out);
    E.redoStack = v.redo;
    if (E.dirty !== v.dirty) { E.dirty = v.dirty; E.emit('dirty'); }
  }
  // A size from the panel, the panel kept as it is; a wire this makes in a group selected whole is selected with it, one
  // it leaves without a length is gone: the heading says so.
  function sizeHere(s) {
    const n = E.selected().length;
    editing = true;
    try { E.sizeSel(s, true); } finally { editing = false; }
    if (E.selected().length === n) return;
    const t = document.createElement('div');
    t.innerHTML = itemPanel(E.selected());
    for (const q of ['h3', '.sub']) { const o = $('props').querySelector(q), nw = t.querySelector(q); if (o) o.replaceWith(nw || ''); }
  }
  function setVal(key, v, input) {
    fieldStep(input);
    const items = E.selected();
    if (key.startsWith('doc.')) {
      const path = key.slice(4).split('.');
      if (path[0] === 'font' && path[1] === 'pt') { E.doc.font.size = mm(+v) || SE.STYLE.font; }
      else if (path[0] === 'symbolLineWidth') { E.doc.symbolLineWidth = +v > 0 ? +v : null; }
      else if (path[0] === 'lineWidth') { E.doc.lineWidth = +v > 0 ? +v : SE.STYLE.stroke; }
      else {
        let o = E.doc;
        for (let i = 0; i < path.length - 1; i++) o = o[path[i]];
        o[path[path.length - 1]] = v;
      }
    } else {
      for (const it of items) {
        if (key === 'fs.pt') { if (it.t !== 'wire' && it.t !== 'image') it.fs = v === '' ? undefined : mm(+v); continue; }
        if (key === 'img.w' || key === 'img.h') {
          if (it.t !== 'image' || !(+v > 0)) continue;
          const ratio = it.w / it.h, g = +v / G;
          if (key === 'img.w') { it.w = +g.toFixed(3); if (!it.free) it.h = +(it.w / ratio).toFixed(3); }
          else { it.h = +g.toFixed(3); if (!it.free) it.w = +(it.h * ratio).toFixed(3); }
          continue;
        }
        if (key === 'img.keep') { it.free = !v; continue; }
        if (key.startsWith('box.')) {
          if (it.t !== 'box') continue;
          if (key === 'box.form') { if (v === '*') continue; if (v) it.form = v; else delete it.form; }
          else if (key === 'box.keep') { if (v) it.keep = true; else delete it.keep; }
          else if (+v > 0) {
            const g = +(+v / G).toFixed(3), [a, b] = key === 'box.w' ? ['w', 'h'] : ['h', 'w'], rs = visit ? visit.ratios = visit.ratios || new Map() : new Map();
            // (the ratio it had when the field got the keys: each digit typed rounds the sides)
            if (!rs.has(it.id)) rs.set(it.id, it[b] / it[a]);
            const ratio = rs.get(it.id);
            it[a] = g; if (it.keep && ratio > 0 && ratio < Infinity) it[b] = +(g * ratio).toFixed(3);
          }
          continue;
        }
        if (key === 'opacity') { if (it.t === 'image') it.opacity = v === '' || +v >= 100 ? undefined : Math.max(0.1, +v / 100); continue; }
        // a part's label as the part: its colour, and it follows the part's colour from then on
        if (key === 'labelSame') { if (it.t === 'part') { if (it.color && it.color !== '@line') it.labelColor = it.color; else delete it.labelColor; } continue; }
        if (key === 'color' && it.t === 'part' && (it.labelColor || '@line') === (it.color || '@line')) { if (v === '@line') delete it.labelColor; else it.labelColor = v; }
        if (key === 'size') continue;          // below: E.sizeSel, once for all
        if (key === 'line') {
          if (it.t === 'text' || it.t === 'image') continue;
          const k = (it.t === 'wire' || it.t === 'arrow') ? 'w' : 'sw';
          if (v === '' || !(+v > 0)) delete it[k]; else it[k] = +v;
          continue;
        }
        if (key === 'rx' && v === '') { delete it[key]; continue; }
        it[key] = v;
      }
    }
    if (key === 'size') {
      if (v === '' || !(+v > 0)) return;
      sizeHere(+v / 100);
      return;
    }
    editing = true;
    try { E.changed('props'); } finally { editing = false; }
  }
  function onInput(ev) {
    const n = ev.target;
    if (spinStep(n, ev)) return;
    if (n.dataset.role) {
      fieldStep(n);
      const cs = E.doc.customScheme = E.doc.customScheme || { roles: {} };
      cs.roles[n.dataset.role] = n.value;
      editing = true; try { E.changed('props'); } finally { editing = false; }
      return;
    }
    if (n.dataset.any) {           // any colour: the row shows it at once (the panel is not drawn anew under the picker)
      const w = n.closest('[data-color]');
      setVal(w.dataset.color, n.value, n);
      w.dataset.cur = n.value;
      const dot = w.querySelector('.any i');
      if (dot) dot.style.background = n.value;
      markRow(w);
      return;
    }
    const key = n.dataset.k;
    if (!key) return;
    let v;
    if (n.type === 'checkbox') v = n.checked;
    else if (n.type === 'number') {
      // the custom page's width and height are never empty: one left empty (or not a number) keeps the size the page
      // has, shown again once entered
      const page = key === 'doc.page.w' || key === 'doc.page.h';
      if (n.value === '' && !page) v = '';
      else {
        v = n.value === '' ? NaN : +n.value;
        if (!isFinite(v)) { if (page && ev.type === 'change') n.value = f(M.pageRect(E.doc, null)[key === 'doc.page.w' ? 2 : 3]); return; }
        // keep to the field's range; once entered, the field shows the value taken
        const lo = n.dataset.lo ? +n.dataset.lo : n.min === '' ? -Infinity : +n.min, hi = n.max === '' ? Infinity : +n.max;
        if (v < lo || v > hi) { v = Math.min(hi, Math.max(lo, v)); if (ev.type === 'change') n.value = v; }
      }
      if (key === 'size' && ev.type === 'input') return;     // a size applies when entered (Enter, Tab, arrows), not per digit
    }
    else {
      // a line break from PowerPoint (U+000B, U+000C) that came in other than by a paste or typing (SE.spaceBreaks
      // takes those): a space, as the drawing shows it and the edit box on the drawing takes it
      if ((n.type === 'text' || n.tagName === 'TEXTAREA') && /[\v\f]/.test(n.value)) {
        const a = n.selectionStart, b = n.selectionEnd;
        n.value = n.value.replace(/[\v\f]/g, ' ');
        n.setSelectionRange(a, b);
      }
      v = n.value;
      if (n.tagName === 'TEXTAREA' && (key === 'name' || key === 'value')) v = v.replace(/\n+$/, '');
    }
    // a part's label colour: as the part, or Other … (its swatches)
    if (key === 'labelMode') {
      if (ev.type !== 'change') return;
      labelOther = v === 'other';
      if (v === 'same') { fieldCp = null; setVal('labelSame', true, n); endVisit(); fieldCp = null; }
      renderProps();                                // (the keys stay on it)
      return;
    }
    if (ev.type === 'input' && (n.tagName === 'SELECT' || n.type === 'checkbox')) return;    // 'change' handles them
    // Other font …: its name asked once (on 'change'; the select's 'input' before it is skipped above)
    if (n.tagName === 'SELECT' && v === '__other') {
      const name = prompt('Font name, as Windows lists it (e.g. "Latin Modern Roman"):');
      if (!name || !name.trim()) { renderProps(); return; }
      v = name.trim();
      if (!fontThere(v)) UI.toast(`"${v}" does not seem to be installed; text falls back to sans-serif.`, 4000);
    }
    setVal(key, v, n);
    // a width or a height with the proportions kept: the other field and the heading say what it is now
    if (/^(box|img)\.[wh]$/.test(key)) {
      const it = E.selected()[0], k = key.endsWith('w') ? 'h' : 'w', o = $('props').querySelector(`[data-k="${key.slice(0, 4)}${k}"]`), h3 = $('props').querySelector('h3');
      if (it && o) o.value = +(it[k] * G).toFixed(1);
      if (it && h3 && it.t === 'box') h3.textContent = boxName(it);
    }
    if (n.tagName === 'SELECT' || n.type === 'checkbox') renderProps();
  }
  // An arrow key in the Size field left empty because the selection's sizes differ: each part and drawing one step of
  // the field (dir 1 up, -1 down) from its own size, on the field's quarters as its arrows step (100 → 125, 150 → 175),
  // within the field's range (10–800 %); one undo step per visit of the field, as for typing in it.
  function stepSizes(n, dir) {
    const step = +n.step || 25, base = n.min === '' ? 0 : +n.min;
    const lo = n.dataset.lo ? +n.dataset.lo : n.min === '' ? -Infinity : +n.min, hi = n.max === '' ? Infinity : +n.max;
    const next = v => {                       // v in %
      const k = (v - base) / step, r = Math.round(k);
      const w = base + step * (Math.abs(k - r) < 1e-6 ? r + dir : dir > 0 ? Math.ceil(k) : Math.floor(k));
      return Math.min(hi, Math.max(lo, w));
    };
    const items = E.selected().filter(i => i.t === 'part' || i.t === 'shape');
    const to = new Map(items.map(it => [it, +(next(+((it.s || 1) * 100).toFixed(6)) / 100).toFixed(6)]));
    if (!items.some(it => Math.abs(to.get(it) - (it.s || 1)) > 1e-9)) return;
    fieldStep(n);
    sizeHere(it => to.get(it));
    showSizes(n);
  }
  // The Size field as the panel shows it: the selection's size, or empty when their sizes differ.
  function showSizes(n) {
    const now = E.selected().filter(i => i.t === 'part' || i.t === 'shape').map(i => i.s || 1);
    n.value = now.length && now.every(s => s === now[0]) ? +(now[0] * 100).toFixed(1) : '';
  }
  // A press on an empty number field (on its arrows, perhaps): the browser steps from the value in the field, from 0
  // when there is none, so what the field shows (its placeholder) goes in first. A Size left empty steps each item's
  // own size instead; the step the browser took says which way.
  let spin = null;
  const fromEmpty = n => n.tagName === 'INPUT' && n.type === 'number' && n.value === '' && n.placeholder !== '' && isFinite(+n.placeholder);
  function spinStep(n, ev) {
    if (!spin || spin.n !== n) return false;
    spin.stepped = true;
    if (n.dataset.k !== 'size') return false;            // the step from the placeholder applies as any other value
    const v = +n.value, dir = v > +spin.base ? 1 : v < +spin.base ? -1 : 0;
    n.value = spin.base;
    if (dir && ev.type === 'input') stepSizes(n, dir);
    if (n.value === '') n.value = spin.base;              // the sizes differ still: held down, the arrows go on from there
    else spin.base = n.value;
    return true;
  }
  function spinEnd() {
    const s = spin;
    spin = null;
    if (!s || !s.n.isConnected) return;
    if (s.n.dataset.k === 'size') showSizes(s.n);
    else if (!s.stepped) s.n.value = '';                 // pressed in the field, not on its arrows: empty as it was
  }
  function onClick(ev) {
    const b = ev.target.closest('button');
    if (!b) return;
    const sw = b.closest('[data-color]');
    if (sw && b.dataset.more) {                     // More colours: the scheme's palette, opened under the row
      const open = sw.classList.toggle('open');
      if (open) openRows.add(sw.dataset.color); else openRows.delete(sw.dataset.color);
      b.setAttribute('aria-expanded', open);
      markRow(sw);                                  // closed: the colour in use from it beside the roles
      return;
    }
    if (sw && b.dataset.v) {
      const key = sw.dataset.color, v = b.dataset.v;
      fieldCp = null;
      setVal(key, v, b);
      endVisit();                                   // the colour it had: no step
      fieldCp = null;
      renderProps();                                // picked with the keys: they stay on the swatch picked
      return;
    }
    if (b.dataset.act === 'texHelp') { UI.help('text'); return; }
    if (b.dataset.cmd) { E.emit('cmd', b.dataset.cmd); return; }
    const act = b.dataset.act;
    const items = E.selected();
    fieldCp = null;
    if (act === 'stdSize') { E.sizeSel(1); renderProps(); return; }
    if (act === 'resetLabel') { E.checkpoint(); items.forEach(i => { i.lo = null; }); E.changed('props'); renderProps(); }
    if (act === 'flip') { E.checkpoint(); items.forEach(i => { if (i.t === 'arrow') [i.a, i.b] = [i.b, i.a]; }); E.changed('props'); }
    if (act === 'dup') E.duplicate();
    if (act === 'customise' || act === 'customFrom') {
      if (act === 'customFrom') { chooseBase(); return; }
      E.checkpoint();
      const base = SE.schemes.scheme(E.doc);
      E.doc.customScheme = { roles: Object.assign({}, base.roles), palette: base.palette.slice() };
      E.doc.scheme = 'custom';
      E.changed('props'); renderProps();
    }
    if (act === 'refreshSymbols') UI.refreshSymbols();
    if (act === 'replaceImage') UI.pickImage(items[0]);
  }
  function chooseBase() {
    const html = `<h2>Start the custom scheme from</h2>` + Object.entries(SE.schemes.SCHEMES).filter(([k]) => k !== 'custom')
      .map(([k, v]) => `<div class="row"><button type="submit" value="${esc(k)}" style="width:220px;text-align:left">${esc(v.name)}</button><span class="swatches">${Object.values(v.roles).map(c => `<span class="sw" style="background:${paint(c)}"></span>`).join('')}</span></div>`).join('')
      + '<div class="foot"><button value="">Cancel</button></div>';
    UI.dialog(html).then(k => {
      if (!k) return;
      E.checkpoint();
      const s = SE.schemes.SCHEMES[k];
      E.doc.customScheme = { roles: Object.assign({}, s.roles), palette: s.palette.slice() };
      E.changed('props'); renderProps();
    });
  }
  UI.refreshSymbols = () => {
    const used = new Set(E.doc.items.filter(i => i.t === 'part').map(i => i.sym));
    // a copy kept as an example draws it (drawn) stays; one kept beside an older copy (base) takes its library symbol
    const kept = id => E.doc.symbols[id] || {};
    const libOf = id => kept(id).drawn ? null : E.lib.byId[id] || (kept(id).base && E.lib.byId[kept(id).base]);
    const miss = [...used].filter(id => !libOf(id) && !kept(id).drawn);
    E.checkpoint();
    for (const id of used) {
      const s = libOf(id);
      if (s) E.doc.symbols[id] = Object.assign({ name: s.name, group: s.group, markup: s.markup, pins: s.pins, box: s.box, sha: E.lib.meta.sha || '' }, s.id !== id ? { base: s.id } : {});
    }
    E.changed('symbols'); renderProps();
    UI.toast(miss.length ? `Updated; ${miss.length} symbol(s) are no longer in the library and keep their old copies.` : `The drawing now uses the library's current symbols.`, 4000);
  };

  // ------------------------------------------------------------ pictures
  // Read an image file as a data URL with its pixel size. SVG files without a size get 300 × 150.
  UI.readImage = file => new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|svg\+xml|gif|webp)$/.test(file.type)) { reject(new Error(`${file.name}: not a PNG, JPEG, SVG, GIF or WebP picture`)); return; }
    const fr = new FileReader();
    fr.onerror = () => reject(fr.error);
    fr.onload = () => {
      const img = new Image();
      img.onload = () => resolve({ src: fr.result, w: img.naturalWidth || 300, h: img.naturalHeight || 150 });
      img.onerror = () => reject(new Error(`${file.name}: the picture could not be read`));
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
  UI.pickImage = target => {
    const inp = $('imgIn');
    inp.value = '';
    inp.onchange = () => { if (inp.files[0]) UI.addImageFile(inp.files[0], target); };
    inp.click();
  };
  UI.addImageFile = async (file, target) => {
    try {
      const im = await UI.readImage(file);
      if (im.src.length > 4e6) UI.toast(`${file.name} is ${(im.src.length / 1.37e6).toFixed(1)} MB; the drawing file grows by that much.`, 5000);
      const name = file.name.replace(/\.[^.]+$/, '');
      if (target) {
        E.checkpoint();
        target.src = im.src; target.name = name; delete target.logo;
        target.h = +(target.w * im.h / im.w).toFixed(3);
        E.changed('image'); renderProps();
      } else E.insertImage(im.src, im.w, im.h, name);
    } catch (e) { UI.toast(e.message, 5000); }
  };

  // ------------------------------------------------------------ dialogs
  // Shows HTML in the dialog; resolves with the submit button's value ('' for cancel / Esc). It opens at its top with
  // its main button (or the field marked autofocus) focused; its footer stays in view.
  let answered = true;                 // the last one's 'close' event has come
  UI.dialog = (html, onOpen) => new Promise(resolve => {
    const dlg = $('dlg'), form = $('dlgForm');
    const show = () => {
      form.innerHTML = html;
      dlg.classList.toggle('wide', !!form.querySelector('.help'));
      const done = () => { answered = true; dlg.removeEventListener('close', done); resolve(dlg.returnValue || ''); };
      dlg.returnValue = ''; answered = false;
      dlg.addEventListener('close', done);
      dlg.showModal();
      (form.querySelector('[autofocus]') || form.querySelector('.foot .primary') || dlg).focus({ preventScroll: true });
      dlg.scrollTop = 0;
      if (onOpen) onOpen(form, dlg);
    };
    // The browser sends 'close' a frame after the dialog has closed. One asked for before that (a file dropped right
    // after Cancel, on a slow PC) opens then: else it would take that event for its own answer, and be cancelled.
    // (What that answer opens itself comes first, and this one after it.)
    const turn = () => { if (answered) show(); else dlg.addEventListener('close', turn, { once: true }); };
    if (dlg.open) show(); else turn();
  });

  // ------------------------------------------------------------ right-click menu
  // What the item under the pointer can do first (edit its text or label where it is drawn), then turns, the lock,
  // the clipboard; on the empty drawing: paste or add a text there, the view and the grid. at: the drawing's point
  // (grid) where it was opened.
  let menuAt = null;
  UI.menu = ({ x, y, lockedId, keys }) => {
    const m = document.getElementById('menu');
    forget(m);                         // the zoom menu's opener, if it was open: this one has none
    const n = E.selected().length, nl = E.lockedCount(), one = n === 1 ? E.selected()[0] : null;
    // (an entry's command may hold an item's id, from the drawing: escaped)
    const it = (cmd, label, key, on = true) => `<button type="button" role="menuitem" data-m="${esc(cmd)}"${on ? '' : ' disabled'}><span>${label}</span><kbd>${key}</kbd></button>`;
    const svg = $('canvas'), ctm = svg.getScreenCTM();
    menuAt = null;
    if (ctm) { const p = new DOMPoint(x, y).matrixTransform(ctm.inverse()); menuAt = [p.x / G, p.y / G]; }
    const clip = !!(localStorage.getItem('se:clip') || E.clip);
    let s = '';
    if (lockedId) s += it('unlock:' + lockedId, E.lockedWith(lockedId).length > 1 ? 'Unlock this group' : 'Unlock this', '') + '<hr>';
    if (one) {
      if (one.t === 'part') s += it('editName', 'Edit name …', 'F2') + it('editValue', 'Edit value …', '');
      else if (one.t === 'arrow') s += it('editLabel', 'Edit label …', 'F2');
      else if (one.t === 'text' || one.t === 'box') s += it('editText', 'Edit text …', 'F2');
      else if (one.t === 'wire') s += it('wireLabel', 'Add label …', 'F2');
      if (/^(part|arrow|text|box|wire)$/.test(one.t)) s += '<hr>';
    }
    if (n) {
      s += it('rotate', 'Rotate clockwise', 'R') + it('rotateBack', 'Rotate anticlockwise', 'Shift+R');
      s += it('mirrorH', 'Mirror horizontally', 'H') + it('mirrorV', 'Mirror vertically', 'V') + '<hr>';
      const around = !!M.groupAround(E.doc, E.sel);
      if (n > 1 && (E.canGroup() || !E.canUngroup())) s += it('group', 'Group', 'Ctrl+G', E.canGroup());
      if (around) s += it('selAround', 'Select the group', 'Esc');
      if (E.canUngroup()) s += it('ungroup', 'Ungroup', 'Ctrl+Shift+G');
      s += it('lock', n > 1 ? `Lock ${n} items` : 'Lock', 'Ctrl+L') + '<hr>';
      // over and under: one row of icons, or the menu gets so tall that it covers what it was opened on
      s += '<div class="row" role="group" aria-label="Order"><span>Order</span>' + STACK.map(([c, t, k, d]) =>
        `<button type="button" role="menuitem" data-m="${c}" title="${t} (${k})" aria-label="${t}">${SVG(d)}</button>`).join('') + '</div><hr>';
      s += it('copy', 'Copy', 'Ctrl+C') + it('cut', 'Cut', 'Ctrl+X') + it('duplicate', 'Duplicate', 'Ctrl+D');
      s += it(menuAt && !keys ? 'pasteHere' : 'paste', 'Paste', 'Ctrl+V', clip);      // from the keys nobody pointed at a place
      s += it('delete', 'Delete', 'Del');
    } else {
      s += it(menuAt && !keys ? 'pasteHere' : 'paste', menuAt && !keys ? 'Paste here' : 'Paste', 'Ctrl+V', clip);
      if (menuAt) s += it('textHere', 'Add text here', 'T');
      s += '<hr>' + it('fit', 'Zoom to the drawing', 'F') + it('fitPage', 'Whole page', 'Shift+F');
      s += `<button type="button" role="menuitemcheckbox" aria-checked="${!!E.grid}" data-m="grid"><span>Show grid</span><kbd>#</kbd></button>`;
    }
    s += '<hr>' + it('selectAll', 'Select all', 'Ctrl+A') + it('unlockAll', nl ? `Unlock all (${nl})` : 'Unlock all', 'Ctrl+Shift+L', nl > 0);
    m.innerHTML = s;
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + 'px';
    const first = m.querySelector('button:not([disabled])');
    if (first) first.focus();
  };
  // The menu from the keys (Shift+F10, the menu key): at the selection's box, or the middle of the drawing.
  function menuFromKeys() {
    const svg = $('canvas'), r = svg.getBoundingClientRect(), ctm = svg.getScreenCTM();
    let b = null;
    for (const it of E.selected()) b = SE.union(b, E.itemBoxMm(it));
    let x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (b && ctm) {
      const p = new DOMPoint(b[0], b[3]).matrixTransform(ctm), q = new DOMPoint(b[2], b[1]).matrixTransform(ctm);
      x = Math.min(Math.max(Math.min(p.x, q.x), r.left + 4), r.right - 40);
      y = Math.min(Math.max(Math.max(p.y, q.y) + 4, r.top + 4), r.bottom - 20);
    }
    UI.menu({ x, y, lockedId: null, keys: true });
  }
  UI.menuFromKeys = menuFromKeys;
  // Paste with the middle of what is pasted where the menu was opened.
  function pasteHere(at) { E.paste(at && [at[0] * G, at[1] * G]); }
  // A menu entry of its own (not a command of the app).
  function menuDo(c, at) {
    const one = E.selected()[0];
    if (c === 'editName' || c === 'editValue') {
      const k = c === 'editName' ? 'name' : 'value';
      if (!E.editInPlace(one, k)) renderProps(k);
    } else if (c === 'editLabel' || c === 'editText') {
      if (!E.editInPlace(one)) renderProps(c === 'editLabel' ? 'label' : 'text');
    } else if (c === 'wireLabel') {                  // a wire: a new label, where F2 puts it
      if (one) { E.select([one.id]); E.editSel(); }
    }
    else if (c === 'pasteHere') pasteHere(at);
    else if (c === 'textHere') E.editInPlace(null, [Math.round(at[0] * 4) / 4, Math.round(at[1] * 4) / 4]);
    else if (c === 'fitPage') E.fit('page');
    else return false;
    return true;
  }
  // A menu opened by a control (the zoom percentage: menu.dataset.opener is its id) is no longer open: the control
  // says so (aria-expanded). Returns the control.
  function forget(m) {
    const op = m.dataset.opener ? $(m.dataset.opener) : null;
    delete m.dataset.opener;
    if (op) op.setAttribute('aria-expanded', 'false');
    return op;
  }
  // The keys before the menu took them (where they go back to): the control that opened it from the keys, or the
  // drawing (a press on the control with the pointer gave the keys to the drawing).
  let menuFrom = null;
  // Closes the menu. back: the keys go back (Esc, Tab, an item picked): to the control that opened it, when they
  // came from it, else to the drawing; without it (a press elsewhere) they go where the press puts them.
  function closeMenu(back) {
    const m = document.getElementById('menu');
    if (!m) return;
    const op = forget(m);
    if (!m.hidden) { m.hidden = true; m.innerHTML = ''; }
    if (!back) return;
    (op && op === menuFrom && op.isConnected ? op : $('canvas')).focus({ preventScroll: true });
  }
  UI.closeMenu = () => closeMenu();
  const isReload = ev => (ev.ctrlKey || ev.metaKey) && !ev.altKey && (ev.key === 'r' || ev.key === 'R');
  function initMenu() {
    const m = document.getElementById('menu');
    m.addEventListener('focusin', ev => { if (!m.contains(ev.relatedTarget)) menuFrom = ev.relatedTarget; });
    m.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-m]');
      if (!b || b.disabled) return;
      const c = b.dataset.m, at = menuAt;
      closeMenu(true);
      if (c.startsWith('unlock:')) E.unlock(c.slice(7));
      else if (!menuDo(c, at)) E.emit('cmd', c);
    });
    m.addEventListener('keydown', ev => {
      // Ctrl+R: the menu closes and the drawing turns the selection, as from the drawing (never a reload)
      if (isReload(ev)) { closeMenu(true); return; }
      const bs = [...m.querySelectorAll('button:not([disabled])')];
      const i = bs.indexOf(document.activeElement);
      if (ev.key === 'Escape' || ev.key === 'Tab') { ev.preventDefault(); closeMenu(true); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); bs[(i + 1) % bs.length].focus(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
      else if ((ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') && i >= 0 && bs[i].closest('.row')) {
        const row = bs.filter(b => b.closest('.row')), k = row.indexOf(bs[i]) + (ev.key === 'ArrowRight' ? 1 : -1);
        ev.preventDefault(); row[(k + row.length) % row.length].focus();
      } else if (ev.key === 'Home' || ev.key === 'End') { ev.preventDefault(); bs[ev.key === 'Home' ? 0 : bs.length - 1].focus(); }
      ev.stopPropagation();
    });
    document.addEventListener('pointerdown', ev => { if (!ev.target.closest('#menu')) closeMenu(); }, true);
    // Ctrl+R never reloads the window (that would lose the undo history, the selection and the file the drawing is
    // saved to), wherever the keys are: taken first, before any part of the page keeps the key to itself
    window.addEventListener('keydown', ev => { if (isReload(ev)) ev.preventDefault(); }, true);
    window.addEventListener('blur', () => closeMenu());
    window.addEventListener('resize', () => closeMenu());
    // Shift+F10 and the menu key open it for the selection (the drawing has the keys); the browser's own menu not
    let keyed = 0;
    window.addEventListener('keydown', ev => {
      if (!(ev.key === 'ContextMenu' || (ev.key === 'F10' && ev.shiftKey))) return;
      const a = document.activeElement;
      if (document.querySelector('dialog[open]') || (a && a !== document.body && a !== $('canvas'))) return;
      ev.preventDefault();
      keyed = Date.now();
      menuFromKeys();
    });
    document.addEventListener('contextmenu', ev => {
      if (ev.target.closest && ev.target.closest('#menu')) ev.preventDefault();
      else if (Date.now() - keyed < 400) ev.preventDefault();
    });
  }

  // Keys and tips, under small headings (two columns on a wide window). at: a section to open at ('text': Text and
  // labels).
  // keys, each combination kept on one line (a long cell wraps between them)
  const K = (...keys) => keys.map(k => `<span class="k">${k === '+' ? '<kbd>+</kbd>' : k.split('+').map(x => `<kbd>${x}</kbd>`).join('+')}</span>`).join(' ');
  const keyRows = rows => `<table>${rows.map(([k, t]) => `<tr><td>${k}</td><td>${t}</td></tr>`).join('')}</table>`;
  UI.help = at => UI.dialog(`<h2>Keys and tips</h2><div class="help"><div class="cols">
    <section><h4 id="help-tools">Tools</h4>${keyRows([
      [K('W'), 'Wire. Click to start and to bend, click a pin or a wire to end; <kbd>Enter</kbd> or a double-click ends it where it is. Or drag from any pin.'],
      [K('A'), 'Arrow: drag from the tail to the head, then type its label. Its colour is in its properties.'],
      [K('T'), 'Text: click and type, <kbd>Enter</kbd> ends it.'],
      [K('B'), 'Box (a gate driver, a controller): drag it. It comes as a plain black frame without a fill; for the sheet\'s look tick Dashed and pick a Fill in its properties.'],
      [K('Esc'), 'Ends the wire being drawn at its last click and keeps it (with only its start clicked there is none); the Wire tool stays. Cancels a drag: what moved goes back, a wire dragged from a pin or an arrow being drawn is dropped. Else back to Select (a symbol being placed is not placed), then from a part in a group to the group, then lets go of the selection. In an edit box: leaves the text as it was.'],
      ['Basic shapes', 'Square, rectangle, circle, ellipse, triangle and diamond, in the palette: click one, then click where it goes, or drag its size (<kbd>Shift</kbd>: as wide as high). A corner sizes it later; a double-click inside types its text. Fill, line and shape are in its properties.'],
      ['Palette', 'Click a symbol, then click where it goes (<kbd>Shift</kbd>+click keeps placing); or drag it in. ' + K('Ctrl+F') + ' or <kbd>/</kbd> searches the symbols; <kbd>Enter</kbd> there (or on a symbol) picks one, <kbd>Enter</kbd> again places it in the middle of the view.'],
    ])}</section>
    <section><h4 id="help-edit">Edit</h4>${keyRows([
      [K('Ctrl+C', 'X', 'V', 'D'), 'Copy, cut, paste, duplicate. Paste puts it where the mouse is on the drawing (with the mouse where it was at the copy: beside it; what was cut: back where it was). Copies take the next free name (R_2 → R_3).'],
      [K('Ctrl+A'), 'Select all.'],
      ['<span class="k"><kbd>Shift</kbd>+click</span>', 'Add to the selection; while placing: keep placing.'],
      [K('Del'), 'Delete the selection (or <kbd>Backspace</kbd>).'],
      [K('Ctrl+Z'), 'Undo.'],
      [K('Ctrl+Y') + ' ' + K('Ctrl+Shift+Z'), 'Redo.'],
      ['Right click', 'Menu for what is under the pointer (right drag pans). ' + K('Shift+F10') + ' or the menu key opens it for the selection.'],
    ])}</section>
    <section><h4 id="help-arrange">Arrange</h4>${keyRows([
      [K('R') + ' ' + K('Ctrl+R'), 'Rotate 90° clockwise (also while placing, or while dragging: the drag goes on).'],
      [K('Shift+R') + ' ' + K('Shift+Ctrl+R'), 'Rotate 90° anticlockwise.'],
      [K('H', 'V'), 'Mirror horizontally, vertically (also while placing or dragging).'],
      [K('Ctrl+L'), 'Lock the selection: it can no longer be clicked, moved, turned or deleted, and its wires no longer stretch; its pins still take new wires. ' + K('Ctrl+Shift+L') + ' unlocks everything; right-click a locked item to unlock just it.'],
      [K('Ctrl+G'), 'Group the selection: a click then takes all of it, and it moves, turns, copies and deletes as one. Click a part of it again to select that part alone (<kbd>Esc</kbd>: back to the group). A wire drawn between two parts of a group joins it. ' + K('Ctrl+Shift+G') + ' ungroups.'],
      [K('Ctrl+]') + ' ' + K('Ctrl+['), 'Bring the selection forward, send it backward: past the next thing it overlaps. ' + K('Ctrl+Shift+]') + ' to the front, ' + K('Ctrl+Shift+[') + ' to the back.'],
      ['Arrows', 'Move the selection one grid step; <kbd>Alt</kbd>-drag moves in quarter steps.'],
      ['Corners', 'Drag a corner of a selected part to make it larger or smaller (quarter steps; <kbd>Shift</kbd>: 1 % steps), or type its Size (%); Standard size puts it back. Lines keep their width.'],
    ])}</section>
    <section><h4 id="help-text">Text and labels</h4>${keyRows([
      ['Double-click ' + K('F2'), 'Edit a text, a box\'s text or an arrow\'s label where it is; on a part\'s label, the line clicked (its name or its value); on a wire, type a label beside it. ' + K('F2') + ' or <kbd>Enter</kbd> edits the selected item (<kbd>T</kbd> is always the Text tool).'],
      [K('Enter'), 'Keeps it; ' + K('Shift+Enter') + ' starts a new line in a text or a box; <kbd>Esc</kbd> leaves it as it was.'],
    ])}
      <p>Labels are typed as in LaTeX:</p>
      <table class="tex">
        <tr><td>_</td><td>subscript: <code>U_in</code>, <code>i_{L,max}</code></td></tr>
        <tr><td>^</td><td>superscript: <code>x^2</code>, <code>e^{-t/\\tau}</code>, <code>I_{rms}^2</code> (both on one letter)</td></tr>
        <tr><td>{…}</td><td>groups what goes down or up: <code>U_{DC}</code></td></tr>
        <tr><td>\\alpha … \\Omega</td><td>Greek letters; <code>\\pm</code> <code>\\leq</code> <code>\\approx</code> <code>\\to</code> <code>\\infty</code> <code>\\degree</code> and most other symbols</td></tr>
        <tr><td>\\mathrm{…}</td><td><code>\\mathrm{rms}</code>, <code>\\mathbf{B}</code>, <code>\\hat{u}</code>, <code>\\overline{Q}</code>, <code>\\frac{1}{2\\pi f}</code>, <code>\\sqrt{LC}</code></td></tr>
        <tr><td>\\, \\quad</td><td>spaces</td></tr>
      </table>
      <p class="hint">A space after a command only ends it (<code>\\Delta U</code>: Δ<i>U</i>). <code>\\_</code> <code>\\^</code> <code>\\{</code> <code>\\}</code> <code>\\\\</code> type the character; unknown commands show as typed.</p>
    </section>
    <section><h4 id="help-view">View</h4>${keyRows([
      [K('F'), 'Zoom to the drawing.'],
      [K('Shift+F'), 'The whole page.'],
      [K('+') + ' ' + K('−'), 'Zoom in, out (or <kbd>Ctrl</kbd> with them); the wheel zooms at the pointer.'],
      [K('Ctrl+0'), 'Zoom to fit, as <kbd>F</kbd>.'],
      ['Pan', 'Middle drag, right drag or <kbd>Space</kbd>+drag; <kbd>Shift</kbd>+wheel scrolls sideways.'],
      [K('#'), 'Grid on and off. Everything snaps to the symbol sheet\'s grid (1.32 mm), text in quarter steps.'],
    ])}</section>
    <section><h4 id="help-file">File</h4>${keyRows([
      [K('Ctrl+S'), 'Save; ' + K('Ctrl+Shift+S') + ' saves as a new file.'],
      [K('Ctrl+O'), 'Open a drawing, an SVG exported with its drawing, or a PLECS (.plecs) or LTspice (.asc) schematic: it becomes a drawing of its own, the file stays as it is. Dropping the file on the drawing does the same.'],
      [K('Ctrl+E'), 'Export SVG or PNG.'],
      [K('Ctrl+Alt+N'), 'New drawing.'],
      [K('F1') + ' ' + K('?'), 'These keys and tips.'],
    ])}</section>
    <section><h4 id="help-tips">Tips</h4>${keyRows([
      ['Examples', 'The symbol sheet\'s circuits, top of the palette: click one to add it beside your drawing, or drag it where you want it. What the sheet drew by hand comes as a Graphic: it moves, turns, sizes and takes wires like a part.'],
      ['Drawings', 'The sheet\'s other drawings, at the end of the palette: lab equipment (oscilloscopes, a signal generator, analysers), waveforms and plots, hardware (heat sinks, PCBs, housings, cores), energy icons and ladder logic. Each is a Graphic; the texts of axes come as texts to edit.'],
      ['Sizes', 'Every part comes at the sheet\'s standard size.'],
    ])}
      <p class="hint">Following the symbol sheet: draw at the final size, variables in italic and indices upright (<i>U</i><sub>in</sub>), a space between number and unit (100 µH), an arrow for a voltage beside the element and one for a current on the wire (the scheme's Voltage and Current colours are among an arrow's colours).</p>
    </section>
    </div></div>
    <div class="foot"><button class="primary" value="ok">Close</button></div>`, (form, dlg) => {
    const h = at && form.querySelector('#help-' + at);
    if (h) dlg.scrollTop = Math.max(0, h.getBoundingClientRect().top - dlg.getBoundingClientRect().top - 12);
  });

  UI.settingsDialog = () => {
    const s = UI.settings;
    // the colour around the page: the theme's, until another is picked
    const canvasColour = () => hex6(getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim());
    const html = `<h2>Settings</h2>
      <h4>Look</h4>
      ${row('Theme', sel('theme', s.theme, [['auto', 'Auto (as Windows)'], ['light', 'Light'], ['dark', 'Dark']]))}
      ${row('Around the page', `<input type="color" data-k="workspace" value="${esc(hex6(s.workspace || canvasColour()))}"> <button type="button" data-act="wsReset" title="The theme's colour">Reset</button>`)}
      ${chk('darkPaper', s.darkPaper, 'Dark page when the theme is dark (on screen only; exports keep their colours)')}
      ${chk('grid', E.grid, 'Show the grid (#)')}
      <h4>New drawings</h4>
      ${row('Colour scheme', sel('newScheme', s.newScheme, Object.entries(SE.schemes.SCHEMES).filter(([k]) => k !== 'custom').map(([k, v]) => [k, v.name])))}
      ${row('Page', sel('newPage', s.newPage, pageOptions(s.newPage)))}
      ${row('Font', sel('newFont', s.newFont, fontOptions(s.newFont).filter(o => o[0] !== '__other')))}
      ${row('Text size', `<input type="number" data-k="newFontPt" value="${+pt(s.newFontSize).toFixed(1)}" step="0.5" min="3" max="72">` + unit('pt'))}
      <h4>Updates</h4>
      ${row('Symbol library', sel('autoUpdate', s.autoUpdate, [['pull', 'Download and tell me'], ['ask', 'Ask before downloading'], ['off', 'Never check']]))}
      <p class="hint">Asks GitHub (${esc(SE.update.REPO)}) for a newer symbol sheet at start; nothing about your drawings is sent.</p>
      ${row('Editor', sel('appUpdates', s.appUpdates, [['notify', 'Tell me of new releases'], ['off', 'Never check']]))}
      <p class="hint">Asks GitHub (${esc(SE.update.appRepo())}) for the editor’s latest release, at start and twice a day; nothing about your drawings is sent. The installed editor installs new releases itself, when it starts and while it is open (it then offers to restart).</p>
      <div class="foot"><button value="" class="primary">Close</button></div>`;
    UI.dialog(html, form => {
      form.addEventListener('change', ev => {
        const n = ev.target, k = n.dataset.k;
        if (!k) return;
        if (k === 'grid') { E.toggleGrid(n.checked); return; }
        if (k === 'newFontPt') s.newFontSize = mm(+n.value) || SE.STYLE.font;
        else s[k] = n.type === 'checkbox' ? n.checked : n.value;
        UI.saveSettings(); UI.applySettings();
      });
      form.addEventListener('input', ev => { if (ev.target.dataset.k === 'workspace') { s.workspace = ev.target.value; UI.saveSettings(); UI.applySettings(); } });
      form.addEventListener('click', ev => {
        if (ev.target.dataset.act === 'wsReset') {
          s.workspace = ''; UI.saveSettings(); UI.applySettings();
          const c = form.querySelector('[data-k="workspace"]');
          if (c) c.value = canvasColour();
        }
      });
    });
  };

  // ------------------------------------------------------------ wiring up
  UI.init = () => {
    initMenu();
    const p = $('props');
    p.addEventListener('beforeinput', ev => { const n = ev.target; if (n.type === 'text' || n.tagName === 'TEXTAREA') SE.spaceBreaks(ev); });
    p.addEventListener('input', onInput);
    p.addEventListener('change', onInput);
    p.addEventListener('click', onClick);
    p.addEventListener('focusin', ev => { if (ev.target.dataset && ev.target.dataset.k) fieldCp = null; });
    p.addEventListener('focusout', ev => { if (ev.target.dataset && (ev.target.dataset.k || ev.target.dataset.role)) endVisit(); });
    p.addEventListener('keydown', ev => {
      const n = ev.target;
      // the arrows in an empty number field step from what it shows, not from 0: a Size left empty (the selection's
      // sizes differ) steps each item's own size; another field steps from its placeholder (the drawing's width …)
      if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && n.tagName === 'INPUT' && n.type === 'number' && n.value === '' && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        if (n.dataset.k === 'size') { ev.preventDefault(); stepSizes(n, ev.key === 'ArrowUp' ? 1 : -1); return; }
        if (n.placeholder !== '' && isFinite(+n.placeholder)) n.value = n.placeholder;
      }
      // a row of swatches: the arrow keys move along it
      // (the drawing does not get them: its arrow keys move the selection, its Space pans)
      if (/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(ev.key) && n.closest('.swatches[data-color]') && (n.tagName === 'BUTTON' || n.dataset.any)) { ev.preventDefault(); ev.stopPropagation(); moveSwatch(n, ev.key); return; }
      if (n.tagName === 'BUTTON' && (ev.key === ' ' || ev.key === 'Enter') && byKeys(n)) { ev.stopPropagation(); return; }
      if (ev.key === 'Enter' && n.tagName === 'INPUT' && !n.dataset.any) { n.blur(); $('canvas').focus(); }
      // Esc only gives the keys back to the drawing (from a button too: the selection stays)
      if (ev.key === 'Escape') { ev.stopPropagation(); n.blur(); $('canvas').focus(); }
    });
    // the mouse on an empty number field steps from what it shows, as the arrows do: its spin buttons and the wheel
    p.addEventListener('mousedown', ev => {
      spinEnd();
      const n = ev.target;
      if (ev.button !== 0 || !fromEmpty(n)) return;
      n.value = n.placeholder;
      spin = { n, base: n.value, stepped: false };
    });
    window.addEventListener('mouseup', spinEnd, true);
    window.addEventListener('blur', spinEnd);
    p.addEventListener('keydown', spinEnd, true);
    p.addEventListener('wheel', ev => {
      const n = ev.target;
      if (n !== document.activeElement || !fromEmpty(n) || !ev.deltaY) return;
      if (n.dataset.k === 'size') { ev.preventDefault(); stepSizes(n, ev.deltaY < 0 ? 1 : -1); return; }
      n.value = n.placeholder;
    }, { passive: false });
    $('search').addEventListener('input', buildPalette);
    $('search').addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { const t = $('groups').querySelector('.tile[data-sym], .tile[data-shape]') || $('groups').querySelector('.tile'); if (t) arm(t); $('canvas').focus(); }
      if (ev.key === 'Escape') { $('search').value = ''; buildPalette(); $('canvas').focus(); }
    });
    const groups = $('groups');
    groups.addEventListener('click', ev => { const t = ev.target.closest('.tile'); if (t) { arm(t); $('canvas').focus({ preventScroll: true }); } });
    groups.addEventListener('keydown', ev => {
      const t = ev.target.closest('.tile');
      if (!t) return;
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); arm(t); $('canvas').focus(); }
      else if (/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(ev.key)) { ev.preventDefault(); ev.stopPropagation(); moveTile(t, ev.key); }
    });
    groups.addEventListener('dragstart', ev => {
      const t = ev.target.closest('.tile');
      if (!t) return;
      if (t.dataset.logo) { ev.dataTransfer.setData('text/x-logo', t.dataset.logo); ev.dataTransfer.effectAllowed = 'copy'; return; }
      if (t.dataset.shape) { ev.dataTransfer.setData('text/x-shape', t.dataset.shape); ev.dataTransfer.effectAllowed = 'copy'; return; }
      if (t.dataset.ex) { ev.dataTransfer.setData('text/x-example', t.dataset.ex); ev.dataTransfer.effectAllowed = 'copy'; return; }
      ev.dataTransfer.setData('text/x-symbol', t.dataset.sym);
      ev.dataTransfer.effectAllowed = 'copy';
    });
    E.on('sel', () => renderProps());
    E.on('doc', what => { if (what !== 'props') renderProps(); });
    E.on('editLabel', () => {
      const it = E.selected()[0];
      renderProps(it && it.t === 'arrow' ? 'label' : 'name');
    });
    E.on('editText', () => renderProps('text'));
    E.on('sized', v => { const n = document.querySelector('#props [data-k="size"]'); if (n && document.activeElement !== n) n.value = +(v * 100).toFixed(1); });
    initFocus();
    initToolbar();
    initRegions();
    initEmpty();
  };

  // ------------------------------------------------------------ the keys after a click
  // A button of the toolbar, the status bar or the properties clicked with the pointer gives the keys to the drawing
  // (as the palette's tiles do), before it acts: Space then pans and does not press it again, and a dialog it opens
  // gives them back to the drawing. A button the keys reached (Tab, F6, the arrows of a row of swatches) keeps them:
  // Space and Enter press it, and the drawing does not get them.
  let viaKeys = false;
  const keyed = new WeakSet();         // controls that got the focus from the keys
  const byKeys = n => keyed.has(n);
  UI.byKeys = byKeys;
  // The control the last key was pressed on, while it keeps the focus and the pointer is not pressed: a change there
  // (a select stepped, a box ticked, a button pressed) came from the keys, and the keys stay on it when the panel is
  // drawn anew (renderProps). The pointer's changes give them to the drawing.
  let keysOn = null;
  function initFocus() {
    window.addEventListener('keydown', ev => { viaKeys = true; keysOn = ev.target; }, true);
    // (the pointer pressed on the control that has the focus: no longer reached by the keys, though no focusin comes)
    window.addEventListener('pointerdown', () => { viaKeys = false; keysOn = null; keyed.delete(document.activeElement); }, true);
    document.addEventListener('focusin', ev => {
      if (viaKeys) keyed.add(ev.target); else keyed.delete(ev.target);
      // back from a dialog answered from the keys (the last key was in it, it is closed now): the control that opened
      // it has the keys, as if the key had been pressed on it (Start from … keeps them as the panel is drawn anew)
      const dlg = keysOn && keysOn.closest && keysOn.closest('dialog');
      if (ev.target !== keysOn) keysOn = dlg && !dlg.open ? ev.target : null;
    }, true);
    const regions = '.top, #status, #props, #banner';
    document.addEventListener('click', ev => {
      const b = ev.target.closest && ev.target.closest('button');
      if (b && ev.detail > 0 && b.closest(regions)) $('canvas').focus({ preventScroll: true });
    }, true);
    // a press on a button released off it (no click): the button keeps the focus the press gave it; the drawing
    // gets the keys back, so Space and Enter do not press it later
    document.addEventListener('pointerup', () => setTimeout(() => {
      const a = document.activeElement;
      if (a && a.tagName === 'BUTTON' && a.closest(regions) && !byKeys(a) && !document.querySelector('dialog[open]')) $('canvas').focus({ preventScroll: true });
    }), true);
    // Space and Enter on a button of the toolbar or the status bar: the button's, if the keys brought them there (on
    // one the pointer left focused, a press released elsewhere, Space pans); the properties do the same (UI.init)
    for (const n of document.querySelectorAll('.top, #status')) {
      n.addEventListener('keydown', ev => { if (ev.target.tagName === 'BUTTON' && (ev.key === ' ' || ev.key === 'Enter') && byKeys(ev.target)) ev.stopPropagation(); });
    }
    // The arrow keys on a button of these (not a swatch: its row has its own, in the properties): to the next button
    // of its row (a toolbar's group, the Arrange row, a row of buttons, a bar), Home and End to its ends; never to the
    // drawing, where they would move the selection.
    document.addEventListener('keydown', ev => {
      const n = ev.target;
      if (!/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(ev.key) || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      if (!n || n.tagName !== 'BUTTON' || !n.closest(regions) || n.closest('.swatches[data-color]')) return;
      ev.preventDefault(); ev.stopPropagation();
      const row = n.closest('[role="toolbar"], [role="group"], .btns, .bar');
      const bs = row ? [...row.querySelectorAll('button')].filter(b => !b.disabled && b.offsetParent) : [];
      const i = bs.indexOf(n);
      if (i < 0) return;
      const j = { ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: bs.length - 1 }[ev.key];
      const m = bs[Math.max(0, Math.min(bs.length - 1, j))];
      if (m && m !== n) m.focus();
    });
  }

  // ------------------------------------------------------------ the toolbar's state
  // The tools and Grid say whether they are on (aria-pressed, from the class the editor gives them); Undo and Redo
  // are off with nothing to undo or redo, the Arrange buttons and Delete with nothing selected (rotate and mirror
  // also turn a symbol being placed).
  function initToolbar() {
    const top = document.querySelector('.top');
    // on a narrow window the rest of the toolbar is on a second row: its first group then has no divider before it
    const rest = top.querySelector('.rest'), brand = top.querySelector('.brand');
    const wrapped = () => top.classList.toggle('wrapped', !!rest && !!brand && rest.offsetTop > brand.offsetTop + brand.offsetHeight / 2);
    new ResizeObserver(wrapped).observe(top);
    wrapped();
    const pressed = () => top.querySelectorAll('[data-tool], #gridBtn').forEach(b => b.setAttribute('aria-pressed', b.classList.contains('on')));
    new MutationObserver(pressed).observe(top, { subtree: true, attributes: true, attributeFilter: ['class'] });
    pressed();
    const btn = c => top.querySelector(`[data-cmd="${c}"]`);
    let queued = false;
    const sync = () => {
      queued = false;
      const set = (c, on) => { const b = btn(c); if (b && b.disabled === on) b.disabled = !on; };
      set('undo', E.hist.length > 0);
      set('redo', E.redoStack.length > 0);
      const n = E.sel.size, placing = E.tool === 'place' && E.place && !E.place.logo;
      for (const c of ['rotateBack', 'rotate', 'mirrorH', 'mirrorV']) set(c, n > 0 || !!placing);
      set('lock', n > 0);
      // Group, or Ungroup in its place when what is selected is a group (or in one) and nothing is left to group
      const can = E.canGroup(), open = !can && E.canUngroup(), g = btn('group'), u = btn('ungroup');
      set('group', can);
      if (g && u && u.hidden === open) {
        const had = document.activeElement === g || document.activeElement === u;
        g.hidden = open; u.hidden = !open;
        if (had) (open ? u : can ? g : $('canvas')).focus({ preventScroll: true });       // the keys stay where they were
      }
      set('delete', n > 0);
    };
    const later = () => { if (!queued) { queued = true; requestAnimationFrame(sync); } };
    for (const ev of ['sel', 'doc', 'dirty', 'tool', 'file']) E.on(ev, later);
    // the panel's fields keep their own undo steps (one per visit): their end changes the history too
    window.addEventListener('keyup', later, true);
    window.addEventListener('pointerup', later, true);
    document.addEventListener('focusout', later, true);
    sync();
    // the status bar's hint: its whole text in its title, as it is cut off on a narrow window
    const hint = $('stHint');
    const title = () => { if (hint.title !== hint.textContent) hint.title = hint.textContent; };
    new MutationObserver(title).observe(hint, { childList: true, characterData: true, subtree: true });
    title();
  }

  // ------------------------------------------------------------ the regions, from the keys
  // F6 and Shift+F6 go round the toolbar, the symbol search, the drawing and the properties.
  function initRegions() {
    const regions = [
      () => document.querySelector('.top [data-tool][aria-pressed="true"]') || document.querySelector('.top button'),
      () => $('search'),
      () => $('canvas'),
      () => $('props').querySelector('input, select, textarea, button:not([tabindex="-1"])'),
    ];
    const where = a => !a ? 2 : a.closest('.top') ? 0 : a.closest('#palette') ? 1 : a.closest('#props') ? 3 : 2;
    // the drawing shows a focus ring when Tab or F6 brought the keys to it, not when a click, Enter or Esc did
    const svg = $('canvas');
    let nav = false;
    window.addEventListener('keydown', ev => { nav = ev.key === 'Tab' || ev.key === 'F6'; }, true);
    window.addEventListener('pointerdown', () => { nav = false; svg.classList.remove('kbfocus'); }, true);
    svg.addEventListener('focus', () => svg.classList.toggle('kbfocus', nav));
    svg.addEventListener('blur', () => svg.classList.remove('kbfocus'));
    window.addEventListener('keydown', ev => {
      if (ev.key !== 'F6' || ev.ctrlKey || ev.altKey || ev.metaKey || document.querySelector('dialog[open]')) return;
      ev.preventDefault();
      closeMenu();
      let i = where(document.activeElement);
      for (let k = 0; k < regions.length; k++) {
        i = (i + (ev.shiftKey ? regions.length - 1 : 1)) % regions.length;
        const n = regions[i]();
        if (n) { n.focus(); return; }
      }
    }, true);
  }

  // ------------------------------------------------------------ an empty drawing
  // What to do first, over the page while the drawing is empty: drag a symbol in, or start from an example (the link
  // opens the palette's Examples). A sized page also keeps the grid on it, so that its edge reads.
  function initEmpty() {
    const box = $('emptyHint');
    const show = () => {
      box.hidden = E.doc.items.length > 0 || E.tool !== 'select';
      const pg = E.doc.page || {};
      const clip = pg.size && pg.size !== 'fit' ? 'url(#pageClip)' : null;
      for (const id of ['gridMinorRect', 'gridMajorRect']) {
        const r = $(id);
        if (r && (r.getAttribute('clip-path') || null) !== clip) { if (clip) r.setAttribute('clip-path', clip); else r.removeAttribute('clip-path'); }
      }
    };
    E.on('doc', show); E.on('tool', show);
    show();
    // while something is dragged (a symbol, a file), the link takes no pointer: a drop on it goes to the page
    const html = document.documentElement, dragging = on => html.classList.toggle('dragging', on);
    document.addEventListener('dragstart', () => dragging(true), true);
    document.addEventListener('dragenter', () => dragging(true), true);
    // it ends with a drop or the drag's end; a file dragged out of the window again: the pointer moving (no pointer
    // events come during a drag)
    for (const t of ['dragend', 'drop', 'pointermove', 'pointerdown']) document.addEventListener(t, () => dragging(false), true);
    box.addEventListener('click', ev => {
      if (!ev.target.closest('[data-act="examples"]')) return;
      const d = $('groups').querySelector('details[data-g="Examples"]');
      if (!d) return;
      d.open = true;
      d.scrollIntoView({ block: 'start', behavior: 'smooth' });
      const t = d.querySelector('.tile');
      if (t) t.focus({ preventScroll: true }); else d.querySelector('summary').focus({ preventScroll: true });
    });
  }
})(window.SE = window.SE || {});
