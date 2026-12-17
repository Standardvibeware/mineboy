/* Extra checks: mob sprites, tool tiers, eating, frame timing. */
const { chromium } = require('/tmp/gbtest/node_modules/playwright-core');
const path = require('path');
const fs = require('fs');
const OUT = '/tmp/gbtest/out';
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
const results = [];
function check(name, cond, extra) { results.push({ name, ok: !!cond }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/sbin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 980 } });
  page.on('pageerror', err => console.log('[pageerror]', err.message, '\n', err.stack));
  page.on('console', msg => { if (msg.type() === 'error') console.log('[console.error]', msg.text()); });
  await page.goto(URL);
  await page.waitForTimeout(900);
  const lcd = page.locator('#lcd');
  const shot = async (n) => lcd.screenshot({ path: path.join(OUT, n + '.png') });
  await page.evaluate(() => { MINEBOY.newWorld(17); });
  await page.waitForTimeout(400);

  // flatten + lineup each mob separately & shot
  const setup = await page.evaluate(() => {
    const g = MINEBOY.game, w = g.world, p = g.player, sp = w.spawn;
    g.time = 0.2 * MB.DAY_LEN;
    MINEBOY.teleport(sp.x, sp.y, sp.z, sp.yaw, -0.08);
    const fx = Math.sin(sp.yaw), fz = Math.cos(sp.yaw), rx = Math.cos(sp.yaw), rz = -Math.sin(sp.yaw);
    const baseY = Math.floor(p.y);
    for (let d = 1; d <= 9; d++) for (let s = -5; s <= 5; s++) {
      const x = Math.floor(p.x + fx * d + rx * s), z = Math.floor(p.z + fz * d + rz * s);
      for (let y = baseY; y < baseY + 5; y++) w.data[x | (z << 8) | (y << 16)] = 0;
      w.data[x | (z << 8) | ((baseY - 1) << 16)] = MB.B.GRASS;
    }
    w.relightBox(Math.floor(p.x) - 14, 0, Math.floor(p.z) - 14, Math.floor(p.x) + 14, 63, Math.floor(p.z) + 14);
    p.peakY = p.y;
    return { yaw: sp.yaw };
  });
  await page.waitForTimeout(300);
  for (const type of ['pig', 'zombie', 'slime']) {
    await page.evaluate((type) => {
      const g = MINEBOY.game; g.mobs.list.length = 0;
      const p = g.player; const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      g.mobs.spawn(type, p.x + fx * 3.2, p.y, p.z + fz * 3.2);
      g.time = 0.2 * MB.DAY_LEN;
    }, type);
    await page.waitForTimeout(120);
    await shot('y_mob_' + type);
  }
  // mobs at night
  await page.evaluate(() => {
    const g = MINEBOY.game, p = g.player; g.mobs.list.length = 0;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    g.mobs.spawn('pig', p.x + fx * 2.6 - 0.8, p.y, p.z + fz * 2.6);
    g.mobs.spawn('zombie', p.x + fx * 3.4, p.y, p.z + fz * 3.4);
    g.mobs.spawn('slime', p.x + fx * 2.6 + 1.0, p.y, p.z + fz * 2.6);
    g.time = 0.74 * MB.DAY_LEN;
  });
  await page.waitForTimeout(150);
  await shot('y_mobs_night');

  // tool tier tests: stone block in front
  const tierRes = await page.evaluate(async () => {
    const g = MINEBOY.game, w = g.world, p = g.player;
    g.time = 0.2 * MB.DAY_LEN; g.mobs.list.length = 0;
    MINEBOY.look(p.yaw, -0.55);
    await new Promise(r => setTimeout(r, 150));
    const t = g.target;
    if (!t) return { err: 'no target' };
    // replace target block with stone
    w.setBlock(t.x, t.y, t.z, MB.B.STONE, true);
    await new Promise(r => setTimeout(r, 120));
    const tgt = () => { const tt = g.target; return tt ? { x: tt.x, y: tt.y, z: tt.z, b: MB.BLOCKS[tt.block].name } : null; };
    g.sel = 0; g.hotbar = [0,0,0,0,0,0,0,0,0]; g.inv = {};
    g.hold('attack', true);
    await new Promise(r => setTimeout(r, 700));
    const handBlock = w.get(t.x, t.y, t.z);
    const handToast = g.toastMsg;
    g.hold('attack', false);
    await new Promise(r => setTimeout(r, 100));
    // now with wood pick
    g.giveItem(MB.I.WOOD_PICK, 1); g.selectSlot(0);
    MINEBOY.look(p.yaw, -0.55);
    g.hold('attack', true);
    await new Promise(r => setTimeout(r, 1800));
    g.hold('attack', false);
    return { handBlock: MB.BLOCKS[handBlock].name, handToast, afterPick: MB.BLOCKS[w.get(t.x, t.y, t.z)].name, inv: { ...g.inv } };
  });
  console.log('tier test:', JSON.stringify(tierRes));
  check('hand cannot mine stone', tierRes.handBlock === 'STONE', tierRes);
  check('hint mentions WOOD PICKAXE', (tierRes.handToast || '').includes('WOOD PICKAXE'), tierRes.handToast);
  check('wood pick mines stone -> cobble', (tierRes.inv && (tierRes.inv[7] || 0) >= 1), tierRes.inv);

  // eating test
  const eatRes = await page.evaluate(async () => {
    const g = MINEBOY.game, p = g.player;
    p.hp = 10; g.giveItem(MB.I.COOKED_PORK, 2);
    const slot = g.hotbar.indexOf(MB.I.COOKED_PORK); g.selectSlot(slot);
    g.hold('use', true); await new Promise(r => setTimeout(r, 60)); g.hold('use', false);
    await new Promise(r => setTimeout(r, 100));
    return { hp: p.hp, pork: g.inv[MB.I.COOKED_PORK] || 0 };
  });
  check('eating cooked pork heals +8', eatRes.hp === 18 && eatRes.pork === 1, eatRes);

  // frame timing in play (rAF deltas)
  const timing = await page.evaluate(() => new Promise(res => {
    const deltas = []; let last = performance.now(); let n = 0;
    function loop(now) {
      deltas.push(now - last); last = now; n++;
      if (n < 90) requestAnimationFrame(loop);
      else { deltas.shift(); deltas.sort((a, b) => a - b); res({ median: deltas[deltas.length >> 1], p90: deltas[(deltas.length * 0.9) | 0], max: deltas[deltas.length - 1] }); }
    }
    requestAnimationFrame(loop);
  }));
  console.log('frame timing (ms):', JSON.stringify(timing));
  check('median frame interval <= 40ms (headless rAF is 30 Hz; CPU work measured ~11ms)', timing.median <= 40, timing);

  // simulate long play: 500 sim steps to detect exceptions
  const simOk = await page.evaluate(() => {
    try {
      const g = MINEBOY.game;
      for (let i = 0; i < 300; i++) { g.held.fwd = i % 40 < 20; g.held.turnR = i % 90 > 60; g.update(1 / 30); }
      g.held.fwd = false; g.held.turnR = false;
      return { state: g.state, hp: g.player.hp, mobs: g.mobs.list.length, time: Math.round(g.time) };
    } catch (e) { return { err: String(e && e.stack || e) }; }
  });
  console.log('long sim:', JSON.stringify(simOk));
  check('300-step simulation throws nothing', !simOk.err, simOk);

  const failed = results.filter(r => !r.ok);
  console.log('\n==== ' + (results.length - failed.length) + '/' + results.length + ' checks passed ====');
  await browser.close();
})();
