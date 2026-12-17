/* MINEBOY — mob definitions, shared entity physics, AI & spawning */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});
  const B = MB.B, I = MB.I, SPR = MB.SPRITES;

  // ---------- shared AABB physics ----------
  function collides(world, cx, cy, cz, hw, h) {
    const x0 = Math.floor(cx - hw + 1e-5), x1 = Math.floor(cx + hw - 1e-5);
    const y0 = Math.floor(cy + 1e-5), y1 = Math.floor(cy + h - 1e-5);
    const z0 = Math.floor(cz - hw + 1e-5), z1 = Math.floor(cz + hw - 1e-5);
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (world.solidAt(x, y, z)) return true;
    }
    return false;
  }
  function moveEntity(world, e, dt, hw, h, autoJump) {
    const EPS = 1e-4;
    // fluid check
    const bx = Math.floor(e.x), bz = Math.floor(e.z);
    const inWater = world.get(bx, Math.floor(e.y + 0.35), bz) === B.WATER ||
      world.get(bx, Math.floor(e.y + 0.9), bz) === B.WATER;
    e.inWater = inWater;
    if (inWater) {
      const d = Math.exp(-2.4 * dt);
      e.vx *= d; e.vz *= d;
      e.vy += 26 * dt;
      e.vy *= Math.exp(-3.4 * dt);
      if (e.vy > 3.2) e.vy = 3.2; if (e.vy < -4.5) e.vy = -4.5;
    } else {
      e.vy -= 28 * dt;
      if (e.vy < -46) e.vy = -46;
    }
    const vx0 = e.vx, vz0 = e.vz;
    let blocked = false;
    let dx = vx0 * dt, dz = vz0 * dt;
    if (dx !== 0) {
      let nx = e.x + dx;
      if (collides(world, nx, e.y, e.z, hw, h)) {
        if (dx > 0) nx = Math.floor(nx + hw) - hw - EPS; else nx = Math.floor(nx - hw) + 1 + hw + EPS;
        if (collides(world, nx, e.y, e.z, hw, h)) nx = e.x;
        e.vx = 0; blocked = true;
      }
      e.x = nx;
    }
    if (dz !== 0) {
      let nz = e.z + dz;
      if (collides(world, e.x, e.y, nz, hw, h)) {
        if (dz > 0) nz = Math.floor(nz + hw) - hw - EPS; else nz = Math.floor(nz - hw) + 1 + hw + EPS;
        if (collides(world, e.x, e.y, nz, hw, h)) nz = e.z;
        e.vz = 0; blocked = true;
      }
      e.z = nz;
    }
    // auto-jump a one-block ledge (Bedrock-style)
    if (blocked && autoJump && e.onGround) {
      const candY = Math.floor(e.y + 0.001) + 1.0;
      if (candY - e.y <= 1.02 && !collides(world, e.x, candY, e.z, hw, h)) {
        const tx = e.x + vx0 * dt, tz = e.z + vz0 * dt;
        if (!collides(world, tx, candY, tz, hw, h)) {
          e.x = tx; e.z = tz; e.y = candY; e.vy = 0;
          e.vx = vx0; e.vz = vz0;
        }
      }
    }
    // vertical with substeps to avoid tunnelling
    const rem = e.vy * dt;
    e.onGround = false;
    if (rem !== 0) {
      const steps = Math.max(1, Math.ceil(Math.abs(rem) / 0.4));
      const dy = rem / steps;
      for (let s = 0; s < steps; s++) {
        let ny = e.y + dy;
        if (collides(world, e.x, ny, e.z, hw, h)) {
          if (dy < 0) {
            ny = Math.floor(ny + 1e-5) + 1;
            if (collides(world, e.x, ny, e.z, hw, h)) ny = e.y;
            e.onGround = true;
          } else {
            ny = Math.floor(ny + h) - h - EPS;
            if (collides(world, e.x, ny, e.z, hw, h)) ny = e.y;
          }
          e.vy = 0; e.y = ny;
          break;
        }
        e.y = ny;
      }
    }
    if (!e.onGround && e.vy <= 0 && collides(world, e.x, e.y - 0.03, e.z, hw, h)) e.onGround = true;
    return blocked;
  }
  function rayAABB(ox, oy, oz, dx, dy, dz, minx, miny, minz, maxx, maxy, maxz) {
    let tmin = 0, tmax = 1e9;
    const axes = [[ox, dx, minx, maxx], [oy, dy, miny, maxy], [oz, dz, minz, maxz]];
    for (let i = 0; i < 3; i++) {
      const o = axes[i][0], d = axes[i][1], lo = axes[i][2], hi = axes[i][3];
      if (Math.abs(d) < 1e-8) { if (o < lo || o > hi) return -1; }
      else {
        let t1 = (lo - o) / d, t2 = (hi - o) / d;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return -1;
      }
    }
    return tmin;
  }
  MB.collides = collides;
  MB.moveEntity = moveEntity;
  MB.rayAABB = rayAABB;

  const MOB_TYPES = {
    pig: { name: 'PIG', sprite: SPR.pig, w: 0.95, h: 0.95, hw: 0.34, bh: 0.75, hp: 5, speed: 1.25, hostile: false, dmg: 0, drops: [[I.RAW_PORK, 1, 2, 1]] },
    zombie: { name: 'ZOMBIE', sprite: SPR.zombie, w: 1.05, h: 1.65, hw: 0.30, bh: 1.72, hp: 10, speed: 2.15, hostile: true, dmg: 2, burns: true, drops: [] },
    slime: { name: 'SLIME', sprite: SPR.slime, w: 0.98, h: 0.74, hw: 0.32, bh: 0.68, hp: 6, speed: 2.2, hostile: true, dmg: 2, drops: [] },
  };
  MB.MOB_TYPES = MOB_TYPES;

  class MobSystem {
    constructor(game) {
      this.game = game;
      this.list = [];
      this.spawnTimer = 4;
      this.slimeTimer = 3;
    }
    clear() { this.list.length = 0; this.spawnTimer = 4; this.slimeTimer = 3; }
    spawn(type, x, y, z) {
      const def = MOB_TYPES[type];
      const m = {
        type, def, x, y, z, vx: 0, vy: 0, vz: 0,
        hp: def.hp, hurt: 0, onGround: false, inWater: false,
        aiT: Math.random() * 2, dirX: 0, dirZ: 0, walking: false,
        attackCd: 0, hopT: Math.random() * 1.2, burnT: 0, dead: false, panic: 0,
      };
      this.list.push(m);
      return m;
    }
    spawnInitial(world) {
      this.clear();
      const sp = world.spawn;
      let placed = 0;
      for (let i = 0; i < 220 && placed < 12; i++) {
        const ang = Math.random() * Math.PI * 2;
        const r = 7 + Math.random() * 34;
        const x = Math.floor(sp.x + Math.cos(ang) * r), z = Math.floor(sp.z + Math.sin(ang) * r);
        if (x < 2 || x >= world.WX - 2 || z < 2 || z >= world.WZ - 2) continue;
        const y = world.topSolidY(x, z);
        if (y <= world.sea || y > 42) continue;
        const top = world.get(x, y, z);
        if (top !== B.GRASS && top !== B.SAND && top !== B.SNOW) continue;
        if (world.get(x, y + 1, z) !== 0 || world.get(x, y + 2, z) !== 0) continue;
        this.spawn('pig', x + 0.5, y + 1, z + 0.5);
        placed++;
      }
    }
    hurtMob(m, dmg, fromX, fromZ, game) {
      if (m.dead) return;
      m.hp -= dmg;
      m.hurt = 0.28;
      let kx = m.x - fromX, kz = m.z - fromZ;
      const kl = Math.hypot(kx, kz) || 1;
      m.vx = (kx / kl) * 5.2; m.vz = (kz / kl) * 5.2;
      if (m.onGround) m.vy = 4.2;
      m.panic = 4;
      game.audio.play(m.type === 'pig' ? 'pigHurt' : m.type === 'zombie' ? 'zombieHurt' : 'slimeHurt');
      if (m.hp <= 0) {
        m.dead = true;
        game.audio.play('mobDie');
        const def = m.def;
        for (const d of def.drops) {
          if (Math.random() <= d[3]) {
            const n = d[1] + ((Math.random() * (d[2] - d[1] + 1)) | 0);
            game.giveItem(d[0], n);
          }
        }
        if (def.drops.length) game.toast('PIG DROPPED ' + MB.ITEMS[def.drops[0][0]].name, 1.8);
      }
    }
    update(dt, world, player, env, game) {
      const list = this.list;
      const night = env.dayF < 0.35;
      for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i];
        if (m.dead) { list.splice(i, 1); continue; }
        const def = m.def;
        m.hurt -= dt; m.attackCd -= dt; m.panic -= dt;
        const pdx = player.x - m.x, pdy = player.y - m.y, pdz = player.z - m.z;
        const pdist = Math.hypot(pdx, pdz);
        // despawn far away
        if (Math.abs(pdx) > 64 || Math.abs(pdz) > 64) { list.splice(i, 1); continue; }

        if (m.type === 'pig') {
          if (m.panic > 0) {
            const l = Math.hypot(pdx, pdz) || 1;
            m.vx = (-pdx / l) * 3.0; m.vz = (-pdz / l) * 3.0;
          } else {
            m.aiT -= dt;
            if (m.aiT <= 0) {
              m.aiT = 1.2 + Math.random() * 2.5;
              if (Math.random() < 0.55) {
                const a = Math.random() * Math.PI * 2;
                m.dirX = Math.cos(a); m.dirZ = Math.sin(a); m.walking = true;
              } else m.walking = false;
            }
            if (m.walking) { m.vx = m.dirX * def.speed; m.vz = m.dirZ * def.speed; }
            else { m.vx = 0; m.vz = 0; }
          }
          // steer away from water/edges occasionally
          moveEntity(world, m, dt, def.hw, def.bh, true);
          if (m.inWater) { m.vx *= 0.9; m.vz *= 0.9; }
        } else if (m.type === 'zombie') {
          // burn in daylight under open sky
          if (def.burns && env.dayF > 0.55) {
            const cx = Math.floor(m.x), cy = Math.floor(m.y + 1), cz = Math.floor(m.z);
            const idx = cx | (cz << world.bits) | (cy << (world.bits * 2));
            if (world.sky[idx] >= 13) {
              m.burnT += dt;
              if (m.burnT > 0.7) {
                m.burnT = 0; m.hp -= 2; m.hurt = 0.2;
                game.audio.play('burn');
                if (m.hp <= 0) { m.dead = true; continue; }
              }
            }
          }
          if (pdist < 26 && (night || pdist < 9)) {
            const l = pdist || 1;
            m.vx = (pdx / l) * def.speed; m.vz = (pdz / l) * def.speed;
          } else if (pdist < 6) {
            const l = pdist || 1;
            m.vx = (pdx / l) * def.speed; m.vz = (pdz / l) * def.speed;
          } else { m.vx = 0; m.vz = 0; }
          moveEntity(world, m, dt, def.hw, def.bh, true);
          if (pdist < 1.35 && Math.abs(pdy) < 1.6 && m.attackCd <= 0) {
            m.attackCd = 1.1;
            game.damagePlayer(def.dmg, pdx / (pdist || 1), pdz / (pdist || 1));
            game.audio.play('zombieHit');
          }
        } else { // slime
          m.hopT -= dt;
          if (m.onGround && m.hopT <= 0) {
            m.hopT = 0.9 + Math.random() * 0.9;
            let ax, az;
            if (pdist < 18 && pdist > 0.1) { ax = pdx / pdist; az = pdz / pdist; }
            else { const a = Math.random() * Math.PI * 2; ax = Math.cos(a); az = Math.sin(a); }
            m.vx = ax * def.speed; m.vz = az * def.speed; m.vy = 4.6;
          }
          if (m.onGround) { m.vx *= Math.exp(-9 * dt); m.vz *= Math.exp(-9 * dt); }
          moveEntity(world, m, dt, def.hw, def.bh, true);
          if (pdist < 1.25 && Math.abs(pdy) < 1.2 && m.attackCd <= 0) {
            m.attackCd = 1.0;
            game.damagePlayer(def.dmg, pdx / (pdist || 1), pdz / (pdist || 1));
            game.audio.play('slimeHit');
          }
        }
      }
      // ---- spawning ----
      if (list.length < 20) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnTimer = night ? 1.6 : 3.5;
          if (night) this.trySpawnZombie(world, player, env);
        }
        this.slimeTimer -= dt;
        if (this.slimeTimer <= 0) {
          this.slimeTimer = 3.0;
          this.trySpawnSlime(world, player, env);
        }
      }
    }
    trySpawnZombie(world, player, env) {
      let zombies = 0;
      for (const m of this.list) if (m.type === 'zombie') zombies++;
      if (zombies >= 5) return;
      for (let tries = 0; tries < 8; tries++) {
        const ang = Math.random() * Math.PI * 2;
        const r = 18 + Math.random() * 16;
        const x = Math.floor(player.x + Math.cos(ang) * r), z = Math.floor(player.z + Math.sin(ang) * r);
        if (x < 3 || x >= world.WX - 3 || z < 3 || z >= world.WZ - 3) continue;
        const y = world.topSolidY(x, z);
        if (y < world.sea || y >= world.WY - 3) continue;
        if (world.get(x, y + 1, z) !== 0 || world.get(x, y + 2, z) !== 0) continue;
        this.spawn('zombie', x + 0.5, y + 1, z + 0.5);
        return;
      }
    }
    trySpawnSlime(world, player, env) {
      let slimes = 0;
      for (const m of this.list) if (m.type === 'slime') slimes++;
      if (slimes >= 4) return;
      for (let tries = 0; tries < 16; tries++) {
        const ang = Math.random() * Math.PI * 2;
        const r = 12 + Math.random() * 18;
        const x = Math.floor(player.x + Math.cos(ang) * r), z = Math.floor(player.z + Math.sin(ang) * r);
        if (x < 3 || x >= world.WX - 3 || z < 3 || z >= world.WZ - 3) continue;
        const y = 3 + ((Math.random() * 24) | 0);
        if (world.get(x, y, z) !== 0 || world.get(x, y + 1, z) !== 0) continue;
        if (!world.solidAt(x, y - 1, z)) continue;
        // must be dark
        const idx = x | (z << world.bits) | (y << (world.bits * 2));
        if (world.blk[idx] > 3) continue;
        if (world.sky[idx] > 4) continue;
        this.spawn('slime', x + 0.5, y, z + 0.5);
        return;
      }
    }
  }
  MB.MobSystem = MobSystem;
})();
