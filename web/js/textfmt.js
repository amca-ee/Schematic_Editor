// Labels in LaTeX's math markup, drawn the way the symbol sheet's examples draw them: the variable in italic, its
// index upright and smaller (U_in, i_L, L_1). _x or _{…} subscript, ^x or ^{…} superscript, nested to any depth;
// without braces an index is the whole word (U_in, i_L1) or a signed number (s^-1), not one letter as in LaTeX.
// \alpha, \leq, \to … symbols; \hat{x} accents; \mathrm{…} \text{…} \mathit \mathbf fonts; \frac{a}{b} as a/b,
// (a/b) next to a factor; \sqrt{x} as √x; \, \; \quad spaces; \_ \{ \% … the character. Unknown commands and stray
// braces show as typed. With italic on, letters outside indices are italic; digits, units after a number, signs and
// capital Greek upright. Whatever a label holds, it is drawn: these functions never throw.
(function (SE) {
  'use strict';

  // ------------------------------------------------------------ commands
  // Tables without a prototype: \constructor or \toString are no commands
  const dict = o => Object.assign(Object.create(null), o);
  // "name char name char …" as { name: char }
  const table = s => { const o = dict({}), a = s.trim().split(/\s+/); for (let i = 0; i + 1 < a.length; i += 2) o[a[i]] = a[i + 1]; return o; };
  // LaTeX's Greek (\epsilon ϵ and \varepsilon ε, \phi ϕ and \varphi φ, as LaTeX draws them), and the capitals that
  // look Latin, for completeness
  const GREEK = table(`alpha α beta β gamma γ delta δ epsilon ϵ varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι
    kappa κ varkappa ϰ lambda λ mu μ nu ν xi ξ omicron ο pi π varpi ϖ rho ρ varrho ϱ sigma σ varsigma ς tau τ
    upsilon υ phi ϕ varphi φ chi χ psi ψ omega ω digamma ϝ
    Alpha Α Beta Β Gamma Γ Delta Δ Epsilon Ε Zeta Ζ Eta Η Theta Θ Iota Ι Kappa Κ Lambda Λ Mu Μ Nu Ν Xi Ξ Omicron Ο
    Pi Π Rho Ρ Sigma Σ Tau Τ Upsilon Υ Phi Φ Chi Χ Psi Ψ Omega Ω`);
  // Ordinary symbols: a space after one only ends the command (\Delta U is ΔU, as in LaTeX)
  const ORD = Object.assign(dict({}), GREEK, table(`
    sum ∑ prod ∏ coprod ∐ int ∫ iint ∬ iiint ∭ oint ∮ oiint ∯ bigcup ⋃ bigcap ⋂ bigvee ⋁ bigwedge ⋀ bigoplus ⨁
    bigotimes ⨂ bigodot ⨀ biguplus ⨄ bigsqcup ⨆
    infty ∞ partial ∂ nabla ∇ angle ∠ measuredangle ∡ sphericalangle ∢ prime ′ backprime ‵ hbar ℏ hslash ℏ ell ℓ
    Re ℜ Im ℑ wp ℘ forall ∀ exists ∃ nexists ∄ emptyset ∅ varnothing ∅ therefore ∴ because ∵ cdots ⋯ ldots … dots …
    dotsc … dotsb ⋯ vdots ⋮ ddots ⋱ surd √ triangle △ triangledown ▽ blacktriangle ▲ blacktriangledown ▼ square □
    Box □ blacksquare ■ Diamond ◇ lozenge ◊ blacklozenge ⧫ bigstar ★ checkmark ✓ dagger † dag † ddagger ‡ ddag ‡
    S § P ¶ copyright © textcopyright © textregistered ® circledR ® texttrademark ™ aleph ℵ beth ℶ gimel ℷ
    imath ı jmath ȷ eth ð top ⊤ bot ⊥ neg ¬ lnot ¬ flat ♭ natural ♮ sharp ♯ clubsuit ♣ diamondsuit ♢ heartsuit ♡
    spadesuit ♠ complement ∁ mho ℧ diameter ⌀ minus − perthousand ‰ textperthousand ‰ euro € texteuro € pounds £
    textsterling £ yen ¥ textyen ¥ cent ¢ textcent ¢ textbullet • textperiodcentered · textendash – textemdash —
    lbrace { rbrace } lbrack [ rbrack ] lparen ( rparen ) langle ⟨ rangle ⟩ lceil ⌈ rceil ⌉ lfloor ⌊ rfloor ⌋
    vert | lvert | rvert | Vert ‖ lVert ‖ rVert ‖ textbar | textless < textgreater > colon : textunderscore _
    textasciicircum ^ textasciitilde ~ ss ß aa å AA Å ae æ AE Æ oe œ OE Œ o ø O Ø l ł L Ł i ı j ȷ
    degree ° deg ° textdegree ° celsius °C textmu µ micro µ ohm Ω textohm Ω`),
  { backslash: '\\', textbackslash: '\\' });
  // Operators, relations and arrows: the spaces typed around them stay
  const OP = table(`
    pm ± mp ∓ times × div ÷ cdot · centerdot · ast ∗ star ⋆ circ ∘ bullet ∙ oplus ⊕ ominus ⊖ otimes ⊗ oslash ⊘
    odot ⊙ cap ∩ cup ∪ wedge ∧ land ∧ vee ∨ lor ∨ setminus ∖ smallsetminus ∖ sqcap ⊓ sqcup ⊔ uplus ⊎ amalg ⨿
    diamond ⋄ bigcirc ◯ triangleleft ◁ triangleright ▷ bigtriangleup △ bigtriangledown ▽ lhd ⊲ rhd ⊳ unlhd ⊴
    unrhd ⊵ wr ≀ dotplus ∔ ltimes ⋉ rtimes ⋊ boxplus ⊞ boxminus ⊟ boxtimes ⊠ boxdot ⊡ circledast ⊛ circledcirc ⊚
    intercal ⊺ barwedge ⊼ veebar ⊻
    leq ≤ le ≤ geq ≥ ge ≥ leqq ≦ geqq ≧ neq ≠ ne ≠ approx ≈ approxeq ≊ equiv ≡ sim ∼ simeq ≃ eqsim ≂ backsim ∽
    cong ≅ ncong ≇ nsim ≁ propto ∝ varpropto ∝ ll ≪ gg ≫ lll ⋘ ggg ⋙ in ∈ notin ∉ ni ∋ owns ∋ subset ⊂ supset ⊃
    subseteq ⊆ supseteq ⊇ subsetneq ⊊ supsetneq ⊋ nsubseteq ⊈ nsupseteq ⊉ sqsubset ⊏ sqsupset ⊐ sqsubseteq ⊑
    sqsupseteq ⊒ parallel ∥ nparallel ∦ perp ⊥ mid ∣ nmid ∤ leqslant ⩽ geqslant ⩾ lesssim ≲ gtrsim ≳ lessgtr ≶
    gtrless ≷ nless ≮ ngtr ≯ nleq ≰ ngeq ≱ doteq ≐ circeq ≗ triangleq ≜ coloneqq ≔ eqqcolon ≕ asymp ≍ models ⊨
    vdash ⊢ dashv ⊣ prec ≺ succ ≻ preceq ⪯ succeq ⪰ bowtie ⋈ Join ⋈ smile ⌣ frown ⌢ vartriangleleft ⊲
    vartriangleright ⊳ trianglelefteq ⊴ trianglerighteq ⊵
    to → gets ← rightarrow → leftarrow ← leftrightarrow ↔ Rightarrow ⇒ Leftarrow ⇐ Leftrightarrow ⇔ uparrow ↑
    downarrow ↓ updownarrow ↕ Uparrow ⇑ Downarrow ⇓ Updownarrow ⇕ mapsto ↦ longmapsto ⟼ longrightarrow ⟶
    longleftarrow ⟵ longleftrightarrow ⟷ Longrightarrow ⟹ Longleftarrow ⟸ Longleftrightarrow ⟺ implies ⟹
    impliedby ⟸ iff ⟺ nearrow ↗ searrow ↘ swarrow ↙ nwarrow ↖ hookrightarrow ↪ hookleftarrow ↩
    rightleftharpoons ⇌ leftrightharpoons ⇋ rightharpoonup ⇀ rightharpoondown ⇁ leftharpoonup ↼ leftharpoondown ↽
    rightrightarrows ⇉ leftleftarrows ⇇ rightleftarrows ⇄ leftrightarrows ⇆ twoheadrightarrow ↠
    twoheadleftarrow ↞ leadsto ⇝ rightsquigarrow ⇝ circlearrowleft ↺ circlearrowright ↻ curvearrowleft ↶
    curvearrowright ↷ Lsh ↰ Rsh ↱ nrightarrow ↛ nleftarrow ↚ nleftrightarrow ↮ nRightarrow ⇏ nLeftarrow ⇍
    nLeftrightarrow ⇎`);
  const SYMBOLS = Object.assign(dict({}), ORD, OP);
  const SIGN = dict({ pm: 1, mp: 1 });               // ± before a number, as in ±5 %
  // Spaces (\, thin, \: medium, \; thick, \quad an em) and steps back (\!, in em)
  const SPACE = dict({ ',': '\u2009', ':': '\u205f', '>': '\u205f', ';': '\u2005', ' ': ' ', quad: '\u2003', qquad: '\u2003\u2003',
    enspace: '\u2002', enskip: '\u2002', thinspace: '\u2009', medspace: '\u205f', thickspace: '\u2005' });
  const KERN = dict({ '!': -1 / 6, negthinspace: -1 / 6, negmedspace: -2 / 9, negthickspace: -5 / 18 });
  const ESCAPE = '_^{}%$#&\\';                       // \x gives x
  // Accents as combining marks on the next character or group (math ones, and the text ones \' \` \" \~ \= \. …)
  const ACCENT = dict({ hat: '\u0302', widehat: '\u0302', check: '\u030c', tilde: '\u0303', widetilde: '\u0303', acute: '\u0301',
    grave: '\u0300', dot: '\u0307', ddot: '\u0308', breve: '\u0306', bar: '\u0304', mathring: '\u030a',
    overline: '\u0305', underline: '\u0332', not: '\u0338',
    "'": '\u0301', '`': '\u0300', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c',
    H: '\u030b', c: '\u0327', r: '\u030a' });
  const LINE = dict({ overline: 1, underline: 1 });  // over the spaces too: one line
  // Arrows over (\vec v): few fonts have the combining arrows (Arial draws a box), so the arrow is drawn over the
  // letters as wide as they are; plain text keeps the combining one
  const OVER = dict({ vec: ['→', '\u20d7'], overrightarrow: ['→', '\u20d7'], overleftarrow: ['←', '\u20d6'],
    overleftrightarrow: ['↔', '\u20e1'] });
  // Fonts: shape (up, it), bold, family. \mathrm and \text are upright even in an italic label.
  const UP = { shape: 'up' }, IT = { shape: 'it' }, BF = { shape: 'up', bf: true };
  const SF = { shape: 'up', ff: 'sans-serif' }, TT = { shape: 'up', ff: 'monospace' };
  const FONT = dict({ mathrm: UP, text: UP, textrm: UP, textup: UP, mathup: UP, textnormal: UP, operatorname: UP, mbox: UP,
    mathit: IT, textit: IT, textsl: IT, emph: IT, mathnormal: IT, mathbf: BF, textbf: BF, boldsymbol: { bf: true },
    bm: { bf: true }, mathsf: SF, textsf: SF, mathtt: TT, texttt: TT });
  // The old switches: {\bf x} is bold to the end of its group
  const SWITCH = dict({ rm: UP, rmfamily: UP, upshape: UP, normalfont: UP, it: IT, itshape: IT, sl: IT, slshape: IT, em: IT,
    bf: BF, bfseries: { bf: true }, sf: SF, sffamily: SF, tt: TT, ttfamily: TT });
  // \mathbb, \mathcal, \mathfrak: Unicode's mathematical letters (some of them live in Letterlike Symbols)
  const ALPHA = dict({
    mathbb: { A: 0x1d538, a: 0x1d552, d: 0x1d7d8, x: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' } },
    mathcal: { A: 0x1d49c, a: 0x1d4b6, x: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' } },
    mathfrak: { A: 0x1d504, a: 0x1d51e, x: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' } },
  });
  ALPHA.mathscr = ALPHA.mathcal;
  const alphabet = (s, t) => s.replace(/[A-Za-z0-9]/g, ch => t.x[ch] || (/[A-Z]/.test(ch) ? String.fromCodePoint(t.A + ch.charCodeAt(0) - 65)
    : /[a-z]/.test(ch) ? String.fromCodePoint(t.a + ch.charCodeAt(0) - 97) : t.d ? String.fromCodePoint(t.d + +ch) : ch));
  // Function names, upright
  const OPNAME = new Set(`sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth exp ln log lg lim limsup
    liminf max min sup inf arg det dim gcd hom ker Pr`.split(/\s+/));
  // Only size or style what follows: nothing to draw (\left( is "(", \left. nothing)
  const IGNORE = new Set(`left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr bigm Bigm
    displaystyle textstyle scriptstyle scriptscriptstyle limits nolimits nonumber notag mathstrut strut ensuremath
    mathop mathbin mathrel mathord mathpunct`.split(/\s+/));

  // ------------------------------------------------------------ parsing
  // The tree: {t:'text', s, raw (too deep: as typed)}, {t:'group', frac (a fraction), mark (an accent's, on all of
  // it), kids}, {t:'sub'|'sup', kids}, {t:'font', font, kids}, {t:'kern', em}, {t:'over', s (the arrow), m (its
  // combining mark), kids}.
  const WORD = /[A-Za-z]+/y;
  // An index without braces: a word or a signed number (U_in, i_L1, s^-1); the editor's way, not LaTeX's one letter
  const INDEX_WORD = /[-+−±∓]?[A-Za-z0-9'µ\u0391-\u03a9\u03b1-\u03c9\u03d1\u03d5\u03d6\u03f0\u03f1\u03f5]+/y;
  const JOINS = /[\p{L}\p{N}{]/u;
  const txt = s => ({ t: 'text', s });
  // Characters XML 1.0 has no place for: in an SVG they make the file unreadable. U+000B and U+000C, the line and
  // page breaks of Word and PowerPoint text (they come with a paste), are drawn as a space, in a label, a text and a
  // box alike, as a line end in a label is (Input voltage, not Inputvoltage); the others are left out of what is
  // drawn. So is half of a surrogate pair on its own (a broken paste or file): it is no character, and the SVG text
  // that holds it (Copy to clipboard gives that text) is not well-formed. The label itself keeps them.
  const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
  const BREAK = /[\u000b\u000c]/g;
  const clean = s => { try { return String(s == null ? '' : s).replace(BREAK, ' ').replace(NOT_XML, ''); } catch (e) { return ''; } };
  // Groups and commands inside each other up to this depth; deeper (no label typed by hand gets there) the rest of the
  // label is drawn as typed, so the parser never recurses without end nor takes long
  const MAX_DEPTH = 32;
  // In one line, a part of a fraction or a root's radicand that is more than one term goes in parentheses
  function wrapped(kids, single) {
    const top = flat(kids, false).trim();
    if (!top || closedParens(top)) return kids;
    const many = single ? !/^(?:[\d.,]+|\P{M}\p{M}*)$/u.test(top) : /[\s+\-−±∓=<>≤≥≠≈/·⋅×÷*∗]/.test(top.replace(/^[-+−±∓]/, ''));
    return many ? [txt('('), ...kids, txt(')')] : kids;
  }
  function closedParens(s) {
    if (s[0] !== '(' || s[s.length - 1] !== ')') return false;
    let d = 0;
    for (let i = 0; i < s.length; i++) { d += s[i] === '(' ? 1 : s[i] === ')' ? -1 : 0; if (!d && i < s.length - 1) return false; }
    return true;
  }
  // A combining mark on every character of the top level (not on indices): \hat{x} x̂, \overline{AB} A̅B̅
  function marked(kids, m, spaces) {
    for (const k of kids) {
      if (k.t === 'text' && !k.raw) k.s = k.s.replace(/\P{M}\p{M}*/gu, c => (!spaces && /\s/.test(c) ? c : c + m)).normalize('NFC');
      else if (k.t === 'group' || k.t === 'font') marked(k.kids, m, spaces);
    }
    return kids;
  }
  function eachText(kids, fn) {
    for (const k of kids) { if (k.t === 'text' && !k.raw) k.s = fn(k.s); else if (k.kids) eachText(k.kids, fn); }
    return kids;
  }

  function parse(s) {
    const src = clean(s), n = src.length, lastBracket = src.lastIndexOf(']');
    let i = 0, closed = false, depth = 0;             // closed: whether the last list ended at its brace
    const add = (kids, s) => {
      if (!s) return;
      const last = kids[kids.length - 1];
      if (last && last.t === 'text' && !last.raw) last.s += s; else kids.push(txt(s));
    };
    const spacesFrom = j => { while (src[j] === ' ') j++; return j; };
    // What comes at j would join a symbol before it into one word: a letter, a digit, a group, a non-operator command
    const joinsAt = j => {
      const c = src[j];
      if (!c) return false;
      if (c !== '\\') return JOINS.test(c);
      WORD.lastIndex = j + 1;
      const m = WORD.exec(src);
      return !!m && !(m[0] in OP) && !(m[0] in SPACE);
    };
    // TeX drops the spaces after a command word; here only before what would join it (\alpha + x keeps them)
    const eatSpaces = () => { const j = spacesFrom(i); if (j > i && joinsAt(j)) i = j; };
    // Too deep: the rest of the label as typed (raw: no accent or alphabet of the commands around it applies)
    const rest = kids => { if (i < n) kids.push({ t: 'text', s: src.slice(i), raw: true }); i = n; closed = false; return kids; };

    // Nodes up to the closing brace of a group (or the stop character, or the end). A stray } is just a character.
    function list(inGroup, stop) {
      if (depth >= MAX_DEPTH) return rest([]);
      depth++;
      const kids = listOf(inGroup, stop);
      depth--;
      return kids;
    }
    function listOf(inGroup, stop) {
      const kids = [];
      while (i < n) {
        const c = src[i];
        if (stop && c === stop) { i++; closed = true; return kids; }
        if (c === '}') { i++; if (inGroup) { closed = true; return kids; } add(kids, '}'); continue; }
        if (c === '{') { i++; kids.push({ t: 'group', kids: list(true) }); continue; }
        if (c === '_' || c === '^') {
          i++;
          const a = indexArg();
          if (a) kids.push({ t: c === '_' ? 'sub' : 'sup', kids: a }); else add(kids, c);
          continue;
        }
        if (c === '\\') {
          WORD.lastIndex = i + 1;
          const m = WORD.exec(src);
          if (m && SWITCH[m[0]]) {                    // to the end of the group
            i = spacesFrom(i + 1 + m[0].length);
            kids.push({ t: 'font', font: SWITCH[m[0]], kids: list(inGroup, stop) });
            return kids;
          }
          command(kids, false);
          continue;
        }
        const ch = String.fromCodePoint(src.codePointAt(i));
        add(kids, ch); i += ch.length;
      }
      closed = false;
      return kids;
    }
    // An index: {…}, a command, a word, or one character. None (a lone _ stays a character) before a space or the end.
    function indexArg() {
      const c = src[i];
      if (c === undefined || /\s/.test(c) || c === '}' || c === '_' || c === '^') return null;
      if (c === '{') { i++; return list(true); }
      if (c === '\\') { const kids = []; command(kids, true); return kids; }
      INDEX_WORD.lastIndex = i;
      const m = INDEX_WORD.exec(src);
      const w = m ? m[0] : String.fromCodePoint(src.codePointAt(i));
      i += w.length;
      return [txt(w)];
    }
    // A command's argument: {…}, a command, or one character, after any spaces (as in TeX). Null if there is none.
    function arg() {
      const j = spacesFrom(i), c = src[j];
      if (c === undefined || c === '}' || c === '_' || c === '^') return null;
      i = j;
      if (c === '{') { i++; return list(true); }
      if (c === '\\') { const kids = []; command(kids, false); return kids; }
      const ch = String.fromCodePoint(src.codePointAt(i));
      i += ch.length;
      return [txt(ch)];
    }
    // \name …: what it draws goes into kids. asIndex: it is an index (x^\circ C: the space after it goes).
    function command(kids, asIndex) {
      if (depth >= MAX_DEPTH) return void rest(kids);
      depth++;
      commandOf(kids, asIndex);
      depth--;
    }
    function commandOf(kids, asIndex) {
      const at = i;
      i++;
      if (i >= n) return add(kids, '\\');
      WORD.lastIndex = i;
      const m = WORD.exec(src);
      if (!m) {                                       // a control symbol: \, \_ \{ \' \| …
        const c = String.fromCodePoint(src.codePointAt(i));
        i += c.length;
        if (ESCAPE.includes(c)) return add(kids, c);
        if (c in SPACE) return add(kids, SPACE[c]);
        if (c in KERN) return kids.push({ t: 'kern', em: KERN[c] });
        if (c === '|') return add(kids, '‖');
        if (c === '/') return;                        // italic correction
        if (c in ACCENT) return accent(kids, c);
        return add(kids, '\\' + c);
      }
      const name = m[0];
      i += name.length;
      if (name in SYMBOLS) {
        add(kids, SYMBOLS[name]);
        if (asIndex || name in ORD || (SIGN[name] && /^$|[([{=<>,;:]$/.test(src.slice(0, at).trimEnd()))) eatSpaces();
        return;
      }
      if (name in SPACE) { add(kids, SPACE[name]); return eatSpaces(); }
      if (name in KERN) { kids.push({ t: 'kern', em: KERN[name] }); return eatSpaces(); }
      if (IGNORE.has(name)) {
        i = spacesFrom(i);
        if (src[i] === '.' && /^(left|right|middle)$/.test(name)) i++;
        return;
      }
      if (OPNAME.has(name)) {                         // sin, then a thin space before what it applies to
        kids.push({ t: 'font', font: UP, kids: [txt(name)] });
        const j = spacesFrom(i);
        if (joinsAt(j)) { i = j; add(kids, '\u2009'); }
        return;
      }
      if (name === 'mod' || name === 'bmod') return kids.push(txt(' '), { t: 'font', font: UP, kids: [txt('mod')] }, txt(' '));
      if (name === 'sqrt') return root(kids);
      if (SWITCH[name]) { const a = arg(); return kids.push({ t: 'font', font: SWITCH[name], kids: a || [] }); }
      if (name in ACCENT || OVER[name] || FONT[name] || ALPHA[name] || /^(frac|dfrac|tfrac|cfrac|overset|stackrel|underset|pmod)$/.test(name)) {
        const a = arg();
        if (!a) return add(kids, '\\' + name);       // no argument: as typed
        if (name in ACCENT) return kids.push({ t: 'group', mark: ACCENT[name], kids: marked(a, ACCENT[name], LINE[name]) });
        if (OVER[name]) return kids.push({ t: 'over', s: OVER[name][0], m: OVER[name][1], kids: a });
        if (FONT[name]) return kids.push({ t: 'font', font: FONT[name], kids: a });
        if (ALPHA[name]) return kids.push({ t: 'group', kids: eachText(a, s => alphabet(s, ALPHA[name])) });
        if (name === 'pmod') return kids.push(txt(' ('), { t: 'font', font: UP, kids: [txt('mod')] }, txt(' '), { t: 'group', kids: a }, txt(')'));
        const b = arg() || [];
        if (name === 'overset' || name === 'stackrel') return kids.push({ t: 'group', kids: [{ t: 'group', kids: b }, { t: 'sup', kids: a }] });
        if (name === 'underset') return kids.push({ t: 'group', kids: [{ t: 'group', kids: b }, { t: 'sub', kids: a }] });
        return kids.push({ t: 'group', frac: true, kids: [{ t: 'group', kids: wrapped(a) }, txt('/'), { t: 'group', kids: wrapped(b) }] });
      }
      // unknown: as typed, with the braces of the groups right after it
      add(kids, '\\' + name);
      while (src[i] === '{') {
        i++;
        kids.push(txt('{'), { t: 'group', kids: list(true) });
        if (closed) add(kids, '}');
      }
    }
    function accent(kids, c) {
      const a = arg();
      if (!a) return add(kids, '\\' + c);
      kids.push({ t: 'group', mark: ACCENT[c], kids: marked(a, ACCENT[c]) });
    }
    // \sqrt[n]{x}: ⁿ√x (∛ ∜ for 3 and 4), the radicand in parentheses when it is more than one character
    function root(kids) {
      let deg = null;
      const j = spacesFrom(i);
      if (src[j] === '[' && lastBracket > j) { i = j + 1; deg = list(false, ']'); }
      const d = deg ? flat(deg, true).trim() : '';
      const g = [];
      if (d === '3' || d === '4') g.push(txt(d === '3' ? '∛' : '∜'));
      else { if (d) g.push({ t: 'sup', kids: deg }); g.push(txt('√')); }
      const a = arg();
      if (a) g.push({ t: 'group', kids: wrapped(a, true) });
      kids.push({ t: 'group', kids: g });
    }
    const top = list(false);
    bracketFractions(top);
    return top;
  }

  // A fraction is drawn in one line, a/b. Right next to a factor (a letter, digit, bracket, root, index or another
  // fraction just before or after it, no space between) it goes in parentheses: \frac{1}{2}LI^2 is (1/2)LI², not
  // 1/2LI², which reads 1/(2LI²), and 2\frac{1}{2} is 2(1/2), not 21/2. A ! or ′ right after it is the whole
  // fraction's ((n/k)!, (a/b)′, not n/k!). A bar | or ‖ that opens right after it or closes right before it is a
  // factor too ((1/2)|v|², |x|(1/2)); the bars of a level pair off in order, so those of a |…| around it are none
  // (= |1/2|). Alone, or between spaces, operators and relations, it stays as it is (= 1/2πf, a + b/c).
  const FACTOR_AFTER = /^(?:[\p{L}\p{N}([{⟨⌈⌊√∛∜∞∂∇∑∏∐∫∬∭∮∯'′″‴]|!(?!=))/u;    // != is not equal, not n!
  const FACTOR_BEFORE = /[\p{L}\p{N})\]}⟩⌉⌋∞!'′″‴]\p{M}*$/u;
  const BAR_AFTER = /^([|‖])/, BAR_BEFORE = /([|‖])\p{M}*$/u, BARS = /[|‖]/g;
  // marks: those of the accents over this level (\overline{…}): parentheses added here get them, as the rest has
  function bracketFractions(kids, marks = '') {
    const seq = [];                                   // what is drawn at this level, in order (a group is no level)
    const at = new Map(), bars = { '|': 0, '‖': 0 };  // each fraction's marks and the bars before it
    const line = (ks, m) => {
      for (const k of ks) {
        if (k.t === 'text') { if (k.s) { seq.push(k); for (const c of k.s.match(BARS) || []) bars[c]++; } }
        else if (k.frac) {
          seq.push(k); at.set(k, { m, n: Object.assign({}, bars) });
          for (const part of k.kids) if (part.kids) bracketFractions(part.kids, m);
        }
        else if (k.t === 'group' || k.t === 'font') line(k.kids, (k.mark || '') + m);    // inner accents' marks first
        else if (k.kids) { seq.push(k); bracketFractions(k.kids); }   // an index, an arrow over: a level of its own
        // a step back (\!) is no neighbour: what comes beyond it is
      }
    };
    line(kids, marks);
    // n: the bars before the fraction. One right before it closes, and one right after it opens, when n is even.
    const factor = (k, n, after) => {
      if (!k) return false;
      if (k.t !== 'text' || (after ? FACTOR_AFTER : FACTOR_BEFORE).test(k.s)) return true;
      const bar = (after ? BAR_AFTER : BAR_BEFORE).exec(k.s);
      return !!bar && n[bar[1]] % 2 === 0;
    };
    seq.forEach((k, j) => {
      const a = at.get(k);
      if (a && (factor(seq[j - 1], a.n, false) || factor(seq[j + 1], a.n, true))) { k.kids.unshift(txt('(' + a.m)); k.kids.push(txt(')' + a.m)); }
    });
  }

  // Plain text of nodes (indices inline, or left out: what a fraction's part is at its own level); m: the marks of the
  // arrows over them, on each character (one pass, however many arrows are nested)
  const flat = (kids, idx, m = '') => kids.map(k => k.t === 'text' ? (m && !k.raw ? k.s.replace(/\P{M}\p{M}*/gu, c => (/\s/.test(c) ? c : c + m)) : k.s)
    : k.t === 'over' ? flat(k.kids, idx, k.m + m)
      : k.kids && (idx || (k.t !== 'sub' && k.t !== 'sup')) ? flat(k.kids, idx, m) : '').join('');

  // ------------------------------------------------------------ layout
  // Size per level: the sheet's 65 % index, then half size (LaTeX's scriptscript), never smaller
  const K = [1, 0.65, 0.5];
  // Baseline shifts in the parent's size, Inkscape's sub (-0.2) and super (+0.4); a subscript under a superscript lower
  const SUB = 0.2, SUB2 = 0.25, SUP = 0.4;
  const ITC = 0.08;                                 // after an italic letter a superscript moves right (italic correction)
  // An arrow over: 60 % size, just above lowercase letters, higher over capitals, digits and ascenders
  const OVER_K = 0.6, OVER_LOW = 0.62, OVER_HIGH = 0.85, LOW = /^[acegmnopqrsuvwxyzıȷαγεικνοπρστυχωϵ\p{M}\s]*$/u;
  // Letters drawn italic: Latin, lowercase Greek (and its var forms), µ. Capital Greek stays upright, as in LaTeX.
  const ITALIC = /[\p{Script=Latin}µ\u03b1-\u03c9\u03d1\u03d5\u03d6\u03f0\u03f1\u03f5]/u;
  const LETTER = /\p{L}/u;
  const isItalic = ch => ITALIC.test(ch) && LETTER.test(ch);
  // Rough advance widths (em, as Arial) to step a stacked index back over the other one
  const SPACEW = dict({ ' ': 0.28, '\u00a0': 0.28, '\u2009': 0.2, '\u205f': 0.22, '\u2005': 0.25, '\u2002': 0.5, '\u2003': 1 });
  function charWidth(ch) {
    if (/\p{M}/u.test(ch)) return 0;
    if (ch in SPACEW) return SPACEW[ch];
    if (/[ijl.,:;'!|]/.test(ch)) return 0.24;
    if (/[*°′]/.test(ch)) return 0.4;
    if (/[ftrI()[\]{}\-/\\`"]/.test(ch)) return 0.33;
    if (/[mw%]/.test(ch)) return 0.8;
    if (/[MW@]/.test(ch)) return 0.9;
    if (/[A-Z]/.test(ch)) return 0.68;
    if (/[a-z0-9]/.test(ch)) return 0.54;
    return 0.6;
  }
  // Pieces added to a list one by one (a long label has more of them than push(...) takes)
  const append = (to, ...lists) => { for (const ps of lists) for (const p of ps) to.push(p); };
  const width = ps => ps.reduce((w, p) => w + (p.dx || 0) + (p.len != null ? p.len : [...p.s].reduce((a, ch) => a + charWidth(ch), 0) * (p.k || 1)), 0);

  // The label as pieces in drawing order: {s, k (size), y (baseline shift), it, bf, ff, dx, len (drawn this wide)},
  // all in the label's em.
  function layout(s, italic) {
    const out = [];
    let tok = '', afterNumber = false, unit = false;  // a word right after a number is its unit (400 V, 100 µH)
    function put(str, c, to) {
      for (const ch of str) {
        if (!c.lvl) {
          if (/\s/.test(ch)) {
            if (tok) afterNumber = /^[-+±−]?[\d.,]+$/.test(tok);
            tok = ''; unit = false;
          } else if (!/\p{M}/u.test(ch)) {
            if (!tok) unit = afterNumber;
            tok += ch;
          }
        }
        const last = to[to.length - 1];
        const it = /\p{M}/u.test(ch) && last && last.s ? last.it      // a mark keeps its letter's style
          : c.font.shape === 'up' ? false : c.font.shape === 'it' ? true : !c.lvl && italic && isItalic(ch) && !unit;
        to.push({ s: ch, k: K[Math.min(c.lvl, 2)], y: c.y, it, bf: !!c.font.bf, ff: c.font.ff || '' });
      }
    }
    function index(node, c, to, stacked, after) {
      const kp = K[Math.min(c.lvl, 2)];
      const y = c.y + (node.t === 'sup' ? SUP : -(stacked ? SUB2 : SUB)) * kp;
      if (node.t === 'sup' && after && after.it) to.push({ s: '', dx: ITC * kp });
      walk(node.kids, Object.assign({}, c, { lvl: c.lvl + 1, y }), to);
    }
    function walk(kids, c, to) {
      for (let j = 0; j < kids.length; j++) {
        const k = kids[j];
        if (k.t === 'text') put(k.s, c, to);
        else if (k.t === 'group') walk(k.kids, c, to);
        else if (k.t === 'font') walk(k.kids, Object.assign({}, c, { font: Object.assign({}, c.font, k.font) }), to);
        else if (k.t === 'kern') to.push({ s: '', dx: k.em * K[Math.min(c.lvl, 2)] });
        else if (k.t === 'over') {                    // the letters, then the arrow back over them, just as wide
          const base = [], kc = K[Math.min(c.lvl, 2)];
          walk(k.kids, c, base);
          const w = width(base);
          const y = c.y + kc * (LOW.test(flat(k.kids, false)) ? OVER_LOW : OVER_HIGH);
          const arrow = { s: k.s, k: kc * OVER_K, y, it: false, bf: false, ff: '' };
          if (w > 0) append(to, base, [{ s: '', dx: -w }, Object.assign(arrow, { len: w })]);
          else to.push(arrow);                        // over nothing: the arrow as it is
        }
        else if (k.t === 'sub' || k.t === 'sup') {
          const nx = kids[j + 1], after = to[to.length - 1];
          if (!nx || (nx.t !== 'sub' && nx.t !== 'sup') || nx.t === k.t) { index(k, c, to, false, after); continue; }
          // both on one base: the narrower first, then the wider stepped back to the same x (what follows goes after it)
          const A = [], B = [];
          index(k, c, A, true, after); index(nx, c, B, true, after);
          const wa = width(A), wb = width(B);
          const [p, q, w] = wa < wb || (wa === wb && k.t === 'sub') ? [A, B, wa] : [B, A, wb];
          append(to, p, [{ s: '', dx: -w }], q);
          j++;
        }
      }
    }
    walk(parse(s), { lvl: 0, y: 0, font: {} }, out);
    return out;
  }

  // SVG tspans in Inkscape's form (font-style on the variable, font-size and baseline-shift on the index), side by
  // side, never nested: each index has its own size and its shift from the line as lengths, which Edge, Inkscape and
  // the exports draw alike (the keywords sub and super, and nested shifts, are not drawn alike).
  function tspans(s, opt) {
    const o = Object.assign({ italic: false, size: SE.STYLE.font }, opt || {});
    let out = '', cur = null, dx = 0;
    const flush = () => {
      if (!cur) return;
      const st = [];
      if (cur.it) st.push('font-style:italic');
      if (cur.bf) st.push('font-weight:bold');
      if (cur.ff) st.push('font-family:' + cur.ff);
      if (cur.k !== 1) st.push(`font-size:${SE.f(o.size * cur.k)}px`);
      if (cur.y) st.push(`baseline-shift:${SE.f(o.size * cur.y)}px`);
      let a = cur.dx ? ` dx="${SE.f(o.size * cur.dx)}"` : '';
      if (cur.len != null) a += ` textLength="${SE.f(o.size * cur.len)}" lengthAdjust="spacingAndGlyphs"`;
      out += st.length || a ? `<tspan${a}${st.length ? ` style="${st.join(';')}"` : ''}>${SE.esc(cur.s)}</tspan>` : SE.esc(cur.s);
      cur = null;
    };
    for (const p of layout(s, o.italic)) {
      if (!p.s) { dx += p.dx || 0; continue; }
      const same = cur && !dx && cur.len == null && p.len == null && cur.k === p.k && cur.y === p.y && cur.it === p.it &&
        cur.bf === p.bf && cur.ff === p.ff;
      if (same) { cur.s += p.s; continue; }
      flush();
      cur = Object.assign({}, p, { dx });
      dx = 0;
    }
    flush();
    return out;
  }
  // Plain text (for search, titles): symbols as Unicode, indices inline
  const plain = s => flat(parse(s), true);

  // A label is drawn whatever it holds: should anything go wrong, it is drawn as plain text (escaped in an SVG), so a
  // drawing still opens and redraws
  const safe = (fn, asText) => (s, o) => { try { return fn(s, o); } catch (e) { return asText(clean(s)); } };
  SE.text = {
    parse: safe(parse, s => (s ? [txt(s)] : [])),
    layout: safe(layout, s => (s ? [{ s, k: 1, y: 0, it: false, bf: false, ff: '' }] : [])),
    tspans: safe(tspans, s => SE.esc(s)),
    plain: safe(plain, s => s),
    GREEK, SYMBOLS, NOT_XML, clean,
  };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
