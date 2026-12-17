/* MINEBOY — procedural 4-shade textures (+mip chain), block/item icons, sprite art */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});

  // ---------- deterministic noise helpers ----------
  function rnd(x, y, s) {
    let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function vnoise(x, y, s) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = rnd(x0, y0, s), b = rnd(x0 + 1, y0, s), c = rnd(x0, y0 + 1, s), d = rnd(x0 + 1, y0 + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function voro(x, y, cell, s, jit) {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    let d1 = 1e9, d2 = 1e9, id = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const cx = (gx + ox) * cell + cell * 0.5 + (rnd(gx + ox, gy + oy, s) - 0.5) * cell * jit;
      const cy = (gy + oy) * cell + cell * 0.5 + (rnd(gx + ox, gy + oy, s + 1) - 0.5) * cell * jit;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const d = dx * dx + dy * dy;
      if (d < d1) { d2 = d1; d1 = d; id = (gx + ox) * 97 + (gy + oy) * 131; }
      else if (d < d2) d2 = d;
    }
    return { d1: Math.sqrt(d1), d2: Math.sqrt(d2), id };
  }
  MB.rnd = rnd; MB.vnoise2 = vnoise; MB.vnoise = vnoise;

  // ---------- texture drawing toolkit (16x16, wrapping) ----------
  function mk(fillV) { const g = new Uint8Array(256); if (fillV !== undefined) g.fill(fillV); return g; }
  function put(g, x, y, v) { g[(y & 15) * 16 + (x & 15)] = v; }
  function hline(g, x, y, len, v) { for (let i = 0; i < len; i++) put(g, x + i, y, v); }
  function vline(g, x, y, len, v) { for (let i = 0; i < len; i++) put(g, x, y + i, v); }
  function rect(g, x, y, w, h, v) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(g, x + i, y + j, v); }
  function copy(g) { return Uint8Array.from(g); }
  function blobs(g, list) { // [cx, cy, r, level, shape]
    for (const b of list) {
      const cx = b[0], cy = b[1], r = b[2], v = b[3], shape = b[4] || 0;
      const R = Math.ceil(r);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const d = shape === 1 ? Math.max(Math.abs(dx), Math.abs(dy)) : shape === 2 ? (Math.abs(dx) + Math.abs(dy)) : Math.hypot(dx, dy);
        if (d <= r + 0.15) put(g, Math.round(cx) + dx, Math.round(cy) + dy, v);
      }
    }
  }
  function jitterFill(g, zone, fn) { // fn(x,y) applied only where predicate
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = fn(x, y); if (v !== undefined) g[y * 16 + x] = v; }
  }
  function blobby(g, seeds, scale, thresh, s, lo, mid, hi, out) {
    // coarse value-noise mottle: <thresh0 -> lo, ... using two levels
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const n = vnoise(x * scale, y * scale, s) * 0.65 + vnoise(x * scale * 2.3, y * scale * 2.3, s + 1) * 0.35;
      let v = mid;
      if (n < thresh - 0.17) v = lo;
      else if (n > thresh + 0.17) v = hi;
      g[y * 16 + x] = v;
    }
  }

  // ---------- block textures ----------
  const T = {};

  // stone: clean mid grey with chunky cracks + chips
  T.stone = (() => {
    const g = mk(2);
    // cracks (dark 1)
    hline(g, 0, 3, 4, 1); put(g, 4, 4, 1); hline(g, 6, 3, 5, 1);
    hline(g, 10, 8, 5, 1); put(g, 9, 9, 1);
    hline(g, 3, 12, 6, 1); put(g, 8, 11, 1);
    vline(g, 1, 8, 4, 1);
    vline(g, 13, 12, 4, 1);
    put(g, 6, 7, 1); put(g, 7, 7, 1); put(g, 14, 4, 1); put(g, 15, 5, 1);
    put(g, 11, 13, 1); put(g, 12, 13, 1);
    // highlight chips (3)
    put(g, 2, 1, 3); put(g, 3, 1, 3); put(g, 2, 2, 3);
    put(g, 10, 1, 3); put(g, 11, 1, 3);
    put(g, 6, 5, 3); put(g, 7, 5, 3); put(g, 7, 6, 3);
    put(g, 11, 6, 3); put(g, 12, 6, 3);
    put(g, 4, 9, 3); put(g, 5, 9, 3);
    put(g, 12, 10, 3);
    put(g, 0, 14, 3); put(g, 1, 14, 3);
    put(g, 9, 14, 3); put(g, 10, 14, 3);
    return g;
  })();

  // dirt: chunky 2x2 mottle with dark pebbles
  T.dirt = (() => {
    const g = mk(2);
    blobby(g, null, 0.42, 0.5, 21, 1, 2, 2);
    // pebble specks
    const spots = [[1, 2], [3, 2], [7, 1], [12, 3], [14, 7], [2, 8], [5, 6], [9, 9], [11, 12], [6, 13], [1, 13], [13, 14], [15, 10], [4, 10]];
    for (const [x, y] of spots) { put(g, x, y, 1); if (rnd(x, y, 24) > 0.5) put(g, x + 1, y, 1); }
    const lights = [[6, 3], [10, 5], [0, 6], [8, 7], [3, 11], [12, 9]];
    for (const [x, y] of lights) put(g, x, y, 3);
    return g;
  })();

  // grass top: mid with bright tufts and dark flecks
  T.grass_top = (() => {
    const g = mk(2);
    // bright tufts (2-3 px marks)
    const tufts = [[1, 1, 2], [5, 0, 1], [9, 1, 3], [13, 2, 2], [3, 4, 1], [7, 5, 2], [12, 5, 2], [15, 7, 1], [0, 8, 2], [4, 9, 2], [9, 9, 1], [13, 10, 3], [2, 12, 1], [6, 12, 3], [11, 13, 2], [14, 14, 2], [8, 14, 1]];
    for (const [x, y, l] of tufts) {
      hline(g, x, y, l, 3);
      if ((x + y) % 2 === 0) put(g, x + 1, y + 1, 3);
    }
    // dark flecks
    for (const [x, y] of [[4, 2], [8, 4], [14, 4], [2, 7], [10, 7], [6, 10], [12, 11], [1, 14], [15, 12], [9, 15]]) put(g, x, y, 1);
    return g;
  })();

  // grass side: grass cap with jagged overhang, dirt below
  T.grass_side = (() => {
    const g = copy(T.dirt);
    for (let x = 0; x < 16; x++) {
      const ov = 3 + ((rnd(x, 0, 35) * 4) | 0); // 3..6
      for (let y = 0; y <= ov; y++) {
        // grass pattern: mostly 2 with 3 & 1 accents
        let v = 2;
        const n = vnoise(x * 0.55, y * 0.55, 31);
        if (n > 0.56) v = 3;
        if (rnd(x, y, 32) < 0.13) v = 1;
        if (y === 0 && rnd(x, 1, 36) > 0.55) v = 3;
        put(g, x, y, v);
      }
      // shadow lip below the overhang
      if (ov + 1 < 16) put(g, x, ov + 1, 1);
    }
    return g;
  })();

  // sand: bright with soft ripple lines
  T.sand = (() => {
    const g = mk(3);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const w = Math.sin((y + Math.sin(x * 0.42 + y * 0.2) * 1.2) * 0.8);
        if (w > 0.78 && ((x + y * 3) % 5 !== 0)) put(g, x, y, 2);
        if (rnd(x, y, 51) < 0.035) put(g, x, y, 2);
        if (rnd(x, y, 52) < 0.015) put(g, x, y, 1);
      }
    }
    return g;
  })();

  // gravel: small voronoi pebbles
  T.gravel = (() => {
    const g = mk(2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const v = voro(x, y, 2.9, 141, 0.72);
      if (v.d2 - v.d1 < 0.55) { put(g, x, y, 1); continue; }
      const r = rnd(v.id, 5, 143);
      put(g, x, y, r < 0.28 ? 1 : r < 0.68 ? 2 : 3);
    }
    return g;
  })();

  // cobblestone: 4x4 voronoi stones with mortar seams and highlights
  T.cobble = (() => {
    const g = mk(2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const v = voro(x, y, 4.0, 41, 0.5);
      if (v.d2 - v.d1 < 0.95) { put(g, x, y, 1); continue; }
      const r = rnd(v.id, 0, 43);
      let lv = r < 0.25 ? 2 : 3;
      if (v.d1 < 0.7) lv = 3;
      if (v.d1 > 1.75) lv = 2;
      put(g, x, y, lv);
    }
    return g;
  })();

  // oak log side: vertical bark grooves
  T.log_side = (() => {
    const g = mk(2);
    for (let x = 0; x < 16; x++) {
      const r = rnd(x, 0, 61);
      let col = 2;
      if (x % 5 === 1) col = 1;
      else if (x % 5 === 3) col = 3;
      for (let y = 0; y < 16; y++) {
        let v = col;
        if (col === 1 && rnd(x, y >> 1, 62) < 0.3) v = 2;
        if (col === 3 && rnd(x, y >> 1, 63) < 0.35) v = 2;
        if (r > 0.9 && y % 7 === 2) v = 1;
        put(g, x, y, v);
      }
    }
    // knot
    rect(g, 6, 6, 3, 3, 1); put(g, 7, 7, 0); put(g, 8, 7, 1);
    return g;
  })();

  // oak log top: growth rings
  T.log_top = (() => {
    const g = mk(2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x - 7.5, dy = y - 7.5;
      const r = Math.max(Math.abs(dx), Math.abs(dy));
      let v;
      if (r > 6.5) v = 1;
      else if (r < 1.6) v = 1;
      else if (r < 2.8) v = 3;
      else if (r < 3.9) v = 2;
      else if (r < 4.9) v = 3;
      else if (r < 5.9) v = 2;
      else v = 1;
      if (v === 2 && rnd(x, y, 65) > 0.88) v = 1;
      put(g, x, y, v);
    }
    return g;
  })();

  // planks: 4 boards with seams, joints and grain highlights
  T.planks = (() => {
    const g = mk(2);
    for (let row = 0; row < 4; row++) {
      const y0 = row * 4;
      const joint = [5, 11, 3, 9][row];
      for (let x = 0; x < 16; x++) {
        for (let ly = 0; ly < 4; ly++) {
          let v = 2;
          if (ly === 3) v = 1;
          else if (ly === 0 && (x + row * 3) % 4 !== 3) v = 3;
          if (ly < 3 && x === joint) v = 1;
          put(g, x, y0 + ly, v);
        }
      }
      // small dark grain dash
      const gx = (joint + 3 + row * 2) % 16;
      put(g, gx, y0 + 1, 1); put(g, (gx + 1) & 15, y0 + 1, 1);
    }
    return g;
  })();

  // leaves: clustered foliage clumps with holes
  T.leaves = (() => {
    const g = mk(1);
    // mid-green leaf clusters
    blobs(g, [[2, 2, 1.5, 2], [7, 1, 1.3, 2], [12, 3, 1.6, 2], [4, 6, 1.7, 2], [10, 6, 1.5, 2], [14, 10, 1.4, 2], [1, 11, 1.5, 2], [6, 12, 1.6, 2], [11, 13, 1.4, 2]]);
    // bright leaf tips
    blobs(g, [[2, 2, 0.55, 3], [12, 3, 0.55, 3], [4, 6, 0.55, 3], [10, 6, 0.45, 3], [6, 12, 0.55, 3], [14, 10, 0.45, 3]]);
    // dark gaps
    blobs(g, [[5, 3, 0.65, 0], [9, 4, 0.65, 0], [0, 7, 0.75, 0], [7, 8, 0.75, 0], [13, 6, 0.6, 0], [3, 13, 0.7, 0], [8, 11, 0.6, 0], [14, 14, 0.65, 0], [11, 1, 0.55, 0], [1, 14, 0.65, 0]]);
    return g;
  })();

  // water: calm mid-tone with wave crest highlights and a few dark troughs
  T.water = (() => {
    const g = mk(2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const w = Math.sin((y + Math.sin(x * 0.5 + 0.8) * 1.3) * 0.8 + 0.3);
      let v = 2;
      if (w > 0.52) v = 3;
      else if (w < -0.78) v = 1;
      if (v === 3 && (x + y * 3) % 7 === 0) v = 2; // break crests into dashes
      put(g, x, y, v);
    }
    return g;
  })();

  // lava: bright with dark cracks and mid blobs
  T.lava = (() => {
    const g = mk(2);
    blobby(g, null, 0.5, 0.48, 91, 1, 2, 3);
    // bright pools
    blobs(g, [[4, 4, 1.6, 3], [11, 7, 1.8, 3], [6, 12, 1.7, 3], [13, 13, 1.2, 3]]);
    // dark crust lines
    hline(g, 0, 7, 3, 0); hline(g, 8, 2, 3, 0); hline(g, 9, 10, 4, 0); put(g, 2, 10, 0); put(g, 3, 10, 0);
    return g;
  })();

  // snow: bright with soft blue-grey shading dashes
  T.snow = (() => {
    const g = mk(3);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const n = vnoise(x * 0.3, y * 0.3, 151);
      if (n < 0.3) put(g, x, y, 2);
      if (rnd(x, y, 152) < 0.03) put(g, x, y, 2);
      if (rnd(x, y, 153) < 0.012) put(g, x, y, 1);
    }
    // a couple of crisp highlight strokes
    hline(g, 2, 4, 3, 3); hline(g, 9, 10, 4, 3); hline(g, 4, 13, 2, 3);
    return g;
  })();

  // cactus: ribbed green column with spines
  T.cactus = (() => {
    const g = mk(2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let v = (x % 4 === 1) ? 1 : 2;
      if (x % 4 === 3 && y % 4 < 2) v = 3;
      if (y % 5 === 2 && x % 4 === 2) v = 3;
      if (y % 5 === 4 && x % 4 === 0) v = 1;
      put(g, x, y, v);
    }
    return g;
  })();

  // bedrock: coarse dark chunks
  T.bedrock = (() => {
    const g = mk(1);
    blobby(g, null, 0.5, 0.5, 131, 0, 1, 2);
    blobs(g, [[3, 3, 1.2, 0], [10, 5, 1.4, 2], [6, 11, 1.5, 0], [13, 12, 1.2, 2]]);
    put(g, 14, 1, 3); put(g, 1, 9, 2);
    return g;
  })();

  // crafting table top: grid
  T.table_top = (() => {
    const g = mk(2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let v = 2;
      if (x === 0 || x === 15 || y === 0 || y === 15) v = 1;
      else if (x === 5 || x === 10 || y === 5 || y === 10) v = 1;
      else {
        // subtle highlight in each cell
        const cx = x < 5 ? 0 : x < 10 ? 5 : 10, cy = y < 5 ? 0 : y < 10 ? 5 : 10;
        if (x === cx + 1 && (y === cy + 1 || y === cy + 2)) v = 3;
        else if (rnd(x, y, 111) > 0.86) v = 3;
      }
      put(g, x, y, v);
    }
    return g;
  })();

  // crafting table side: planks with a dark tool band
  T.table_side = (() => {
    const g = copy(T.planks);
    for (let x = 0; x < 16; x++) {
      put(g, x, 4, 1); put(g, x, 7, 1);
      if (x >= 2 && x <= 13) {
        put(g, x, 5, 2); put(g, x, 6, 2);
      }
    }
    // tool silhouettes (hammer + saw) in the band
    put(g, 3, 5, 3); put(g, 4, 5, 3); put(g, 4, 6, 3); put(g, 3, 6, 1);
    put(g, 7, 5, 3); put(g, 8, 5, 3); put(g, 8, 6, 3); put(g, 9, 6, 3);
    put(g, 11, 5, 3); put(g, 12, 5, 3); put(g, 11, 6, 3); put(g, 12, 6, 3);
    return g;
  })();

  // furnace: stone body with a dark mouth and embers
  T.furnace = (() => {
    const g = copy(T.stone);
    rect(g, 3, 5, 10, 10, 0);
    // border of mouth
    hline(g, 3, 5, 10, 1); vline(g, 3, 5, 10, 1); vline(g, 12, 5, 10, 1); hline(g, 3, 14, 10, 1);
    // interior
    rect(g, 4, 6, 8, 8, 0);
    // embers at bottom
    const emb = [[4, 12, 3], [5, 12, 2], [6, 13, 3], [7, 12, 2], [8, 13, 3], [9, 12, 2], [10, 12, 3], [11, 12, 2], [5, 11, 2], [8, 11, 2], [10, 11, 2]];
    for (const [x, y, v] of emb) put(g, x, y, v);
    // top lip highlight
    hline(g, 2, 4, 12, 2);
    return g;
  })();

  // glass: pale pane with diagonal glints
  T.glass = (() => {
    const g = mk(2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let v = 2;
      if (x === 0 || x === 15 || y === 0 || y === 15) v = 1;
      else {
        const d1 = (x + y) & 7, d2 = (x - y + 16) & 7;
        if (d1 === 3 || d1 === 4) v = 3;
        else if (d2 === 1) v = 3;
      }
      put(g, x, y, v);
    }
    return g;
  })();

  // ores: clean stone host + distinct 4-shade motifs
  function makeOre(kind, seed) {
    const g = copy(T.stone);
    const blobs_ = [];
    for (let i = 0; i < 4; i++) {
      blobs_.push({
        x: 3.0 + rnd(i, 1, seed) * 10.0,
        y: 3.0 + rnd(i, 2, seed) * 10.0,
        r: 1.25 + rnd(i, 3, seed) * 0.45,
      });
    }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const px = x + 0.5, py = y + 0.5;
      let out = -1;
      for (const b of blobs_) {
        const adx = Math.abs(px - b.x), ady = Math.abs(py - b.y);
        const md = Math.max(adx, ady), d = adx + ady; // d = manhattan
        if (kind === 'coal') {
          if (md <= b.r * 0.72) { out = 0; break; }
          if (Math.hypot(adx, ady) <= b.r * 1.25 && out !== 0) out = 1;
        } else if (kind === 'iron') {
          if (md <= b.r * 0.75) { out = 3; break; }
          if (Math.hypot(adx, ady) <= b.r * 1.25 && out !== 3) out = 2;
        } else if (kind === 'gold') {
          if (md <= b.r * 0.78) { out = 3; break; }
          if (Math.hypot(adx, ady) <= b.r * 1.45 && out !== 3) out = 1;
        } else { // diamond: plus-shaped gem with dark halo
          if (d <= b.r * 1.25) { out = 3; break; }
          if (d <= b.r * 2.15 && out < 0) out = 0;
        }
      }
      if (out >= 0) put(g, x, y, out);
    }
    return g;
  }
  T.coal_ore = makeOre('coal', 501);
  T.iron_ore = makeOre('iron', 502);
  T.gold_ore = makeOre('gold', 503);
  T.diamond_ore = makeOre('diamond', 504);

  // ---------- atlas + mip chain ----------
  const TEX_NAMES = Object.keys(T);
  const TEX_ID = {};
  TEX_NAMES.forEach((n, i) => { TEX_ID[n] = i; });
  const MIP_SIZES = [16, 8, 4, 2, 1];
  const MIP = [];
  {
    const a0 = new Uint8Array(TEX_NAMES.length * 256);
    TEX_NAMES.forEach((n, i) => a0.set(T[n], i * 256));
    MIP[0] = a0;
    for (let lvl = 1; lvl < 5; lvl++) {
      const prev = MIP[lvl - 1], ps = MIP_SIZES[lvl - 1], ns = MIP_SIZES[lvl];
      const arr = new Uint8Array(TEX_NAMES.length * ns * ns);
      for (let t = 0; t < TEX_NAMES.length; t++) {
        const po = t * ps * ps, no = t * ns * ns;
        for (let y = 0; y < ns; y++) for (let x = 0; x < ns; x++) {
          const a = prev[po + (y * 2) * ps + x * 2], b = prev[po + (y * 2) * ps + x * 2 + 1];
          const c = prev[po + (y * 2 + 1) * ps + x * 2], d = prev[po + (y * 2 + 1) * ps + x * 2 + 1];
          arr[no + y * ns + x] = (a + b + c + d + 2) >> 2;
        }
      }
      MIP[lvl] = arr;
    }
  }
  MB.T = T; MB.TEX_ID = TEX_ID; MB.TEX_NAMES = TEX_NAMES;
  MB.MIP = MIP; MB.MIP_SIZES = MIP_SIZES;

  // ---------- ASCII sprite parser ----------
  function ascii(rows, levelMap) {
    const h = rows.length, w = Math.max.apply(null, rows.map(r => r.length));
    const out = new Uint8Array(w * h).fill(4);
    for (let y = 0; y < h; y++) {
      const r = rows[y];
      for (let x = 0; x < r.length; x++) {
        const ch = r[x];
        if (ch === ' ' || ch === '.') out[y * w + x] = 4;
        else if (ch >= '0' && ch <= '3') out[y * w + x] = +ch;
        else if (levelMap && levelMap[ch] !== undefined) out[y * w + x] = levelMap[ch];
        else out[y * w + x] = 4;
      }
    }
    return { w, h, data: out };
  }
  function toIcon(sp) {
    const out = new Uint8Array(256).fill(4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const sx = Math.min(sp.w - 1, (x * sp.w / 16) | 0), sy = Math.min(sp.h - 1, (y * sp.h / 16) | 0);
      out[y * 16 + x] = sp.data[sy * sp.w + sx];
    }
    return out;
  }

  // ---------- isometric block icon ----------
  const ISO_RIGHT = [0, 1, 1, 2];
  const ISO_LEFT = [0, 0, 1, 1];
  function isoIcon(top, side) {
    const out = new Uint8Array(256).fill(4);
    for (let py = 0; py < 16; py++) for (let px = 0; px < 16; px++) {
      const x = px + 0.5, y = py + 0.5;
      let hit = false;
      // top rhombus T(8,1) R(15,5) B(8,9) L(1,5)
      let dx = x - 8, dy = y - 1;
      let a = (dx / 7 + dy / 4) / 2, b = (dy / 4 - dx / 7) / 2;
      if (a >= 0 && a < 1 && b >= 0 && b < 1) {
        const tx = Math.min(15, (a * 16) | 0), ty = Math.min(15, (b * 16) | 0);
        out[py * 16 + px] = top[ty * 16 + tx];
        hit = true;
      }
      if (!hit) {
        dx = x - 1; dy = y - 5;
        if (dx >= 0 && dx < 7) {
          const ll = dx / 7, yy = dy - ll * 4;
          if (yy >= 0 && yy < 6) {
            const tx = Math.min(15, (ll * 16) | 0), ty = Math.min(15, (yy / 6 * 16) | 0);
            out[py * 16 + px] = ISO_LEFT[side[ty * 16 + tx]];
            hit = true;
          }
        }
      }
      if (!hit) {
        dx = x - 8; dy = y - 9;
        if (dx >= 0 && dx < 7) {
          const ll = dx / 7, yy = dy + ll * 4;
          if (yy >= 0 && yy < 6) {
            const tx = Math.min(15, (ll * 16) | 0), ty = Math.min(15, (yy / 6 * 16) | 0);
            out[py * 16 + px] = ISO_RIGHT[side[ty * 16 + tx]];
          }
        }
      }
    }
    return out;
  }
  MB.isoIcon = isoIcon;

  // ---------- item ASCII sprites ----------
  const ITEM_SPRITES = {
    stick: [
      '                ',
      '                ',
      '            00  ',
      '           0230 ',
      '          0230  ',
      '         0230   ',
      '        0230    ',
      '       0230     ',
      '      0230      ',
      '     0230       ',
      '    0230        ',
      '   0230         ',
      '   230          ',
      '  00            ',
      '                ',
      '                ',
    ],
    coal: [
      '                ',
      '                ',
      '     00000      ',
      '   001111100    ',
      '  01122211110   ',
      ' 0112222211110  ',
      ' 0122223222110  ',
      ' 0122233222210  ',
      ' 0112222222110  ',
      '  01122211110   ',
      '   001111100    ',
      '     00000      ',
      '                ',
      '                ',
      '                ',
      '                ',
    ],
    raw_iron: [
      '                ',
      '                ',
      '     11111      ',
      '   122222221    ',
      '  12233222221   ',
      ' 1223332222221  ',
      ' 1233222222221  ',
      ' 1222222222211  ',
      ' 122222222221   ',
      '  122222221     ',
      '   1122111      ',
      '     111        ',
      '                ',
      '                ',
      '                ',
      '                ',
    ],
    iron_ingot: [
      '                ',
      '                ',
      '                ',
      '    111111111   ',
      '   13333333331  ',
      '  1333333333331 ',
      ' 12222222222221 ',
      ' 1222222222221  ',
      ' 122222222221   ',
      ' 11111111111    ',
      '                ',
      '                ',
      '                ',
      '                ',
      '                ',
      '                ',
    ],
    gold: [
      '                ',
      '                ',
      '                ',
      '                ',
      '     111111     ',
      '    13333331    ',
      '   1333333331   ',
      '   1333233331   ',
      '   1333333331   ',
      '    12222221    ',
      '     111111     ',
      '                ',
      '                ',
      '                ',
      '                ',
      '                ',
    ],
    diamond: [
      '                ',
      '                ',
      '      000       ',
      '     03330      ',
      '    0333330     ',
      '   033333330    ',
      '  03333333330   ',
      '  03323333230   ',
      '   033333330    ',
      '    0333330     ',
      '     03330      ',
      '      000       ',
      '                ',
      '                ',
      '                ',
      '                ',
    ],
    apple: [
      '                ',
      '        11      ',
      '       11       ',
      '    0000000     ',
      '   022222220    ',
      '  02332222220   ',
      '  02322222220   ',
      '  02222222220   ',
      '  02222222220   ',
      '  02222222220   ',
      '   022222220    ',
      '    0022200     ',
      '      000       ',
      '                ',
      '                ',
      '                ',
    ],
    raw_pork: [
      '                ',
      '                ',
      '                ',
      '    00000000    ',
      '  002222222200  ',
      ' 02333333333320 ',
      ' 02333333333320 ',
      ' 02222222222220 ',
      ' 02222222222220 ',
      ' 01111111111110 ',
      '  011111111100  ',
      '   00000000     ',
      '                ',
      '                ',
      '                ',
      '                ',
    ],
    cooked_pork: [
      '                ',
      '                ',
      '                ',
      '    00000000    ',
      '  002222222200  ',
      ' 01222222222210 ',
      ' 01332222122210 ',
      ' 01222222222210 ',
      ' 01122222222110 ',
      ' 01111111111110 ',
      '  001111111100  ',
      '   00000000     ',
      '                ',
      '                ',
      '                ',
      '                ',
    ],
    golden_apple: [
      '        3       ',
      '       33       ',
      '    0000000     ',
      '   033333330    ',
      '  03333233330   ',
      '  03333333330   ',
      '  03333333330   ',
      '  03333333330   ',
      '  03333333330   ',
      '   033333330    ',
      '    0033300     ',
      '      000       ',
      '                ',
      '                ',
      '                ',
      '                ',
    ],
  };
  const ITEM_ICONS = {};
  for (const k in ITEM_SPRITES) ITEM_ICONS[k] = toIcon(ascii(ITEM_SPRITES[k]));
  MB.ITEM_ICONS = ITEM_ICONS;

  // ---------- procedural tool icons (pickaxe / sword) ----------
  function distSeg(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, wx = px - ax, wy = py - ay;
    let t = (wx * vx + wy * vy) / (vx * vx + vy * vy);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = wx - vx * t, dy = wy - vy * t;
    return Math.hypot(dx, dy);
  }
  const TOOL_PALETTES = {
    wood: { gb: 2, gh: 3, hb: 2, hh: 3, out: 0 },
    stone: { gb: 1, gh: 2, hb: 3, hh: 2, out: 0 },
    iron: { gb: 1, gh: 3, hb: 3, hh: 3, out: 0 },
    diamond: { gb: 1, gh: 2, hb: 3, hh: 3, out: 0 },
  };
  function makeToolIcon(kind, tier) {
    const part = new Uint8Array(256); // 1 grip, 2 head
    function seg(ax, ay, bx, by, r, p) {
      for (let py = 0; py < 16; py++) for (let px = 0; px < 16; px++) {
        if (distSeg(px + 0.5, py + 0.5, ax, ay, bx, by) <= r) part[py * 16 + px] = p;
      }
    }
    if (kind === 'pick') {
      seg(2.6, 13.4, 9.8, 6.2, 0.9, 1);
      let prev = null;
      for (let i = -7; i <= 7; i++) {
        const t = (i / 7) * 4.4;
        const c = 1.35 - 0.1 * t * t;
        const px_ = 10.0 + 0.7071 * t + 0.7071 * c;
        const py_ = 5.6 + 0.7071 * t - 0.7071 * c;
        if (prev) seg(prev[0], prev[1], px_, py_, 0.95, 2);
        seg(px_, py_, px_, py_, 0.95, 2);
        prev = [px_, py_];
      }
    } else {
      seg(5.4, 10.6, 12.9, 3.1, 1.0, 2);
      seg(12.9, 3.1, 13.4, 2.6, 0.6, 2);
      seg(3.9, 9.3, 6.9, 12.3, 0.9, 1);
      seg(2.7, 13.3, 4.9, 11.1, 0.82, 1);
      seg(2.1, 13.9, 2.1, 13.9, 1.05, 1);
    }
    const pal = TOOL_PALETTES[tier];
    const out = new Uint8Array(256).fill(4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (part[y * 16 + x]) continue;
      let adj = false;
      if (x > 0 && part[y * 16 + x - 1]) adj = true;
      if (x < 15 && part[y * 16 + x + 1]) adj = true;
      if (y > 0 && part[(y - 1) * 16 + x]) adj = true;
      if (y < 15 && part[(y + 1) * 16 + x]) adj = true;
      if (adj) out[y * 16 + x] = pal.out;
    }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const p = part[y * 16 + x];
      if (!p) continue;
      const rim = y === 0 || part[(y - 1) * 16 + x] === 0;
      let v;
      if (p === 1) v = rim ? pal.gh : pal.gb;
      else v = rim ? pal.hh : pal.hb;
      if (tier === 'iron' && p === 2 && !rim) v = 3;
      if (tier === 'diamond' && p === 2 && ((x + y) % 5 === 0) && !rim) v = 2;
      out[y * 16 + x] = v;
    }
    if (tier === 'wood') {
      for (let y = 1; y < 16; y++) for (let x = 1; x < 16; x++) {
        if (part[y * 16 + x] === 2 && (x + y * 3) % 7 === 0) out[y * 16 + x] = 2;
      }
    }
    return out;
  }
  MB.makeToolIcon = makeToolIcon;

  // ---------- world sprites (billboards) ----------
  const SPR = {};
  SPR.torch = ascii([
    '                ',
    '       2        ',
    '      323       ',
    '     33333      ',
    '     33333      ',
    '      333       ',
    '      121       ',
    '       1        ',
    '      131       ',
    '      121       ',
    '      121       ',
    '      121       ',
    '      121       ',
    '      121       ',
    '      121       ',
    '      101       ',
  ]);
  SPR.pig = ascii([
    '                ',
    '  00       00   ',
    ' 0220     0220  ',
    ' 0220     0220  ',
    '  011111111110  ',
    ' 01333333333310 ',
    ' 01333333333310 ',
    ' 013300333003310',
    ' 01333333333310 ',
    ' 01333220023310 ',
    ' 01333220023310 ',
    ' 01333333333310 ',
    '  011111111110  ',
    '   0000000000   ',
    '                ',
    '                ',
  ]);
  SPR.zombie = ascii([
    '                ',
    '  000000000000  ',
    '  022222222220  ',
    '  022222222220  ',
    '  020022220020  ',
    '  022222222220  ',
    '  022000000220  ',
    '  022222222220  ',
    '   0000000000   ',
    '   0111111110   ',
    '0220111111110220',
    '0220111111110220',
    '0220111111110220',
    '0220111111110220',
    '0220111111110220',
    '0000111111110000',
    '   0110  0110   ',
    '   0110  0110   ',
    '   0110  0110   ',
    '   0110  0110   ',
    '   0110  0110   ',
    '   0110  0110   ',
    '   0110  0110   ',
    '   0000  0000   ',
  ]);
  SPR.slime = ascii([
    '                ',
    '     000000     ',
    '   0033333300   ',
    '  033333333330  ',
    ' 03333333333330 ',
    ' 03330333303330 ',
    ' 03333333333330 ',
    ' 03333000033330 ',
    ' 02222222222220 ',
    '  0222222222220 ',
    '   00222222200  ',
    '     0000000    ',
  ]);
  MB.SPRITES = SPR;
  MB.ascii = ascii;
})();
