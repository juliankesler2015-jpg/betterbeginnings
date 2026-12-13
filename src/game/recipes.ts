// Crafting recipes: shaped (pattern in 3x3 or 2x2) and shapeless.

import { B } from "./blocks";
import { I } from "./items";

export interface Recipe {
  /** Resulting item id */
  out: number;
  count: number;
  /** For shaped: rows of item ids, 0 = empty. Patterns are matched at any offset. */
  pattern?: number[][];
  /** For shapeless: exact multiset of ids. */
  ingredients?: number[];
  /** true when the recipe requires a 3x3 grid. */
  needsTable?: boolean;
  group?: string;
}

const W = B.PLANKS;
const P = B.LOG_OAK;
const LP = B.LOG_PINE;
const S = I.STICK;
const C = B.COBBLESTONE;

export const RECIPES: Recipe[] = [
  // --- basics ---
  { out: W, count: 4, ingredients: [P], group: "wood" },
  { out: W, count: 4, ingredients: [LP], group: "wood" },
  { out: S, count: 4, pattern: [[W], [W]], group: "wood" },
  {
    out: B.CRAFTING_TABLE,
    count: 1,
    pattern: [
      [W, W],
      [W, W],
    ],
    group: "wood",
  },
  {
    out: B.CHEST,
    count: 1,
    pattern: [
      [W, W, W],
      [W, 0, W],
      [W, W, W],
    ],
    needsTable: true,
    group: "wood",
  },
  { out: B.TORCH, count: 4, pattern: [[I.COAL], [S]], group: "light" },
  { out: B.TORCH, count: 4, pattern: [[I.CHARCOAL], [S]], group: "light" },
  {
    out: B.FURNACE,
    count: 1,
    pattern: [
      [C, C, C],
      [C, 0, C],
      [C, C, C],
    ],
    needsTable: true,
  },
  {
    out: B.GLOWSTONE,
    count: 1,
    pattern: [
      [B.TORCH, B.TORCH],
      [B.TORCH, B.TORCH],
    ],
    needsTable: true,
    group: "light",
  },

  // --- building ---
  {
    out: B.SANDSTONE,
    count: 1,
    pattern: [
      [B.SAND, B.SAND],
      [B.SAND, B.SAND],
    ],
    group: "build",
  },
  {
    out: B.STONE_BRICKS,
    count: 4,
    pattern: [
      [B.STONE, B.STONE],
      [B.STONE, B.STONE],
    ],
    needsTable: true,
    group: "build",
  },
  {
    out: B.STONE,
    count: 1,
    pattern: [
      [C, C],
      [C, C],
    ],
    needsTable: true,
    group: "build",
  },
  {
    out: B.WOOL,
    count: 1,
    pattern: [
      [I.STRING, I.STRING],
      [I.STRING, I.STRING],
    ],
    group: "build",
  },
  {
    out: B.IRON_BLOCK,
    count: 1,
    pattern: [
      [I.IRON_INGOT, I.IRON_INGOT, I.IRON_INGOT],
      [I.IRON_INGOT, I.IRON_INGOT, I.IRON_INGOT],
      [I.IRON_INGOT, I.IRON_INGOT, I.IRON_INGOT],
    ],
    needsTable: true,
    group: "build",
  },
  {
    out: B.GOLD_BLOCK,
    count: 1,
    pattern: [
      [I.GOLD_INGOT, I.GOLD_INGOT, I.GOLD_INGOT],
      [I.GOLD_INGOT, I.GOLD_INGOT, I.GOLD_INGOT],
      [I.GOLD_INGOT, I.GOLD_INGOT, I.GOLD_INGOT],
    ],
    needsTable: true,
    group: "build",
  },
  {
    out: B.DIAMOND_BLOCK,
    count: 1,
    pattern: [
      [I.DIAMOND, I.DIAMOND, I.DIAMOND],
      [I.DIAMOND, I.DIAMOND, I.DIAMOND],
      [I.DIAMOND, I.DIAMOND, I.DIAMOND],
    ],
    needsTable: true,
    group: "build",
  },
  {
    out: B.BED,
    count: 1,
    pattern: [
      [B.WOOL, B.WOOL, B.WOOL],
      [W, W, W],
    ],
    needsTable: true,
    group: "build",
  },
  {
    out: B.TNT,
    count: 1,
    pattern: [
      [I.GUNPOWDER, B.SAND, I.GUNPOWDER],
      [B.SAND, I.GUNPOWDER, B.SAND],
      [I.GUNPOWDER, B.SAND, I.GUNPOWDER],
    ],
    needsTable: true,
  },

  // reverse: storage blocks back to items
  { out: I.IRON_INGOT, count: 9, ingredients: [B.IRON_BLOCK], needsTable: true },
  { out: I.GOLD_INGOT, count: 9, ingredients: [B.GOLD_BLOCK], needsTable: true },
  { out: I.DIAMOND, count: 9, ingredients: [B.DIAMOND_BLOCK], needsTable: true },

  // --- farming / food ---
  {
    out: I.BREAD,
    count: 1,
    pattern: [[I.WHEAT, I.WHEAT, I.WHEAT]],
    needsTable: true,
    group: "food",
  },

  // --- combat ---
  {
    out: I.BOW,
    count: 1,
    pattern: [
      [0, S, I.STRING],
      [S, 0, I.STRING],
      [0, S, I.STRING],
    ],
    needsTable: true,
    group: "combat",
  },
  {
    out: I.ARROW,
    count: 4,
    pattern: [[I.FLINT], [S], [I.FEATHER]],
    needsTable: true,
    group: "combat",
  },
];

/** Tool + armor pattern generator. */
const TIER_ITEMS: number[][] = [
  [I.WOOD_PICKAXE, I.WOOD_AXE, I.WOOD_SHOVEL, I.WOOD_SWORD, I.WOOD_HOE],
  [I.STONE_PICKAXE, I.STONE_AXE, I.STONE_SHOVEL, I.STONE_SWORD, I.STONE_HOE],
  [I.IRON_PICKAXE, I.IRON_AXE, I.IRON_SHOVEL, I.IRON_SWORD, I.IRON_HOE],
  [I.GOLD_PICKAXE, I.GOLD_AXE, I.GOLD_SHOVEL, I.GOLD_SWORD, I.GOLD_HOE],
  [I.DIAMOND_PICKAXE, I.DIAMOND_AXE, I.DIAMOND_SHOVEL, I.DIAMOND_SWORD, I.DIAMOND_HOE],
];
const TIER_HEAD = [W, C, I.IRON_INGOT, I.GOLD_INGOT, I.DIAMOND];
const TIER_NAME = ["wood", "stone", "iron", "gold", "diamond"];

for (let t = 0; t < 5; t++) {
  const h = TIER_HEAD[t]!;
  const tools = TIER_ITEMS[t]!;
  RECIPES.push(
    {
      out: tools[0]!,
      count: 1,
      pattern: [
        [h, h, h],
        [0, S, 0],
        [0, S, 0],
      ],
      needsTable: true,
      group: "tools-" + TIER_NAME[t],
    },
    {
      out: tools[1]!,
      count: 1,
      pattern: [
        [h, h],
        [h, S],
        [0, S],
      ],
      needsTable: true,
      group: "tools-" + TIER_NAME[t],
    },
    {
      out: tools[2]!,
      count: 1,
      pattern: [[h], [S], [S]],
      needsTable: true,
      group: "tools-" + TIER_NAME[t],
    },
    {
      out: tools[3]!,
      count: 1,
      pattern: [[h], [h], [S]],
      needsTable: true,
      group: "tools-" + TIER_NAME[t],
    },
    {
      out: tools[4]!,
      count: 1,
      pattern: [
        [h, h],
        [0, S],
        [0, S],
      ],
      needsTable: true,
      group: "tools-" + TIER_NAME[t],
    },
  );
}

const ARMOR_MATS = [
  {
    pieces: [I.LEATHER_HELMET, I.LEATHER_CHEST, I.LEATHER_LEGS, I.LEATHER_BOOTS],
    mat: I.LEATHER,
    group: "armor-leather",
  },
  {
    pieces: [I.IRON_HELMET, I.IRON_CHEST, I.IRON_LEGS, I.IRON_BOOTS],
    mat: I.IRON_INGOT,
    group: "armor-iron",
  },
  {
    pieces: [I.GOLD_HELMET, I.GOLD_CHEST, I.GOLD_LEGS, I.GOLD_BOOTS],
    mat: I.GOLD_INGOT,
    group: "armor-gold",
  },
  {
    pieces: [I.DIAMOND_HELMET, I.DIAMOND_CHEST, I.DIAMOND_LEGS, I.DIAMOND_BOOTS],
    mat: I.DIAMOND,
    group: "armor-diamond",
  },
];
for (const a of ARMOR_MATS) {
  const m = a.mat;
  RECIPES.push(
    {
      out: a.pieces[0]!,
      count: 1,
      pattern: [
        [m, m, m],
        [m, 0, m],
      ],
      needsTable: true,
      group: a.group,
    },
    {
      out: a.pieces[1]!,
      count: 1,
      pattern: [
        [m, 0, m],
        [m, m, m],
        [m, m, m],
      ],
      needsTable: true,
      group: a.group,
    },
    {
      out: a.pieces[2]!,
      count: 1,
      pattern: [
        [m, m, m],
        [m, 0, m],
        [m, 0, m],
      ],
      needsTable: true,
      group: a.group,
    },
    {
      out: a.pieces[3]!,
      count: 1,
      pattern: [
        [m, 0, m],
        [m, 0, m],
      ],
      group: a.group,
    },
  );
}

/** Furnace smelting: input item id -> output item id */
export const SMELTING: Record<number, number> = {
  [B.IRON_ORE]: I.IRON_INGOT,
  [B.GOLD_ORE]: I.GOLD_INGOT,
  [B.SAND]: B.GLASS,
  [B.COBBLESTONE]: B.STONE,
  [I.PORKCHOP]: I.PORKCHOP_COOKED,
  [I.BEEF]: I.BEEF_COOKED,
  [I.CHICKEN_RAW]: I.CHICKEN_COOKED,
  [I.MUTTON]: I.MUTTON_COOKED,
  [B.LOG_OAK]: I.CHARCOAL,
  [B.LOG_PINE]: I.CHARCOAL,
};

/** Fuel burn time in seconds */
export const FUEL: Record<number, number> = {
  [I.COAL]: 80,
  [I.CHARCOAL]: 80,
  [B.PLANKS]: 15,
  [B.LOG_OAK]: 15,
  [B.LOG_PINE]: 15,
  [I.STICK]: 5,
  [B.CRAFTING_TABLE]: 15,
  [B.SAPLING_OAK]: 5,
  [B.SAPLING_PINE]: 5,
};

// ---- Matching engine ----

interface Grid {
  /** Flat array [row0..], size 4 (2x2) or 9 (3x3). */
  cells: Array<number | null>;
  size: number;
}

function extractPattern(grid: Grid): { rows: number[][]; nonEmpty: number } {
  const { cells, size } = grid;
  let minR = size;
  let maxR = -1;
  let minC = size;
  let maxC = -1;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (cells[r * size + c]) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }
  const rows: number[][] = [];
  let nonEmpty = 0;
  if (maxR >= 0) {
    for (let r = minR; r <= maxR; r++) {
      const row: number[] = [];
      for (let c = minC; c <= maxC; c++) {
        const v = cells[r * size + c] ?? 0;
        row.push(v);
        if (v) nonEmpty++;
      }
      rows.push(row);
    }
  }
  return { rows, nonEmpty };
}

function patternEquals(a: number[][], b: number[][]): boolean {
  if (a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    const ra = a[r]!;
    const rb = b[r]!;
    if (ra.length !== rb.length) return false;
    for (let c = 0; c < ra.length; c++) {
      if ((ra[c] ?? 0) !== (rb[c] ?? 0)) return false;
    }
  }
  return true;
}

/** Find a recipe matching the grid. Returns it or null. */
export function matchRecipe(grid: Grid): Recipe | null {
  const { rows, nonEmpty } = extractPattern(grid);
  if (nonEmpty === 0) return null;
  const tableOk = grid.size === 3;
  for (const r of RECIPES) {
    if (r.needsTable && !tableOk) continue;
    if (r.pattern) {
      if (patternEquals(rows, r.pattern)) return r;
    } else if (r.ingredients) {
      const need = [...r.ingredients].sort((a, b) => a - b);
      const have: number[] = [];
      for (const cell of grid.cells) if (cell) have.push(cell);
      if (have.length !== need.length) continue;
      have.sort((a, b) => a - b);
      if (have.every((v, i) => v === need[i])) return r;
    }
  }
  return null;
}

/** Count how many of each ingredient id a shaped recipe needs. */
export function recipeIngredientCounts(r: Recipe): Map<number, number> {
  const m = new Map<number, number>();
  if (r.ingredients) {
    for (const id of r.ingredients) m.set(id, (m.get(id) ?? 0) + 1);
  } else if (r.pattern) {
    for (const row of r.pattern) for (const id of row) if (id) m.set(id, (m.get(id) ?? 0) + 1);
  }
  return m;
}
