/* MINEBOY — boot, canvas presentation, keyboard/mouse/shell-button wiring */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});
  const W = 160, H = 144;
  const PALETTE = [0x0f380f, 0x306230, 0x8bac0f, 0x9bbc0f]; // classic DMG greens (dark -> light)

  window.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('lcd');
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const gfx = new MB.Gfx();
    const renderer = new MB.Renderer(gfx);
    const audio = new MB.AudioSys();
    const game = new MB.Game(gfx, renderer, audio);

    // palette as little-endian RGBA words
    const pal32 = new Uint32Array(4);
    for (let i = 0; i < 4; i++) {
      const c = PALETTE[i];
      // little-endian RGBA byte order: R in low byte, A in high byte
      pal32[i] = (0xff << 24) | ((c & 255) << 16) | (((c >> 8) & 255) << 8) | ((c >> 16) & 255);
    }
    const img = ctx.createImageData(W, H);
    const img32 = new Uint32Array(img.data.buffer);
    function present() {
      const fb = gfx.fb;
      for (let i = 0; i < fb.length; i++) img32[i] = pal32[fb[i]];
      ctx.putImageData(img, 0, 0);
    }
    game.onFlush = present;

    // ---------------- boot ----------------
    game.boot();
    present();

    // ---------------- shell buttons ----------------
    const shellState = {};
    const buttons = Array.from(document.querySelectorAll('[data-btn]'));
    function setPressedVisual(btn, on) {
      const els = buttons.filter(b => b.dataset.btn === btn);
      for (const el of els) el.classList.toggle('pressed', on);
    }
    document.addEventListener('pointerdown', (e) => {
      const el = e.target.closest && e.target.closest('[data-btn]');
      if (!el) return;
      e.preventDefault();
      audio.init();
      maybeJingle();
      const btn = el.dataset.btn;
      shellState[btn] = true;
      el.classList.add('pressed');
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      game.shellDown(btn);
    });
    function releaseShell(e) {
      const el = e.target.closest && e.target.closest('[data-btn]');
      if (!el) return;
      const btn = el.dataset.btn;
      if (!shellState[btn]) return;
      shellState[btn] = false;
      el.classList.remove('pressed');
      game.shellUp(btn);
    }
    document.addEventListener('pointerup', releaseShell);
    document.addEventListener('pointercancel', releaseShell);
    document.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---------------- keyboard ----------------
    const HOLD_KEYS = {
      KeyW: 'fwd', ArrowUp: 'fwd',
      KeyS: 'back', ArrowDown: 'back',
      KeyA: 'strafeL', KeyD: 'strafeR',
      ArrowLeft: 'turnL', ArrowRight: 'turnR',
      Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint',
    };
    let jinglePlayed = false;
    function maybeJingle() {
      if (jinglePlayed) return;
      jinglePlayed = true;
      if (game.state === 'title') audio.playTitleJingle();
    }
    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return;
      const code = e.code;
      const st = game.state;
      const isHold = HOLD_KEYS[code] !== undefined;
      if (isHold || code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
      if (st === 'play') {
        if (HOLD_KEYS[code]) game.hold(HOLD_KEYS[code], true);
      }
      if (e.repeat) return;
      audio.init();
      // non-play navigation
      if (st !== 'play') {
        const navMap = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
        if (navMap[code]) { maybeJingle(); game.menuNav(navMap[code]); return; }
      }
      switch (code) {
        case 'Enter': if (st !== 'play') { maybeJingle(); game.menuNav('ok'); } break;
        case 'Space': if (st !== 'play') { maybeJingle(); game.menuNav('ok'); } break;
        case 'Escape':
          if (document.pointerLockElement) break; // browser handles lock exit
          if (st === 'play') game.togglePause(); else if (st !== 'title' && st !== 'loading') game.menuNav('back');
          break;
        case 'Backspace': case 'KeyX':
          if (st !== 'play' && st !== 'title' && st !== 'loading') game.menuNav('back');
          break;
        case 'KeyE':
          if (st === 'play' || st === 'items') game.openItems();
          break;
        case 'KeyC':
          if (st === 'play') game.openCraft('play');
          else if (st === 'title') maybeJingle();
          break;
        case 'KeyM':
          game.toggleSound();
          break;
        default:
          if (code.startsWith('Digit')) {
            const n = +code.slice(5);
            if (n >= 1 && n <= 9 && st === 'play') game.selectSlot(n - 1);
          }
      }
    });
    window.addEventListener('keyup', (e) => {
      const name = HOLD_KEYS[e.code];
      if (name) game.hold(name, false);
    });
    window.addEventListener('blur', () => {
      for (const k in game.held) game.held[k] = false;
    });

    // ---------------- mouse on LCD ----------------
    let dragging = false, dragMoved = 0, lastX = 0, lastY = 0;
    canvas.addEventListener('mousedown', (e) => {
      audio.init();
      if (game.state !== 'play') return;
      if (document.pointerLockElement === canvas) {
        if (e.button === 0) game.hold('attack', true);
        else if (e.button === 2) game.hold('use', true);
        e.preventDefault();
      } else {
        dragging = true; dragMoved = 0; lastX = e.clientX; lastY = e.clientY;
        e.preventDefault();
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas && game.state === 'play') {
        game.look(e.movementX || 0, e.movementY || 0);
      } else if (dragging) {
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        lastX = e.clientX; lastY = e.clientY;
        dragMoved += Math.abs(dx) + Math.abs(dy);
        if (game.state === 'play') game.look(dx * 1.4, dy * 1.4);
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (document.pointerLockElement === canvas) {
        if (e.button === 0) game.hold('attack', false);
        else if (e.button === 2) game.hold('use', false);
      } else if (dragging) {
        dragging = false;
        if (dragMoved < 5 && game.state === 'play' && canvas.requestPointerLock) {
          try { canvas.requestPointerLock(); } catch (err) { /* ignore */ }
        }
      }
    });
    canvas.addEventListener('wheel', (e) => {
      if (game.state === 'play') {
        game.selectSlot(game.sel + (e.deltaY > 0 ? 1 : -1));
        e.preventDefault();
      }
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === canvas;
      if (!locked) {
        game.hold('attack', false); game.hold('use', false);
        if (game.state === 'play') game.togglePause();
      }
    });

    // ---------------- main loop ----------------
    let last = performance.now();
    function frame(now) {
      let dt = (now - last) / 1000; last = now;
      if (!(dt > 0)) dt = 0.016;
      if (dt > 0.05) dt = 0.05;
      game.update(dt);
      present();
      // release pointer lock whenever we leave the play state
      if (document.pointerLockElement === canvas && game.state !== 'play') {
        try { document.exitPointerLock(); } catch (err) { /* ignore */ }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // ---------------- debug / test API ----------------
    window.MINEBOY = {
      game, gfx, renderer, audio, present,
      startSeed(seed) {
        const w = new MB.World(seed >>> 0, 8).generate();
        game.beginPlay(w);
        present();
      },
      newWorld(seed) {
        const w = new MB.World(seed >>> 0, 8).generate();
        game.beginPlay(w);
        present();
      },
      step(dt) { game.update(dt || 0.016); present(); },
      teleport(x, y, z, yaw, pitch) {
        const p = game.player;
        p.x = x; p.y = y; p.z = z; p.vx = p.vy = p.vz = 0;
        if (yaw !== undefined) p.yaw = yaw;
        if (pitch !== undefined) p.pitch = pitch;
        p.peakY = y;
      },
      look(yaw, pitch) { game.player.yaw = yaw; game.player.pitch = pitch; },
      btn(btn, down) { if (down) game.shellDown(btn); else game.shellUp(btn); },
      hold(name, down) { game.hold(name, down); },
      give(id, n) { game.giveItem(id, n); },
      state(s) { game.state = s; },
    };
  });
})();
