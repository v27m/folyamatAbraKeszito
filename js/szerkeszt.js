/* Az ábrán végzett módosítások visszaírása a kódba.
 *
 * Minden művelet kódot kap és kódot ad vissza. Csak az érintett sorokat írja át,
 * a többi sor (megjegyzésekkel, üres sorokkal együtt) betűre pontosan megmarad.
 */
(function () {
  'use strict';
  const FA = (globalThis.FA = globalThis.FA || {});
  const { quote } = FA;

  const props = (p) => Object.keys(FA.PROPS).filter((k) => p[k]).map((k) => ` ${k}:${p[k]}`).join('');

  function print(s) {
    switch (s.kind) {
      case 'meta': return `${s.key}: ${s.value}`;
      case 'decl': return `${s.id}${s.eq}${s.type} ${quote(s.text)}${props(s.props)}`;
      case 'group': return `csoport ${s.id ? s.id + ' ' : ''}${quote(s.text)}${props(s.props)} {`;
      case 'refs': return s.ids.join(', ');
      case 'close': return '}';
      case 'edges':
        return s.from + s.links.map((l) => ` ${l.arrow} ${l.to}${l.text ? ' ' + quote(l.text) : ''}${props(l.props)}`).join('');
    }
  }

  const line = (stmt, indent = '', comment = '') => ({ raw: indent + print(stmt) + comment, indent, comment, stmt });
  const rewrite = (rec) => { rec.raw = rec.indent + print(rec.stmt) + rec.comment; };

  // Megnyitja a kódot, lefuttatja rajta a módosítást, majd összerakja.
  // `gone`: azok az elemek, amelyeknek tényleg el kell tűnniük.
  function edit(code, fn, gone = new Set()) {
    const doc = FA.parse(code);
    const L = doc.lines;
    fn(L, doc);
    let out = L.map((r) => r.raw).join('\n');
    // Amelyik elem csak egy nyílban szerepelt, az a nyíl törlésekor is maradjon meg.
    const after = new Set(FA.parse(out).nodes.map((n) => n.id));
    const lost = doc.nodes.filter((n) => !after.has(n.id) && !gone.has(n.id));
    if (lost.length) out = append(out, lost.map((n) => print({ kind: 'decl', id: n.id, eq: ' = ', type: n.type, text: n.text, props: n.props })));
    return out;
  }
  const append = (code, rows) => code.replace(/\s*$/, (_, at) => (at ? '\n' : '')) + rows.join('\n') + '\n';

  const nodeOf = (doc, id) => doc.nodes.find((n) => n.id === id);
  const edgeOf = (doc, key) => doc.edges.find((e) => e.key === key);
  const merge = (target, changes) => {
    for (const k in changes) {
      if (changes[k] === null || changes[k] === undefined) delete target[k];
      else target[k] = changes[k];
    }
  };

  // Az elem saját sora; ha eddig csak nyílban szerepelt, most kap egyet.
  function ownLine(L, doc, node) {
    if (!node.implicit) return L.find((r) => r.stmt && r.stmt.kind === 'decl' && r.stmt.id === node.id);
    const at = L.findIndex((r) => r.stmt && (
      (r.stmt.kind === 'refs' && r.stmt.ids.includes(node.id)) ||
      (r.stmt.kind === 'edges' && (r.stmt.from === node.id || r.stmt.links.some((l) => l.to === node.id)))));
    const rec = line({ kind: 'decl', id: node.id, eq: ' = ', type: node.type, text: node.text, props: { ...node.props } }, L[at].indent);
    const s = L[at].stmt;
    if (s.kind === 'refs') {
      if (s.ids.length === 1) { rec.comment = L[at].comment; L[at] = rec; rewrite(rec); return rec; }
      s.ids = s.ids.filter((x) => x !== node.id);
      rewrite(L[at]);
    }
    L.splice(at, 0, rec);
    node.implicit = false;
    return rec;
  }

  /** Elem módosítása: changes = { text, type, props: { szín: 'kék', hely: null } } */
  function setNode(L, doc, id, changes) {
    const node = nodeOf(doc, id);
    if (!node) return;
    const rec = ownLine(L, doc, node);
    if (changes.text !== undefined) rec.stmt.text = changes.text;
    if (changes.type) rec.stmt.type = changes.type;
    if (changes.props) merge(rec.stmt.props, changes.props);
    rewrite(rec);
  }
  const setNodes = (code, changesById) => edit(code, (L, doc) => { for (const id in changesById) setNode(L, doc, id, changesById[id]); });

  const ID_BASE = { 'kezdet': 'kezdet', 'vég': 'veg', 'lépés': 'lepes', 'döntés': 'dontes', 'kézi': 'kezi', 'kör': 'kor', 'adatbázis': 'adatbazis', 'megjegyzés': 'megjegyzes' };
  function freeId(doc, base) {
    const used = new Set([...doc.nodes.map((n) => n.id), ...doc.groups.map((g) => g.id)]);
    for (let i = 1; ; i++) if (!used.has(base + i)) return base + i;
  }

  /** Új elem. `after`: melyik elem után következzen (nyíllal összekötve). → { code, id } */
  function addNode(code, { type = 'lépés', text = 'Új lépés', props: p = {}, after = null, reverse = false }) {
    let id;
    const out = edit(code, (L, doc) => {
      id = freeId(doc, ID_BASE[type] || type);
      let at, indent = '';
      const prev = after && nodeOf(doc, after);
      if (prev) {
        const rec = ownLine(L, doc, prev);
        at = L.indexOf(rec) + 1;
        indent = rec.indent;
      } else {
        // az utolsó, csoporton kívüli elem után
        const decls = L.filter((r) => r.stmt && r.stmt.kind === 'decl' && nodeOf(doc, r.stmt.id).group === null);
        if (decls.length) at = L.indexOf(decls[decls.length - 1]) + 1;
        else {
          at = L.findIndex((r) => r.stmt && r.stmt.kind !== 'meta');
          if (at < 0) at = L[L.length - 1].raw.trim() ? L.length : L.length - 1;
        }
      }
      L.splice(at, 0, line({ kind: 'decl', id, eq: ' = ', type, text, props: p }, indent));
      if (prev) insertEdge(L, reverse ? id : after, reverse ? after : id, {});
    });
    return { code: out.endsWith('\n') ? out : out + '\n', id };
  }

  function insertEdge(L, from, to, { arrow = '->', text = '', props: p = {} }) {
    const rec = line({ kind: 'edges', from, links: [{ arrow, to, text, props: p }] });
    let at = -1, depth = 0;
    L.forEach((r, i) => {
      if (!r.stmt) return;
      if (r.stmt.kind === 'group') depth++;
      else if (r.stmt.kind === 'close') depth--;
      else if (r.stmt.kind === 'edges' && depth === 0) at = i + 1;
    });
    if (at < 0) {
      at = L.length;
      while (at > 0 && !L[at - 1].raw.trim()) at--;
      L.splice(at, 0, { raw: '', indent: '', comment: '', stmt: null });
      at++;
    }
    L.splice(at, 0, rec);
  }
  const addEdge = (code, from, to, opts = {}) => edit(code, (L) => insertEdge(L, from, to, opts));

  /** Nyíl módosítása: changes = { text, arrow, props, flip } */
  function setEdge(code, key, changes) {
    return edit(code, (L, doc) => {
      const e = edgeOf(doc, key);
      if (!e) return;
      const rec = L[e.line], s = rec.stmt;
      const link = s.links[e.idx];
      if (changes.text !== undefined) link.text = changes.text;
      if (changes.arrow) link.arrow = changes.arrow;
      if (changes.props) merge(link.props, changes.props);
      if (!changes.flip) return rewrite(rec);
      replaceEdges(L, rec, s, (i) => i !== e.idx, line({ kind: 'edges', from: e.to, links: [{ ...link, to: e.from }] }, rec.indent));
    });
  }

  // Egy (láncolt) nyílsorból csak a `keep` szerinti nyilak maradnak; a lánc szakadhat.
  function replaceEdges(L, rec, s, keep, extra = null) {
    const runs = [];
    let from = s.from, run = null;
    s.links.forEach((l, i) => {
      if (keep(i, from, l.to)) {
        if (!run) runs.push((run = { kind: 'edges', from, links: [] }));
        run.links.push(l);
      } else run = null;
      from = l.to;
    });
    const rows = runs.map((r) => line(r, rec.indent));
    if (extra) rows.push(extra);
    if (rows.length) { rows[0].comment = rec.comment; rewrite(rows[0]); }
    L.splice(L.indexOf(rec), 1, ...rows);
  }

  const removeEdge = (code, key) => edit(code, (L, doc) => {
    const e = edgeOf(doc, key);
    if (e) replaceEdges(L, L[e.line], L[e.line].stmt, (i) => i !== e.idx);
  });

  function removeNodes(code, ids) {
    const gone = new Set(ids);
    return edit(code, (L) => {
      for (const rec of [...L]) {
        const s = rec.stmt;
        if (!s) continue;
        if (s.kind === 'decl' && gone.has(s.id)) L.splice(L.indexOf(rec), 1);
        else if (s.kind === 'decl' && s.props['mellett'] && gone.has(s.props['mellett'].split(',')[0])) {
          delete s.props['mellett']; // nincs már mihez igazodnia
          rewrite(rec);
        } else if (s.kind === 'refs') dropRefs(L, rec, gone);
        else if (s.kind === 'edges' && (gone.has(s.from) || s.links.some((l) => gone.has(l.to)))) {
          replaceEdges(L, rec, s, (_, from, to) => !gone.has(from) && !gone.has(to));
        }
      }
      dropEmptyGroups(L);
    }, gone);
  }

  function dropRefs(L, rec, ids) {
    const left = rec.stmt.ids.filter((x) => !ids.has(x));
    if (left.length === rec.stmt.ids.length) return;
    if (!left.length) L.splice(L.indexOf(rec), 1);
    else { rec.stmt.ids = left; rewrite(rec); }
  }

  function dropEmptyGroups(L) {
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < L.length; i++) {
        if (!L[i].stmt || L[i].stmt.kind !== 'group') continue;
        let j = i + 1;
        while (j < L.length && !L[j].stmt && !L[j].raw.trim()) j++;
        if (L[j] && L[j].stmt && L[j].stmt.kind === 'close') { L.splice(i, j - i + 1); again = true; break; }
      }
    }
  }

  function setMeta(code, key, value) {
    return edit(code, (L) => {
      const rec = L.find((r) => r.stmt && r.stmt.kind === 'meta' && r.stmt.key === key);
      if (rec) {
        if (value) { rec.stmt.value = value; rewrite(rec); } else L.splice(L.indexOf(rec), 1);
        return;
      }
      if (!value) return;
      const title = L.findIndex((r) => r.stmt && r.stmt.kind === 'meta');
      L.splice(key === 'cím' ? 0 : title + 1, 0, line({ kind: 'meta', key, value }));
    });
  }

  function setGroup(code, index, changes) {
    return edit(code, (L, doc) => {
      const rec = L[doc.groups[index].line];
      if (changes.text !== undefined) rec.stmt.text = changes.text;
      if (changes.props) merge(rec.stmt.props, changes.props);
      rewrite(rec);
    });
  }

  /** A kijelölt elemek köré új csoport. → a csoport sorszámát nem adja vissza, csak a kódot */
  function addGroup(code, ids, text = 'Új csoport') {
    return edit(code, (L, doc) => {
      const chosen = new Set(ids);
      const parents = new Set(doc.nodes.filter((n) => chosen.has(n.id)).map((n) => n.group));
      const parent = parents.size === 1 ? [...parents][0] : null;
      const closeRec = parent === null ? null : L[doc.groups[parent].close];
      const indent = closeRec ? closeRec.indent + '  ' : '';
      for (const rec of [...L]) if (rec.stmt && rec.stmt.kind === 'refs') dropRefs(L, rec, chosen);
      const rows = [
        line({ kind: 'group', id: freeId(doc, 'csoport'), text, props: {} }, indent),
        ...ids.map((id) => line({ kind: 'refs', ids: [id] }, indent + '  ')),
        line({ kind: 'close' }, indent),
      ];
      if (closeRec) L.splice(L.indexOf(closeRec), 0, ...rows);
      else {
        while (L.length && !L[L.length - 1].raw.trim()) L.pop();
        L.push({ raw: '', stmt: null }, ...rows, { raw: '', stmt: null });
      }
      dropEmptyGroups(L);
    });
  }

  /** Csoport feloldása: a keret eltűnik, a benne lévő elemek maradnak. */
  function ungroup(code, index) {
    return edit(code, (L, doc) => {
      const g = doc.groups[index];
      const open = L[g.line];
      const close = g.close === null ? null : L[g.close];
      const inner = L.slice(g.line + 1, g.close === null ? L.length : g.close);
      const known = new Set(L.filter((r) => r.stmt && r.stmt.kind === 'decl').map((r) => r.stmt.id));
      for (const rec of inner) {
        rec.indent = rec.indent.replace(/^(\t| {1,2})/, '');
        rec.raw = rec.raw.replace(/^(\t| {1,2})/, '');
        if (g.parent === null && rec.stmt && rec.stmt.kind === 'refs' && g.nodes.some((id) => rec.stmt.ids.includes(id))) {
          dropRefs(L, rec, new Set(rec.stmt.ids.filter((id) => known.has(id))));
        }
      }
      L.splice(L.indexOf(open), 1);
      if (close) L.splice(L.indexOf(close), 1);
    });
  }

  /** Elemek áthelyezése csoportba (index), vagy ki minden csoportból (null). */
  function moveToGroup(code, ids, index) {
    return edit(code, (L, doc) => {
      const chosen = new Set(ids);
      const target = index === null ? null : doc.groups[index];
      const targetClose = target && target.close !== null ? L[target.close] : null;
      if (target && !targetClose) return;
      const tops = new Map(); // elem → a legkülső csoportjának nyitó sora
      for (const id of ids) {
        const n = nodeOf(doc, id);
        if (!n.implicit) {
          let g = doc.groups.filter((x) => x.line < n.line && x.close > n.line)[0];
          if (g) tops.set(id, L[g.line]);
        }
      }
      for (const rec of [...L]) if (rec.stmt && rec.stmt.kind === 'refs') dropRefs(L, rec, chosen);
      for (const id of ids) {
        const rec = L.find((r) => r.stmt && r.stmt.kind === 'decl' && r.stmt.id === id);
        if (targetClose) {
          L.splice(L.indexOf(targetClose), 0, line({ kind: 'refs', ids: [id] }, targetClose.indent + '  '));
        } else if (rec && tops.has(id)) {
          L.splice(L.indexOf(rec), 1);
          rec.indent = '';
          rewrite(rec);
          L.splice(L.indexOf(tops.get(id)), 0, rec);
        }
      }
      dropEmptyGroups(L);
    });
  }

  /** Minden kézzel beállított hely törlése → tiszta automatikus elrendezés. */
  const clearPositions = (code) => edit(code, (L) => {
    for (const rec of L) if (rec.stmt && rec.stmt.kind === 'decl' && (rec.stmt.props['hely'] || rec.stmt.props['mellett'])) {
      delete rec.stmt.props['hely'];
      delete rec.stmt.props['mellett'];
      rewrite(rec);
    }
  });

  FA.edit = { setNodes, addNode, addEdge, setEdge, removeEdge, removeNodes, setMeta, setGroup, addGroup, ungroup, moveToGroup, clearPositions };
})();
