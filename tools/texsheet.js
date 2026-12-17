/* Dump all block textures, item icons and mob sprites into one PNG sheet for inspection. */
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
for (const f of ['js/gfx.js', 'js/assets.js', 'js/data.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
}
const { writePNG } = require('./fbpng.js');
const MB = globalThis.MB;
const W = 16 * 12, H = 16 * 12; // 12x12 tiles of 16px
const fb = new Uint8Array(W * H).fill(3);
function blit(data, tw, th, x, y, sw, sh) {
  for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
    const sx = Math.min(tw - 1, (i * tw / sw) | 0), sy = Math.min(th - 1, (j * th / sh) | 0);
    const v = data[sy * tw + sx];
    if (v !== 4 && x + i >= 0 && x + i < W && y + j >= 0 && y + j < H) fb[(y + j) * W + x + i] = v;
  }
}
let i = 0;
for (const name of MB.TEX_NAMES) {
  blit(MB.T[name], 16, 16, (i % 8) * 16 + 4, ((i / 8) | 0) * 16 + 4, 16, 16);
  i++;
}
// mip levels of stone/grass/cobble row below
let row = 5;
for (const name of ['stone', 'dirt', 'grass_top', 'grass_side', 'cobble', 'planks', 'leaves', 'water']) {
  const t = MB.TEX_ID[name];
  for (let lvl = 0; lvl < 5; lvl++) {
    const s = MB.MIP_SIZES[lvl];
    const m = MB.MIP[lvl].subarray(t * s * s, (t + 1) * s * s);
    blit(m, s, s, 4 + MB.TEX_NAMES.indexOf(name) % 8 * 16 + (lvl % 2) * 0, 4 + row * 16 + ((lvl / 2) | 0) * 8, 8, 8);
  }
}
// icons row 7-8
let k = 0;
for (const id of MB.ITEM_ORDER) {
  const ic = MB.ICONS[id];
  if (!ic) continue;
  const x = 4 + (k % 12) * 16, y = 4 + (8 + ((k / 12) | 0)) * 16;
  fb.fill(2, y * W + x, y * W + x + 16);
  for (let j = 0; j < 16; j++) fb.fill(2, (y + j) * W + x, (y + j) * W + x + 16);
  blit(ic, 16, 16, x, y, 16, 16);
  k++;
}
// mob sprites bottom rows
const names = ['pig', 'zombie', 'slime', 'torch'];
let mx = 4;
for (const n of names) {
  const s = MB.SPRITES[n];
  for (let j = 0; j < s.h; j++) for (let i2 = 0; i2 < s.w; i2++) {
    const v = s.data[j * s.w + i2];
    if (v !== 4) fb[(4 + 11 * 16 + j) * W + mx + i2] = v;
  }
  mx += s.w + 8;
}
writePNG('/tmp/gbtest/out/texsheet.png', fb, W, H, 3);
// big texture-only sheet 6 cols x 4 rows at 8x
{ const cols=6, rows=4, pad=2, cell=20; const TW=cols*cell, TH=rows*cell; const fb2=new Uint8Array(TW*TH).fill(3); MB.TEX_NAMES.forEach((name, idx) => { const ox=(idx%cols)*cell+pad, oy=((idx/cols)|0)*cell+pad; const t=MB.T[name]; for(let y=0;y<16;y++)for(let x=0;x<16;x++) fb2[(oy+y)*TW+ox+x]=t[y*16+x]; }); writePNG('/tmp/gbtest/out/textures_big.png', fb2, TW, TH, 6); }
console.log('wrote sheet', MB.TEX_NAMES.join(', '));
