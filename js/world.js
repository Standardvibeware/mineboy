/* MINEBOY — voxel world: generation, sky/block lighting, RLE save, targeting raycast */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});
  const WY = 64;
  const SEA = 20;

  function h2(x, y, s) {
    let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function h3(x, y, z, s) {
    let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function vn2(x, y, s) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = h2(x0, y0, s), b = h2(x0 + 1, y0, s), c = h2(x0, y0 + 1, s), d = h2(x0 + 1, y0 + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function vn3(x, y, z, s) {
    const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
    const fx = x - x0, fy = y - y0, fz = z - z0;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    const c000 = h3(x0, y0, z0, s), c100 = h3(x0 + 1, y0, z0, s);
    const c010 = h3(x0, y0 + 1, z0, s), c110 = h3(x0 + 1, y0 + 1, z0, s);
    const c001 = h3(x0, y0, z0 + 1, s), c101 = h3(x0 + 1, y0, z0 + 1, s);
    const c011 = h3(x0, y0 + 1, z0 + 1, s), c111 = h3(x0 + 1, y0 + 1, z0 + 1, s);
    const x00 = c000 + (c100 - c000) * u, x10 = c010 + (c110 - c010) * u;
    const x01 = c001 + (c101 - c001) * u, x11 = c011 + (c111 - c011) * u;
    const y0_ = x00 + (x10 - x00) * v, y1_ = x01 + (x11 - x01) * v;
    return y0_ + (y1_ - y0_) * w;
  }
  function fbm2(x, y, s, oct) {
    let amp = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += vn2(x, y, s + i * 17) * amp; norm += amp;
      amp *= 0.5; x *= 2.03; y *= 2.03;
    }
    return sum / norm;
  }
  function smoothstep(a, b, x) {
    let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }
  MB.noise = { h2, h3, vn2, vn3, fbm2, smoothstep };

  class World {
    constructor(seed, bits) {
      this.seed = (seed >>> 0) || 1;
      this.bits = bits || 8;
      this.WX = 1 << this.bits;
      this.WZ = 1 << this.bits;
      this.WY = WY;
      this.sea = SEA;
      const size = 1 << (2 * this.bits + 6);
      this.size = size;
      this.data = new Uint8Array(size);
      this.sky = new Uint8Array(size);
      this.blk = new Uint8Array(size);
      this.biome = new Uint8Array(this.WX * this.WZ);
      this.spawn = { x: this.WX / 2 + 0.5, y: 40, z: this.WZ / 2 + 0.5, yaw: 0.6 };
      this._buckets = null;
    }
    idx(x, y, z) { return x | (z << this.bits) | (y << (2 * this.bits)); }
    inBounds(x, y, z) { return x >= 0 && x < this.WX && z >= 0 && z < this.WZ && y >= 0 && y < WY; }
    get(x, y, z) {
      if (y < 0 || y >= WY || x < 0 || x >= this.WX || z < 0 || z >= this.WZ) return 0;
      return this.data[x | (z << this.bits) | (y << (2 * this.bits))];
    }
    // solid for collision purposes (out-of-bounds walls are solid)
    solidAt(x, y, z) {
      if (x < 0 || x >= this.WX || z < 0 || z >= this.WZ || y < 0) return true;
      if (y >= WY) return false;
      return MB.IS_SOLID[this.data[x | (z << this.bits) | (y << (2 * this.bits))]] === 1;
    }
    topSolidY(x, z) {
      for (let y = WY - 1; y >= 0; y--) {
        const b = this.get(x, y, z);
        if (b && MB.IS_SOLID[b]) return y;
      }
      return -1;
    }

    // ---------------- generation ----------------
    generate() {
      const B = MB.B, WX = this.WX, WZ = this.WZ, bits = this.bits, s1 = bits, s2 = bits * 2;
      const mask = WX - 1;
      const data = this.data, biome = this.biome;
      const seed = this.seed;

      // 1) heightmap + biome map
      const hm = new Uint8Array(WX * WZ);
      for (let z = 0; z < WZ; z++) {
        for (let x = 0; x < WX; x++) {
          const cont = fbm2(x * 0.0085, z * 0.0085, seed + 1, 4);
          const ridge = fbm2(x * 0.021, z * 0.021, seed + 2, 3);
          const hills = fbm2(x * 0.055, z * 0.055, seed + 3, 2);
          const temp = fbm2(x * 0.019 + 13.1, z * 0.019 + 7.7, seed + 4, 3);
          const humid = fbm2(x * 0.022 + 91.1, z * 0.022 - 44.9, seed + 5, 2);
          const land = smoothstep(0.36, 0.60, cont);
          const mount = smoothstep(0.55, 0.76, cont) * smoothstep(0.40, 0.68, ridge);
          let h = 12 + land * 15 + (hills - 0.5) * 10 * land + mount * 30 + (ridge - 0.5) * 4;
          h = Math.round(h);
          if (h < 2) h = 2; if (h > 58) h = 58;
          hm[z * WX + x] = h;
          let b = 0; // 0 plains, 1 forest, 2 desert, 3 snow, 4 mountain
          if (temp > 0.565 && humid < 0.57) b = 2;
          else if (temp < 0.42) b = 3;
          else if (humid > 0.53) b = 1;
          if (h > 40) b = 4;
          biome[z * WX + x] = b;
        }
      }

      // 2) fill terrain columns
      for (let z = 0; z < WZ; z++) {
        for (let x = 0; x < WX; x++) {
          const zi = z * WX + x;
          const h = hm[zi], b = biome[zi];
          data[0 | (z << s1) | (0 << s2)] = B.BEDROCK;
          let top = B.GRASS, filler = B.DIRT, fillerDepth = 3;
          if (h < SEA - 2) {
            top = h >= SEA - 4 ? B.SAND : ((h2(x >> 2, z >> 2, seed + 9) > 0.5) ? B.GRAVEL : B.SAND);
            filler = top; fillerDepth = 2;
          } else if (h <= SEA + 1 && b !== 3) {
            top = B.SAND; filler = B.SAND; fillerDepth = 3;
          } else if (b === 2) {
            top = B.SAND; filler = B.SAND; fillerDepth = 4;
          } else if (b === 3) {
            top = B.SNOW; filler = B.DIRT; fillerDepth = 3;
          } else if (b === 4) {
            top = h > 47 ? B.SNOW : B.STONE; filler = B.STONE; fillerDepth = 2;
          }
          for (let y = 1; y <= h; y++) {
            let blk = y === h ? top : (y > h - 1 - fillerDepth ? filler : B.STONE);
            if (y === 1 && h3(x, y, z, seed + 8) < 0.45) blk = B.BEDROCK;
            data[x | (z << s1) | (y << s2)] = blk;
          }
          for (let y = h + 1; y <= SEA; y++) data[x | (z << s1) | (y << s2)] = B.WATER;
        }
      }

      // 3) caves + lava
      for (let z = 0; z < WZ; z++) {
        for (let x = 0; x < WX; x++) {
          const h = hm[z * WX + x];
          const ymax = Math.min(h - 2, 50);
          for (let y = 2; y <= ymax; y++) {
            const idx = x | (z << s1) | (y << s2);
            const cur = data[idx];
            if (cur === B.BEDROCK || cur === B.WATER) continue;
            const n1 = vn3(x * 0.075, y * 0.115, z * 0.075, seed + 21);
            let carve = n1 > 0.69;
            if (!carve) {
              const n2 = vn3(x * 37.3e-3, y * 0.06, z * 37.3e-3, seed + 22);
              carve = Math.abs(n2 - 0.5) < 0.032;
            }
            if (carve) data[idx] = y <= 5 ? B.LAVA : B.AIR;
          }
        }
      }

      // 4) ores + gravel pockets in stone
      for (let z = 0; z < WZ; z++) {
        for (let x = 0; x < WX; x++) {
          const h = hm[z * WX + x];
          for (let y = 1; y < h; y++) {
            const idx = x | (z << s1) | (y << s2);
            if (data[idx] !== B.STONE) continue;
            const r = h3(x, y, z, seed + 31);
            if (y <= 10 && r < 0.0018) data[idx] = B.DIAMOND_ORE;
            else if (y <= 18 && r < 0.0045) data[idx] = B.GOLD_ORE;
            else if (y <= 30 && r < 0.013) data[idx] = B.IRON_ORE;
            else if (y >= 6 && r < 0.028) data[idx] = B.COAL_ORE;
            else {
              const g = vn3(x * 0.11, y * 0.16, z * 0.11, seed + 33);
              if (g > 0.73 && y < h - 5) data[idx] = B.GRAVEL;
            }
          }
        }
      }

      // 5) cacti
      for (let z = 2; z < WZ - 2; z++) {
        for (let x = 2; x < WX - 2; x++) {
          const zi = z * WX + x;
          if (biome[zi] !== 2) continue;
          const h = hm[zi];
          if (h <= SEA || data[x | (z << s1) | (h << s2)] !== B.SAND) continue;
          if (h2(x, z, seed + 47) > 0.006) continue;
          const ch = 1 + ((h2(x, z, seed + 48) * 2.4) | 0);
          for (let k = 1; k <= ch; k++) if (h + k < WY - 1) data[x | (z << s1) | ((h + k) << s2)] = B.CACTUS;
        }
      }

      // 6) trees (spacing-checked grid scan)
      const treeMap = new Uint8Array(WX * WZ);
      for (let z = 3; z < WZ - 3; z++) {
        for (let x = 3; x < WX - 3; x++) {
          const zi = z * WX + x;
          const b = biome[zi];
          if (b !== 0 && b !== 1) continue;
          const h = hm[zi];
          if (h <= SEA + 1 || h > 40) continue;
          if (data[x | (z << s1) | (h << s2)] !== B.GRASS) continue;
          const density = b === 1 ? 0.028 : 0.006;
          if (h2(x, z, seed + 55) > density) continue;
          let crowded = false;
          for (let dz = -2; dz <= 2 && !crowded; dz++) for (let dx = -2; dx <= 2; dx++) {
            const tx = x + dx, tz = z + dz;
            if (tx >= 0 && tx < WX && tz >= 0 && tz < WZ && treeMap[tz * WX + tx]) { crowded = true; break; }
          }
          if (crowded) continue;
          treeMap[zi] = 1;
          const th = 4 + ((h2(x, z, seed + 56) * 2.9) | 0); // 4..6
          const T = h + th;
          if (T + 1 >= WY) continue;
          for (let y = h + 1; y <= T; y++) data[x | (z << s1) | (y << s2)] = B.LOG;
          // leaf layers
          for (let dy = -2; dy <= 1; dy++) {
            const y = T + dy;
            const rad = dy === 1 ? 1 : 2;
            for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
              if (rad === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
              if (dy === 1 && Math.abs(dx) === 1 && Math.abs(dz) === 1) continue;
              if (dy === -2 && Math.abs(dx) === 1 && Math.abs(dz) === 1) continue;
              const lx = x + dx, lz = z + dz;
              if (lx < 0 || lx >= WX || lz < 0 || lz >= WZ) continue;
              const li = lx | (lz << s1) | (y << s2);
              if (data[li] === B.AIR) data[li] = B.LEAVES;
            }
          }
        }
      }

      // 7) spawn point: nearest grassy/sandy spot to centre (air above, not inside a tree)
      let best = null, fallback = null;
      const cx = WX >> 1, cz = WZ >> 1;
      const maxR = Math.min(cx, WZ >> 1, 118);
      for (let r = 0; r <= maxR && !best; r++) {
        const steps = Math.max(1, Math.round(r * 6));
        for (let a = 0; a < steps && !best; a++) {
          const ang = (a / steps) * Math.PI * 2;
          const x = Math.round(cx + Math.cos(ang) * r), z = Math.round(cz + Math.sin(ang) * r);
          if (x < 2 || x >= WX - 2 || z < 2 || z >= WZ - 2) continue;
          const h = hm[z * WX + x];
          if (h <= SEA + 1 || h >= WY - 4) continue;
          if (data[x | (z << s1) | ((h + 1) << s2)] !== 0 || data[x | (z << s1) | ((h + 2) << s2)] !== 0) continue;
          const top = data[x | (z << s1) | (h << s2)];
          if (top === B.LOG || top === B.LEAVES || top === B.WATER || top === B.LAVA) continue;
          if (!fallback) fallback = { x: x + 0.5, y: h + 1, z: z + 0.5, yaw: 0.7 };
          if (top !== B.GRASS && top !== B.SAND) continue;
          if (h > 42) continue;
          // require a small clearing (no trunks/leaves/canopy overhead nearby)
          let clear = true;
          for (let dz = -2; dz <= 2 && clear; dz++) for (let dx = -2; dx <= 2; dx++) {
            const cx2 = x + dx, cz2 = z + dz;
            if (cx2 < 1 || cx2 >= WX - 1 || cz2 < 1 || cz2 >= WZ - 1) continue;
            const hh = hm[cz2 * WX + cx2];
            if (data[cx2 | (cz2 << s1) | (hh << s2)] === B.LOG || data[cx2 | (cz2 << s1) | (hh << s2)] === B.LEAVES) { clear = false; break; }
            if (data[cx2 | (cz2 << s1) | ((hh + 1) << s2)] !== 0 && data[cx2 | (cz2 << s1) | ((hh + 1) << s2)] !== B.WATER) { clear = false; break; }
            if (data[cx2 | (cz2 << s1) | ((hh + 3) << s2)] === B.LEAVES) { clear = false; break; }
          }
          if (!clear) continue;
          best = { x: x + 0.5, y: h + 1, z: z + 0.5, yaw: 0.7 };
        }
      }
      if (!best) best = fallback || { x: cx + 0.5, y: this.topSolidY(cx, cz) + 1, z: cz + 0.5, yaw: 0.7 };
      // face the most open direction so the first view is a nice vista
      {
        let bestYaw = 0.7, bestScore = -1;
        const ey = best.y + 1.62;
        for (let k = 0; k < 16; k++) {
          const yaw = k * Math.PI / 8;
          let score = 0;
          for (const dy of [-0.12, 0, 0.14]) {
            for (const off of [-0.34, 0, 0.34]) {
              const a = yaw + off;
              const cp = Math.sqrt(Math.max(0.01, 1 - dy * dy));
              const h = this.raycast(best.x, ey, best.z, Math.sin(a) * cp, dy, Math.cos(a) * cp, 30);
              score += h ? h.dist : 30;
            }
          }
          if (score > bestScore) { bestScore = score; bestYaw = yaw; }
        }
        best.yaw = bestYaw;
      }
      this.spawn = best;
      this.heightMap = hm;

      // 8) lighting
      this.relightBox(0, 0, 0, WX - 1, WY - 1, WZ - 1);
      return this;
    }

    // ---------------- lighting ----------------
    _newBuckets() {
      const b = new Array(16);
      for (let i = 0; i < 16; i++) b[i] = [];
      return b;
    }

    relightAll() {
      this.relightBox(0, 0, 0, this.WX - 1, WY - 1, this.WZ - 1);
    }

    // Recompute sky+block light inside an axis-aligned box using boundary cells outside it as seeds.
    relightBox(x0, y0, z0, x1, y1, z1) {
      const WX = this.WX, WZ = this.WZ, bits = this.bits, s1 = bits, s2 = bits * 2, mask = WX - 1;
      x0 = Math.max(0, x0); z0 = Math.max(0, z0); y0 = Math.max(0, y0);
      x1 = Math.min(WX - 1, x1); z1 = Math.min(WZ - 1, z1); y1 = Math.min(WY - 1, y1);
      const data = this.data, sky = this.sky, blk = this.blk;
      const OPAQUE = MB.LIGHT_OPAQUE, LOSS = MB.LIGHT_LOSS, EMIT = MB.EMIT;
      const skyB = this._newBuckets(), blkB = this._newBuckets();

      // clear + seed emissive blocks
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          let idx = x0 | (z << s1) | (y << s2);
          for (let x = x0; x <= x1; x++, idx++) {
            sky[idx] = 0; blk[idx] = 0;
            const e = EMIT[data[idx]];
            if (e) { blk[idx] = e; blkB[e].push(idx); }
          }
        }
      }
      // direct sky columns
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          let l = 15;
          if (y1 < WY - 1) {
            for (let y = WY - 1; y > y1; y--) {
              const b = data[x | (z << s1) | (y << s2)];
              if (OPAQUE[b]) { l = 0; break; }
              l -= LOSS[b];
              if (l <= 0) { l = 0; break; }
            }
          }
          if (l <= 0) continue;
          for (let y = y1; y >= y0; y--) {
            const idx = x | (z << s1) | (y << s2);
            const b = data[idx];
            if (OPAQUE[b]) break;
            l -= LOSS[b];
            if (l <= 0) break;
            sky[idx] = l;
            skyB[l].push(idx);
          }
        }
      }
      // boundary seeds from outside the box
      if (!(x0 === 0 && y0 === 0 && z0 === 0 && x1 === WX - 1 && y1 === WY - 1 && z1 === WZ - 1)) {
        const seedBoundary = (arr, buckets) => {
          for (let y = y0; y <= y1; y++) {
            for (let z = z0; z <= z1; z++) {
              for (let x = x0; x <= x1; x++) {
                const onX = x === x0 || x === x1, onZ = z === z0 || z === z1, onY = y === y0 || y === y1;
                if (!onX && !onZ && !onY) continue;
                const idx = x | (z << s1) | (y << s2);
                const b = data[idx];
                if (OPAQUE[b]) continue;
                const loss = 1 + LOSS[b];
                let v, cand;
                if (onX) {
                  if (x === x0 && x > 0) { v = arr[idx - 1]; cand = v - loss; if (cand > arr[idx]) { arr[idx] = cand; buckets[cand].push(idx); } }
                  if (x === x1 && x < WX - 1) { v = arr[idx + 1]; cand = v - loss; if (cand > arr[idx]) { arr[idx] = cand; buckets[cand].push(idx); } }
                }
                if (onZ) {
                  if (z === z0 && z > 0) { v = arr[idx - (1 << s1)]; cand = v - loss; if (cand > arr[idx]) { arr[idx] = cand; buckets[cand].push(idx); } }
                  if (z === z1 && z < WZ - 1) { v = arr[idx + (1 << s1)]; cand = v - loss; if (cand > arr[idx]) { arr[idx] = cand; buckets[cand].push(idx); } }
                }
                if (onY) {
                  if (y === y0 && y > 0) { v = arr[idx - (1 << s2)]; cand = v - loss; if (cand > arr[idx]) { arr[idx] = cand; buckets[cand].push(idx); } }
                  if (y === y1 && y < WY - 1) { v = arr[idx + (1 << s2)]; cand = v - loss; if (cand > arr[idx]) { arr[idx] = cand; buckets[cand].push(idx); } }
                }
              }
            }
          }
        };
        seedBoundary(sky, skyB);
        seedBoundary(blk, blkB);
      }
      // bucket BFS propagation inside box
      const propagate = (arr, buckets) => {
        for (let level = 15; level >= 1; level--) {
          const q = buckets[level];
          for (let qi = 0; qi < q.length; qi++) {
            const idx = q[qi];
            if (arr[idx] !== level) continue;
            const x = idx & mask, z = (idx >> s1) & mask, y = idx >> s2;
            const nl0 = level - 1;
            if (nl0 <= 0) continue;
            let b, nl;
            if (x > x0) {
              const n = idx - 1; b = data[n];
              if (!OPAQUE[b]) { nl = nl0 - LOSS[b]; if (nl > 0 && arr[n] < nl) { arr[n] = nl; buckets[nl].push(n); } }
            }
            if (x < x1) {
              const n = idx + 1; b = data[n];
              if (!OPAQUE[b]) { nl = nl0 - LOSS[b]; if (nl > 0 && arr[n] < nl) { arr[n] = nl; buckets[nl].push(n); } }
            }
            if (z > z0) {
              const n = idx - (1 << s1); b = data[n];
              if (!OPAQUE[b]) { nl = nl0 - LOSS[b]; if (nl > 0 && arr[n] < nl) { arr[n] = nl; buckets[nl].push(n); } }
            }
            if (z < z1) {
              const n = idx + (1 << s1); b = data[n];
              if (!OPAQUE[b]) { nl = nl0 - LOSS[b]; if (nl > 0 && arr[n] < nl) { arr[n] = nl; buckets[nl].push(n); } }
            }
            if (y > y0) {
              const n = idx - (1 << s2); b = data[n];
              if (!OPAQUE[b]) { nl = nl0 - LOSS[b]; if (nl > 0 && arr[n] < nl) { arr[n] = nl; buckets[nl].push(n); } }
            }
            if (y < y1) {
              const n = idx + (1 << s2); b = data[n];
              if (!OPAQUE[b]) { nl = nl0 - LOSS[b]; if (nl > 0 && arr[n] < nl) { arr[n] = nl; buckets[nl].push(n); } }
            }
          }
        }
      };
      propagate(sky, skyB);
      propagate(blk, blkB);
      // let buckets be collected
      this.lastBuckets = [skyB, blkB];
    }

    // set a block and refresh local lighting (radius 18 covers max light reach 15)
    setBlock(x, y, z, b, doLight) {
      if (!this.inBounds(x, y, z)) return;
      this.data[x | (z << this.bits) | (y << (2 * this.bits))] = b;
      if (doLight !== false) {
        const R = 18;
        this.relightBox(x - R, 0, z - R, x + R, WY - 1, z + R);
      }
    }

    // ---------------- gameplay raycast (ignores water, hits cubes and torches) ----------------
    raycast(ox, oy, oz, dx, dy, dz, maxDist) {
      const B = MB.B;
      let ix = Math.floor(ox), iy = Math.floor(oy), iz = Math.floor(oz);
      const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
      const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
      const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
      const tDeltaX = stepX ? Math.abs(1 / dx) : 1e30;
      const tDeltaY = stepY ? Math.abs(1 / dy) : 1e30;
      const tDeltaZ = stepZ ? Math.abs(1 / dz) : 1e30;
      let tMaxX = stepX > 0 ? (ix + 1 - ox) * tDeltaX : stepX < 0 ? (ox - ix) * tDeltaX : 1e30;
      let tMaxY = stepY > 0 ? (iy + 1 - oy) * tDeltaY : stepY < 0 ? (oy - iy) * tDeltaY : 1e30;
      let tMaxZ = stepZ > 0 ? (iz + 1 - oz) * tDeltaZ : stepZ < 0 ? (oz - iz) * tDeltaZ : 1e30;
      let t = 0, face = 2;
      for (let i = 0; i < 200; i++) {
        if (tMaxX < tMaxY) {
          if (tMaxX < tMaxZ) { t = tMaxX; tMaxX += tDeltaX; ix += stepX; face = stepX > 0 ? 1 : 0; }
          else { t = tMaxZ; tMaxZ += tDeltaZ; iz += stepZ; face = stepZ > 0 ? 5 : 4; }
        } else {
          if (tMaxY < tMaxZ) { t = tMaxY; tMaxY += tDeltaY; iy += stepY; face = stepY > 0 ? 3 : 2; }
          else { t = tMaxZ; tMaxZ += tDeltaZ; iz += stepZ; face = stepZ > 0 ? 5 : 4; }
        }
        if (t > maxDist) return null;
        if (ix < 0 || ix >= this.WX || iz < 0 || iz >= this.WZ || iy < 0 || iy >= WY) continue;
        const b = this.data[ix | (iz << this.bits) | (iy << (2 * this.bits))];
        if (b === 0 || b === B.WATER || b === B.LAVA) continue;
        const nx = face === 0 ? 1 : face === 1 ? -1 : 0;
        const ny = face === 2 ? 1 : face === 3 ? -1 : 0;
        const nz = face === 4 ? 1 : face === 5 ? -1 : 0;
        return { x: ix, y: iy, z: iz, block: b, face, nx, ny, nz, dist: t };
      }
      return null;
    }

    // ---------------- save / load (RLE + base64) ----------------
    encode() {
      const d = this.data, n = d.length;
      const out = [];
      let i = 0;
      while (i < n) {
        const v = d[i];
        let j = i + 1;
        while (j < n && d[j] === v) j++;
        let c = j - i;
        out.push(v);
        while (c >= 128) { out.push((c & 127) | 128); c >>>= 7; }
        out.push(c);
        i = j;
      }
      const u8 = new Uint8Array(out);
      let s = '';
      const CH = 0x8000;
      for (let k = 0; k < u8.length; k += CH) s += String.fromCharCode.apply(null, u8.subarray(k, k + CH));
      if (typeof btoa === 'function') return btoa(s);
      return Buffer.from(s, 'binary').toString('base64');
    }
    static decode(str, bits, seed) {
      const w = new World(seed, bits);
      const bin = typeof atob === 'function' ? atob(str) : Buffer.from(str, 'base64').toString('binary');
      const out = w.data;
      let pos = 0, i = 0;
      const n = bin.length;
      while (pos < out.length && i < n) {
        const v = bin.charCodeAt(i++) & 255;
        let c = 0, shift = 0, byte;
        do { byte = bin.charCodeAt(i++) & 255; c |= (byte & 127) << shift; shift += 7; } while (byte & 128);
        for (let k = 0; k < c && pos < out.length; k++) out[pos++] = v;
      }
      w.relightAll();
      return w;
    }
  }

  MB.World = World;
  MB.WY = WY;
  MB.SEA = SEA;
})();
