/* Az "ábrakód" nyelv: szövegből → adatszerkezet.
 *
 * FA.parse(kód) mindig visszaad egy kirajzolható eredményt, hibás kódra is:
 *   { meta, nodes, edges, groups, problems, lines }
 * Egy sor = egy utasítás. A `lines` tömb soronként őrzi, mi volt ott, ebből dolgozik
 * a szerkeszt.js, amikor az ábrán történt módosítást visszaírja a kódba.
 */
(function () {
  'use strict';
  const FA = (globalThis.FA = globalThis.FA || {});

  const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  // ---- Szótár -------------------------------------------------------------

  // kulcs = ahogy a kódban szerepel; alias = amit még elfogadunk (ékezet nélkül)
  const TYPES = {
    'kezdet': { szin: 'zöld', alias: 'start indulas eleje begin', leiras: 'Itt indul a folyamat' },
    'vég': { szin: 'piros', alias: 'end stop vege befejezes finish', leiras: 'Itt ér véget a folyamat' },
    'lépés': { szin: 'fehér', alias: 'step process folyamat tevekenyseg muvelet task', leiras: 'Egy elvégzendő teendő' },
    'döntés': { szin: 'sárga', alias: 'decision kerdes elagazas if', leiras: 'Kérdés, amiből több nyíl indul' },
    'adat': { szin: 'lila', alias: 'data io input output bemenet kimenet', leiras: 'Bemenő vagy kijövő adat' },
    'dokumentum': { szin: 'kék', alias: 'document doc irat', leiras: 'Papír, fájl, nyomtatvány' },
    'adatbázis': { szin: 'türkiz', alias: 'database db tarolo', leiras: 'Tárolt adatok, nyilvántartás' },
    'alfolyamat': { szin: 'kék', alias: 'subprocess subroutine reszfolyamat', leiras: 'Máshol részletezett folyamat' },
    'kézi': { szin: 'narancs', alias: 'manual kezimunka', leiras: 'Kézzel végzett művelet' },
    'kör': { szin: 'szürke', alias: 'circle connector csatlakozo', leiras: 'Kapcsolódási pont' },
    'megjegyzés': { szin: 'szürke', alias: 'note comment jegyzet', leiras: 'Magyarázat, nem lépés' },
  };

  const COLORS = {
    'fehér': { fill: '#FFFFFF', stroke: '#53656B', alias: 'white' },
    'szürke': { fill: '#E9EDEE', stroke: '#7A898F', alias: 'gray grey' },
    'kék': { fill: '#DCEAFC', stroke: '#3B78C4', alias: 'blue' },
    'türkiz': { fill: '#CFF0EE', stroke: '#1C8A86', alias: 'teal cyan turquoise' },
    'zöld': { fill: '#D7F2DC', stroke: '#36924F', alias: 'green' },
    'sárga': { fill: '#FFF1C2', stroke: '#C08F0A', alias: 'yellow' },
    'narancs': { fill: '#FFE2CB', stroke: '#D1702A', alias: 'orange narancssarga' },
    'piros': { fill: '#FCDDDA', stroke: '#C94840', alias: 'red voros' },
    'rózsaszín': { fill: '#FBDFED', stroke: '#C2508C', alias: 'pink' },
    'lila': { fill: '#E8E1FA', stroke: '#7658BF', alias: 'purple violet' },
    'barna': { fill: '#EDE0D3', stroke: '#8C643B', alias: 'brown' },
    'fekete': { fill: '#26343A', stroke: '#101C20', alias: 'black' },
  };

  const SIZES = { 'kicsi': 'small', 'normál': 'normal kozepes', 'nagy': 'large big' };
  const LINES = { 'sima': 'solid folytonos', 'szaggatott': 'dashed pontozott dotted', 'vastag': 'thick bold' };
  const DIRS = { 'le': 'down td tb lefele fentrol', 'jobbra': 'right lr balrol' };

  function table(dict, aliasOf) {
    const m = new Map();
    for (const k in dict) {
      m.set(norm(k), k);
      for (const a of aliasOf(dict[k]).split(' ')) if (a) m.set(a, k);
    }
    return m;
  }
  const typeOf = table(TYPES, (v) => v.alias);
  const colorOf = table(COLORS, (v) => v.alias);
  const sizeOf = table(SIZES, (v) => v);
  const lineOf = table(LINES, (v) => v);
  const dirOf = table(DIRS, (v) => v);

  const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  const BESIDE = /^([\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*),(-?\d+),(-?\d+)$/u;
  const POS = /^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/;

  // Tulajdonságok: név → { hol használható, hogyan kell érteni az értékét }
  const pick = (map, names) => (v) => {
    const hit = map.get(norm(v));
    return hit ? { value: hit } : { error: `Lehetséges értékek: ${names.join(', ')}.` };
  };
  const color = (v) => {
    if (HEX.test(v)) return { value: v.toLowerCase() };
    const hit = colorOf.get(norm(v));
    if (hit) return { value: hit };
    return { error: `Használható színek: ${Object.keys(COLORS).join(', ')}, vagy színkód, pl. #ffcc00.` };
  };
  const PROPS = {
    'szín': { on: 'node edge group', read: color, alias: 'color colour kitoltes' },
    'keret': { on: 'node', read: color, alias: 'border keretszin' },
    'betűszín': { on: 'node', read: color, alias: 'textcolor szovegszin' },
    'méret': { on: 'node', read: pick(sizeOf, Object.keys(SIZES)), alias: 'size' },
    'vonal': { on: 'edge', read: pick(lineOf, Object.keys(LINES)), alias: 'line style' },
    'hely': {
      on: 'node', alias: 'pos position pozicio',
      read: (v) => {
        const m = POS.exec(v);
        return m ? { value: `${Math.round(+m[1])},${Math.round(+m[2])}` } : { error: 'Így kell megadni: hely:120,80' };
      },
    },
    // egy másik elemhez rögzítve: melyikhez, mennyivel jobbra, mennyivel lejjebb
    'mellett': {
      on: 'node', alias: 'beside',
      read: (v) => (BESIDE.test(v) ? { value: v.normalize('NFC') } : { error: 'Így kell megadni: mellett:azonosító,180,0' }),
    },
  };
  const propOf = table(PROPS, (v) => v.alias);

  // ---- Segédek ------------------------------------------------------------

  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      row = next;
    }
    return row[b.length];
  }
  function closest(word, options) {
    const w = norm(word);
    let best = null, bestD = Math.max(1, Math.floor(w.length / 3)) + 0.5;
    for (const o of options) {
      const d = distance(w, norm(o));
      if (d < bestD) { best = o; bestD = d; }
    }
    return best;
  }

  const humanize = (id) => {
    const s = id.replace(/_/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  const quote = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n') + '"';

  // ---- Szavakra bontás ----------------------------------------------------

  const ID = /[\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*/uy;
  const ARROW = /<[-=]+>|↔|[-=]+>|→|--+/y;
  const PROP = /([\p{L}_]+)[ \t]*:[ \t]*([\p{L}\p{N}_.-]+,-?\d+,-?\d+|-?\d+(?:\.\d+)?[ \t]*[,;][ \t]*-?\d+(?:\.\d+)?|#?[^\s{}"#,]+)/uy;

  function tokenize(line) {
    const out = [];
    let i = 0;
    const match = (re) => { re.lastIndex = i; return re.exec(line); };
    while (i < line.length) {
      const c = line[i];
      if (/\s/.test(c)) { i++; continue; }
      const at = i;
      if (c === '#' || line.startsWith('//', i)) {
        out.push({ t: 'comment', v: line.slice(i), at, end: line.length });
        break;
      }
      if ('"„“”'.includes(c)) {
        const closers = c === '"' ? '"' : '"”“';
        let v = '', j = i + 1, closed = false;
        for (; j < line.length; j++) {
          if (line[j] === '\\' && j + 1 < line.length) {
            j++;
            v += line[j] === 'n' ? '\n' : line[j];
          } else if (closers.includes(line[j])) { closed = true; j++; break; } else v += line[j];
        }
        i = j;
        out.push({ t: 'str', v, at, end: i, open: !closed });
        continue;
      }
      let m;
      if ((m = match(ARROW))) {
        i += m[0].length;
        const v = /^<|↔/.test(m[0]) ? '<->' : /[>→]$/.test(m[0]) ? '->' : '--';
        out.push({ t: 'arrow', v, at, end: i });
        continue;
      }
      if ('={},;'.includes(c)) { i++; out.push({ t: c === ';' ? ',' : c, v: c, at, end: i }); continue; }
      if ((m = match(PROP))) {
        i += m[0].length;
        out.push({ t: 'prop', k: m[1], v: m[2].trim(), at, end: i });
        continue;
      }
      if ((m = match(ID))) { i += m[0].length; out.push({ t: 'id', v: m[0].normalize('NFC'), at, end: i }); continue; }
      i++;
      const last = out[out.length - 1];
      if (last && last.t === 'bad' && last.end === at) { last.v += c; last.end = i; } else out.push({ t: 'bad', v: c, at, end: i });
    }
    return out;
  }

  const META = /^\s*([\p{L}]+)\s*(?::\s*(.*)|(".*"))$/u;
  const metaKey = (w) => ({ cim: 'cím', title: 'cím', irany: 'irány', direction: 'irány' })[norm(w)];

  // ---- Fordítás -----------------------------------------------------------

  function parse(code) {
    const raw = code.replace(/\r\n?/g, '\n').split('\n');
    const lines = [];
    const problems = [];
    const meta = { title: '', dir: 'le' };
    const nodes = new Map();
    const edges = [];
    const groups = [];
    const stack = []; // nyitott csoportok
    const refs = []; // csoporton belüli puszta hivatkozások
    let L = 0;

    const report = (level, msg, tok) =>
      problems.push({ level, msg, line: L, at: tok ? tok.at : 0, end: tok ? tok.end : raw[L].length });
    const error = (msg, tok) => report('hiba', msg, tok);
    const warn = (msg, tok) => report('figyelem', msg, tok);

    // "szöveg" és kulcs:érték párok beolvasása tetszőleges sorrendben
    function readTail(toks, p, kind) {
      const res = { text: null, props: {}, p };
      for (; res.p < toks.length; res.p++) {
        const t = toks[res.p];
        if (t.t === 'str') {
          if (t.open) error('Hiányzik a szöveget lezáró idézőjel.', t);
          if (res.text !== null) error('Itt két szöveg van egymás után, csak egy lehet.', t);
          else res.text = t.v;
        } else if (t.t === 'prop') {
          const key = propOf.get(norm(t.k));
          if (!key) {
            const near = closest(t.k, Object.keys(PROPS));
            error(`Nincs ilyen tulajdonság: „${t.k}”.` + (near ? ` Erre gondoltál: ${near}?` : ''), t);
          } else if (!PROPS[key].on.includes(kind)) {
            warn(`A „${key}” itt nem használható.`, t);
          } else {
            const r = PROPS[key].read(t.v);
            if (r.error) error(`Nem értem ezt az értéket: „${t.v}”. ${r.error}`, t);
            else res.props[key] = r.value;
          }
        } else if (t.t === ',') {
          // a tulajdonságok közé tett vessző nem zavar
        } else break;
      }
      return res;
    }
    const leftover = (toks, p) => {
      if (p < toks.length) error(`Ezt itt nem értem: „${raw[L].slice(toks[p].at, toks[toks.length - 1].end)}”.`, { at: toks[p].at, end: toks[toks.length - 1].end });
    };

    function touch(id, tok) {
      if (!nodes.has(id)) {
        nodes.set(id, { id, type: 'lépés', text: humanize(id), props: {}, line: L, implicit: true, tok, group: null });
      }
    }

    function declare(id, tok, typeTok, tail) {
      let type = 'lépés';
      if (typeTok) {
        const hit = typeOf.get(norm(typeTok.v));
        if (hit) type = hit;
        else {
          const near = closest(typeTok.v, Object.keys(TYPES));
          error(`Nincs ilyen elemtípus: „${typeTok.v}”. ` + (near ? `Erre gondoltál: ${near}?` : `Lehet: ${Object.keys(TYPES).join(', ')}.`), typeTok);
        }
      }
      const old = nodes.get(id);
      if (old && !old.implicit) {
        error(`Már van „${id}” nevű elem (${old.line + 1}. sor). Adj neki másik azonosítót.`, tok);
        return null;
      }
      const node = {
        id, type, text: tail.text === null ? humanize(id) : tail.text, props: tail.props,
        line: L, implicit: false, group: stack.length ? stack[stack.length - 1].index : null,
      };
      // a korábbi (nyílban szereplő) első említés helyét megtartjuk a sorrendben
      nodes.set(id, node);
      return node;
    }

    for (L = 0; L < raw.length; L++) {
      const text = raw[L];
      const indent = /^\s*/.exec(text)[0];
      const rec = { raw: text, indent, comment: '', stmt: null };
      lines.push(rec);

      const mm = META.exec(text);
      const mk = mm && metaKey(mm[1]);
      if (mk) {
        let v = (mm[2] !== undefined ? mm[2] : mm[3]).trim();
        const q = /^["„“”](.*)["“”]$/.exec(v);
        if (q) v = q[1].replace(/\\(.)/g, '$1');
        rec.stmt = { kind: 'meta', key: mk, value: v };
        if (mk === 'cím') meta.title = v;
        else {
          const word = v.split(/[\s#]/)[0];
          const hit = dirOf.get(norm(word));
          if (hit) meta.dir = hit;
          else error(`Nem értem ezt az irányt: „${v}”. Lehet: le vagy jobbra.`);
        }
        continue;
      }

      let toks = tokenize(text);
      const last = toks[toks.length - 1];
      if (last && last.t === 'comment') {
        const before = toks.length > 1 ? toks[toks.length - 2].end : 0;
        rec.comment = text.slice(before);
        toks = toks.slice(0, -1);
      }
      if (!toks.length) continue;
      const [a, b] = toks;

      if (a.t === '}') {
        const g = stack.pop();
        if (!g) error('Ez a } felesleges, nincs nyitott csoport.', a);
        else { g.close = L; rec.stmt = { kind: 'close', group: g.index }; }
        leftover(toks, 1);
        continue;
      }

      if (a.t === 'id' && ['csoport', 'group'].includes(norm(a.v)) && b && (b.t === 'id' || b.t === 'str' || b.t === '{')) {
        const hasId = b.t === 'id';
        const tail = readTail(toks, hasId ? 2 : 1, 'group');
        const g = {
          index: groups.length, id: hasId ? b.v : null, text: tail.text === null ? (hasId ? humanize(b.v) : '') : tail.text,
          props: tail.props, line: L, close: null, parent: stack.length ? stack[stack.length - 1].index : null, nodes: [],
        };
        groups.push(g);
        stack.push(g);
        rec.stmt = { kind: 'group', id: g.id, text: g.text, props: g.props };
        if (!toks[tail.p] || toks[tail.p].t !== '{') error('A csoport sorának végére { kell, a csoport után pedig egy külön sorba }.', toks[tail.p] || b);
        else if (toks[tail.p + 1]) error('A { után új sorban folytasd.', toks[tail.p + 1]);
        continue;
      }

      if (a.t !== 'id') {
        error(a.t === 'arrow' ? 'A nyíl elé kell egy elem azonosítója.' : `Ezt a sort nem értem. Elem így néz ki: azonosító = lépés "Szöveg"`, a);
        continue;
      }

      if (b && b.t === 'arrow') {
        const links = [];
        let p = 1, from = a.v;
        touch(from, a);
        while (toks[p] && toks[p].t === 'arrow') {
          const arrow = toks[p].v;
          const to = toks[p + 1];
          if (!to || to.t !== 'id') { error('A nyíl után egy elem azonosítójának kell állnia.', to || toks[p]); p++; break; }
          touch(to.v, to);
          const tail = readTail(toks, p + 2, 'edge');
          const link = { arrow, to: to.v, text: tail.text || '', props: tail.props };
          edges.push({ from, to: to.v, arrow, text: link.text, props: link.props, line: L, idx: links.length, toks: [toks[p - 1] || a, to] });
          links.push(link);
          from = to.v;
          p = tail.p;
        }
        leftover(toks, p);
        if (links.length) rec.stmt = { kind: 'edges', from: a.v, links };
        continue;
      }

      if (b && (b.t === '=' || b.t === 'str' || b.t === 'prop')) {
        let p = 1, typeTok = null, eq = ' = ';
        if (b.t === '=') {
          p = 2;
          if (toks[2] && toks[2].t === 'id') { typeTok = toks[2]; p = 3; }
          else if (!toks[2]) error('Az = után az elem típusa jön, például: lépés "Szöveg"', b);
          const after = toks[2];
          eq = text.slice(a.end, after ? after.at : b.end) + (after ? '' : ' ');
        }
        const tail = readTail(toks, p, 'node');
        leftover(toks, tail.p);
        const node = declare(a.v, a, typeTok, tail);
        if (node) rec.stmt = { kind: 'decl', id: node.id, eq, type: node.type, text: node.text, props: node.props };
        continue;
      }

      // puszta azonosító(k): csoporton belül „ez is ide tartozik”
      const ids = [];
      let p = 0;
      for (; p < toks.length && (toks[p].t === 'id' || toks[p].t === ','); p++) {
        if (toks[p].t === 'id') ids.push(toks[p]);
      }
      if (p < toks.length || (ids.length > 1 && !stack.length)) {
        error('Ezt a sort nem értem. Elem: azonosító = lépés "Szöveg"  Nyíl: egyik -> másik', { at: a.at, end: toks[toks.length - 1].end });
        continue;
      }
      for (const t of ids) {
        if (stack.length) refs.push({ id: t.v, tok: t, line: L, group: stack[stack.length - 1].index });
        else touch(t.v, t);
      }
      rec.stmt = { kind: 'refs', ids: ids.map((t) => t.v) };
    }

    for (const g of stack) {
      L = g.line;
      error('Ennek a csoportnak hiányzik a lezáró } jele.');
    }

    // Hivatkozások feloldása: a puszta hivatkozás erősebb, mint az, hogy hol lett megadva.
    const groupIds = new Map(groups.filter((g) => g.id).map((g) => [g.id, g]));
    const placed = new Map();
    for (const r of refs) {
      L = r.line;
      if (!nodes.has(r.id)) touch(r.id, r.tok);
      const n = nodes.get(r.id);
      if (placed.has(r.id) && placed.get(r.id) !== r.group) warn(`„${r.id}” már egy másik csoportban van, egy elem csak egyben lehet.`, r.tok);
      else { placed.set(r.id, r.group); n.group = r.group; }
    }

    const declared = [...nodes.values()].filter((n) => !n.implicit).map((n) => n.id);
    for (const n of [...nodes.values()]) {
      if (!n.implicit) continue;
      L = n.line;
      if (groupIds.has(n.id)) {
        error(`„${n.id}” egy csoport, csoporthoz nem köthető nyíl. Kösd a benne lévő egyik elemhez.`, n.tok);
        nodes.delete(n.id);
        continue;
      }
      if (n.group === null) {
        const g = groups.filter((x) => x.line < L && (x.close === null || x.close > L)).pop();
        if (g) n.group = g.index;
      }
      const near = closest(n.id, declared);
      warn(`„${n.id}” nincs külön megadva, sima lépésként rajzolom.` + (near ? ` Nem erre gondoltál: ${near}?` : ''), n.tok);
    }
    // „mellett” feloldása; ha nem létező elemre vagy körbe mutat, nem vesszük figyelembe
    for (const n of nodes.values()) {
      n.beside = null;
      if (!n.props['mellett']) continue;
      const [, id, dx, dy] = BESIDE.exec(n.props['mellett']);
      let at = nodes.get(id), ok = !!at;
      for (const seenIds = new Set([n.id]); at && ok;) {
        if (seenIds.has(at.id)) { ok = false; break; }
        seenIds.add(at.id);
        const up = at.props['mellett'] && BESIDE.exec(at.props['mellett']);
        at = up ? nodes.get(up[1]) : null;
      }
      if (ok) n.beside = { id, dx: +dx, dy: +dy };
      else { L = n.line; warn(nodes.has(id) ? 'A „mellett” körbe mutat, ezért nem veszem figyelembe.' : `A „mellett” nem létező elemre mutat: „${id}”.`); }
    }
    const seen = new Map();
    const liveEdges = edges.filter((e) => nodes.has(e.from) && nodes.has(e.to));
    for (const e of liveEdges) {
      const k = `${e.from}>${e.to}`;
      const nth = seen.get(k) || 0;
      seen.set(k, nth + 1);
      e.key = `${k}#${nth}`;
    }

    // A sorrend számít az elrendezésnél: amerre a kódban haladunk.
    for (const n of nodes.values()) if (n.group !== null) groups[n.group].nodes.push(n.id);
    const filled = (g) => g.nodes.length > 0 || groups.some((c) => c.parent === g.index && filled(c));
    for (const g of groups) {
      g.empty = !filled(g);
      if (g.empty) { L = g.line; warn('Ebben a csoportban nincs semmi, ezért nem rajzolom ki.'); }
    }

    problems.sort((x, y) => x.line - y.line || x.at - y.at);
    return { meta, nodes: [...nodes.values()], edges: liveEdges, groups, problems, lines };
  }

  // Az AI válaszából kiveszi a kódot: ha van benne ```-blokk, abból a leghosszabbat.
  function extractCode(text) {
    const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)(?:\n[ \t]*```|$)/g)].map((m) => m[1]);
    const best = blocks.sort((a, b) => b.length - a.length)[0];
    return (best === undefined ? text : best).replace(/^\s*\n/, '').replace(/\s+$/, '') + '\n';
  }

  Object.assign(FA, { TYPES, COLORS, SIZES, LINES, DIRS, PROPS, HEX, norm, parse, tokenize, quote, extractCode, metaKey, typeOf, propOf });
})();
