/* Extra visual checks: spawn vista, mobs, torch/cave lighting, water, dusk/night. */
const { chromium } = require('/tmp/gbtest/node_modules/playwright-core');
const path = require('path');
const fs = require('fs');
const OUT = '/tmp/gbtest/out';
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/sbin/google-chrome', headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--mute-audio'],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 980 }, deviceScaleFactor: 1 });
  page.on('pageerror', err => console.log('[pageerror]', err.message + '\n' + err.stack));
  page.on('console', msg => { if (msg.type() === 'error') console.log('[console.error]', msg.text()); });
  await page.goto(URL);
  await page.waitForTimeout(900);
  const lcd = page.locator('#lcd');
  const shot = async (n) => { await lcd.screenshot({ path: path.join(OUT, n + '.png') }); };

  // title panorama
  await shot('x01_title');
  // seed 17 new world (256)
  await page.evaluate(() => { MINEBOY.newWorld(17); });
  await page.waitForTimeout(500);
  const sp = await page.evaluate(() => ({ spawn: MINEBOY.game.world.spawn, p: { x: MINEBOY.game.player.x, y: MINEBOY.game.player.y, z: MINEBOY.game.player.z, yaw: MINEBOY.game.player.yaw } }));
  console.log('seed17 spawn:', JSON.stringify(sp));
  await shot('x02_seed17_spawn');

  // seed 12345 spawn
  await page.evaluate(() => { MINEBOY.newWorld(12345); });
  await page.waitForTimeout(500);
  await shot('x03_seed12345_spawn');

  // noon / dusk / night on seed 17
  await page.evaluate(() => { MINEBOY.newWorld(17); });
  await page.waitForTimeout(400);
  for (const [name, f] of [['dusk', 0.49], ['night', 0.72], ['midnight', 0.75]]) {
    await page.evaluate((f) => { const g = MINEBOY.game; g.time = f * MB.DAY_LEN; g.held.attack = false; }, f);
    await page.waitForTimeout(260);
    await shot('x04_' + name);
  }

  // mob lineup at day on seed 17
  const mobInfo = await page.evaluate(async () => {
    const g = MINEBOY.game, w = g.world, p = g.player, sp = w.spawn;
    g.time = 0.2 * MB.DAY_LEN;
    MINEBOY.teleport(sp.x, sp.y, sp.z, sp.yaw, -0.12);
    await new Promise(r => setTimeout(r, 400));
    g.mobs.list.length = 0;
    // clear a flat strip ahead of the player by scanning along the look dir
    const fx = Math.sin(sp.yaw), fz = Math.cos(sp.yaw);
    const rx = Math.cos(sp.yaw), rz = -Math.sin(sp.yaw);
    // flatten a small area in front at the player's y
    const baseY = Math.floor(p.y);
    for (let d = 1; d <= 8; d++) for (let s = -4; s <= 4; s++) {
      const x = Math.floor(p.x + fx * d + rx * s), z = Math.floor(p.z + fz * d + rz * s);
      for (let y = baseY; y < baseY + 4; y++) w.data[x | (z << 8) | (y << 16)] = 0;
      w.data[x | (z << 8) | ((baseY - 1) << 16)] = MB.B.GRASS;
    }
    w.relightBox(Math.floor(p.x) - 12, 0, Math.floor(p.z) - 12, Math.floor(p.x) + 12, 63, Math.floor(p.z) + 12);
    const types = ['pig', 'zombie', 'slime'];
    const mobs = [];
    types.forEach((t, i) => {
      const d = 2.4 + i * 1.7;
      mobs.push(g.mobs.spawn(t, p.x + fx * d + rx * (i - 1) * 0.4, baseY, p.z + fz * d + rz * (i - 1) * 0.4));
    });
    return mobs.map(m => ({ type: m.type, x: +m.x.toFixed(1), y: m.y, z: +m.z.toFixed(1) }));
  });
  console.log('mobs:', JSON.stringify(mobInfo));
  await page.waitForTimeout(120);
  await shot('x05_mobs_day');
  // night mobs
  await page.evaluate(() => { MINEBOY.game.time = 0.74 * MB.DAY_LEN; MINEBOY.game.mobs.list.forEach(m => m.hurt = 0); });
  await page.waitForTimeout(200);
  await shot('x06_mobs_night');

  // torch-lit dark room: build a small cavity and place a torch
  await page.evaluate(async () => {
    const g = MINEBOY.game, w = g.world, p = g.player, sp = w.spawn;
    g.time = 0.2 * MB.DAY_LEN;
    g.mobs.list.length = 0;
    MINEBOY.teleport(sp.x, sp.y, sp.z, sp.yaw, -0.1);
    await new Promise(r => setTimeout(r, 350));
    // carve a room ahead into the terrain (if hill) or build one: create 7x5x7 room of stone with air inside
    const px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
    const cx = px, cz = pz - 5;
    for (let y = py - 1; y <= py + 5; y++) for (let z = cz - 4; z <= cz + 4; z++) for (let x = cx - 4; x <= cx + 4; x++) {
      const shell = (y === py - 1 || y === py + 5 || z === cz - 4 || z === cz + 4 || x === cx - 4 || x === cx + 4);
      w.data[x | (z << 8) | (y << 16)] = shell ? MB.B.STONE : 0;
    }
    // doorway facing player
    for (let y = py; y <= py + 1; y++) w.data[cx | ((cz + 4) << 8) | (y << 16)] = 0;
    w.relightBox(cx - 12, 0, cz - 12, cx + 12, 63, cz + 12);
    p.x = cx + 0.5; p.z = cz + 4.9 + 1.2; p.y = py; p.yaw = Math.PI; p.pitch = -0.12;
    // put torch inside room
    w.setBlock(cx, py, cz, MB.B.TORCH, true);
  });
  await page.waitForTimeout(250);
  await shot('x07_torch_room');

  // water: find a water column near player and teleport to shore looking at it
  const waterInfo = await page.evaluate(async () => {
    const g = MINEBOY.game, w = g.world, sp = w.spawn;
    let best = null, bd = 1e9;
    for (let z = 4; z < w.WZ - 4; z += 2) for (let x = 4; x < w.WX - 4; x += 2) {
      if (w.get(x, w.sea, z) === MB.B.WATER && w.get(x, w.sea - 1, z) === MB.B.WATER) {
        const d = (x - sp.x) ** 2 + (z - sp.z) ** 2; if (d < bd) { bd = d; best = { x, z }; }
      }
    }
    if (!best) return null;
    // stand on shore nearby
    for (const [ox, oz] of [[6, 0], [-6, 0], [0, 6], [0, -6], [5, 5], [-5, 5], [5, -5], [-5, -5], [8, 0], [0, 8], [-8, 0], [0, -8]]) {
      const tx = best.x + ox, tz = best.z + oz;
      const ty = w.topSolidY(tx, tz);
      if (ty <= w.sea) continue;
      const dx = best.x - tx, dz = best.z - tz;
      MINEBOY.teleport(tx + 0.5, ty + 1, tz + 0.5, Math.atan2(dx, dz), -0.25);
      return { water: best, stand: { x: tx, y: ty + 1, z: tz } };
    }
    return null;
  });
  console.log('water:', JSON.stringify(waterInfo));
  await page.evaluate(() => { const g = MINEBOY.game; g.time = 0.2 * MB.DAY_LEN; });
  await page.waitForTimeout(300);
  await shot('x08_water');

  await browser.close();
})();
