/* Node smoke test for world generation/lighting/save (run: node tools/worldtest.js) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
for (const f of ['js/gfx.js', 'js/assets.js', 'js/data.js', 'js/world.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
}
const MB = globalThis.MB;
for (const [bits, seed] of [[7, 12345], [8, 12345]]) {
  const t0 = Date.now();
  const w = new MB.World(seed, bits).generate();
  const ms = Date.now() - t0;
  const B = MB.B;
  const counts = {};
  for (let i = 0; i < w.data.length; i++) counts[MB.BLOCKS[w.data[i]].name] = (counts[MB.BLOCKS[w.data[i]].name] || 0) + 1;
  console.log(`\nbits=${bits} (${w.WX}x${w.WZ}x${w.WY}) seed=${seed} gen ${ms}ms spawn=`, w.spawn);
  const names = Object.keys(counts).sort();
  console.log(names.map(n => `${n}:${counts[n]}`).join(' '));
  // height stats
  let minH = 99, maxH = 0, sum = 0, land = 0, n = 0;
  for (let i = 0; i < w.heightMap.length; i++) {
    const h = w.heightMap[i]; minH = Math.min(minH, h); maxH = Math.max(maxH, h); sum += h; n++;
    if (h > w.sea) land++;
  }
  console.log('height min/avg/max:', minH, (sum / n).toFixed(1), maxH, 'land%:', (100 * land / n).toFixed(1));
  // light stats
  let skyLit = 0, blkLit = 0, zeroLit = 0;
  for (let i = 0; i < w.data.length; i++) {
    if (w.sky[i] > 0) skyLit++;
    if (w.blk[i] > 0) blkLit++;
    if (MB.BLOCKS[w.data[i]].solid && w.sky[i] === 0 && w.blk[i] === 0) zeroLit++;
  }
  console.log('skyLit', skyLit, 'blkLit', blkLit, 'solidDark', zeroLit);
  const t1 = Date.now();
  const enc = w.encode();
  const t2 = Date.now();
  const w2 = MB.World.decode(enc, bits, seed);
  const t3 = Date.now();
  let same = true;
  for (let i = 0; i < w.data.length; i++) if (w.data[i] !== w2.data[i]) { same = false; break; }
  console.log('save b64 len', enc.length, 'encode', t2 - t1, 'ms decode+light', t3 - t2, 'ms same=', same);
  // local edit relight timing
  const sp = w.spawn;
  const sx = Math.floor(sp.x), sz = Math.floor(sp.z), sy = Math.floor(sp.y) + 3;
  const t4 = Date.now();
  w.setBlock(sx, sy, sz, B.TORCH);
  const t5 = Date.now();
  w.setBlock(sx, sy, sz, 0);
  const t6 = Date.now();
  console.log('torch place relight', t5 - t4, 'ms remove', t6 - t5, 'ms');
}
