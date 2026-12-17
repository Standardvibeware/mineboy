/* MINEBOY (GB) — a real 1992-target top-down block-world demake.
 * Built with GBDK-2020 / SDCC for the original DMG Game Boy (MBC1 + 8KB SRAM).
 * World: 64x64 blocks, 16x16px block tiles, smooth 16px scrolling, window-layer HUD,
 * 16 sprites, crafting menu, day/night palette, battery-backed save.
 */
#include <gb/gb.h>
#include <gb/hardware.h>
#include <stdint.h>
#include <string.h>
#include "tiles.h"
#include "worldtbl.h"

#define W 64
#define H 64
#define TILE_BLANK FONT_TILE_BASE

/* block ids (must match tools/gen_rom_assets.js order) */
#define B_GRASS 0
#define B_DIRT 1
#define B_STONE 2
#define B_SAND 3
#define B_WATER 4
#define B_SNOW 5
#define B_TREE 6
#define B_LOG 7
#define B_COBBLE 8
#define B_COAL_ORE 9
#define B_TABLE 10
#define B_TORCH 11
#define B_PLANK 12
#define B_BEDROCK 13

/* hotbar items */
#define N_ITEMS 8
#define IT_DIRT 0
#define IT_COBBLE 1
#define IT_LOG 2
#define IT_PLANK 3
#define IT_TABLE 4
#define IT_TORCH 5
#define IT_SAND 6
#define IT_COAL 7

static const char item_name[N_ITEMS][7] = { "DIRT", "COBBLE", "LOG", "PLANK", "TABLE", "TORCH", "SAND", "COAL" };
static const uint8_t item_block[N_ITEMS] = { B_DIRT, B_COBBLE, B_LOG, B_PLANK, B_TABLE, B_TORCH, B_SAND, B_COAL_ORE };

static const uint8_t solid_tbl[NUM_BLOCKS] = {
    0, /*GRASS*/ 0, /*DIRT*/ 1, /*STONE*/ 0, /*SAND*/ 1, /*WATER*/ 0, /*SNOW*/ 1, /*TREE*/
    1, /*LOG*/ 1, /*COBBLE*/ 1, /*COAL_ORE*/ 1, /*TABLE*/ 0, /*TORCH*/ 0, /*PLANK*/ 1  /*BEDROCK*/
};

/* frames of holding A to break (60 = 1s) */
static const uint8_t hard_tbl[NUM_BLOCKS] = {
    12, 14, 32, 12, 255, 10, 24, 24, 34, 38, 18, 6, 16, 255
};

/* drop item id, or 255 = nothing, 254 = not minable */
static const uint8_t drop_tbl[NUM_BLOCKS] = {
    IT_DIRT, IT_DIRT, IT_COBBLE, IT_SAND, 254, 255, IT_LOG, IT_LOG,
    IT_COBBLE, IT_COAL, IT_TABLE, IT_TORCH, IT_PLANK, 254
};

/* ---------- RAM state ---------- */
uint8_t world[W * H];
uint8_t inv[N_ITEMS];
uint8_t sel_item;
static uint16_t seed;
uint16_t px, py;      /* player centre in world pixels */
uint8_t face_dir;     /* 0 down, 1 up, 2 left, 3 right */
static uint16_t time_of_day; /* frames */

static const int8_t dir_x[4] = { 0, 0, -1, 1 };
static const int8_t dir_y[4] = { 1, -1, 0, 0 };

#define MODE_TITLE 0
#define MODE_PLAY 1
#define MODE_MENU 2
uint8_t gmode;

/* window shadow buffer: 20x18 visible tiles */
static uint8_t win_buf[20 * 18];
static uint8_t wd_r0, wd_r1, wd_cur; /* dirty row queue; empty when wd_r0 > wd_r1 */

/* ---------- palette / day-night ---------- */
static const uint8_t pal_tbl[4] = { 0xE4, 0xF4, 0xF9, 0xF8 }; /* day, dusk, night, dawn */
static uint8_t last_pal;

/* ---------- small utils ---------- */
static void mem_zero(uint8_t *p, uint16_t n) {
    while (n--) *p++ = 0;
}
static uint8_t rnd8(uint8_t x, uint8_t y, uint8_t s) {
    uint16_t h = (uint16_t)x * 71u + (uint16_t)y * 113u + (uint16_t)s * 197u + 0x5Au;
    h = (h ^ (h >> 6)) * 251u;
    h ^= h >> 7;
    return (uint8_t)h;
}
/* ---------- sound ---------- */
static void sfx_init(void) {
    NR52_REG = 0x80;
    NR51_REG = 0xFF;
    NR50_REG = 0x77;
}
static void sfx_tone(uint16_t freq, uint8_t vol, uint8_t env) {
    NR21_REG = 0x80; /* 50% duty */
    NR22_REG = (uint8_t)((vol << 4) | (env & 7));
    NR23_REG = (uint8_t)freq;
    NR24_REG = (uint8_t)(0x80 | ((freq >> 8) & 7));
}
static void sfx_noise(uint8_t vol, uint8_t poly) {
    NR41_REG = 0x3F;
    NR42_REG = (uint8_t)((vol << 4) | 2);
    NR43_REG = poly;
    NR44_REG = 0x80;
}
#define N_B3 1964u
#define N_C4 1548u
#define N_D4 1634u
#define N_E4 1702u
#define N_G4 1792u
#define N_A4 1750u
#define N_C5 1797u
#define N_E5 1849u
#define N_G5 1881u
#define N_C6 1923u

/* ---------- window UI helpers ---------- */
static void win_dirty(uint8_t r0, uint8_t r1) {
    if (wd_r0 > wd_r1) { wd_r0 = r0; wd_r1 = r1; wd_cur = r0; }
    else {
        if (r0 < wd_r0) wd_r0 = r0;
        if (r1 > wd_r1) wd_r1 = r1;
        if (wd_cur < wd_r0) wd_cur = wd_r0;
    }
}
static void win_flush_vblank(void) {
    uint8_t rows = 0;
    if (wd_r0 > wd_r1) return;
    while (wd_cur <= wd_r1 && rows < 3) {
        set_win_tiles(0, wd_cur, 20, 1, &win_buf[(uint16_t)wd_cur * 20]);
        wd_cur++; rows++;
    }
    if (wd_cur > wd_r1) { wd_r0 = 255; wd_r1 = 0; }
}
static uint8_t char_tile(char ch) {
    if (ch == ' ') return TILE_BLANK;
    if (ch >= 'A' && ch <= 'Z') return (uint8_t)(FONT_TILE_BASE + 1 + (ch - 'A'));
    if (ch >= '0' && ch <= '9') return (uint8_t)(FONT_TILE_BASE + 27 + (ch - '0'));
    if (ch == '.') return (uint8_t)(FONT_TILE_BASE + 37);
    if (ch == ':') return (uint8_t)(FONT_TILE_BASE + 38);
    if (ch == '-') return (uint8_t)(FONT_TILE_BASE + 39);
    if (ch == '>') return (uint8_t)(FONT_TILE_BASE + 40);
    if (ch == 'x') return (uint8_t)(FONT_TILE_BASE + 41);
    if (ch == '!') return (uint8_t)(FONT_TILE_BASE + 42);
    if (ch == '?') return (uint8_t)(FONT_TILE_BASE + 43);
    if (ch == '+') return (uint8_t)(FONT_TILE_BASE + 44);
    if (ch == '=') return (uint8_t)(FONT_TILE_BASE + 45);
    return TILE_BLANK;
}
static void win_clear(void) {
    mem_zero(win_buf, 20 * 18);
    for (uint16_t i = 0; i < 20 * 18; i++) win_buf[i] = TILE_BLANK;
    win_dirty(0, 17);
}
static void win_put(uint8_t c, uint8_t r, uint8_t t) {
    if (c < 20 && r < 18) win_buf[(uint16_t)r * 20 + c] = t;
}
static void win_text(uint8_t col, uint8_t row, const char *s) {
    uint8_t c0 = col;
    while (*s && col < 20) { win_put(col, row, char_tile(*s)); col++; s++; }
    if (col > c0) win_dirty(row, row);
}
static void win_block(uint8_t col, uint8_t row, uint8_t block) {
    uint8_t b = (uint8_t)(block * 4);
    win_put(col, row, b); win_put((uint8_t)(col + 1), row, (uint8_t)(b + 1));
    win_put(col, (uint8_t)(row + 1), (uint8_t)(b + 2)); win_put((uint8_t)(col + 1), (uint8_t)(row + 1), (uint8_t)(b + 3));
    win_dirty(row, (uint8_t)(row + 1));
}
static void win_num(uint8_t col, uint8_t row, uint8_t n) {
    char buf[4]; uint8_t len = 0;
    if (n >= 100) n = 99;
    if (n >= 10) { buf[len++] = (char)('0' + n / 10); buf[len++] = (char)('0' + n % 10); }
    else buf[len++] = (char)('0' + n);
    buf[len] = 0;
    win_text(col, row, buf);
}

/* ---------- HUD (window bottom 2 rows) ---------- */
static uint8_t hud_last_sel, hud_last_cnt;
static void hud_draw(void) {
    uint8_t c;
    for (c = 0; c < 20; c++) { win_buf[c] = TILE_BLANK; win_buf[20 + c] = TILE_BLANK; }
    win_block(0, 0, item_block[sel_item]);
    win_text(3, 0, item_name[sel_item]);
    win_put(3, 1, char_tile('x'));
    {
        uint8_t n = inv[sel_item]; if (n >= 100) n = 99;
        if (n >= 10) { win_put(4, 1, char_tile((char)('0' + n / 10))); win_put(5, 1, char_tile((char)('0' + n % 10))); }
        else win_put(4, 1, char_tile((char)('0' + n)));
    }
    win_dirty(0, 1);
    hud_last_sel = sel_item; hud_last_cnt = inv[sel_item];
}

/* ---------- BG map ---------- */
static int16_t camX, camY;
static int16_t last_bx0, last_by0;
static uint8_t force_full;
static uint8_t dirty_bx, dirty_by, dirty_blk;

static uint8_t block_at(int16_t bx, int16_t by) {
    if (bx < 0 || bx >= W || by < 0 || by >= H) return B_BEDROCK;
    return world[(uint16_t)by * W + (uint16_t)bx];
}
static void draw_block_vram(int16_t bx, int16_t by) {
    uint8_t col = ((uint8_t)(bx << 1)) & 31; /* always even: 0..30 */
    uint8_t row = ((uint8_t)(by << 1)) & 31; /* always even: 0..30 */
    uint8_t base = (uint8_t)(block_at(bx, by) << 2);
    uint8_t *p = _SCRN0 + (uint16_t)row * 32u + col;
    p[0] = base; p[1] = (uint8_t)(base + 1);
    p[32] = (uint8_t)(base + 2); p[33] = (uint8_t)(base + 3);
}
static void draw_full_view(void) {
    int16_t bx0 = camX >> 4, by0 = camY >> 4;
    int16_t i, j;
    for (j = 0; j < 11; j++) for (i = 0; i < 12; i++) draw_block_vram((int16_t)(bx0 + i), (int16_t)(by0 + j));
    last_bx0 = bx0; last_by0 = by0;
    force_full = 0;
}
/* call inside vblank; updates at most one strip per frame */
static void view_update(void) {
    int16_t bx0, by0, d;
    if (force_full) { draw_full_view(); return; }
    bx0 = camX >> 4; by0 = camY >> 4;
    if (bx0 != last_bx0) {
        d = (int16_t)(bx0 - last_bx0);
        if (d > 2 || d < -2) { draw_full_view(); return; }
        if (d > 0) { for (uint8_t j = 0; j < 11; j++) draw_block_vram((int16_t)(bx0 + 11), (int16_t)(by0 + j)); }
        else { for (uint8_t j = 0; j < 11; j++) draw_block_vram(bx0, (int16_t)(by0 + j)); }
        last_bx0 = bx0;
        return; /* row strip (if any) handled next frame */
    }
    if (by0 != last_by0) {
        d = (int16_t)(by0 - last_by0);
        if (d > 2 || d < -2) { draw_full_view(); return; }
        if (d > 0) { for (uint8_t i = 0; i < 12; i++) draw_block_vram((int16_t)(bx0 + i), (int16_t)(by0 + 10)); }
        else { for (uint8_t i = 0; i < 12; i++) draw_block_vram((int16_t)(bx0 + i), by0); }
        last_by0 = by0;
    }
    if (dirty_blk) { draw_block_vram(dirty_bx, dirty_by); dirty_blk = 0; }
}

/* ---------- sprites ---------- */
#define OAM_PLAYER 0
#define OAM_SLIME0 4
#define OAM_SLIME1 8
#define OAM_CURSOR 12
#define TILE_PLAYER 128
#define TILE_SLIME 132
#define TILE_CURSOR 136

static void sprite16(uint8_t base, uint8_t tile0, uint8_t x, uint8_t y) {
    set_sprite_tile(base, tile0);
    set_sprite_tile((uint8_t)(base + 1), (uint8_t)(tile0 + 1));
    set_sprite_tile((uint8_t)(base + 2), (uint8_t)(tile0 + 2));
    set_sprite_tile((uint8_t)(base + 3), (uint8_t)(tile0 + 3));
    move_sprite(base, x, y);
    move_sprite((uint8_t)(base + 1), (uint8_t)(x + 8), y);
    move_sprite((uint8_t)(base + 2), x, (uint8_t)(y + 8));
    move_sprite((uint8_t)(base + 3), (uint8_t)(x + 8), (uint8_t)(y + 8));
}
static void hide16(uint8_t base) {
    hide_sprite(base);
    hide_sprite((uint8_t)(base + 1));
    hide_sprite((uint8_t)(base + 2));
    hide_sprite((uint8_t)(base + 3));
}

/* ---------- slimes ---------- */
typedef struct {
    uint16_t x, y;
    int8_t vx, vy;
    uint8_t timer;
} Slime;
static Slime slimes[2];
static uint8_t rng_state;

static uint8_t rnd_next(void) {
    uint8_t x = rng_state;
    x ^= (uint8_t)(x << 3);
    x ^= (uint8_t)(x >> 5);
    x ^= (uint8_t)(x << 1);
    rng_state = x;
    return x;
}
static void slime_respawn(uint8_t i) {
    uint8_t tries, tx, ty;
    for (tries = 0; tries < 40; tries++) {
        tx = (uint8_t)((px >> 4) + (int8_t)(rnd_next() % 17) - 8);
        ty = (uint8_t)((py >> 4) + (int8_t)(rnd_next() % 17) - 8);
        if (tx >= 1 && tx < W - 1 && ty >= 1 && ty < H - 1 && !solid_tbl[world[(uint16_t)ty * W + tx]]) {
            slimes[i].x = (uint16_t)(((uint16_t)tx << 4) + 8);
            slimes[i].y = (uint16_t)(((uint16_t)ty << 4) + 8);
            slimes[i].timer = 0;
            slimes[i].vx = 0; slimes[i].vy = 0;
            return;
        }
    }
}
static void slimes_init(void) {
    uint8_t i;
    for (i = 0; i < 2; i++) { slimes[i].timer = 0; slimes[i].vx = 0; slimes[i].vy = 0; slime_respawn(i); }
}
static void slimes_update(void) {
    uint8_t i;
    for (i = 0; i < 2; i++) {
        Slime *s = &slimes[i];
        int16_t dx = (int16_t)s->x - (int16_t)px, dy = (int16_t)s->y - (int16_t)py;
        if (dx > 200 || dx < -200 || dy > 200 || dy < -200) { slime_respawn(i); continue; }
        if (s->timer) {
            s->x = (uint16_t)((int16_t)s->x + s->vx);
            s->y = (uint16_t)((int16_t)s->y + s->vy);
            s->timer--;
        } else if ((rnd_next() & 3) == 0) {
            uint8_t d = rnd_next() & 3;
            int16_t tx = ((int16_t)s->x >> 4) + dir_x[d], ty = ((int16_t)s->y >> 4) + dir_y[d];
            if (tx >= 0 && tx < W && ty >= 0 && ty < H && !solid_tbl[world[(uint16_t)ty * W + (uint16_t)tx]]) {
                s->vx = dir_x[d]; s->vy = dir_y[d];
                s->timer = 16;
            }
        }
    }
}

/* ---------- world generation (periodic ROM tables -> fast on 4 MHz) ---------- */
static uint8_t h8(uint8_t x, uint8_t y, uint8_t s) {
    uint8_t h = (uint8_t)(x + x + x + y + y + y + y + y + s);
    h ^= (uint8_t)(h << 4);
    h = (uint8_t)(h + (h >> 3));
    h ^= (uint8_t)(h << 2);
    h = (uint8_t)(h + (h >> 5));
    return h;
}
static void generate_world(void) {
    uint8_t x, y;
    uint8_t *wp = world;
    uint8_t ox = (uint8_t)(seed & 63), oy = (uint8_t)((seed >> 6) & 63);
    uint8_t ox2 = (uint8_t)((seed >> 3) & 63), oy2 = (uint8_t)(((seed >> 9) & 63) + 17);
    /* terrain at 2x2-block chunks */
    for (y = 0; y < 32; y++) {
        const uint8_t *hr = tbl_height + (uint16_t)((uint8_t)(y + oy) & 63) * 64u;
        const uint8_t *dr = tbl_detail + (uint16_t)((uint8_t)(y + oy2) & 63) * 64u;
        uint8_t hx = ox, dx = ox2;
        for (x = 0; x < 32; x++) {
            uint8_t e = hr[hx & 63];
            uint8_t d = dr[dx & 63];
            uint8_t h = (uint8_t)((e + e + e + d) >> 2);
            uint8_t t;
            if (h < 72) t = B_WATER;
            else if (h < 90) t = B_SAND;
            else if (h < 152) t = B_GRASS;
            else if (h < 188) t = B_STONE;
            else if (h < 220) t = B_SNOW;
            else t = B_STONE;
            wp[0] = t; wp[1] = t; wp[64] = t; wp[65] = t;
            wp += 2;
            hx += 2; dx += 2;
        }
        wp += 64; /* second chunk row already filled */
    }
    /* single-block trees on grass and coal veins in stone */
    for (y = 0; y < H; y++) {
        uint8_t *row = world + (uint16_t)y * W;
        for (x = 0; x < W; x++) {
            uint8_t t = row[x];
            uint8_t hv = h8(x, y, (uint8_t)seed);
            if (t == B_GRASS) {
                if ((hv & 15) == 0) row[x] = B_TREE;
            } else if (t == B_STONE) {
                if ((hv & 15) == 1) row[x] = B_COAL_ORE;
            }
        }
    }
    /* guaranteed grass clearing around spawn */
    for (y = 30; y <= 34; y++) for (x = 30; x <= 34; x++) world[(uint16_t)y * W + x] = B_GRASS;
    px = (uint16_t)(32 * 16 + 8); py = (uint16_t)(32 * 16 + 8);
    face_dir = 0;
}
static void new_game(void) {
    uint16_t i;
    seed = (uint16_t)(seed * 25173u + 13849u + 7u);
    if (seed == 0) seed = 0x1234;
    generate_world();
    for (i = 0; i < N_ITEMS; i++) inv[i] = 0;
    sel_item = 0;
    time_of_day = 0;
    slimes_init();
}

/* ---------- save / load (SRAM, MBC1) ---------- */
#define SAVE_HDR 32
#define SAVE_LEN (SAVE_HDR + W * H + 1)
static uint8_t save_pending;
static uint16_t save_pos;

/* Begin an incremental save: header goes down immediately, the 4 KB world
   is copied 512 bytes per frame in save_step() so input never stalls. */
static void save_begin(void) {
    uint8_t i;
    ENABLE_RAM;
    SWITCH_RAM(0);
    _SRAM[0] = 'M'; _SRAM[1] = 'B'; _SRAM[2] = 1;
    _SRAM[3] = (uint8_t)seed; _SRAM[4] = (uint8_t)(seed >> 8);
    _SRAM[5] = (uint8_t)px; _SRAM[6] = (uint8_t)(px >> 8);
    _SRAM[7] = (uint8_t)py; _SRAM[8] = (uint8_t)(py >> 8);
    _SRAM[9] = sel_item; _SRAM[10] = face_dir;
    _SRAM[11] = (uint8_t)time_of_day; _SRAM[12] = (uint8_t)(time_of_day >> 8);
    for (i = 0; i < N_ITEMS; i++) _SRAM[13 + i] = inv[i];
    for (i = 21; i < SAVE_HDR; i++) _SRAM[i] = 0;
    save_pos = 0; save_pending = 1;
}
static void save_step(void) {
    uint16_t n = (uint16_t)((uint16_t)(W * H) - save_pos);
    if (n > 512) n = 512;
    memcpy(_SRAM + SAVE_HDR + save_pos, world + save_pos, n);
    save_pos = (uint16_t)(save_pos + n);
    if (save_pos >= (uint16_t)(W * H)) {
        uint8_t cs = 0, *p = _SRAM, k = 0;
        while (k < SAVE_HDR) { cs ^= p[k]; k++; }
        _SRAM[SAVE_HDR + W * H] = cs;
        DISABLE_RAM;
        save_pending = 0;
    }
}
static uint8_t has_save(void) {
    uint8_t ok;
    ENABLE_RAM;
    SWITCH_RAM(0);
    ok = (_SRAM[0] == 'M' && _SRAM[1] == 'B' && _SRAM[2] == 1);
    DISABLE_RAM;
    return ok;
}
static uint8_t load_game(void) {
    uint8_t cs = 0, *p, k = 0, ok;
    ENABLE_RAM;
    SWITCH_RAM(0);
    ok = (_SRAM[0] == 'M' && _SRAM[1] == 'B' && _SRAM[2] == 1);
    if (ok) {
        p = _SRAM;
        while (k < SAVE_HDR) { cs ^= p[k]; k++; }
        ok = (cs == _SRAM[SAVE_HDR + W * H]);
    }
    if (ok) {
        seed = (uint16_t)_SRAM[3] | ((uint16_t)_SRAM[4] << 8);
        px = (uint16_t)_SRAM[5] | ((uint16_t)_SRAM[6] << 8);
        py = (uint16_t)_SRAM[7] | ((uint16_t)_SRAM[8] << 8);
        sel_item = _SRAM[9]; face_dir = _SRAM[10];
        time_of_day = (uint16_t)_SRAM[11] | ((uint16_t)_SRAM[12] << 8);
        memcpy(inv, _SRAM + 13, N_ITEMS);
        memcpy(world, _SRAM + SAVE_HDR, (uint16_t)(W * H));
    }
    DISABLE_RAM;
    if (!ok) return 0;
    if (sel_item >= N_ITEMS) sel_item = 0;
    if (py < 16 || py > 1008 || px < 16 || px > 1008) { px = 32 * 16 + 8; py = 32 * 16 + 8; }
    slimes_init();
    return 1;
}

/* ---------- gameplay helpers ---------- */
static uint8_t walkable_at(int16_t x, int16_t y) {
    uint8_t b;
    if (x < 8 || x > (W * 16 - 8) || y < 8 || y > (H * 16 - 8)) return 0;
    b = block_at(x >> 4, y >> 4);
    return solid_tbl[b] ? 0 : 1;
}
static uint8_t can_stand(int16_t x, int16_t y) {
    return walkable_at((int16_t)(x - 4), (int16_t)(y - 4)) && walkable_at((int16_t)(x + 4), (int16_t)(y - 4)) &&
           walkable_at((int16_t)(x - 4), (int16_t)(y + 4)) && walkable_at((int16_t)(x + 4), (int16_t)(y + 4));
}
static void camera_update(void) {
    int16_t cx = (int16_t)px - 80, cy = (int16_t)py - 72;
    if (cx < 0) cx = 0; if (cx > W * 16 - 160) cx = W * 16 - 160;
    if (cy < 0) cy = 0; if (cy > H * 16 - 144) cy = H * 16 - 144;
    camX = cx; camY = cy;
}
static void add_item(uint8_t item, uint8_t n) {
    uint16_t v = (uint16_t)inv[item] + n;
    if (v > 99) v = 99;
    inv[item] = (uint8_t)v;
}
static uint8_t target_tx, target_ty; /* block coords in front of player */
static void update_target(void) {
    int8_t tx = (int8_t)((px >> 4) + dir_x[face_dir]);
    int8_t ty = (int8_t)((py >> 4) + dir_y[face_dir]);
    target_tx = (uint8_t)tx; target_ty = (uint8_t)ty;
}
static uint8_t tile_in_front(void) {
    if (target_tx >= W || target_ty >= H) return B_BEDROCK;
    return world[(uint16_t)target_ty * W + target_tx];
}
static void break_block(void) {
    uint8_t t = tile_in_front();
    uint8_t d = drop_tbl[t];
    if (d == IT_TORCH) world[(uint16_t)target_ty * W + target_tx] = B_DIRT;
    else if (t == B_TREE || t == B_LOG) world[(uint16_t)target_ty * W + target_tx] = B_GRASS;
    else world[(uint16_t)target_ty * W + target_tx] = B_DIRT;
    dirty_bx = target_tx; dirty_by = target_ty; dirty_blk = 1;
    if (d < N_ITEMS) add_item(d, 1);
    else if (d == 255) { /* nothing */ }
    sfx_noise(6, 0x5B);
}
static uint8_t try_place(void) {
    uint8_t t = tile_in_front();
    if (inv[sel_item] == 0) return 0;
    if (!(t == B_DIRT || t == B_GRASS || t == B_SAND || t == B_SNOW || t == B_WATER)) return 0;
    {
        uint8_t nb = item_block[sel_item];
        /* don't place a solid block on the tile the player is standing in */
        if (solid_tbl[nb] && target_tx == (uint8_t)(px >> 4) && target_ty == (uint8_t)(py >> 4)) return 0;
        world[(uint16_t)target_ty * W + target_tx] = nb;
        inv[sel_item]--;
        dirty_bx = target_tx; dirty_by = target_ty; dirty_blk = 1;
        sfx_tone(N_G4, 6, 1);
        return 1;
    }
}

/* ---------- crafting menu ---------- */
uint8_t menu_sel;
static const char rec_line[3][20] = {
    ">1 LOG > 4 PLANK",
    " 4 PLANK > TABLE",
    " COAL+PLANK>4TORCH"
};
static uint8_t can_craft(uint8_t r) {
    if (r == 0) return inv[IT_LOG] >= 1;
    if (r == 1) return inv[IT_PLANK] >= 4;
    if (r == 2) return inv[IT_COAL] >= 1 && inv[IT_PLANK] >= 1;
    return 0;
}
static void do_craft(uint8_t r) {
    if (!can_craft(r)) { sfx_tone(N_B3, 6, 1); return; }
    if (r == 0) { inv[IT_LOG] -= 1; add_item(IT_PLANK, 4); }
    else if (r == 1) { inv[IT_PLANK] -= 4; add_item(IT_TABLE, 1); }
    else { inv[IT_COAL] -= 1; inv[IT_PLANK] -= 1; add_item(IT_TORCH, 4); }
    sfx_tone(N_C5, 6, 1); sfx_tone(N_E5, 6, 1);
}
static void menu_draw(void) {
    uint8_t i, r;
    win_clear();
    win_text(6, 1, "MINEBOY");
    win_text(5, 2, "CRAFT MENU");
    for (i = 0; i < 3; i++) {
        r = 5 + i * 2;
        win_text(1, r, rec_line[i]);
        if (i == menu_sel) win_put(0, r, char_tile('>'));
        else win_put(0, r, TILE_BLANK);
        if (!can_craft(i)) { /* mark unavailable by prefixing '!'? leave readable */ }
    }
    win_text(1, 12, "A=CRAFT B=CLOSE");
    win_text(1, 14, "DIRT");
    win_num(6, 14, inv[IT_DIRT]);
    win_text(9, 14, "COBBLE");
    win_num(16, 14, inv[IT_COBBLE]);
    win_text(1, 15, "LOG");
    win_num(5, 15, inv[IT_LOG]);
    win_text(8, 15, "PLANK");
    win_num(14, 15, inv[IT_PLANK]);
    win_text(1, 16, "SAND");
    win_num(6, 16, inv[IT_SAND]);
    win_text(9, 16, "COAL");
    win_num(14, 16, inv[IT_COAL]);
}

/* ---------- title screen ---------- */
static uint8_t title_sel, title_has_save;
static void title_draw(void) {
    win_clear();
    win_text(6, 2, "MINEBOY");
    win_text(1, 4, "4-SHADE BLOCK WORLD");
    /* decorative icons row */
    win_block(1, 6, B_GRASS);
    win_block(4, 6, B_TREE);
    win_block(7, 6, B_STONE);
    win_block(10, 6, B_COAL_ORE);
    win_block(13, 6, B_TABLE);
    win_block(16, 6, B_TORCH);
    if (title_has_save) {
        win_text(2, 10, "CONTINUE");
        win_put(0, 10, title_sel == 0 ? char_tile('>') : TILE_BLANK);
        win_text(2, 12, "NEW WORLD");
        win_put(0, 12, title_sel == 1 ? char_tile('>') : TILE_BLANK);
    } else {
        win_text(2, 11, "NEW WORLD");
        win_put(0, 11, char_tile('>'));
    }
    win_text(4, 15, "A: SELECT");
    win_text(2, 17, "1992 BATTERY SAVE");
    win_dirty(0, 17);
}

/* ---------- VRAM init ---------- */
static void init_screen(void) {
    uint16_t i;
    /* LCD off, but select the 0x8000 tile-data / 0x9C00 window-map layout BEFORE loading
       tiles: GBDK's set_bkg_data() picks its VRAM destination from the LCDC bits. */
    LCDC_REG = LCDCF_WIN9C00 | LCDCF_WINON | LCDCF_BG8000 | LCDCF_OBJON | LCDCF_BGON;
    BGP_REG = 0xE4;
    OBP0_REG = 0xE4;
    OBP1_REG = 0xE4;
    SCX_REG = 0; SCY_REG = 0;
    for (i = 0; i < 32 * 32; i++) { _SCRN0[i] = TILE_BLANK; _SCRN1[i] = TILE_BLANK; }
    for (i = 0; i < 20 * 18; i++) win_buf[i] = TILE_BLANK;
    wd_r0 = 255; wd_r1 = 0; wd_cur = 0;
    set_bkg_data(0, BG_TILE_COUNT, bg_tiles);
    set_sprite_data(SPRITE_TILE_BASE, SPRITE_TILE_COUNT, spr_tiles);
    hide16(OAM_PLAYER); hide16(OAM_SLIME0); hide16(OAM_SLIME1); hide16(OAM_CURSOR);
    LCDC_REG = LCDCF_ON | LCDCF_WIN9C00 | LCDCF_WINON | LCDCF_BG8000 | LCDCF_OBJON | LCDCF_BGON;
}

static void start_play_display(void) {
    uint8_t i;
    DISPLAY_OFF;
    force_full = 1; dirty_blk = 0;
    camera_update();
    draw_full_view();
    /* reset window to bottom HUD bar */
    move_win(7, 128);
    SCX_REG = (uint8_t)camX; SCY_REG = (uint8_t)camY;
    hud_last_sel = 255;
    hud_draw();
    /* flush whole window shadow (only rows 0..1 matter, but clear any menu leftovers) */
    for (i = 0; i < 2; i++) {
        uint8_t c; uint8_t *src = &win_buf[(uint16_t)i * 20]; uint8_t *dst = &_SCRN1[(uint16_t)i * 32];
        for (c = 0; c < 20; c++) dst[c] = src[c];
    }
    wd_r0 = 255; wd_r1 = 0;
    /* sprites */
    sprite16(OAM_PLAYER, TILE_PLAYER, 0, 0);
    sprite16(OAM_SLIME0, TILE_SLIME, 0, 0);
    sprite16(OAM_SLIME1, TILE_SLIME, 0, 0);
    sprite16(OAM_CURSOR, TILE_CURSOR, 0, 0);
    SHOW_SPRITES;
    last_pal = 255;
    DISPLAY_ON;
}

static void show_generating(void) {
    uint8_t row[20];
    uint8_t i;
    const char *m = "GENERATING...";
    for (i = 0; i < 20; i++) row[i] = TILE_BLANK;
    for (i = 0; i < 13; i++) row[4 + i] = char_tile(m[i]);
    vsync();
    set_win_tiles(0, 8, 20, 1, row);
    set_win_tiles(0, 9, 20, 1, row); /* not blank: duplicate keeps it visible on row 8 only; harmless */
    vsync();
}

/* ---------- main ---------- */
void main(void) {
    uint8_t cur = 0, pressed = 0, prev = 0;
    uint8_t mine_prog = 0, mine_tx = 0, mine_ty = 0;
    uint16_t frame = 0;
    uint16_t save_timer = 0;

    sfx_init();
    seed = 0x4D42;
    rng_state = 0x9E;
    init_screen();
    title_has_save = has_save();
    title_sel = 0;
    gmode = MODE_TITLE;
    move_win(7, 0);
    title_draw();
    DISPLAY_ON;

    while (1) {
        frame++;
        if (save_pending) {
            ENABLE_RAM;
            SWITCH_RAM(0);
            save_step();
            if (!save_pending) { /* SRAM disabled in save_step */ }
        }
        cur = joypad();
        pressed = (uint8_t)(cur & ~prev);
        prev = cur;

        if (gmode == MODE_TITLE) {
            uint8_t nopt = title_has_save ? 2 : 1;
            if (title_has_save) {
                if (pressed & J_DOWN) { title_sel = 1; sfx_tone(N_A4, 4, 1); title_draw(); }
                if (pressed & J_UP) { title_sel = 0; sfx_tone(N_A4, 4, 1); title_draw(); }
            }
            if (pressed & J_A) {
                if (title_has_save && title_sel == 0) {
                    if (load_game()) {
                        gmode = MODE_PLAY; start_play_display();
                        sfx_tone(N_C5, 6, 1); sfx_tone(N_E5, 6, 1);
                    } else { title_has_save = 0; title_draw(); }
                } else {
                    show_generating();
                    new_game();
                    gmode = MODE_PLAY; start_play_display();
                    save_begin();
                }
            }
        } else if (gmode == MODE_PLAY) {
            uint8_t moving = 0;
            time_of_day++;
            if (frame & 1) {
                /* movement: 1px every other frame (~30px/s) — checked per axis */
                if (cur & J_RIGHT) { face_dir = 3; moving = 1; if (can_stand((int16_t)(px + 1), (int16_t)py)) px++; }
                else if (cur & J_LEFT) { face_dir = 2; moving = 1; if (can_stand((int16_t)(px - 1), (int16_t)py)) px--; }
                if (cur & J_DOWN) { face_dir = 0; moving = 1; if (can_stand((int16_t)px, (int16_t)(py + 1))) py++; }
                else if (cur & J_UP) { face_dir = 1; moving = 1; if (can_stand((int16_t)px, (int16_t)(py - 1))) py--; }
            } else {
                if (cur & J_RIGHT) face_dir = 3;
                else if (cur & J_LEFT) face_dir = 2;
                if (cur & J_DOWN) face_dir = 0;
                else if (cur & J_UP) face_dir = 1;
            }
            camera_update();
            update_target();

            /* mining */
            if (cur & J_A) {
                uint8_t t = tile_in_front();
                uint8_t h = hard_tbl[t];
                if (h == 255) {
                    mine_prog = 0;
                    if (pressed & J_A) sfx_tone(N_B3, 4, 1);
                } else {
                    if (mine_tx != target_tx || mine_ty != target_ty) { mine_tx = target_tx; mine_ty = target_ty; mine_prog = 0; }
                    mine_prog++;
                    if ((mine_prog & 7) == 0) sfx_tone(N_A4, 2, 1);
                    if (mine_prog >= h) { break_block(); mine_prog = 0; }
                }
            } else { mine_prog = 0; }

            /* placing (edge) */
            if (pressed & J_B) { try_place(); }

            /* hotbar cycle */
            if (pressed & J_SELECT) {
                sel_item++; if (sel_item >= N_ITEMS) sel_item = 0;
                sfx_tone(N_G4, 4, 1);
            }

            /* open craft / pause menu */
            if (pressed & J_START) {
                gmode = MODE_MENU; menu_sel = 0;
                save_begin();
                move_win(7, 0);
                HIDE_SPRITES;
                menu_draw();
                sfx_tone(N_C5, 5, 1);
            }

            /* slimes + autosave */
            if ((frame & 1) == 0) {
                slimes_update();
                save_timer++;
                if (save_timer >= 900) { save_timer = 0; save_begin(); }
            }
            (void)moving;
        } else { /* MODE_MENU */
            if (pressed & J_UP) { menu_sel = (uint8_t)(menu_sel == 0 ? 2 : menu_sel - 1); sfx_tone(N_A4, 4, 1); menu_draw(); }
            if (pressed & J_DOWN) { menu_sel = (uint8_t)(menu_sel == 2 ? 0 : menu_sel + 1); sfx_tone(N_A4, 4, 1); menu_draw(); }
            if (pressed & J_A) { do_craft(menu_sel); menu_draw(); }
            if ((pressed & J_B) || (pressed & J_START)) {
                gmode = MODE_PLAY;
                move_win(7, 128);
                SHOW_SPRITES;
                hud_last_sel = 255;
                hud_draw();
                save_begin();
                sfx_tone(N_E4, 5, 1);
            }
        }

        /* ---- vblank: VRAM / register updates ---- */
        vsync();
        if (gmode == MODE_PLAY) {
            uint8_t pal = pal_tbl[(time_of_day >> 11) & 3];
            if (pal != last_pal) { last_pal = pal; BGP_REG = pal; OBP0_REG = pal; }
            SCX_REG = (uint8_t)camX; SCY_REG = (uint8_t)camY;
            view_update();
            if (sel_item != hud_last_sel || inv[sel_item] != hud_last_cnt) hud_draw();
            /* sprites: player always centred in view (minus camera clamp) */
            {
                int16_t sx = (int16_t)px - 8 - camX, sy = (int16_t)py - 8 - camY;
                uint8_t i;
                sprite16(OAM_PLAYER, TILE_PLAYER, (uint8_t)sx, (uint8_t)sy);
                for (i = 0; i < 2; i++) {
                    int16_t mx = (int16_t)slimes[i].x - 8 - camX, my = (int16_t)slimes[i].y - 8 - camY;
                    if (mx < -16 || mx > 160 || my < -16 || my > 144) hide16(i == 0 ? OAM_SLIME0 : OAM_SLIME1);
                    else sprite16(i == 0 ? OAM_SLIME0 : OAM_SLIME1, TILE_SLIME, (uint8_t)mx, (uint8_t)my);
                }
                {
                    int16_t tx = (int16_t)((int16_t)target_tx << 4) - camX, ty = (int16_t)((int16_t)target_ty << 4) - camY;
                    uint8_t blink = (cur & J_A) && ((frame & 4) != 0);
                    if (tx < -16 || tx > 160 || ty < -16 || ty > 144 || blink || target_tx == (px >> 4) && target_ty == (py >> 4)) hide16(OAM_CURSOR);
                    else sprite16(OAM_CURSOR, TILE_CURSOR, (uint8_t)tx, (uint8_t)ty);
                }
            }
        }
        win_flush_vblank();
    }
}
