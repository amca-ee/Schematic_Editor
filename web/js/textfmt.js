// Labels the way the symbol sheet's examples write them: the variable in italic, its index upright and smaller
// (U_in, i_L, L_1). Markup: _word or _{any text} subscript, ^word or ^{…} superscript, \alpha … Greek letters.
// With italic on, letters outside indices are italic; digits, units and signs stay upright.
(function (SE) {
  'use strict';
  const GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
    iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
    upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    deg: '°', pm: '±', times: '×', cdot: '·', degree: '°', ohm: 'Ω', micro: 'µ', infty: '∞', approx: '≈',
  };
  const greek = s => s.replace(/\\([A-Za-z]+)/g, (m, w) => GREEK[w] || m);

  // Split into runs: {text, level: 0 | 'sub' | 'sup'}.
  function parse(s) {
    s = greek(String(s || ''));
    const runs = [];
    let i = 0, buf = '';
    const push = (text, level) => { if (text) runs.push({ text, level }); };
    while (i < s.length) {
      const c = s[i];
      if ((c === '_' || c === '^') && i + 1 < s.length) {
        push(buf, 0); buf = '';
        const level = c === '_' ? 'sub' : 'sup';
        if (s[i + 1] === '{') {
          const j = s.indexOf('}', i + 2);
          const end = j < 0 ? s.length : j;
          push(s.slice(i + 2, end), level);
          i = end + 1;
        } else {
          // without braces: the whole word (U_in, i_L1, T_{1} alike); one character if no word follows (x^+)
          const m = /^[A-Za-z0-9α-ωΑ-Ωµ']+/.exec(s.slice(i + 1));
          const w = m ? m[0] : s[i + 1];
          push(w, level); i += 1 + w.length;
        }
        continue;
      }
      if (c === '\\' && (s[i + 1] === '_' || s[i + 1] === '^' || s[i + 1] === '\\')) { buf += s[i + 1]; i += 2; continue; }
      buf += c; i++;
    }
    push(buf, 0);
    return runs;
  }

  const LETTER = /[A-Za-zα-ωΑ-Ωµ]/;
  // SVG tspans in Inkscape's own form (font-style on the variable, font-size and baseline-shift on the index).
  function tspans(s, opt) {
    const o = Object.assign({ italic: false, size: SE.STYLE.font }, opt || {});
    const sub = SE.f(o.size * 0.65);
    let out = '';
    // A word right after a number is its unit (400 V, 100 µH): upright, as the sheet's guide asks.
    let tok = '', afterNumber = false, unit = false;
    for (const r of parse(s)) {
      if (r.level) {
        out += `<tspan style="font-size:${sub}px;baseline-shift:${r.level === 'sub' ? 'sub' : 'super'}">${SE.esc(r.text)}</tspan>`;
        continue;
      }
      if (!o.italic) { out += SE.esc(r.text); continue; }
      // Italic letters, upright the rest (so "U_in" and "n*u_2" read as in the examples).
      let cur = '', it = null;
      const flush = () => { if (!cur) return; out += it ? `<tspan style="font-style:italic">${SE.esc(cur)}</tspan>` : SE.esc(cur); cur = ''; };
      for (const ch of r.text) {
        if (/\s/.test(ch)) {
          if (tok) afterNumber = /^[-+±−]?[\d.,]+$/.test(tok);
          tok = ''; unit = false;
        } else {
          if (!tok) unit = afterNumber;
          tok += ch;
        }
        const isIt = LETTER.test(ch) && !unit;
        if (it !== null && isIt !== it) flush();
        it = isIt; cur += ch;
      }
      flush();
    }
    return out;
  }
  // Plain text (for search, titles).
  const plain = s => parse(s).map(r => r.text).join('');

  SE.text = { parse, tspans, plain, GREEK };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
