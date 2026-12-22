// Shared constants and helpers. Units: grid units (1 grid = 1.3229 mm, the symbol sheet's pin pitch) for positions;
// mm for sizes that are not on the grid (stroke widths, fonts, dots).
(function (SE) {
  'use strict';
  const G = 1.3229167;
  SE.G = G;
  SE.STYLE = {               // from the upstream examples (Example_Boost_Converter2.svg, Example_DAB.svg)
    stroke: 0.265,           // mm, every line
    dot: 0.4012,             // mm, junction dot radius
    font: 2.82223,           // mm (8 pt), labels
    subFont: 1.83445,        // mm, subscripts (65 %)
    fontFamily: 'sans-serif',
    dash: '0.529167,0.529167',
    voltage: '#2ec27e',      // voltage arrows and their labels
    current: '#c01c28',      // current arrows and their labels (also #e66100, #1c71d8)
    grey: '#c0bfbc',
  };
  // GNOME HIG palette, the colours the symbol sheet uses (its instructions: "Colors used in this template: GNOME HIG Colors").
  SE.PALETTE = [
    ['Blue', ['#99c1f1', '#62a0ea', '#3584e4', '#1c71d8', '#1a5fb4']],
    ['Green', ['#8ff0a4', '#57e389', '#33d17a', '#2ec27e', '#26a269']],
    ['Yellow', ['#f9f06b', '#f8e45c', '#f6d32d', '#f5c211', '#e5a50a']],
    ['Orange', ['#ffbe6f', '#ffa348', '#ff7800', '#e66100', '#c64600']],
    ['Red', ['#f66151', '#ed333b', '#e01b24', '#c01c28', '#a51d2d']],
    ['Purple', ['#dc8add', '#c061cb', '#9141ac', '#813d9c', '#613583']],
    ['Brown', ['#cdab8f', '#b5835a', '#986a44', '#865e3c', '#63452c']],
    ['Light', ['#ffffff', '#f6f5f4', '#deddda', '#c0bfbc', '#9a9996']],
    ['Dark', ['#77767b', '#5e5c64', '#3d3846', '#241f31', '#000000']],
  ];

  let seq = 0;
  SE.uid = p => (p || 'i') + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 5);
  SE.clone = o => JSON.parse(JSON.stringify(o));
  SE.esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  SE.f = v => +(+v).toFixed(4);           // short numbers in SVG
  SE.same = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  // A short name for a text (FNV-1a): the same symbol drawn the same way gets the same id in every drawing.
  SE.hash = s => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(36);
  };
  SE.key = p => `${SE.f(p[0])},${SE.f(p[1])}`;

  // A part's placement: rotate r quarter turns clockwise (screen), mirror m flips x first.
  SE.xform = (p, r, m) => {
    let x = m ? -p[0] : p[0], y = p[1];
    for (let i = 0; i < ((r % 4) + 4) % 4; i++) [x, y] = [-y, x];
    return [x + 0, y + 0];
  };
  // A part's (or drawing's) place: position, quarter turns, mirror, size (it.s; 1 = the sheet's standard size).
  SE.partTransform = it => `translate(${SE.f(it.x * G)},${SE.f(it.y * G)}) rotate(${(it.r || 0) * 90})${it.m ? ' scale(-1,1)' : ''}${it.s && it.s !== 1 ? ` scale(${SE.f(it.s)})` : ''}`;
  // Box of a symbol after rotation and mirror, in grid units from the part's position.
  SE.xbox = (box, r, m) => {
    const c = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(p => SE.xform(p, r, m));
    const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  // The same for a placed item: turned, mirrored and sized.
  SE.partBox = (box, it) => { const b = SE.xbox(box, it.r || 0, it.m), s = it.s || 1; return s === 1 ? b : b.map(v => v * s); };
  SE.union = (a, b) => !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

  // A text field's beforeinput: a line break pasted from PowerPoint or Word (U+000B, U+000C) goes in as the space the
  // drawing draws for it, put in by the browser's own editing so that Ctrl+Z in the field still undoes the paste (a
  // value set from script would clear the field's undo). Other inputs (a drop) are cleaned after, on input.
  SE.spaceBreaks = ev => {
    if (ev.inputType !== 'insertFromPaste' && ev.inputType !== 'insertText' && ev.inputType !== 'insertReplacementText') return;
    const s = ev.data != null ? ev.data : ev.dataTransfer ? ev.dataTransfer.getData('text/plain') : '';
    if (!s || !/[\v\f]/.test(s)) return;
    ev.preventDefault();
    document.execCommand('insertText', false, s.replace(/[\v\f]/g, ' '));
  };

  // Recolour a symbol's markup: black lines and fills take the part's colour (white and others stay).
  SE.recolor = (markup, color) => !color || /^#0{3}(0{3})?$/i.test(color) ? markup :
    markup.replace(/#000000\b|#000\b|(?<=[:"])black\b/gi, color);
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
