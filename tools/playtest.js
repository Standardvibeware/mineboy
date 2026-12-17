/* Drive the game via debug API and capture LCD screenshots. Usage: node tools/playtest.js */
const { chromium } = require('/tmp/gbtest/node_modules/playwright-core');
const path = require('path');
const fs = require('fs');
const OUT = '/tmp/gbtest/out';
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/sbin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 980 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error' || msg.type() === 'warning') console.log('[console]', msg.type(), msg.text()); });
  page.on('pageerror', err => { errors.push(err); console.log('[pageerror]', err.message, '\n', err.stack); });
  await page.goto(URL);
  await page.waitForTimeout(1000);
  const lcd = page.locator('#lcd');
  await lcd.screenshot({ path: path.join(OUT, '01_title.png') });

  // start a known world
  const t = await page.evaluate(() => {
    const t0 = performance.now();
    MINEBOY.startSeed(12345);
    return { ms: performance.now() - t0, state: MINEBOY.game.state, spawn: MINEBOY.game.world.spawn, player: { x: MINEBOY.game.player.x, y: MINEBOY.game.player.y, z: MINEBOY.game.player.z } };
  });
  console.log('startSeed:', JSON.stringify(t));
  await page.waitForTimeout(400);
  await lcd.screenshot({ path: path.join(OUT, '02_spawn.png') });
  const perf = await page.evaluate(() => {
    const g = MINEBOY.game;
    // benchmark render
    const r = g.renderer;
    const t0 = performance.now();
    for (let i = 0; i < 30; i++) r.render(g.world, g.playerCamera(), g.env, g.mobs.list);
    return (performance.now() - t0) / 30;
  });
  console.log('render ms/frame:', perf.toFixed(2));

  // look around in 4 directions
  for (let i = 1; i <= 3; i++) {
    await page.evaluate((i) => { MINEBOY.look(MINEBOY.game.player.yaw + Math.PI / 2 * i, -0.08); }, i);
    await page.waitForTimeout(150);
    await lcd.screenshot({ path: path.join(OUT, `03_view${i}.png`) });
  }
  // look down at ground
  await page.evaluate(() => { MINEBOY.look(0.7, -0.7); });
  await page.waitForTimeout(150);
  await lcd.screenshot({ path: path.join(OUT, '04_ground.png') });

  // demo world stats
  const info = await page.evaluate(() => {
    const g = MINEBOY.game, w = g.demoWorld;
    return { demoBits: w.bits, demoW: w.WX, sp: w.spawn, spawnTop: w.topSolidY(Math.floor(w.spawn.x), Math.floor(w.spawn.z)), titleY: g.titleY };
  });
  console.log('title info:', JSON.stringify(info));
  if (errors.length) console.log('ERRORS:', errors.length);
  await browser.close();
})();
