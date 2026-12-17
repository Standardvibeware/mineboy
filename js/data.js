/* MINEBOY — block, item, recipe definitions + renderer lookup tables */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});
  const T = MB.T, TEX_ID = MB.TEX_ID, SPR = MB.SPRITES;

  const B = {
    AIR: 0, BEDROCK: 1, STONE: 2, DIRT: 3, GRASS: 4, SAND: 5, GRAVEL: 6, COBBLE: 7,
    LOG: 8, PLANKS: 9, LEAVES: 10, WATER: 11, LAVA: 12, SNOW: 13, CACTUS: 14,
    COAL_ORE: 15, IRON_ORE: 16, GOLD_ORE: 17, DIAMOND_ORE: 18, TABLE: 19, FURNACE: 20,
    GLASS: 21, TORCH: 22,
  };
  const I = {
    STICK: 100, COAL: 101, RAW_IRON: 102, IRON_INGOT: 103, GOLD: 104, DIAMOND: 105,
    APPLE: 106, RAW_PORK: 107, COOKED_PORK: 108, GOLDEN_APPLE: 109,
    WOOD_PICK: 110, STONE_PICK: 111, IRON_PICK: 112, DIAMOND_PICK: 113,
    WOOD_SWORD: 114, STONE_SWORD: 115, IRON_SWORD: 116, DIAMOND_SWORD: 117,
  };

  // pickaxe tier speeds (blocks per second multiplier)
  const PICK_SPEED = [0, 2.6, 4.2, 6.5, 9.0];
  const TIER_NAME = ['HAND', 'WOOD', 'STONE', 'IRON', 'DIAMOND'];

  // drops: array of [itemId, min, max, chance]
  const BLOCKS = [
    { id: 0, name: 'AIR', solid: false, opaque: false, hard: -1, loss: 0 },
    { id: 1, name: 'BEDROCK', solid: true, opaque: true, hard: -1, tex: { all: 'bedrock' }, item: false },
    { id: 2, name: 'STONE', solid: true, opaque: true, hard: 1.5, tool: 'pick', tier: 1, tex: { all: 'stone' }, drops: [[B.COBBLE, 1, 1, 1]], item: true },
    { id: 3, name: 'DIRT', solid: true, opaque: true, hard: 0.5, tex: { all: 'dirt' }, drops: [[B.DIRT, 1, 1, 1]], item: true },
    { id: 4, name: 'GRASS', solid: true, opaque: true, hard: 0.55, tex: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' }, drops: [[B.DIRT, 1, 1, 1]], item: true },
    { id: 5, name: 'SAND', solid: true, opaque: true, hard: 0.5, tex: { all: 'sand' }, drops: [[B.SAND, 1, 1, 1]], item: true },
    { id: 6, name: 'GRAVEL', solid: true, opaque: true, hard: 0.6, tex: { all: 'gravel' }, drops: [[B.GRAVEL, 1, 1, 1]], item: true },
    { id: 7, name: 'COBBLE', solid: true, opaque: true, hard: 2.0, tool: 'pick', tier: 1, tex: { all: 'cobble' }, drops: [[B.COBBLE, 1, 1, 1]], item: true },
    { id: 8, name: 'LOG', solid: true, opaque: true, hard: 1.1, tex: { top: 'log_top', side: 'log_side', bottom: 'log_top' }, drops: [[B.LOG, 1, 1, 1]], item: true },
    { id: 9, name: 'PLANKS', solid: true, opaque: true, hard: 0.8, tex: { all: 'planks' }, drops: [[B.PLANKS, 1, 1, 1]], item: true },
    { id: 10, name: 'LEAVES', solid: true, opaque: false, loss: 1, hard: 0.3, tex: { all: 'leaves' }, drops: [[B.LEAVES, 1, 1, 0.18], [I.APPLE, 1, 1, 0.12]], item: true },
    { id: 11, name: 'WATER', solid: false, opaque: false, loss: 2, hard: -1, tex: { all: 'water' }, item: false },
    { id: 12, name: 'LAVA', solid: false, opaque: false, loss: 3, emits: 15, hard: -1, tex: { all: 'lava' }, item: false },
    { id: 13, name: 'SNOW', solid: true, opaque: true, hard: 0.35, tex: { all: 'snow' }, drops: [[B.SNOW, 1, 1, 1]], item: true },
    { id: 14, name: 'CACTUS', solid: true, opaque: true, hard: 0.4, tex: { all: 'cactus' }, drops: [[B.CACTUS, 1, 1, 1]], item: true },
    { id: 15, name: 'COAL ORE', solid: true, opaque: true, hard: 2.2, tool: 'pick', tier: 1, tex: { all: 'coal_ore' }, drops: [[I.COAL, 1, 2, 1]], item: false },
    { id: 16, name: 'IRON ORE', solid: true, opaque: true, hard: 2.8, tool: 'pick', tier: 2, tex: { all: 'iron_ore' }, drops: [[I.RAW_IRON, 1, 1, 1]], item: false },
    { id: 17, name: 'GOLD ORE', solid: true, opaque: true, hard: 2.8, tool: 'pick', tier: 3, tex: { all: 'gold_ore' }, drops: [[I.GOLD, 1, 1, 1]], item: false },
    { id: 18, name: 'DIAMOND ORE', solid: true, opaque: true, hard: 3.2, tool: 'pick', tier: 3, tex: { all: 'diamond_ore' }, drops: [[I.DIAMOND, 1, 1, 1]], item: false },
    { id: 19, name: 'CRAFT TABLE', solid: true, opaque: true, hard: 0.9, tex: { top: 'table_top', side: 'table_side', bottom: 'planks' }, drops: [[B.TABLE, 1, 1, 1]], item: true },
    { id: 20, name: 'FURNACE', solid: true, opaque: true, hard: 2.2, tool: 'pick', tier: 1, tex: { top: 'stone', side: 'furnace', bottom: 'stone' }, drops: [[B.FURNACE, 1, 1, 1]], item: true },
    { id: 21, name: 'GLASS', solid: true, opaque: false, loss: 0, hard: 0.3, tex: { all: 'glass' }, drops: [[B.GLASS, 1, 1, 1]], item: true },
    { id: 22, name: 'TORCH', solid: false, opaque: false, loss: 0, emits: 14, hard: 0.05, tex: null, drops: [[B.TORCH, 1, 1, 1]], item: true, nonCube: true },
  ];

  const NB = 32;
  const IS_SOLID = new Uint8Array(NB);
  const LIGHT_OPAQUE = new Uint8Array(NB);
  const LIGHT_LOSS = new Uint8Array(NB);
  const EMIT = new Uint8Array(NB);
  const FACE_TEX = new Int16Array(NB * 6).fill(-1);
  const IS_NONCUBE = new Uint8Array(NB);

  const TEX_TOP = new Uint8Array(NB), TEX_SIDE = new Uint8Array(NB), TEX_BOT = new Uint8Array(NB);

  function tid(name) { const id = TEX_ID[name]; if (id === undefined) throw new Error('no tex ' + name); return id; }

  for (const b of BLOCKS) {
    const id = b.id;
    IS_SOLID[id] = b.solid ? 1 : 0;
    LIGHT_OPAQUE[id] = (b.id !== 0 && b.opaque) ? 1 : 0;
    LIGHT_LOSS[id] = b.loss || 0;
    EMIT[id] = b.emits || 0;
    IS_NONCUBE[id] = b.nonCube ? 1 : 0;
    if (b.tex) {
      const top = b.tex.all || b.tex.top, side = b.tex.all || b.tex.side, bot = b.tex.all || b.tex.bottom || side;
      const tt = tid(top), ts = tid(side), tb = tid(bot);
      TEX_TOP[id] = tt; TEX_SIDE[id] = ts; TEX_BOT[id] = tb;
      // face order: 0 +X, 1 -X, 2 +Y, 3 -Y, 4 +Z, 5 -Z
      FACE_TEX[id * 6 + 0] = ts; FACE_TEX[id * 6 + 1] = ts;
      FACE_TEX[id * 6 + 2] = tt; FACE_TEX[id * 6 + 3] = tb;
      FACE_TEX[id * 6 + 4] = ts; FACE_TEX[id * 6 + 5] = ts;
    }
  }

  // mobile torch local texture offsets for billboard sprite (16x16 levels + 4 transparent)
  MB.TORCH_SPR = SPR.torch;

  // ---------- items ----------
  const ITEMS = {};
  const ICONS = {};

  for (const b of BLOCKS) {
    if (b.item === true) {
      ITEMS[b.id] = {
        id: b.id, name: b.name, kind: 'block', place: b.id, maxStack: 99,
      };
      if (b.id === B.TORCH) ICONS[b.id] = SPR.torch.data;
      else {
        const topName = b.tex.all || b.tex.top, sideName = b.tex.all || b.tex.side;
        ICONS[b.id] = MB.isoIcon(T[topName], T[sideName]);
      }
    }
  }

  function defItem(id, name, kind, iconName, extra) {
    ITEMS[id] = Object.assign({ id, name, kind, maxStack: kind === 'tool' ? 1 : 99 }, extra || {});
    if (iconName) ICONS[id] = iconName.width ? iconName : MB.ITEM_ICONS[iconName];
  }
  defItem(I.STICK, 'STICK', 'mat', 'stick');
  defItem(I.COAL, 'COAL', 'mat', 'coal');
  defItem(I.RAW_IRON, 'RAW IRON', 'mat', 'raw_iron');
  defItem(I.IRON_INGOT, 'IRON INGOT', 'mat', 'iron_ingot');
  defItem(I.GOLD, 'GOLD', 'mat', 'gold');
  defItem(I.DIAMOND, 'DIAMOND', 'mat', 'diamond');
  defItem(I.APPLE, 'APPLE', 'food', 'apple', { heal: 4 });
  defItem(I.RAW_PORK, 'RAW PORK', 'food', 'raw_pork', { heal: 2 });
  defItem(I.COOKED_PORK, 'COOKED PORK', 'food', 'cooked_pork', { heal: 8 });
  defItem(I.GOLDEN_APPLE, 'GOLD APPLE', 'food', 'golden_apple', { heal: 20 });

  function defTool(id, name, kind, tier, icon, extra) {
    ITEMS[id] = Object.assign({ id, name, kind: 'tool', tool: kind, tier, maxStack: 1 }, extra || {});
    ICONS[id] = icon;
  }
  defTool(I.WOOD_PICK, 'WOOD PICK', 'pick', 1, MB.makeToolIcon('pick', 'wood'), { speed: PICK_SPEED[1], damage: 2 });
  defTool(I.STONE_PICK, 'STONE PICK', 'pick', 2, MB.makeToolIcon('pick', 'stone'), { speed: PICK_SPEED[2], damage: 2 });
  defTool(I.IRON_PICK, 'IRON PICK', 'pick', 3, MB.makeToolIcon('pick', 'iron'), { speed: PICK_SPEED[3], damage: 3 });
  defTool(I.DIAMOND_PICK, 'DIAMOND PICK', 'pick', 4, MB.makeToolIcon('pick', 'diamond'), { speed: PICK_SPEED[4], damage: 3 });
  defTool(I.WOOD_SWORD, 'WOOD SWORD', 'sword', 1, MB.makeToolIcon('sword', 'wood'), { damage: 3 });
  defTool(I.STONE_SWORD, 'STONE SWORD', 'sword', 2, MB.makeToolIcon('sword', 'stone'), { damage: 4 });
  defTool(I.IRON_SWORD, 'IRON SWORD', 'sword', 3, MB.makeToolIcon('sword', 'iron'), { damage: 5 });
  defTool(I.DIAMOND_SWORD, 'DIAMOND SWORD', 'sword', 4, MB.makeToolIcon('sword', 'diamond'), { damage: 6 });

  // ---------- recipes ----------
  const RECIPES = [
    { out: B.PLANKS, n: 4, need: [[B.LOG, 1]], station: null },
    { out: I.STICK, n: 4, need: [[B.PLANKS, 2]], station: null },
    { out: B.TABLE, n: 1, need: [[B.PLANKS, 4]], station: null },
    { out: B.TORCH, n: 4, need: [[I.COAL, 1], [I.STICK, 1]], station: null },
    { out: I.WOOD_PICK, n: 1, need: [[B.PLANKS, 3], [I.STICK, 2]], station: 'table' },
    { out: I.STONE_PICK, n: 1, need: [[B.COBBLE, 3], [I.STICK, 2]], station: 'table' },
    { out: I.IRON_PICK, n: 1, need: [[I.IRON_INGOT, 3], [I.STICK, 2]], station: 'table' },
    { out: I.DIAMOND_PICK, n: 1, need: [[I.DIAMOND, 3], [I.STICK, 2]], station: 'table' },
    { out: I.WOOD_SWORD, n: 1, need: [[B.PLANKS, 2], [I.STICK, 1]], station: 'table' },
    { out: I.STONE_SWORD, n: 1, need: [[B.COBBLE, 2], [I.STICK, 1]], station: 'table' },
    { out: I.IRON_SWORD, n: 1, need: [[I.IRON_INGOT, 2], [I.STICK, 1]], station: 'table' },
    { out: I.DIAMOND_SWORD, n: 1, need: [[I.DIAMOND, 2], [I.STICK, 1]], station: 'table' },
    { out: B.FURNACE, n: 1, need: [[B.COBBLE, 8]], station: 'table' },
    { out: I.GOLDEN_APPLE, n: 1, need: [[I.GOLD, 8], [I.APPLE, 1]], station: 'table' },
  ];
  const SMELTS = [
    { in: I.RAW_IRON, out: I.IRON_INGOT, coal: 1 },
    { in: I.RAW_PORK, out: I.COOKED_PORK, coal: 1 },
    { in: B.SAND, out: B.GLASS, coal: 1 },
    { in: B.COBBLE, out: B.STONE, coal: 1 },
  ];
  const ITEM_ORDER = Object.keys(ITEMS).map(Number).sort((a, b) => a - b);

  MB.B = B; MB.I = I;
  MB.BLOCKS = BLOCKS;
  MB.ITEMS = ITEMS;
  MB.ICONS = ICONS;
  MB.ITEM_ORDER = ITEM_ORDER;
  MB.IS_SOLID = IS_SOLID;
  MB.LIGHT_OPAQUE = LIGHT_OPAQUE;
  MB.LIGHT_LOSS = LIGHT_LOSS;
  MB.EMIT = EMIT;
  MB.FACE_TEX = FACE_TEX;
  MB.IS_NONCUBE = IS_NONCUBE;
  MB.TEX_TOP = TEX_TOP; MB.TEX_SIDE = TEX_SIDE; MB.TEX_BOT = TEX_BOT;
  MB.RECIPES = RECIPES;
  MB.SMELTS = SMELTS;
  MB.PICK_SPEED = PICK_SPEED;
  MB.TIER_NAME = TIER_NAME;
})();
