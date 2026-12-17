#!/usr/bin/env python3
"""Drive rom/mineboy.gb in PyBoy: screenshots + memory checks for the real DMG ROM."""
import re, os, sys, glob
import numpy as np
from pyboy import PyBoy
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROM = os.path.join(ROOT, "rom", "mineboy.gb")
OUT = "/tmp/gbtest/out"
os.makedirs(OUT, exist_ok=True)
RAMFILE = ROM + ".ram"
DMG_PAL = {255: (155, 188, 15), 153: (139, 172, 15), 85: (48, 98, 48), 0: (15, 56, 15)}

def load_map():
    txt = open(os.path.join(ROOT, "rom", "mineboy.map")).read()
    return {k: int(a, 16) for a, k in re.findall(r'([0-9A-F]{8})\s+_(\w+)', txt)}

def shot(pb, name, scale=4):
    img = pb.screen.ndarray[:, :, 0].astype(int)
    out = np.zeros((144, 160, 3), dtype=np.uint8)
    for g, rgb in DMG_PAL.items(): out[img == g] = rgb
    Image.fromarray(out).resize((160 * scale, 144 * scale), Image.NEAREST).save(os.path.join(OUT, name + ".png"))

results = []
def check(name, ok, extra=None):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + ((" :: " + str(extra)) if extra is not None else ""))

def main():
    if os.path.exists(RAMFILE): os.remove(RAMFILE)
    MAP = load_map()
    def A(n):
        for k, v in MAP.items():
            if k == n or k == n[:8]: return v
        raise KeyError(n)
    W_, INV, SEL, PX, PY, FD, GM = A("world"), A("inv"), A("sel_item"), A("px"), A("py"), A("face_dir"), A("gmode")
    MS = A("menu_sel")
    pb = PyBoy(ROM, window="null", sound_emulated=False)
    pb.set_emulation_speed(0)
    mem = pb.memory
    def press(btn, hold=3, wait=8):
        pb.button_press(btn); pb.tick(hold, True); pb.button_release(btn); pb.tick(wait, True)
    def get16(addr): return mem[addr] | (mem[addr + 1] << 8)
    def invs(): return [mem[INV + i] for i in range(8)]
    def wait_mode(target, frames=120):
        for _ in range(frames):
            if mem[GM] == target: return True
            pb.tick(1, True)
        return mem[GM] == target

    pb.tick(180, True)
    shot(pb, "gb_01_title")
    check("boots to title", mem[GM] == 0, mem[GM])

    # start new world
    pb.button_press("a"); pb.tick(2, True); pb.button_release("a")
    ok = wait_mode(1, 120)
    pb.tick(10, True)
    check("A starts NEW WORLD -> play mode", ok, mem[GM])
    px, py = get16(PX), get16(PY)
    print("start pos:", px, py, "face", mem[FD])
    shot(pb, "gb_02_world")
    tiles = [mem[W_ + i] for i in range(4096)]
    kinds = {}
    for t in tiles: kinds[t] = kinds.get(t, 0) + 1
    print("tile histogram:", dict(sorted(kinds.items())))
    check("world generated with variety", len(kinds) >= 5, kinds)

    # walk right
    x0 = get16(PX)
    pb.button_press("right"); pb.tick(40, True); pb.button_release("right"); pb.tick(5, True)
    x1 = get16(PX)
    check("d-pad walks right", x1 > x0 or mem[FD] == 3, (x0, x1))
    # walk down
    pb.button_press("down"); pb.tick(40, True); pb.button_release("down"); pb.tick(5, True)
    shot(pb, "gb_03_walked")
    x, y, d = get16(PX), get16(PY), mem[FD]
    tx, ty = (x >> 4) + [0, 0, -1, 1][d], (y >> 4) + [1, -1, 0, 0][d]

    # place a TREE in front to test chopping
    mem[W_ + ty * 64 + tx] = 6
    pb.tick(3, True)
    pb.button_press("a"); pb.tick(30, True); pb.button_release("a"); pb.tick(6, True)
    t_after = mem[W_ + ty * 64 + tx]
    print("tree chop: tile after", t_after, "inv log", mem[INV + 2])
    check("holding A chops a TREE into GRASS", t_after == 0, t_after)
    check("chopping TREE yields LOG", mem[INV + 2] >= 1, mem[INV + 2])
    shot(pb, "gb_04_chopped")

    # select LOG (slot 2) and place it
    press("select", 2, 6); press("select", 2, 6)
    print("selected:", mem[SEL])
    check("SELECT selects LOG slot", mem[SEL] == 2, mem[SEL])
    mem[W_ + ty * 64 + tx] = 0
    log_before = mem[INV + 2]
    press("b", 2, 6)
    print("after place LOG: tile", mem[W_ + ty * 64 + tx], "inv log", mem[INV + 2], "was", log_before)
    check("B places LOG block", mem[W_ + ty * 64 + tx] == 7 and mem[INV + 2] == log_before - 1, (mem[W_ + ty * 64 + tx], mem[INV + 2]))
    shot(pb, "gb_05_placed")

    # crafting via menu
    for i, v in enumerate([0, 0, 2, 0, 0, 0, 0, 1]): mem[INV + i] = v  # LOG 2, COAL 1
    press("start", 3, 12)
    check("START opens craft menu", mem[GM] == 2, mem[GM])
    shot(pb, "gb_06_menu")
    press("a", 2, 8)  # recipe 0: 1 LOG -> 4 PLANK
    print("after recipe0: log", mem[INV + 2], "plank", mem[INV + 3], "sel", mem[MS])
    check("craft LOG -> 4 PLANK", mem[INV + 2] == 1 and mem[INV + 3] == 4, (mem[INV + 2], mem[INV + 3]))
    press("up", 2, 8)  # wraps to recipe 2: COAL + PLANK -> 4 TORCH
    press("a", 2, 10)
    print("after recipe2: coal", mem[INV + 7], "plank", mem[INV + 3], "torch", mem[INV + 5], "sel", mem[MS])
    check("craft COAL+PLANK -> 4 TORCH", mem[INV + 7] == 0 and mem[INV + 3] == 3 and mem[INV + 5] == 4, (mem[INV + 7], mem[INV + 3], mem[INV + 5]))
    shot(pb, "gb_07_menu_after")
    press("b", 3, 12)
    check("B closes craft menu", mem[GM] == 1, mem[GM])
    shot(pb, "gb_08_after_menu")

    # save & reload with battery SRAM
    press("start", 3, 12); press("b", 3, 14)
    pb.tick(20, True)
    state_pos = (get16(PX), get16(PY))
    state_inv = invs()
    pb.stop(save=True)
    ramfiles = glob.glob(os.path.join(ROOT, "rom", "*.ram"))
    ram = bytes(open(ramfiles[0], "rb").read()) if ramfiles else b""
    print("ram files:", [os.path.basename(f) for f in ramfiles], "header:", list(ram[:16]))
    check("battery SRAM save file written with magic", len(ram) >= 8192 and ram[0] == ord('M') and ram[1] == ord('B'), list(ram[:4]))

    pb2 = PyBoy(ROM, window="null", sound_emulated=False)
    pb2.set_emulation_speed(0)
    m2 = pb2.memory
    pb2.tick(180, True)
    shot(pb2, "gb_09_title_with_save")
    rowtxt = [m2[0x9C00 + 10 * 32 + c] for c in range(20)]
    print("title row10 tiles:", rowtxt)
    check("title offers CONTINUE after save", 59 in rowtxt, rowtxt)  # 'C'
    pb2.button_press("a"); pb2.tick(2, True); pb2.button_release("a")
    ok = False
    for _ in range(120):
        if m2[GM] == 1: ok = True; break
        pb2.tick(1, True)
    pb2.tick(10, True)
    check("CONTINUE loads into play mode", ok, m2[GM])
    pos2 = (m2[PX] | (m2[PX + 1] << 8), m2[PY] | (m2[PY + 1] << 8))
    inv2 = [m2[INV + i] for i in range(8)]
    print("saved pos", state_pos, "loaded pos", pos2, "\nsaved inv", state_inv, "loaded inv", inv2)
    check("loaded position matches save", pos2 == state_pos, (state_pos, pos2))
    check("loaded inventory matches save", inv2 == state_inv, (state_inv, inv2))
    shot(pb2, "gb_10_continued")

    # day/night palette cycle
    pal0 = m2[0xFF47]
    pb2.tick(2500, False)
    pal1 = m2[0xFF47]
    print("BGP day -> later:", hex(pal0), hex(pal1))
    check("day/night palette changes over time", pal0 != pal1, (hex(pal0), hex(pal1)))
    pb2.tick(20, True)
    shot(pb2, "gb_11_dusk_night")
    pb2.stop(save=False)

    failed = [n for n, ok in results if not ok]
    print("\n==== %d/%d ROM checks passed ====" % (len(results) - len(failed), len(results)))
    if failed: print("FAILED:", failed)
    return 0 if not failed else 1

if __name__ == "__main__":
    sys.exit(main())
