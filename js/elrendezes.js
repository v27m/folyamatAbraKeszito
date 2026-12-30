/* Elrendezés: hova kerüljenek az elemek és merre menjenek a nyilak.
 *
 * 1. Méretek a szöveg alapján.  2. Helyek a dagre könyvtárral (rétegekbe rendezve).
 * 3. A kézzel áthúzott elemek (hely:x,y) felülírják a számolt helyet.
 * 4. Derékszögű nyilak: legolcsóbb út keresése egy ritka rácson, ahol drága a kanyar,
 *    a keresztezés és egy idegen nyíllal közös szakasz.
 */
(function () {
  'use strict';
  const FA = (globalThis.FA = globalThis.FA || {});

  const FS = { 'kicsi': 12, 'normál': 14, 'nagy': 18 };
  const even = (n) => Math.ceil(n / 2) * 2;

  // ---- Szövegtördelés -----------------------------------------------------

  function breakLines(text, font, max, measure) {
    const out = [];
    for (const para of text.split('\n')) {
      let cur = '';
      for (let word of para.split(/\s+/)) {
        const trial = cur ? cur + ' ' + word : word;
        if (measure(trial, font) <= max) { cur = trial; continue; }
        if (cur) out.push(cur);
        // egyetlen túl hosszú szó (pl. webcím): betűnként törjük
        while (measure(word, font) > max * 1.4 && word.length > 4) {
          let n = word.length - 1;
          while (n > 1 && measure(word.slice(0, n), font) > max * 1.4) n--;
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        cur = word;
      }
      out.push(cur);
    }
    return out;
  }
  // Ugyanannyi sorban, de a lehető legegyenletesebben.
  function wrap(text, font, max, measure) {
    let lines = breakLines(text, font, max, measure);
    if (lines.length > 1) {
      const n = lines.length;
      let lo = max * 0.45, hi = max;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        const t = breakLines(text, font, mid, measure);
        if (t.length <= n) { lines = t; hi = mid; } else lo = mid;
      }
    }
    return { lines, w: Math.max(...lines.map((l) => measure(l, font))) };
  }

  // ---- Méretek ------------------------------------------------------------

  const SKEW = 16, WAVE = 8, CAP = 9, INSET = 16;

  function size(node, measure) {
    const fs = FS[node.props['méret'] || 'normál'];
    const k = fs / 14;
    const font = `500 ${fs}px`;
    const max = (node.type === 'döntés' ? 150 : node.type === 'kör' ? 90 : node.type === 'megjegyzés' ? 220 : 190) * k;
    const t = wrap(node.text || ' ', font, max, measure);
    const lh = Math.round(fs * 1.32);
    const tw = t.w, th = t.lines.length * lh;
    let w, h, dy = 0;
    switch (node.type) {
      case 'döntés':
        h = Math.max(72 * k, th * 2 + 26 * k);
        w = Math.max(120 * k, (tw + 14 * k) / (1 - th / h));
        break;
      case 'kezdet': case 'vég': w = Math.max(110 * k, tw + 48 * k); h = Math.max(44 * k, th + 24 * k); break;
      case 'adat': w = Math.max(120 * k, tw + 28 * k + SKEW * 2); h = Math.max(48 * k, th + 26 * k); break;
      case 'kézi': w = Math.max(120 * k, tw + 28 * k + INSET * 2); h = Math.max(48 * k, th + 26 * k); break;
      case 'dokumentum': w = Math.max(116 * k, tw + 36 * k); h = Math.max(48 * k, th + 24 * k) + WAVE * 2; dy = -WAVE; break;
      case 'adatbázis': w = Math.max(110 * k, tw + 36 * k); h = Math.max(44 * k, th + 18 * k) + CAP * 3; dy = CAP; break;
      case 'alfolyamat': w = Math.max(124 * k, tw + 52 * k); h = Math.max(48 * k, th + 26 * k); break;
      case 'kör': w = h = Math.max(48 * k, Math.hypot(tw, th) + 12 * k); break;
      default: w = Math.max(116 * k, tw + 36 * k); h = Math.max(48 * k, th + 26 * k);
    }
    return { w: even(w), h: even(h), lines: t.lines, fs, lh, dy };
  }

  // Hol érinti a nyíl az elem oldalát (nem minden alakzat tölti ki a befoglaló téglalapot).
  const OUT = { t: [0, -1], b: [0, 1], l: [-1, 0], r: [1, 0] };
  function port(n, side) {
    const [dx, dy] = OUT[side];
    let x = n.x + (dx * n.w) / 2, y = n.y + (dy * n.h) / 2;
    if (dx && n.node.type === 'adat') x -= (dx * SKEW) / 2;
    if (dx && n.node.type === 'kézi') x -= (dx * INSET) / 2;
    if (side === 'b' && n.node.type === 'dokumentum') y -= WAVE;
    return { x, y };
  }

  // ---- Helyek (dagre) -----------------------------------------------------

  function place(doc, sizes, labels) {
    const build = (compound) => {
      const g = new globalThis.dagre.graphlib.Graph({ compound, multigraph: true });
      g.setGraph({ rankdir: doc.meta.dir === 'jobbra' ? 'LR' : 'TB', nodesep: 56, ranksep: 70, edgesep: 28 });
      g.setDefaultEdgeLabel(() => ({}));
      if (compound) {
        for (const gr of doc.groups) if (!gr.empty) g.setNode('g' + gr.index, {});
        for (const gr of doc.groups) if (!gr.empty && gr.parent !== null) g.setParent('g' + gr.index, 'g' + gr.parent);
      }
      for (const n of doc.nodes) {
        const s = sizes.get(n.id);
        g.setNode('n' + n.id, { width: s.w, height: s.h });
        if (compound && n.group !== null) g.setParent('n' + n.id, 'g' + n.group);
      }
      doc.edges.forEach((e, i) => {
        if (e.from === e.to) return;
        const l = labels[i];
        // a megjegyzést összekötő vonal ne tolja szét a folyamatot
        const loose = sizes.get(e.from).note || sizes.get(e.to).note;
        g.setEdge('n' + e.from, 'n' + e.to, { width: l ? l.w + 12 : 0, height: l ? l.h + 4 : 0, labelpos: 'c', weight: loose ? 0 : 1 }, 'e' + i);
      });
      globalThis.dagre.layout(g);
      return g;
    };
    let g;
    try { g = build(doc.groups.some((x) => !x.empty)); } catch (err) { g = build(false); }
    const pos = new Map();
    for (const n of doc.nodes) {
      const p = g.node('n' + n.id);
      pos.set(n.id, { x: Math.round(p.x), y: Math.round(p.y) });
    }
    tidy(doc, sizes, labels, pos);
    return pos;
  }

  // Utóigazítás: a dagre csoportoknál fölösleges hézagokat hagy és pár képponttal
  // elcsúsztatja az egymás alatti elemeket. Itt összehúzzuk a sorokat, és amit lehet,
  // egy vonalba igazítunk, hogy a fő ág egyenes legyen.
  function tidy(doc, sizes, labels, pos) {
    const across = doc.meta.dir === 'jobbra';
    const m = across ? 'x' : 'y', c = across ? 'y' : 'x'; // m: haladási irány, c: arra merőleges
    const mLen = across ? 'w' : 'h', cLen = across ? 'h' : 'w';
    const live = doc.groups.filter((g) => !g.empty);
    const inside = new Map(); // csoport → minden benne lévő elem (alcsoportokból is)
    for (const g of live) inside.set(g.index, new Set());
    for (const n of doc.nodes) for (let g = n.group; g !== null; g = doc.groups[g].parent) inside.get(g).add(n.id);

    // sorok összehúzása
    const rows = [...new Set([...pos.values()].map((p) => p[m]))].sort((a, b) => a - b)
      .map((v) => ({ v, ids: doc.nodes.filter((n) => pos.get(n.id)[m] === v).map((n) => n.id) }));
    const rowOf = new Map();
    rows.forEach((r, i) => { r.half = Math.max(...r.ids.map((id) => sizes.get(id)[mLen])) / 2; for (const id of r.ids) rowOf.set(id, i); });
    const span = live.map((g) => { const at = [...inside.get(g.index)].map((id) => rowOf.get(id)); return [Math.min(...at), Math.max(...at)]; });
    let shift = 0;
    for (let i = 1; i < rows.length; i++) {
      let want = 60;
      doc.edges.forEach((e, k) => {
        const a = Math.min(rowOf.get(e.from), rowOf.get(e.to)), b = Math.max(rowOf.get(e.from), rowOf.get(e.to));
        if (labels[k] && a < i && b >= i && b - a <= 1) want = Math.max(want, 46 + labels[k][mLen]);
      });
      const borders = span.filter(([a, b]) => a === i).length * 40 + span.filter(([a, b]) => b === i - 1).length * 26;
      const now = rows[i].v - rows[i].half - (rows[i - 1].v + rows[i - 1].half);
      shift += Math.max(0, now - want - borders);
      for (const id of rows[i].ids) pos.get(id)[m] -= Math.round(shift);
    }

    // igazítás: elmozdítható-e az elem úgy, hogy semmivel ne ütközzön?
    const box = (id, pad) => { const p = pos.get(id), s = sizes.get(id); return { x: p.x - s.w / 2 - pad, y: p.y - s.h / 2 - pad, w: s.w + 2 * pad, h: s.h + 2 * pad }; };
    const frameOf = (g) => {
      const bs = [...inside.get(g.index)].map((id) => box(id, 30 + 6));
      const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y)) - 14;
      return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
    };
    const clashes = () => {
      let k = 0;
      for (const r of rows) for (const a of r.ids) for (const b of r.ids) {
        if (a < b && Math.abs(pos.get(a)[c] - pos.get(b)[c]) < (sizes.get(a)[cLen] + sizes.get(b)[cLen]) / 2 + 44) k++;
      }
      const fr = live.map(frameOf);
      live.forEach((g, i) => {
        for (const n of doc.nodes) if (!inside.get(g.index).has(n.id) && hit(fr[i], box(n.id, 0))) k++;
        for (let j = i + 1; j < live.length; j++) if (live[j].parent === g.parent && hit(fr[i], fr[j])) k++;
      });
      return k;
    };
    let base = clashes();
    const claimed = new Set();
    const next = (id) => {
      for (const e of doc.edges) {
        if (e.from !== id || claimed.has(e.to) || rowOf.get(e.to) <= rowOf.get(id) || sizes.get(e.to).note) continue;
        claimed.add(e.to);
        return e.to;
      }
      return null;
    };
    for (const r of rows) for (const start of r.ids) {
      if (claimed.has(start)) continue;
      claimed.add(start);
      for (let id = start, to; (to = next(id)); id = to) {
        const p = pos.get(to), old = p[c], goal = pos.get(id)[c];
        if (old === goal) continue;
        p[c] = goal;
        const k = clashes();
        if (k > base) p[c] = old; else base = k;
      }
    }
  }

  // A más elem mellé rögzített elemek nem foglalnak helyet a sorokban: a számolásból
  // kimaradnak, a belőlük induló nyilakat pedig úgy vesszük, mintha a gazdájukból indulnának.
  function withoutSides(doc, labels) {
    if (!doc.nodes.some((n) => n.beside)) return { core: doc, coreLabels: labels };
    const by = new Map(doc.nodes.map((n) => [n.id, n]));
    const root = (id) => { let n = by.get(id); while (n.beside) n = by.get(n.beside.id); return n.id; };
    const own = [], moved = [];
    doc.edges.forEach((e, i) => {
      if (by.get(e.to).beside) return;
      if (!by.get(e.from).beside) own.push([e, labels[i]]);
      else if (root(e.from) !== e.to) moved.push([{ ...e, from: root(e.from) }, null]);
    });
    const edges = own.concat(moved);
    const nodes = doc.nodes.filter((n) => !n.beside);
    const used = (g) => nodes.some((n) => n.group === g.index) || doc.groups.some((c) => c.parent === g.index && used(c));
    return {
      core: { meta: doc.meta, nodes, edges: edges.map((x) => x[0]), groups: doc.groups.map((g) => ({ ...g, empty: !used(g) })) },
      coreLabels: edges.map((x) => x[1]),
    };
  }

  // ---- Nyilak útja --------------------------------------------------------

  const GAP = 20; // ennyire távolodik el a nyíl az elemtől, mielőtt fordulna
  const PAD = 9; // ennél közelebb nem megy idegen elemhez
  const BEND = 40, CROSS = 30, LEN = 0.35; // a kanyar jobban zavar, mint a hossz
  const SIDES = ['t', 'r', 'b', 'l']; // irányok: 0 fel, 1 jobbra, 2 le, 3 balra
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(key, val) {
      const { k, v } = this;
      let i = k.length;
      k.push(key); v.push(val);
      while (i) {
        const p = (i - 1) >> 1;
        if (k[p] <= key) break;
        k[i] = k[p]; v[i] = v[p]; i = p;
      }
      k[i] = key; v[i] = val;
    }
    pop() {
      const { k, v } = this;
      const top = v[0], key = k.pop(), val = v.pop(), n = k.length;
      if (n) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= n) break;
          if (c + 1 < n && k[c + 1] < k[c]) c++;
          if (k[c] >= key) break;
          k[i] = k[c]; v[i] = v[c]; i = c;
        }
        k[i] = key; v[i] = val;
      }
      return top;
    }
  }

  function gridLines(centers, lanes) {
    const out = [...new Set(centers)];
    for (const v of lanes) if (!out.some((o) => Math.abs(o - v) < 8)) out.push(v);
    return Float64Array.from(out).sort();
  }
  const lowerBound = (arr, v) => { let a = 0, b = arr.length; while (a < b) { const m = (a + b) >> 1; if (arr[m] < v) a = m + 1; else b = m; } return a; };

  function routeAll(boxes, edges, dir, titles) {
    const all = [...boxes.values()];
    const lanesX = [], lanesY = [];
    for (const k of [1, 2]) for (const b of all) {
      lanesX.push(b.x - b.w / 2 - GAP * k, b.x + b.w / 2 + GAP * k);
      lanesY.push(b.y - b.h / 2 - GAP * k, b.y + b.h / 2 + GAP * k);
    }
    const xs = gridLines(all.map((b) => b.x), lanesX);
    const ys = gridLines(all.map((b) => b.y), lanesY);
    const W = xs.length, H = ys.length;

    // szakaszok ára: 1 = szabad, sok = elemen menne át (végszükségben még az is lehet)
    const costH = new Float32Array(W * H).fill(1), costV = new Float32Array(W * H).fill(1);
    const cover = (l, r, t, b, c) => {
      const i0 = Math.max(0, lowerBound(xs, l + 0.01) - 1), i1 = lowerBound(xs, r - 0.01);
      const j0 = Math.max(0, lowerBound(ys, t + 0.01) - 1), j1 = lowerBound(ys, b - 0.01);
      for (let j = j0; j < Math.min(j1, H); j++) for (let i = i0; i < Math.min(i1, W); i++) {
        if (ys[j] > t && ys[j] < b) costH[j * W + i] = Math.max(costH[j * W + i], c);
        if (xs[i] > l && xs[i] < r) costV[j * W + i] = Math.max(costV[j * W + i], c);
      }
    };
    for (const t of titles) cover(t.x, t.x + t.w, t.y, t.y + t.h, 5);
    for (const b of all) cover(b.x - b.w / 2 - PAD, b.x + b.w / 2 + PAD, b.y - b.h / 2 - PAD, b.y + b.h / 2 + PAD, 60);

    const useH = new Array(W * H), useV = new Array(W * H);
    const kin = (a, b) => (a.from === b.from) !== (a.to === b.to); // közös indulás vagy érkezés: futhatnak együtt
    const foreign = (list, e) => { if (list) for (const o of list) if (!kin(o, e)) return true; return false; };

    const fwd = dir === 'jobbra' ? 1 : 2;
    const ports = new Map(); // "elem oldal" → { out, in }
    const portUse = (id, s) => { const k = id + ' ' + s; if (!ports.has(k)) ports.set(k, { out: 0, in: 0 }); return ports.get(k); };

    function ends(box, s) {
      const p = port(box, SIDES[s]);
      let i, j;
      if (s === 1) { i = lowerBound(xs, box.x + box.w / 2 + PAD); j = lowerBound(ys, box.y); }
      else if (s === 3) { i = lowerBound(xs, box.x - box.w / 2 - PAD + 0.01) - 1; j = lowerBound(ys, box.y); }
      else if (s === 2) { i = lowerBound(xs, box.x); j = lowerBound(ys, box.y + box.h / 2 + PAD); }
      else { i = lowerBound(xs, box.x); j = lowerBound(ys, box.y - box.h / 2 - PAD + 0.01) - 1; }
      return { p, v: j * W + i, stub: Math.abs(xs[i] - p.x) + Math.abs(ys[j] - p.y) };
    }

    const G = new Float64Array(W * H * 4), from = new Int32Array(W * H * 4), stamp = new Int32Array(W * H * 4);
    let run = 0;

    function route(e) {
      run++;
      const A = boxes.get(e.from), B = boxes.get(e.to);
      const dia = A.node.type === 'döntés';
      const heap = new Heap();
      const h = (v) => {
        const dx = Math.abs(xs[v % W] - B.x) - B.w / 2, dy = Math.abs(ys[(v / W) | 0] - B.y) - B.h / 2;
        return (Math.max(0, dx) + Math.max(0, dy)) * LEN;
      };
      const relax = (s, g, prev) => {
        if (stamp[s] === run && G[s] <= g) return;
        stamp[s] = run; G[s] = g; from[s] = prev;
        heap.push(g + h(s >> 2), s);
      };
      const goals = new Map();
      for (let s = 0; s < 4; s++) {
        const turn = (s - fwd + 4) % 4; // 0 előre, 2 hátra
        const a = ends(A, s), uA = portUse(e.from, s);
        let pen = turn === 0 ? 0 : turn === 2 ? 160 : dia ? 6 : 62;
        if (uA.in) pen += 110;
        if (dia && uA.out) pen += 120;
        relax(a.v * 4 + s, a.stub * LEN + pen, -1);
        const b = ends(B, s), uB = portUse(e.to, s);
        pen = turn === 2 ? 0 : turn === 0 ? 160 : 50;
        if (uB.out) pen += 110;
        if (!goals.has(b.v)) goals.set(b.v, []);
        goals.get(b.v).push({ s, cost: b.stub * LEN + pen, p: b.p });
      }
      let best = Infinity, bestState = -1, bestGoal = null;
      while (heap.size) {
        const f = heap.k[0], s = heap.pop();
        if (f >= best) break;
        const v = s >> 2, d = s & 3, g = G[s];
        if (f > g + h(v) + 1e-6) continue;
        for (const goal of goals.get(v) || []) {
          const need = (goal.s + 2) % 4;
          if (d === goal.s) continue;
          const c = g + goal.cost + (d === need ? 0 : BEND);
          if (c < best) { best = c; bestState = s; bestGoal = goal; }
        }
        const i = v % W, j = (v / W) | 0;
        for (let nd = 0; nd < 4; nd++) {
          if (nd === (d + 2) % 4) continue;
          const ni = i + DX[nd], nj = j + DY[nd];
          if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
          const nv = nj * W + ni, seg = Math.min(v, nv), hor = nd & 1;
          const len = Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]);
          let c = len * LEN * (hor ? costH : costV)[seg] + (nd === d ? 0 : BEND);
          if (foreign((hor ? useH : useV)[seg], e)) c += len * 8 + 12;
          // keresztezés a célpontban
          const cu = hor ? useV : useH, before = hor ? nv - W : nv - 1;
          if (cu[nv] && before >= 0 && cu[before] && foreign(cu[nv], e) && foreign(cu[before], e)) c += CROSS;
          relax(nv * 4 + nd, g + c, s);
        }
      }
      // út visszafejtése
      const chain = [];
      let s = bestState;
      while (s >= 0) { chain.push(s); s = from[s]; }
      chain.reverse();
      for (let k = 1; k < chain.length; k++) {
        const a = chain[k - 1] >> 2, b = chain[k] >> 2, use = chain[k] & 1 ? useH : useV, seg = Math.min(a, b);
        (use[seg] = use[seg] || []).push(e);
      }
      const s0 = chain[0] & 3;
      portUse(e.from, s0).out++;
      portUse(e.to, bestGoal.s).in++;
      const pts = [port(A, SIDES[s0]), ...chain.map((c) => ({ x: xs[(c >> 2) % W], y: ys[((c >> 2) / W) | 0] })), bestGoal.p];
      return simplify(pts);
    }

    // előbb a rövid, előre haladó nyilak: ezek kapják a legegyenesebb utat
    const order = edges.map((e, i) => {
      const a = boxes.get(e.from), b = boxes.get(e.to);
      const ahead = fwd === 2 ? b.y - a.y : b.x - a.x;
      return { i, key: Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + (ahead > 0 ? 0 : 1e5) };
    }).sort((p, q) => p.key - q.key);
    const res = new Array(edges.length);
    for (const { i } of order) {
      const e = edges[i];
      res[i] = e.from === e.to ? selfLoop(boxes.get(e.from)) : route(e);
    }
    return res;
  }

  function selfLoop(b) {
    const r = port(b, 'r'), t = port(b, 't'), x = b.x + b.w / 2 + 26, y = b.y - b.h / 2 - 26;
    return [r, { x, y: r.y }, { x, y }, { x: t.x, y }, t];
  }

  function simplify(pts) {
    const out = [];
    for (const p of pts) {
      const n = out.length;
      if (n && Math.abs(out[n - 1].x - p.x) < 0.01 && Math.abs(out[n - 1].y - p.y) < 0.01) continue;
      if (n > 1) {
        const a = out[n - 2], b = out[n - 1];
        if ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y)) { out[n - 1] = p; continue; }
      }
      out.push(p);
    }
    return out;
  }

  // ---- Feliratok a nyilakon ----------------------------------------------

  const hit = (a, b, pad = 0) => a.x - pad < b.x + b.w && a.x + a.w + pad > b.x && a.y - pad < b.y + b.h && a.y + a.h + pad > b.y;

  function segments(pts) {
    const out = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      out.push({ a, b, len: Math.abs(a.x - b.x) + Math.abs(a.y - b.y), hor: a.y === b.y,
        box: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) } });
    }
    return out;
  }

  function placeLabels(routed, labels, nodeBoxes) {
    const segs = routed.map(segments);
    const done = [];
    labels.forEach((l, i) => {
      if (!l) return;
      let best = null, bestCost = Infinity, walked = 0;
      segs[i].forEach((s, si) => {
        const need = s.hor ? l.w : l.h;
        const tail = si === segs[i].length - 1 ? 14 : 4; // a nyílhegy maradjon szabadon
        const steps = Math.max(1, Math.floor(s.len / 12));
        for (let k = 0; k <= steps; k++) {
          const at = (s.len * k) / steps;
          const f = s.len ? at / s.len : 0;
          const cx = s.a.x + (s.b.x - s.a.x) * f, cy = s.a.y + (s.b.y - s.a.y) * f;
          const box = { x: cx - l.w / 2, y: cy - l.h / 2, w: l.w, h: l.h };
          let cost = (walked + at) * 0.35;
          const room = Math.min(at - need / 2 - 6, s.len - at - need / 2 - tail);
          if (room < 0) cost += 60 - room * 3;
          for (const b of nodeBoxes) if (hit(box, b, 3)) cost += 900;
          for (const b of done) if (hit(box, b, 3)) cost += 900;
          for (let o = 0; o < segs.length; o++) if (o !== i) for (const t of segs[o]) if (hit(box, t.box, 2)) { cost += 130; break; }
          if (cost < bestCost) { bestCost = cost; best = box; }
        }
        walked += s.len;
      });
      done.push(best);
      Object.assign(l, best);
    });
  }

  // ---- Összerakás ---------------------------------------------------------

  const TITLE_FONT = '600 22px', LABEL_FS = 13, GROUP_FONT = '600 13px';

  /** measure(szöveg, "500 14px") → szélesség képpontban. `cache` gyorsítja a húzást. */
  function layout(doc, measure, cache = {}) {
    const sizes = new Map();
    for (const n of doc.nodes) sizes.set(n.id, { ...size(n, measure), note: n.type === 'megjegyzés' });
    const labels = doc.edges.map((e) => {
      if (!e.text) return null;
      const t = wrap(e.text, `500 ${LABEL_FS}px`, 150, measure);
      return { lines: t.lines, w: even(t.w + 12), h: t.lines.length * 17 + 4, fs: LABEL_FS, lh: 17 };
    });

    const { core, coreLabels } = withoutSides(doc, labels);
    const sig = JSON.stringify([doc.meta.dir, core.nodes.map((n) => [n.id, sizes.get(n.id).w, sizes.get(n.id).h, n.group]),
      core.edges.map((e, i) => [e.from, e.to, coreLabels[i] && coreLabels[i].w, coreLabels[i] && coreLabels[i].h]), core.groups.map((g) => [g.parent, g.empty])]);
    if (cache.sig !== sig) { cache.pos = core.nodes.length ? place(core, sizes, coreLabels) : new Map(); cache.sig = sig; }

    const boxes = new Map();
    const put = (n, p) => {
      if (n.props['hely']) [p.x, p.y] = n.props['hely'].split(',').map(Number);
      boxes.set(n.id, { node: n, ...sizes.get(n.id), ...p });
    };
    for (const n of core.nodes) put(n, { ...cache.pos.get(n.id) });
    // a rögzítettek sorban, mindig a gazdájuk után; ha az útjukban van valami, kijjebb csúsznak
    for (let rest = doc.nodes.filter((n) => n.beside); rest.length;) {
      const wait = [];
      for (const n of rest) {
        const a = boxes.get(n.beside.id), s = sizes.get(n.id), { dx, dy } = n.beside;
        if (!a) { wait.push(n); continue; }
        const p = { x: a.x + dx, y: a.y + dy };
        const flat = Math.abs(dx) / (a.w + s.w) >= Math.abs(dy) / (a.h + s.h);
        const clash = () => [...boxes.values()].some((o) => Math.abs(o.x - p.x) < (o.w + s.w) / 2 + 8 && Math.abs(o.y - p.y) < (o.h + s.h) / 2 + 8);
        for (let k = 0; k < 200 && clash(); k++) { if (flat) p.x += dx < 0 ? -10 : 10; else p.y += dy < 0 ? -10 : 10; }
        put(n, p);
      }
      rest = wait;
    }

    // csoportok kerete belülről kifelé
    const frames = new Map();
    const frame = (g) => {
      if (frames.has(g.index)) return frames.get(g.index);
      let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
      const add = (x0, y0, x1, y1) => { l = Math.min(l, x0); t = Math.min(t, y0); r = Math.max(r, x1); b = Math.max(b, y1); };
      for (const id of g.nodes) { const n = boxes.get(id); add(n.x - n.w / 2, n.y - n.h / 2, n.x + n.w / 2, n.y + n.h / 2); }
      for (const c of doc.groups) if (c.parent === g.index && !c.empty) { const f = frame(c); add(f.x, f.y, f.x + f.w, f.y + f.h); }
      const tw = g.text ? measure(g.text, GROUP_FONT) : 0;
      const pad = 30, top = g.text ? 44 : pad;
      const w = Math.max(r - l + pad * 2, tw + 28);
      const f = { group: g, x: (l + r) / 2 - w / 2, y: t - top, w, h: b - t + top + pad, tw };
      frames.set(g.index, f);
      return f;
    };
    const depth = (g) => (g.parent === null ? 0 : 1 + depth(doc.groups[g.parent]));
    const groups = doc.groups.filter((g) => !g.empty).map(frame).sort((a, b) => depth(a.group) - depth(b.group));
    const titles = groups.filter((f) => f.group.text).map((f) => ({ x: f.x + 8, y: f.y + 4, w: f.tw + 12, h: 24 }));

    const routed = routeAll(boxes, doc.edges, doc.meta.dir, titles);
    placeLabels(routed, labels, [...boxes.values()].map((b) => ({ x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h })).concat(titles));

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (x, y, w = 0, h = 0) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
    for (const b of boxes.values()) grow(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
    for (const f of groups) grow(f.x, f.y, f.w, f.h);
    for (const pts of routed) for (const p of pts) grow(p.x, p.y);
    for (const l of labels) if (l) grow(l.x, l.y, l.w, l.h);
    if (x0 === Infinity) { x0 = y0 = 0; x1 = y1 = 0; }

    let title = null;
    if (doc.meta.title) {
      const t = wrap(doc.meta.title, TITLE_FONT, 620, measure);
      const h = t.lines.length * 28;
      title = { lines: t.lines, x: (x0 + x1) / 2, y: y0 - 26 - h, w: t.w, h, lh: 28 };
      grow(title.x - t.w / 2, title.y, t.w, h);
    }
    return {
      nodes: boxes, groups, title,
      edges: doc.edges.map((e, i) => ({ edge: e, pts: routed[i], label: labels[i] })),
      bbox: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
    };
  }

  FA.layout = layout;
  FA.port = port;
  FA.shapeDims = { SKEW, WAVE, CAP, INSET };
})();
