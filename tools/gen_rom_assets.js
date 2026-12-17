/* Generate Game Boy 2bpp tile data for the real DMG ROM from the web game's textures.
   Outputs rom/tiles.h and a preview PNG in /tmp/gbtest/out/rom_tiles.png */
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
for (const f of ['js/gfx.js', 'js/assets.js', 'js/data.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
}
const MB = globalThis.MB;
const T = MB.T;
const { writePNG } = require('./fbpng.js');

// ---------- block tiles (top-down, 16x16 each -> 4 tiles of 8x8) ----------
// ROM tiles use GB color indices directly (0 lightest .. 3 darkest) for calm, readable 2D art.
const ptr = (g, x, y, v) => { if (x >= 0 && x < 16 && y >= 0 && y < 16) g[y * 16 + x] = v; };
const R = ptr;
const Rr = (g, x, y, w, h, v) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) R(g, x + i, y + j, v); };
function calmBase(base, cellSz, s, marks) {
  // base tone with sparse 2-3 px marks per cell (marks: [level, weight])
  const g = new Uint8Array(256).fill(base);
  const n = 16 / cellSz;
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    const r = MB.rnd(cx, cy, s);
    let acc = 0;
    for (const [lv, w] of marks) {
      acc += w;
      if (r < acc) {
        const px = cx * cellSz + 1 + ((MB.rnd(cx, cy, s + 1) * (cellSz - 2)) | 0);
        const py = cy * cellSz + 1 + ((MB.rnd(cx, cy, s + 2) * (cellSz - 2)) | 0);
        R(g, px, py, lv);
        if (MB.rnd(cx, cy, s + 3) > 0.4) R(g, px + 1, py, lv);
        if (MB.rnd(cx, cy, s + 4) > 0.6) R(g, px, py + 1, lv);
        break;
      }
    }
  }
  return g;
}
const rtGrass = calmBase(1, 4, 11, [[0, 0.34], [2, 0.16]]);
const rtDirt = calmBase(2, 4, 21, [[3, 0.3], [1, 0.18]]);
const rtSand = calmBase(0, 4, 31, [[1, 0.32], [2, 0.07]]);
const rtSnow = calmBase(0, 4, 41, [[1, 0.2]]);
const rtStone = (() => {
  const g = calmBase(2, 8, 51, [[1, 0.3]]);
  // a few chunky crack lines (dark 3)
  const lines = [[1, 4, 5, 0], [9, 2, 4, 1], [4, 11, 6, 0], [12, 9, 3, 1], [10, 13, 4, 0]];
  for (const [x0, y0, len, step] of lines) {
    for (let i = 0; i < len; i++) {
      const x = x0 + (step ? 0 : i), y = y0 + (step ? i : (i === 2 ? 1 : 0));
      R(g, x & 15, y & 15, 3);
    }
  }
  return g;
})();
const rtWater = (() => {
  const g = new Uint8Array(256).fill(2);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const w = Math.sin((y + Math.sin(x * 0.52) * 1.5) * 0.8);
    if (w > 0.72) R(g, x, y, 1);
    else if (w < -0.86) R(g, x, y, 3);
  }
  return g;
})();
const rtTree = (() => {
  const g = Uint8Array.from(rtGrass);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const dx = x - 7.5, dy = y - 7.5;
    const d = Math.hypot(dx, dy) + (MB.rnd(x >> 1, y >> 1, 66) - 0.5) * 1.1;
    if (d < 6.9) {
      if (d > 5.6) R(g, x, y, 3);
      else if (Math.hypot(x - 5.5, y - 5.5) < 1.6) R(g, x, y, 1);
      else if (MB.rnd(x >> 1, y >> 1, 67) > 0.74) R(g, x, y, 3);
      else R(g, x, y, 2);
    }
  }
  return g;
})();
const rtLog = (() => {
  const g = new Uint8Array(256).fill(2);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const dx = x - 7.5, dy = y - 7.5;
    const r = Math.max(Math.abs(dx), Math.abs(dy));
    let v;
    if (r > 6.2) v = 3;
    else if (r < 1.6) v = 3;
    else v = (Math.floor(r / 1.7) % 2 === 0) ? 2 : 1;
    R(g, x, y, v);
  }
  return g;
})();
const rtCobble = (() => {
  const g = new Uint8Array(256).fill(3);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const cx = x < 8 ? 0 : 8, cy = y < 8 ? 0 : 8;
    const lx = x - cx, ly = y - cy;
    const edge = lx === 0 || lx === 7 || ly === 0 || ly === 7;
    const corner = (lx === 0 || lx === 7) && (ly === 0 || ly === 7);
    if (edge && !corner) { R(g, x, y, 3); continue; }
    if (corner) { R(g, x, y, 1); continue; }
    let v = 2;
    if (lx <= 2 && ly === 1) v = 1;
    if (lx === 1 && ly === 2) v = 1;
    R(g, x, y, v);
  }
  return g;
})();
const rtCoal = (() => {
  const g = Uint8Array.from(rtStone);
  for (const [cx, cy] of [[4, 4], [11, 5], [6, 11], [12, 12]]) {
    R(g, cx, cy, 3); R(g, cx + 1, cy, 3); R(g, cx, cy + 1, 3); R(g, cx + 1, cy + 1, 3);
    R(g, cx - 1, cy, 2); R(g, cx, cy - 1, 2);
  }
  return g;
})();
const rtTable = (() => {
  const g = new Uint8Array(256).fill(2);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (x === 0 || x === 15 || y === 0 || y === 15) R(g, x, y, 3);
    else if (x === 5 || x === 10 || y === 5 || y === 10) R(g, x, y, 3);
    else {
      const cx = x < 5 ? 0 : x < 10 ? 5 : 10, cy = y < 5 ? 0 : y < 10 ? 5 : 10;
      if (x === cx + 1 && y === cy + 1) R(g, x, y, 1);
    }
  }
  return g;
})();
const rtTorch = (() => {
  const g = new Uint8Array(256).fill(2);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if ((x === 0 || x === 15) && (y === 0 || y === 15)) R(g, x, y, 3);
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d < 4.6) R(g, x, y, 1);
    if (d < 2.6) R(g, x, y, 0);
    if (y >= 7 && y <= 11 && (x === 7 || x === 8)) R(g, x, y, 3);
    if ((x === 7 || x === 8) && y === 6) R(g, x, y, 0);
  }
  return g;
})();
const rtPlank = (() => {
  const g = new Uint8Array(256).fill(1);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const row = y >> 2, ly = y & 3;
    if (ly === 3) R(g, x, y, 3);
    else if (x === (row % 2 === 0 ? 6 : 12)) R(g, x, y, 3);
    else if (ly === 0 && (x + row * 5) % 8 < 3) R(g, x, y, 0);
    else if (ly === 1 && (x + row * 3) % 9 === 4) R(g, x, y, 2);
  }
  return g;
})();
const rtBedrock = (() => {
  const g = calmBase(3, 4, 71, [[2, 0.3], [1, 0.12]]);
  return g;
})();
const BLOCK_TEX = [
  ['GRASS', rtGrass], ['DIRT', rtDirt], ['STONE', rtStone], ['SAND', rtSand],
  ['WATER', rtWater], ['SNOW', rtSnow], ['TREE', rtTree], ['LOG', rtLog],
  ['COBBLE', rtCobble], ['COAL_ORE', rtCoal], ['TABLE', rtTable],
  ['TORCH', rtTorch], ['PLANK', rtPlank], ['BEDROCK', rtBedrock],
];
const NUM_BLOCKS = BLOCK_TEX.length; // 14 -> tiles 0..55

// convert a 16x16 shade grid to 4 GB 2bpp tiles: order TL, TR, BL, BR
// mapFn(shade)->color index (0..3), default c = 3 - shade
function toTiles16(g, mapFn) {
  mapFn = mapFn || (v => v);
  const out = new Uint8Array(64);
  const sub = [[0, 0], [8, 0], [0, 8], [8, 8]];
  for (let s = 0; s < 4; s++) {
    const ox = sub[s][0], oy = sub[s][1];
    for (let row = 0; row < 8; row++) {
      let lo = 0, hi = 0;
      for (let col = 0; col < 8; col++) {
        const v = g[(oy + row) * 16 + ox + col];
        const c = mapFn(v, ox + col, oy + row);
        if (c & 1) lo |= 1 << (7 - col);
        if (c & 2) hi |= 1 << (7 - col);
      }
      out[s * 16 + row * 2] = lo;
      out[s * 16 + row * 2 + 1] = hi;
    }
  }
  return out;
}

// ---------- font tiles (8x8, 5x7 glyphs) ----------
const CHARSET = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.:->x!?+=';
const FONT_TILE_BASE = NUM_BLOCKS * 4; // 56
function fontTile(ch) {
  const g = new Uint8Array(64).fill(0); // index 0 = lightest (paper)
  const glyph = ch === ' ' ? null : (ch === 'x' ? MB.FONT['X'] : MB.FONT[ch]);
  if (glyph) {
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
      if (glyph[r] & (1 << (4 - c))) {
        // 5x7 glyph drawn at col 1..5, row 0..6, ink index 3 (darkest)
        g[(r + 0) * 8 + (c + 1)] = 3;
      }
    }
  } else if (ch === 'x') {
    // lowercase-ish x marker uses X glyph anyway (handled above)
  }
  const out = new Uint8Array(16);
  for (let row = 0; row < 8; row++) {
    let lo = 0, hi = 0;
    for (let col = 0; col < 8; col++) {
      const c = g[row * 8 + col];
      if (c & 1) lo |= 1 << (7 - col); if (c & 2) hi |= 1 << (7 - col);
    }
    out[row * 2] = lo; out[row * 2 + 1] = hi;
  }
  return out;
}

// ---------- sprites (16x16, GB sprite color idx: 0 transparent, 1 light, 2 mid, 3 dark) ----------
function spriteMap(v) { // js level -> sprite color idx (0 transparent, 1 light, 2 mid, 3 dark)
  if (v === 4) return 0;
  if (v >= 3) return 1;
  if (v === 2) return 2;
  return 3;
}
function outlineSprite(g) {
  // g: values 0..3 or 4(transparent); add level 0 outline around filled shapes
  const out = Uint8Array.from(g);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (g[y * 16 + x] !== 4) continue;
    let adj = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && nx < 16 && ny >= 0 && ny < 16 && g[ny * 16 + nx] !== 4) { adj = true; break; }
    }
    if (adj) out[y * 16 + x] = 0;
  }
  return out;
}
function drawPlayer() {
  const g = new Uint8Array(256).fill(4);
  const R = (x, y, w, h, v) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) ptr(g, x + i, y + j, v); };
  // hat
  R(4, 1, 8, 3, 2); R(3, 2, 10, 2, 2); R(5, 1, 4, 1, 3);
  R(2, 4, 12, 1, 2);
  // face
  R(4, 5, 8, 4, 3);
  ptr(g, 5, 6, 1); ptr(g, 6, 6, 1); ptr(g, 9, 6, 1); ptr(g, 10, 6, 1);
  ptr(g, 7, 8, 1); ptr(g, 8, 8, 1);
  // shirt
  R(4, 9, 8, 4, 2);
  // arms + hands
  R(2, 9, 2, 3, 2); R(12, 9, 2, 3, 2);
  R(2, 12, 2, 1, 3); R(12, 12, 2, 1, 3);
  // legs
  R(4, 13, 3, 3, 1); R(9, 13, 3, 3, 1);
  return outlineSprite(g);
}
function drawSlime() {
  const g = new Uint8Array(256).fill(4);
  const s = MB.SPRITES.slime;
  const oy = 2;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const v = s.data[y * s.w + x];
    if (v !== 4 && y + oy < 16) g[(y + oy) * 16 + x] = v;
  }
  return outlineSprite(g);
}
function drawCursor() {
  const g = new Uint8Array(256).fill(4);
  const L = 4;
  for (let i = 0; i < L; i++) {
    // corners: two-tone brackets
    for (const [cx, cy, sx, sy] of [[0, 0, 1, 1], [15, 0, -1, 1], [0, 15, 1, -1], [15, 15, -1, -1]]) {
      ptr(g, cx + sx * i, cy, i === 0 ? 3 : 2);
      ptr(g, cx, cy + sy * i, i === 0 ? 3 : 2);
    }
  }
  return g;
}
const SPRITES = [['player', drawPlayer()], ['slime', drawSlime()], ['cursor', drawCursor()]];
const SPRITE_TILE_BASE = 128;

// ---------- emit tiles.h ----------
const allTiles = [];
for (const [name, tex] of BLOCK_TEX) {
  const t = toTiles16(tex);
  for (let i = 0; i < 64; i++) allTiles.push(t[i]);
}
for (const ch of CHARSET) {
  const t = fontTile(ch);
  for (let i = 0; i < 16; i++) allTiles.push(t[i]);
}
const NUM_BG_TILES = allTiles.length / 16; // 56 + 45 = 101
const spriteTiles = [];
for (const [name, g] of SPRITES) {
  const t = toTiles16(g, spriteMap);
  for (let i = 0; i < 64; i++) spriteTiles.push(t[i]);
}

function cArray(arr, perLine) {
  let out = '';
  for (let i = 0; i < arr.length; i += perLine) {
    out += '    ' + arr.slice(i, i + perLine).join(',') + ',\n';
  }
  return out;
}
let h = '';
h += '/* Auto-generated by tools/gen_rom_assets.js — do not edit by hand. */\n';
h += '#ifndef TILES_H\n#define TILES_H\n\n';
h += '#define NUM_BLOCKS ' + NUM_BLOCKS + '\n';
h += '#define BG_TILE_COUNT ' + NUM_BG_TILES + '\n';
h += '#define FONT_TILE_BASE ' + FONT_TILE_BASE + '\n';
h += '#define SPRITE_TILE_BASE ' + SPRITE_TILE_BASE + '\n';
h += '#define SPRITE_TILE_COUNT ' + (spriteTiles.length / 16) + '\n';
h += 'static const unsigned char CHARSET[] = "' + CHARSET + '";\n';
h += '#define CHARSET_LEN ' + CHARSET.length + '\n';
h += 'static const unsigned char bg_tiles[] = {\n' + cArray(allTiles, 16) + '};\n';
h += 'static const unsigned char spr_tiles[] = {\n' + cArray(spriteTiles, 16) + '};\n';
h += '#endif\n';
fs.mkdirSync(path.join(root, 'rom'), { recursive: true });
fs.writeFileSync(path.join(root, 'rom', 'tiles.h'), h);

// ---------- preview PNG ----------
const PW = 16 * 16, PH = 16 * 12;
const fb = new Uint8Array(PW * PH).fill(3); // bright background
function blitShades(g, x0, y0, scale) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = g[y * 16 + x]; if (v === 4) continue;
    for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) fb[(y0 + y * scale + j) * PW + x0 + x * scale + i] = v;
  }
}
BLOCK_TEX.forEach(([n, tex], i) => { const conv = new Uint8Array(256); for (let k = 0; k < 256; k++) conv[k] = 3 - tex[k]; blitShades(conv, (i % 8) * 18 + 1, ((i / 8) | 0) * 18 + 1, 1); });
SPRITES.forEach(([n, g], i) => {
  // draw sprite preview on shade 2 background
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = g[y * 16 + x];
    if (v !== 4) fb[(128 + y) * PW + 10 + i * 20 + x] = v;
  }
  for (let y = 128; y < 144; y++) for (let x = 10 + i * 20 - 1; x < 10 + i * 20 + 17; x++) if (fb[y * PW + x] === 3) fb[y * PW + x] = 2;
});
writePNG('/tmp/gbtest/out/rom_tiles.png', fb, PW, PH, 3);
console.log('tiles.h written: BG tiles', NUM_BG_TILES, 'sprite tiles', spriteTiles.length / 16, 'charset len', CHARSET.length);

// ---------- world generation tables for the ROM (periodic, 64x64) ----------
function pnoise(x, y, scale, period, s) {
  // x,y in 0..63; tileable over 64px with lattice period `period` (64/scale === period)
  const fx = x / scale, fy = y / scale;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
  const h = (ix, iy) => MB.rnd(((ix % period) + period) % period, ((iy % period) + period) % period, s);
  const a = h(x0, y0), b = h(x0 + 1, y0), c = h(x0, y0 + 1), d = h(x0 + 1, y0 + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function pfbm(x, y, s, oct) {
  let amp = 1, sum = 0, norm = 0, scale = 16, period = 4;
  for (let i = 0; i < oct; i++) {
    sum += pnoise(x, y, scale, period, s + i * 13) * amp; norm += amp;
    amp *= 0.55; scale /= 2; period *= 2;
  }
  return sum / norm;
}
const height_tbl = new Uint8Array(4096), detail_tbl = new Uint8Array(4096), feature_tbl = new Uint8Array(4096);
for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
  const i = y * 64 + x;
  // elevation: periodic fbm centred near 0.5, boosted contrast
  let e = pfbm(x, y, 901, 4);
  e = Math.max(0, Math.min(1, (e - 0.18) / 0.64));
  height_tbl[i] = Math.round(e * 255);
  detail_tbl[i] = Math.round(pfbm(x, y, 955, 3) * 255);
  feature_tbl[i] = Math.round(pfbm(x, y, 977, 3) * 255);
}
let hdr = '/* Auto-generated by tools/gen_rom_assets.js — periodic world tables for the ROM. */\n#ifndef WORLDTBL_H\n#define WORLDTBL_H\n';
function cArr2(name, arr) {
  let out = 'static const unsigned char ' + name + '[] = {\n';
  for (let i = 0; i < arr.length; i += 32) out += '    ' + Array.from(arr.slice(i, i + 32)).join(',') + ',\n';
  return out + '};\n';
}
hdr += cArr2('tbl_height', height_tbl) + cArr2('tbl_detail', detail_tbl) + cArr2('tbl_feature', feature_tbl) + '#endif\n';
fs.writeFileSync(path.join(root, 'rom', 'worldtbl.h'), hdr);

// preview map of what the C code will produce, as 4x4-px-per-block image
const PMW = 64, PMH = 64;
const pm = new Uint8Array(PMW * PMH); // shade 0..3 (3 light .. 0 dark)
for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
  const i = y * 64 + x;
  const e = height_tbl[i], d = detail_tbl[i], f = feature_tbl[i];
  const h = ((e + e + e + d) >> 2);
  let shade, t;
  if (h < 72) t = 0;        // water
  else if (h < 90) t = 1;   // sand
  else if (h < 152) t = (f > 150) ? 2 : 3; // tree : grass
  else if (h < 188) t = (f > 176) ? 4 : 5; // coal : stone
  else if (h < 220) t = 6;  // snow
  else t = 5;               // peak stone
  pm[i] = [1, 2, 0, 3, 2, 1, 3][t];
}
const hh = {};
for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
  const i = y * 64 + x; const e = height_tbl[i], d = detail_tbl[i], f = feature_tbl[i];
  const h = ((e + e + e + d) >> 2);
  const k = h < 72 ? 'water' : h < 90 ? 'sand' : h < 152 ? (f > 150 ? 'tree' : 'grass') : h < 188 ? (f > 176 ? 'coal' : 'stone') : h < 220 ? 'snow' : 'peak';
  hh[k] = (hh[k] || 0) + 1;
}
console.log('ROM world table class counts:', hh);
writePNG('/tmp/gbtest/out/rom_map.png', pm, PMW, PMH, 4);
