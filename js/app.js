/* A felület. Az igazság forrása mindig a kód: minden kattintás a kódot módosítja,
 * és abból rajzolódik újra az ábra. */
(function () {
  'use strict';
  const FA = globalThis.FA;
  const { esc } = FA;
  const E = FA.edit;
  const $ = (id) => document.getElementById(id);
  const board = $('board'), canvas = $('canvas'), world = $('world'), drawing = $('drawing'), overlay = $('overlay');
  const source = $('source'), paint = $('paint'), inspector = $('inspector');
  const STORE = 'folyamatabra';

  const S = {
    code: '', doc: null, lay: null, cache: {},
    undo: [], redo: [], group: null, groupAt: 0,
    nodes: new Set(), edge: null, frame: null, // kijelölés: elemek / egy nyíl / egy csoport
    hover: null, view: { x: 0, y: 0, k: 1 }, autoFit: true, paint: 'szín',
  };

  // ---- Szövegmérés --------------------------------------------------------

  const pen = document.createElement('canvas').getContext('2d');
  const widths = new Map();
  function measure(text, font) {
    const key = font + '|' + text;
    let w = widths.get(key);
    if (w === undefined) {
      pen.font = `${font} 'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif`;
      w = pen.measureText(text).width;
      if (widths.size > 20000) widths.clear();
      widths.set(key, w);
    }
    return w;
  }

  // ---- Kód → ábra ---------------------------------------------------------

  function setCode(code, opts = {}) {
    if (code === S.code) return;
    const now = Date.now();
    if (!(opts.merge && opts.merge === S.group && now - S.groupAt < 1500)) {
      S.undo.push(S.code);
      if (S.undo.length > 300) S.undo.shift();
    }
    S.group = opts.merge || null;
    S.groupAt = now;
    S.redo.length = 0;
    apply(code, opts);
  }

  function apply(code, { from = null, fit = false } = {}) {
    S.code = code;
    if (from !== 'source') source.value = code;
    S.doc = FA.parse(code);
    const ids = new Set(S.doc.nodes.map((n) => n.id));
    for (const id of S.nodes) if (!ids.has(id)) S.nodes.delete(id);
    if (S.edge && !S.doc.edges.some((e) => e.key === S.edge)) S.edge = null;
    if (S.frame !== null && (!S.doc.groups[S.frame] || S.doc.groups[S.frame].empty)) S.frame = null;
    S.hover = null;
    relayout();
    if (fit) S.autoFit = true;
    if (fit || (from === 'source' && S.autoFit)) fitView();
    paintCode();
    showStatus();
    if (from !== 'inspector') showInspector();
    if (document.activeElement !== $('title')) $('title').value = S.doc.meta.title;
    $('undo').disabled = !S.undo.length;
    $('redo').disabled = !S.redo.length;
    $('tidy').disabled = !S.doc.nodes.some((n) => n.props['hely'] || n.beside);
    $('empty').hidden = S.doc.nodes.length > 0;
    for (const b of document.querySelectorAll('[data-dir]')) b.setAttribute('aria-pressed', b.dataset.dir === S.doc.meta.dir);
    try { localStorage.setItem(STORE, code); } catch (_) { /* privát mód: nem baj */ }
  }

  function step(a, b) {
    if (!a.length) return;
    b.push(S.code);
    S.group = null;
    apply(a.pop());
  }
  const undo = () => step(S.undo, S.redo);
  const redo = () => step(S.redo, S.undo);

  function relayout() {
    S.lay = FA.layout(S.doc, measure, S.cache);
    drawing.innerHTML = FA.render(S.lay);
    drawOverlay();
  }

  // ---- Kódszerkesztő ------------------------------------------------------

  function colorize(line) {
    const m = /^(\s*[\p{L}]+\s*)(:)(.*)$/u.exec(line);
    if (m && FA.metaKey(m[1].trim())) return `<span class="t-meta">${esc(m[1])}</span>${esc(m[2] + m[3])}`;
    let out = '', at = 0, prev = null;
    for (const t of FA.tokenize(line)) {
      let cls = { comment: 't-comment', str: 't-str', arrow: 't-arrow', prop: 't-prop', bad: 't-bad' }[t.t];
      if (t.t === 'id' && ((prev && prev.t === '=') || (!prev && /^(csoport|group)$/.test(FA.norm(t.v))))) cls = 't-type';
      out += esc(line.slice(at, t.at)) + (cls ? `<span class="${cls}">${esc(line.slice(t.at, t.end))}</span>` : esc(line.slice(t.at, t.end)));
      at = t.end;
      prev = t;
    }
    return out + esc(line.slice(at));
  }

  function selectedLines() {
    const lines = new Set();
    for (const n of S.doc.nodes) if (S.nodes.has(n.id)) lines.add(n.line);
    for (const e of S.doc.edges) if (e.key === S.edge) lines.add(e.line);
    if (S.frame !== null) lines.add(S.doc.groups[S.frame].line);
    return lines;
  }

  function paintCode() {
    const level = new Map();
    for (const p of S.doc.problems) if (level.get(p.line) !== 'hiba') level.set(p.line, p.level);
    const sel = selectedLines();
    paint.innerHTML = S.code.split('\n').map((l, i) =>
      `<div class="${level.get(i) || ''}${sel.has(i) ? ' sel' : ''}">${colorize(l)}</div>`).join('');
  }

  function revealLine(i) {
    const row = paint.children[i], box = $('editor');
    if (!row) return;
    const y = row.offsetTop;
    if (y < box.scrollTop + 10 || y > box.scrollTop + box.clientHeight - 50) box.scrollTop = y - box.clientHeight / 2;
  }

  function goToLine(i) {
    document.body.dataset.view = 'kod';
    const rows = S.code.split('\n');
    const start = rows.slice(0, i).join('\n').length + (i ? 1 : 0);
    source.focus({ preventScroll: true });
    source.setSelectionRange(start, start + rows[i].length);
    revealLine(i);
  }

  source.addEventListener('input', () => setCode(source.value, { from: 'source', merge: 'typing' }));
  source.addEventListener('paste', (ev) => {
    const text = ev.clipboardData && ev.clipboardData.getData('text/plain');
    if (!text || !text.includes('```')) return;
    ev.preventDefault(); // AI-válaszból csak a kód kell
    source.setRangeText(FA.extractCode(text), source.selectionStart, source.selectionEnd, 'end');
    setCode(source.value, { from: 'source' });
  });
  source.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.ctrlKey && !ev.metaKey && !ev.isComposing) {
      const before = source.value.slice(0, source.selectionStart).split('\n').pop();
      const pad = /^\s*/.exec(before)[0] + (/\{\s*$/.test(before) ? '  ' : '');
      if (!pad) return;
      ev.preventDefault();
      source.setRangeText('\n' + pad, source.selectionStart, source.selectionEnd, 'end');
      setCode(source.value, { from: 'source', merge: 'typing' });
    }
  });
  // a kurzor sorához tartozó elem kijelölése az ábrán
  const followCaret = () => {
    const line = source.value.slice(0, source.selectionStart).split('\n').length - 1;
    const node = S.doc.nodes.find((n) => n.line === line && !n.implicit);
    const edge = S.doc.edges.find((e) => e.line === line);
    const frame = S.doc.groups.find((g) => g.line === line && !g.empty);
    select({ nodes: node ? [node.id] : [], edge: !node && edge ? edge.key : null, frame: !node && !edge && frame ? frame.index : null }, true);
  };
  source.addEventListener('click', followCaret);
  source.addEventListener('keyup', (ev) => { if (/^(Arrow|Page|Home|End)/.test(ev.key)) followCaret(); });

  function showStatus() {
    const { problems, nodes, edges } = S.doc;
    if (!problems.length) {
      $('status').innerHTML = `<p>Rendben: ${nodes.length} elem, ${edges.length} nyíl.</p>`;
      return;
    }
    const bad = problems.filter((p) => p.level === 'hiba').length;
    const sorted = [...problems].sort((a, b) => (a.level === 'hiba' ? 0 : 1) - (b.level === 'hiba' ? 0 : 1) || a.line - b.line);
    $('status').innerHTML = `<div class="head"><span>${bad ? `${bad} hiba a kódban` : `${problems.length} figyelmeztetés`}</span>${bad ? '<button data-fix>Javíttatás AI-val</button>' : ''}</div><ul>` +
      sorted.slice(0, 40).map((p) => `<li class="${p.level}"><button data-line="${p.line}"><b>${p.line + 1}. sor:</b> ${esc(p.msg)}</button></li>`).join('') + '</ul>';
  }
  $('status').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.line) goToLine(+b.dataset.line);
    else openAi('edit', 'Javítsd ki a kódban lévő hibákat, az ábra tartalma ne változzon.');
  });

  // ---- Nézet: nagyítás, mozgatás ------------------------------------------

  function setView(x, y, k) {
    Object.assign(S.view, { x, y, k });
    world.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
    let cell = 22 * k;
    while (cell < 14) cell *= 2;
    board.style.backgroundSize = `${cell}px ${cell}px`;
    board.style.backgroundPosition = `${x}px ${y}px`;
    $('zoomFit').textContent = Math.round(k * 100) + '%';
    drawOverlay();
  }

  const PANEL = 296;
  const narrow = () => matchMedia('(max-width: 760px)').matches;

  function fitView() {
    const W = board.clientWidth, H = board.clientHeight, b = S.lay.bbox;
    if (!W || !b.w) return setView(W / 2 || 0, H / 2 || 0, 1);
    const pad = narrow() ? { l: 20, r: 20, t: 96, b: 70 } : { l: 142, r: 40, t: 30, b: 66 };
    const k = Math.min(1.15, Math.max(0.1, Math.min((W - pad.l - pad.r) / b.w, (H - pad.t - pad.b) / b.h)));
    let left = pad.l + (W - pad.l - pad.r - b.w * k) / 2;
    // ha elfér, a tulajdonságpanel helye maradjon szabadon
    if (!narrow()) left = Math.max(pad.l, Math.min(left, W - PANEL - b.w * k));
    setView(left - b.x * k, pad.t + (H - pad.t - pad.b - b.h * k) / 2 - b.y * k, k);
  }

  function zoomAt(factor, sx = board.clientWidth / 2, sy = board.clientHeight / 2) {
    const { x, y, k } = S.view, nk = Math.min(4, Math.max(0.1, k * factor));
    S.autoFit = false;
    setView(sx - ((sx - x) * nk) / k, sy - ((sy - y) * nk) / k, nk);
  }

  // Ha az új vagy kijelölt elem kilóg a képből, odagörgetünk.
  function reveal(id) {
    const n = S.lay.nodes.get(id);
    if (!n) return;
    const { x, y, k } = S.view, W = board.clientWidth, H = board.clientHeight;
    const l = (n.x - n.w / 2) * k + x, r = (n.x + n.w / 2) * k + x, t = (n.y - n.h / 2) * k + y, b = (n.y + n.h / 2) * k + y;
    let dx = 0, dy = 0;
    const left = narrow() ? 10 : 130, top = narrow() ? 90 : 20;
    const open = !inspector.hidden, right = open && !narrow() ? W - PANEL - 20 : W - 20;
    const bottom = open && narrow() ? inspector.offsetTop - 14 : H - 70;
    if (l < left) dx = left + 20 - l; else if (r > right) dx = right - 20 - r;
    if (t < top) dy = top + 10 - t; else if (b > bottom) dy = bottom - 10 - b;
    if (dx || dy) setView(x + dx, y + dy, k);
  }

  const toWorld = (ev) => {
    const r = board.getBoundingClientRect();
    return { x: (ev.clientX - r.left - S.view.x) / S.view.k, y: (ev.clientY - r.top - S.view.y) / S.view.k };
  };

  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = board.getBoundingClientRect();
    const unit = ev.deltaMode === 1 ? 18 : 1;
    if (ev.ctrlKey || ev.metaKey) return zoomAt(Math.exp(-Math.max(-60, Math.min(60, ev.deltaY * unit)) * 0.008), ev.clientX - r.left, ev.clientY - r.top);
    S.autoFit = false;
    const dx = ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX, dy = ev.shiftKey && !ev.deltaX ? 0 : ev.deltaY;
    setView(S.view.x - dx * unit, S.view.y - dy * unit, S.view.k);
  }, { passive: false });
  $('zoomIn').onclick = () => zoomAt(1.25);
  $('zoomOut').onclick = () => zoomAt(0.8);
  $('zoomFit').onclick = () => { S.autoFit = true; fitView(); };
  new ResizeObserver(() => { if (S.lay && S.autoFit) fitView(); }).observe(board);

  // ---- Kijelölés és a rárajzolt jelek --------------------------------------

  function select({ nodes = [], edge = null, frame = null } = {}, fromCode = false) {
    S.nodes = new Set(nodes);
    S.edge = edge;
    S.frame = frame;
    paintCode();
    if (!fromCode) { const [first] = selectedLines(); if (first !== undefined) revealLine(first); }
    drawOverlay();
    showInspector();
  }

  let extra = ''; // húzás közbeni segédvonalak

  function drawOverlay() {
    if (!S.lay) return;
    const k = S.view.k, px = (v) => v / k;
    let out = '';
    for (const id of S.nodes) {
      const n = S.lay.nodes.get(id);
      if (n) out += `<rect class="picked" pointer-events="none" x="${n.x - n.w / 2 - px(5)}" y="${n.y - n.h / 2 - px(5)}" width="${n.w + px(10)}" height="${n.h + px(10)}" rx="${px(7)}" stroke-width="${px(2)}"/>`;
    }
    if (S.edge) {
      const e = S.lay.edges.find((x) => x.edge.key === S.edge);
      if (e) out += `<path class="picked" pointer-events="none" d="${FA.wirePath(e.pts)}" stroke-width="${px(7)}" stroke-opacity="0.3" stroke-linecap="round"/>`;
    }
    if (S.frame !== null) {
      const f = S.lay.groups.find((x) => x.group.index === S.frame);
      if (f) out += `<rect class="picked" pointer-events="none" x="${f.x - px(4)}" y="${f.y - px(4)}" width="${f.w + px(8)}" height="${f.h + px(8)}" rx="${10 + px(4)}" stroke-width="${px(2)}"/>`;
    }
    const target = S.hover || (S.nodes.size === 1 ? [...S.nodes][0] : null);
    const n = target && (!act || act.kind === 'tap') && S.lay.nodes.get(target);
    if (n && !inlineBox) {
      for (const [side, dx, dy] of [['t', 0, -1], ['r', 1, 0], ['b', 0, 1], ['l', -1, 0]]) {
        const x = n.x + dx * (n.w / 2 + px(20)), y = n.y + dy * (n.h / 2 + px(20));
        out += `<g class="handle" data-handle="${side}" data-of="${esc(target)}"><title>Kattints: új lépés erre az oldalra. Vagy húzd rá egy másik elemre, és összeköti őket.</title><circle cx="${x}" cy="${y}" r="${px(16)}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${px(8.5)}"/><path d="M${x - px(4)},${y}h${px(8)}M${x},${y - px(4)}v${px(8)}" stroke-width="${px(1.8)}"/></g>`;
      }
    }
    overlay.innerHTML = out + extra;
  }

  // ---- Egér, érintés ------------------------------------------------------

  let act = null; // folyamatban lévő mozdulat
  const fingers = new Map();
  let lastTap = { at: 0 };

  const nodeAt = (p, pad = 0) => [...S.lay.nodes.values()].reverse().find((n) =>
    Math.abs(p.x - n.x) <= n.w / 2 + pad && Math.abs(p.y - n.y) <= n.h / 2 + pad);

  function pick(ev) {
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    const of = (name) => { const h = el && el.closest && el.closest(`#canvas [data-${name}]`); return h ? h.dataset[name] : undefined; };
    const handle = of('handle');
    if (handle) return { type: 'handle', side: handle, id: el.closest('[data-handle]').dataset.of, key: 'h' };
    if (of('node') !== undefined) return { type: 'node', id: of('node'), key: 'n' + of('node') };
    if (of('edge') !== undefined) return { type: 'edge', id: of('edge'), key: 'e' + of('edge') };
    if (of('title')) return { type: 'title', key: 't' };
    if (of('group') !== undefined) return { type: 'group', id: +of('group'), key: 'g' + of('group') };
    return { type: 'none', key: '' };
  }

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button > 1) return;
    closeInline();
    ev.preventDefault();
    board.focus({ preventScroll: true });
    canvas.setPointerCapture(ev.pointerId);
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (fingers.size === 2) {
      cancelAct();
      const [a, b] = [...fingers.values()];
      act = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      return;
    }
    if (fingers.size > 2) return;
    act = { kind: 'tap', on: ev.button === 1 ? { type: 'none', key: '' } : pick(ev), sx: ev.clientX, sy: ev.clientY, start: toWorld(ev), view: { ...S.view }, shift: ev.shiftKey || ev.ctrlKey || ev.metaKey };
  });

  function beginMove() {
    const { on, shift } = act;
    if (on.type === 'handle') { act.kind = 'link'; return; }
    if (on.type === 'node') {
      if (!S.nodes.has(on.id)) select({ nodes: shift ? [...S.nodes, on.id] : [on.id] });
      startDrag([...S.nodes], on.id);
      return;
    }
    if (on.type === 'group' && S.frame === on.id) {
      const all = [];
      const collect = (g) => { all.push(...g.nodes); S.doc.groups.filter((c) => c.parent === g.index).forEach(collect); };
      collect(S.doc.groups[on.id]);
      startDrag(all, null);
      return;
    }
    act.kind = shift ? 'lasso' : 'pan';
    if (act.kind === 'pan') canvas.classList.add('pan');
  }

  // A húzott elemmel együtt mozog-e (ő maga vagy a gazdája van a húzottak között)?
  function follows(node, moving) {
    for (let n = node; n; n = n.beside && S.lay.nodes.get(n.beside.id).node) if (moving.has(n.id)) return true;
    return false;
  }
  // Milyen tulajdonság kell ahhoz, hogy az elem ide kerüljön? null: magától odakerül a gazdájával.
  function placeAt(id, x, y, moving) {
    const { node } = S.lay.nodes.get(id);
    if (!node.beside || node.props['hely']) return { props: { 'hely': `${Math.round(x)},${Math.round(y)}` } };
    const a = S.lay.nodes.get(node.beside.id);
    if (follows(a.node, moving)) return null;
    const beside = { id: a.node.id, dx: Math.round(x - a.x), dy: Math.round(y - a.y) };
    return { props: { 'mellett': `${beside.id},${beside.dx},${beside.dy}` }, beside };
  }

  function startDrag(ids, lead) {
    act.kind = 'drag';
    act.from = new Map(ids.map((id) => { const n = S.lay.nodes.get(id); return [id, { x: n.x, y: n.y }]; }));
    act.lead = lead;
    drawOverlay();
  }

  canvas.addEventListener('pointermove', (ev) => {
    if (fingers.has(ev.pointerId)) fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (!act) {
      if (ev.pointerType === 'mouse' && S.lay) {
        const p = toWorld(ev), pad = 32 / S.view.k;
        const cur = S.hover && S.lay.nodes.get(S.hover);
        const inside = nodeAt(p);
        const keep = cur && Math.abs(p.x - cur.x) <= cur.w / 2 + pad && Math.abs(p.y - cur.y) <= cur.h / 2 + pad;
        const id = inside ? inside.node.id : keep ? S.hover : null;
        if (id !== S.hover) { S.hover = id; drawOverlay(); }
      }
      return;
    }
    if (act.kind === 'pinch') {
      if (fingers.size < 2) return;
      const [a, b] = [...fingers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, r = board.getBoundingClientRect();
      zoomAt(d / act.d, cx - r.left, cy - r.top);
      setView(S.view.x + cx - act.cx, S.view.y + cy - act.cy, S.view.k);
      Object.assign(act, { d, cx, cy });
      return;
    }
    if (act.kind === 'tap') {
      if (Math.hypot(ev.clientX - act.sx, ev.clientY - act.sy) < 5) return;
      beginMove();
    }
    act.last = ev;
    if (!act.frame) act.frame = requestAnimationFrame(() => { if (act) { act.frame = 0; move(act.last); } });
  });

  function move(ev) {
    const p = toWorld(ev), k = S.view.k;
    if (act.kind === 'pan') {
      S.autoFit = false;
      setView(act.view.x + ev.clientX - act.sx, act.view.y + ev.clientY - act.sy, k);
    } else if (act.kind === 'drag') {
      let dx = p.x - act.start.x, dy = p.y - act.start.y;
      extra = '';
      const lead = act.lead && act.from.get(act.lead);
      if (lead && !ev.altKey) {
        // igazodás a többi elem középvonalához
        const snap = (axis, at) => {
          let best = null;
          for (const n of S.lay.nodes.values()) {
            if (follows(n.node, act.from)) continue;
            const d = n[axis] - at;
            if (Math.abs(d) < 7 / k && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, n };
          }
          return best;
        };
        const sx = snap('x', lead.x + dx), sy = snap('y', lead.y + dy);
        if (sx) dx += sx.d;
        if (sy) dy += sy.d;
        const X = lead.x + dx, Y = lead.y + dy;
        if (sx) extra += `<path class="guide" stroke-width="${1.2 / k}" d="M${X},${sx.n.y}V${Y}"/>`;
        if (sy) extra += `<path class="guide" stroke-width="${1.2 / k}" d="M${sy.n.x},${Y}H${X}"/>`;
      }
      act.moved = {};
      for (const [id, o] of act.from) {
        const ch = placeAt(id, o.x + dx, o.y + dy, act.from);
        if (!ch) continue;
        const n = S.doc.nodes.find((q) => q.id === id); // csak előnézet, elengedéskor kerül a kódba
        Object.assign(n.props, ch.props);
        if (ch.beside) n.beside = ch.beside;
        act.moved[id] = { props: ch.props };
      }
      relayout();
    } else if (act.kind === 'link') {
      const a = FA.port(S.lay.nodes.get(act.on.id), act.on.side), t = nodeAt(p, 8);
      act.target = t ? t.node.id : null;
      extra = `<path d="M${a.x},${a.y}L${p.x},${p.y}" class="picked" stroke-width="${2 / k}" stroke-dasharray="${6 / k} ${5 / k}"/>` +
        (t ? `<rect class="picked" stroke-width="${3 / k}" x="${t.x - t.w / 2 - 5 / k}" y="${t.y - t.h / 2 - 5 / k}" width="${t.w + 10 / k}" height="${t.h + 10 / k}" rx="${7 / k}"/>` : `<circle cx="${p.x}" cy="${p.y}" r="${5 / k}" fill="#0b7d69"/>`);
      drawOverlay();
    } else if (act.kind === 'lasso') {
      const x = Math.min(p.x, act.start.x), y = Math.min(p.y, act.start.y), w = Math.abs(p.x - act.start.x), h = Math.abs(p.y - act.start.y);
      extra = `<rect class="lasso" x="${x}" y="${y}" width="${w}" height="${h}" stroke-width="${1 / k}"/>`;
      act.hits = [...S.lay.nodes.values()].filter((n) => n.x > x && n.x < x + w && n.y > y && n.y < y + h).map((n) => n.node.id);
      drawOverlay();
    }
  }

  function endAct() {
    if (act && act.frame) cancelAnimationFrame(act.frame);
    act = null;
    extra = '';
    canvas.classList.remove('pan');
  }
  function cancelAct() {
    const dragged = act && act.kind === 'drag';
    endAct();
    if (dragged) { S.doc = FA.parse(S.code); relayout(); } else drawOverlay();
  }

  canvas.addEventListener('pointerup', (ev) => {
    fingers.delete(ev.pointerId);
    if (!act) return;
    if (act.kind === 'pinch') { if (!fingers.size) endAct(); return; }
    if (act.kind !== 'tap') move(ev);
    const a = act;
    endAct();
    if (a.kind === 'tap') return tap(a, ev);
    if (a.kind === 'drag' && a.moved) return setCode(E.setNodes(S.code, a.moved));
    if (a.kind === 'link') {
      const p = toWorld(ev);
      if (a.target && a.target !== a.on.id) {
        setCode(E.addEdge(S.code, a.on.id, a.target));
        const mine = S.doc.edges.filter((e) => e.from === a.on.id && e.to === a.target).pop();
        select({ edge: mine ? mine.key : null });
      } else if (!a.target) create('lépés', { after: a.on.id, at: p });
      else drawOverlay();
      return;
    }
    if (a.kind === 'lasso') return select({ nodes: [...new Set([...S.nodes, ...(a.hits || [])])] });
    drawOverlay();
  });
  // különben a böngésző utólag oda is „kattintana”, ahol közben megnyílt a panel
  canvas.addEventListener('touchend', (ev) => ev.preventDefault(), { passive: false });
  canvas.addEventListener('pointercancel', (ev) => { fingers.delete(ev.pointerId); cancelAct(); });
  canvas.addEventListener('pointerleave', () => { if (!act && S.hover) { S.hover = null; drawOverlay(); } });

  function tap({ on, shift }, ev) {
    // A második koppintás helye számít, mert az első után a nézet elmozdulhatott.
    const twice = lastTap.on && ev.timeStamp - lastTap.at < 420 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 24;
    if (twice) {
      const first = lastTap.on;
      lastTap = { at: 0 };
      return editInline(first);
    }
    if (ev.pointerType === 'touch') {
      // a dupla koppintás második fele se a frissen megnyílt panelre essen
      inspector.style.pointerEvents = 'none';
      setTimeout(() => { inspector.style.pointerEvents = ''; }, 420);
    }
    lastTap = { at: ev.timeStamp, x: ev.clientX, y: ev.clientY, on: /node|edge|group|title/.test(on.type) && !shift ? on : null };
    if (on.type === 'handle') return create('lépés', { after: on.id, side: on.side });
    if (on.type === 'node') {
      if (shift) { const s = new Set(S.nodes); if (!s.delete(on.id)) s.add(on.id); return select({ nodes: [...s] }); }
      select({ nodes: [on.id] });
      reveal(on.id);
    } else if (on.type === 'edge') select({ edge: on.id });
    else if (on.type === 'group') select({ frame: on.id });
    else select();
  }

  // ---- Szöveg átírása helyben ----------------------------------------------

  let inlineBox = null;
  function closeInline(save = true) {
    if (!inlineBox) return;
    const box = inlineBox;
    inlineBox = null;
    const value = box.el.value.trim();
    box.el.remove();
    drawOverlay();
    if (save && value !== box.was) box.save(value);
  }

  function editInline(on) {
    closeInline();
    let x, y, w, h, fs, was, save;
    if (on.type === 'node') {
      const n = S.lay.nodes.get(on.id);
      if (!n) return;
      ({ x, y, w, h, fs } = n);
      w = Math.max(w, 120);
      was = n.node.text;
      save = (text) => setCode(E.setNodes(S.code, { [on.id]: { text } }));
    } else if (on.type === 'edge') {
      const e = S.lay.edges.find((i) => i.edge.key === on.id);
      if (!e) return;
      fs = 13; w = Math.max(110, e.label ? e.label.w + 20 : 0); h = e.label ? e.label.h + 8 : 28;
      if (e.label) { x = e.label.x + e.label.w / 2; y = e.label.y + e.label.h / 2; } else {
        const mid = Math.max(1, Math.floor(e.pts.length / 2));
        x = (e.pts[mid - 1].x + e.pts[mid].x) / 2; y = (e.pts[mid - 1].y + e.pts[mid].y) / 2;
      }
      was = e.edge.text;
      save = (text) => setCode(E.setEdge(S.code, on.id, { text }));
    } else if (on.type === 'group') {
      const f = S.lay.groups.find((g) => g.group.index === on.id);
      if (!f) return;
      fs = 13; w = Math.min(Math.max(150, f.tw + 40), Math.max(150, f.w)); h = 28; x = f.x + 6 + w / 2; y = f.y + 18;
      was = f.group.text;
      save = (text) => setCode(E.setGroup(S.code, on.id, { text }));
    } else if (on.type === 'title') {
      const t = S.lay.title;
      fs = 22; x = t.x; y = t.y + t.h / 2; w = t.w + 60; h = t.h + 12;
      was = S.doc.meta.title;
      save = (text) => setCode(E.setMeta(S.code, 'cím', text.replace(/\s*\n\s*/g, ' ')));
    } else return;
    const k = S.view.k, zoom = Math.max(k, (narrow() ? 16 : 13) / fs); // 16 alatt az iPhone belenagyít
    const el = document.createElement('textarea');
    el.className = 'inline';
    el.value = was;
    el.setAttribute('aria-label', 'Szöveg');
    const W = Math.round(w * zoom + 14), H = Math.round(h * zoom + 6);
    Object.assign(el.style, { left: x * k + S.view.x - W / 2 + 'px', top: y * k + S.view.y - H / 2 + 'px', width: W + 'px', height: H + 'px', fontSize: fs * zoom + 'px' });
    const grow = () => {
      el.style.paddingTop = '0px';
      el.style.height = H + 'px';
      if (el.scrollHeight > H - 4) { el.style.height = el.scrollHeight + 8 + 'px'; return; }
      el.style.height = '0px';
      const need = el.scrollHeight;
      el.style.height = H + 'px';
      el.style.paddingTop = Math.max(0, (H - 4 - need) / 2) + 'px';
    };
    el.addEventListener('input', grow);
    el.addEventListener('blur', () => closeInline());
    el.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { closeInline(false); board.focus(); }
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); closeInline(); board.focus(); }
    });
    board.append(el);
    inlineBox = { el, was, save };
    grow();
    el.focus();
    el.select();
    drawOverlay();
  }

  // ---- Műveletek ----------------------------------------------------------

  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const FRESH = { 'lépés': 'Új lépés', 'döntés': 'Kérdés?', 'kezdet': 'Kezdés', 'vég': 'Vége', 'kör': 'A' };

  // `side`: az `after` elem melyik oldalára kerüljön (t, r, b, l); alapból a haladás irányába.
  function create(type, { after = null, at = null, side = null } = {}) {
    const across = S.doc.meta.dir === 'jobbra';
    if (after && !at && !side) side = across ? 'r' : 'b';
    const near = after && S.lay.nodes.get(after);
    const props = !at ? {} : near ? { 'mellett': `${after},${Math.round(at.x - near.x)},${Math.round(at.y - near.y)}` } : { 'hely': `${Math.round(at.x)},${Math.round(at.y)}` };
    const reverse = side === (across ? 'l' : 't'); // a folyamatban előtte álló elem: onnan jön a nyíl
    let { code, id } = E.addNode(S.code, { type, text: FRESH[type] || cap(type), props, after, reverse });
    const first = !S.doc.nodes.length;
    if (side) {
      const spot = beside(code, id, after, side);
      if (spot) code = E.setNodes(code, { [id]: { props: { 'mellett': `${after},${Math.round(spot.dx)},${Math.round(spot.dy)}` } } });
    }
    setCode(code, { fit: first });
    if (near) { // az újrarendezés közben az az elem, amire kattintottál, maradjon egy helyben
      const now = S.lay.nodes.get(after), { x, y, k } = S.view;
      setView(x + (near.x - now.x) * k, y + (near.y - now.y) * k, k);
    }
    select({ nodes: [id] });
    reveal(id);
    editInline({ type: 'node', id });
  }

  // Hova kerüljön az új elem, hogy tényleg a kért oldalon legyen? null: az automatikus hely jó.
  function beside(code, id, anchorId, side) {
    let lay = FA.layout(FA.parse(code), measure);
    let a = lay.nodes.get(anchorId), n = lay.nodes.get(id);
    const [dx, dy] = { t: [0, -1], r: [1, 0], b: [0, 1], l: [-1, 0] }[side];
    const flow = dx ? S.doc.meta.dir === 'jobbra' : S.doc.meta.dir === 'le';
    const ahead = dx ? (n.x - a.x) * dx - (a.w + n.w) / 2 : (n.y - a.y) * dy - (a.h + n.h) / 2;
    if (flow && ahead > 0 && !a.node.props['hely'] && !a.node.beside) return null;

    // innentől úgy nézzük, hogy az új elem nem foglal helyet a többi között
    lay = FA.layout(FA.parse(E.setNodes(code, { [id]: { props: { 'mellett': `${anchorId},0,0` } } })), measure);
    a = lay.nodes.get(anchorId);
    n = lay.nodes.get(id);

    const taken = [...lay.nodes.values()].filter((o) => o !== n).map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h }));
    for (const f of lay.groups) {
      if (f.group.index !== a.node.group && !f.group.nodes.includes(anchorId) && !(a.x > f.x && a.x < f.x + f.w && a.y > f.y && a.y < f.y + f.h)) {
        taken.push({ x: f.x + f.w / 2, y: f.y + f.h / 2, w: f.w, h: f.h });
      }
    }
    const free = (x, y) => taken.every((o) => Math.abs(o.x - x) >= (o.w + n.w) / 2 + 24 || Math.abs(o.y - y) >= (o.h + n.h) / 2 + 24);
    const gap = 64, base = dx ? (a.w + n.w) / 2 + gap : (a.h + n.h) / 2 + gap;
    let best = null;
    for (let out = 0; out <= 30; out++) for (let off = -12; off <= 12; off++) {
      const far = base + out * 30, aside = off * 30;
      const x = a.x + (dx ? dx * far : aside), y = a.y + (dy ? dy * far : aside);
      const cost = out + Math.abs(off) + (off < 0 ? 0.1 : 0);
      if ((!best || cost < best.cost) && free(x, y)) best = { dx: x - a.x, dy: y - a.y, cost };
    }
    return best || { dx: dx * base, dy: dy * base };
  }

  function removeSelection() {
    if (S.nodes.size) setCode(E.removeNodes(S.code, [...S.nodes]));
    else if (S.edge) setCode(E.removeEdge(S.code, S.edge));
    else if (S.frame !== null) { const i = S.frame; S.frame = null; setCode(E.ungroup(S.code, i)); }
    select();
  }

  // A sablon: kattintásra a kijelölt elem után kerül, húzva oda, ahova ejtik.
  const icon = (type, w = 40, h = 22) => {
    const s = type === 'kör' ? [22, 22] : type === 'döntés' ? [38, 25] : type === 'megjegyzés' ? [34, 22] : type === 'adatbázis' ? [32, 25] : [w, h];
    return `<svg viewBox="0 0 46 26" aria-hidden="true">${FA.shape(type, 23, 13, ...s).map((d) => `<path d="${d}"/>`).join('')}</svg>`;
  };
  $('stencil').innerHTML = Object.entries(FA.TYPES).map(([t, v]) => `<button data-type="${t}" title="${cap(t)}: ${v.leiras.charAt(0).toLowerCase() + v.leiras.slice(1)}">${icon(t)}${cap(t)}</button>`).join('');
  $('stencil').addEventListener('pointerdown', (ev) => {
    const b = ev.target.closest('button');
    if (!b || ev.pointerType === 'touch' || ev.button) return;
    const type = b.dataset.type;
    let ghost = null;
    const go = (e) => {
      if (!ghost && Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 6) {
        ghost = b.querySelector('svg').cloneNode(true);
        Object.assign(ghost.style, { position: 'fixed', width: '92px', height: '52px', zIndex: 60, pointerEvents: 'none', overflow: 'visible' });
        for (const p of ghost.querySelectorAll('path')) p.setAttribute('style', 'fill:#fff;stroke:#0b7d69;stroke-width:1');
        document.body.append(ghost);
      }
      if (ghost) Object.assign(ghost.style, { left: e.clientX - 46 + 'px', top: e.clientY - 26 + 'px' });
    };
    const stop = (e) => {
      removeEventListener('pointermove', go);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      if (!ghost) return;
      ghost.remove();
      swallow = true;
      setTimeout(() => { swallow = false; }, 0);
      const r = board.getBoundingClientRect(), s = $('stencil').getBoundingClientRect();
      const over = (q) => e.clientX > q.left && e.clientX < q.right && e.clientY > q.top && e.clientY < q.bottom;
      if (e.type === 'pointerup' && over(r) && !over(s)) create(type, { at: toWorld(e) });
    };
    addEventListener('pointermove', go);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  });
  let swallow = false; // a húzás végén érkező kattintás már ne számítson
  $('stencil').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || swallow) return;
    closeInline();
    const after = S.nodes.size === 1 && b.dataset.type !== 'kezdet' ? [...S.nodes][0] : null;
    create(b.dataset.type, { after });
  });

  for (const b of document.querySelectorAll('[data-dir]')) b.onclick = () => setCode(E.setMeta(S.code, 'irány', b.dataset.dir), { fit: true });
  $('tidy').onclick = () => setCode(E.clearPositions(S.code), { fit: true });
  $('undo').onclick = undo;
  $('redo').onclick = redo;
  $('title').addEventListener('input', (ev) => setCode(E.setMeta(S.code, 'cím', ev.target.value), { merge: 'title' }));
  $('title').addEventListener('blur', () => { $('title').value = S.doc.meta.title; });
  $('title').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ev.target.blur(); });

  addEventListener('keydown', (ev) => {
    if (document.querySelector('dialog[open]')) return;
    const t = ev.target, typing = t.matches && t.matches('input, textarea, select');
    const ctrl = ev.ctrlKey || ev.metaKey, key = ev.key.toLowerCase();
    if (ctrl && (key === 'z' || key === 'y') && (!typing || t === source)) {
      ev.preventDefault();
      if (key === 'y' || ev.shiftKey) redo(); else undo();
      return;
    }
    if (ev.key === 'Escape') { closeMenus(); if (act) return cancelAct(); }
    if (typing || (t !== board && t !== document.body)) return;
    if (ctrl && key === 'a') { ev.preventDefault(); return select({ nodes: S.doc.nodes.map((n) => n.id) }); }
    if (ctrl) return;
    if (ev.key === 'Escape') select();
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); removeSelection(); }
    else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (S.nodes.size === 1) editInline({ type: 'node', id: [...S.nodes][0] });
      else if (S.edge) editInline({ type: 'edge', id: S.edge });
      else if (S.frame !== null) editInline({ type: 'group', id: S.frame });
    } else if (ev.key.startsWith('Arrow') && S.nodes.size) {
      ev.preventDefault();
      const d = ev.shiftKey ? 1 : 10;
      const [dx, dy] = { ArrowUp: [0, -d], ArrowDown: [0, d], ArrowLeft: [-d, 0], ArrowRight: [d, 0] }[ev.key];
      const ch = {};
      for (const id of S.nodes) { const n = S.lay.nodes.get(id), c = placeAt(id, n.x + dx, n.y + dy, S.nodes); if (c) ch[id] = { props: c.props }; }
      setCode(E.setNodes(S.code, ch), { merge: 'nudge' });
    }
  });

  // ---- Tulajdonságpanel ----------------------------------------------------

  const seg = (name, options, value) => `<div class="seg" role="group">` + options.map(([v, label, title]) =>
    `<button data-set="${name}" data-value="${esc(v)}" aria-pressed="${v === value}"${title ? ` title="${title}"` : ''}>${label}</button>`).join('') + '</div>';

  function swatches(value, kind) {
    const chip = (c) => kind === 'line' ? (c === 'fehér' ? '#fff' : FA.COLORS[c].stroke) : FA.COLORS[c].fill;
    return `<div class="swatches"><button class="none" data-set="color" data-value="" aria-pressed="${!value}" title="Alapszín" aria-label="Alapszín"></button>` +
      Object.keys(FA.COLORS).map((c) => `<button data-set="color" data-value="${c}" aria-pressed="${c === value}" title="${cap(c)}" aria-label="${cap(c)}" style="background:${chip(c)};border-color:${FA.COLORS[c].stroke}"></button>`).join('') +
      `<label title="Egyéni szín" aria-pressed="${!!value && value[0] === '#'}"><input type="color" data-live="color" aria-label="Egyéni szín" value="${value && value[0] === '#' ? (value.length === 4 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value) : '#ffcc66'}"></label></div>`;
  }

  function common(list, get) {
    const v = get(list[0]);
    return list.every((x) => get(x) === v) ? v : undefined;
  }

  function showInspector() {
    const nodes = S.doc.nodes.filter((n) => S.nodes.has(n.id));
    const edge = S.edge && S.doc.edges.find((e) => e.key === S.edge);
    const frame = S.frame !== null && S.doc.groups[S.frame];
    let out = '';
    if (nodes.length) {
      const one = nodes.length === 1 ? nodes[0] : null;
      const groups = S.doc.groups.filter((g) => !g.empty && g.close !== null);
      const group = common(nodes, (n) => n.group);
      const type = common(nodes, (n) => n.type);
      out = `<h2>${one ? cap(one.type) : nodes.length + ' elem kijelölve'}</h2>` +
        (one ? `<label>Szöveg<textarea data-live="text" rows="2">${esc(one.text)}</textarea></label>` : '') +
        `<label>Típus<select data-pick="type">${type ? '' : '<option value="" selected>Vegyes</option>'}${Object.keys(FA.TYPES).map((t) => `<option value="${t}"${t === type ? ' selected' : ''}>${cap(t)}</option>`).join('')}</select></label>` +
        `<div class="field">Szín${seg('paint', [['szín', 'Kitöltés'], ['keret', 'Keret'], ['betűszín', 'Betű']], S.paint)}${swatches(common(nodes, (n) => n.props[S.paint]), S.paint === 'szín' ? 'fill' : 'line')}</div>` +
        `<div class="field">Méret${seg('size', [['kicsi', 'Kicsi'], ['', 'Normál'], ['nagy', 'Nagy']], common(nodes, (n) => (n.props['méret'] === 'normál' ? '' : n.props['méret'] || '')))}</div>` +
        (groups.length ? `<label>Csoport<select data-pick="group">${group === undefined ? '<option value="?" selected>Vegyes</option>' : ''}<option value=""${group === null ? ' selected' : ''}>Nincs</option>${groups.map((g) => `<option value="${g.index}"${group === g.index ? ' selected' : ''}>${esc(g.text || 'Névtelen csoport')}</option>`).join('')}</select></label>` : '') +
        `<div class="row"><button data-do="wrap">Új csoportba</button>${nodes.some((n) => n.props['hely'] || n.beside) ? '<button data-do="unpin" title="Visszateszi oda, ahova a program rendezné">Magától álljon be</button>' : ''}<button class="danger" data-do="delete">Törlés</button></div>`;
    } else if (edge) {
      out = `<h2>Nyíl</h2><label>Felirat<input type="text" data-live="text" value="${esc(edge.text.replace(/\n/g, ' '))}" placeholder="pl. igen"></label>` +
        `<div class="field">Vonal${seg('line', [['', 'Sima'], ['szaggatott', 'Szaggatott'], ['vastag', 'Vastag']], edge.props['vonal'] === 'sima' ? '' : edge.props['vonal'] || '')}</div>` +
        `<div class="field">Nyílhegy${seg('arrow', [['->', 'Egy'], ['<->', 'Kettő'], ['--', 'Nincs']], edge.arrow)}</div>` +
        `<div class="field">Szín${swatches(edge.props['szín'], 'line')}</div>` +
        '<div class="row"><button data-do="flip">Megfordítás</button><button class="danger" data-do="delete">Törlés</button></div>';
    } else if (frame) {
      out = `<h2>Csoport</h2><label>Név<input type="text" data-live="text" value="${esc(frame.text)}"></label>` +
        `<div class="field">Szín${swatches(frame.props['szín'], 'fill')}</div>` +
        '<div class="row"><button data-do="delete" title="Csak a keret tűnik el, az elemek maradnak">Csoport feloldása</button></div>';
    }
    inspector.innerHTML = out;
    inspector.hidden = !out;
  }

  // egy változás a kijelölt elemekre / nyílra / csoportra
  function change(ch, opts = {}) {
    if (S.nodes.size) setCode(E.setNodes(S.code, Object.fromEntries([...S.nodes].map((id) => [id, ch]))), opts);
    else if (S.edge) setCode(E.setEdge(S.code, S.edge, ch), opts);
    else if (S.frame !== null) setCode(E.setGroup(S.code, S.frame, ch), opts);
  }
  const colorKey = () => (S.nodes.size ? S.paint : 'szín');

  inspector.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const v = b.dataset.value;
    switch (b.dataset.set) {
      case 'paint': S.paint = v; return showInspector();
      case 'color': return change({ props: { [colorKey()]: v || null } });
      case 'size': return change({ props: { 'méret': v || null } });
      case 'line': return change({ props: { 'vonal': v || null } });
      case 'arrow': return change({ arrow: v });
    }
    switch (b.dataset.do) {
      case 'delete': return removeSelection();
      case 'unpin': return change({ props: { 'hely': null, 'mellett': null } });
      case 'flip': {
        const e = S.doc.edges.find((x) => x.key === S.edge);
        setCode(E.setEdge(S.code, S.edge, { flip: true }));
        const now = S.doc.edges.filter((x) => x.from === e.to && x.to === e.from).pop();
        return select({ edge: now ? now.key : null });
      }
      case 'wrap': {
        const ids = [...S.nodes];
        setCode(E.addGroup(S.code, ids));
        const g = S.doc.nodes.find((n) => n.id === ids[0]).group;
        select({ frame: g });
        return editInline({ type: 'group', id: g });
      }
    }
  });
  inspector.addEventListener('input', (ev) => {
    const live = ev.target.dataset.live;
    if (live === 'text') change({ text: ev.target.value }, { from: 'inspector', merge: 'text' });
    if (live === 'color') change({ props: { [colorKey()]: ev.target.value } }, { from: 'inspector', merge: 'color' });
  });
  inspector.addEventListener('change', (ev) => {
    const { pick, live } = ev.target.dataset;
    if (live === 'color') showInspector();
    if (pick === 'type' && ev.target.value) change({ type: ev.target.value });
    if (pick === 'group' && ev.target.value !== '?') setCode(E.moveToGroup(S.code, [...S.nodes], ev.target.value === '' ? null : +ev.target.value));
  });

  // ---- Menük, üzenet -------------------------------------------------------

  function closeMenus(except) {
    for (const m of document.querySelectorAll('.menu.open')) if (m !== except) { m.classList.remove('open'); m.firstElementChild.setAttribute('aria-expanded', 'false'); }
  }
  for (const m of document.querySelectorAll('.menu')) {
    m.firstElementChild.onclick = () => { closeMenus(m); m.firstElementChild.setAttribute('aria-expanded', m.classList.toggle('open')); };
    m.lastElementChild.addEventListener('click', () => closeMenus());
  }
  addEventListener('pointerdown', (ev) => { if (!ev.target.closest('.menu')) closeMenus(); }, true);
  for (const b of document.querySelectorAll('.switch button')) b.onclick = () => {
    document.body.dataset.view = b.dataset.view;
    if (b.dataset.view === 'abra' && S.autoFit) fitView();
  };

  let toastTimer;
  function toast(msg) {
    $('toast').textContent = msg;
    $('toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4200);
  }

  $('newMenu').innerHTML = '<button data-new="">Üres ábra</button><button data-new="file">Megnyitás fájlból…</button><hr><small>Példák</small>' +
    Object.keys(FA.EXAMPLES).map((k) => `<button data-example="${esc(k)}">${esc(k)}</button>`).join('');
  $('newMenu').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.new === 'file') return $('file').click();
    replaceAll(b.dataset.example ? FA.EXAMPLES[b.dataset.example] : FA.BLANK);
  });
  function replaceAll(code) {
    select();
    setCode(code, { fit: true });
  }
  $('file').addEventListener('change', async () => {
    const f = $('file').files[0];
    $('file').value = '';
    if (f) replaceAll(FA.extractCode(await f.text()));
  });

  // ---- Mentés --------------------------------------------------------------

  const fileName = () => (FA.norm(S.doc.meta.title).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'folyamatabra');
  function download(blob, ext) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName()}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  async function png() {
    const { svg, w, h } = FA.exportSvg(S.lay);
    const k = Math.min(2.5, 12000 / Math.max(w, h), Math.sqrt(6e7 / (w * h)));
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height);
      // a Safari a beágyazott betűt néha csak második rajzolásra használja
      await new Promise((r) => setTimeout(r, 60));
      g.drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('üres kép'))), 'image/png'));
    } finally { URL.revokeObjectURL(url); }
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* régi böngésző vagy tiltás */ }
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    ((document.activeElement && document.activeElement.closest('dialog')) || document.body).append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }

  async function pipe(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }
  async function shareLink() {
    const z = await pipe(new TextEncoder().encode(S.code), new CompressionStream('deflate-raw'));
    let bin = '';
    for (const b of z) bin += String.fromCharCode(b);
    return location.href.split('#')[0] + '#k=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // #k=… tömörített kód; #kod=… sima, URL-kódolt szöveg (ilyet egy AI is tud írni)
  async function codeFromLink() {
    const m = /^#(k|kod)=(.+)$/.exec(location.hash);
    if (!m) return null;
    try {
      if (m[1] === 'kod') return decodeURIComponent(m[2].replace(/\+/g, ' '));
      const bin = atob(m[2].replace(/-/g, '+').replace(/_/g, '/'));
      return new TextDecoder().decode(await pipe(Uint8Array.from(bin, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw')));
    } catch (_) {
      toast('Ez a megosztó link hibás vagy csonka.');
      return null;
    }
  }

  $('saveMenu').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    try {
      switch (b.dataset.save) {
        case 'png': download(await png(), 'png'); break;
        case 'svg': download(new Blob([FA.exportSvg(S.lay).svg], { type: 'image/svg+xml' }), 'svg'); break;
        case 'code': download(new Blob([S.code], { type: 'text/plain;charset=utf-8' }), 'abra'); break;
        case 'copy':
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
          toast('A kép a vágólapon van.');
          break;
        case 'link': {
          const url = await shareLink();
          toast(await copyText(url) ? 'Link másolva. Aki megnyitja, ezt az ábrát látja, a saját példányát szerkesztheti.' : 'A böngésző nem engedte a másolást.');
        }
      }
    } catch (err) {
      console.error(err);
      toast(b.dataset.save === 'copy' ? 'A böngésző nem engedi a kép másolását. Töltsd le inkább PNG-ben.' : 'Ez most nem sikerült.');
    }
  });

  // ---- AI-ablak, súgó -------------------------------------------------------

  let aiMode = 'new';
  function setAiMode(mode) {
    aiMode = mode;
    for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode);
    $('aiTask').placeholder = mode === 'new'
      ? 'Például: Hogyan zajlik nálunk a szabadságkérés? A dolgozó beadja, a főnök jóváhagyja vagy elutasítja, utána a HR rögzíti.'
      : 'Például: Tegyél a csomagolás elé egy minőség-ellenőrzést. Ha hibás a termék, menjen vissza a raktárba.';
  }
  function openAi(mode = aiMode, task) {
    setAiMode(mode);
    if (task !== undefined) $('aiTask').value = task;
    $('aiReply').value = '';
    $('aiDialog').showModal();
    $('aiTask').focus();
  }
  $('ai').onclick = () => openAi();
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => setAiMode(b.dataset.mode);
  $('aiCopy').onclick = async () => {
    const text = FA.aiPrompt($('aiTask').value.trim(), aiMode === 'edit' ? S.code : null, S.doc.problems);
    const ok = await copyText(text);
    $('aiCopy').textContent = ok ? 'Másolva, illeszd be az AI-nak' : 'A böngésző nem engedte a másolást';
    setTimeout(() => { $('aiCopy').textContent = 'Kérés másolása'; }, 3500);
  };
  $('guideText').value = FA.GUIDE;
  for (const b of document.querySelectorAll('[data-guide]')) b.onclick = () => { $('guideDialog').showModal(); $('guideText').scrollTop = 0; $('guideCopy').focus(); };
  $('guideCopy').onclick = async () => {
    const ok = await copyText(FA.GUIDE);
    if (!ok) $('guideText').select(); // kézzel, Ctrl+C-vel még másolható
    $('guideCopy').textContent = ok ? 'Másolva, illeszd be az AI-nak' : 'Kijelöltem, nyomj Ctrl+C-t';
    setTimeout(() => { $('guideCopy').textContent = 'Teljes leírás másolása'; }, 3500);
  };
  $('aiDraw').onclick = () => {
    const reply = $('aiReply').value;
    if (!reply.trim()) return $('aiReply').focus();
    replaceAll(FA.extractCode(reply));
    $('aiDialog').close();
    document.body.dataset.view = 'abra';
    fitView();
    const bad = S.doc.problems.filter((p) => p.level === 'hiba').length;
    toast(bad ? `Kirajzoltam, de ${bad} hiba van a kódban. A kód alatt látod, és vissza is küldheted az AI-nak.` : 'Kész az ábra. Kattints bármelyik elemre, ha módosítanál.');
  };

  $('helpBody').innerHTML = `<section><h3>Az ábrán</h3><ul>
<li>Kattints egy elemre, nyílra vagy csoportra: jobb oldalt átírhatod, átszínezheted, törölheted.</li>
<li>Dupla kattintás: szöveg átírása helyben.</li>
<li>Húzással bármit arrébb tehetsz, a nyilak követik.</li>
<li>Az elem körüli + gombok arra az oldalra tesznek új lépést, amelyiken vannak. Ha a + jelet egy másik elemre húzod, összeköti őket.</li>
<li>A bal oldali sablonból kattintással vagy húzással jön új elem.</li>
<li>Shift + kattintás vagy Shift + húzás: több elem kijelölése.</li>
<li>Üres rész húzása: mozgatás. Ctrl + görgő: nagyítás.</li>
<li>Delete: törlés. Ctrl + Z: visszavonás.</li></ul>
<h3>Elemtípusok</h3><div class="types">${Object.entries(FA.TYPES).map(([t, v]) => {
    const c = FA.COLORS[v.szin];
    return icon(t).replace(/<path/g, `<path fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.4"`) + `<code>${t}</code><span>${v.leiras}</span>`;
  }).join('')}</div></section>
<section><h3>A kód</h3><p>Egy sor egy utasítás. Először az elemek, aztán a nyilak:</p>
<pre>cím: Példa
irány: le

start = kezdet "Kezdés"
jo    = döntés "Rendben van?"
kesz  = vég "Kész"

start -> jo
jo -> kesz "igen"
jo -> start "nem" vonal:szaggatott</pre>
<p>Az egyenlőségjel előtti rövid név az azonosító, erre hivatkoznak a nyilak. A <code>#</code> utáni szöveg megjegyzés.</p>
<h3>Tulajdonságok a sor végén</h3>
<pre>szín:kék   keret:piros   betűszín:#334455
méret:kicsi | normál | nagy
vonal:sima | szaggatott | vastag</pre>
<p>Színek: ${Object.keys(FA.COLORS).join(', ')}, vagy bármilyen színkód.</p>
<p>A <code>hely:120,80</code> magától kerül a kódba, amikor elhúzol egy elemet. A <code>mellett:elem,180,0</code> egy másik elem oldalára tett elemet jelöl, ezek együtt mozognak. A „Rendezés” gomb mindkettőt törli.</p>
<h3>Csoport</h3><pre>csoport raktar "Raktár" szín:zöld {
  csomagol = lépés "Csomagolás"
}</pre>
<h3>Nyilak</h3><pre>a -> b -> c      láncolva
a &lt;-> b          oda-vissza
a -- b           nyílhegy nélkül</pre></section>`;
  $('help').onclick = () => $('helpDialog').showModal();
  for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (ev) => { if (ev.target === d) d.close(); });

  // ---- Kódpanel szélessége ---------------------------------------------------

  $('split').addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const s = $('split');
    s.setPointerCapture(ev.pointerId);
    s.classList.add('on');
    const go = (e) => document.body.style.setProperty('--code-w', Math.max(180, Math.min(innerWidth * 0.7, e.clientX)) + 'px');
    s.addEventListener('pointermove', go);
    s.addEventListener('lostpointercapture', () => { s.removeEventListener('pointermove', go); s.classList.remove('on'); }, { once: true });
  });

  // ---- Indulás ----------------------------------------------------------------

  async function start() {
    let saved = null;
    try { saved = localStorage.getItem(STORE); } catch (_) { /* nincs tároló */ }
    await Promise.all((FA.fonts || []).map(async (f) => {
      try {
        const face = new FontFace(f.family, `url(data:font/woff2;base64,${f.data})`, { weight: String(f.weight), unicodeRange: f.range });
        document.fonts.add(await face.load());
      } catch (_) { /* marad a rendszer betűtípusa */ }
    }));
    const own = saved && saved.trim() ? saved : Object.values(FA.EXAMPLES)[0];
    apply(own, { fit: true });
    await openLink(saved && saved.trim());
  }
  async function openLink(hadOwn) {
    const linked = await codeFromLink();
    if (linked === null) return;
    history.replaceState(null, '', location.href.split('#')[0]);
    if (linked === S.code) return;
    replaceAll(linked);
    if (hadOwn) toast('Megosztott ábra megnyitva. A korábbi ábrádat a visszavonás gombbal kapod vissza.');
  }
  addEventListener('hashchange', () => openLink(true));

  FA.app = { state: S, setCode, select };
  start();
})();
