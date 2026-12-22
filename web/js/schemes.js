// Colour schemes, fonts and page sizes.
// A drawing stores colours either as '#rrggbb' or as a role ('@voltage'); a role takes its colour from the drawing's
// scheme, so switching the scheme recolours the drawing consistently.
(function (SE) {
  'use strict';
  const ROLES = [
    ['line', 'Lines'], ['voltage', 'Voltage'], ['current', 'Current 1'], ['current2', 'Current 2'],
    ['current3', 'Current 3'], ['accent', 'Accent'], ['muted', 'Control lines'], ['fill', 'Box fill'], ['paper', 'Paper'],
  ];
  const GNOME = SE.PALETTE.flatMap(([, c]) => c);
  const SCHEMES = {
    sheet: {
      name: 'Symbol sheet',
      note: 'The colours of the upb-lea symbol sheet and its examples (the GNOME palette).',
      roles: { line: '#000000', voltage: '#2ec27e', current: '#c01c28', current2: '#e66100', current3: '#1c71d8',
        accent: '#813d9c', muted: '#c0bfbc', fill: '#c0bfbc', paper: '#ffffff' },
      palette: GNOME,
    },
    amca: {
      name: 'Amca',
      note: 'The Amca brand palette (brand guide 2025): neutrals, pop colours, secondary palette.',
      roles: { line: '#232323', voltage: '#327C95', current: '#FF6456', current2: '#3263CD', current3: '#8678AF',
        accent: '#3263CD', muted: '#9B9994', fill: '#DDD8D1', paper: '#FAF5EF' },
      palette: ['#FAF5EF', '#232323', '#DDD8D1', '#9B9994', '#FF6456', '#3263CD', '#327C95',
        '#94CBD7', '#EAC5D6', '#91BCDF', '#F4AF9F', '#8678AF', '#AF789A', '#ffffff', '#000000'],
      names: { '#FAF5EF': 'Cloud White', '#232323': 'Midnight Moon', '#DDD8D1': 'Soft Haze', '#9B9994': 'Slate Grey',
        '#FF6456': 'Dusk Red', '#3263CD': 'Royal Blue', '#327C95': 'Aero Teal', '#94CBD7': 'Mid-Century Mint',
        '#EAC5D6': 'Ambient Blush', '#91BCDF': 'Early Blue', '#F4AF9F': 'Morning Peach', '#8678AF': 'Evening Violet',
        '#AF789A': 'Twilight Mauve' },
    },
    parula: {
      name: 'Parula',
      note: 'Nine samples of MATLAB\'s parula colour map, dark blue to yellow (approximate). Its yellow end is faint on white.',
      roles: { line: '#000000', voltage: '#2EB7A4', current: '#352A87', current2: '#1481D6', current3: '#D1BB59',
        accent: '#0F5CDD', muted: '#A0A0A0', fill: '#D9D9D9', paper: '#ffffff' },
      palette: ['#352A87', '#0F5CDD', '#1481D6', '#06A4CA', '#2EB7A4', '#87BF77', '#D1BB59', '#FEC832', '#F9FB0E', '#000000', '#ffffff'],
    },
    custom: {
      name: 'Custom',
      note: 'Your own colours for every role.',
      roles: null,      // the drawing's own (doc.customScheme), starting from the symbol sheet's
      palette: GNOME,
    },
  };
  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  function scheme(doc) {
    const id = (doc && doc.scheme) || 'sheet';
    const s = own(SCHEMES, id) ? SCHEMES[id] : SCHEMES.sheet;
    if (id === 'custom') {
      return Object.assign({}, s, {
        roles: Object.assign({}, SCHEMES.sheet.roles, (doc.customScheme && doc.customScheme.roles) || {}),
        palette: (doc.customScheme && doc.customScheme.palette && doc.customScheme.palette.length) ? doc.customScheme.palette : s.palette,
      });
    }
    return s;
  }
  // The colours a drawing may hold: #rgb to #rrggbbaa, a role (@voltage), none, a CSS colour name, rgb() or hsl() of
  // numbers. Nothing else is kept from a file, and nothing else is drawn: a colour goes into a style attribute as it
  // is, and a quote in one would end the attribute (a drawing file could run script so).
  const NAMED = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet ' +
    'brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
    'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred ' +
    'darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue ' +
    'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray ' +
    'green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen ' +
    'lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink ' +
    'lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen ' +
    'linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy ' +
    'oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip ' +
    'peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
    'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal ' +
    'thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor none').split(' '));
  const NUMS = '\\s*[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:deg|%)?';
  const COLOR = new RegExp(`^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|@[a-z][a-z0-9]*|(?:rgb|hsl)a?\\(${NUMS}(?:\\s*[,/]?${NUMS}){2,3}\\s*\\))$`, 'i');
  const safeColor = c => typeof c === 'string' && c.length < 64 && (COLOR.test(c) || NAMED.has(c.toLowerCase()));
  // '@voltage' → its colour in the drawing's scheme; '#…' as it is; empty → the default given. A colour that is none
  // of the above (from a file) is drawn black.
  function color(doc, c, dflt) {
    if (!c) c = dflt;
    if (!c) return null;
    if (!safeColor(c)) return '#000000';
    if (c[0] === '@') {
      const roles = scheme(doc).roles, v = own(roles, c.slice(1)) ? roles[c.slice(1)] : null;
      return safeColor(v) && v[0] !== '@' ? v : '#000000';
    }
    return c;
  }

  // Fonts: what the symbol sheet uses, common Windows fonts, LaTeX-like fonts, and Amca's brand fonts when installed.
  // Short labels (the properties' selects are narrow); group: shown as a heading in the list.
  const FONTS = [
    { css: 'sans-serif', label: 'Sans-serif (sheet)' },      // as the symbol sheet
    { css: 'DejaVu Sans', label: 'DejaVu Sans' },
    { css: 'Arial', label: 'Arial' },
    { css: 'Segoe UI', label: 'Segoe UI' },
    { css: 'Calibri', label: 'Calibri' },
    { css: 'Times New Roman', label: 'Times New Roman' },
    { css: 'Latin Modern Roman', label: 'Latin Modern', group: 'LaTeX' },
    { css: 'CMU Serif', label: 'CMU Serif', group: 'LaTeX' },
    { css: 'Cambria', label: 'Cambria' },
    { css: 'Programme', label: 'Programme', group: 'Amca brand', title: 'Amca body text' },
    { css: 'AMCA Reckless Standard M', label: 'AMCA Reckless', group: 'Amca brand', title: 'Amca headlines' },
    { css: 'JetBrains Mono', label: 'JetBrains Mono', group: 'Amca brand', title: 'Amca tertiary font' },
    { css: 'Consolas', label: 'Consolas' },
  ];
  // A font's name as CSS; what could end the quotes or the style it goes in is left out of it.
  const fontName = f => String(f == null ? '' : f).replace(/['"<>;{}\\\x00-\x1f\x7f]/g, '').trim();
  const fontCss = f => /^(serif|sans-serif|monospace)$/.test(f) ? f : `'${fontName(f)}', sans-serif`;
  // Whether a font is installed: its text width differs from the fallbacks'. (Its name as drawn: one typed in quotes
  // is the font without them.)
  let ctx = null;
  function installed(f) {
    if (/^(serif|sans-serif|monospace)$/.test(f)) return true;
    try {
      ctx = ctx || document.createElement('canvas').getContext('2d');
      const t = 'mmmmmmmmmmlliWW@#1Ω';
      return ['monospace', 'serif', 'sans-serif'].some(base => {
        ctx.font = `72px ${base}`; const w0 = ctx.measureText(t).width;
        ctx.font = `72px '${fontName(f)}', ${base}`; return ctx.measureText(t).width !== w0;
      });
    } catch (e) { return true; }
  }

  // Page sizes in mm (portrait). h: null fits the height to the drawing (a column width).
  const PAGES = [
    { id: 'fit', name: 'Fit to drawing', group: '' },
    { id: 'A6', name: 'A6', w: 105, h: 148, group: 'ISO 216' },
    { id: 'A5', name: 'A5', w: 148, h: 210, group: 'ISO 216' },
    { id: 'A4', name: 'A4', w: 210, h: 297, group: 'ISO 216' },
    { id: 'A3', name: 'A3', w: 297, h: 420, group: 'ISO 216' },
    { id: 'A2', name: 'A2', w: 420, h: 594, group: 'ISO 216' },
    { id: 'A1', name: 'A1', w: 594, h: 841, group: 'ISO 216' },
    { id: 'A0', name: 'A0', w: 841, h: 1189, group: 'ISO 216' },
    { id: 'B5', name: 'B5', w: 176, h: 250, group: 'ISO 216' },
    { id: 'B4', name: 'B4', w: 250, h: 353, group: 'ISO 216' },
    { id: 'Letter', name: 'Letter (8.5 × 11 in)', w: 215.9, h: 279.4, group: 'US (ANSI)' },
    { id: 'Legal', name: 'Legal (8.5 × 14 in)', w: 215.9, h: 355.6, group: 'US (ANSI)' },
    { id: 'Tabloid', name: 'Tabloid (11 × 17 in)', title: 'Tabloid / ANSI B, 11 × 17 in', w: 279.4, h: 431.8, group: 'US (ANSI)' },
    { id: 'ANSI-C', name: 'ANSI C (17 × 22 in)', w: 431.8, h: 558.8, group: 'US (ANSI)' },
    { id: 'ANSI-D', name: 'ANSI D (22 × 34 in)', w: 558.8, h: 863.6, group: 'US (ANSI)' },
    { id: 'ANSI-E', name: 'ANSI E (34 × 44 in)', w: 863.6, h: 1117.6, group: 'US (ANSI)' },
    { id: 'col80', name: '80 mm, 2-column', title: 'A figure in one column of a two-column paper, 80 mm wide', w: 80, h: null, group: 'Figure widths' },
    { id: 'col160', name: '160 mm, A4 text', title: 'The text width of an A4 page, 160 mm', w: 160, h: null, group: 'Figure widths' },
    { id: 'ieee1', name: '88.9 mm, IEEE', title: 'IEEE one column, 88.9 mm (3.5 in)', w: 88.9, h: null, group: 'Figure widths' },
    { id: 'ieee2', name: '181.9 mm, IEEE', title: 'IEEE two columns, 181.9 mm (7.16 in)', w: 181.9, h: null, group: 'Figure widths' },
    { id: 'custom', name: 'Custom', group: '' },
  ];

  SE.schemes = { ROLES, SCHEMES, scheme, color, safeColor, FONTS, fontName, fontCss, installed, PAGES };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
