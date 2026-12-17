/* MINEBOY — HUD, title, menus and dialog screens (all drawn into 160x144 framebuffer) */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});
  const UI = {};
  const W = 160, H = 144;

  // ---------- tiny sprites ----------
  function buildHeart(mode) {
    const mask = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];
    const w = 9, h = 8;
    const out = new Uint8Array(w * h).fill(4);
    const inside = (x, y) => y >= 1 && y <= 6 && x >= 1 && x <= 7 && mask[y - 1][x - 1] === '1';
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (inside(x, y)) {
        if (mode === 'full') out[y * w + x] = 3;
        else if (mode === 'half') out[y * w + x] = (x <= 4) ? 3 : 4;
        else out[y * w + x] = 4;
      } else {
        let adj = false;
        for (let dy = -1; dy <= 1 && !adj; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (inside(x + dx, y + dy)) { adj = true; break; }
        }
        if (adj) out[y * w + x] = 0;
      }
    }
    return out;
  }
  const HEART_FULL = buildHeart('full'), HEART_HALF = buildHeart('half'), HEART_EMPTY = buildHeart('empty');
  const BUBBLE = (() => {
    const rows = ['.333.', '3...3', '3.2.3', '3...3', '.333.'];
    const out = new Uint8Array(25).fill(4);
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
      const c = rows[y][x]; if (c !== '.') out[y * 5 + x] = +c;
    }
    return out;
  })();

  // ---------- drawing helpers ----------
  function tw(str, scale) { scale = scale || 1; return String(str).length * 6 * scale - scale; }
  function ctext(g, str, y, col, opts) {
    const o = opts || {};
    const sc = o.scale || 1;
    const x = Math.round((W - tw(str, sc)) / 2) + (o.dx || 0);
    return g.text(str, x, y, col, o);
  }
  function rtext(g, str, xr, y, col, opts) {
    return g.text(str, xr - tw(str, (opts && opts.scale) || 1), y, col, opts);
  }
  function dim(g) { g.map(v => (v >= 2 ? v - 1 : 0)); }
  function drawCount(g, n, xRight, y) {
    const s = String(Math.min(99, n));
    const w = s.length * 4 - 1;
    const x = xRight - w;
    g.rect(x - 1, y, w + 2, 5, 0);
    g.small(s, x, y, 3);
  }
  function icon(g, id, x, y, w, h) {
    const ic = MB.ICONS[id];
    if (ic) g.sprite(ic, 16, 16, x, y, { w: w || 16, h: h || 16 });
  }
  const COST_SHORT = {
    8: 'LOG', 9: 'PLANK', 7: 'COBBLE', 100: 'STICK', 101: 'COAL', 103: 'INGOT',
    105: 'DIAMOND', 104: 'GOLD', 106: 'APPLE', 102: 'RAW IRON', 107: 'RAW PORK', 5: 'SAND', 19: 'TABLE', 20: 'FURNACE',
  };
  function costText(r) {
    return r.need.map(n => n[1] + ' ' + (COST_SHORT[n[0]] || MB.ITEMS[n[0]].name)).join('  ');
  }
  MB.UI_helper = { tw, ctext, rtext, icon, COST_SHORT };

  // ---------- title ----------
  UI.drawTitle = function (game) {
    const g = game.gfx;
    // title card
    g.rect(8, 6, 144, 44, 0);
    g.frame(8, 6, 144, 44, 2);
    // logo "MINEBOY"
    const str = 'MINEBOY', sc = 3;
    const w = tw(str, sc);
    const lx = Math.round((W - w) / 2), ly = 11;
    g.text(str, lx + 2, ly + 2, 1, { scale: sc });
    g.text(str, lx, ly, 3, { scale: sc });
    ctext(g, 'POCKET 4-SHADE EDITION', 36, 2);
    // splash line on a dark pill
    if (game.titleSplash) {
      const sw = tw(game.titleSplash) + 8;
      const sx = Math.round((W - sw) / 2);
      g.rect(sx, 52, sw, 11, 0);
      g.frame(sx, 52, sw, 11, 1);
      g.text(game.titleSplash, sx + 4, 54, 3);
    }
    // menu
    const opts = game.titleOpts;
    const mx = 38, mw = 84;
    const mh = 10 + opts.length * 13 + 3;
    const my = 132 - mh;
    g.win(mx, my, mw, mh);
    for (let i = 0; i < opts.length; i++) {
      const ry = my + 8 + i * 13;
      const sel = i === game.titleSel && !game.confirmNew;
      if (sel) g.rect(mx + 7, ry - 3, mw - 14, 12, 0);
      ctext(g, opts[i].label, ry, sel ? 3 : 0);
    }
    // footer
    const fw = tw('A: SELECT') + 8;
    g.rect((W - fw) >> 1, 134, fw, 9, 0);
    ctext(g, 'A: SELECT', 135, 3);
    if (game.confirmNew) {
      g.win(20, 46, 120, 50);
      ctext(g, 'OVERWRITE OLD SAVE?', 54, 0);
      ctext(g, 'A: YES   B: NO', 68, 0);
    }
  };

  // ---------- loading ----------
  UI.drawLoading = function (game) {
    const g = game.gfx;
    g.clear(3);
    // block icon bouncing
    const dots = '.'.repeat(1 + ((game.clock * 3) | 0) % 3);
    const iconId = MB.B.GRASS;
    const bob = Math.round(Math.sin(game.clock * 4) * 2);
    g.sprite(MB.ICONS[iconId], 16, 16, 64, 26 + bob, { w: 32, h: 32 });
    // shadow under block
    g.rect(68, 64, 24, 2, 2);
    ctext(g, (game.loadingMsg || 'LOADING') + dots, 80, 0);
    if (game.loadingMsg !== 'LOADING WORLD') {
      ctext(g, 'A 256 X 256 BLOCK WORLD', 94, 1);
      ctext(g, '4 SHADES OF MINING', 104, 1);
    } else {
      ctext(g, 'RESTORING YOUR WORLD', 94, 1);
    }
    ctext(g, 'PLEASE HOLD THE GAME BOY STILL', 124, 1);
  };

  // ---------- HUD ----------
  UI.drawHud = function (game) {
    const g = game.gfx, p = game.player;
    // hearts
    const hp = Math.max(0, Math.ceil(p.hp));
    for (let i = 0; i < 10; i++) {
      const v = hp - i * 2;
      const spr = v >= 2 ? HEART_FULL : v === 1 ? HEART_HALF : HEART_EMPTY;
      g.sprite(spr, 9, 8, 1 + i * 9, 2);
    }
    // air bubbles when low
    if (p.air < p.maxAir - 0.05) {
      const n = Math.ceil((p.air / p.maxAir) * 5);
      for (let i = 0; i < 5; i++) {
        if (i < n) g.sprite(BUBBLE, 5, 5, 3 + i * 6, 12);
        else { g.frame(3 + i * 6, 12, 5, 5, 1); }
      }
    }
    // hotbar
    g.rect(4, 122, 152, 21, 1);
    g.frame(4, 122, 152, 21, 0);
    for (let i = 0; i < 9; i++) {
      const x = 8 + i * 16, y = 125;
      const sel = i === game.sel;
      g.rect(x, y, 16, 16, sel ? 3 : 2);
      if (sel) g.frame(x, y, 16, 16, 0); else g.frame(x, y, 16, 16, 1);
      const id = game.hotbar[i];
      if (id) {
        if (sel) g.frame(x + 1, y + 1, 14, 14, 3);
        icon(g, id, x + 1, y + 1, 14, 14);
        const n = game.inv[id] || 0;
        if (n > 1 && MB.ITEMS[id].maxStack !== 1) drawCount(g, n, x + 15, y + 11);
      }
    }
    // crosshair
    const cx = 80, cy = 72;
    g.rect(cx - 4, cy, 3, 1, 0); g.rect(cx + 2, cy, 3, 1, 0);
    g.rect(cx, cy - 4, 1, 3, 0); g.rect(cx, cy + 2, 1, 3, 0);
    g.px(cx, cy, 3);
    // toast
    if (game.toastT > 0 && game.toastMsg) {
      const w = tw(game.toastMsg) + 8;
      const x = Math.max(2, Math.round((W - w) / 2));
      g.rect(x, 95, w, 11, 0);
      g.text(game.toastMsg, x + 4, 97, 3);
    }
    // target label
    const label = game.labelBase;
    if (label && (game.labelT > 0 || label.indexOf('NEEDS') >= 0)) {
      const w = tw(label) + 8;
      if (w <= 156) {
        const x = Math.max(2, Math.round((W - w) / 2));
        g.rect(x, 108, w, 11, 0);
        g.frame(x, 108, w, 11, 3);
        g.text(label, x + 4, 110, 3);
      }
    }
    // first-time hint
    if (game.hintT > 0 && game.toastT <= 0 && !label) {
      ctext(g, 'CLICK LCD FOR MOUSE LOOK', 110, 0, { shadow: 3 });
    }
    // hurt flash
    if (game.hurtFlash > 0 && (((game.hurtFlash * 30) | 0) & 1) === 0) {
      g.map(v => 3 - v);
    }
  };

  // ---------- pause ----------
  UI.drawPause = function (game) {
    const g = game.gfx;
    dim(g);
    const opts = game.pauseOptions();
    const mh = 14 + opts.length * 13 + 6;
    const my = 12;
    g.win(24, my, 112, mh);
    ctext(g, 'PAUSED', my + 8, 0);
    for (let i = 0; i < opts.length; i++) {
      const ry = my + 22 + i * 13;
      const sel = i === game.menu.sel;
      if (sel) g.rect(31, ry - 3, 98, 12, 0);
      ctext(g, opts[i].label, ry, sel ? 3 : 0);
    }
    const info = 'DAY ' + (1 + Math.floor(game.time / MB.DAY_LEN)) + '  ' + (game.env.dayF > 0.45 ? 'DAY' : 'NIGHT');
    ctext(g, info, 128, 0, { shadow: 3 });
  };

  // ---------- items picker ----------
  UI.drawItems = function (game) {
    const g = game.gfx;
    dim(g);
    g.win(3, 3, 154, 138);
    g.text('ITEMS', 10, 9, 0);
    rtext(g, 'A=SET B=BACK', 152, 9, 1);
    const list = game.itemsList || [];
    const cols = 7, cell = 20, gx0 = 10, gy0 = 23;
    if (list.length === 0) {
      ctext(g, 'NOTHING YET!', 58, 0);
      ctext(g, 'HOLD A / LMB TO MINE', 72, 1);
      ctext(g, 'PUNCH A TREE FOR LOGS', 82, 1);
      return;
    }
    for (let i = 0; i < list.length; i++) {
      const id = list[i];
      const cx = gx0 + (i % cols) * cell, cy = gy0 + Math.floor(i / cols) * cell;
      const sel = i === game.menu.sel;
      if (sel) { g.rect(cx - 1, cy - 1, 18, 18, 0); g.rect(cx, cy, 16, 16, 3); }
      else { g.frame(cx - 1, cy - 1, 18, 18, 2); g.rect(cx, cy, 16, 16, 3); }
      icon(g, id, cx, cy, 16, 16);
      const n = game.inv[id] || 0;
      if (n > 1) drawCount(g, n, cx + 15, cy + 11);
    }
    const selId = list[game.menu.sel];
    if (selId) {
      const def = MB.ITEMS[selId];
      ctext(g, def.name + (game.inv[selId] > 1 ? ' x' + game.inv[selId] : ''), 130, 0);
    }
  };

  // ---------- crafting ----------
  UI.drawCraft = function (game) {
    const g = game.gfx;
    dim(g);
    g.win(3, 3, 154, 138);
    const tableOk = game.nearTable();
    g.text('CRAFTING', 10, 9, 0);
    rtext(g, tableOk ? 'TABLE OK' : 'NO TABLE', 152, 9, tableOk ? 0 : 1);
    const rec = MB.RECIPES, n = rec.length, VIS = 5, ROW = 21, listY = 21;
    let sel = game.menu.sel = Math.max(0, Math.min(n - 1, game.menu.sel));
    let scroll = Math.max(0, Math.min(n - VIS, sel - 2));
    game.menu.scroll = scroll;
    for (let i = 0; i < VIS; i++) {
      const idx = scroll + i;
      if (idx >= n) break;
      const r = rec[idx];
      const top = listY + i * ROW;
      const s = idx === sel;
      const ok = game.canCraft(r, tableOk);
      if (s) g.rect(7, top, 140, 20, 0);
      const nameCol = s ? (ok ? 3 : 2) : (ok ? 0 : 1);
      const costCol = s ? (ok ? 2 : 1) : 1;
      icon(g, r.out, 10, top + 2, 16, 16);
      const label = MB.ITEMS[r.out].name + (r.n > 1 ? ' x' + r.n : '');
      g.text(label, 29, top + 2, nameCol);
      let cost;
      if (r.station === 'table' && !tableOk) cost = 'NEEDS CRAFT TABLE';
      else cost = costText(r);
      g.text(cost, 29, top + 11, costCol);
    }
    // scroll arrows
    if (scroll > 0) g.text('^', 146, listY, 1);
    if (scroll < n - VIS) g.text('v', 146, listY + (VIS - 1) * ROW + 11, 1);
    ctext(g, 'A=CRAFT  B=BACK', 129, 1);
  };

  // ---------- furnace ----------
  UI.drawSmelt = function (game) {
    const g = game.gfx;
    dim(g);
    g.win(3, 3, 154, 138);
    g.text('FURNACE', 10, 9, 0);
    rtext(g, 'COAL:' + (game.inv[MB.I.COAL] || 0), 152, 9, 0);
    const list = MB.SMELTS, n = list.length, ROW = 24, listY = 24;
    const sel = game.menu.sel = Math.max(0, Math.min(n - 1, game.menu.sel));
    for (let i = 0; i < n; i++) {
      const s = list[i], top = listY + i * ROW, isSel = i === sel;
      const have = (game.inv[s.in] || 0) >= 1 && (game.inv[MB.I.COAL] || 0) >= s.coal;
      if (isSel) g.rect(7, top, 140, 22, 0);
      const nameCol = isSel ? (have ? 3 : 2) : (have ? 0 : 1);
      const costCol = isSel ? (have ? 2 : 1) : 1;
      icon(g, s.in, 7, top + 3, 16, 16);
      g.text('>', 23, top + 7, costCol);
      icon(g, s.out, 28, top + 3, 16, 16);
      g.text(MB.ITEMS[s.out].name, 47, top + 3, nameCol);
      const inName = COST_SHORT[s.in] || MB.ITEMS[s.in].name;
      g.text('1 COAL 1 ' + inName, 47, top + 12, costCol);
    }
    ctext(g, 'A=SMELT  B=BACK', 129, 1);
  };

  // ---------- controls ----------
  UI.drawControls = function (game) {
    const g = game.gfx;
    dim(g);
    g.win(3, 3, 154, 138);
    g.text('CONTROLS', 10, 9, 0);
    const lines = [
      ['MOVE', 'WASD / D-PAD'],
      ['TURN', 'ARROWS / PAD L-R'],
      ['LOOK', 'CLICK LCD + MOUSE'],
      ['MINE', 'HOLD LMB / A'],
      ['PLACE', 'RMB / B'],
      ['JUMP', 'SPACE / 2X UP'],
      ['ITEMS', 'E / SELECT'],
      ['CRAFT', 'C / USE TABLE'],
      ['MENU', 'ESC / START'],
      ['SOUND', 'M'],
    ];
    for (let i = 0; i < lines.length; i++) {
      const y = 23 + i * 10;
      g.text(lines[i][0], 10, y, 0);
      g.text(lines[i][1], 48, y, 1);
    }
    ctext(g, 'A OR B: BACK', 131, 0);
  };

  // ---------- death ----------
  UI.drawDead = function (game) {
    const g = game.gfx;
    dim(g); dim(g);
    g.win(22, 30, 116, 82);
    ctext(g, 'YOU DIED', 42, 0, { scale: 2 });
    ctext(g, 'BLOCKS MINED: ' + game.stats.mined, 68, 1);
    ctext(g, 'MOBS SLAIN: ' + game.stats.kills, 78, 1);
    ctext(g, 'A: RESPAWN', 92, 0);
  };

  MB.UI = UI;
})();
