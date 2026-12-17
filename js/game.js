/* MINEBOY — game state machine, player survival loop, inventory/crafting/save */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});
  const SAVE_KEY = 'mineboy.save.v1';
  const SETTINGS_KEY = 'mineboy.settings.v1';
  const DAY_LEN = 360; // seconds per full day/night cycle
  const REACH = 4.6;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  const SAVE = { key: SAVE_KEY, settingsKey: SETTINGS_KEY };

  class Game {
    constructor(gfx, renderer, audio) {
      this.gfx = gfx;
      this.renderer = renderer;
      this.audio = audio;
      this.state = 'boot';
      this.menu = {};
      this.clock = 0;
      this.held = { fwd: false, back: false, strafeL: false, strafeR: false, turnL: false, turnR: false, attack: false, use: false, jump: false, sprint: false };
      this.prevAttack = false; this.prevUse = false;
      this.jumpQueued = 0;
      this.lastUpTap = -1;
      this.labelText = ''; this.labelT = 0; this.labelObj = null;
      this.toastMsg = ''; this.toastT = 0;
      this.msgQueue = [];
      this.hintT = 0;
      this.env = MB.computeEnv(0, DAY_LEN);
      this.titleY = 30;
      this.demoWorld = null;
      this.world = null;
      this.player = null;
      this.mobs = null;
      this.stats = { mined: 0, placed: 0, kills: 0, play: 0 };
      this.onFlush = null;
      this.debugNoSave = false;
      this.loadSettings();
    }

    // ---------- settings / saves ----------
    loadSettings() {
      let s = {};
      try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) { s = {}; }
      this.settings = s;
      this.audio.enabled = s.sound !== false;
      this.audio.musicOn = s.music !== false;
    }
    saveSettings() {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch (e) { /* ignore */ }
    }
    hasSave() {
      try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
    }
    saveGame(manual) {
      if (!this.world || !this.player) return false;
      try {
        const obj = {
          v: 1, seed: this.world.seed, bits: this.world.bits,
          world: this.world.encode(),
          player: { x: this.player.x, y: this.player.y, z: this.player.z, yaw: this.player.yaw, pitch: this.player.pitch, hp: this.player.hp },
          spawn: this.world.spawn,
          time: this.time, inv: Object.entries(this.inv), hotbar: this.hotbar, sel: this.sel,
          stats: this.stats,
        };
        localStorage.setItem(SAVE_KEY, JSON.stringify(obj));
        if (manual) { this.audio.play('save'); this.toast('WORLD SAVED', 1.8); }
        return true;
      } catch (e) {
        if (manual) { this.audio.play('error'); this.toast('SAVE FAILED (STORAGE FULL?)', 2.5); }
        return false;
      }
    }
    deleteSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } }

    // ---------- boot / title ----------
    boot() {
      this.state = 'title';
      this.makeDemoWorld();
      this.refreshTitleMenu();
    }
    makeDemoWorld() {
      // a scenic small world for the title panorama
      const w = new MB.World(17, 7).generate();
      this.demoWorld = w;
      const sp = w.spawn;
      this.titleY = Math.max(w.topSolidY(Math.floor(sp.x + 9), Math.floor(sp.z)), w.sea) + 2.6;
    }
    refreshTitleMenu() {
      this.titleHasSave = this.hasSave();
      this.titleOpts = [];
      if (this.titleHasSave) this.titleOpts.push({ id: 'continue', label: 'CONTINUE' });
      this.titleOpts.push({ id: 'new', label: 'NEW WORLD' });
      this.titleOpts.push({ id: 'controls', label: 'CONTROLS' });
      this.titleSel = 0;
      this.confirmNew = false;
      this.titleSplash = [
        '100% AA POWERED!', '4 SHADES OF FUN!', 'NOW WITH 100% MORE BLOCKS!',
        'PUNCH A TREE!', 'WORKS IN ANY GB EMULATOR*', '*ALMOST', 'DOT MATRIX ADVENTURE',
        'MINE · CRAFT · SURVIVE', 'NO LINK CABLE NEEDED', 'GREENER THAN EVER',
      ][(Math.random() * 10) | 0];
    }
    titleCam() {
      const w = this.demoWorld, sp = w.spawn, t = this.clock;
      const ang = t * 0.055 + 0.6;
      const cx = sp.x + Math.cos(ang) * 9.5, cz = sp.z + Math.sin(ang) * 9.5;
      const ty = Math.max(w.topSolidY(Math.floor(cx), Math.floor(cz)), w.sea) + 2.7;
      this.titleY += (ty - this.titleY) * 0.04;
      const yaw = Math.atan2(sp.x - cx, sp.z - cz);
      return { x: cx, y: this.titleY, z: cz, yaw, pitch: -0.13 };
    }

    // ---------- world lifecycle ----------
    startNewWorld() {
      const seed = ((Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0) || 1;
      this.state = 'loading';
      this.loadingMsg = 'GENERATING WORLD';
      this.loadingDots = 0;
      if (this.onFlush) this.onFlush();
      setTimeout(() => {
        const t0 = performance.now();
        const w = new MB.World(seed, 8).generate();
        this.genMs = performance.now() - t0;
        this.beginPlay(w);
      }, 60);
    }
    continueWorld() {
      this.state = 'loading';
      this.loadingMsg = 'LOADING WORLD';
      if (this.onFlush) this.onFlush();
      setTimeout(() => {
        let ok = false;
        try {
          const raw = localStorage.getItem(SAVE_KEY);
          if (raw) {
            const obj = JSON.parse(raw);
            const w = MB.World.decode(obj.world, obj.bits || 8, obj.seed);
            if (obj.spawn) w.spawn = obj.spawn;
            this.beginPlay(w);
            this.time = obj.time || 45;
            this.player.x = obj.player.x; this.player.y = obj.player.y; this.player.z = obj.player.z;
            this.player.yaw = obj.player.yaw; this.player.pitch = obj.player.pitch || 0;
            this.player.hp = obj.player.hp || 20;
            this.inv = {};
            for (const pair of obj.inv || []) this.inv[pair[0]] = pair[1];
            this.hotbar = (obj.hotbar || [0, 0, 0, 0, 0, 0, 0, 0, 0]).map(v => (this.inv[v] ? v : 0));
            this.sel = clamp(obj.sel || 0, 0, 8);
            this.stats = Object.assign({ mined: 0, placed: 0, kills: 0, play: 0 }, obj.stats || {});
            this.player.peakY = this.player.y;
            ok = true;
          }
        } catch (e) {
          console.error('load failed', e);
          ok = false;
        }
        if (!ok) { this.startNewWorld(); }
        else { this.toast('WELCOME BACK!', 2); }
      }, 60);
    }
    beginPlay(world) {
      this.world = world;
      const sp = world.spawn;
      this.player = {
        x: sp.x, y: sp.y, z: sp.z, vx: 0, vy: 0, vz: 0, yaw: sp.yaw || 0, pitch: 0,
        onGround: false, inWater: false, hp: 20, air: 12, maxAir: 12, invuln: 0, peakY: sp.y,
        fallStart: sp.y, drownT: 0, lavaT: 0, cactusT: 0, stepT: 0,
      };
      this.time = 45;
      this.inv = {};
      this.hotbar = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      this.sel = 0;
      this.stats = { mined: 0, placed: 0, kills: 0, play: 0 };
      this.mining = { x: -1, y: -1, z: -1, progress: 0, tick: 0 };
      this.attackCd = 0; this.hurtFlash = 0; this.needCd = 0;
      this.mobs = new MB.MobSystem(this);
      this.mobs.spawnInitial(world);
      this.target = null; this.targetMob = null;
      this.labelText = ''; this.labelT = 0; this.labelObj = null;
      this.prevAttack = false; this.prevUse = false;
      this.autosaveT = 25;
      this.hintT = 6;
      this.held = { fwd: false, back: false, strafeL: false, strafeR: false, turnL: false, turnR: false, attack: false, use: false, jump: false, sprint: false };
      this.state = 'play';
      this.menu = {};
      this.env = MB.computeEnv(this.time, DAY_LEN);
      this.toast('HOLD A / LMB TO MINE', 3.2);
    }
    exitToTitle() {
      this.saveGame(false);
      this.world = null; this.player = null; this.mobs = null;
      this.state = 'title';
      this.refreshTitleMenu();
      if (!this.demoWorld) this.makeDemoWorld();
      this.clock = 0;
    }

    // ---------- inventory ----------
    count(id) { return this.inv[id] || 0; }
    giveItem(id, n) {
      if (!id || n <= 0) return;
      this.inv[id] = (this.inv[id] || 0) + n;
      const def = MB.ITEMS[id];
      if (def && this.hotbar.indexOf(id) === -1) {
        const empty = this.hotbar.indexOf(0);
        if (empty >= 0) {
          this.hotbar[empty] = id;
          if (this.hotbar[this.sel] === 0) this.sel = empty;
        } else if (empty < 0 && this.state === 'play' && this.toastT <= 0.5) {
          this.toast('HOTBAR FULL - PRESS ' + 'E TO SWAP', 2);
        }
      }
      this.audio.play('pickup');
      this.syncHotbar();
    }
    takeItem(id, n) {
      if ((this.inv[id] || 0) < n) return false;
      this.inv[id] -= n;
      if (this.inv[id] <= 0) { delete this.inv[id]; this.syncHotbar(); }
      return true;
    }
    syncHotbar() {
      for (let i = 0; i < 9; i++) {
        const id = this.hotbar[i];
        if (id && !(this.inv[id] > 0)) this.hotbar[i] = 0;
      }
    }
    selectedId() { return this.hotbar[this.sel] || 0; }
    selectSlot(i) {
      i = ((i % 9) + 9) % 9;
      if (i === this.sel) return;
      this.sel = i;
      const id = this.hotbar[i];
      if (id) this.toast(MB.ITEMS[id].name + (this.inv[id] > 1 ? ' x' + this.inv[id] : ''), 1.4);
    }
    ownedItems() {
      const out = [];
      for (const id of MB.ITEM_ORDER) if (this.inv[id] > 0) out.push(id);
      return out;
    }

    // ---------- stations / crafting ----------
    nearBlock(blockId, r, ry) {
      const p = this.player, w = this.world;
      const px = Math.floor(p.x), py = Math.floor(p.y + 0.9), pz = Math.floor(p.z);
      for (let y = py - ry; y <= py + ry; y++) for (let z = pz - r; z <= pz + r; z++) for (let x = px - r; x <= px + r; x++) {
        if (w.get(x, y, z) === blockId) return true;
      }
      return false;
    }
    nearTable() { return this.nearBlock(MB.B.TABLE, 5, 4); }
    nearFurnace() { return this.nearBlock(MB.B.FURNACE, 5, 4); }
    canCraft(r, tableOk) {
      if (r.station === 'table' && !tableOk) return false;
      for (const nd of r.need) if ((this.inv[nd[0]] || 0) < nd[1]) return false;
      return true;
    }
    craftSelected() {
      const r = MB.RECIPES[this.menu.sel];
      if (!r) return;
      const tableOk = this.nearTable();
      if (r.station === 'table' && !tableOk) { this.audio.play('error'); this.toast('NEEDS A CRAFT TABLE NEARBY', 2); return; }
      for (const nd of r.need) if ((this.inv[nd[0]] || 0) < nd[1]) { this.audio.play('error'); this.toast('MISSING ' + MB.ITEMS[nd[0]].name, 2); return; }
      for (const nd of r.need) this.takeItem(nd[0], nd[1]);
      this.giveItem(r.out, r.n);
      this.audio.play('craft');
      this.toast('CRAFTED ' + MB.ITEMS[r.out].name + (r.n > 1 ? ' x' + r.n : ''), 2);
    }
    smeltSelected() {
      const s = MB.SMELTS[this.menu.sel];
      if (!s) return;
      if ((this.inv[s.in] || 0) < 1) { this.audio.play('error'); this.toast('MISSING ' + MB.ITEMS[s.in].name, 2); return; }
      if ((this.inv[MB.I.COAL] || 0) < s.coal) { this.audio.play('error'); this.toast('NEEDS COAL', 2); return; }
      this.takeItem(s.in, 1); this.takeItem(MB.I.COAL, s.coal);
      this.giveItem(s.out, 1);
      this.audio.play('smelt');
      this.toast('SMELTED ' + MB.ITEMS[s.out].name, 2);
    }

    // ---------- screens ----------
    openItems() {
      if (this.state === 'items') { this.closeOverlay(); return; }
      if (this.state !== 'play') return;
      this.itemsList = this.ownedItems();
      const curIdx = this.itemsList.indexOf(this.selectedId());
      this.menu = { sel: curIdx >= 0 ? curIdx : 0, returnState: 'play' };
      this.state = 'items';
      this.audio.play('confirm');
    }
    openCraft(from) {
      this.menu = { sel: 0, scroll: 0, returnState: from || 'play' };
      this.state = 'craft';
      this.audio.play('confirm');
    }
    openFurnace(from) {
      this.menu = { sel: 0, returnState: from || 'play' };
      this.state = 'furnace';
      this.audio.play('confirm');
    }
    closeOverlay() {
      const back = this.menu.returnState || 'play';
      this.state = back;
      this.audio.play('back');
      if (back !== 'play') { this.menu = { sel: 0 }; }
    }
    togglePause() {
      if (this.state === 'play') {
        this.menu = { sel: 0 };
        this.state = 'pause';
        this.held.attack = false; this.held.use = false; this.held.fwd = false; this.held.back = false;
        this.audio.play('confirm');
      } else if (this.state === 'pause') {
        this.resumeFromPause();
      }
    }
    resumeFromPause() {
      this.state = 'play';
      this.prevAttack = true; this.prevUse = true; // avoid stray click/placement on resume
      this.audio.play('back');
    }
    pauseOptions() {
      return [
        { id: 'resume', label: 'RESUME' },
        { id: 'craft', label: 'CRAFTING' },
        { id: 'save', label: 'SAVE WORLD' },
        { id: 'sound', label: (this.audio.enabled ? 'SOUND: ON' : 'SOUND: OFF') },
        { id: 'quit', label: 'QUIT TO TITLE' },
      ];
    }
    confirmPause() {
      const opts = this.pauseOptions();
      const opt = opts[this.menu.sel];
      if (!opt) return;
      if (opt.id === 'resume') this.resumeFromPause();
      else if (opt.id === 'craft') this.openCraft('pause');
      else if (opt.id === 'save') { this.saveGame(true); }
      else if (opt.id === 'sound') { this.toggleSound(); }
      else if (opt.id === 'quit') { this.exitToTitle(); }
    }
    toggleSound() {
      this.audio.enabled = !this.audio.enabled;
      this.settings.sound = this.audio.enabled;
      this.saveSettings();
      if (this.state === 'play') this.toast(this.audio.enabled ? 'SOUND ON' : 'SOUND OFF', 1.4);
      this.audio.play('confirm');
      if (this.audio.enabled) this.audio.play('confirm');
    }
    respawn() {
      const sp = this.world.spawn;
      const p = this.player;
      p.x = sp.x; p.y = sp.y; p.z = sp.z; p.vx = p.vy = p.vz = 0;
      p.yaw = sp.yaw || 0; p.pitch = 0; p.hp = 20; p.air = p.maxAir = 12;
      p.invuln = 1.5; p.peakY = sp.y; p.fallStart = sp.y; p.drownT = 0; p.lavaT = 0;
      if (this.mobs) this.mobs.list = this.mobs.list.filter(m => !m.def.hostile);
      this.hurtFlash = 0;
      this.state = 'play';
      this.prevAttack = true; this.prevUse = true;
      this.toast('RESPAWNED', 1.6);
    }

    // ---------- input ----------
    hold(name, down) {
      if (name in this.held) this.held[name] = down;
    }
    shellDown(btn) {
      const st = this.state;
      if (st === 'play') {
        if (btn === 'up') {
          this.hold('fwd', true);
          const now = this.clock;
          if (now - this.lastUpTap < 0.3) this.jumpQueued = 1;
          this.lastUpTap = now;
        } else if (btn === 'down') this.hold('back', true);
        else if (btn === 'left') this.hold('turnL', true);
        else if (btn === 'right') this.hold('turnR', true);
        else if (btn === 'a') this.hold('attack', true);
        else if (btn === 'b') this.hold('use', true);
        else if (btn === 'select') this.openItems();
        else if (btn === 'start') this.togglePause();
        return;
      }
      if (st === 'title') {
        if (btn === 'up') this.menuNav('up');
        else if (btn === 'down') this.menuNav('down');
        else if (btn === 'a' || btn === 'start') this.menuNav('ok');
        else if (btn === 'b') this.menuNav('back');
        return;
      }
      if (btn === 'up') this.menuNav('up');
      else if (btn === 'down') this.menuNav('down');
      else if (btn === 'left') this.menuNav('left');
      else if (btn === 'right') this.menuNav('right');
      else if (btn === 'a') this.menuNav('ok');
      else if (btn === 'b' || btn === 'select') this.menuNav('back');
      else if (btn === 'start') { if (st === 'pause') this.menuNav('back'); else this.menuNav('back'); }
    }
    shellUp(btn) {
      if (this.state !== 'play') return;
      if (btn === 'up') this.hold('fwd', false);
      else if (btn === 'down') this.hold('back', false);
      else if (btn === 'left') this.hold('turnL', false);
      else if (btn === 'right') this.hold('turnR', false);
      else if (btn === 'a') this.hold('attack', false);
      else if (btn === 'b') this.hold('use', false);
    }
    look(dx, dy) {
      if (this.state !== 'play' || !this.player) return;
      const p = this.player;
      p.yaw += dx * 0.0026;
      p.pitch = clamp(p.pitch - dy * 0.0024, -1.35, 1.35);
    }
    menuNav(dir) {
      const st = this.state;
      if (st === 'title') {
        if (this.confirmNew) {
          if (dir === 'ok') { this.confirmNew = false; this.startNewWorld(); }
          else if (dir === 'back') { this.confirmNew = false; this.audio.play('back'); }
          return;
        }
        if (dir === 'up') { this.titleSel = (this.titleSel - 1 + this.titleOpts.length) % this.titleOpts.length; this.audio.play('move'); }
        else if (dir === 'down') { this.titleSel = (this.titleSel + 1) % this.titleOpts.length; this.audio.play('move'); }
        else if (dir === 'ok') {
          const opt = this.titleOpts[this.titleSel];
          if (!opt) return;
          if (opt.id === 'continue') { this.audio.play('confirm'); this.continueWorld(); }
          else if (opt.id === 'new') {
            if (this.hasSave()) { this.confirmNew = true; this.audio.play('confirm'); }
            else { this.audio.play('confirm'); this.startNewWorld(); }
          } else if (opt.id === 'controls') { this.audio.play('confirm'); this.controlsReturn = 'title'; this.state = 'controls'; this.menu = { sel: 0 }; }
        }
        return;
      }
      if (st === 'pause') {
        const opts = this.pauseOptions();
        if (dir === 'up') { this.menu.sel = (this.menu.sel - 1 + opts.length) % opts.length; this.audio.play('move'); }
        else if (dir === 'down') { this.menu.sel = (this.menu.sel + 1) % opts.length; this.audio.play('move'); }
        else if (dir === 'ok') this.confirmPause();
        else if (dir === 'back') this.resumeFromPause();
        return;
      }
      if (st === 'items') {
        const n = this.itemsList.length;
        if (n === 0) { if (dir === 'ok' || dir === 'back') this.closeOverlay(); return; }
        const cols = 7;
        let s = this.menu.sel;
        if (dir === 'left') s = s % cols === 0 ? s : s - 1;
        else if (dir === 'right') s = (s % cols === cols - 1 || s === n - 1) ? s : s + 1;
        else if (dir === 'up') s = s - cols >= 0 ? s - cols : s;
        else if (dir === 'down') s = s + cols < n ? s + cols : s;
        if (s !== this.menu.sel) { this.menu.sel = s; this.audio.play('move'); }
        if (dir === 'ok') {
          const id = this.itemsList[this.menu.sel];
          if (id) {
            this.hotbar[this.sel] = id;
            this.toast(MB.ITEMS[id].name + ' -> SLOT ' + (this.sel + 1), 1.6);
            this.audio.play('confirm');
            this.state = 'play';
            this.prevAttack = true; this.prevUse = true;
          }
        } else if (dir === 'back') this.closeOverlay();
        return;
      }
      if (st === 'craft') {
        const n = MB.RECIPES.length;
        if (dir === 'up') { this.menu.sel = (this.menu.sel - 1 + n) % n; this.audio.play('move'); }
        else if (dir === 'down') { this.menu.sel = (this.menu.sel + 1) % n; this.audio.play('move'); }
        else if (dir === 'ok') this.craftSelected();
        else if (dir === 'back') this.closeOverlay();
        return;
      }
      if (st === 'furnace') {
        const n = MB.SMELTS.length;
        if (dir === 'up') { this.menu.sel = (this.menu.sel - 1 + n) % n; this.audio.play('move'); }
        else if (dir === 'down') { this.menu.sel = (this.menu.sel + 1) % n; this.audio.play('move'); }
        else if (dir === 'ok') this.smeltSelected();
        else if (dir === 'back') this.closeOverlay();
        return;
      }
      if (st === 'controls') {
        if (dir === 'ok' || dir === 'back') {
          this.audio.play('back');
          this.state = this.controlsReturn || 'title';
        }
        return;
      }
      if (st === 'dead') {
        if (dir === 'ok' || dir === 'back') this.respawn();
        return;
      }
    }

    // ---------- toasts / labels ----------
    toast(msg, dur) {
      this.toastMsg = msg; this.toastT = dur || 2;
    }

    // ---------- gameplay: targeting & actions ----------
    eye() { const p = this.player; return { x: p.x, y: p.y + 1.62, z: p.z }; }
    lookVec() {
      const p = this.player;
      const cp = Math.cos(p.pitch);
      return { x: Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: Math.cos(p.yaw) * cp };
    }
    updateTarget() {
      const eye = this.eye(), d = this.lookVec(), w = this.world;
      const bh = w.raycast(eye.x, eye.y, eye.z, d.x, d.y, d.z, REACH);
      this.target = bh;
      let bestMob = null, bestT = bh ? bh.dist : REACH;
      if (this.mobs) {
        for (const m of this.mobs.list) {
          if (m.dead) continue;
          const def = m.def, hw = def.hw + 0.12;
          const t = MB.rayAABB(eye.x, eye.y, eye.z, d.x, d.y, d.z,
            m.x - hw, m.y, m.z - hw, m.x + hw, m.y + def.bh, m.z + hw);
          if (t >= 0 && t < bestT + 0.35) { bestT = t; bestMob = m; }
        }
      }
      this.targetMob = bestMob;
      // label
      let label = '';
      if (bestMob) label = bestMob.def.name + ' ' + Math.max(0, Math.ceil(bestMob.hp)) + '/' + bestMob.def.hp;
      else if (bh) {
        const def = MB.BLOCKS[bh.block];
        label = def.name;
        if (def.tool === 'pick' && def.tier > 0) {
          const sel = MB.ITEMS[this.selectedId()];
          const haveTier = sel && sel.kind === 'tool' && sel.tool === 'pick' ? sel.tier : 0;
          if (haveTier < def.tier) label += '  -  NEEDS ' + MB.TIER_NAME[def.tier] + ' PICK';
          else if (def.hard < 0) label += '  -  UNBREAKABLE';
        }
      }
      if (label !== this.labelBase) { this.labelBase = label; this.labelT = 2.2; }
    }
    breakBlock(x, y, z, b) {
      const def = MB.BLOCKS[b];
      this.world.setBlock(x, y, z, 0, true);
      this.audio.play('break');
      this.stats.mined++;
      let msg = '';
      for (const d of def.drops || []) {
        if (Math.random() <= d[3]) {
          const n = d[1] + ((Math.random() * (d[2] - d[1] + 1)) | 0);
          this.giveItem(d[0], n);
          msg += (msg ? ' + ' : '') + MB.ITEMS[d[0]].name + (n > 1 ? ' x' + n : '');
        }
      }
      if (msg) this.toast('+' + msg, 1.6);
    }
    attackMob(m) {
      if (!m || m.dead) return;
      const selId = this.selectedId(), idef = MB.ITEMS[selId];
      const dmg = idef && idef.kind === 'tool' ? (idef.damage || 1) : 1;
      const wasDead = m.dead;
      this.mobs.hurtMob(m, dmg, this.player.x, this.player.z, this);
      if (!wasDead && m.dead) this.stats.kills++;
      this.audio.play('hit');
    }
    doUse() {
      if (this.state !== 'play') return;
      const t = this.target;
      const B = MB.B;
      if (t && t.block === B.TABLE) { this.openCraft('play'); return; }
      if (t && t.block === B.FURNACE) { this.openFurnace('play'); return; }
      const selId = this.selectedId();
      const idef = MB.ITEMS[selId];
      if (!idef) return;
      if (idef.kind === 'food') {
        if (this.player.hp >= 20) { this.audio.play('error'); this.toast('HEALTH FULL', 1.4); return; }
        this.player.hp = Math.min(20, this.player.hp + idef.heal);
        this.takeItem(selId, 1);
        this.audio.play('eat');
        this.toast('ATE ' + idef.name, 1.6);
        return;
      }
      if (idef.kind !== 'block') return;
      if (!t) return;
      const px = t.x + t.nx, py = t.y + t.ny, pz = t.z + t.nz;
      if (py < 1 || py >= this.world.WY) return;
      if (px < 0 || px >= this.world.WX || pz < 0 || pz >= this.world.WZ) return;
      const cur = this.world.get(px, py, pz);
      if (cur !== B.AIR && cur !== B.WATER) return;
      const placeId = idef.place;
      const solid = MB.IS_SOLID[placeId] === 1;
      const p = this.player;
      if (solid) {
        // player AABB vs block cell overlap
        if (p.x + 0.3 > px && p.x - 0.3 < px + 1 &&
            p.y + 1.8 > py && p.y < py + 1 &&
            p.z + 0.3 > pz && p.z - 0.3 < pz + 1) {
          this.audio.play('error'); this.toast('TOO CLOSE', 1.2); return;
        }
      }
      this.world.setBlock(px, py, pz, placeId, true);
      this.takeItem(selId, 1);
      this.audio.play('place');
      this.stats.placed++;
    }
    damagePlayer(amount, kx, kz, silent) {
      if (this.state !== 'play' || !this.player) return;
      const p = this.player;
      if (p.invuln > 0 || amount <= 0) return;
      p.hp -= amount;
      p.invuln = 0.7; this.hurtFlash = 0.3;
      if (kx || kz) {
        p.vx += kx * 3.6; p.vz += kz * 3.6;
        if (p.onGround) { p.vy = 3.4; p.onGround = false; }
      }
      this.audio.play('hurt');
      if (p.hp <= 0) {
        p.hp = 0;
        this.state = 'dead';
        this.menu = { sel: 0 };
        this.audio.play('die');
      }
    }

    // ---------- simulation ----------
    simulate(dt) {
      const w = this.world, p = this.player;
      this.time += dt;
      this.stats.play += dt;
      const env = MB.computeEnv(this.time, DAY_LEN);
      this.env = env;

      // look
      if (this.held.turnL) p.yaw -= 2.3 * dt;
      if (this.held.turnR) p.yaw += 2.3 * dt;

      // movement
      const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
      const mf = (this.held.fwd ? 1 : 0) - (this.held.back ? 1 : 0);
      const ms = (this.held.strafeR ? 1 : 0) - (this.held.strafeL ? 1 : 0);
      let wx = sy * mf + cy * ms, wz = cy * mf - sy * ms;
      const wl = Math.hypot(wx, wz);
      if (wl > 0) { wx /= wl; wz /= wl; }
      let speed = this.held.sprint ? 5.7 : 4.3;
      if (p.inWater) speed = 2.3;
      const accel = p.inWater ? 6 : (p.onGround ? 15 : 4.5);
      const k = Math.min(1, accel * dt);
      p.vx += (wx * speed - p.vx) * k;
      p.vz += (wz * speed - p.vz) * k;

      // jump
      let wantJump = this.held.jump || this.jumpQueued > 0;
      if (this.jumpQueued > 0) this.jumpQueued = 0;
      if (wantJump && p.onGround && !p.inWater) {
        p.vy = 8.3; p.onGround = false;
        this.audio.play('jump');
      }
      if (p.inWater && wantJump) p.vy += 14 * dt;

      const wasGround = p.onGround, wasWater = p.inWater;
      if (!p.onGround) p.peakY = Math.max(p.peakY, p.y); else p.peakY = p.y;
      MB.moveEntity(w, p, dt, 0.3, 1.8, true);
      if (!wasWater && p.inWater) this.audio.play('splash');
      if (!wasGround && p.onGround) {
        const fall = p.peakY - p.y;
        if (!p.inWater && fall > 3.2) {
          const dmg = Math.max(0, Math.floor(fall - 3)) * 2;
          if (dmg > 0) this.damagePlayer(dmg, 0, 0);
        }
        p.peakY = p.y;
      }
      if (p.onGround) p.peakY = p.y;

      // hazards, breath
      const bx = Math.floor(p.x), by = Math.floor(p.y), bz = Math.floor(p.z);
      const eyeBlock = w.get(bx, Math.floor(p.y + 1.62), bz);
      if (eyeBlock === MB.B.WATER) {
        p.air -= dt;
        if (p.air <= 0) {
          p.air = 0; p.drownT += dt;
          if (p.drownT >= 1.0) { p.drownT = 0; p.invuln = 0; this.damagePlayer(2, 0, 0); }
        }
      } else {
        p.air = Math.min(p.maxAir, p.air + dt * 5);
        p.drownT = 0;
      }
      // lava / cactus contact
      let inLava = false, inCactus = false;
      const x0 = Math.floor(p.x - 0.3), x1 = Math.floor(p.x + 0.3);
      const z0 = Math.floor(p.z - 0.3), z1 = Math.floor(p.z + 0.3);
      const y0 = Math.floor(p.y), y1 = Math.floor(p.y + 1.8 - 0.01);
      for (let yy = y0; yy <= y1; yy++) for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) {
        const b = w.get(xx, yy, zz);
        if (b === MB.B.LAVA) inLava = true;
        else if (b === MB.B.CACTUS) inCactus = true;
      }
      if (inLava) {
        p.lavaT += dt;
        if (p.lavaT >= 0.3) { p.lavaT = 0; p.invuln = 0; this.damagePlayer(4, 0, 0); }
      } else p.lavaT = 0;
      if (inCactus) {
        p.cactusT += dt;
        if (p.cactusT >= 0.7) { p.cactusT = 0; p.invuln = 0; this.damagePlayer(2, 0, 0); }
      } else p.cactusT = 0;

      if (p.invuln > 0) p.invuln -= dt;
      if (this.hurtFlash > 0) this.hurtFlash -= dt;
      if (this.attackCd > 0) this.attackCd -= dt;
      if (this.labelT > 0) this.labelT -= dt;
      if (this.toastT > 0) this.toastT -= dt;
      if (this.needCd > 0) this.needCd -= dt;
      if (this.hintT > 0) this.hintT -= dt;

      // targeting
      this.updateTarget();

      // attack / mine
      const attackDown = this.held.attack;
      const t = this.target, tm = this.targetMob;
      let miningNow = false;
      if (attackDown && tm) {
        if (this.attackCd <= 0) { this.attackCd = 0.42; this.attackMob(tm); }
      } else if (attackDown && t) {
        const def = MB.BLOCKS[t.block];
        const m = this.mining;
        const same = m.x === t.x && m.y === t.y && m.z === t.z;
        if (!same) { m.x = t.x; m.y = t.y; m.z = t.z; m.progress = 0; m.tick = 0; }
        if (def.hard < 0) {
          if (this.needCd <= 0) { this.needCd = 2.5; this.audio.play('error'); this.toast('UNBREAKABLE', 1.4); }
          m.progress = 0;
        } else {
          // tool requirement
          const selId = this.selectedId(), idef = MB.ITEMS[selId];
          let speedMul = 1, allowed = true;
          if (def.tool === 'pick') {
            const okTool = idef && idef.kind === 'tool' && idef.tool === 'pick';
            const tier = okTool ? idef.tier : 0;
            if (def.tier > 0 && tier < def.tier) {
              allowed = false;
              if (this.needCd <= 0) {
                this.needCd = 2.5;
                this.audio.play('error');
                this.toast('NEEDS ' + MB.TIER_NAME[def.tier] + ' PICKAXE', 1.8);
              }
            } else if (okTool) speedMul = idef.speed;
          }
          if (allowed) {
            miningNow = true;
            m.progress += dt * speedMul / Math.max(0.05, def.hard);
            m.tick -= dt;
            if (m.tick <= 0) { m.tick = 0.22; this.audio.play('hit'); }
            if (m.progress >= 1) {
              this.breakBlock(t.x, t.y, t.z, t.block);
              m.progress = 0; m.x = -1;
            }
          } else {
            m.progress = 0;
          }
        }
      } else if (this.mining) {
        this.mining.progress = 0; this.mining.x = -1;
      }
      // crack overlay env
      if (miningNow && this.mining.progress > 0.03 && t) {
        env.crack = { x: t.x, y: t.y, z: t.z, stage: 1 + Math.min(2, Math.floor(this.mining.progress * 3)) };
      } else env.crack = null;

      // use (edge)
      const useDown = this.held.use;
      if (useDown && !this.prevUse) this.doUse();
      this.prevAttack = attackDown;
      this.prevUse = useDown;

      // mobs
      this.mobs.update(dt, w, p, env, this);

      // autosave
      this.autosaveT -= dt;
      if (this.autosaveT <= 0) {
        this.autosaveT = 25;
        this.saveGame(false);
      }
    }

    // ---------- per-frame update ----------
    update(dt) {
      dt = Math.min(dt, 0.05);
      this.clock += dt;
      const st = this.state;
      if (st === 'title') {
        const env = MB.computeEnv(0.13 * DAY_LEN, DAY_LEN);
        env.time = this.clock + 40;
        env.cloudTime = this.clock * 0.9;
        this.env = env;
        this.titleEnv = env;
        this.renderer.render(this.demoWorld, this.titleCam(), env, []);
        MB.UI.drawTitle(this);
      } else if (st === 'loading') {
        MB.UI.drawLoading(this);
      } else if (st === 'play') {
        this.simulate(dt);
        this.renderer.render(this.world, this.playerCamera(), this.env, this.mobs.list);
        MB.UI.drawHud(this);
      } else if (st === 'dead') {
        this.renderer.render(this.world, this.playerCamera(), this.env, this.mobs.list);
        MB.UI.drawDead(this);
      } else if (st === 'pause' || st === 'items' || st === 'craft' || st === 'furnace' || st === 'controls') {
        const env = this.env;
        env.crack = null;
        this.renderer.render(this.world, this.playerCamera(), env, this.mobs.list);
        if (st === 'pause') MB.UI.drawPause(this);
        else if (st === 'items') MB.UI.drawItems(this);
        else if (st === 'craft') MB.UI.drawCraft(this);
        else if (st === 'furnace') MB.UI.drawSmelt(this);
        else if (st === 'controls') MB.UI.drawControls(this);
      }
    }
    playerCamera() {
      const p = this.player;
      return { x: p.x, y: p.y + 1.62, z: p.z, yaw: p.yaw, pitch: p.pitch };
    }
  }

  MB.Game = Game;
  MB.SAVE = SAVE;
  MB.DAY_LEN = DAY_LEN;
})();
