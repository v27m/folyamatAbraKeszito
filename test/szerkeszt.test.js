const test = require('node:test');
const assert = require('node:assert/strict');
const FA = require('./betolt.js');
const E = FA.edit;

const CODE = `cím: T

# elemek
a   = lépés "A"   # fontos
b = döntés "B" szín:kék
c = vég "C"

a -> b "x" -> c "y" # lánc
`;

test('elem módosítása csak a saját sorát írja át', () => {
  const out = E.setNodes(CODE, { a: { text: 'Új "A"', props: { 'hely': '10,20' } } });
  assert.equal(out, CODE.replace('lépés "A"   #', 'lépés "Új \\"A\\"" hely:10,20   #'));
  assert.equal(E.clearPositions(out), CODE.replace('"A"', '"Új \\"A\\""'));
});

test('csak nyílban szereplő elem saját sort kap', () => {
  assert.equal(E.setNodes('x -> y\n', { y: { type: 'vég' } }), 'y = vég "Y"\nx -> y\n');
});

test('nyíl módosítása, megfordítása, törlése láncban', () => {
  assert.match(E.setEdge(CODE, 'b>c#0', { text: 'z', props: { 'vonal': 'vastag' } }), /a -> b "x" -> c "z" vonal:vastag # lánc/);
  assert.match(E.setEdge(CODE, 'a>b#0', { flip: true }), /b -> c "y" # lánc\nb -> a "x"\n/);
  assert.match(E.removeEdge(CODE, 'a>b#0'), /\nb -> c "y" # lánc\n$/);
});

test('elem törlése a nyilaival együtt, a többi megmarad', () => {
  const out = E.removeNodes(CODE, ['b']);
  const d = FA.parse(out);
  assert.deepEqual(d.nodes.map((n) => n.id), ['a', 'c']);
  assert.equal(d.edges.length, 0);
  // a csak nyílban szereplő szomszéd nem tűnhet el
  assert.deepEqual(FA.parse(E.removeNodes('x -> y -> z', ['y'])).nodes.map((n) => n.id), ['x', 'z']);
});

test('új elem egy másik után, összekötve', () => {
  const { code, id } = E.addNode(CODE, { type: 'adat', text: 'Új', after: 'b' });
  assert.equal(id, 'adat1');
  assert.match(code, /b = döntés "B" szín:kék\nadat1 = adat "Új"\nc = vég/);
  assert.match(code, /# lánc\nb -> adat1\n$/);
  const empty = E.addNode('', {});
  assert.deepEqual(FA.parse(empty.code).problems, []);
  assert.equal(FA.parse(empty.code).nodes.length, 1);
});

test('csoportosítás, áthelyezés, feloldás', () => {
  let code = E.addGroup(CODE, ['a', 'b']);
  let d = FA.parse(code);
  assert.deepEqual(d.problems, []);
  assert.deepEqual(d.groups[0].nodes, ['a', 'b']);
  code = E.moveToGroup(code, ['a'], null);
  code = E.moveToGroup(code, ['c'], 0);
  d = FA.parse(code);
  assert.deepEqual(d.groups[0].nodes, ['b', 'c']);
  assert.deepEqual(d.problems, []);
  d = FA.parse(E.ungroup(code, 0));
  assert.equal(d.groups.length, 0);
  assert.equal(d.nodes.length, 3);
  assert.deepEqual(d.problems, []);
});

test('csoportban megadott elem kivétele, üres csoport eltűnése', () => {
  const code = 'csoport g "G" {\n  a = lépés "A"\n}\n';
  assert.equal(E.moveToGroup(code, ['a'], null), 'a = lépés "A"\n');
  assert.equal(FA.parse(E.removeNodes(code, ['a'])).groups.length, 0);
});

test('cím és irány', () => {
  assert.match(E.setMeta(CODE, 'cím', 'Más'), /^cím: Más\n/);
  assert.match(E.setMeta(CODE, 'irány', 'jobbra'), /^cím: T\nirány: jobbra\n/);
  assert.match(E.setMeta('a -> b', 'cím', 'X'), /^cím: X\na -> b/);
});

test('mellé rögzített elem: a gazda törlésekor és rendezéskor elengedi', () => {
  const code = 'a = lépés "A"\nb = lépés "B" mellett:a,200,0\na -> b\n';
  assert.deepEqual(FA.parse(code).problems, []);
  assert.equal(E.clearPositions(code), code.replace(' mellett:a,200,0', ''));
  assert.equal(E.removeNodes(code, ['a']), 'b = lépés "B"\n');
  assert.equal(FA.parse('a = lépés "A" mellett:b,1,1\nb = lépés "B" mellett:a,1,1\nc = lépés "C" mellett:x,1,1').problems.length, 3);
});
