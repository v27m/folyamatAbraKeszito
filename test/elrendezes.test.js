const test = require('node:test');
const assert = require('node:assert/strict');
const FA = require('./betolt.js');

const lay = (code) => FA.layout(FA.parse(code), FA.fakeMeasure);
const rect = (b, pad = 0) => ({ l: b.x - b.w / 2 - pad, r: b.x + b.w / 2 + pad, t: b.y - b.h / 2 - pad, b: b.y + b.h / 2 + pad });

function check(code, name) {
  const L = lay(code);
  const boxes = [...L.nodes.values()];
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    const p = rect(a), q = rect(b);
    assert.ok(p.r <= q.l || q.r <= p.l || p.b <= q.t || q.b <= p.t, `${name}: ${a.node.id} és ${b.node.id} egymáson van`);
  }));
  for (const { edge, pts } of L.edges) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      assert.ok(a.x === b.x || a.y === b.y, `${name}: ferde szakasz ${edge.key}`);
      for (const box of boxes) {
        if (box.node.id === edge.from || box.node.id === edge.to) continue;
        const r = rect(box);
        assert.ok(Math.max(a.x, b.x) <= r.l || Math.min(a.x, b.x) >= r.r || Math.max(a.y, b.y) <= r.t || Math.min(a.y, b.y) >= r.b,
          `${name}: ${edge.key} átmegy ezen: ${box.node.id}`);
      }
    }
  }
  return L;
}

test('a példákban semmi sincs egymáson, a nyilak kikerülik az elemeket', () => {
  for (const [name, code] of Object.entries(FA.EXAMPLES)) check(code, name);
});

test('véletlen ábrák, sebesség', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const types = Object.keys(FA.TYPES);
  for (let k = 0; k < 25; k++) {
    const n = 3 + rnd(20);
    let code = `irány: ${k % 2 ? 'le' : 'jobbra'}\n`;
    for (let i = 0; i < n; i++) code += `n${i} = ${types[rnd(types.length)]} "${'szó '.repeat(1 + rnd(8))}"\n`;
    for (let i = 1; i < n; i++) code += `n${rnd(i)} -> n${i}${rnd(3) ? '' : ' "igen"'}\n`;
    for (let i = 0; i < n / 4; i++) code += `n${rnd(n)} -> n${rnd(n)}\n`;
    check(code, `véletlen ${k}`);
  }
});

test('hely: felülírja a számolt pozíciót, a többi elem nem mozdul', () => {
  const code = FA.EXAMPLES['Reggeli kávé'];
  const a = lay(code), b = lay(FA.edit.setNodes(code, { bolt: { props: { 'hely': '500,40' } } }));
  assert.deepEqual([b.nodes.get('bolt').x, b.nodes.get('bolt').y], [500, 40]);
  for (const [id, n] of a.nodes) if (id !== 'bolt') assert.deepEqual([n.x, n.y], [b.nodes.get(id).x, b.nodes.get(id).y]);
});

test('szélsőséges bemenetek nem akasztják meg', () => {
  for (const code of ['', 'a', 'a -> a "x"', 'a -> b\nb -> a\na -> b', 'a = lépés ""', 'a = lépés "A" hely:0,0\nb = lépés "B" hely:5,5\na -> b',
    'csoport g "G" {\n}', `a = lépés "${'x'.repeat(300)}"`]) {
    assert.ok(FA.exportSvg(lay(code)).svg.startsWith('<svg'), code);
  }
});

test('a szöveg nem tud kódot becsempészni a képbe', () => {
  const { svg } = FA.exportSvg(lay('cím: <script>x</script>\na = lépés "<img src=x onerror=1>" szín:"><b>\na -> b "</text><script>"'));
  assert.ok(!/<script|<img|<b>/.test(svg));
});
