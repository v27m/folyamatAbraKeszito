// A böngészőben <script>-ként betöltött fájlok betöltése Node alatt.
globalThis.dagre = require('../vendor/dagre.min.js');
for (const f of ['nyelv', 'szerkeszt', 'elrendezes', 'rajz', 'ai']) require(`../js/${f}.js`);
module.exports = globalThis.FA;
// durva becslés a szöveg szélességére (a böngésző a valódi betűkkel mér)
module.exports.fakeMeasure = (s, font) => s.length * parseInt(font.split(' ')[1], 10) * 0.56;
