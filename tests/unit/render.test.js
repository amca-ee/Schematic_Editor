const test = require('node:test');
const assert = require('node:assert/strict');
const { load, sampleDoc } = require('./_load');

const SE = load();
const R = SE.render;
const widths = s => [...s.matchAll(/stroke-width(?::|=")\s*([0-9.]+)/g)].map(m => +m[1]);

test('scaleStrokes scales style and attribute widths alike, and leaves k = 1 alone', () => {
  const m = '<path style="stroke:#000;stroke-width:0.264583"/><rect stroke-width="0.5"/>';
  assert.equal(R.scaleStrokes(m, 1), m);
  assert.deepEqual(widths(R.scaleStrokes(m, 2)), [0.5292, 1]);
});

test('symbol line width: the part\'s own, else the drawing\'s, else as drawn', () => {
  const d = sampleDoc(SE);
  const p = { t: 'part', id: 'p', sym: 'two', x: 0, y: 0, r: 0 };
  assert.equal(R.symScale(d, p), 1);
  d.symbolLineWidth = 0.53;
  assert.equal(R.symScale(d, p), 2);
  p.sw = 0.265 * 3;
  assert.ok(Math.abs(R.symScale(d, p) - 3) < 1e-9);
});

test('parts drawn at another width get their own symbol definition', () => {
  const d = sampleDoc(SE);
  const a = { t: 'part', id: 'a', sym: 'two', x: 0, y: 0, r: 0 };
  const b = { t: 'part', id: 'b', sym: 'two', x: 4, y: 0, r: 0, sw: 1 };
  d.items.push(a, b);
  assert.notEqual(R.defKey(d, a), R.defKey(d, b));
  const defs = R.defs(d);
  assert.equal((defs.match(/<symbol /g) || []).length, 2);
  // the thick one: 0.264583 → 1 mm (x 3.774), the rect 0.5 → 1.887
  assert.ok(widths(defs).some(w => Math.abs(w - 0.9984) < 0.001));
});

test('exported parts carry their line width (no editor defs there)', () => {
  const d = sampleDoc(SE);
  d.symbolLineWidth = 0.5;
  d.items.push({ t: 'part', id: 'a', sym: 'two', x: 0, y: 0, r: 0 });
  const w = widths(R.items(d, 'export'));
  assert.ok(w.some(x => Math.abs(x - 0.264583 * 0.5 / 0.265) < 1e-3), w.join());   // 0.265 mm lines drawn at 0.5 mm
});

test('junction dots grow with the wire', () => {
  const d = sampleDoc(SE);
  d.items.push({ t: 'wire', id: 'a', pts: [[0, 0], [10, 0]], w: 0.53 }, { t: 'wire', id: 'b', pts: [[5, 0], [5, 5]], w: 0.53 });
  const r = +R.items(d, 'export').match(/<circle [^>]*r="([0-9.]+)"/)[1];
  assert.ok(Math.abs(r - 0.8024) < 0.001, String(r));
  d.lineWidth = 0.1;
  for (const w of d.items) delete w.w;
  assert.equal(+R.items(d, 'export').match(/<circle [^>]*r="([0-9.]+)"/)[1], 0.3);   // never smaller than 0.3 mm
});

test('locked items are wrapped (no clicks) in the editor, plain in exports', () => {
  const d = sampleDoc(SE);
  d.items.push({ t: 'part', id: 'a', sym: 'two', x: 0, y: 0, r: 0, locked: true }, { t: 'wire', id: 'w', pts: [[0, 2], [5, 2]] });
  const ed = R.items(d, 'editor');
  assert.match(ed, /<g class="locked"><g data-id="a"/);
  assert.doesNotMatch(ed, /<g class="locked"><g data-id="w"/);
  assert.doesNotMatch(R.items(d, 'export'), /locked/);
});

// ------------------------------------------------------------ what a drawing file brings, drawn safely
// (a drawing is cleaned when it comes in, model.migrate; the renderer does not count on it)
test('ids are escaped and colours that are no colour drawn black, wherever the renderer writes them', () => {
  const d = sampleDoc(SE);
  const Q = '"/><image href="data:," onerror="alert(1)"/><g a="';
  d.scheme = 'custom'; d.customScheme = { roles: { line: '#000' + Q } };
  d.items.push(
    { t: 'wire', id: 'w' + Q, pts: [[0, 0], [10, 0]], color: '#000;' + Q },
    { t: 'wire', id: 'w2', pts: [[0, 4], [10, 4]] },                           // @line from the bad role
    { t: 'text', id: 't', x: 0, y: 8, text: 'x', color: ['#000' + Q], anchor: 'start;' + Q },
    { t: 'box', id: 'b', x: 0, y: 0, w: 4, h: 3, text: 'B', stroke: Q, fill: Q, color: Q },
    { t: 'arrow', id: 'a', a: [0, 0], b: [0, 4], label: 'u', color: Q },
    { t: 'part', id: 'p', sym: 'two', x: 20, y: 0, r: 0, name: 'R', color: Q, labelColor: Q },
    { t: 'image', id: 'i', x: 0, y: 0, w: 2, h: 2, src: 'https://example.invalid/x.png' },
    { t: 'image', id: 'l', x: 0, y: 0, w: 2, h: 2, logo: 'constructor', color: Q });
  for (const mode of ['editor', 'export']) {
    const s = R.items(d, mode) + R.defs(d);
    assert.doesNotMatch(s, /<image[^>]*onerror|"\/><image/, mode);
    assert.doesNotMatch(s, /example\.invalid/, 'no picture from a link');
    assert.match(s, /text-anchor:start"/);
  }
  assert.match(R.items(d, 'editor'), /data-id="w&quot;\/&gt;&lt;image/);
  assert.match(R.items(d, 'export'), /stroke:#000000;stroke-width/);
  // the colours of a scheme: a role that is no colour is black too, and a role is a role of the scheme's own
  assert.equal(SE.schemes.color(d, '@line'), '#000000');
  assert.equal(SE.schemes.color(d, '@constructor'), '#000000');
  assert.equal(SE.schemes.color(d, '#000;' + Q), '#000000');
  assert.equal(SE.schemes.color(d, 'rgb(10, 20, 30)'), 'rgb(10, 20, 30)');
  assert.equal(SE.schemes.color({ scheme: 'constructor' }, '@voltage').toLowerCase(), '#2ec27e');
  assert.doesNotMatch(SE.schemes.fontCss(`a'${Q};}\\`), /["<>;{}\\]/);
});

test('symbol markup: what the editor and the sheet write passes the strict check; script, handlers and links do not', () => {
  const L = SE.symlib;
  const ok = [
    '<g transform="translate(-1.3229,0)"><path d="M0,-2.6458 V2.6458" style="fill:none;stroke:#000000;stroke-width:0.264583;stroke-dasharray:none"/><rect x="-0.5" y="-1" width="1" height="2" stroke-width="0.5"/></g>',
    '<circle cx="0" cy="0" r="0.4012" style="fill:#ffffff;stroke:#000000;stroke-width:0.265"/>',
    '<text xml:space="preserve" style="font-size:2.8px;font-family:\'DejaVu Sans\', sans-serif;font-style:italic"><tspan x="0" y="0">U&amp;I &lt;1&gt; &#956;</tspan></text>',
    '<line x1="0" y1="0" x2="1" y2="1" style="stroke:#000000;stroke-dasharray:0.5,0.25"/>\t<polyline points="0,0 1,1"\r\n  transform="scale(2)" />',
    '<title>Resistor</title><ellipse rx="1" ry="2" transform="matrix(1,0,0,1,0,0) rotate(90)"/>\n  <polygon points="0,0 1,1 2,0"/>',
  ];
  for (const m of ok) { assert.ok(L.markupOk(m), m); assert.equal(L.cleanMarkup(m), m); }
  const bad = [
    '<path d="M0,0"/><image href="data:," onerror="alert(1)"/>', '<path d="M0,0" onclick="x"/>', '<script>alert(1)</script>',
    '<foreignObject><div/></foreignObject>', '<a href="javascript:alert(1)"><path d="M0,0"/></a>', '<style>*{}</style>',
    '<path d="M0,0"/><!-- x -->', '<text><![CDATA[x]]></text>', '<use href="https://example.invalid/x.svg#a"/>',
    '<use xlink:href="data:image/svg+xml,x#a"/>', '<rect style="fill:url(https://example.invalid/x)"/>',
    '<rect fill="url(http://x/y)"/>', '<rect style="mask:url(#m)"/>', '<rect style="fill:expression(alert(1))"/>',
    '<rect style="fill:#000\\3b"/>', '<rect style="fill:image-set(\'x.png\' 1x)"/>', '<text>&nbsp;</text>', '<text>&</text>',
    '<g>', '</g>', '<g></path>', '<title><path d="M0,0"/></title>', '<path d=M0,0/>', '<path d="M0,0" d="M1,1"/>',
    '<svg:path d="M0,0"/>', '<path d="M0,0" class="hit"/>', '<rect id="a b"/>',
    // no id and no reference: the editor's markup has none (an id could be one of the page's, #props, #dlg; a use of a
    // group of uses multiplies what is drawn)
    '<rect id="props"/>', '<g id="a"><path d="M0,0"/></g>', '<use href="#g1"/>', '<use xlink:href="#g1"/>', '<defs/>',
    '<defs><linearGradient><stop offset="0" style="stop-color:#ff0000"/></linearGradient></defs>', '<radialGradient/>',
    '<clipPath><rect width="1" height="1"/></clipPath>', '<rect width="1" height="1" style="fill:url(#g1)"/>',
    '<rect fill="url(#g1)"/>', '<rect clip-path="url(#c)"/>', '<rect style="clip-path:url(#c)"/>',
    // between attributes, only what XML and HTML both read as a space
    '<path\u00a0d="M0,0"/>', '<path\u3000d="M0,0"/>', '<path d="M0,0"\u00a0/>',
  ];
  for (const m of bad) { assert.equal(L.markupOk(m), false, m); assert.equal(L.cleanMarkup(m), '', m + ' (Node: nothing left)'); }
  assert.equal(L.markupOk(42), false);
});

test('symbol markup: a character XML does not allow, as it is or by number, is refused by the check and left out by the clean', () => {
  const L = SE.symlib;
  // [from a file, what is kept]: a control character, a non-character, half of a pair, in a text or an attribute
  const cases = [
    ['<text x="0" y="0">a&#11;b</text>', '<text x="0" y="0">ab</text>'], ['<text>a&#x1;b</text>', '<text>ab</text>'],
    ['<text>a&#12;b</text>', '<text>ab</text>'], ['<text>a&#xFFFE;b&#xffff;</text>', '<text>ab</text>'],
    ['<text>a&#xD800;b&#56320;</text>', '<text>ab</text>'], ['<text>&#x110000;&#0;</text>', '<text></text>'],
    ['<path d="M0,0 L1,1" stroke-dasharray="1&#11;"/>', '<path d="M0,0 L1,1" stroke-dasharray="1"/>'],
    ['<rect style="fill:#000" x="&#0;"/>', '<rect style="fill:#000" x=""/>'],
    ['<text>a\u000bb\u0000</text>', '<text>ab</text>'], ['<text>a\ud800b\udc00</text>', '<text>ab</text>'],
    ['<text>a]]>b</text>', '<text>a]]&gt;b</text>'],                     // ']]>' may not be in XML's text
  ];
  for (const [m, kept] of cases) {
    assert.equal(L.markupOk(m), false, m);
    assert.equal(L.cleanMarkup(m), kept, m);
  }
  // every other character, as it is or by number, stays: tab, line breaks, the ends of the ranges XML allows, a pair
  const ok = '<text>&#9;&#10;&#13;&#x20;&#xD7FF;&#xE000;&#xFFFD;&#x10000;&#x10FFFF;&#956; \u03bc\ud83d\ude00\ufffd\t</text>';
  assert.ok(L.markupOk(ok));
  assert.equal(L.cleanMarkup(ok), ok);
  // a drawing from a file: its symbol and its Graphic drawn (and exported) without them
  const d = SE.model.migrate({ format: SE.model.FORMAT, version: 1, page: { size: 'fit' },
    symbols: { s: { name: 'S', box: [-1, -1, 1, 1], pins: [[0, -1]], markup: '<text x="0" y="0">a&#11;b</text>' } },
    items: [{ t: 'part', id: 'p', sym: 's', x: 2, y: 2, r: 0, m: false }, { t: 'shape', id: 'g', x: 2, y: 2, box: [0, 0, 2, 2], markup: '<text x="0" y="1">z&#12;z</text>' }] });
  assert.equal(d.symbols.s.markup, '<text x="0" y="0">ab</text>');
  assert.equal(d.items[1].markup, '<text x="0" y="1">zz</text>');
  assert.doesNotMatch(R.items(d, 'export') + R.items(d, 'editor') + R.defs(d), /&#(11|12);/);
});

test('the font for text in symbols goes into style attributes only: a symbol\'s text that says font-family: keeps its markup', () => {
  const L = SE.symlib, d = sampleDoc(SE);
  d.symbolFont = 'Arial';
  const FF = "font-family:'Arial', sans-serif";
  const cases = [
    ['<text x="0" y="1">font-family:</text><path d="M0,0 L1,1" style="stroke:#000000"/>', null],
    ['<title>font-family:</title><path d="M0,0 L1,1"/><text x="0" y="2">hi</text>', null],
    ['<text x="0" y="1">a "style="font-family:x" b</text><path d="M0,0" style="font-family:y"/>',
      `<text x="0" y="1">a "style="font-family:x" b</text><path d="M0,0" style="${FF}"/>`],
    ['<text x="0" y="1" style="font-size:1px;font-family:sans-serif;font-style:italic">font-family:R;</text>',
      `<text x="0" y="1" style="font-size:1px;${FF};font-style:italic">font-family:R;</text>`],
    ['<g transform="scale(2)"><text xml:space="preserve" style="font-family:\'DejaVu Sans\', sans-serif"><tspan x="0" style="font-family:Arial">x</tspan></text></g>',
      `<g transform="scale(2)"><text xml:space="preserve" style="${FF}"><tspan x="0" style="${FF}">x</tspan></text></g>`],
    ['<text x="0" font-family="Arial">font-family</text>', null],
    // a font named in &quot;…&quot; (its ';' is not the end of the declaration): the rest of the style stays
    ['<text x="0" style="font-family:&quot;Arial&quot;;fill:#ff0000;font-size:1px">x</text>',
      `<text x="0" style="${FF};fill:#ff0000;font-size:1px">x</text>`],
    ['<text x="0" style="font-family:&apos;A&amp;B&apos;, sans-serif;fill:#ff0000">x</text>',
      `<text x="0" style="${FF};fill:#ff0000">x</text>`],
    // its ';' written by number ends it all the same (as the check reads it): the rest of the style stays
    ['<text x="0" style="font-family:A&#59;fill:#ff0000">x</text>', `<text x="0" style="${FF}&#59;fill:#ff0000">x</text>`],
    ['<text x="0" style="font-family:A&#x3b;fill:#ff0000;font-size:1px">x</text>', `<text x="0" style="${FF}&#x3b;fill:#ff0000;font-size:1px">x</text>`],
    ['<text x="0" style="font-family:&quot;A&quot;&#x003B;fill:#ff0000">x</text>', `<text x="0" style="${FF}&#x003B;fill:#ff0000">x</text>`],
    ['<text x="0" style="font-family:A&#0059;fill:#ff0000">x</text>', `<text x="0" style="${FF}&#0059;fill:#ff0000">x</text>`],
    // a character by number that is not ';' is part of the name
    ['<text x="0" style="font-family:A&#x26;B&#58;C;fill:#ff0000">x</text>', `<text x="0" style="${FF};fill:#ff0000">x</text>`],
  ];
  for (const [m, want] of cases) {
    assert.ok(L.markupOk(m), m);
    const out = R.symbolMarkup(d, { markup: m }, '', 1);
    assert.equal(out, want || m, m);
    assert.ok(L.markupOk(out), out);
    // the export: the part's symbol as it is, with the font in its styles
    d.symbols.s = { name: 'S', box: [-1, -1, 1, 1], pins: [], markup: m };
    d.items = [{ t: 'part', id: 'p', sym: 's', x: 0, y: 0, r: 0 }];
    assert.ok(R.items(d, 'export').includes(want || m), m);
  }
  // &#X3B; (HTML reads it as ';', the check refuses it) ends the name too
  assert.equal(R.symbolMarkup(d, { markup: '<text x="0" style="font-family:A&#X3B;fill:#ff0000">x</text>' }, '', 1),
    `<text x="0" style="${FF}&#X3B;fill:#ff0000">x</text>`);
});

test('symbol markup: &#x80; to &#x9F; (HTML reads them as Windows-1252\'s, XML as control characters) are refused and left out', () => {
  const L = SE.symlib;
  const cases = [
    ['<text x="0" y="0">&#x93;Vin&#x94; &#x80;5</text>', '<text x="0" y="0">Vin 5</text>'],
    ['<text>&#128;&#159;&#x9f;&#x009F;</text>', '<text></text>'],
    ['<path d="M0,0 L1,1" stroke-dasharray="1&#x85;"/>', '<path d="M0,0 L1,1" stroke-dasharray="1"/>'],
  ];
  for (const [m, kept] of cases) {
    assert.equal(L.markupOk(m), false, m);
    assert.equal(L.cleanMarkup(m), kept, m);
  }
  // the characters on either side by number, and those characters themselves (both read them alike), stay
  const ok = '<text>&#x7F;&#127;&#xA0;&#160;&#x20AC;\u0080\u0093\u009f</text>';
  assert.ok(L.markupOk(ok));
  assert.equal(L.cleanMarkup(ok), ok);
  const d = SE.model.migrate({ format: SE.model.FORMAT, version: 1, page: { size: 'fit' },
    symbols: { s: { name: 'S', box: [-1, -1, 1, 1], pins: [], markup: cases[0][0] } },
    items: [{ t: 'part', id: 'p', sym: 's', x: 2, y: 2, r: 0, m: false }, { t: 'shape', id: 'g', x: 2, y: 2, box: [0, 0, 2, 2], markup: cases[0][0] }] });
  assert.equal(d.symbols.s.markup, cases[0][1]);
  assert.equal(d.items[1].markup, cases[0][1]);
});
