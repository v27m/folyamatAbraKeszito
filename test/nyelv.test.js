const test = require('node:test');
const assert = require('node:assert/strict');
const FA = require('./betolt.js');
const errs = (d, level = 'hiba') => d.problems.filter((p) => p.level === level).map((p) => p.msg);

test('a példák és az AI-leírás példája hibátlanul lefordulnak', () => {
  const all = { ...FA.EXAMPLES, BLANK: FA.BLANK, SPEC: FA.SPEC.split('PÉLDA\n')[1] };
  for (const [name, code] of Object.entries(all)) assert.deepEqual(FA.parse(code).problems, [], name);
});

test('az AI-leírás minden típust, színt és tulajdonságot említ', () => {
  for (const w of [...Object.keys(FA.TYPES), ...Object.keys(FA.COLORS), ...Object.keys(FA.PROPS)]) assert.ok(FA.SPEC.includes(w) && FA.GUIDE.includes(w), w);
});

test('elem, tulajdonság, sortörés, megjegyzés', () => {
  const d = FA.parse('a = döntés "Első\\nsor \\"x\\"" szín: #FFcc00 hely: 10, -20 méret:nagy # komment\n// semmi');
  assert.deepEqual(d.problems, []);
  assert.deepEqual([d.nodes[0].type, d.nodes[0].text], ['döntés', 'Első\nsor "x"']);
  assert.deepEqual(d.nodes[0].props, { 'szín': '#ffcc00', 'hely': '10,-20', 'méret': 'nagy' });
});

test('ékezet nélkül, angolul és magyar idézőjellel is megy', () => {
  const d = FA.parse('Title: X\na = dontes „Kérdés” szin:kek\nb = process "B" color:red\na --> b "igen"\na=>b');
  assert.deepEqual(d.problems, []);
  assert.equal(d.meta.title, 'X');
  assert.deepEqual(d.nodes.map((n) => n.type), ['döntés', 'lépés']);
  assert.deepEqual(d.nodes.map((n) => n.props['szín']), ['kék', 'piros']);
  assert.deepEqual(d.edges.map((e) => e.key), ['a>b#0', 'a>b#1']);
});

test('láncolt nyilak saját felirattal', () => {
  const d = FA.parse('a = lépés "A"\nb = lépés "B"\nc = lépés "C"\na -> b "x" szín:kék -> c "y" -- a');
  assert.deepEqual(d.edges.map((e) => [e.from, e.to, e.text, e.arrow]), [['a', 'b', 'x', '->'], ['b', 'c', 'y', '->'], ['c', 'a', '', '--']]);
  assert.deepEqual(d.problems, []);
});

test('kötőjeles azonosító és szóköz nélküli nyíl', () => {
  const d = FA.parse('a-1 = lépés "A"\nb = lépés "B"\na-1->b');
  assert.deepEqual(d.edges.map((e) => [e.from, e.to]), [['a-1', 'b']]);
});

test('csoportok: beágyazás, puszta hivatkozás', () => {
  const d = FA.parse('x = lépés "X"\ncsoport k "Külső" szín:kék {\n  a = lépés "A"\n  csoport "Belső" {\n    b = lépés "B"\n    x\n  }\n}');
  assert.deepEqual(d.problems, []);
  assert.deepEqual(d.groups.map((g) => [g.text, g.parent, g.nodes]), [['Külső', null, ['a']], ['Belső', 0, ['x', 'b']]]);
});

test('érthető hibák, de az ábra többi része megmarad', () => {
  const d = FA.parse('a = lepesss "A"\nb = lépés "B\na -> \nx = lépés "X" szin:kekk\nx -> bb\n???\ncsoport g "G" {\n c = lépés "C"');
  const e = errs(d);
  assert.match(e[0], /Erre gondoltál: lépés/);
  assert.match(e[1], /idézőjel/);
  assert.match(e[2], /nyíl után/);
  assert.match(e[3], /Használható színek/);
  assert.match(e[4], /nem értem/);
  assert.match(e[5], /lezáró/);
  assert.match(errs(d, 'figyelem')[0], /„bb”/);
  assert.deepEqual(d.nodes.map((n) => n.id), ['a', 'b', 'x', 'bb', 'c']);
});

test('csoporthoz kötött nyíl hibát ad', () => {
  const d = FA.parse('csoport g "G" {\n a = lépés "A"\n}\nb = lépés "B"\nb -> g');
  assert.match(errs(d)[0], /csoporthoz nem köthető/);
  assert.equal(d.edges.length, 0);
  assert.equal(d.nodes.length, 2);
});

test('kód kinyerése az AI válaszából', () => {
  assert.equal(FA.extractCode('Tessék!\n```abra\ncím: X\na = lépés "A"\n```\nJó munkát!'), 'cím: X\na = lépés "A"\n');
  assert.equal(FA.extractCode('cím: X\n'), 'cím: X\n');
});
