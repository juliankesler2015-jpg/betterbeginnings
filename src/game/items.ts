// Item registry. Blocks are items too (id < 64). Non-block items live at 64+.

import { B, BLOCKS } from "./blocks";

export const I = {
  STICK: 64,
  COAL: 65,
  CHARCOAL: 66,
  IRON_INGOT: 67,
  GOLD_INGOT: 68,
  DIAMOND: 69,
  FLINT: 70,
  FEATHER: 71,
  LEATHER: 72,
  STRING: 73,
  BONE: 74,
  GUNPOWDER: 75,
  APPLE: 80,
  BREAD: 81,
  WHEAT: 82,
  SEEDS: 83,
  PORKCHOP: 84,
  PORKCHOP_COOKED: 85,
  BEEF: 86,
  BEEF_COOKED: 87,
  CHICKEN_RAW: 88,
  CHICKEN_COOKED: 89,
  ROTTEN_FLESH: 90,
  MUTTON: 91,
  MUTTON_COOKED: 92,
  BOW: 100,
  ARROW: 101,
  // tools: tier*5 + kind  (wood 0, stone 1, iron 2, gold 3, diamond 4)
  WOOD_PICKAXE: 110,
  WOOD_AXE: 111,
  WOOD_SHOVEL: 112,
  WOOD_SWORD: 113,
  WOOD_HOE: 114,
  STONE_PICKAXE: 115,
  STONE_AXE: 116,
  STONE_SHOVEL: 117,
  STONE_SWORD: 118,
  STONE_HOE: 119,
  IRON_PICKAXE: 120,
  IRON_AXE: 121,
  IRON_SHOVEL: 122,
  IRON_SWORD: 123,
  IRON_HOE: 124,
  GOLD_PICKAXE: 125,
  GOLD_AXE: 126,
  GOLD_SHOVEL: 127,
  GOLD_SWORD: 128,
  GOLD_HOE: 129,
  DIAMOND_PICKAXE: 130,
  DIAMOND_AXE: 131,
  DIAMOND_SHOVEL: 132,
  DIAMOND_SWORD: 133,
  DIAMOND_HOE: 134,
  // armor: material*4 + piece (helmet 0, chest 1, legs 2, boots 3)
  LEATHER_HELMET: 140,
  LEATHER_CHEST: 141,
  LEATHER_LEGS: 142,
  LEATHER_BOOTS: 143,
  IRON_HELMET: 144,
  IRON_CHEST: 145,
  IRON_LEGS: 146,
  IRON_BOOTS: 147,
  GOLD_HELMET: 148,
  GOLD_CHEST: 149,
  GOLD_LEGS: 150,
  GOLD_BOOTS: 151,
  DIAMOND_HELMET: 152,
  DIAMOND_CHEST: 153,
  DIAMOND_LEGS: 154,
  DIAMOND_BOOTS: 155,
} as const;

export type ToolClass = "pickaxe" | "axe" | "shovel" | "sword" | "hoe";
export type ArmorPiece = "helmet" | "chest" | "legs" | "boots";

export interface ItemDef {
  id: number;
  name: string;
  stack: number;
  /** Tile name from the block atlas when the icon is a block face / sprite. */
  tile?: string;
  /** Hand-drawn icon identifier for procedural pixel art. */
  icon?: string;
  /** It's a placeable block. */
  block?: number;
  tool?: ToolClass;
  /** Mining tier: 0 hand, 1 wood, 2 stone, 3 iron, 4 gold (fast but weak), 5 diamond */
  tier?: number;
  /** Attack damage. */
  damage?: number;
  /** Durability (tools/weapons/armor). */
  durability?: number;
  /** Food: hunger restored, saturation added. */
  food?: { hunger: number; sat: number };
  armor?: ArmorPiece;
  /** Damage reduction % per piece. */
  armorPoints?: number;
  /** Shoots arrows. */
  bow?: boolean;
}

export const ITEMS: Record<number, ItemDef> = {};

function item(d: ItemDef): void {
  ITEMS[d.id] = d;
}

/** Register every placeable block as an item, deriving its icon from tiles. */
for (const key of Object.keys(BLOCKS)) {
  const id = Number(key);
  if (id === B.AIR || id === B.WATER || id === B.LAVA || id === B.BEDROCK || id === B.FURNACE_LIT)
    continue;
  const b = BLOCKS[id]!;
  let tile: string;
  if (Array.isArray(b.tiles))
    tile = b.tiles[2]!; // top face reads best
  else tile = b.tiles;
  const itemDef: ItemDef = { id, name: b.name, stack: 64, block: id };
  if (tile !== "") itemDef.tile = tile;
  item(itemDef);
}
// Fix a few blocks where the side face is a better icon
ITEMS[B.GRASS]!.tile = "grass_side";
ITEMS[B.LOG_OAK]!.tile = "log_oak";
ITEMS[B.LOG_PINE]!.tile = "log_pine";
ITEMS[B.FURNACE]!.tile = "furnace_front";
ITEMS[B.CHEST]!.tile = "chest_front";
ITEMS[B.CRAFTING_TABLE]!.tile = "crafting_front";
ITEMS[B.TNT]!.tile = "tnt_side";
ITEMS[B.BED]!.tile = "bed_top";
ITEMS[B.FARMLAND]!.tile = "farmland_wet";
ITEMS[B.SNOW_GRASS]!.tile = "snow";
ITEMS[B.WHEAT_0]!.tile = "wheat_0";
ITEMS[B.WHEAT_1]!.tile = "wheat_1";
ITEMS[B.WHEAT_2]!.tile = "wheat_2";
ITEMS[B.WHEAT_3]!.tile = "wheat_3";
ITEMS[B.CACTUS]!.tile = "cactus_side";

item({ id: I.STICK, name: "Stick", stack: 64, icon: "stick" });
item({ id: I.COAL, name: "Coal", stack: 64, icon: "coal" });
item({ id: I.CHARCOAL, name: "Charcoal", stack: 64, icon: "charcoal" });
item({ id: I.IRON_INGOT, name: "Iron Ingot", stack: 64, icon: "ingot_iron" });
item({ id: I.GOLD_INGOT, name: "Gold Ingot", stack: 64, icon: "ingot_gold" });
item({ id: I.DIAMOND, name: "Diamond", stack: 64, icon: "diamond" });
item({ id: I.FLINT, name: "Flint", stack: 64, icon: "flint" });
item({ id: I.FEATHER, name: "Feather", stack: 64, icon: "feather" });
item({ id: I.LEATHER, name: "Leather", stack: 64, icon: "leather" });
item({ id: I.STRING, name: "String", stack: 64, icon: "string" });
item({ id: I.BONE, name: "Bone", stack: 64, icon: "bone" });
item({ id: I.GUNPOWDER, name: "Gunpowder", stack: 64, icon: "gunpowder" });

item({ id: I.APPLE, name: "Apple", stack: 64, icon: "apple", food: { hunger: 4, sat: 2.4 } });
item({ id: I.BREAD, name: "Bread", stack: 64, icon: "bread", food: { hunger: 5, sat: 6 } });
item({ id: I.WHEAT, name: "Wheat", stack: 64, icon: "wheat_item" });
item({ id: I.SEEDS, name: "Seeds", stack: 64, icon: "seeds" });
item({
  id: I.PORKCHOP,
  name: "Raw Porkchop",
  stack: 64,
  icon: "porkchop",
  food: { hunger: 3, sat: 1.8 },
});
item({
  id: I.PORKCHOP_COOKED,
  name: "Cooked Porkchop",
  stack: 64,
  icon: "porkchop_cooked",
  food: { hunger: 8, sat: 12.8 },
});
item({ id: I.BEEF, name: "Raw Beef", stack: 64, icon: "beef", food: { hunger: 3, sat: 1.8 } });
item({
  id: I.BEEF_COOKED,
  name: "Steak",
  stack: 64,
  icon: "beef_cooked",
  food: { hunger: 8, sat: 12.8 },
});
item({
  id: I.CHICKEN_RAW,
  name: "Raw Chicken",
  stack: 64,
  icon: "chicken_raw",
  food: { hunger: 2, sat: 1.2 },
});
item({
  id: I.CHICKEN_COOKED,
  name: "Cooked Chicken",
  stack: 64,
  icon: "chicken_cooked",
  food: { hunger: 6, sat: 7.2 },
});
item({
  id: I.ROTTEN_FLESH,
  name: "Rotten Flesh",
  stack: 64,
  icon: "rotten_flesh",
  food: { hunger: 4, sat: 0.8 },
});
item({
  id: I.MUTTON,
  name: "Raw Mutton",
  stack: 64,
  icon: "mutton",
  food: { hunger: 2, sat: 1.2 },
});
item({
  id: I.MUTTON_COOKED,
  name: "Cooked Mutton",
  stack: 64,
  icon: "mutton_cooked",
  food: { hunger: 6, sat: 9.6 },
});

item({ id: I.BOW, name: "Bow", stack: 1, icon: "bow", bow: true, durability: 385, damage: 1 });
item({ id: I.ARROW, name: "Arrow", stack: 64, icon: "arrow" });

const TIER_NAMES = ["Wooden", "Stone", "Iron", "Golden", "Diamond"];
const TIER_COLORS = ["#8a5a2b", "#9a9a9a", "#dcdcdc", "#f6cf46", "#54d6cf"];
const TOOL_KINDS: Array<{ kind: ToolClass; suffix: string; dur: number; dmg: number }> = [
  { kind: "pickaxe", suffix: "Pickaxe", dur: 60, dmg: 2 },
  { kind: "axe", suffix: "Axe", dur: 60, dmg: 3 },
  { kind: "shovel", suffix: "Shovel", dur: 60, dmg: 1.5 },
  { kind: "sword", suffix: "Sword", dur: 60, dmg: 4 },
  { kind: "hoe", suffix: "Hoe", dur: 60, dmg: 1 },
];
const TIER_SPEED = [2, 4, 6, 12, 8];
const TIER_DURABILITY = [60, 132, 251, 33, 1562];
const TIER_DAMAGE_BONUS = [0, 1, 2, 1, 3]; // added to sword base

for (let t = 0; t < 5; t++) {
  for (const k of TOOL_KINDS) {
    const id = 110 + t * 5 + TOOL_KINDS.indexOf(k);
    const toolDef: ItemDef = {
      id,
      name: TIER_NAMES[t]! + " " + k.suffix,
      stack: 1,
      icon: "tool_" + k.kind + "_" + TIER_COLORS[t]!.slice(1),
      tool: k.kind,
      tier: t === 3 ? 1 : t + 1, // gold mines like wood tier but fast
      durability: TIER_DURABILITY[t]!,
      damage: k.kind === "sword" ? 4 + TIER_DAMAGE_BONUS[t]! : k.dmg + t * 0.5,
    };
    item(toolDef);
  }
}

const ARMOR_MATS = [
  { name: "Leather", pts: [1, 3, 2, 1], dur: 55 },
  { name: "Iron", pts: [2, 6, 5, 2], dur: 165 },
  { name: "Golden", pts: [2, 5, 3, 1], dur: 77 },
  { name: "Diamond", pts: [3, 8, 6, 3], dur: 363 },
];
const PIECES: ArmorPiece[] = ["helmet", "chest", "legs", "boots"];
const PIECE_NAMES = ["Helmet", "Chestplate", "Leggings", "Boots"];
for (let m = 0; m < 4; m++) {
  const mat = ARMOR_MATS[m]!;
  for (let p = 0; p < 4; p++) {
    const id = 140 + m * 4 + p;
    item({
      id,
      name: mat.name + " " + PIECE_NAMES[p]!,
      stack: 1,
      icon: "armor_" + PIECES[p]! + "_" + mat.name.toLowerCase(),
      armor: PIECES[p]!,
      armorPoints: mat.pts[p]!,
      durability: mat.dur,
    });
  }
}

export function itemDef(id: number): ItemDef | undefined {
  return ITEMS[id];
}

export function itemName(id: number): string {
  return ITEMS[id]?.name ?? "Unknown";
}

export function maxStack(id: number): number {
  return ITEMS[id]?.stack ?? 64;
}

export function isBlockItem(id: number): boolean {
  return ITEMS[id]?.block !== undefined;
}

export function blockOfItem(id: number): number | undefined {
  return ITEMS[id]?.block;
}

/** Tool mining speed multiplier when used on a block wanting `toolClass`. */
export function toolSpeed(item: ItemDef | undefined, toolClass: string | null | undefined): number {
  if (!item || !item.tool || !toolClass) return 1;
  if (item.tool !== toolClass) return 1;
  return TIER_SPEED[item.tier ? item.tier - 1 : 0] ?? 1;
}

/** Effective tier for mining requirements. */
export function toolTier(item: ItemDef | undefined): number {
  if (!item || !item.tool) return 0;
  return item.tier ?? 0;
}
