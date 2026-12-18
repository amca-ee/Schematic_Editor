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
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms || 2600);
  };

  // ------------------------------------------------------------ palette
  const tileSvg = s => {
    const b = s.box, p = 0.4;
    const vb = [b[0] * G - p, b[1] * G - p, (b[2] - b[0]) * G + 2 * p, (b[3] - b[1]) * G + 2 * p].map(f).join(' ');
    return `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg">${s.markup}</svg>`;
  };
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
    const open = new Set([...groups.querySelectorAll('details[open]')].map(d => d.dataset.g));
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
        box.innerHTML = list.map(x => `<div class="tile${x.w / Math.max(1, x.h) > 2.2 ? ' wide' : ''}" draggable="true" tabindex="0" role="button" data-ex="${esc(x.id)}" title="${esc(x.name)}: click to add it beside the drawing, or drag it where you want it"><img alt="" draggable="false" src="${exampleImg(x)}"><span>${esc(x.name)}</span></div>`).join('') || '<p class="hint">No examples in this library.</p>';
      };
      if (d.open) fill();
      d.addEventListener('toggle', () => { if (d.open) fill(); });
      groups.appendChild(d);
    }
    const by = new Map();
    for (const s of lib.symbols) {
      if (q && !(s.name.toLowerCase().includes(q) || s.group.toLowerCase().includes(q) || s.id.toLowerCase().includes(q))) continue;
      if (!by.has(s.group)) by.set(s.group, []);
      by.get(s.group).push(s);
    }
    for (const [g, list] of by) {
      const d = document.createElement('details');
      d.className = 'grp'; d.dataset.g = g;
      d.open = !!q || open.has(g) || (first && ['Passive', 'Diodes and thyristors', 'Transistors', 'Sources and loads', 'Connections'].includes(g));
      d.innerHTML = `<summary>${esc(g)} <span class="hint">${list.length}</span></summary><div class="tiles"></div>`;
      const fill = () => {
        const box = d.querySelector('.tiles');
        if (box.children.length) return;
        box.innerHTML = list.map(s => `<div class="tile${E.place && E.place.id === s.id ? ' armed' : ''}" draggable="true" tabindex="0" role="button" data-sym="${esc(s.id)}" title="${esc(s.name)}">${tileSvg(s)}</div>`).join('');
      };
      if (d.open) fill();
      d.addEventListener('toggle', () => { if (d.open) fill(); });
      groups.appendChild(d);
    }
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
        box.innerHTML = list.map(x => `<div class="tile${x.w / Math.max(1, x.h) > 2.6 ? ' wide' : ''}" draggable="true" tabindex="0" role="button" data-ex="${esc(x.id)}" title="${esc(x.name)}: click to add it beside the drawing, or drag it where you want it"><img alt="${esc(x.name)}" draggable="false" src="${exampleImg(x)}"></div>`).join('') || '<p class="hint">No drawings in this library.</p>';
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
        return `<div class="tile${light ? ' dark' : ''}${k === 'wordmark' ? ' wide' : ''}" draggable="true" tabindex="0" role="button" data-logo="${k}|${c}" title="${esc(L.name)}, ${esc(cn)}">` +
          `<svg viewBox="${f(-0.06 * L.vb[2])} ${f(-0.08 * L.vb[3])} ${f(1.12 * L.vb[2])} ${f(1.16 * L.vb[3])}" xmlns="http://www.w3.org/2000/svg"><g fill="${c}">${L.paths.map(d => `<path d="${d}"/>`).join('')}</g></svg></div>`;
      }).join('') + '</div>';
      groups.appendChild(d);
    }
    if (!groups.children.length) groups.innerHTML = '<p class="hint">No symbol matches.</p>';
  }
  UI.buildPalette = buildPalette;
  function armTile(id) {
    E.setTool('place', { id, r: 0, m: false });
    document.querySelectorAll('.tile').forEach(t => t.classList.toggle('armed', t.dataset.sym === id));
  }
  function armLogo(v) {
    const [logo, color] = v.split('|');
    E.setTool('place', { logo, color });
    document.querySelectorAll('.tile').forEach(t => t.classList.toggle('armed', t.dataset.logo === v));
  }
  E.on('tool', t => { if (t !== 'place') document.querySelectorAll('.tile.armed').forEach(n => n.classList.remove('armed')); });
  // A tile: an example goes in at once; a symbol or a logo arms the placing tool.
  function arm(t) {
    if (t.dataset.ex) { E.insertExample(E.exampleById(t.dataset.ex)); return; }
    if (t.dataset.logo) armLogo(t.dataset.logo); else armTile(t.dataset.sym);
  }

  // ------------------------------------------------------------ colour picker
  const ROLE_DEFAULT = { part: '@line', wire: '@line', arrow: null, text: '@line', box: '@line' };
  // A row of swatches: the scheme's roles first (they follow the scheme), then its palette, then any colour.
  function colorRow(key, value, opts) {
    opts = opts || {};
    const doc = E.doc, sc = SE.schemes.scheme(doc);
    let s = `<div class="swatches" data-color="${key}">`;
    if (opts.none) s += `<button type="button" class="sw none${value === 'none' ? ' on' : ''}" data-v="none" title="None"></button>`;
    for (const [r, label] of SE.schemes.ROLES) {
      if (opts.roles && !opts.roles.includes(r)) continue;
      const c = sc.roles[r];
      s += `<button type="button" class="sw${value === '@' + r ? ' on' : ''}" data-v="@${r}" style="background:${c}" title="${esc(label)} (follows the colour scheme)"></button>`;
    }
    s += '<span style="width:6px"></span>';
    const pal = opts.palette || sc.palette, names = opts.names || sc.names;
    for (const c of pal) {
      const nm = (names && names[c]) || c;
      s += `<button type="button" class="sw${value && value.toLowerCase() === c.toLowerCase() ? ' on' : ''}" data-v="${c}" style="background:${c}" title="${esc(nm)}"></button>`;
    }
    const cur = SE.schemes.color(doc, value && value !== 'none' ? value : null, opts.dflt || '#000000') || '#000000';
    s += `<input type="color" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#000000'}" title="Any colour" data-any="1"></div>`;
    return s;
  }
  UI.colorRow = colorRow;

  // ------------------------------------------------------------ properties
  // A labelled row; the label names the row's first field for screen readers.
  const row = (label, html) => {
    const name = String(label).replace(/<[^>]*>/g, '');
    html = html.replace(/<(input|select|textarea)(?![^>]*aria-label)/, `<$1 aria-label="${esc(name)}"`);
    return `<div class="row"><label>${label}</label>${html}</div>`;
  };
  const chk = (key, on, label) => `<label class="chk"><input type="checkbox" data-k="${key}"${on ? ' checked' : ''}> ${label}</label>`;
  const num = (key, v, step, min, max) => `<input type="number" data-k="${key}" value="${v == null ? '' : f(v)}" step="${step || 0.1}"${min != null ? ` min="${min}"` : ''}${max != null ? ` max="${max}"` : ''}>`;
  const txt = (key, v, ph) => `<input type="text" data-k="${key}" value="${esc(v || '')}" placeholder="${esc(ph || '')}" spellcheck="false">`;
  const sel = (key, v, options) => `<select data-k="${key}">${options.map(o => Array.isArray(o) ? `<option value="${esc(o[0])}"${String(o[0]) === String(v) ? ' selected' : ''}>${esc(o[1])}</option>` : o).join('')}</select>`;
  const pt = mm => mm / 0.352778;            // mm → pt
  const mm = p => p * 0.352778;

  function fontOptions(cur, withDefault) {
    const fonts = SE.schemes.FONTS.filter(x => SE.schemes.installed(x.css) || x.css === cur);
    const opts = withDefault ? [[ '', withDefault ]] : [];
    for (const x of fonts) opts.push([x.css, x.label]);
    if (cur && !fonts.some(x => x.css === cur)) opts.push([cur, cur]);
    opts.push(['__other', 'Other installed font …']);
    return opts;
  }
  function pageOptions(cur) {
    let s = '', g = null;
    for (const p of SE.schemes.PAGES) {
      if (p.group !== g) { if (g) s += '</optgroup>'; g = p.group; if (g) s += `<optgroup label="${esc(g)}">`; }
      s += `<option value="${p.id}"${p.id === cur ? ' selected' : ''}>${esc(p.name)}</option>`;
    }
    return [s + (g ? '</optgroup>' : '')];
  }

  function docPanel() {
    const d = E.doc, pg = d.page, sc = SE.schemes.scheme(d);
    const def = SE.schemes.PAGES.find(p => p.id === pg.size) || {};
    let s = '<h3>Drawing</h3>';
    s += row('Title', txt('doc.title', d.title, 'untitled'));
    s += '<h4>Page</h4>';
    s += row('Size', sel('doc.page.size', pg.size, pageOptions(pg.size)));
    if (def.h) s += row('Orientation', sel('doc.page.orient', pg.orient, [['landscape', 'Landscape'], ['portrait', 'Portrait']]));
    if (pg.size === 'custom') s += row('Width (mm)', num('doc.page.w', pg.w, 1, 1)) + row('Height (mm)', num('doc.page.h', pg.h, 1, 1));
    if (pg.size === 'fit' || def.h === null) s += row('Margin (mm)', num('doc.page.margin', pg.margin, 0.5, 0));
    s += row('Background', '') + colorRow('doc.background', d.background, { none: true, roles: ['paper', 'fill'], dflt: '#ffffff' });
    s += '<p class="hint">The page colour; exports use it unless you pick another there. Crossed out: transparent.</p>';
    s += '<h4>Colours</h4>';
    s += row('Scheme', sel('doc.scheme', d.scheme, Object.entries(SE.schemes.SCHEMES).map(([k, v]) => [k, v.name])));
    s += `<p class="hint">${esc(sc.note)}</p>`;
    if (d.scheme === 'custom') {
      for (const [r, label] of SE.schemes.ROLES) s += row(label, `<input type="color" data-role="${r}" value="${sc.roles[r]}">`);
      s += `<div class="btns"><button type="button" data-act="customFrom">Start from …</button></div>`;
    } else {
      s += '<div class="swatches">' + SE.schemes.ROLES.map(([r, l]) => `<span class="sw" style="background:${sc.roles[r]}" title="${esc(l)}"></span>`).join('') + '</div>';
      s += `<div class="btns"><button type="button" data-act="customise">Customise</button></div>`;
    }
    s += '<h4>Text</h4>';
    s += row('Font', sel('doc.font.family', d.font.family, fontOptions(d.font.family)));
    s += row('Size (pt)', num('doc.font.pt', +pt(d.font.size).toFixed(2), 0.5, 3, 72));
    s += row('In symbols', sel('doc.symbolFont', d.symbolFont, fontOptions(d.symbolFont, 'As drawn in the sheet')));
    s += '<p class="hint">Labels: <code>U_{in}</code>, <code>i_L</code>, <code>\\alpha</code>. The sheet\'s guide: draw at the final size (e.g. 160 mm wide with 8–11 pt text).</p>';
    s += '<h4>Line widths</h4>';
    s += row('Wires (mm)', num('doc.lineWidth', d.lineWidth, 0.05, 0.05, 3).replace('<input', '<input list="lineWidths"'));
    s += row('Symbols (mm)', num('doc.symbolLineWidth', d.symbolLineWidth, 0.05, 0.05, 3).replace('<input', '<input list="lineWidths" placeholder="0.265"'));
    s += '<p class="hint">Wires also sets arrows and boxes. Symbols: the width of their lines (as drawn: 0.265 mm); thick parts stay thicker. ISO 128 widths: 0.18, 0.25, 0.35, 0.5, 0.7 mm.</p>';
    s += `<h4>Symbols</h4><p class="hint">This drawing keeps copies of the ${Object.keys(d.symbols).length} symbols it uses, so library updates do not change it.</p>`;
    s += `<div class="btns"><button type="button" data-act="refreshSymbols">Use the library's current symbols</button></div>`;
    return s;
  }

  const KIND = { part: 'Part', wire: 'Wire', arrow: 'Arrow', text: 'Text', box: 'Box', image: 'Picture', shape: 'Graphic' };
  function itemPanel(items) {
    const it = items[0], one = items.length === 1;
    const t = items.every(i => i.t === it.t) ? it.t : null;
    let s = `<h3>${one ? KIND[it.t] : `${items.length} items`}${one && it.t === 'part' && E.doc.symbols[it.sym] ? ` · <span class="hint">${esc(E.doc.symbols[it.sym].name)}</span>` : ''}</h3>`;
    if (one && it.t === 'part') {
      s += row('Name', txt('name', it.name, 'e.g. L_1, T_2'));
      s += row('Value', txt('value', it.value, 'e.g. 100 µH'));
      s += chk('nameItalic', it.nameItalic !== false, 'Name in italic (variable)');
      s += chk('showName', it.showName !== false, 'Show name') + chk('showValue', it.showValue !== false, 'Show value');
      s += '<div class="btns"><button type="button" data-cmd="rotateBack" title="Shift+R">⟲</button><button type="button" data-cmd="rotate" title="R">Rotate ⟳</button><button type="button" data-cmd="mirrorH" title="H">Mirror ⇋</button><button type="button" data-cmd="mirrorV" title="V">Mirror ⇵</button><button type="button" data-cmd="lock" title="Ctrl+L">Lock</button>';
      if (it.lo) s += '<button type="button" data-act="resetLabel">Label back</button>';
      s += '</div><p class="hint">Drag the label to move it.</p>';
    }
    if (one && it.t === 'arrow') {
      s += row('Label', txt('label', it.label, 'e.g. U_{in}, i_L'));
      s += chk('italic', it.italic !== false, 'Italic (variable)');
      s += '<div class="btns"><button type="button" data-act="flip">Reverse</button>';
      if (it.lo) s += '<button type="button" data-act="resetLabel">Label back</button>';
      s += '</div>';
    }
    if (one && (it.t === 'text' || it.t === 'box')) {
      s += row('Text', `<textarea data-k="text" spellcheck="false" placeholder="${it.t === 'box' ? 'e.g. Gate driver' : ''}">${esc(it.text || '')}</textarea>`);
      s += chk('italic', !!it.italic, 'Italic letters (variables)');
      if (it.t === 'text') {
        s += chk('bold', !!it.bold, 'Bold');
        s += row('Align', sel('anchor', it.anchor || 'start', [['start', 'Left'], ['middle', 'Centre'], ['end', 'Right']]));
      }
    }
    if (one && it.t === 'image') {
      if (it.logo) s = s.replace('<h3>Picture', `<h3>${esc((SE.LOGOS[it.logo] || {}).name || 'Logo')}`);
      else s += row('Name', txt('name', it.name, 'e.g. customer logo'));
      s += row('Width (mm)', `<input type="number" data-k="img.w" value="${+(it.w * G).toFixed(2)}" step="0.5" min="0.5">`);
      s += row('Height (mm)', `<input type="number" data-k="img.h" value="${+(it.h * G).toFixed(2)}" step="0.5" min="0.5">`);
      s += chk('img.keep', it.free !== true, 'Keep the proportions');
      if (it.src) {
        s += row('Opacity', `<input type="number" data-k="opacity" value="${it.opacity == null ? 1 : it.opacity}" step="0.1" min="0.1" max="1">`);
        s += '<div class="btns"><button type="button" data-act="replaceImage">Replace picture …</button></div>';
      }
      s += '<p class="hint">Drag the corner handle to resize (Shift: free proportions).</p>';
    }
    if (t === 'box') {
      s += row('Line', '') + colorRow('stroke', it.stroke || '@line', { none: true });
      s += row('Fill', '') + colorRow('fill', it.fill || 'none', { none: true });
      s += row('Corners (mm)', num('rx', it.rx || 0, 0.25, 0));
    }
    // colour
    const coloured = items.filter(i => !(i.t === 'image' && !i.logo));
    if (coloured.length) {
      const c0 = coloured[0];
      const cur = coloured.every(i => i.color === c0.color) ? c0.color : null;
      const dflt = c0.t === 'arrow' ? (c0.kind === 'voltage' ? '@voltage' : c0.kind === 'current' ? '@current' : '@line') : c0.t === 'image' ? '#3263CD' : '@line';
      const amca = SE.schemes.SCHEMES.amca;
      const brand = t === 'image' ? { palette: amca.palette, names: amca.names } : {};
      s += row(t === 'box' ? 'Text colour' : 'Colour', '') + colorRow('color', cur || (coloured.length === 1 ? dflt : null), Object.assign({ dflt }, brand));
      if (t === 'image') s += '<p class="hint">The Amca brand colours (hover for their names). The wordmark comes in Royal Blue, Midnight Moon, Dusk Red, Aero Teal and Cloud White.</p>';
    }
    if (items.some(i => i.t === 'part')) s += row('Label colour', '') + colorRow('labelColor', it.labelColor || '@line');
    // size: the sheet's standard size, or larger / smaller (the corners of the selection, or here)
    const sized = items.filter(i => i.t === 'part' || i.t === 'shape');
    if (sized.length) {
      const sv = sized.every(i => (i.s || 1) === (sized[0].s || 1)) ? (sized[0].s || 1) : null;
      // min 0 puts the arrows' steps on quarters (75, 100, 125); data-lo is the smallest size taken
      s += row('Size (%)', `<input type="number" data-k="size" value="${sv ? +(sv * 100).toFixed(1) : ''}" step="25" min="0" data-lo="10" max="800" placeholder="100">`);
      if (sized.some(i => (i.s || 1) !== 1)) s += '<div class="btns"><button type="button" data-act="stdSize">Standard size</button></div>';
    }
    // lines
    if (items.some(i => i.t === 'wire' || i.t === 'arrow' || i.t === 'box')) {
      s += chk('dash', items.every(i => i.dash), 'Dashed (as the sheet\'s control lines)');
    }
    // line width: wires and arrows (it.w), boxes and parts (it.sw); empty = the drawing's
    const lined = items.filter(i => i.t !== 'text' && i.t !== 'image');
    if (lined.length) {
      const lw = i => (i.t === 'wire' || i.t === 'arrow') ? i.w : i.sw;
      const same = lined.every(i => lw(i) === lw(lined[0]));
      const dflt = lined.every(i => i.t === 'part' || i.t === 'shape') ? (E.doc.symbolLineWidth || SE.STYLE.stroke) : E.doc.lineWidth;
      s += row('Line width (mm)', `<input type="number" list="lineWidths" data-k="line" value="${same && lw(lined[0]) ? f(lw(lined[0])) : ''}" step="0.05" min="0.05" max="3" placeholder="${f(dflt)}">`);
    }
    // text
    if (items.some(i => i.t !== 'wire' && i.t !== 'image' && i.t !== 'shape')) {
      const fs = items.every(i => i.fs === it.fs) ? it.fs : null;
      s += row('Text size (pt)', `<input type="number" data-k="fs.pt" value="${fs ? +pt(fs).toFixed(2) : ''}" step="0.5" min="3" max="72" placeholder="${+pt(E.doc.font.size).toFixed(1)}">`);
      s += row('Font', sel('ff', items.every(i => i.ff === it.ff) ? (it.ff || '') : '', fontOptions(it.ff, 'As the drawing')));
    }
    s += '<div class="btns"><button type="button" data-cmd="delete">Delete</button><button type="button" data-act="dup">Duplicate</button></div>';
    return s;
  }

  let editing = false;
  function renderProps(focus) {
    if (editing) return;
    const items = E.selected();
    const p = $('props');
    p.innerHTML = items.length ? itemPanel(items) : docPanel();
    if (focus) {
      const n = p.querySelector(`[data-k="${focus}"]`);
      if (n) { n.focus(); if (n.select) n.select(); }
    }
  }
  UI.renderProps = renderProps;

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
      editing = true;
      try { E.sizeSel(+v / 100, true); } finally { editing = false; }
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
    if (n.dataset.any) {           // any colour
      const key = n.closest('[data-color]').dataset.color;
      setVal(key, n.value, n);
      return;
    }
    const key = n.dataset.k;
    if (!key) return;
    let v;
    if (n.type === 'checkbox') v = n.checked;
    else if (n.type === 'number') {
      if (n.value === '') v = '';
      else {
        v = +n.value;
        if (!isFinite(v)) return;
        // keep to the field's range; once entered, the field shows the value taken
        const lo = n.dataset.lo ? +n.dataset.lo : n.min === '' ? -Infinity : +n.min, hi = n.max === '' ? Infinity : +n.max;
        if (v < lo || v > hi) { v = Math.min(hi, Math.max(lo, v)); if (ev.type === 'change') n.value = v; }
      }
      if (key === 'size' && ev.type === 'input') return;     // a size applies when entered (Enter, Tab, arrows), not per digit
    }
    else v = n.value;
    if (n.tagName === 'SELECT' && v === '__other') {
      const name = prompt('Font name, as Windows lists it (e.g. "Latin Modern Roman"):');
      if (!name) { renderProps(); return; }
      v = name.trim();
      if (!SE.schemes.installed(v)) UI.toast(`"${v}" does not seem to be installed; text falls back to sans-serif.`, 4000);
    }
    if (ev.type === 'input' && (n.tagName === 'SELECT' || n.type === 'checkbox')) return;    // 'change' handles them
    setVal(key, v, n);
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
    editing = true;
    try { E.sizeSel(it => to.get(it), true); } finally { editing = false; }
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
    if (sw && b.dataset.v) {
      fieldCp = null;
      setVal(sw.dataset.color, b.dataset.v, b);
      endVisit();                                   // the colour it had: no step
      fieldCp = null;
      renderProps();
      return;
    }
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
      .map(([k, v]) => `<div class="row"><button type="submit" value="${k}" style="width:220px;text-align:left">${esc(v.name)}</button><span class="swatches">${Object.values(v.roles).map(c => `<span class="sw" style="background:${c}"></span>`).join('')}</span></div>`).join('')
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
  // Shows HTML in the dialog; resolves with the submit button's value ('' for cancel / Esc).
  UI.dialog = (html, onOpen) => new Promise(resolve => {
    const dlg = $('dlg'), form = $('dlgForm');
    form.innerHTML = html;
    const done = () => { dlg.removeEventListener('close', done); resolve(dlg.returnValue || ''); };
    dlg.returnValue = '';
    dlg.addEventListener('close', done);
    dlg.showModal();
    if (onOpen) onOpen(form, dlg);
  });

  // ------------------------------------------------------------ right-click menu
  UI.menu = ({ x, y, lockedId }) => {
    const m = document.getElementById('menu');
    const n = E.sel.size, nl = E.lockedCount();
    const it = (cmd, label, key, on = true) => `<button type="button" role="menuitem" data-m="${cmd}"${on ? '' : ' disabled'}><span>${label}</span><kbd>${key}</kbd></button>`;
    let s = '';
    if (lockedId) s += it('unlock:' + lockedId, 'Unlock this', '') + '<hr>';
    if (n) {
      s += it('rotate', 'Rotate clockwise', 'R') + it('rotateBack', 'Rotate anticlockwise', 'Shift+R');
      s += it('mirrorH', 'Mirror horizontally', 'H') + it('mirrorV', 'Mirror vertically', 'V') + '<hr>';
      s += it('lock', n > 1 ? `Lock ${n} items` : 'Lock', 'Ctrl+L') + '<hr>';
      s += it('copy', 'Copy', 'Ctrl+C') + it('cut', 'Cut', 'Ctrl+X') + it('duplicate', 'Duplicate', 'Ctrl+D');
    }
    s += it('paste', 'Paste', 'Ctrl+V', !!localStorage.getItem('se:clip'));
    if (n) s += it('delete', 'Delete', 'Del');
    s += '<hr>' + it('selectAll', 'Select all', 'Ctrl+A') + it('unlockAll', nl ? `Unlock all (${nl})` : 'Unlock all', 'Ctrl+Shift+L', nl > 0);
    m.innerHTML = s;
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, innerWidth - r.width - 4) + 'px';
    m.style.top = Math.min(y, innerHeight - r.height - 4) + 'px';
    const first = m.querySelector('button:not([disabled])');
    if (first) first.focus();
  };
  function closeMenu() { const m = document.getElementById('menu'); if (m && !m.hidden) { m.hidden = true; m.innerHTML = ''; } }
  UI.closeMenu = closeMenu;
  function initMenu() {
    const m = document.getElementById('menu');
    m.addEventListener('click', ev => {
      const b = ev.target.closest('button[data-m]');
      if (!b || b.disabled) return;
      const c = b.dataset.m;
      closeMenu();
      if (c.startsWith('unlock:')) E.unlock(c.slice(7)); else E.emit('cmd', c);
    });
    m.addEventListener('keydown', ev => {
      const bs = [...m.querySelectorAll('button:not([disabled])')];
      const i = bs.indexOf(document.activeElement);
      if (ev.key === 'Escape') { ev.preventDefault(); closeMenu(); document.getElementById('canvas').focus(); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); bs[(i + 1) % bs.length].focus(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
      ev.stopPropagation();
    });
    document.addEventListener('pointerdown', ev => { if (!ev.target.closest('#menu')) closeMenu(); }, true);
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', closeMenu);
  }

  UI.help = () => UI.dialog(`<h2>Keys and tips</h2>
    <table>
      <tr><td><kbd>W</kbd></td><td>Wire. Click to start and to bend, click a pin or a wire to end. Or drag from any pin.</td></tr>
      <tr><td><kbd>A</kbd></td><td>Arrow: drag from the tail to the head, then type its label. Its colour is in its properties.</td></tr>
      <tr><td><kbd>T</kbd></td><td>Text: click and type, <kbd>Enter</kbd> ends it. With an item selected: edit its text or label. <code>U_{in}</code>, <code>i_L</code>, <code>x^2</code>, <code>\\alpha</code> <code>\\Delta</code> <code>\\mu</code>.</td></tr>
      <tr><td><kbd>B</kbd></td><td>Box (gate drivers, controllers; dashed and grey as in the sheet's examples).</td></tr>
      <tr><td><kbd>R</kbd> <kbd>Shift</kbd>+<kbd>R</kbd></td><td>Rotate 90° clockwise, anticlockwise (also while placing, or while dragging: the drag goes on).</td></tr>
      <tr><td><kbd>H</kbd> <kbd>V</kbd></td><td>Mirror horizontally, vertically (also while placing or dragging).</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>L</kbd></td><td>Lock the selection: it can no longer be clicked, moved, turned or deleted, and its wires no longer stretch; its pins still take new wires. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> unlocks everything; right-click a locked item to unlock just it.</td></tr>
      <tr><td>Double-click</td><td>Edit a text, a box's text, an arrow's label or a part's name where it is: <kbd>Enter</kbd> keeps it, <kbd>Shift</kbd>+<kbd>Enter</kbd> starts a new line in a text or a box, <kbd>Esc</kbd> leaves it as it was.</td></tr>
      <tr><td>Right click</td><td>Menu for what is under the pointer (right drag pans).</td></tr>
      <tr><td>Corners</td><td>Every part comes at the sheet's standard size. Drag a corner of a selected part to make it larger or smaller (quarter steps; <kbd>Shift</kbd>: 1 % steps), or type its Size (%); Standard size puts it back. Lines keep their width.</td></tr>
      <tr><td>Examples</td><td>The symbol sheet's circuits, top of the palette: click one to add it beside your drawing, or drag it where you want it. What the sheet drew by hand comes as a Graphic: it moves, turns, sizes and takes wires like a part.</td></tr>
      <tr><td>Drawings</td><td>The sheet's other drawings, at the end of the palette: lab equipment (oscilloscopes, a signal generator, analysers), waveforms and plots, hardware (heat sinks, PCBs, housings, cores), energy icons and ladder logic. Each is a Graphic; the texts of axes come as texts to edit.</td></tr>
      <tr><td><kbd>#</kbd></td><td>Grid on and off. Everything snaps to the symbol sheet's grid (1.32 mm), text in quarter steps; <kbd>Alt</kbd>-drag moves in quarter steps.</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>C</kbd> <kbd>X</kbd> <kbd>V</kbd> <kbd>D</kbd></td><td>Copy, cut, paste, duplicate. <kbd>Ctrl</kbd>+<kbd>A</kbd> selects all. Copies take the next free name (R_2 → R_3); what was cut pastes back where it was.</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> <kbd>Y</kbd></td><td>Undo, redo.</td></tr>
      <tr><td><kbd>Esc</kbd></td><td>Cancels a drag (what moved goes back; <kbd>Ctrl</kbd>+<kbd>Z</kbd> does too) or the wire being drawn; else lets go of the selection.</td></tr>
      <tr><td>Arrows</td><td>Move the selection one grid step.</td></tr>
      <tr><td><kbd>F</kbd>, wheel, middle drag</td><td>Fit, zoom, pan (or <kbd>Space</kbd>+drag).</td></tr>
      <tr><td><kbd>Shift</kbd>+click</td><td>Add to the selection; while placing: keep placing.</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd> <kbd>O</kbd> <kbd>E</kbd></td><td>Save, open, export.</td></tr>
    </table>
    <p class="hint">Following the symbol sheet: draw at the final size, variables in italic and indices upright (<i>U</i><sub>in</sub>), a space between number and unit (100 µH), an arrow for a voltage beside the element and one for a current on the wire (the scheme's Voltage and Current colours are among an arrow's colours).</p>
    <div class="foot"><button class="primary" value="ok">Close</button></div>`);

  UI.settingsDialog = () => {
    const s = UI.settings;
    const html = `<h2>Settings</h2>
      <h4>Look</h4>
      ${row('Theme', sel('theme', s.theme, [['auto', 'Auto (as Windows)'], ['light', 'Light'], ['dark', 'Dark']]))}
      ${row('Around the page', `<input type="color" data-k="workspace" value="${s.workspace || '#e9ebef'}"> <button type="button" data-act="wsReset">Theme's</button>`)}
      ${chk('darkPaper', s.darkPaper, 'Dark page when the theme is dark (on screen only; exports keep their colours)')}
      ${chk('grid', E.grid, 'Show the grid (#)')}
      <h4>New drawings</h4>
      ${row('Colour scheme', sel('newScheme', s.newScheme, Object.entries(SE.schemes.SCHEMES).filter(([k]) => k !== 'custom').map(([k, v]) => [k, v.name])))}
      ${row('Page', sel('newPage', s.newPage, pageOptions(s.newPage)))}
      ${row('Font', sel('newFont', s.newFont, fontOptions(s.newFont).filter(o => o[0] !== '__other')))}
      ${row('Text size (pt)', `<input type="number" data-k="newFontPt" value="${+pt(s.newFontSize).toFixed(1)}" step="0.5" min="3" max="72">`)}
      <h4>Symbol library</h4>
      ${row('Updates', sel('autoUpdate', s.autoUpdate, [['pull', 'Check at start, pull and tell me'], ['ask', 'Check at start, ask first'], ['off', 'Do not check']]))}
      <p class="hint">Checks GitHub (${esc(SE.update.REPO)}) for a newer symbol sheet; nothing about your drawings is sent.</p>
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
        if (ev.target.dataset.act === 'wsReset') { s.workspace = ''; UI.saveSettings(); UI.applySettings(); }
      });
    });
  };

  // ------------------------------------------------------------ wiring up
  UI.init = () => {
    initMenu();
    const p = $('props');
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
      if (ev.key === 'Enter' && n.tagName === 'INPUT') { n.blur(); $('canvas').focus(); }
      if (ev.key === 'Escape') { n.blur(); $('canvas').focus(); }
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
      if (ev.key === 'Enter') { const t = $('groups').querySelector('.tile[data-sym]') || $('groups').querySelector('.tile'); if (t) arm(t); $('canvas').focus(); }
      if (ev.key === 'Escape') { $('search').value = ''; buildPalette(); $('canvas').focus(); }
    });
    const groups = $('groups');
    groups.addEventListener('click', ev => { const t = ev.target.closest('.tile'); if (t) { arm(t); $('canvas').focus({ preventScroll: true }); } });
    groups.addEventListener('keydown', ev => { const t = ev.target.closest('.tile'); if (t && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); arm(t); $('canvas').focus(); } });
    groups.addEventListener('dragstart', ev => {
      const t = ev.target.closest('.tile');
      if (!t) return;
      if (t.dataset.logo) { ev.dataTransfer.setData('text/x-logo', t.dataset.logo); ev.dataTransfer.effectAllowed = 'copy'; return; }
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
  };
})(window.SE = window.SE || {});
