/* Rajzolás: elrendezésből SVG szöveg. Ugyanez készül a képernyőre és a letöltött képbe is. */
(function () {
  'use strict';
  const FA = (globalThis.FA = globalThis.FA || {});
  const { SKEW, WAVE, CAP, INSET } = FA.shapeDims;
  const INK = '#17262B', WIRE = '#4A5C63';
  const SANS = "'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif";

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // ---- Színek -------------------------------------------------------------

  function rgb(hex) {
    let h = hex.slice(1);
    if (h.length === 3) h = [...h].map((c) => c + c).join('');
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  const luma = (hex) => { const [r, g, b] = rgb(hex).map((v) => (v / 255) ** 2.2); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const darken = (hex, k) => '#' + rgb(hex).map((v) => Math.round(v * k).toString(16).padStart(2, '0')).join('');
  const fillOf = (c) => (FA.COLORS[c] ? FA.COLORS[c].fill : c);
  const strokeOf = (c) => (FA.COLORS[c] ? FA.COLORS[c].stroke : darken(c, 0.62));
  const lineColor = (c) => (c === 'fehér' ? '#FFFFFF' : FA.COLORS[c] ? FA.COLORS[c].stroke : c);

  function nodeColors(node) {
    const p = node.props;
    const base = p['szín'] || FA.TYPES[node.type].szin;
    const fill = fillOf(base);
    return {
      fill,
      stroke: p['keret'] ? lineColor(p['keret']) : strokeOf(base),
      text: p['betűszín'] ? lineColor(p['betűszín']) : luma(fill) < 0.22 ? '#FFFFFF' : INK,
    };
  }

  // ---- Alakzatok ----------------------------------------------------------

  // Az (x, y) középpontú alakzat körvonala; a második érték a kitöltetlen belső vonalak.
  function shape(type, x, y, w, h) {
    const l = x - w / 2, r = x + w / 2, t = y - h / 2, b = y + h / 2;
    const round = (rad) => `M${l + rad},${t}H${r - rad}A${rad},${rad} 0 0 1 ${r},${t + rad}V${b - rad}A${rad},${rad} 0 0 1 ${r - rad},${b}H${l + rad}A${rad},${rad} 0 0 1 ${l},${b - rad}V${t + rad}A${rad},${rad} 0 0 1 ${l + rad},${t}Z`;
    const k = Math.min(1, w / 90); // a kis ikonokhoz arányosan kisebb részletek
    const sk = SKEW * k, wv = WAVE * Math.min(1, h / 40), cp = CAP * Math.min(1, h / 40), ins = INSET * k;
    switch (type) {
      case 'kezdet': case 'vég': return [round(Math.min(h / 2, 26))];
      case 'döntés': return [`M${x},${t}L${r},${y}L${x},${b}L${l},${y}Z`];
      case 'adat': return [`M${l + sk},${t}H${r}L${r - sk},${b}H${l}Z`];
      case 'kézi': return [`M${l},${t}H${r}L${r - ins},${b}H${l + ins}Z`];
      case 'dokumentum': return [`M${l},${t}H${r}V${b - wv}C${r - w / 5},${b - wv * 2.6} ${x + w / 9},${b - wv * 2} ${x},${b - wv}S${l + w / 5},${b + wv * 0.6} ${l},${b - wv}Z`];
      case 'adatbázis': return [
        `M${l},${t + cp}A${w / 2},${cp} 0 0 1 ${r},${t + cp}V${b - cp}A${w / 2},${cp} 0 0 1 ${l},${b - cp}Z`,
        `M${l},${t + cp}A${w / 2},${cp} 0 0 0 ${r},${t + cp}`];
      case 'alfolyamat': return [round(3), `M${l + 10 * k},${t}V${b}M${r - 10 * k},${t}V${b}`];
      case 'kör': return [`M${l},${y}A${w / 2},${h / 2} 0 1 1 ${r},${y}A${w / 2},${h / 2} 0 1 1 ${l},${y}Z`];
      case 'megjegyzés': return [`M${l},${t}H${r - 12 * k}L${r},${t + 12 * k}V${b}H${l}Z`, `M${r - 12 * k},${t}V${t + 12 * k}H${r}`];
      default: return [round(Math.min(5, h / 6))];
    }
  }

  const textLines = (lines, x, y, lh, attrs) =>
    `<text text-anchor="middle" ${attrs}>` + lines.map((s, i) =>
      `<tspan x="${x}" y="${(y + (i - (lines.length - 1) / 2) * lh).toFixed(1)}" dy="0.35em">${esc(s) || ' '}</tspan>`).join('') + '</text>';

  function wirePath(pts, radius = 9) {
    let d = `M${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], p = pts[i], b = pts[i + 1];
      const la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
      const r = Math.min(radius, la / 2, lb / 2);
      if (r < 1) { d += `L${p.x},${p.y}`; continue; }
      d += `L${p.x + ((a.x - p.x) / la) * r},${p.y + ((a.y - p.y) / la) * r}Q${p.x},${p.y} ${p.x + ((b.x - p.x) / lb) * r},${p.y + ((b.y - p.y) / lb) * r}`;
    }
    const e = pts[pts.length - 1];
    return d + `L${e.x},${e.y}`;
  }

  function head(tip, prev, color, s) {
    const a = Math.atan2(tip.y - prev.y, tip.x - prev.x);
    const at = (dx, dy) => `${(tip.x + dx * Math.cos(a) - dy * Math.sin(a)).toFixed(2)},${(tip.y + dx * Math.sin(a) + dy * Math.cos(a)).toFixed(2)}`;
    return `<path d="M${tip.x},${tip.y}L${at(-10 * s, 5 * s)}L${at(-7.5 * s, 0)}L${at(-10 * s, -5 * s)}Z" fill="${color}"/>`;
  }
  // a vonal kicsit a hegy előtt ér véget, hogy vastagon se lógjon túl rajta
  function pull(tip, prev, by) {
    const d = Math.hypot(tip.x - prev.x, tip.y - prev.y) || 1;
    return { x: tip.x + ((prev.x - tip.x) / d) * Math.min(by, d), y: tip.y + ((prev.y - tip.y) / d) * Math.min(by, d) };
  }

  // ---- Az egész ábra ------------------------------------------------------

  function render(L) {
    const out = [];
    for (const f of L.groups) {
      const c = f.group.props['szín'] || 'szürke';
      out.push(`<g data-group="${f.group.index}"><rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="10" fill="${fillOf(c)}" fill-opacity="0.45" stroke="${strokeOf(c)}" stroke-opacity="0.55" stroke-width="1.25"/>` +
        (f.group.text ? `<text x="${f.x + 14}" y="${f.y + 17}" dy="0.35em" font-size="13" font-weight="600" fill="${luma(fillOf(c)) < 0.22 ? '#FFFFFF' : darken(strokeOf(c), 0.72)}">${esc(f.group.text)}</text>` : '') + '</g>');
    }
    const wires = [], labels = [];
    for (const { edge, pts, label } of L.edges) {
      const p = edge.props, thick = p['vonal'] === 'vastag', c = p['szín'] ? lineColor(p['szín']) : WIRE;
      const s = thick ? 1.35 : 1, w = thick ? 3.2 : 1.6;
      const line = pts.slice(), n = pts.length;
      let heads = '';
      if (edge.arrow !== '--') { heads += head(pts[n - 1], pts[n - 2], c, s); line[n - 1] = pull(pts[n - 1], pts[n - 2], 6 * s); }
      if (edge.arrow === '<->') { heads += head(pts[0], pts[1], c, s); line[0] = pull(pts[0], pts[1], 6 * s); }
      const d = wirePath(line);
      wires.push(`<g data-edge="${esc(edge.key)}"><path d="${d}" fill="none" stroke="transparent" stroke-width="16"/>` +
        `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"${p['vonal'] === 'szaggatott' ? ' stroke-dasharray="6 5"' : ''}/>${heads}</g>`);
      if (label) {
        labels.push(`<g data-edge="${esc(edge.key)}"><rect x="${label.x}" y="${label.y}" width="${label.w}" height="${label.h}" rx="5" fill="#FFFFFF"/>` +
          textLines(label.lines, label.x + label.w / 2, label.y + label.h / 2, label.lh, `font-size="${label.fs}" font-weight="500" fill="${p['szín'] && p['szín'] !== 'fehér' ? darken(c, 0.8) : INK}"`) + '</g>');
      }
    }
    out.push(...wires);
    for (const b of L.nodes.values()) {
      const c = nodeColors(b.node), [body, detail] = shape(b.node.type, b.x, b.y, b.w, b.h);
      const stroke = `stroke="${c.stroke}" stroke-width="1.6" stroke-linejoin="round"`;
      out.push(`<g data-node="${esc(b.node.id)}"><path d="${body}" fill="${c.fill}" ${stroke}/>` +
        (detail ? `<path d="${detail}" fill="none" ${stroke}/>` : '') +
        textLines(b.lines, b.x, b.y + b.dy, b.lh, `font-size="${b.fs}" font-weight="500" fill="${c.text}"`) + '</g>');
    }
    out.push(...labels);
    if (L.title) {
      out.push(`<g data-title="1">` + textLines(L.title.lines, L.title.x, L.title.y + L.title.h / 2, L.title.lh, `font-size="22" font-weight="600" fill="${INK}"`) + '</g>');
    }
    return `<g font-family="${SANS}">${out.join('')}</g>`;
  }

  /** Önálló, bárhol megnyitható SVG fájl a beágyazott betűtípussal. */
  function exportSvg(L, { background = '#FFFFFF' } = {}) {
    const m = 28, b = L.bbox;
    const w = Math.ceil(b.w + m * 2), h = Math.ceil(b.h + m * 2);
    const faces = (FA.fonts || []).filter((f) => f.family === 'IBM Plex Sans' && f.weight >= 500)
      .map((f) => `@font-face{font-family:'${f.family}';font-weight:${f.weight};src:url(data:font/woff2;base64,${f.data}) format('woff2');unicode-range:${f.range}}`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${b.x - m} ${b.y - m} ${w} ${h}">` +
      `<style>${faces}</style>` + (background ? `<rect x="${b.x - m}" y="${b.y - m}" width="${w}" height="${h}" fill="${background}"/>` : '') + render(L) + '</svg>';
    return { svg, w, h };
  }

  Object.assign(FA, { render, exportSvg, shape, nodeColors, fillOf, strokeOf, wirePath, esc });
})();
