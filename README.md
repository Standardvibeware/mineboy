# MINEBOY — a 1992 Game Boy-sized Minecraft

**Play now:** https://standardvibeware.github.io/mineboy/ · **Repo:** https://github.com/Standardvibeware/mineboy

Two ways to play the same idea, both built around the original 1992 DMG Game Boy's real limits: **160×144 pixels, 4 shades, D-pad + A/B + Start/Select**.

1. **`index.html` — the web app.** A zero-dependency page that renders a full 3D voxel world into an authentic 160×144, 4-shade framebuffer (software raycast, ordered dithering, mip-mapped 4-shade textures) wearing a DMG-style shell whose buttons actually work. This is the "as near a standalone Minecraft experience as possible" version: mining tiers, crafting table, furnace, swords, food, mobs, health, day/night, caves, torches, save/load.
2. **`rom/mineboy.gb` — a real 32 KB Game Boy ROM.** Built with GBDK-2020 and verified headlessly in the PyBoy emulator. It boots on DMG hardware/emulators (MBC1 + 8 KB battery-backed SRAM): 64×64 block world, smooth scrolling, mining/chopping, block placing, crafting menu, slimes, day/night palette, battery save. A genuine DMG can't do first-person 3D at this scale, so the ROM is the 2D top-down demake — the 1992 cart you'd actually have gotten.

---

## The plan: designing for the 1992 hardware

| DMG limit (1992) | Web app (MINEBOY) | Real ROM (`rom/mineboy.gb`) |
|---|---|---|
| 160×144, 4 shades | Native 160×144 framebuffer, 4 DMG greens, 4×4 Bayer dithering | Native 160×144, BGP palettes cycled for day/dusk/night/dawn |
| 4.19 MHz 8-bit CPU | Raycast cost hidden by modern JS; everything is integer/typed-array friendly | 8-bit C, table-driven world gen, 512-byte incremental SRAM saves |
| 8 KB WRAM | — (uses JS arrays) | 4 KB world, 360 B UI shadow, 32 KB ROM total |
| 8 KB VRAM / 256 BG tiles | 102 BG tiles (14 block types × 4 + font) + 12 sprite tiles; BG map wraps for smooth scroll |
| No GPU 3D | Per-pixel 3D DDA into 160×144, mip chain (16/8/4/2/1), 2-bit textures, sky/sun/clouds, block-light + skylight | 2D top-down block grid with window-layer HUD |
| Tiny cart, battery saves | `localStorage` RLE-compressed world (~600 KB base64) | MBC1 8 KB SRAM, incremental save + checksum, title CONTINUE |
| No mouse, 6 buttons | Keyboard + mouse, or click the shell's D-pad/A/B/Select/Start | D-pad walk, A chop/mine, B place, SELECT cycle slot, START craft menu |

**Why no Three.js on the web:** the goal is the DMG screen, not modern 3D. A hand-rolled software raycaster writes directly into a 160×144 2-bit framebuffer with no dependencies, giving pixel-exact control over shade, dither and mip aliasing. "Three.js at 160×144 + palette post-process" is the same picture with more moving parts.

---

## Web app (MINEBOY)

Open `index.html` in a browser — no build, no server, no dependencies required.

### Controls
| Action | Keyboard / mouse | Shell buttons |
|---|---|---|
| Move / strafe | `WASD` | D-pad up/down (plus strafe via keyboard) |
| Turn | Arrow keys (click LCD to capture mouse) | D-pad left/right |
| Look | Mouse (click LCD) or drag on LCD | double-tap D-pad up to jump |
| Jump / sprint | `Space` / `Shift` | auto-jump handles 1-block ledges |
| Mine / attack | hold `LMB` | hold `A` |
| Place / use / eat | `RMB` | `B` |
| Hotbar | `1–9`, mouse wheel | `SELECT` opens item picker |
| Items (swap hotbar) | `E` | `SELECT` |
| Crafting | `C` or use a Craft Table | pause menu → CRAFTING |
| Menu | `Esc` | `START` |
| Sound | `M` | pause menu → SOUND |

### What's in the game
- **World:** 256×256×64 blocks, seeded. Biomes (plains/forest/desert/snow/mountains), seeded ocean/lakes, beaches, caves with spaghetti tunnels and deep lava, ore veins (coal/iron/gold/diamond), gravel pockets, cacti, oak trees. Spawn picks a clearing and faces the most open vista.
- **Rendering:** per-pixel 3D DDA raycaster at 160×144. 24 procedural 16×16 4-shade textures with a 5-level mip chain; crisp integer shade remap per face; ordered dithering only where light/fog fade; sky gradient, sun/moon discs, drifting blocky clouds, stars, underwater fog/tint, animated water/lava, billboard torches and mob sprites, depth-tested.
- **Lighting:** flood-fill skylight + block light (lava 15, torch 14). Sky light scales with time of day; torches/caves glow. Local 37×37 relight around edits (~10 ms). Global bucket-queue BFS for generation.
- **Survival loop:** health (10 hearts), fall damage, drowning/air bubbles, lava, cactus; food (apple/pork). Mining by hardness with tool tiers (hand → wood → stone → iron → diamond pickaxe); every block drops appropriate items. 14 crafting recipes (planks, sticks, table, torches, pickaxes, swords, furnace, golden apple) — tools need a nearby Craft Table, smelting needs a nearby Furnace. 4 furnace recipes (iron ingot, cooked pork, glass, stone). 15 placeable block types (plus ores, water, lava, bedrock, glass etc. in the world), 3-stage crack overlay while mining, block name + "NEEDS STONE PICK" hints.
- **Mobs:** pigs (passive, drop raw pork), zombies (night spawns, burn in daylight), slimes (caves). 3D billboard sprites with hurt flash, knockback, attack cooldown; first-person targeting crosshair.
- **Day/night:** 6-minute cycle driving sky, fog, light, clouds, stars and zombie spawns.
- **Screens:** title panorama (live 3D orbit of a generated world with logo, splash & menu), loading, HUD (hearts, bubbles, 9-slot hotbar with iso-cube/tool icons & stack badges, crosshair, target label, toasts), pause, item picker grid (7×5), crafting list, furnace list, controls, death/respawn, overwrite-save confirm.
- **Save:** auto-save every 25 s + manual save; RLE + base64 world in `localStorage`; restores world, position, inventory, hotbar, time, stats.
- **Audio:** small WebAudio square/triangle/noise synth — no assets. Menu blips, mining ticks, breaks, placement, crafting arpeggio, mob sounds, hurt, title jingle.

### Files
```
index.html            shell markup (DMG cartridge + body + canvas + buttons)
css/shell.css         DMG-inspired CSS shell (responsive down to phone widths)
js/gfx.js             160×144 2-bit framebuffer, 5×7 pixel font, tiny digits, drawing helpers
js/assets.js          procedural 4-shade textures + mip chain, iso-cube icons, tool icons, sprites
js/data.js            blocks, items, recipes, smelting, face→texture tables
js/world.js           noise, world gen, lighting BFS, save RLE, targeting raycast
js/mobs.js            shared AABB physics, mob types & AI, spawning
js/render.js          voxel raycaster, sky, lighting, fog, torches, billboard mobs, cracks
js/ui.js              HUD, title, pause, items, craft, furnace, controls, death
js/game.js            state machine, player loop, inventory/crafting/save, input semantics
js/audio.js           WebAudio bleeps + title jingle
js/main.js            boot, palette output, keyboard/mouse/pointer-lock/shell wiring, debug API
tools/                Node/Playwright/PyBoy test + asset generators (see Verification)
```

### Verification
```bash
node tools/worldtest.js        # world gen/save timing & stats (Node)
node tools/scenario.js         # 40 end-to-end checks in headless Chrome (needs playwright-core)
node tools/extra_checks.js     # tool tiers, eating, mob kill, sim soak (headless Chrome)
```
Last run: **40/40** scenario checks (two consecutive runs), **6/6** extra checks, zero page errors. Headless Chrome caps requestAnimationFrame at 30 Hz; measured CPU work is ~11 ms/frame in software-rendered headless. Screenshots from these runs: `/tmp/gbtest/out/`.

---

## Real Game Boy ROM (`rom/mineboy.gb`)

- **32,768 bytes**, title `MINEBOY`, cartridge type `0x03` (MBC1 + RAM + battery), RAM size 8 KB.
- **World:** 64×64 blocks (16×16 px blocks, 4 tiles each), periodic ROM terrain tables for instant 4 MHz generation, grass/sand/water/snow/stone bands, single-block trees and coal veins, guaranteed grass clearing at spawn.
- **Play:** smooth 16-px scrolling over a wrapping 32×32 BG map (incremental VBlank column/row strips), 16 sprites (player, 2 slimes, target cursor), window-layer HUD showing selected item icon, name and count.
- **Actions:** D-pad walks; hold A to chop/mine the block you face (tree→LOG, grass→DIRT, stone→COBBLE, coal ore→COAL); B places the selected item on soil/grass/sand/snow/water; SELECT cycles 8 hotbar items (DIRT, COBBLE, LOG, PLANK, TABLE, TORCH, SAND, COAL); START opens the craft menu (LOG→4 PLANK, 4 PLANK→TABLE, COAL+PLANK→4 TORCH) with inventory counts; B closes.
- **Day/night:** BGP/OBP0 palettes cycle day→dusk→night→dawn every 40 s.
- **Save:** incremental 512 bytes/frame SRAM write with header magic + checksum; title shows CONTINUE/NEW WORLD; `rom/mineboy.gb.ram` is the battery file.
- **Sound:** channel 2 pulses + noise on chop/place/craft/error via NR registers.

### Build & run
```bash
make -C rom GBDK_HOME=/path/to/gbdk          # GBDK-2020 (SDCC 4.6.x); regenerates tiles.h/worldtbl.h via node tools/gen_rom_assets.js
# run on any DMG emulator (SameBoy, mGBA, BGB, PyBoy...) or flash a 32 KB MBC1 board; keep the .sav/.ram next to the ROM for battery saves
```
Headless verification (PyBoy):
```bash
pip install pyboy pillow numpy
python3 tools/gb_play.py                     # 18/18 checks, writes PNG screenshots to /tmp/gbtest/out/gb_*.png
```
Last run: **18/18** — boots to title, A starts world (terrain variety), walking, chopping tree→LOG, placing LOG, START menu + both recipes, B close, SRAM magic in `.ram`, CONTINUE appears on title, reload restores position + inventory, palette advances.

### ROM files
```
rom/mineboy_gb.c      game source (world gen, lighting-free 2D renderer, UI, saves, sound)
rom/tiles.h           generated GB 2bpp tile data (blocks, font, sprites)
rom/worldtbl.h        generated periodic 64×64 terrain tables
rom/mineboy.gb        built ROM (32 KB, MBC1+RAM+BATTERY)
rom/Makefile          build via lcc; GBDK_HOME overridable
```

---

## Known limits / next ideas
- Web: renderer is CPU 3D at 160×144 (~11 ms/frame in headless Chrome, faster with a real compositor); no multiplayer, chests, beds, or block gravity (sand/leaves float), world edge is fixed 256², no tool durability. Natural next steps: leaf decay, TNT, cave sound ambience, touch D-pad, gamepad API, more mobs, a bed to skip night.
- ROM: 2D top-down (no 3D), 64×64 world, no furnace/tools, slimes are ambient only; slimes don't damage the player yet. Craft recipes are a fixed 3-item list.
- Emulator note: `rom/mineboy.gb.ram` is PyBoy's save file; delete it to test a fresh boot.
