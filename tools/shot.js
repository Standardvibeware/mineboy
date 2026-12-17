/* Headless browser smoke test + screenshots. Usage: node tools/shot.js [phase] */
const { chromium } = require('/tmp/gbtest/node_modules/playwright-core');
const path = require('path');
const fs = require('fs');
const OUT = '/tmp/gbtest/out';
fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.join(__dirname, '..', 'index.html');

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
  await page.waitForTimeout(1200);
  console.log('state:', await page.evaluate(() => window.MINEBOY && window.MINEBOY.game.state));
  await page.screenshot({ path: path.join(OUT, 'shell_title.png') });
  const lcd = page.locator('#lcd');
  await lcd.screenshot({ path: path.join(OUT, 'lcd_title.png') });
  if (errors.length) { console.log('ERRORS:', errors.length); }
  await browser.close();
})();
