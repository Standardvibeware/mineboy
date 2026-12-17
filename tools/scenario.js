/* End-to-end scenario test: title -> play -> mine -> craft -> place -> smelt -> mobs -> save/load. */
const { chromium } = require('/tmp/gbtest/node_modules/playwright-core');
const path = require('path');
const fs = require('fs');
const OUT = '/tmp/gbtest/out';
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
const C = { LOG: 8, PLANKS: 9, TABLE: 19, FURNACE: 20, STICK: 100, COAL: 101, RAW_IRON: 102, IRON_INGOT: 103, RAW_PORK: 107, WOOD_PICK: 110, TORCH: 22, COAL_ORE: 15, DIRT: 3 };
const results = [];
function check(name, cond, extra) { results.push({ name, ok: !!cond, extra }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }

(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/sbin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 980 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') { console.log('[console.error]', msg.text()); errors.push(msg.text()); } });
  page.on('pageerror', err => { console.log('[pageerror]', err.message, '\n', err.stack); errors.push(err.message); });
  await page.goto(URL);
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) { /* ignore */ } });
  await page.reload();
  await page.waitForTimeout(900);
  const lcd = page.locator('#lcd');
  const shot = async (name) => { await lcd.screenshot({ path: path.join(OUT, name + '.png') }); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const key = async (k, wait) => { await page.keyboard.press(k); await page.waitForTimeout(wait === undefined ? 90 : wait); };
  const useOnce = async () => { await ev(() => MINEBOY.hold('use', true)); await page.waitForTimeout(50); await ev(() => MINEBOY.hold('use', false)); await page.waitForTimeout(90); };

  // 0. title
  check('title state', await ev(() => MINEBOY.game.state === 'title'));
  await shot('t00_title');
  await page.screenshot({ path: path.join(OUT, 't00_shell.png') });

  // 1. start new world via keyboard
  await key('Enter', 0);
  await page.waitForFunction(() => window.MINEBOY.game.state === 'play', null, { timeout: 8000 });
  await page.waitForTimeout(350);
  const st = await ev(() => ({ x: MINEBOY.game.player.x, y: MINEBOY.game.player.y, z: MINEBOY.game.player.z, hp: MINEBOY.game.player.hp, seed: MINEBOY.game.world.seed }));
  console.log('started:', st);
  check('play state & hp 20', st.hp === 20);
  await shot('t02_spawn');

  // 2. keyboard movement
  await page.keyboard.down('w');
  await page.waitForTimeout(600);
  await page.keyboard.up('w');
  const st2 = await ev(() => ({ x: MINEBOY.game.player.x, y: MINEBOY.game.player.y, z: MINEBOY.game.player.z }));
  const moved = Math.hypot(st2.x - st.x, st2.z - st.z);
  check('W moves player', moved > 1.0, { moved: +moved.toFixed(2) });
  // jump (wait until standing still on ground first)
  await page.waitForTimeout(500);
  const yBefore = await ev(() => MINEBOY.game.player.y);
  await page.keyboard.down('Space'); await page.waitForTimeout(200);
  const yMid = await ev(() => MINEBOY.game.player.y);
  await page.keyboard.up('Space'); await page.waitForTimeout(600);
  check('Space jumps', yMid > yBefore + 0.3, { yBefore: +yBefore.toFixed(2), yMid: +yMid.toFixed(2) });
  // mouse drag look
  const yaw0 = await ev(() => MINEBOY.game.player.yaw);
  await page.mouse.move(420, 360);
  await page.mouse.down();
  await page.mouse.move(520, 360, { steps: 5 });
  await page.mouse.up();
  const yaw1 = await ev(() => MINEBOY.game.player.yaw);
  check('mouse drag looks', Math.abs(yaw1 - yaw0) > 0.05, { yaw0: +yaw0.toFixed(2), yaw1: +yaw1.toFixed(2) });

  // 3. mining a tree log
  const mineInfo = await ev(() => {
    const g = MINEBOY.game, w = g.world, p = g.player;
    let best = null, bd = 1e9;
    for (let z = 3; z < w.WZ - 3; z++) for (let x = 3; x < w.WX - 3; x++) {
      for (let y = 8; y < 48; y++) {
        if (w.get(x, y, z) !== MB.B.LOG) continue;
        // check a standable spot near the log at a similar height, within reach
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const tx = x + ox, tz = z + oz;
          if (tx < 1 || tz < 1 || tx >= w.WX - 1 || tz >= w.WZ - 1) continue;
          let ty = 63; // ground level ignoring canopy
          for (; ty >= 0; ty--) { const bb = w.get(tx, ty, tz); if (bb && bb !== MB.B.LEAVES && bb !== MB.B.LOG) break; }
          const sy = ty + 1;
          if (Math.abs(sy - (y + 1)) > 1.3) continue;
          if (w.get(tx, sy, tz) !== 0 || w.get(tx, sy + 1, tz) !== 0) continue;
          const ex0 = tx + 0.5, ey0 = sy + 1.62, ez0 = tz + 0.5;
          const ddx = x + 0.5 - ex0, ddy = y + 0.5 - ey0, ddz = z + 0.5 - ez0;
          const d = Math.hypot(ddx, ddy, ddz);
          if (d > 4.0) continue;
          const rc = w.raycast(ex0, ey0, ez0, ddx / d, ddy / d, ddz / d, 4.6);
          if (!rc || rc.block !== MB.B.LOG || rc.x !== x || rc.y !== y || rc.z !== z) continue;
          const dd = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
          if (dd < bd) { bd = dd; best = { x, y, z, stand: { x: tx + 0.5, y: sy, z: tz + 0.5 } }; }
          break;
        }
      }
    }
    if (!best) return null;
    MINEBOY.teleport(best.stand.x, best.stand.y, best.stand.z);
    const ex = best.stand.x, ey = best.stand.y + 1.62, ez = best.stand.z;
    const dx = best.x + 0.5 - ex, dy = best.y + 0.5 - ey, dz = best.z + 0.5 - ez;
    MINEBOY.look(Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz)));
    return { log: { x: best.x, y: best.y, z: best.z }, stand: best.stand, dist: Math.hypot(dx, dy, dz) };
  });
  console.log('mine setup:', JSON.stringify(mineInfo));
  check('found log to mine', !!mineInfo);
  if (mineInfo) {
    await page.waitForTimeout(150);
    await ev(() => MINEBOY.hold('attack', true));
    await page.waitForTimeout(350);
    await shot('t03_mining');
    await page.waitForTimeout(1500);
    await ev(() => MINEBOY.hold('attack', false));
    const after = await ev((t) => ({ block: MINEBOY.game.world.get(t.log.x, t.log.y, t.log.z), inv: MINEBOY.game.inv, hotbar: MINEBOY.game.hotbar, sel: MINEBOY.game.sel, target: MINEBOY.game.labelBase }), mineInfo);
    console.log('after mine:', JSON.stringify(after));
    check('log mined to air', after.block === 0);
    check('got LOG item', (after.inv[C.LOG] || 0) >= 1);
    await page.waitForTimeout(100);
    await shot('t04_mined');
  }

  // 4. crafting via C
  await key('c', 150);
  check('craft screen opens', await ev(() => MINEBOY.game.state === 'craft'));
  await shot('t05_craft');
  await key('Enter', 120);
  const inv2 = await ev(() => ({ inv: MINEBOY.game.inv, state: MINEBOY.game.state, sel: MINEBOY.game.menu.sel }));
  check('crafted PLANKS x4', (inv2.inv[C.PLANKS] || 0) >= 4, inv2.inv);
  await key('ArrowDown', 60); await key('Enter', 110);
  const inv3 = await ev(() => MINEBOY.game.inv);
  check('crafted STICKS x4', (inv3[C.STICK] || 0) >= 4);
  // give logs, craft plenty of planks, then table
  await ev(() => { MINEBOY.give(MB.B.LOG, 6); });
  await key('ArrowUp', 60);
  for (let i = 0; i < 4; i++) await key('Enter', 70);
  await key('ArrowDown', 50); await key('ArrowDown', 60);
  await key('Enter', 100);
  const inv4 = await ev(() => MINEBOY.game.inv);
  check('crafted TABLE', (inv4[C.TABLE] || 0) >= 1);
  await shot('t06_craft_after');
  await key('Escape', 120);
  check('back to play from craft', await ev(() => MINEBOY.game.state === 'play'));

  // 5. place crafting table
  const aimed = await ev(async (withTable) => {
    const g = MINEBOY.game, w = g.world, p = g.player, sp = w.spawn;
    // flatten a 9x9 pad at spawn so aiming/placing doesn't depend on random terrain
    {
      const sp0 = w.spawn; const bx = Math.floor(sp0.x), bz = Math.floor(sp0.z), by = sp0.y;
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
        const x = bx + dx, z = bz + dz;
        for (let y = by; y < by + 4; y++) w.data[x | (z << 8) | (y << 16)] = 0;
        w.data[x | (z << 8) | ((by - 1) << 16)] = MB.B.GRASS;
      }
      w.relightBox(bx - 10, 0, bz - 10, bx + 10, 63, bz + 10);
    }
    MINEBOY.teleport(sp.x, sp.y, sp.z, sp.yaw, -0.85);
    await new Promise(r => setTimeout(r, 350));
    let ok = false;
    for (let i = 0; i < 14 && !ok; i++) {
      const yaw = sp.yaw + i * 0.45;
      for (const pitch of [-0.82, -0.72, -0.95]) {
        MINEBOY.look(yaw, pitch);
        await new Promise(r => setTimeout(r, 45));
        const t = g.target;
        if (!t) continue;
        if (t.block === MB.B.TABLE || t.block === MB.B.FURNACE || t.block === MB.B.TORCH) continue;
        if (t.face !== 2) continue;
        const px = t.x, py = t.y + 1, pz = t.z;
        const cur = w.get(px, py, pz);
        if (cur !== 0 && cur !== MB.B.WATER) continue;
        // not overlapping player
        if (p.x + 0.3 > px && p.x - 0.3 < px + 1 && p.y + 1.8 > py && p.y < py + 1 && p.z + 0.3 > pz && p.z - 0.3 < pz + 1) continue;
        ok = true; break;
      }
    }
    if (withTable) { const i = g.hotbar.indexOf(MB.B.TABLE); if (i >= 0) g.selectSlot(i); }
    return { ok, target: g.target && { b: MB.BLOCKS[g.target.block].name, x: g.target.x, y: g.target.y, z: g.target.z, face: g.target.face } };
  }, true);
  console.log('aimed at ground for table:', JSON.stringify(aimed));
  await page.waitForTimeout(100);
  await useOnce();
  await page.waitForTimeout(120);
  const placedInfo = await ev(() => {
    const g = MINEBOY.game, p = g.player;
    let found = null; const px = Math.floor(p.x), pz = Math.floor(p.z), py = Math.floor(p.y);
    for (let y = py - 2; y <= py + 2 && !found; y++) for (let z = pz - 3; z <= pz + 3 && !found; z++) for (let x = px - 3; x <= px + 3; x++) if (g.world.get(x, y, z) === MB.B.TABLE) { found = { x, y, z }; break; }
    return { found, nearTable: g.nearTable(), inv: g.inv };
  });
  check('placed crafting table in world', !!placedInfo.found, placedInfo.found);
  check('nearTable() true', placedInfo.nearTable === true);
  await shot('t07_table_placed');

  // open table via use (walk to an exposed side and aim until it is the target)
  const aimTable = await ev(async (f) => {
    const g = MINEBOY.game, w = g.world;
    for (const [ox, oz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [2, 0], [-2, 0], [0, 2], [0, -2], [0, 0]]) {
      const tx = f.x + ox, tz = f.z + oz;
      const tyy = w.topSolidY(tx, tz);
      if (ox !== 0 || oz !== 0) {
        if (w.get(tx, tyy + 1, tz) !== 0 || w.get(tx, tyy + 2, tz) !== 0) continue;
      }
      const sy = tyy + 1;
      MINEBOY.teleport(tx + 0.5, sy, tz + 0.5);
      for (const ay of [0.5, 0.25, 0.75]) {
        const dx = f.x + 0.5 - (tx + 0.5), dy = f.y + ay - (sy + 1.62), dz = f.z + 0.5 - (tz + 0.5);
        MINEBOY.look(Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz)));
        await new Promise(r => setTimeout(r, 70));
        if (g.target && g.target.block === MB.B.TABLE) return { ok: true, tx, sy, tz };
      }
    }
    return { ok: false };
  }, placedInfo.found);
  console.log('aim at table:', JSON.stringify(aimTable));
  await page.waitForTimeout(80);
  await useOnce();
  check('using TABLE opens craft screen', await ev(() => MINEBOY.game.state === 'craft'), aimTable);
  await ev(() => { MINEBOY.give(MB.B.PLANKS, 6); MINEBOY.give(MB.I.STICK, 4); MINEBOY.give(MB.I.COAL, 4); MINEBOY.give(MB.I.RAW_IRON, 3); MINEBOY.give(MB.B.FURNACE, 1); MINEBOY.give(MB.B.COBBLE, 4); });
  // sel currently 0 -> WOOD_PICK is index 4
  for (let i = 0; i < 4; i++) await key('ArrowDown', 50);
  await shot('t09_craft_woodpick');
  await key('Enter', 110);
  const inv5 = await ev(() => MINEBOY.game.inv);
  check('crafted WOOD_PICK', (inv5[C.WOOD_PICK] || 0) >= 1, inv5);
  // TORCH is index 3
  await key('ArrowUp', 60);
  await key('Enter', 110);
  const inv6 = await ev(() => MINEBOY.game.inv);
  check('crafted TORCH x4', (inv6[C.TORCH] || 0) >= 4);
  await key('Escape', 120);

  // 6. night + place torch
  await ev(() => { const g = MINEBOY.game; g.time = 0.78 * MB.DAY_LEN; g.held.attack = false; g.held.use = false; });
  await page.waitForTimeout(200);
  await shot('t10_night');
  // if the hotbar is full, assign the torch through the ITEMS screen (also tests that flow)
  const torchInBar = await ev(() => MINEBOY.game.hotbar.indexOf(MB.B.TORCH));
  if (torchInBar < 0) {
    await key('e', 160);
    check('items screen opens for hotbar swap', await ev(() => MINEBOY.game.state === 'items'));
    const tIdx = await ev(() => MINEBOY.game.itemsList.indexOf(MB.B.TORCH));
    for (let i = 0; i < 6; i++) await key('ArrowUp', 45);
    for (let i = 0; i < 7; i++) await key('ArrowLeft', 45);
    for (let i = 0; i < tIdx; i++) await key('ArrowRight', 55);
    await key('Enter', 160);
    const swapped = await ev(() => ({ state: MINEBOY.game.state, selId: MINEBOY.game.selectedId(), inBar: MINEBOY.game.hotbar.indexOf(MB.B.TORCH) }));
    check('items screen assigns TORCH to hotbar', swapped.inBar >= 0 && swapped.selId === C.TORCH, swapped);
    await shot('t15b_items_assigned');
  }
  await ev(async () => {
    const g = MINEBOY.game, w = g.world, p = g.player, sp = w.spawn;
    MINEBOY.teleport(sp.x, sp.y, sp.z, sp.yaw, -0.82);
    await new Promise(r => setTimeout(r, 350));
    let ok = false;
    for (let i = 0; i < 14 && !ok; i++) {
      for (const pitch of [-0.82, -0.72, -0.95]) {
        MINEBOY.look(sp.yaw + i * 0.45, pitch);
        await new Promise(r => setTimeout(r, 45));
        const t = g.target;
        if (!t || t.face !== 2) continue;
        if (t.block === MB.B.TABLE || t.block === MB.B.FURNACE || t.block === MB.B.TORCH) continue;
        const px = t.x, py = t.y + 1, pz = t.z;
        const cur = w.get(px, py, pz);
        if (cur !== 0 && cur !== MB.B.WATER) continue;
        if (p.x + 0.3 > px && p.x - 0.3 < px + 1 && p.y + 1.8 > py && p.y < py + 1 && p.z + 0.3 > pz && p.z - 0.3 < pz + 1) continue;
        ok = true; break;
      }
    }
    const i = g.hotbar.indexOf(MB.B.TORCH); if (i >= 0) g.selectSlot(i);
  });
  await page.waitForTimeout(150);
  const beforeTorch = await ev(() => ({ target: MINEBOY.game.labelBase, inv: MINEBOY.game.inv[MB.B.TORCH] || 0 }));
  await useOnce();
  await page.waitForTimeout(250);
  const torchPlaced = await ev(() => {
    const g = MINEBOY.game, w = g.world, p = g.player;
    let n = 0; const px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
    for (let y = py - 2; y <= py + 2; y++) for (let z = pz - 5; z <= pz + 5; z++) for (let x = px - 5; x <= px + 5; x++) if (w.get(x, y, z) === MB.B.TORCH) n++;
    return { torches: n, invTorch: g.inv[MB.B.TORCH] || 0 };
  });
  console.log('torch:', JSON.stringify(beforeTorch), '->', JSON.stringify(torchPlaced));
  check('torch placed at night', torchPlaced.torches >= 1, torchPlaced);
  await shot('t11_night_torch');

  // 7. furnace smelting
  await ev(async () => {
    const g = MINEBOY.game, w = g.world, p = g.player, sp = w.spawn;
    g.time = 0.1 * MB.DAY_LEN; g.held.attack = false; g.held.use = false;
    // flatten a 9x9 pad at spawn so aiming/placing doesn't depend on random terrain
    {
      const sp0 = w.spawn; const bx = Math.floor(sp0.x), bz = Math.floor(sp0.z), by = sp0.y;
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
        const x = bx + dx, z = bz + dz;
        for (let y = by; y < by + 4; y++) w.data[x | (z << 8) | (y << 16)] = 0;
        w.data[x | (z << 8) | ((by - 1) << 16)] = MB.B.GRASS;
      }
      w.relightBox(bx - 10, 0, bz - 10, bx + 10, 63, bz + 10);
    }
    MINEBOY.teleport(sp.x, sp.y, sp.z, sp.yaw + Math.PI, -0.82);
    await new Promise(r => setTimeout(r, 350));
    let ok = false;
    for (let i = 0; i < 14 && !ok; i++) {
      for (const pitch of [-0.82, -0.72, -0.95]) {
        MINEBOY.look(sp.yaw + Math.PI + i * 0.45, pitch);
        await new Promise(r => setTimeout(r, 45));
        const t = g.target;
        if (!t || t.face !== 2) continue;
        if (t.block === MB.B.TABLE || t.block === MB.B.FURNACE || t.block === MB.B.TORCH) continue;
        const px = t.x, py = t.y + 1, pz = t.z;
        const cur = w.get(px, py, pz);
        if (cur !== 0 && cur !== MB.B.WATER) continue;
        if (p.x + 0.3 > px && p.x - 0.3 < px + 1 && p.y + 1.8 > py && p.y < py + 1 && p.z + 0.3 > pz && p.z - 0.3 < pz + 1) continue;
        ok = true; break;
      }
    }
    const i = g.hotbar.indexOf(MB.B.FURNACE); if (i >= 0) g.selectSlot(i);
    window.__furnaceAim = ok;
  });
  await page.waitForTimeout(150);
  await useOnce();
  await page.waitForTimeout(120);
  const furnacePos = await ev(() => {
    const g = MINEBOY.game, w = g.world, p = g.player;
    let found = null; const px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
    for (let y = py - 2; y <= py + 2 && !found; y++) for (let z = pz - 3; z <= pz + 3 && !found; z++) for (let x = px - 3; x <= px + 3; x++) if (w.get(x, y, z) === MB.B.FURNACE) { found = { x, y, z }; break; }
    return found;
  });
  check('placed furnace', !!furnacePos);
  if (furnacePos) {
    const aimFurnace = await ev(async (f) => {
      const g = MINEBOY.game, w = g.world;
      for (const [ox, oz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [2, 0], [-2, 0], [0, 2], [0, -2], [0, 0]]) {
        const tx = f.x + ox, tz = f.z + oz;
        const tyy = w.topSolidY(tx, tz);
        if (ox !== 0 || oz !== 0) {
          if (w.get(tx, tyy + 1, tz) !== 0 || w.get(tx, tyy + 2, tz) !== 0) continue;
        }
        const sy = tyy + 1;
        MINEBOY.teleport(tx + 0.5, sy, tz + 0.5);
        for (const ay of [0.5, 0.25, 0.75]) {
          const dx = f.x + 0.5 - (tx + 0.5), dy = f.y + ay - (sy + 1.62), dz = f.z + 0.5 - (tz + 0.5);
          MINEBOY.look(Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz)));
          await new Promise(r => setTimeout(r, 70));
          if (g.target && g.target.block === MB.B.FURNACE) return true;
        }
      }
      return false;
    }, furnacePos);
    console.log('aim at furnace:', aimFurnace);
    await page.waitForTimeout(80);
    await useOnce();
    check('using FURNACE opens smelt screen', await ev(() => MINEBOY.game.state === 'furnace'));
    await shot('t12_furnace');
    await key('Enter', 130); // smelt RAW_IRON -> IRON_INGOT (row 0)
    const invS = await ev(() => ({ inv: MINEBOY.game.inv, state: MINEBOY.game.state }));
    check('smelted IRON_INGOT', (invS.inv[C.IRON_INGOT] || 0) >= 1, invS.inv);
    await shot('t13_furnace_after');
    await key('Escape', 120);
  }

  // 8. pause + items screens
  await ev(() => { const g = MINEBOY.game; g.held.attack = false; g.held.use = false; g.time = 0.12 * MB.DAY_LEN; });
  await page.waitForTimeout(120);
  await key('Escape', 160);
  check('pause opens', await ev(() => MINEBOY.game.state === 'pause'));
  await shot('t14_pause');
  await key('Escape', 160);
  check('pause closes', await ev(() => MINEBOY.game.state === 'play'));
  await key('e', 160);
  check('items opens', await ev(() => MINEBOY.game.state === 'items'));
  await shot('t15_items');
  await key('Escape', 140);
  check('items closes to play', await ev(() => MINEBOY.game.state === 'play'));
  await key('Escape', 140);
  check('pause reopens for shell test', await ev(() => MINEBOY.game.state === 'pause'));

  // 9. shell buttons: START resumes from pause
  await page.click('[data-btn="start"]');
  await page.waitForTimeout(160);
  check('shell START resumes from pause', await ev(() => MINEBOY.game.state === 'play'), await ev(() => MINEBOY.game.state));
  await page.click('[data-btn="select"]');
  await page.waitForTimeout(160);
  check('shell SELECT opens items', await ev(() => MINEBOY.game.state === 'items'), await ev(() => MINEBOY.game.state));
  await page.click('[data-btn="b"]');
  await page.waitForTimeout(160);
  check('shell B closes items', await ev(() => MINEBOY.game.state === 'play'), await ev(() => MINEBOY.game.state));

  // 10. mobs: spawn a pig in front and fight it
  const mobRes = await ev(() => {
    const g = MINEBOY.game, w = g.world, p = g.player;
    // flatten an area in front for a clean fight: teleport to open ground near spawn
    const sp = w.spawn; MINEBOY.teleport(sp.x, sp.y, sp.z, sp.yaw, 0);
    g.mobs.spawn('pig', sp.x + Math.sin(sp.yaw) * 2.2, sp.y, sp.z + Math.cos(sp.yaw) * 2.2);
    window.__testPig = g.mobs.list[g.mobs.list.length - 1];
    MINEBOY.look(sp.yaw, -0.25);
    return { mobs: g.mobs.list.length };
  });
  await page.waitForTimeout(200);
  await shot('t16_mob');
  const fight = await ev(async () => {
    const g = MINEBOY.game;
    // aim at the pig each frame while attacking
    const pig = window.__testPig;
    if (!pig) return { err: 'no pig' };
    const p = g.player;
    let hits = 0;
    g.hold('attack', true);
    for (let i = 0; i < 80; i++) {
      if (pig.dead) break;
      // stay in reach (simulates chasing it)
      const l = Math.hypot(pig.x - p.x, pig.z - p.z);
      if (l > 2.6) MINEBOY.teleport(pig.x, pig.y, pig.z, p.yaw, 0);
      const ex = p.x, ey = p.y + 1.62, ez = p.z;
      const dx = pig.x - ex, dy = pig.y + 0.4 - ey, dz = pig.z - ez;
      MINEBOY.look(Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz)));
      await new Promise(r => setTimeout(r, 120));
    }
    g.hold('attack', false);
    return { dead: pig.dead, hp: pig.hp, invPork: g.inv[MB.I.RAW_PORK] || 0, kills: g.stats.kills };
  });
  console.log('fight:', JSON.stringify(fight));
  check('pig can be killed with hand', fight.dead === true, fight);
  check('pig dropped RAW_PORK', (fight.invPork || 0) >= 1, fight);
  await page.waitForTimeout(120);
  await shot('t17_after_fight');

  // 11. death & respawn
  await ev(() => { const g = MINEBOY.game; g.player.invuln = 0; g.player.hp = 1; g.damagePlayer(5, 0, 0); });
  await page.waitForTimeout(200);
  check('death state', await ev(() => MINEBOY.game.state === 'dead'));
  await shot('t18_dead');
  await key('Enter', 200);
  check('respawn works', await ev(() => MINEBOY.game.state === 'play' && MINEBOY.game.player.hp === 20));

  // 12. save & reload -> continue
  const saved = await ev(() => MINEBOY.game.saveGame(false));
  check('saveGame returns true', saved === true);
  const preReload = await ev(() => ({ inv: MINEBOY.game.inv, seed: MINEBOY.game.world.seed }));
  await page.reload();
  await page.waitForTimeout(1000);
  const titleOpts = await ev(() => MINEBOY.game.titleOpts.map(o => o.id));
  check('save detected on title (CONTINUE present)', titleOpts.includes('continue'), titleOpts);
  await shot('t19_title_with_save');
  await key('Enter', 0);
  await page.waitForFunction(() => window.MINEBOY && MINEBOY.game.state === 'play', null, { timeout: 8000 });
  await page.waitForTimeout(300);
  const loaded = await ev(() => ({ inv: MINEBOY.game.inv, seed: MINEBOY.game.world.seed, x: MINEBOY.game.player.x, y: MINEBOY.game.player.y, z: MINEBOY.game.player.z }));
  console.log('preReload inv:', JSON.stringify(preReload.inv));
  console.log('loaded inv:', JSON.stringify(loaded.inv));
  check('continue restores seed & inventory', loaded.seed === preReload.seed && JSON.stringify(loaded.inv) === JSON.stringify(preReload.inv), { seed: loaded.seed });
  await shot('t20_continue');

  // 13. controls screen from title
  await key('Escape', 120);
  await ev(() => { MINEBOY.game.state = 'title'; MINEBOY.game.refreshTitleMenu(); });
  await page.waitForTimeout(100);
  await key('ArrowDown', 100); await key('ArrowDown', 100); // CONTROLS is last with save present
  await key('Enter', 160);
  check('controls screen opens', await ev(() => MINEBOY.game.state === 'controls'), await ev(() => ({ st: MINEBOY.game.state, opts: MINEBOY.game.titleOpts.map(o => o.id), sel: MINEBOY.game.titleSel })));
  await shot('t21_controls');
  await key('Enter', 150);

  const failed = results.filter(r => !r.ok);
  console.log('\n==== ' + (results.length - failed.length) + '/' + results.length + ' checks passed; page errors: ' + errors.length + ' ====');
  if (failed.length) console.log('FAILED:', failed.map(f => f.name));
  if (errors.length) console.log('ERRORS:', errors.slice(0, 5));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
