// Block registry: every voxel type in the world, with its properties,
// per-face textures, hardness, drops and tool requirements.

export const B = {
  AIR: 0,
  STONE: 1,
  GRASS: 2,
  DIRT: 3,
  COBBLESTONE: 4,
  PLANKS: 5,
  SAND: 6,
  SANDSTONE: 7,
  GRAVEL: 8,
  LOG_OAK: 9,
  LOG_PINE: 10,
  LEAVES_OAK: 11,
  LEAVES_PINE: 12,
  WATER: 13,
  LAVA: 14,
  BEDROCK: 15,
  COAL_ORE: 16,
  IRON_ORE: 17,
  GOLD_ORE: 18,
  DIAMOND_ORE: 19,
  GLOWSTONE: 20,
  GLASS: 21,
  SNOW_GRASS: 22,
  SNOW_BLOCK: 23,
  ICE: 24,
  CACTUS: 25,
  TALL_GRASS: 26,
  FLOWER_RED: 27,
  FLOWER_YELLOW: 28,
  TORCH: 29,
  CRAFTING_TABLE: 30,
  FURNACE: 31,
  FURNACE_LIT: 32,
  CHEST: 33,
  FARMLAND: 34,
  WHEAT_0: 35,
  WHEAT_1: 36,
  WHEAT_2: 37,
  WHEAT_3: 38,
  SAPLING_OAK: 39,
  SAPLING_PINE: 40,
  STONE_BRICKS: 41,
  WOOL: 42,
  IRON_BLOCK: 43,
  GOLD_BLOCK: 44,
  DIAMOND_BLOCK: 45,
  TNT: 46,
  BED: 47,
} as const;

export type BlockId = number;

/** Render shape of a block inside the mesher. */
export type BlockShape = "cube" | "cross" | "water" | "torch";

export interface BlockDef {
  id: number;
  name: string;
  shape: BlockShape;
  /** Blocks movement */
  solid: boolean;
  /** Fully hides neighboring faces (dirt, stone...). Leaves/glass/water are not. */
  opaque: boolean;
  /** Rendered in the translucent pass (water). */
  translucent?: boolean;
  /** Rendered with alpha cutout (leaves, cross shapes, glass). */
  cutout?: boolean;
  /** Light emitted 0..15 */
  light?: number;
  /** Seconds to mine by hand. 0 = instant. */
  hardness: number;
  /** Which tool class speeds this up ("pickaxe" | "axe" | "shovel" | "sword" | "hoe" | "shears" | null) */
  tool?: "pickaxe" | "axe" | "shovel" | "sword" | "hoe" | null;
  /** Tool tier required to get drops: 0 hand ok, 1 wood, 2 stone, 3 iron, 4 gold(treats as 2), 5 diamond */
  minTier?: number;
  /** Item id dropped (defaults to itself). null = nothing. */
  drop?: number | null;
  dropCount?: number | [number, number];
  /** Tile names per face: [+x, -x, +y(top), -y(bottom), +z, -z] or single name for all. */
  tiles: string | [string, string, string, string, string, string];
  /** Tint applied to faces (grass, leaves, water). */
  tint?: [number, number, number];
  /** Can be replaced by placing another block (water, tall grass). */
  replaceable?: boolean;
  /** No collision box */
  nonCollidable?: boolean;
  /** Slows movement when inside (water). */
  fluid?: boolean;
  /** Damages entities inside. */
  burn?: boolean;
  /** Right-click interaction. */
  interact?: "crafting" | "furnace" | "chest" | "bed" | "tnt";
  /** Like glass: neighboring same-type faces are culled. */
  cullSame?: boolean;
  /** Survives without support (falls like sand? gravity blocks). */
  gravity?: boolean;
}

function def(
  partial: { id: number } & Partial<BlockDef> & {
      name: string;
      tiles: BlockDef["tiles"];
      hardness: number;
    },
): BlockDef {
  const d: BlockDef = {
    shape: "cube",
    solid: true,
    opaque: true,
    tool: null,
    ...partial,
  };
  return d;
}

export const BLOCKS: Record<number, BlockDef> = {};

function reg(d: BlockDef): void {
  BLOCKS[d.id] = d;
}

reg(
  def({
    id: B.AIR,
    name: "Air",
    shape: "cube",
    solid: false,
    opaque: false,
    hardness: 0,
    tiles: "",
    replaceable: true,
    nonCollidable: true,
  }),
);

reg(
  def({
    id: B.STONE,
    name: "Stone",
    hardness: 1.5,
    tool: "pickaxe",
    minTier: 1,
    drop: B.COBBLESTONE,
    tiles: "stone",
  }),
);
reg(
  def({
    id: B.GRASS,
    name: "Grass Block",
    hardness: 0.6,
    tool: "shovel",
    drop: B.DIRT,
    tiles: ["grass_side", "grass_side", "grass_top", "dirt", "grass_side", "grass_side"],
    tint: [0.55, 0.85, 0.35],
  }),
);
reg(def({ id: B.DIRT, name: "Dirt", hardness: 0.5, tool: "shovel", tiles: "dirt" }));
reg(
  def({
    id: B.COBBLESTONE,
    name: "Cobblestone",
    hardness: 2,
    tool: "pickaxe",
    minTier: 1,
    tiles: "cobblestone",
  }),
);
reg(def({ id: B.PLANKS, name: "Oak Planks", hardness: 1.5, tool: "axe", tiles: "planks" }));
reg(def({ id: B.SAND, name: "Sand", hardness: 0.5, tool: "shovel", gravity: true, tiles: "sand" }));
reg(
  def({
    id: B.SANDSTONE,
    name: "Sandstone",
    hardness: 1.2,
    tool: "pickaxe",
    minTier: 1,
    tiles: [
      "sandstone_side",
      "sandstone_side",
      "sandstone_top",
      "sandstone_top",
      "sandstone_side",
      "sandstone_side",
    ],
  }),
);
reg(
  def({
    id: B.GRAVEL,
    name: "Gravel",
    hardness: 0.6,
    tool: "shovel",
    gravity: true,
    tiles: "gravel",
  }),
);
reg(
  def({
    id: B.LOG_OAK,
    name: "Oak Log",
    hardness: 1.8,
    tool: "axe",
    tiles: ["log_oak", "log_oak", "log_oak_top", "log_oak_top", "log_oak", "log_oak"],
  }),
);
reg(
  def({
    id: B.LOG_PINE,
    name: "Pine Log",
    hardness: 1.8,
    tool: "axe",
    tiles: ["log_pine", "log_pine", "log_pine_top", "log_pine_top", "log_pine", "log_pine"],
  }),
);
reg(
  def({
    id: B.LEAVES_OAK,
    name: "Oak Leaves",
    hardness: 0.25,
    tool: "sword",
    opaque: false,
    cutout: true,
    drop: null,
    tiles: "leaves_oak",
    tint: [0.42, 0.75, 0.3],
  }),
);
reg(
  def({
    id: B.LEAVES_PINE,
    name: "Pine Leaves",
    hardness: 0.25,
    tool: "sword",
    opaque: false,
    cutout: true,
    drop: null,
    tiles: "leaves_pine",
    tint: [0.35, 0.62, 0.38],
  }),
);
reg(
  def({
    id: B.WATER,
    name: "Water",
    shape: "water",
    solid: false,
    opaque: false,
    translucent: true,
    hardness: 0,
    nonCollidable: true,
    fluid: true,
    replaceable: true,
    cullSame: true,
    drop: null,
    tiles: "water",
    tint: [0.3, 0.5, 0.95],
  }),
);
reg(
  def({
    id: B.LAVA,
    name: "Lava",
    shape: "water",
    solid: false,
    opaque: false,
    hardness: 0,
    nonCollidable: true,
    fluid: true,
    replaceable: true,
    cullSame: true,
    light: 15,
    burn: true,
    drop: null,
    tiles: "lava",
    tint: [1, 0.62, 0.3],
  }),
);
reg(def({ id: B.BEDROCK, name: "Bedrock", hardness: Infinity, drop: null, tiles: "bedrock" }));
reg(
  def({
    id: B.COAL_ORE,
    name: "Coal Ore",
    hardness: 3,
    tool: "pickaxe",
    minTier: 1,
    drop: null,
    tiles: "coal_ore",
  }),
);
reg(
  def({
    id: B.IRON_ORE,
    name: "Iron Ore",
    hardness: 3,
    tool: "pickaxe",
    minTier: 2,
    tiles: "iron_ore",
  }),
);
reg(
  def({
    id: B.GOLD_ORE,
    name: "Gold Ore",
    hardness: 3,
    tool: "pickaxe",
    minTier: 3,
    tiles: "gold_ore",
  }),
);
reg(
  def({
    id: B.DIAMOND_ORE,
    name: "Diamond Ore",
    hardness: 3,
    tool: "pickaxe",
    minTier: 3,
    tiles: "diamond_ore",
  }),
);
reg(def({ id: B.GLOWSTONE, name: "Glowstone", hardness: 0.4, light: 15, tiles: "glowstone" }));
reg(
  def({
    id: B.GLASS,
    name: "Glass",
    hardness: 0.4,
    opaque: false,
    cutout: true,
    cullSame: true,
    drop: null,
    tiles: "glass",
  }),
);
reg(
  def({
    id: B.SNOW_GRASS,
    name: "Snowy Grass",
    hardness: 0.6,
    tool: "shovel",
    drop: B.DIRT,
    tiles: ["snow_side", "snow_side", "snow", "dirt", "snow_side", "snow_side"],
  }),
);
reg(def({ id: B.SNOW_BLOCK, name: "Snow Block", hardness: 0.3, tool: "shovel", tiles: "snow" }));
reg(
  def({
    id: B.ICE,
    name: "Ice",
    hardness: 0.6,
    opaque: false,
    translucent: true,
    cullSame: true,
    tool: "pickaxe",
    drop: null,
    tiles: "ice",
    tint: [0.7, 0.85, 1.0],
  }),
);
reg(
  def({
    id: B.CACTUS,
    name: "Cactus",
    hardness: 0.5,
    opaque: false,
    cutout: true,
    burn: true,
    tiles: ["cactus_side", "cactus_side", "cactus_top", "cactus_top", "cactus_side", "cactus_side"],
  }),
);
reg(
  def({
    id: B.TALL_GRASS,
    name: "Tall Grass",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    nonCollidable: true,
    replaceable: true,
    drop: null,
    tiles: "tall_grass",
    tint: [0.5, 0.8, 0.35],
  }),
);
reg(
  def({
    id: B.FLOWER_RED,
    name: "Poppy",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    nonCollidable: true,
    replaceable: true,
    tiles: "flower_red",
  }),
);
reg(
  def({
    id: B.FLOWER_YELLOW,
    name: "Dandelion",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    nonCollidable: true,
    replaceable: true,
    tiles: "flower_yellow",
  }),
);
reg(
  def({
    id: B.TORCH,
    name: "Torch",
    shape: "torch",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    light: 14,
    nonCollidable: true,
    tiles: "torch",
  }),
);
reg(
  def({
    id: B.CRAFTING_TABLE,
    name: "Crafting Table",
    hardness: 2,
    tool: "axe",
    interact: "crafting",
    tiles: [
      "crafting_side",
      "crafting_side",
      "crafting_top",
      "planks",
      "crafting_front",
      "crafting_side",
    ],
  }),
);
reg(
  def({
    id: B.FURNACE,
    name: "Furnace",
    hardness: 3,
    tool: "pickaxe",
    minTier: 1,
    interact: "furnace",
    tiles: [
      "furnace_side",
      "furnace_side",
      "furnace_top",
      "furnace_top",
      "furnace_front",
      "furnace_side",
    ],
  }),
);
reg(
  def({
    id: B.FURNACE_LIT,
    name: "Furnace",
    hardness: 3,
    tool: "pickaxe",
    minTier: 1,
    light: 13,
    interact: "furnace",
    drop: B.FURNACE,
    tiles: [
      "furnace_side",
      "furnace_side",
      "furnace_top",
      "furnace_top",
      "furnace_front_lit",
      "furnace_side",
    ],
  }),
);
reg(
  def({
    id: B.CHEST,
    name: "Chest",
    hardness: 2,
    tool: "axe",
    interact: "chest",
    tiles: ["chest_side", "chest_side", "chest_top", "chest_top", "chest_front", "chest_side"],
  }),
);
reg(
  def({
    id: B.FARMLAND,
    name: "Farmland",
    hardness: 0.6,
    tool: "shovel",
    drop: B.DIRT,
    tiles: ["dirt", "dirt", "farmland_wet", "dirt", "dirt", "dirt"],
  }),
);
reg(
  def({
    id: B.WHEAT_0,
    name: "Wheat Crop",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    drop: null,
    nonCollidable: true,
    tiles: "wheat_0",
    tint: [0.85, 0.75, 0.35],
  }),
);
reg(
  def({
    id: B.WHEAT_1,
    name: "Wheat Crop",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    drop: null,
    nonCollidable: true,
    tiles: "wheat_1",
    tint: [0.85, 0.75, 0.35],
  }),
);
reg(
  def({
    id: B.WHEAT_2,
    name: "Wheat Crop",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    drop: null,
    nonCollidable: true,
    tiles: "wheat_2",
    tint: [0.85, 0.75, 0.35],
  }),
);
reg(
  def({
    id: B.WHEAT_3,
    name: "Wheat Crop",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    nonCollidable: true,
    tiles: "wheat_3",
    tint: [0.95, 0.8, 0.3],
  }),
);
reg(
  def({
    id: B.SAPLING_OAK,
    name: "Oak Sapling",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    nonCollidable: true,
    tiles: "sapling_oak",
    tint: [0.42, 0.75, 0.3],
  }),
);
reg(
  def({
    id: B.SAPLING_PINE,
    name: "Pine Sapling",
    shape: "cross",
    solid: false,
    opaque: false,
    cutout: true,
    hardness: 0.05,
    nonCollidable: true,
    tiles: "sapling_pine",
    tint: [0.35, 0.62, 0.38],
  }),
);
reg(
  def({
    id: B.STONE_BRICKS,
    name: "Stone Bricks",
    hardness: 2,
    tool: "pickaxe",
    minTier: 1,
    tiles: "stone_bricks",
  }),
);
reg(def({ id: B.WOOL, name: "Wool", hardness: 0.8, tool: "sword", tiles: "wool" }));
reg(
  def({
    id: B.IRON_BLOCK,
    name: "Block of Iron",
    hardness: 5,
    tool: "pickaxe",
    minTier: 2,
    tiles: "iron_block",
  }),
);
reg(
  def({
    id: B.GOLD_BLOCK,
    name: "Block of Gold",
    hardness: 3,
    tool: "pickaxe",
    minTier: 3,
    tiles: "gold_block",
  }),
);
reg(
  def({
    id: B.DIAMOND_BLOCK,
    name: "Block of Diamond",
    hardness: 5,
    tool: "pickaxe",
    minTier: 3,
    tiles: "diamond_block",
  }),
);
reg(
  def({
    id: B.TNT,
    name: "TNT",
    hardness: 0.2,
    interact: "tnt",
    tiles: ["tnt_side", "tnt_side", "tnt_top", "tnt_bottom", "tnt_side", "tnt_side"],
  }),
);
reg(
  def({
    id: B.BED,
    name: "Bed",
    hardness: 0.3,
    interact: "bed",
    tiles: ["bed_side", "bed_side", "bed_top", "planks", "bed_side", "bed_side"],
  }),
);

export function blockDef(id: number): BlockDef | undefined {
  return BLOCKS[id];
}

export function isSolid(id: number): boolean {
  const d = BLOCKS[id];
  return d ? d.solid : false;
}

export function isOpaque(id: number): boolean {
  const d = BLOCKS[id];
  return d ? d.opaque : false;
}

export function isReplaceable(id: number): boolean {
  const d = BLOCKS[id];
  return d ? !!d.replaceable : false;
}

export function lightOf(id: number): number {
  const d = BLOCKS[id];
  return d && d.light ? d.light : 0;
}

export function isAir(id: number): boolean {
  return id === B.AIR;
}
