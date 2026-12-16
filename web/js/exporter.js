// Export: SVG (mm units, plain shapes, the drawing's data inside so the editor opens it again) and PNG.
(function (SE) {
  'use strict';
  const E = SE.ed, M = SE.model, f = SE.f, esc = SE.esc;
  const $ = id => document.getElementById(id);
  const X = SE.exporter = {};
  const NS = 'http://www.w3.org/2000/svg';

  // Measure what a drawing (or part of it) covers, text included, in mm.
  function measure(doc, only) {
    const host = document.createElementNS(NS, 'svg');
    host.setAttribute('style', 'position:absolute;left:-10000px;top:0;width:10px;height:10px;visibility:hidden');
    // laid out 64 times larger: Edge snaps a text's box to whole pixels, which here (1 px per mm) would be whole mm
    const Z = 64;
    host.innerHTML = `<g transform="scale(${Z})">${SE.render.items(doc, 'export', only)}</g>`;
    document.body.appendChild(host);
    let b = null;
    try {
      const r = host.getBBox();
      if (r.width || r.height) b = [r.x / Z, r.y / Z, (r.x + r.width) / Z, (r.y + r.height) / Z];
    } finally { host.remove(); }
    // getBBox leaves the strokes out: half the widest line goes all round, so the outermost lines are not cut
    if (b) { const k = widest(doc, only) / 2; b = [b[0] - k, b[1] - k, b[2] + k, b[3] + k]; }
    return b;
  }
  // An item's own line width (mm): it.w of wires and arrows, it.sw of boxes, parts and drawings. A box's or a
  // picture's it.w is its width in grid steps, and text and pictures draw no line.
  const lineOf = it => +((it.t === 'wire' || it.t === 'arrow') ? it.w : (it.t === 'box' || it.t === 'part' || it.t === 'shape') ? it.sw : 0) || 0;
  function widest(doc, only) {
    let w = Math.max(doc.lineWidth || SE.STYLE.stroke, doc.symbolLineWidth || SE.STYLE.stroke);
    for (const it of doc.items) if (!only || only.has(it.id)) w = Math.max(w, lineOf(it));
    return w;
  }
  X.measure = measure;

  // Data a drawing keeps in its SVG: the editor reads it back (escaped text in <metadata>).
  const DATA_ID = 'schematic-editor-data';
  X.extract = svgText => {
    const m = svgText.match(new RegExp(`<metadata[^>]*id="${DATA_ID}"[^>]*>([\\s\\S]*?)</metadata>`));
    if (!m) return null;
    const t = document.createElement('textarea');
    t.innerHTML = m[1];
    return JSON.parse(t.value);
  };

  // The area to export in mm [x, y, w, h].
  function area(doc, o) {
    if (o.scope === 'selection' && o.only && o.only.size) {
      const b = measure(doc, o.only);
      if (b) return [b[0] - o.margin, b[1] - o.margin, b[2] - b[0] + 2 * o.margin, b[3] - b[1] + 2 * o.margin];
    }
    const b = measure(doc);
    if (o.scope === 'drawing' && b) return [b[0] - o.margin, b[1] - o.margin, b[2] - b[0] + 2 * o.margin, b[3] - b[1] + 2 * o.margin];
    return M.pageRect(doc, b);
  }
  function bgColor(doc, o) {
    if (o.background === 'transparent') return null;
    if (o.background === 'page') return doc.background === 'none' ? null : SE.schemes.color(doc, doc.background, '#ffffff');
    if (o.background === 'white') return '#ffffff';
    return o.background;            // a colour
  }

  // o: { scope: page | drawing | selection, margin (mm), background: page | transparent | white | #rrggbb, embed, only }
  X.svg = (doc, o) => {
    o = Object.assign({ scope: 'page', margin: 2, background: 'page', embed: true }, o || {});
    const [x, y, w, h] = area(doc, o);
    const bg = bgColor(doc, o);
    let s = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n` +
      `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${f(w)}mm" height="${f(h)}mm" viewBox="${f(x)} ${f(y)} ${f(w)} ${f(h)}">\n`;
    if (doc.title) s += `<title>${esc(doc.title)}</title>\n`;
    s += `<desc>Drawn with Schematic Editor ${esc(window.SE_VERSION || '')}; symbols: upb-lea/Inkscape_electric_Symbols (CC0 1.0).</desc>\n`;
    if (o.embed) {
      const data = E.docForSaveOf(doc);
      s += `<metadata id="${DATA_ID}">${esc(JSON.stringify(data))}</metadata>\n`;
    }
    if (bg) s += `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" style="fill:${bg};stroke:none"/>\n`;
    s += `<g id="schematic">${SE.render.items(doc, 'export', o.scope === 'selection' && o.only && o.only.size ? o.only : null)}</g>\n</svg>\n`;
    return { svg: s, w, h };
  };

  // PNG: dpi (pixels per inch at the drawing's real size).
  X.png = (doc, o) => new Promise((resolve, reject) => {
    const { svg, w, h } = X.svg(doc, Object.assign({}, o, { embed: false }));
    const W = Math.max(1, Math.round(w / 25.4 * o.dpi)), H = Math.max(1, Math.round(h / 25.4 * o.dpi));
    if (W * H > 16384 * 16384 || W > 32767 || H > 32767) { reject(new Error(`${W} × ${H} pixels is too large; lower the resolution`)); return; }
    const sized = svg.replace(/width="[^"]+mm" height="[^"]+mm"/, `width="${W}" height="${H}"`);
    const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, W, H);
        URL.revokeObjectURL(url);
        c.toBlob(b => b ? withDpi(b, o.dpi).then(blob => resolve({ blob, W, H }), reject) : reject(new Error('the picture could not be made (too large?)')), 'image/png');
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('the drawing could not be drawn as a picture')); };
    img.src = url;
  });

  // Write the resolution into the PNG (pHYs), so Word and PowerPoint place it at its real size.
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = bytes => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function withDpi(blob, dpi) {
    return blob.arrayBuffer().then(buf => {
      const a = new Uint8Array(buf);
      const ppm = Math.round(dpi / 0.0254);
      const chunk = new Uint8Array(21);
      const dv = new DataView(chunk.buffer);
      dv.setUint32(0, 9);
      chunk.set([0x70, 0x48, 0x59, 0x73], 4);           // pHYs
      dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
      dv.setUint32(17, crc(chunk.subarray(4, 17)));
      const at = 8 + 25;                                // after the signature and IHDR
      const out = new Uint8Array(a.length + 21);
      out.set(a.subarray(0, at)); out.set(chunk, at); out.set(a.subarray(at), at + 21);
      return new Blob([out], { type: 'image/png' });
    });
  }
  X.withDpi = withDpi;

  // ------------------------------------------------------------ saving files
  // Save with the Windows save dialog where the browser has it, else as a download.
  X.saveFile = async (blob, name, types, handle) => {
    if (handle) {
      const w = await handle.createWritable();
      await w.write(blob); await w.close();
      return handle;
    }
    if (window.showSaveFilePicker) {
      try {
        const h = await window.showSaveFilePicker({ suggestedName: name, types, id: 'schematic' });
        const w = await h.createWritable();
        await w.write(blob); await w.close();
        return h;
      } catch (e) {
        if (e.name === 'AbortError') return null;
        if (e.name !== 'SecurityError' && e.name !== 'TypeError') throw e;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return 'download';
  };
  const baseName = () => (E.fileName || E.doc.title || 'schematic').replace(/\.(schematic\.json|json|svg)$/i, '').replace(/[\\/:*?"<>|]+/g, '_') || 'schematic';
  X.baseName = baseName;

  // ------------------------------------------------------------ the dialog
  // bg: the choice (page, transparent, white, custom); background: what it gives (a colour for custom)
  let last = { format: 'svg', scope: 'page', bg: 'page', background: 'page', custom: '#ffffff', margin: 2, dpi: 300, embed: true };
  try {
    const kept = JSON.parse(localStorage.getItem('se:export') || '{}');
    Object.assign(last, kept);
    // kept by 0.1.0, which had no bg: its background is the choice itself (page, transparent, white) or a colour
    if (!kept.bg && kept.background) {
      if (/^#/.test(kept.background)) { last.bg = 'custom'; last.custom = kept.background; } else last.bg = kept.background;
    }
  } catch (e) { /* defaults */ }
  if (!['page', 'transparent', 'white', 'custom'].includes(last.bg)) last.bg = 'page';
  X.dialog = () => {
    const hasSel = E.sel.size > 0;
    if (!hasSel && last.scope === 'selection') last.scope = 'page';
    const r = (n, v, cur, label) => `<label class="chk"><input type="radio" name="${n}" value="${v}"${cur === v ? ' checked' : ''}> ${label}</label>`;
    const html = `<h2>Export</h2>
      <div class="row"><label>Format</label>${r('format', 'svg', last.format, 'SVG (vector, mm)')} ${r('format', 'png', last.format, 'PNG')}</div>
      <div class="row"><label>What</label>${r('scope', 'page', last.scope, 'The page')} ${r('scope', 'drawing', last.scope, 'The drawing only')} ${hasSel ? r('scope', 'selection', last.scope, 'The selection') : ''}</div>
      <div class="row" id="xMarginRow"><label>Margin (mm)</label><input type="number" id="xMargin" value="${last.margin}" step="0.5" min="0"></div>
      <div class="row"><label>Background</label>${r('bg', 'page', last.bg, 'Page colour')} ${r('bg', 'transparent', last.bg, 'Transparent')} ${r('bg', 'white', last.bg, 'White')} ${r('bg', 'custom', last.bg, 'Colour')} <input type="color" id="xCustom" value="${last.custom}"></div>
      <div class="row" id="xDpiRow"><label>Resolution</label><select id="xDpi">${[96, 150, 300, 600, 1200].map(d => `<option value="${d}"${+last.dpi === d ? ' selected' : ''}>${d} dpi${d === 96 ? ' (screen)' : d === 300 ? ' (print)' : d === 600 ? ' (sharp print)' : ''}</option>`).join('')}<option value="custom"${[96, 150, 300, 600, 1200].includes(+last.dpi) ? '' : ' selected'}>Other</option></select> <input type="number" id="xDpiN" value="${last.dpi}" min="10" max="4800" step="10" style="width:80px"></div>
      <label class="chk" id="xEmbedRow"><input type="checkbox" id="xEmbed"${last.embed ? ' checked' : ''}> Keep the drawing in the SVG, so this editor can open and change it again</label>
      <p class="hint" id="xInfo"></p>
      <div class="foot"><button value="" type="submit">Cancel</button><button type="button" id="xCopy">Copy</button><button type="button" id="xSave" class="primary">Save …</button></div>`;
    SE.ui.dialog(html, (form, dlg) => {
      const read = () => {
        const v = n => (form.querySelector(`input[name="${n}"]:checked`) || {}).value;
        last.format = v('format'); last.scope = v('scope') || 'page';
        last.bg = v('bg') || 'page';
        last.custom = $('xCustom').value;
        last.background = last.bg === 'custom' ? last.custom : last.bg;
        last.margin = Math.max(0, +$('xMargin').value || 0);
        const ds = $('xDpi').value;
        if (ds !== 'custom') $('xDpiN').value = ds;
        last.dpi = Math.min(4800, Math.max(10, +$('xDpiN').value || 300));
        last.embed = $('xEmbed').checked;
        try { localStorage.setItem('se:export', JSON.stringify(last)); } catch (e) { /* ok */ }
        const png = last.format === 'png';
        $('xDpiRow').hidden = !png; $('xEmbedRow').hidden = png;
        $('xMarginRow').hidden = last.scope === 'page';
        const o = opts();
        const [, , w, h] = area(E.doc, o);
        $('xInfo').textContent = `${w.toFixed(1)} × ${h.toFixed(1)} mm` + (png ? ` → ${Math.round(w / 25.4 * last.dpi)} × ${Math.round(h / 25.4 * last.dpi)} pixels` : '');
      };
      const opts = () => ({ scope: last.scope, margin: last.margin, background: last.background, embed: last.embed, dpi: last.dpi, only: new Set(E.sel) });
      // picking a colour chooses it (this runs before the form's own listeners below)
      $('xCustom').addEventListener('input', () => { form.querySelector('input[name="bg"][value="custom"]').checked = true; });
      form.addEventListener('input', read); form.addEventListener('change', read);
      $('xDpiN').addEventListener('input', () => { $('xDpi').value = 'custom'; });
      read();
      const run = async copy => {
        read();
        try {
          const o = opts();
          if (last.format === 'svg') {
            const { svg } = X.svg(E.doc, o);
            if (copy) { await navigator.clipboard.writeText(svg); SE.ui.toast('SVG copied: paste it into Inkscape, PowerPoint or a text editor.'); dlg.close(); return; }
            const h = await X.saveFile(new Blob([svg], { type: 'image/svg+xml' }), baseName() + '.svg', [{ description: 'SVG picture', accept: { 'image/svg+xml': ['.svg'] } }]);
            if (h) { SE.ui.toast('Exported ' + (h.name || baseName() + '.svg')); dlg.close(); }
          } else {
            const { blob: b, W, H } = await X.png(E.doc, o);
            if (copy) {
              await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
              SE.ui.toast(`PNG copied (${W} × ${H}).`); dlg.close(); return;
            }
            const h = await X.saveFile(b, baseName() + '.png', [{ description: 'PNG picture', accept: { 'image/png': ['.png'] } }]);
            if (h) { SE.ui.toast(`Exported ${h.name || baseName() + '.png'} (${W} × ${H}).`); dlg.close(); }
          }
        } catch (e) { SE.ui.toast('Export failed: ' + e.message, 6000); }
      };
      $('xSave').addEventListener('click', () => run(false));
      $('xCopy').addEventListener('click', () => run(true));
    });
  };
})(window.SE = window.SE || {});
