/* MINEBOY — 160x144 voxel raycaster: 4-shade textures, dithering, sky, lighting, sprites */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});
  const W = 160, H = 144;
  const FOCAL = 80 / Math.tan((35 * Math.PI) / 180); // 70 deg horizontal FOV
  const INV_FOCAL = 1 / FOCAL;
  // per-face remap of a 0..3 texture texel to a 0..3 brightness level
  // (crisp integer shades at full light; dithering comes from light/fog fading)
  const REP = [
    [0, 1, 1, 2], // 0 +X  east wall (mid)
    [0, 0, 1, 1], // 1 -X  west wall (shade)
    [0, 1, 2, 3], // 2 +Y  top (full)
    [0, 0, 1, 1], // 3 -Y  bottom (shade)
    [0, 1, 2, 2], // 4 +Z  south wall (lit)
    [0, 0, 1, 1], // 5 -Z  north wall (shade)
  ];
  const FACE_SHADE = [0.86, 0.62, 1.0, 0.46, 0.92, 0.72]; // kept for reference
  const FNX = [1, -1, 0, 0, 0, 0], FNY = [0, 0, 1, -1, 0, 0], FNZ = [0, 0, 0, 0, 1, -1];
  const TXB = [0.15, 0.42, 0.70, 1.0];
  const LIGHT_SCALE = 2.95;
  const CLOUD_Y = 78;
  const B_WATER = 11, B_TORCH = 22, WY = 64;

  function smoothstep(a, b, x) {
    let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }
  const hash3 = MB.noise.h3, vn2 = MB.noise.vn2;

  function computeEnv(time, dayLen) {
    const t01 = (((time % dayLen) + dayLen) % dayLen) / dayLen;
    const ang = t01 * Math.PI * 2;
    const sunElev = Math.sin(ang);
    const dayF = smoothstep(-0.08, 0.20, sunElev);
    let sx = Math.cos(ang), sy = sunElev, sz = 0.30;
    const l = Math.hypot(sx, sy, sz);
    sx /= l; sy /= l; sz /= l;
    return {
      time, t01, sunElev, dayF,
      sunX: sx, sunY: sy, sunZ: sz,
      lightMul: 0.28 + 0.72 * dayF,
      skyBase: 0.98 + 2.12 * dayF,
      cloudTime: time * 0.9,
      crack: null,
    };
  }
  MB.computeEnv = computeEnv;

  // crack overlay masks for mining stages 1..3
  function makeCrackMask(stage) {
    const m = new Uint8Array(256);
    const rnd = MB.rnd;
    const n = 2 + stage * 2;
    for (let i = 0; i < n; i++) {
      let x = 4 + (rnd(i, stage, 900) * 8) | 0, y = 4 + (rnd(i, stage, 901) * 8) | 0;
      const ang = rnd(i, stage, 902) * Math.PI * 2;
      const len = 3 + stage * 1.5;
      for (let s = 0; s < len; s++) {
        const ix = Math.round(x), iy = Math.round(y);
        if (ix >= 0 && ix < 16 && iy >= 0 && iy < 16) m[iy * 16 + ix] = 1;
        x += Math.cos(ang + (rnd(i, s, 903) - 0.5) * 1.2);
        y += Math.sin(ang + (rnd(i, s, 903) - 0.5) * 1.2);
      }
    }
    return m;
  }
  const CRACK = [null, makeCrackMask(1), makeCrackMask(2), makeCrackMask(3)];

  class Renderer {
    constructor(gfx) {
      this.gfx = gfx;
      this.buf = gfx.fb;
      this.zbuf = new Uint16Array(W * H);
      this.env = computeEnv(0, 480);
      this.camState = null;
      // scratch for mob sorting
      this._mobs = [];
    }

    render(world, cam, env, mobs) {
      this.env = env;
      const buf = this.buf, zbuf = this.zbuf;
      const data = world.data, skyL = world.sky, blkL = world.blk;
      const FACE_TEX = MB.FACE_TEX;
      const MIP0 = MB.MIP[0], MIP1 = MB.MIP[1], MIP2 = MB.MIP[2], MIP3 = MB.MIP[3], MIP4 = MB.MIP[4];
      const TORCH = MB.TORCH_SPR && MB.TORCH_SPR.data;
      const s1 = world.bits, s2 = world.bits * 2;
      const WX = world.WX, WZ = world.WZ, mask = WX - 1;
      const BAYER = MB.BAYER;

      const ox = cam.x, oy = cam.y, oz = cam.z;
      const yaw = cam.yaw, pitch = cam.pitch;
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const syw = Math.sin(yaw), cyw = Math.cos(yaw);
      const fx = syw * cp, fy = sp, fz = cyw * cp;
      const rx = cyw, rz = -syw;
      const ux = -syw * sp, uy = cp, uz = -cyw * sp;

      const oxi = Math.floor(ox), oyi = Math.floor(oy), ozi = Math.floor(oz);
      let underwater = false;
      if (oxi >= 0 && oxi < WX && ozi >= 0 && ozi < WZ && oyi >= 0 && oyi < WY) {
        underwater = data[oxi | (ozi << s1) | (oyi << s2)] === B_WATER;
      }

      const lightMul = env.lightMul, skyBase = env.skyBase, dayF = env.dayF;
      const sunX = env.sunX, sunY = env.sunY, sunZ = env.sunZ, sunElev = env.sunElev;
      const cloudTime = env.cloudTime;
      const time = env.time;
      const maxDist = underwater ? 20 : 52;
      const fogStart = underwater ? 3 : 34;
      const invFog = 1 / (maxDist - fogStart);
      const fogB = underwater ? 1.45 : skyBase * 0.95;
      const crack = env.crack;
      const crx = crack ? crack.x : -999, cry = crack ? crack.y : -999, crz = crack ? crack.z : -999;
      const crackMask = crack ? CRACK[crack.stage] : null;

      // camera state for billboards
      const camState = this.camState || (this.camState = {});
      camState.ox = ox; camState.oy = oy; camState.oz = oz;
      camState.fx = fx; camState.fy = fy; camState.fz = fz;
      camState.rx = rx; camState.ry = 0; camState.rz = rz;
      camState.ux = ux; camState.uy = uy; camState.uz = uz;
      camState.env = env; camState.underwater = underwater;

      for (let y = 0; y < H; y++) {
        const cyc = (72 - (y + 0.5)) * INV_FOCAL;
        const bx = fx + ux * cyc, by = fy + uy * cyc, bz = fz + uz * cyc;
        const rowBase = y * W;
        const bay = (y & 3) << 2;
        for (let x = 0; x < W; x++) {
          const cxc = (x + 0.5 - 80) * INV_FOCAL;
          const dx = bx + rx * cxc, dy = by, dz = bz + rz * cxc;
          // ---- DDA ----
          let ix = oxi, iy = oyi, iz = ozi;
          let stepX = 0, stepY = 0, stepZ = 0;
          let tDeltaX = 1e30, tDeltaY = 1e30, tDeltaZ = 1e30;
          let tMaxX = 1e30, tMaxY = 1e30, tMaxZ = 1e30;
          if (dx > 0) { stepX = 1; tDeltaX = 1 / dx; tMaxX = (ix + 1 - ox) * tDeltaX; }
          else if (dx < 0) { stepX = -1; tDeltaX = -1 / dx; tMaxX = (ox - ix) * tDeltaX; }
          if (dy > 0) { stepY = 1; tDeltaY = 1 / dy; tMaxY = (iy + 1 - oy) * tDeltaY; }
          else if (dy < 0) { stepY = -1; tDeltaY = -1 / dy; tMaxY = (oy - iy) * tDeltaY; }
          if (dz > 0) { stepZ = 1; tDeltaZ = 1 / dz; tMaxZ = (iz + 1 - oz) * tDeltaZ; }
          else if (dz < 0) { stepZ = -1; tDeltaZ = -1 / dz; tMaxZ = (oz - iz) * tDeltaZ; }

          let t = 0, face = 2, hit = false, skyPix = true, tHit = 0, block = 0;
          let special = 0, specialVal = 0;
          for (let iter = 0; iter < 160; iter++) {
            if (tMaxX < tMaxY) {
              if (tMaxX < tMaxZ) { t = tMaxX; tMaxX += tDeltaX; ix += stepX; face = stepX > 0 ? 1 : 0; }
              else { t = tMaxZ; tMaxZ += tDeltaZ; iz += stepZ; face = stepZ > 0 ? 5 : 4; }
            } else {
              if (tMaxY < tMaxZ) { t = tMaxY; tMaxY += tDeltaY; iy += stepY; face = stepY > 0 ? 3 : 2; }
              else { t = tMaxZ; tMaxZ += tDeltaZ; iz += stepZ; face = stepZ > 0 ? 5 : 4; }
            }
            if (t > maxDist) break;
            if (iy < 0 || iy >= WY || ix < 0 || ix >= WX || iz < 0 || iz >= WZ) break;
            const idx = ix | (iz << s1) | (iy << s2);
            const b = data[idx];
            if (b === 0) continue;
            if (b === B_WATER) { if (underwater) continue; }
            else if (b === B_TORCH) {
              if (!underwater) {
                const cwx = ix + 0.5, czw = iz + 0.5, cyw = iy;
                const dotRay = dx * fx + dz * fz;
                if (dotRay > 1e-4) {
                  const th0 = ((cwx - ox) * fx + (czw - oz) * fz) / dotRay;
                  if (th0 >= t - 0.6 && th0 <= maxDist) {
                    const side = (ox + dx * th0 - cwx) * rx + (oz + dz * th0 - czw) * rz;
                    const pyh = oy + dy * th0 - cyw;
                    if (side > -0.24 && side < 0.24 && pyh >= 0 && pyh < 0.72) {
                      let u = ((side / 0.48) + 0.5) * 16 | 0; if (u < 0) u = 0; else if (u > 15) u = 15;
                      let v = (1 - pyh / 0.72) * 16 | 0; if (v < 0) v = 0; else if (v > 15) v = 15;
                      const tv = TORCH[v * 16 + u];
                      if (tv < 4) {
                        hit = true; skyPix = false; tHit = th0; block = B_TORCH; special = 1; specialVal = tv;
                        break;
                      }
                    }
                  }
                }
              }
              continue;
            }
            hit = true; skyPix = false; tHit = t; block = b;
            break;
          }

          let br = 0;
          if (hit) {
            if (special) {
              // torch billboard texel
              const idx = ix | (iz << s1) | (iy << s2);
              const lv = Math.max(skyL[idx] * lightMul, blkL[idx]) / 15;
              br = specialVal * (0.45 + 0.55 * lv);
              if (underwater) br *= 0.55;
              const fg = (tHit - fogStart) * invFog;
              if (fg > 0) br += (fogB - br) * (fg > 1 ? 1 : fg);
            } else {
              const fxl = ox + dx * tHit - ix, fyl = oy + dy * tHit - iy, fzl = oz + dz * tHit - iz;
              let u, v;
              if (face === 2 || face === 3) { u = fxl; v = fzl; }
              else if (face === 0 || face === 1) { u = fzl; v = 1 - fyl; }
              else { u = fxl; v = 1 - fyl; }
              const tid = FACE_TEX[block * 6 + face];
              let mip, sh;
              if (tHit < 5) { mip = MIP0; sh = 4; }
              else if (tHit < 10) { mip = MIP1; sh = 3; }
              else if (tHit < 20) { mip = MIP2; sh = 2; }
              else if (tHit < 36) { mip = MIP3; sh = 1; }
              else { mip = MIP4; sh = 0; }
              const msz = 1 << sh;
              let tx = (u * msz) | 0; if (tx < 0) tx = 0; else if (tx >= msz) tx = msz - 1;
              let ty = (v * msz) | 0; if (ty < 0) ty = 0; else if (ty >= msz) ty = msz - 1;
              if (block === B_WATER || block === 12) {
                const anim = (time * (block === B_WATER ? 2 : 1.2)) | 0;
                const am = msz - 1;
                ty = (ty + anim) & am;
              }
              let texel = mip[(tid << (2 * sh)) + (ty << sh) + tx];
              if (crackMask && sh === 4 && ix === crx && iy === cry && iz === crz) {
                if (crackMask[(ty << 4) + tx]) texel = 0;
              }
              // light from the transparent cell in front of the face
              const lx = ix + FNX[face], ly2 = iy + FNY[face], lz = iz + FNZ[face];
              let sL = 15, bL = 0;
              if (lx >= 0 && lx < WX && lz >= 0 && lz < WZ && ly2 >= 0 && ly2 < WY) {
                const nidx = lx | (lz << s1) | (ly2 << s2);
                sL = skyL[nidx]; bL = blkL[nidx];
              }
              const lv = (sL * lightMul > bL ? sL * lightMul : bL) / 15;
              br = REP[face][texel] * lv;
              if (underwater) br *= 0.55;
              const fg = (tHit - fogStart) * invFog;
              if (fg > 0) br += (fogB - br) * (fg > 1 ? 1 : fg);
            }
          } else {
            // ---- sky ----
            if (underwater) {
              br = 1.45;
            } else {
              const len = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
              const nx = dx * len, ny = dy * len, nz = dz * len;
              br = skyBase * (0.95 + 0.05 * (ny > 0 ? ny : 0));
              const sd = nx * sunX + ny * sunY + nz * sunZ;
              if (sunElev > -0.2 && sd > 0.9984) br = 3.5;
              else if (sunElev < 0.2 && -sd > 0.9987) br = 3.5;
              if (dayF < 0.4 && ny > 0.02 && sd < 0.99 && -sd < 0.99) {
                if (hash3(Math.floor(nx * 84), Math.floor(ny * 84), Math.floor(nz * 84), 77) > 0.9962) br = 3.5;
              }
              if (dy > 0.015) {
                const tc = (CLOUD_Y - oy) / dy;
                if (tc > 0 && tc < 320) {
                  const wx = ox + dx * tc + cloudTime, wz = oz + dz * tc + cloudTime * 0.4;
                  const qx = Math.floor(wx / 6), qz = Math.floor(wz / 6);
                  const cn = vn2(qx * 0.33, qz * 0.33, 99) * 0.62 + vn2(qx * 0.85, qz * 0.85, 98) * 38 / 100;
                  if (cn > 0.555) {
                    const cb = 0.55 + 1.45 * dayF;
                    br = cb;
                  }
                }
              }
            }
          }
          if (this.dbgOn && x === 80 && y === 72) {
            this.dbg = { hit, skyPix, tHit, block, face, br, special, ix, iy, iz, dx, dy, dz };
          }
          // quantize with ordered dither
          let q = (br + BAYER[bay | (x & 3)]) | 0;
          if (q < 0) q = 0; else if (q > 3) q = 3;
          buf[rowBase + x] = q;
          if (skyPix) zbuf[rowBase + x] = 65535;
          else {
            const zq = (tHit * 256) | 0;
            zbuf[rowBase + x] = zq > 65534 ? 65534 : zq;
          }
        }
      }

      // ---- billboard mobs ----
      if (mobs && mobs.length) {
        const MT = MB.MOB_TYPES;
        const list = this._mobs;
        list.length = 0;
        for (let i = 0; i < mobs.length; i++) {
          const m = mobs[i];
          if (m.dead) continue;
          const rxx = m.x - ox, ryy = m.y - oy, rzz = m.z - oz;
          const zc = rxx * fx + ryy * fy + rzz * fz;
          if (zc < 0.15 || zc > maxDist + 2) continue;
          m._zc = zc;
          list.push(m);
        }
        list.sort((a, b) => b._zc - a._zc);
        for (let i = 0; i < list.length; i++) {
          const m = list[i];
          const def = MT[m.type];
          if (!def) continue;
          const spr = def.sprite;
          const sw = spr.w, sh = spr.h, sd = spr.data;
          const zc = m._zc;
          const rxx = m.x - ox, rzz = m.z - oz;
          const ryy = m.y + def.h * 0.5 - oy;
          const xc = rxx * rx + rzz * rz;
          const yc = rxx * ux + ryy * uy + rzz * uz;
          const scx = 80 + (xc / zc) * FOCAL;
          const scy = 72 - (yc / zc) * FOCAL;
          const ph = (def.h * FOCAL) / zc;
          const pw = (def.w * FOCAL) / zc;
          if (ph < 0.8 || pw < 0.8) continue;
          const left = scx - pw * 0.5, top = scy - ph * 0.5;
          const px0 = Math.max(0, Math.floor(left)), px1 = Math.min(W - 1, Math.floor(left + pw));
          const py0 = Math.max(0, Math.floor(top)), py1 = Math.min(H - 1, Math.floor(top + ph));
          if (px1 < px0 || py1 < py0) continue;
          // light at mob's cell
          const mx = Math.floor(m.x), my = Math.floor(m.y + def.h * 0.5), mz = Math.floor(m.z);
          let sL = 15, bL = 0;
          if (mx >= 0 && mx < WX && mz >= 0 && mz < WZ && my >= 0 && my < WY) {
            const nidx = mx | (mz << s1) | (my << s2);
            sL = skyL[nidx]; bL = blkL[nidx];
          }
          const lv = Math.max(sL * lightMul, bL) / 15;
          const hurt = m.hurt > 0;
          const fg = (zc - fogStart) * invFog;
          const fgt = fg > 0 ? (fg > 1 ? 1 : fg) : 0;
          const zq = (zc * 256) | 0;
          for (let py = py0; py <= py1; py++) {
            const v = ((py + 0.5 - top) * sh / ph) | 0;
            if (v < 0 || v >= sh) continue;
            const bay = ((py & 3) << 2);
            for (let px = px0; px <= px1; px++) {
              const u = ((px + 0.5 - left) * sw / pw) | 0;
              if (u < 0 || u >= sw) continue;
              const texel = sd[v * sw + u];
              if (texel === 4) continue;
              const pi = py * W + px;
              if (zbuf[pi] <= zq) continue;
              let mbr;
              if (hurt) mbr = 3.3 * (0.45 + 0.55 * TXB[texel]);
              else {
                mbr = texel * (0.35 + 0.65 * lv);
                if (underwater) mbr *= 0.55;
              }
              if (fgt > 0) mbr += (fogB - mbr) * fgt;
              let q = (mbr + BAYER[bay | (px & 3)]) | 0;
              if (q < 0) q = 0; else if (q > 3) q = 3;
              buf[pi] = q;
            }
          }
        }
      }
    }
  }

  MB.Renderer = Renderer;
  MB.FOCAL = FOCAL;
  MB.FACE_SHADE = FACE_SHADE;
})();
