const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./_load');

const SE = load();
const T = SE.text;

// The pieces a label is drawn with: [{ t, style: { prop: value }, dx }] from its tspans (which are never nested).
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
function spans(svg) {
  const out = [];
  let cur = null;
  for (const part of svg.split(/(<tspan[^>]*>|<\/tspan>)/)) {
    if (!part) continue;
    if (part.startsWith('<tspan')) {
      assert.equal(cur, null, 'no tspan inside another: ' + svg);
      const st = /style="([^"]*)"/.exec(part), dx = /dx="([^"]*)"/.exec(part), len = /textLength="([^"]*)"/.exec(part);
      cur = { style: Object.fromEntries((st ? st[1] : '').split(';').filter(Boolean).map(d => d.split(':'))), dx: dx ? +dx[1] : 0, len: len ? +len[1] : 0 };
    } else if (part === '</tspan>') cur = null;
    else out.push({ t: unesc(part), style: cur ? cur.style : {}, dx: cur ? cur.dx : 0, len: cur ? cur.len : 0 });
  }
  return out;
}
const px = v => v == null ? 0 : parseFloat(v);
const size = p => px(p.style['font-size']) || 10;            // pieces at 10 px unless they say otherwise
const shift = p => px(p.style['baseline-shift']);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-3, `${msg || ''} ${a} != ${b}`);
const italic = p => p.style['font-style'] === 'italic';
const at10 = (s, o) => spans(T.tspans(s, Object.assign({ size: 10 }, o)));

// ------------------------------------------------------------ indices
test('_word subscripts the whole word (U_in, not U_i n)', () => {
  const s = T.tspans('U_in', { italic: true });
  assert.match(s, /<tspan style="font-style:italic">U<\/tspan><tspan style="font-size:[0-9.]+px;baseline-shift:-[0-9.]+px">in<\/tspan>/);
});

test('_{...} subscripts anything, ^ superscripts', () => {
  assert.match(T.tspans('i_{L,max}'), /baseline-shift:-[0-9.]+px">L,max</);
  assert.match(T.tspans('x^2'), /baseline-shift:[0-9.]+px">2</);
});

test('an index: 65 % of the size (the sheet\'s), 0.2 of it down (sub) or 0.4 up (sup), in lengths every renderer draws alike', () => {
  const [x, a] = at10('x_a');
  assert.equal(x.t, 'x');
  near(size(a), 6.5); near(shift(a), -2);
  const [, b] = at10('x^b');
  near(size(b), 6.5); near(shift(b), 4);
  // Edge draws the keywords sub/super lower or higher than Inkscape, and not the same at every zoom
  assert.doesNotMatch(T.tspans('x_a^b x^{c_d}'), /baseline-shift:(sub|super)/);
});

test('nested indices get smaller per level (not below half size) and shift from their own parent', () => {
  const p = at10('x_{a_b}');
  assert.deepEqual(p.map(q => q.t), ['x', 'a', 'b']);
  near(size(p[1]), 6.5); near(shift(p[1]), -2);
  near(size(p[2]), 5); near(shift(p[2]), -2 - 0.2 * 6.5);
  const deep = at10('x_{a_{b_{c}}}');
  near(size(deep[3]), 5, 'never smaller than half size');
  near(shift(deep[3]), -2 - 1.3 - 1);
  const e = at10('e^{-t/\\tau}');
  assert.deepEqual(e.map(q => q.t), ['e', '-t/τ']);
  near(shift(e[1]), 4);
  const ss = at10('x^{a^b}');
  near(shift(ss[2]), 4 + 0.4 * 6.5);
  const sup = at10('x_{a^b}');
  near(shift(sup[2]), -2 + 0.4 * 6.5, 'a superscript inside a subscript goes up from the subscript');
});

test('the tree: groups, nested indices, fonts', () => {
  const t = T.parse('x_{a_b}');
  assert.equal(t[0].t, 'text');
  assert.equal(t[1].t, 'sub');
  assert.equal(t[1].kids[1].t, 'sub');
  assert.equal(T.plain('I_{L,\\mathrm{rms}}'), 'IL,rms');
  const p = at10('I_{L,\\mathrm{rms}}', { italic: true });
  assert.deepEqual(p.map(q => [q.t, italic(q)]), [['I', true], ['L,rms', false]]);
});

test('sub and superscript on one base stand one above the other: the narrower first, the wider stepped back onto it', () => {
  const p = at10('x_a^b');
  assert.deepEqual(p.map(q => q.t), ['x', 'a', 'b']);
  assert.ok(shift(p[1]) < 0 && shift(p[2]) > 0);
  // the second goes back by the first's width (about 0.55 em of its size)
  assert.ok(p[2].dx < -2.5 && p[2].dx > -4.5, String(p[2].dx));
  assert.equal(p[1].dx, 0);
  // stacked, the subscript goes a little lower than alone (clear of the superscript)
  assert.ok(shift(p[1]) < shift(at10('x_a')[1]));
  const q = at10('I_{rms}^2 R');
  assert.deepEqual(q.map(r => r.t), ['I', '2', 'rms', ' R'], 'the narrow "2" first: what follows starts after "rms"');
  assert.ok(q[2].dx < 0 && q[3].dx === 0);
  assert.equal(T.tspans('x^b_a'), T.tspans('x_a^b'), 'drawn alike, whichever is typed first');
  assert.equal(T.plain('x_a^b'), 'xab');
  assert.equal(T.plain('x^b_a'), 'xba');
  const nest = at10('x_{a_1}^{2}');      // the subscript's width counts its own smaller index
  assert.deepEqual(nest.map(r => r.t), ['x', '2', 'a', '1']);
  assert.ok(nest[2].dx < 0);
});

test('after an italic letter a superscript moves right a little (LaTeX\'s italic correction), a subscript does not', () => {
  const [, sup] = at10('U^*', { italic: true });
  assert.ok(sup.dx > 0.5 && sup.dx < 1.2, String(sup.dx));
  assert.equal(at10('U_1', { italic: true })[1].dx, 0);
  assert.equal(at10('U^*')[1].dx, 0, 'not after an upright letter');
  const q = at10('I_{rms}^2', { italic: true });     // stacked: the subscript still starts at the letter's end
  assert.deepEqual(q.map(p => p.t), ['I', '2', 'rms']);
  near(q[2].dx, -(q[1].dx + 0.54 * 6.5), 'back over the "2" and its correction');
});

test('without braces an index is the whole word, a signed number, or one character', () => {
  const idx = s => at10(s).filter(p => shift(p)).map(p => p.t);
  assert.deepEqual(idx('i_L1 + U_in/U_out'), ['L1', 'in', 'out']);
  assert.deepEqual(idx('s^-1'), ['-1']);
  assert.deepEqual(idx('x^+ y'), ['+']);
  assert.deepEqual(idx('x_\\alpha'), ['α']);
  assert.deepEqual(idx('U_\\mathrm{in}'), ['in']);
  assert.deepEqual(idx('\\omega_0 t'), ['0']);
  assert.equal(T.plain('x_'), 'x_');
  assert.equal(T.plain('a _ b ^'), 'a _ b ^');
  assert.deepEqual(idx('a _ b'), []);
});

// ------------------------------------------------------------ symbols
const GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
  vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', varpi: 'ϖ',
  rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ',
  omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ',
  Psi: 'Ψ', Omega: 'Ω',
};
const SYMBOLS = {
  // binary operators
  pm: '±', mp: '∓', times: '×', div: '÷', cdot: '·', ast: '∗', star: '⋆', circ: '∘', bullet: '∙', oplus: '⊕',
  ominus: '⊖', otimes: '⊗', odot: '⊙', cap: '∩', cup: '∪', wedge: '∧', vee: '∨', setminus: '∖',
  // relations
  leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅',
  propto: '∝', ll: '≪', gg: '≫', in: '∈', notin: '∉', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇',
  parallel: '∥', perp: '⊥', mid: '∣', leqslant: '⩽', geqslant: '⩾', triangleq: '≜', coloneqq: '≔',
  // arrows
  to: '→', gets: '←', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐',
  Leftrightarrow: '⇔', uparrow: '↑', downarrow: '↓', updownarrow: '↕', mapsto: '↦', longrightarrow: '⟶',
  longleftarrow: '⟵', nearrow: '↗', searrow: '↘', implies: '⟹', iff: '⟺', rightleftharpoons: '⇌',
  // big operators
  sum: '∑', prod: '∏', int: '∫', oint: '∮', iint: '∬',
  // misc
  infty: '∞', partial: '∂', nabla: '∇', angle: '∠', measuredangle: '∡', degree: '°', prime: '′', hbar: 'ℏ', ell: 'ℓ',
  Re: 'ℜ', Im: 'ℑ', forall: '∀', exists: '∃', emptyset: '∅', varnothing: '∅', therefore: '∴', because: '∵',
  cdots: '⋯', ldots: '…', dots: '…', vdots: '⋮', ddots: '⋱', surd: '√', triangle: '△', square: '□', checkmark: '✓',
  dagger: '†', ddagger: '‡', S: '§', P: '¶', copyright: '©', textdegree: '°', textmu: 'µ', aleph: 'ℵ', neg: '¬',
  langle: '⟨', rangle: '⟩', lfloor: '⌊', rceil: '⌉', mho: '℧', minus: '−', diameter: '⌀',
  // the editor's own
  deg: '°', ohm: 'Ω', micro: 'µ',
};

test('every Greek letter, var forms their own', () => {
  for (const [k, v] of Object.entries(GREEK)) assert.equal(T.plain('\\' + k), v, k);
  for (const k of ['epsilon', 'theta', 'phi', 'rho', 'sigma', 'pi']) assert.notEqual(T.plain('\\' + k), T.plain('\\var' + k), k);
});

test('operators, relations, arrows, big operators and other symbols as Unicode', () => {
  for (const [k, v] of Object.entries(SYMBOLS)) assert.equal(T.plain('\\' + k), v, k);
  assert.equal(T.plain('\\sqrt'), '√');
  assert.equal(T.plain('\\|'), '‖');
});

test('a space after a command word only ends it (as in LaTeX); spaces around an operator stay', () => {
  assert.equal(T.plain('\\alpha + \\Delta U'), 'α + ΔU');
  assert.equal(T.plain('\\mu H'), 'μH');
  assert.equal(T.plain('2\\pi f'), '2πf');
  assert.equal(T.plain('\\alpha = 30\\degree'), 'α = 30°');
  assert.equal(T.plain('a \\cdot b \\to c'), 'a · b → c');
  assert.equal(T.plain('\\Delta \\cdot x'), 'Δ · x');
  assert.equal(T.plain('\\Omega{} load, \\Omega\\ load'), 'Ω load, Ω load');
  assert.equal(T.plain('\\pm 5 %, U = \\pm 5, a \\pm b'), '±5 %, U = ±5, a ± b');
  assert.equal(T.plain('30^\\circ C'), '30∘C');
  assert.equal(T.plain('\\omega t'), 'ωt');
});

test('spacing commands give Unicode spaces; \\! steps back', () => {
  assert.equal(T.plain('a\\,b\\:c\\;d\\quad e\\qquad f\\ g'), 'a\u2009b\u205fc\u2005d\u2003e\u2003\u2003f g');
  assert.equal(T.plain('a\\!b'), 'ab');
  const p = spans(T.tspans('a\\!b', { size: 6 }));
  assert.deepEqual(p.map(q => q.t), ['a', 'b']);
  near(p[1].dx, -1);
});

test('escapes give the character', () => {
  assert.equal(T.plain('\\_ \\^ \\{ \\} \\% \\$ \\# \\& \\\\'), '_ ^ { } % $ # & \\');
  assert.equal(T.plain('D = 50 %, $5 & ~'), 'D = 50 %, $5 & ~', 'and plain % $ & ~ stay as typed');
  assert.deepEqual(at10('a\\_b').map(q => q.t), ['a_b']);
});

test('accents on the next character or group, as combining marks', () => {
  const M = { hat: '\u0302', bar: '\u0304', overline: '\u0305', dot: '\u0307', ddot: '\u0308', tilde: '\u0303',
    vec: '\u20d7', check: '\u030c', breve: '\u0306', acute: '\u0301', grave: '\u0300', underline: '\u0332',
    overrightarrow: '\u20d7', overleftarrow: '\u20d6' };
  for (const [k, m] of Object.entries(M)) {
    assert.equal(T.plain(`\\${k}{x}`), ('x' + m).normalize('NFC'), k);
    assert.equal(T.plain(`\\${k} a`), ('a' + m).normalize('NFC'), k + ' without braces');
  }
  assert.equal(T.plain('\\hat a'), 'â');
  assert.equal(T.plain('\\overline{AB}'), 'A\u0305B\u0305');
  assert.equal(T.plain('\\hat\\imath'), 'ı\u0302');
  assert.equal(T.plain('\\vec{v}_1'), 'v\u20d71');
  assert.equal(T.plain('\\not= \\not\\in \\not\\equiv'), '≠ ∉ ≢');
  // \vec and the arrows over: an arrow drawn over the letters, as wide as they are (few fonts have the combining arrow)
  const v = at10('\\vec{v} = 1', { italic: true });
  assert.deepEqual(v.map(q => q.t), ['v', '→', ' = 1']);
  assert.ok(v[1].len > 3 && v[1].len < 7 && shift(v[1]) > 0 && !italic(v[1]), JSON.stringify(v[1]));
  near(v[1].dx, -v[1].len, 'back to the letter, and as wide: what follows starts right after it');
  assert.match(T.tspans('\\vec v'), /textLength="[0-9.]+" lengthAdjust="spacingAndGlyphs"/);
  assert.doesNotMatch(T.tspans('\\vec{v} \\overrightarrow{AB}'), /\u20d7/);
  const ab = at10('\\overleftarrow{AB}');
  assert.equal(ab[1].t, '←');
  assert.ok(ab[1].len > v[1].len && shift(ab[1]) > shift(v[1]), 'wider, and higher over capitals');
  // the mark stays with its letter (one tspan)
  assert.deepEqual(at10('\\hat{x} = 1', { italic: true }).map(q => [q.t, italic(q)]), [['x\u0302', true], [' = 1', false]]);
});

test('font commands: \\mathrm and \\text upright, \\mathit italic, \\mathbf bold, \\mathsf and \\mathtt their family', () => {
  const it = s => at10(s, { italic: true }).map(q => [q.t, italic(q)]);
  assert.deepEqual(it('\\mathrm{d}x'), [['d', false], ['x', true]]);
  assert.deepEqual(it('P_{\\text{loss}} = \\text{max}'), [['P', true], ['loss', false], [' = max', false]]);
  assert.deepEqual(at10('\\mathit{V} V').map(q => [q.t, italic(q)]), [['V', true], [' V', false]], 'italic even when the label is not');
  const b = at10('\\mathbf{B}x', { italic: true });
  assert.deepEqual(b.map(q => [q.t, q.style['font-weight'] || '', italic(q)]), [['B', 'bold', false], ['x', '', true]]);
  assert.deepEqual(at10('\\boldsymbol{B}', { italic: true }).map(q => [q.style['font-weight'], italic(q)]), [['bold', true]]);
  assert.equal(at10('\\mathsf{A}')[0].style['font-family'], 'sans-serif');
  assert.equal(at10('\\mathtt{x}')[0].style['font-family'], 'monospace');
  assert.deepEqual(at10('{\\bf x} y').map(q => [q.t, q.style['font-weight'] || '']), [['x', 'bold'], [' y', '']]);
  assert.equal(T.plain('\\mathbb{R} \\mathcal{L} \\mathfrak{g} \\mathbb{N}_0'), 'ℝ ℒ 𝔤 ℕ0');
});

test('function names upright, with a thin space before what they apply to', () => {
  assert.equal(T.plain('\\sin \\omega t'), 'sin\u2009ωt');
  assert.equal(T.plain('\\cos(x) + \\ln 2'), 'cos(x) + ln\u20092');
  const p = at10('\\sin x', { italic: true });
  assert.deepEqual(p.map(q => [q.t, italic(q)]), [['sin\u2009', false], ['x', true]]);
});

test('\\frac{a}{b} in one line as a/b, \\sqrt{x} as √x, in parentheses when a part is more than one term', () => {
  assert.equal(T.plain('\\frac{a}{b}'), 'a/b');
  assert.equal(T.plain('\\frac12'), '1/2');
  assert.equal(T.plain('\\frac{a+b}{c}'), '(a+b)/c');
  assert.equal(T.plain('\\frac{1}{2\\pi f}'), '1/2πf');
  assert.equal(T.plain('\\frac{U_{in}-U_{out}}{L}'), '(Uin-Uout)/L');
  assert.deepEqual(at10('\\frac{U_{in}}{2}').filter(p => shift(p)).map(p => p.t), ['in'], 'its parts keep their indices');
  assert.equal(T.plain('\\sqrt{x}'), '√x');
  assert.equal(T.plain('\\sqrt2'), '√2');
  assert.equal(T.plain('\\sqrt{LC}'), '√(LC)');
  assert.equal(T.plain('\\sqrt{a+b}'), '√(a+b)');
  assert.equal(T.plain('\\sqrt{U_{in}}'), '√Uin');
  assert.equal(T.plain('\\sqrt[3]{x}'), '∛x');
  assert.equal(T.plain('\\sqrt[n]{x}'), 'n√x');
  assert.ok(shift(at10('\\sqrt[n]{x}')[0]) > 0, 'the root\'s degree raised');
  assert.equal(T.plain('f = \\frac{1}{2\\pi\\sqrt{LC}}'), 'f = 1/2π√(LC)');
});

test('a fraction right next to a factor goes in parentheses ((1/2)LI², 2(1/2)): in one line nothing else shows where it ends', () => {
  assert.equal(T.plain('E = \\frac{1}{2}LI^2'), 'E = (1/2)LI2');
  assert.notEqual(T.tspans('E = \\frac{1}{2}LI^2', { italic: true }), T.tspans('E = \\frac{1}{2LI^2}', { italic: true }), 'not drawn as 1/(2LI²) is');
  assert.equal(T.plain('2\\frac{1}{2}'), '2(1/2)', 'not 21/2');
  assert.equal(T.plain('\\Delta i_L = \\frac{U_{in}-U_{out}}{L}DT'), 'ΔiL = ((Uin-Uout)/L)DT');
  assert.equal(T.plain('U_{out} = \\frac{1}{1-D}U_{in}'), 'Uout = (1/(1-D))Uin');
  assert.equal(T.plain('\\frac{1}{2}\\sqrt{x}'), '(1/2)√x');
  assert.equal(T.plain('\\frac{a}{b}\\frac{c}{d}'), '(a/b)(c/d)');
  assert.equal(T.plain('\\frac{1}{2}(a+b)'), '(1/2)(a+b)');
  assert.equal(T.plain('\\frac{1}{T}\\int u\\,dt'), '(1/T)∫u\u2009dt');
  assert.equal(T.plain('\\alpha\\frac{a}{b}'), 'α(a/b)', 'a command before it');
  assert.equal(T.plain('x_1\\frac{a}{b}'), 'x1(a/b)', 'an index before it');
  assert.equal(T.plain('{\\frac{1}{2}}x'), '(1/2)x', 'braces are no space');
  const sq = at10('\\frac{a}{b}^2');
  assert.deepEqual(sq.map(p => p.t), ['(a/b)', '2'], 'an index after it is the whole fraction\'s');
  assert.ok(shift(sq[1]) > 0);
  // alone, or with a space, an operator or a relation between: as it was
  assert.equal(T.plain('f = \\frac{1}{2\\pi f}'), 'f = 1/2πf');
  assert.equal(T.plain('a + \\frac{b}{c}'), 'a + b/c');
  assert.equal(T.plain('\\frac{1}{2} L I^2'), '1/2 L I2');
  assert.equal(T.plain('\\frac{U_o}{U_i} = \\frac{1}{1-D}'), 'Uo/Ui = 1/(1-D)');
  assert.equal(T.plain('\\frac{a}{b} \\cdot c, \\frac{a}{b}\\,c'), 'a/b · c, a/b\u2009c');
  assert.equal(T.plain('\\left(\\frac{a}{b}\\right)^2'), '(a/b)2', 'in brackets of its own');
  assert.equal(T.plain('x^{\\frac{1}{2}}'), 'x1/2', 'alone in its index');
  assert.equal(T.plain('\\frac{\\frac{a}{b}x}{c}'), '((a/b)x)/c', 'in a fraction\'s part too');
});

test('a bar that opens right after a fraction or closes right before it is a factor ((1/2)|v|², |x|(1/2)); the bars round it are not (|1/2|)', () => {
  const twins = (a, b) => assert.notEqual(T.tspans(a, { italic: true }), T.tspans(b, { italic: true }), `${a} is drawn as ${b} is`);
  // after it, a bar that opens: |, \lvert, \left|, ‖
  assert.equal(T.plain('E = \\frac{1}{2}|v|^2'), 'E = (1/2)|v|2');
  twins('\\frac{1}{2}|v|^2', '\\frac{1}{2|v|^2}');
  assert.equal(T.plain('\\frac{1}{2}\\lvert v\\rvert^2'), '(1/2)|v|2');
  assert.equal(T.plain('\\frac{1}{T}\\left|i\\right|'), '(1/T)|i|');
  assert.equal(T.plain('\\frac{1}{2}\\|x\\|'), '(1/2)‖x‖');
  twins('\\frac{1}{2}\\|x\\|', '\\frac{1}{2\\|x\\|}');
  // before it, a bar that closes
  assert.equal(T.plain('|x|\\frac{1}{2}'), '|x|(1/2)');
  assert.equal(T.plain('\\lVert x\\rVert\\frac{1}{2}'), '‖x‖(1/2)');
  assert.equal(T.plain('|x|\\frac{1}{2}|y|'), '|x|(1/2)|y|');
  assert.equal(T.plain('|\\frac{1}{2}\\|x\\||'), '|(1/2)‖x‖|', 'a ‖ does not pair with a |');
  // the bars of a |…| round it, the one that opens after a relation included: as it was
  assert.equal(T.plain('U = |\\frac{a}{b}|'), 'U = |a/b|');
  assert.equal(T.plain('\\left|\\frac{a}{b}\\right|^2'), '|a/b|2');
  assert.equal(T.plain('|x| + |\\frac{1}{2}|'), '|x| + |1/2|');
  assert.equal(T.plain('|\\frac{a}{b}|x'), '|a/b|x');
  assert.equal(T.plain('\\|\\frac{a}{b}\\|'), '‖a/b‖');
  assert.equal(T.plain('\\frac{1}{2} |v|^2'), '1/2 |v|2', 'a space between');
  assert.equal(T.plain('\\frac{a}{b} \\mid c'), 'a/b ∣ c', '\\mid is a relation');
});

test('a ! or ′ right after a fraction is the whole fraction\'s: (n/k)!, (a/b)′, not n/k! or a/b′', () => {
  const twins = (a, b) => assert.notEqual(T.tspans(a, { italic: true }), T.tspans(b, { italic: true }), `${a} is drawn as ${b} is`);
  assert.equal(T.plain('\\frac{n}{k}!'), '(n/k)!');
  twins('\\frac{n}{k}!', '\\frac{n}{k!}');
  assert.equal(T.plain("\\frac{a}{b}'"), "(a/b)'");
  twins("\\frac{a}{b}'", "\\frac{a}{b'}");
  assert.equal(T.plain('\\frac{a}{b}\\prime'), '(a/b)′');
  assert.equal(T.plain('n!\\frac{1}{2}'), 'n!(1/2)');
  assert.equal(T.plain('\\frac{1}{2}\\{x\\}'), '(1/2){x}');
  assert.equal(T.plain('\\frac{a}{b}!=c'), 'a/b!=c', '!= is not equal');
  assert.equal(T.plain('\\frac{1}{2}\\overset{!}{=}x'), '1/2=!x');
});

test('parentheses put round a fraction next to a factor carry the accents over it: \\overline{\\frac{1}{2}x} has no gap in its bar', () => {
  // every character under the bar, the parentheses too, as those of a part of more than one term are
  assert.equal(T.plain('\\overline{\\frac{1}{2}x}'), '(\u03051\u0305/\u03052\u0305)\u0305x\u0305');
  const marksOf = s => [...T.plain(s).normalize('NFD').matchAll(/\P{M}(\p{M}*)/gu)].map(m => m[1]);
  for (const [s, m] of [['\\underline{\\frac{1}{2}x}', '\u0332'], ['\\hat{\\frac{1}{2}x}', '\u0302'], ['\\not{\\frac{1}{2}x}', '\u0338'],
    ['\\overline{x\\frac{a+b}{c}}', '\u0305'], ['\\hat{\\overline{\\frac{1}{2}x}}', '\u0305\u0302'], ['\\overline{\\frac{\\frac{1}{2}x}{c}}', '\u0305'],
    ['\\overline{\\frac{1}{T}\\int u}', '\u0305'], ["\\'{\\frac{1}{2}x}", '\u0301']]) {
    const got = marksOf(s);
    assert.ok(got.length >= 6 && got.every(g => g === m), `${s} → ${T.plain(s)}`);
  }
  // outside the accent, none
  assert.equal(T.plain('\\frac{1}{2}\\overline{x}'), '(1/2)x\u0305');
  assert.equal(T.plain('\\overline{x}_{\\frac{1}{2}y}'), 'x\u0305(1/2)y', 'nor in its index');
});

test('\\left and \\right only size what follows; \\overset puts a mark above', () => {
  assert.equal(T.plain('\\left( x \\right)'), '( x )');
  assert.equal(T.plain('\\left. x \\right|_0'), ' x |0');
  assert.equal(T.plain('\\stackrel{!}{=}'), '=!');
});

// ------------------------------------------------------------ what is typed wrong
test('unknown commands stay as typed', () => {
  assert.equal(T.plain('\\foo'), '\\foo');
  assert.equal(T.plain('\\foo{bar} x'), '\\foo{bar} x');
  assert.equal(T.plain('\\alphax'), '\\alphax');
  assert.equal(T.plain('\\@'), '\\@');
  assert.equal(T.plain('\\constructor \\toString \\hasOwnProperty'), '\\constructor \\toString \\hasOwnProperty');
  assert.equal(T.plain('\\foo{a{b}'), '\\foo{ab', 'the inner brace is the inner group\'s');
  assert.match(T.tspans('\\foo<b>'), /\\foo&lt;b&gt;/);
});

test('unbalanced braces and cut-off commands never throw and never lose text', () => {
  assert.deepEqual(at10('x_{ab').map(p => p.t), ['x', 'ab']);
  assert.equal(T.plain('a}b'), 'a}b');
  assert.equal(T.plain('{a'), 'a');
  assert.equal(T.plain('}{'), '}');
  assert.equal(T.plain('a\\'), 'a\\');
  assert.equal(T.plain('\\frac{1}'), '1/');
  assert.equal(T.plain('\\hat'), '\\hat');
  assert.equal(T.plain('\\mathrm}'), '\\mathrm}');
  assert.equal(T.plain('\\sqrt[3'), '√[3');
  assert.equal(T.plain(''), '');
  assert.equal(T.plain(null), '');
  assert.equal(T.tspans(undefined), '');
});

// Characters XML 1.0 has no place for, and half of a surrogate pair on its own: one in an SVG and nothing opens it
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const NOT_XML_CHARS = [...Array(32).keys()].filter(c => c !== 9 && c !== 10 && c !== 13).map(c => String.fromCharCode(c)).concat('\ufffe', '\uffff', '\ud800', '\udbff', '\udc00', '\udfff');

test('characters XML has no place for (U+0000 …, a lone half of a surrogate pair) are left out of what is drawn; Word\'s and PowerPoint\'s line and page breaks (U+000B, U+000C, from a paste) are drawn as a space', () => {
  const BREAKS = ['\u000b', '\u000c'];
  for (const ch of NOT_XML_CHARS) {
    const code = 'U+' + ch.charCodeAt(0).toString(16).padStart(4, '0');
    const s = T.tspans(`U${ch}_{in${ch}} = ${ch}\\alpha`, { italic: true });
    assert.doesNotMatch(s, NOT_XML, code);
    if (BREAKS.includes(ch)) {
      // the words stay apart: drawn as Input voltage is, not as Inputvoltage
      assert.equal(T.tspans(`Input${ch}voltage`, { italic: true }), T.tspans('Input voltage', { italic: true }), code);
      assert.equal(T.plain(`U_{in}${ch}max`), 'Uin max', code);
      assert.equal(T.plain('a' + ch + 'b'), 'a b', code);
      continue;
    }
    assert.deepEqual(spans(s).map(p => p.t), ['U', 'in', ' = ', 'α'], code);
    assert.equal(T.plain('a' + ch + 'b'), 'ab', code);
  }
  assert.equal(T.plain('a\tb\nc'), 'a\tb\nc', 'tab and line ends are XML\'s own');
  assert.equal(T.clean('Buck\u000bconverter\u0000'), 'Buck converter');
  // a whole pair (an emoji, a math letter) is a character and stays, in any order of halves around it
  assert.equal(T.clean('a\ud800b\udc00c\ud83d\ude00\udc00\ud835\ud835\udc65\ud800'), 'abc\u{1F600}\u{1D465}');
  assert.equal(T.tspans('\ud83d\ude00_{\ud835\udc65}\udc00', { italic: true, size: 10 }), '\u{1F600}<tspan style="font-size:6.5px;baseline-shift:-2px">\u{1D465}</tspan>');
  // a text and a box draw them as a space too, on one line: nothing breaks a line there (only a line end does)
  assert.equal(T.lines, undefined);
});

test('groups and commands nested thousands deep (a made-up file) neither throw nor take long: deeper than 32 the rest is drawn as typed', () => {
  const deep = {
    braces: '{'.repeat(5000) + 'X',
    indices: 'x_{'.repeat(3000) + 'X',
    switches: '{\\bf '.repeat(2000) + 'X',
    accents: '\\hat'.repeat(3000) + ' X',
    unknown: '\\foo{'.repeat(10000) + 'X',
    arrows: '\\vec{'.repeat(2000) + 'X' + '}'.repeat(2000),
    fractions: '\\frac{'.repeat(2000) + 'X' + '}{y}'.repeat(2000),
    roots: '\\sqrt['.repeat(3000) + 'X]',
  };
  for (const [k, s] of Object.entries(deep)) {
    const t0 = Date.now();
    const svg = T.tspans(s, { italic: true });
    assert.equal((svg.match(/<tspan/g) || []).length, (svg.match(/<\/tspan>/g) || []).length, k);
    assert.match(svg, /X/, k + ': its text drawn');
    assert.match(T.plain(s), /X/, k);
    assert.ok(T.parse(s).length > 0 && T.layout(s, true).length > 0, k);
    assert.ok(Date.now() - t0 < 1500, `${k} took ${Date.now() - t0} ms`);
  }
  // as deep as anyone types: as always
  const idx = at10('x' + '_{a'.repeat(12) + '}'.repeat(12));
  assert.equal(idx.length, 13);
  assert.ok(idx.slice(1).every(p => p.t === 'a' && shift(p) < 0));
  // deeper: the rest as typed, nothing lost
  assert.equal(T.plain('{'.repeat(40) + 'x' + '}'.repeat(40)).replace(/[{}]/g, ''), 'x');
  assert.match(T.plain('{'.repeat(40) + 'x' + '}'.repeat(40)), /^\{+x\}+$/);
});

test('the text functions never throw: should anything go wrong, the label is drawn as plain text, escaped', () => {
  const boom = { get italic() { throw new Error('boom'); } };
  assert.equal(T.tspans('a<b & \\alpha', boom), 'a&lt;b &amp; \\alpha');
  assert.equal(T.tspans('a\u000bb\u0001c\ud800', boom), 'a bc');
  const bad = { toString() { throw new Error('boom'); } };
  assert.equal(T.plain(bad), '');
  assert.equal(T.tspans(bad), '');
  assert.equal(T.parse(bad).length, 0);
  assert.equal(T.layout(bad).length, 0);
});

// ------------------------------------------------------------ italic
test('a unit after a number stays upright when italic is on', () => {
  const s = T.tspans('L_1 = 100 µH', { italic: true });
  assert.ok(s.endsWith(' = 100 µH'), s);
  assert.equal((s.match(/font-style:italic/g) || []).length, 1);
  assert.deepEqual(at10('100 \\mu H, 2\\,\\mu F', { italic: true }).filter(italic), []);
});

test('italic: Latin and lowercase Greek letters, not uppercase Greek, digits, signs or indices', () => {
  const p = at10('\\alpha\\Omega x 2 - \\Delta U_{\\beta}', { italic: true });
  assert.deepEqual(p.filter(italic).map(q => q.t), ['α', 'x', 'U']);
  assert.deepEqual(at10('x_{\\mathit{i}}', { italic: true }).filter(italic).map(q => q.t), ['x', 'i']);
  assert.deepEqual(at10('\\mu_0 \\varphi \\ell', { italic: true }).filter(italic).map(q => q.t), ['μ', 'φ']);
  assert.deepEqual(at10('U_in').filter(italic), [], 'nothing italic with italic off');
});

// ------------------------------------------------------------ plain text and safe SVG
test('plain text: symbols as Unicode, indices inline', () => {
  assert.equal(T.plain('U_{in} = \\frac{\\Delta i_L}{\\Delta t}'), 'Uin = ΔiL/Δt');
  assert.equal(T.plain('e^{-t/\\tau}'), 'e-t/τ');
});

test('whatever is typed, the SVG stays well-formed and every typed letter is drawn', () => {
  // X, Y and 7 are in no command's name: each one typed must be drawn. The other letters and digits make words,
  // commands and numbers; the controls and the lone halves of surrogate pairs are what a paste can bring, and two
  // halves side by side make a whole pair, as an emoji is.
  const bits = ['_', '^', '{', '}', '\\', 'X', 'Y', '7', 'a', 'b', 'x', '2', ' ', '<', '&', '"', "'", '>', '[', ']', '(', ')',
    '-', '+', '=', 'µ', '\\frac', '\\sqrt', '\\vec', '\\hat', '\\mathrm', '\\text', '\\alpha', '\\,', '\\not', '\\!', '\\left',
    '\\foo', '\\bf', '\\pm', '\\{', '\\_', '\u000b', '\u0000', '\u001f', '\ufffe', '\uffff', '\ud83d', '\ude00', '\u{1D465}'];
  // mulberry32: 32-bit integer steps (products of doubles past 2^53 lose their low bits, and the labels repeat)
  let seed = 7;
  const random = () => {
    let t = (seed = (seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rnd = n => Math.floor(random() * n);
  const TAG = /<tspan(?: dx="-?[0-9.]+")?(?: textLength="[0-9.]+" lengthAdjust="spacingAndGlyphs")?(?: style="[a-z-]+:[a-z0-9.-]+(?:;[a-z-]+:[a-z0-9.-]+)*")?>|<\/tspan>/g;
  const XY7 = s => s.normalize('NFD').replace(/[^XY7]/g, '');
  const labels = new Set();
  let italics = 0;
  for (let n = 0; n < 5000; n++) {
    let s = '';
    for (let k = rnd(16); k >= 0; k--) s += bits[rnd(bits.length)];
    const italic = rnd(2) === 1;
    labels.add(s); italics += italic;
    const svg = T.tspans(s, { italic });
    const opens = (svg.match(/<tspan/g) || []).length, closes = (svg.match(/<\/tspan>/g) || []).length;
    assert.equal(opens, closes, s);
    const text = svg.replace(TAG, '');
    assert.doesNotMatch(text, /[<>"]|&(?!(amp|lt|gt|quot);)/, `${s} → ${svg}`);
    assert.doesNotMatch(svg, NOT_XML, JSON.stringify(s));
    assert.equal(XY7(T.plain(s)), s.replace(/[^XY7]/g, ''), s);
    // drawn: the same letters (a sub- and superscript on one base may be drawn the narrower first)
    assert.equal([...XY7(unesc(text))].sort().join(''), [...s.replace(/[^XY7]/g, '')].sort().join(''), `${s} → ${svg}`);
  }
  // the labels do differ, and italic is tried both ways
  assert.ok(labels.size > 4500, `${labels.size} different labels of 5000`);
  assert.ok(italics > 2200 && italics < 2800, `${italics} of 5000 italic`);
});
