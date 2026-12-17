# Build the MINEBOY (GB) DMG ROM with GBDK-2020
# Usage: make -C rom GBDK_HOME=/path/to/gbdk
GBDK_HOME ?= /tmp/gbdk/gbdk
LCC = $(GBDK_HOME)/bin/lcc
LCCFLAGS = -Wa-l -Wl-m -Wl-j -Wl-yt0x03 -Wm-ya1 -Wm-yn"MINEBOY"

all: mineboy.gb

tiles.h worldtbl.h: ../tools/gen_rom_assets.js ../js/gfx.js ../js/assets.js ../js/data.js
	node ../tools/gen_rom_assets.js

mineboy.gb: mineboy_gb.c tiles.h worldtbl.h
	$(LCC) $(LCCFLAGS) -o $@ mineboy_gb.c

clean:
	rm -f *.o *.lst *.map *.ihx *.sym *.cdb *.adb *.asm *.noi *.rst *.gb *.ram *.sav

.PHONY: all clean
