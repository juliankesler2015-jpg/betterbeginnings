// Procedural texture generation. All game art (block tiles, item icons,
// cracks, entity skins) is drawn in code into canvases — no external assets.

import * as THREE from "three";
import { B, BLOCKS } from "./blocks";
import { I, ITEMS } from "./items";
import { mulberry32 } from "./rng";

export const TILE = 16;
export const ATLAS_COLS = 16;
export const ATLAS_ROWS = 16;

type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; ctx: Ctx } {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return { c, ctx };
}

function px(ctx: Ctx, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

function fillTile(
  ctx: Ctx,
  ox: number,
  oy: number,
  colors: string[],
  seed: number,
  weights?: number[],
): void {
  const rng = mulberry32(seed);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let col: string;
      if (weights) {
        let r = rng();
        let idx = 0;
        for (let i = 0; i < weights.length; i++) {
          r -= weights[i]!;
          if (r <= 0) {
            idx = i;
            break;
          }
          idx = i;
        }
        col = colors[idx]!;
      } else {
        col = colors[Math.floor(rng() * colors.length) % colors.length]!;
      }
      px(ctx, ox + x, oy + y, col);
    }
  }
}

function shade(hex: string, f: number): string {
  const r = Math.round(parseInt(hex.slice(1, 3), 16) * f);
  const g = Math.round(parseInt(hex.slice(3, 5), 16) * f);
  const b = Math.round(parseInt(hex.slice(5, 7), 16) * f);
  const c = (v: number) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0");
  return "#" + c(r) + c(g) + c(b);
}

// ---- Tile painters ------------------------------------------------------

interface Painter {
  (ctx: Ctx, ox: number, oy: number): void;
}

function noisy(base: string, variants: number[], seed: number, weights?: number[]): Painter {
  return (ctx, ox, oy) => {
    fillTile(
      ctx,
      ox,
      oy,
      variants.map((v) => shade(base, v)),
      seed,
      weights,
    );
  };
}

const grassTopColors = ["#5ea23c", "#57983a", "#65aa41", "#518f36", "#6cb247"];
const dirtColors = ["#79553a", "#6f4d34", "#825e40", "#674630", "#7d5840"];
const stoneColors = ["#7d7d7d", "#767676", "#858585", "#6e6e6e", "#888888"];
const sandColors = ["#dbd3a0", "#d2c993", "#e2dcaa", "#c9c08a", "#d8cf9c"];
const snowColors = ["#f4f8fa", "#eef3f6", "#fbfdff", "#e6ecef"];
const waterColors = ["#3b6fd4", "#3568cc", "#4076dd", "#3262c4"];
const lavaColors = ["#d84315", "#e64a19", "#ff7043", "#c62828", "#ffb300"];
const leaves = (base: string) => [
  base,
  shade(base, 0.82),
  shade(base, 1.12),
  shade(base, 0.9),
  shade(base, 1.2),
];

const painters: Record<string, Painter> = {
  stone: noisy("#828282", [1, 0.94, 1.05, 0.88], 101, [0.5, 0.2, 0.2, 0.1]),
  dirt: noisy("#7a563c", [1, 0.9, 1.1, 0.82], 102, [0.4, 0.25, 0.2, 0.15]),
  grass_top: (ctx, ox, oy) => fillTile(ctx, ox, oy, grassTopColors, 103),
  grass_side: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, dirtColors, 104);
    const rng = mulberry32(1104);
    for (let x = 0; x < TILE; x++) {
      const h = 2 + Math.floor(rng() * 3);
      for (let y = 0; y < h; y++)
        px(
          ctx,
          ox + x,
          oy + y,
          grassTopColors[Math.floor(rng() * grassTopColors.length) % grassTopColors.length]!,
        );
    }
  },
  cobblestone: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, stoneColors, 105);
    const rng = mulberry32(1105);
    // mortar lines
    for (let i = 0; i < 9; i++) {
      const bx = Math.floor(rng() * 13);
      const by = Math.floor(rng() * 13);
      const w = 2 + Math.floor(rng() * 3);
      const h = 2 + Math.floor(rng() * 3);
      ctx.fillStyle = shade("#6a6a6a", 0.8);
      ctx.fillRect(ox + bx, oy + by, w, h);
      ctx.fillStyle = shade("#8a8a8a", 1.1);
      ctx.fillRect(ox + bx, oy + by, w - 1, 1);
    }
  },
  planks: (ctx, ox, oy) => {
    fillTile(
      ctx,
      ox,
      oy,
      ["#a97f4f", "#9e7647", "#b28555", "#966f43"],
      106,
      [0.4, 0.25, 0.25, 0.1],
    );
    ctx.fillStyle = "#6e4f2c";
    for (const y of [3, 7, 11, 15]) ctx.fillRect(ox, oy + y, TILE, 1);
    ctx.fillStyle = "#7a5a35";
    ctx.fillRect(ox + 4, oy, 1, 4);
    ctx.fillRect(ox + 12, oy + 4, 1, 4);
    ctx.fillRect(ox + 8, oy + 8, 1, 4);
    ctx.fillRect(ox + 3, oy + 12, 1, 4);
  },
  sand: noisy("#d5cc9b", [1, 0.95, 1.06, 0.9], 107, [0.45, 0.25, 0.2, 0.1]),
  sandstone_top: noisy("#d5cc9b", [1, 0.97, 1.03], 108),
  sandstone_side: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#d2c896", "#c9bf8c", "#dcd3a3"], 109);
    ctx.fillStyle = "#b3a877";
    ctx.fillRect(ox, oy + 4, TILE, 1);
    ctx.fillRect(ox, oy + 10, TILE, 1);
    ctx.fillRect(ox, oy + 15, TILE, 1);
  },
  gravel: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#8a8078", "#7c736c", "#948a82", "#6e665f"], 110);
    const rng = mulberry32(1110);
    for (let i = 0; i < 14; i++) {
      px(
        ctx,
        ox + Math.floor(rng() * TILE),
        oy + Math.floor(rng() * TILE),
        rng() > 0.5 ? "#a59c94" : "#5c554f",
      );
    }
  },
  log_oak: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#6b5232", "#5f482b", "#775c39"], 111, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#54401f";
    for (const x of [2, 6, 9, 13]) ctx.fillRect(ox + x, oy, 1, TILE);
    ctx.fillStyle = "#826640";
    for (const x of [3, 10, 14]) ctx.fillRect(ox + x, oy, 1, TILE);
  },
  log_oak_top: (ctx, ox, oy) => {
    noisy("#6b5232", [1, 0.9, 1.1], 112)(ctx, ox, oy);
    ctx.strokeStyle = "#8a6d44";
    ctx.lineWidth = 1;
    for (let r = 2; r <= 7; r += 2) {
      ctx.beginPath();
      ctx.arc(ox + 8, oy + 8, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    px(ctx, ox + 8, oy + 8, "#54401f");
  },
  log_pine: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#4a3826", "#402f1f", "#54402c"], 113, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#362718";
    for (const x of [1, 5, 8, 12]) ctx.fillRect(ox + x, oy, 1, TILE);
    ctx.fillStyle = "#5e4a33";
    for (const x of [3, 10]) ctx.fillRect(ox + x, oy, 1, TILE);
  },
  log_pine_top: (ctx, ox, oy) => {
    noisy("#4a3826", [1, 0.9, 1.1], 114)(ctx, ox, oy);
    ctx.strokeStyle = "#5e4a33";
    for (let r = 2; r <= 7; r += 2) {
      ctx.beginPath();
      ctx.arc(ox + 8, oy + 8, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  },
  leaves_oak: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, leaves("#4e8a2e"), 115, [0.35, 0.2, 0.15, 0.2, 0.1]);
    // transparent holes
    const rng = mulberry32(1115);
    for (let i = 0; i < 20; i++) {
      ctx.clearRect(ox + Math.floor(rng() * TILE), oy + Math.floor(rng() * TILE), 1, 1);
    }
  },
  leaves_pine: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, leaves("#3d6b35"), 116, [0.35, 0.2, 0.15, 0.2, 0.1]);
    const rng = mulberry32(1116);
    for (let i = 0; i < 24; i++) {
      ctx.clearRect(ox + Math.floor(rng() * TILE), oy + Math.floor(rng() * TILE), 1, 1);
    }
  },
  water: (ctx, ox, oy) => fillTile(ctx, ox, oy, waterColors, 117, [0.4, 0.3, 0.2, 0.1]),
  lava: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, lavaColors, 118, [0.3, 0.25, 0.15, 0.2, 0.1]);
    const rng = mulberry32(1118);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = "#ffe082";
      ctx.fillRect(ox + Math.floor(rng() * 14), oy + Math.floor(rng() * 14), 2, 1);
    }
  },
  bedrock: noisy("#3a3a3a", [1, 0.7, 1.3, 0.85], 119, [0.3, 0.3, 0.15, 0.25]),
  coal_ore: oreTile("#828282", stoneColors, "#2b2b2b", 120),
  iron_ore: oreTile("#828282", stoneColors, "#d8af93", 121),
  gold_ore: oreTile("#828282", stoneColors, "#fcee4b", 122),
  diamond_ore: oreTile("#828282", stoneColors, "#5decda", 123),
  glowstone: (ctx, ox, oy) => {
    fillTile(
      ctx,
      ox,
      oy,
      ["#f9d959", "#f5cf3a", "#fce88f", "#e8b93a"],
      124,
      [0.3, 0.3, 0.25, 0.15],
    );
    ctx.fillStyle = "#a8762a";
    const rng = mulberry32(1124);
    for (let i = 0; i < 6; i++)
      ctx.fillRect(ox + Math.floor(rng() * TILE), oy + Math.floor(rng() * TILE), 1, 1);
  },
  glass: (ctx, ox, oy) => {
    ctx.clearRect(ox, oy, TILE, TILE);
    ctx.fillStyle = "rgba(200,228,255,0.28)";
    ctx.fillRect(ox, oy, TILE, TILE);
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.fillRect(ox, oy, TILE, 1);
    ctx.fillRect(ox, oy, 1, TILE);
    ctx.fillRect(ox + TILE - 1, oy, 1, TILE);
    ctx.fillRect(ox, oy + TILE - 1, TILE, 1);
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.fillRect(ox + 2, oy + 2, 5, 1);
    ctx.fillRect(ox + 2, oy + 3, 1, 3);
    ctx.fillRect(ox + 10, oy + 9, 4, 1);
    ctx.fillRect(ox + 13, oy + 10, 1, 3);
  },
  snow: noisy("#f2f6f8", [1, 0.97, 1.03], 125, [0.5, 0.3, 0.2]),
  snow_side: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, dirtColors, 126);
    const rng = mulberry32(1126);
    for (let x = 0; x < TILE; x++) {
      const h = 3 + Math.floor(rng() * 3);
      for (let y = 0; y < h; y++)
        px(ctx, ox + x, oy + y, ["#f2f6f8", "#eef2f5", "#fafcfe"][Math.floor(rng() * 3) % 3]!);
    }
  },
  ice: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#9ecdf5", "#a9d5f8", "#8fc2ef"], 127, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.fillRect(ox + 2, oy + 3, 4, 1);
    ctx.fillRect(ox + 3, oy + 4, 1, 3);
    ctx.fillRect(ox + 10, oy + 10, 5, 1);
  },
  cactus_top: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#5d8a3c", "#547f36", "#669342"], 128);
    ctx.fillStyle = "#4a7230";
    ctx.strokeStyle = "#4a7230";
    ctx.strokeRect(ox + 0.5, oy + 0.5, TILE - 1, TILE - 1);
  },
  cactus_side: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#4f7f33", "#47722d", "#588a3a"], 129);
    ctx.fillStyle = "#2f5c1e";
    ctx.fillRect(ox, oy, 1, TILE);
    ctx.fillRect(ox + TILE - 1, oy, 1, TILE);
    ctx.fillStyle = "#78b04c";
    ctx.fillRect(ox + 2, oy, 1, TILE);
    const rng = mulberry32(1129);
    for (let i = 0; i < 5; i++) {
      px(ctx, ox + 5 + Math.floor(rng() * 8), oy + Math.floor(rng() * TILE), "#d9e8b0");
    }
  },
  tall_grass: (ctx, ox, oy) => {
    ctx.clearRect(ox, oy, TILE, TILE);
    const rng = mulberry32(1130);
    const cols = ["#5a9a3c", "#6aa848", "#4f8a34", "#74b352"];
    for (let i = 0; i < 8; i++) {
      const x = 1 + Math.floor(rng() * 14);
      const h = 6 + Math.floor(rng() * 8);
      const col = cols[Math.floor(rng() * cols.length) % cols.length]!;
      for (let y = 0; y < h; y++)
        px(ctx, ox + x + (y > h - 4 ? (rng() > 0.6 ? 1 : 0) : 0), oy + TILE - 1 - y, col);
    }
  },
  flower_red: flowerTile({
    petal: "#d9444c",
    petalHighlight: "#ffab9b",
    petalShade: "#922a3b",
    center: "#f5d35f",
    centerHighlight: "#fff1a5",
    centerShade: "#a7662c",
    stem: "#4e8c39",
    stemShade: "#316b2e",
    leaf: "#5c9b40",
    leafHighlight: "#a4ce69",
    leafShade: "#376d33",
    seed: 1131,
  }),
  flower_yellow: flowerTile({
    petal: "#f0c642",
    petalHighlight: "#fff09a",
    petalShade: "#c57c32",
    center: "#98582c",
    centerHighlight: "#e69540",
    centerShade: "#603e29",
    stem: "#4e8c39",
    stemShade: "#316b2e",
    leaf: "#5c9b40",
    leafHighlight: "#a4ce69",
    leafShade: "#376d33",
    seed: 1132,
  }),
  torch: (ctx, ox, oy) => {
    ctx.clearRect(ox, oy, TILE, TILE);
    ctx.fillStyle = "#8a6d44";
    ctx.fillRect(ox + 7, oy + 6, 2, 10);
    ctx.fillStyle = "#6e5636";
    ctx.fillRect(ox + 7, oy + 6, 1, 10);
    ctx.fillStyle = "#ffd75e";
    ctx.fillRect(ox + 7, oy + 4, 2, 2);
    ctx.fillStyle = "#fff3b0";
    ctx.fillRect(ox + 7, oy + 3, 2, 1);
    ctx.fillStyle = "#ff9e2c";
    ctx.fillRect(ox + 6, oy + 5, 1, 1);
    ctx.fillRect(ox + 9, oy + 5, 1, 1);
  },
  crafting_top: (ctx, ox, oy) => {
    painters["planks"]!(ctx, ox, oy);
    ctx.fillStyle = "#5e4426";
    ctx.fillRect(ox + 1, oy + 1, 14, 1);
    ctx.fillRect(ox + 1, oy + 14, 14, 1);
    ctx.fillRect(ox + 1, oy + 1, 1, 14);
    ctx.fillRect(ox + 14, oy + 1, 1, 14);
    ctx.fillRect(ox + 7, oy + 1, 1, 14);
    ctx.fillRect(ox + 1, oy + 7, 14, 1);
    ctx.fillStyle = "#8a6d44";
    ctx.fillRect(ox + 3, oy + 3, 3, 3);
    ctx.fillStyle = "#4a3418";
    ctx.fillRect(ox + 10, oy + 10, 3, 3);
  },
  crafting_side: (ctx, ox, oy) => {
    painters["planks"]!(ctx, ox, oy);
    ctx.fillStyle = "#5e4426";
    ctx.fillRect(ox, oy, TILE, 3);
    ctx.fillStyle = "#a97f4f";
    ctx.fillRect(ox + 2, oy + 4, 5, 6);
    ctx.fillStyle = "#c8a468";
    ctx.fillRect(ox + 9, oy + 5, 5, 4);
  },
  crafting_front: (ctx, ox, oy) => {
    painters["crafting_side"]!(ctx, ox, oy);
    ctx.fillStyle = "#3a2c14";
    ctx.fillRect(ox + 3, oy + 11, 10, 2);
    ctx.fillStyle = "#d8d8d8";
    ctx.fillRect(ox + 4, oy + 6, 2, 2);
    ctx.fillRect(ox + 7, oy + 8, 2, 2);
    ctx.fillRect(ox + 10, oy + 5, 2, 2);
  },
  furnace_side: noisy("#7a7a7a", [1, 0.9, 1.08], 133, [0.4, 0.3, 0.3]),
  furnace_top: (ctx, ox, oy) => {
    noisy("#7a7a7a", [1, 0.9, 1.08], 134)(ctx, ox, oy);
    ctx.fillStyle = "#5c5c5c";
    ctx.fillRect(ox + 3, oy + 3, 10, 10);
    ctx.fillStyle = "#6a6a6a";
    ctx.fillRect(ox + 4, oy + 4, 8, 8);
  },
  furnace_front: (ctx, ox, oy) => {
    painters["furnace_side"]!(ctx, ox, oy);
    ctx.fillStyle = "#4c4c4c";
    ctx.fillRect(ox + 2, oy + 6, 12, 8);
    ctx.fillStyle = "#2e2e2e";
    ctx.fillRect(ox + 3, oy + 7, 10, 6);
    ctx.fillStyle = "#3a3a3a";
    ctx.fillRect(ox + 4, oy + 3, 8, 2);
  },
  furnace_front_lit: (ctx, ox, oy) => {
    painters["furnace_front"]!(ctx, ox, oy);
    ctx.fillStyle = "#ff9800";
    ctx.fillRect(ox + 4, oy + 9, 8, 3);
    ctx.fillStyle = "#ffc107";
    ctx.fillRect(ox + 5, oy + 10, 6, 2);
    ctx.fillStyle = "#fff59d";
    ctx.fillRect(ox + 6, oy + 11, 4, 1);
    ctx.fillStyle = "#ff5722";
    ctx.fillRect(ox + 5, oy + 8, 6, 1);
  },
  chest_side: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#8a5f33", "#7d562e", "#956a3c"], 135, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#5e3f1e";
    ctx.fillRect(ox, oy + 4, TILE, 1);
    ctx.fillRect(ox, oy + 15, TILE, 1);
    ctx.fillStyle = "#a8794a";
    ctx.fillRect(ox, oy, TILE, 1);
  },
  chest_front: (ctx, ox, oy) => {
    painters["chest_side"]!(ctx, ox, oy);
    ctx.fillStyle = "#444444";
    ctx.fillRect(ox + 6, oy + 5, 4, 5);
    ctx.fillStyle = "#6a6a6a";
    ctx.fillRect(ox + 7, oy + 6, 2, 2);
  },
  chest_top: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#956a3c", "#8a5f33", "#a07544"], 136, [0.4, 0.3, 0.3]);
    ctx.strokeStyle = "#5e3f1e";
    ctx.strokeRect(ox + 0.5, oy + 0.5, TILE - 1, TILE - 1);
  },
  farmland_dry: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, dirtColors, 137);
    ctx.fillStyle = "#4e3421";
    for (const x of [2, 6, 10, 14]) ctx.fillRect(ox + x, oy, 1, TILE);
  },
  farmland_wet: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#4e3421", "#5d4028", "#43301e"], 138, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#2e2013";
    for (const x of [2, 6, 10, 14]) ctx.fillRect(ox + x, oy, 1, TILE);
  },
  wheat_0: wheatTile(0, 1139),
  wheat_1: wheatTile(1, 1140),
  wheat_2: wheatTile(2, 1141),
  wheat_3: wheatTile(3, 1142),
  sapling_oak: saplingTile("#4e8a2e", 1143),
  sapling_pine: saplingTile("#3d6b35", 1144),
  stone_bricks: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#8a8a8a", "#828282", "#909090"], 145, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#5f5f5f";
    ctx.fillRect(ox, oy + 7, TILE, 1);
    ctx.fillRect(ox, oy + 15, TILE, 1);
    ctx.fillRect(ox + 7, oy, 1, 8);
    ctx.fillRect(ox + 3, oy + 8, 1, 8);
    ctx.fillRect(ox + 11, oy + 8, 1, 8);
    ctx.fillStyle = "#a0a0a0";
    ctx.fillRect(ox, oy, TILE, 1);
    ctx.fillRect(ox, oy + 8, TILE, 1);
  },
  wool: noisy("#e8e8e8", [1, 0.94, 1.05, 0.9], 146, [0.4, 0.3, 0.2, 0.1]),
  iron_block: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#d9d9d9", "#d0d0d0", "#e2e2e2"], 147, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#a8a8a8";
    ctx.fillRect(ox, oy, TILE, 1);
    ctx.fillRect(ox, oy, 1, TILE);
    ctx.fillStyle = "#f0f0f0";
    ctx.fillRect(ox + 1, oy + 1, 5, 1);
  },
  gold_block: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#f6cf3a", "#f0c52e", "#fbda55"], 148, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#c99e1c";
    ctx.fillRect(ox, oy, TILE, 1);
    ctx.fillRect(ox, oy, 1, TILE);
    ctx.fillStyle = "#fff0a8";
    ctx.fillRect(ox + 1, oy + 1, 5, 1);
  },
  diamond_block: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#5ce0d8", "#54d6cf", "#6fe9e0"], 149, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#3aa8a2";
    ctx.fillRect(ox, oy, TILE, 1);
    ctx.fillRect(ox, oy, 1, TILE);
    ctx.fillStyle = "#b5fff8";
    ctx.fillRect(ox + 2, oy + 2, 4, 1);
    ctx.fillRect(ox + 2, oy + 3, 1, 3);
  },
  tnt_side: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#c62828", "#b71c1c", "#d32f2f"], 150, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(ox, oy + 4, TILE, 1);
    ctx.fillRect(ox, oy + 11, TILE, 1);
    // TNT letters (3x5 pixel font each)
    drawTNT(ctx, ox + 1, oy + 6);
  },
  tnt_top: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#c62828", "#b71c1c"], 151, [0.5, 0.5]);
    ctx.fillStyle = "#8a6d44";
    ctx.fillRect(ox + 6, oy + 6, 4, 4);
    ctx.fillStyle = "#5e4626";
    ctx.fillRect(ox + 7, oy + 7, 2, 2);
  },
  tnt_bottom: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#8a8a8a", "#7a7a7a"], 152, [0.5, 0.5]);
    ctx.fillStyle = "#5c5c5c";
    ctx.fillRect(ox + 6, oy + 6, 4, 4);
  },
  bed_top: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#b71c1c", "#a81a1a", "#c62828"], 153, [0.4, 0.3, 0.3]);
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(ox, oy, TILE, 6);
    ctx.fillStyle = "#dcdcdc";
    ctx.fillRect(ox, oy + 5, TILE, 1);
    ctx.fillStyle = "#8a8a8a";
    ctx.fillRect(ox + 2, oy + 2, 1, 1);
  },
  bed_side: (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, ["#a97f4f", "#9e7647"], 154, [0.5, 0.5]);
    ctx.fillStyle = "#b71c1c";
    ctx.fillRect(ox, oy, TILE, 6);
    ctx.fillStyle = "#5e3f1e";
    ctx.fillRect(ox, oy + 13, TILE, 3);
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(ox + 2, oy, 3, 5);
  },
};

function oreTile(base: string, variants: string[], ore: string, seed: number): Painter {
  return (ctx, ox, oy) => {
    fillTile(ctx, ox, oy, variants, seed, [0.5, 0.2, 0.2, 0.1]);
    const rng = mulberry32(seed * 7);
    const spots = 4 + Math.floor(rng() * 3);
    for (let i = 0; i < spots; i++) {
      const sx = 1 + Math.floor(rng() * 12);
      const sy = 1 + Math.floor(rng() * 12);
      ctx.fillStyle = ore;
      ctx.fillRect(ox + sx, oy + sy, 2, 2);
      ctx.fillStyle = shade(ore, 0.75);
      ctx.fillRect(ox + sx + 1, oy + sy + 1, 1, 1);
      if (rng() > 0.5) {
        ctx.fillStyle = shade(ore, 1.15);
        ctx.fillRect(ox + sx - 1 + Math.floor(rng() * 2), oy + sy, 1, 1);
      }
    }
  };
}

interface FlowerPalette {
  petal: string;
  petalHighlight: string;
  petalShade: string;
  center: string;
  centerHighlight: string;
  centerShade: string;
  stem: string;
  stemShade: string;
  leaf: string;
  leafHighlight: string;
  leafShade: string;
  seed: number;
}

function flowerTile(palette: FlowerPalette): Painter {
  return (ctx, ox, oy) => {
    ctx.clearRect(ox, oy, TILE, TILE);
    const rng = mulberry32(palette.seed);
    const cx = 7 + Math.floor(rng() * 2);
    const cy = 5;

    // A narrow, shaded stalk with two little leaves makes the plant read at a glance.
    ctx.fillStyle = palette.stemShade;
    ctx.fillRect(ox + cx, oy + 8, 2, 8);
    ctx.fillStyle = palette.stem;
    ctx.fillRect(ox + cx, oy + 8, 1, 7);

    ctx.fillStyle = palette.leafShade;
    ctx.fillRect(ox + cx - 4, oy + 11, 4, 2);
    ctx.fillRect(ox + cx - 3, oy + 10, 2, 1);
    ctx.fillRect(ox + cx + 1, oy + 12, 4, 2);
    ctx.fillRect(ox + cx + 2, oy + 11, 2, 1);
    ctx.fillStyle = palette.leaf;
    ctx.fillRect(ox + cx - 4, oy + 11, 3, 1);
    ctx.fillRect(ox + cx + 1, oy + 12, 3, 1);
    px(ctx, ox + cx - 3, oy + 10, palette.leafHighlight);
    px(ctx, ox + cx + 2, oy + 11, palette.leafHighlight);

    // Layered, softly scalloped petals give the tiny pixel-art bloom more shape
    // and depth than a single flat square.
    const petals: Array<[number, number, number, number]> = [
      [cx - 1, cy - 4, 3, 4], // top
      [cx + 1, cy - 1, 4, 3], // right
      [cx - 1, cy + 1, 3, 4], // bottom
      [cx - 4, cy - 1, 4, 3], // left
      [cx - 3, cy - 3, 3, 3], // diagonal petals
      [cx + 1, cy - 3, 3, 3],
      [cx - 3, cy + 1, 3, 3],
      [cx + 1, cy + 1, 3, 3],
    ];
    for (const [x, y, width, height] of petals) {
      ctx.fillStyle = palette.petalShade;
      ctx.fillRect(ox + x, oy + y, width, height);
      ctx.fillStyle = palette.petal;
      ctx.fillRect(ox + x + 1, oy + y, width - 2, height - 1);
      ctx.fillStyle = palette.petalHighlight;
      ctx.fillRect(ox + x + 1, oy + y, width - 2, 1);
    }

    // Warm, two-tone centers finish the poppy and dandelion differently.
    ctx.fillStyle = palette.centerShade;
    ctx.fillRect(ox + cx - 1, oy + cy - 1, 3, 3);
    ctx.fillStyle = palette.center;
    ctx.fillRect(ox + cx, oy + cy - 1, 2, 2);
    px(ctx, ox + cx, oy + cy - 1, palette.centerHighlight);
  };
}

function wheatTile(stage: number, seed: number): Painter {
  return (ctx, ox, oy) => {
    ctx.clearRect(ox, oy, TILE, TILE);
    const rng = mulberry32(seed);
    const h = 4 + stage * 4;
    const col = stage < 3 ? "#4e9a2e" : "#d4b04a";
    const tip = stage < 3 ? "#65b23c" : "#e8c95e";
    for (let i = 0; i < 6; i++) {
      const x = 1 + i * 3 + Math.floor(rng() * 2);
      for (let y = 0; y < h; y++) {
        px(ctx, ox + x, oy + TILE - 1 - y, y > h - 3 ? tip : col);
      }
    }
  };
}

function saplingTile(leafCol: string, seed: number): Painter {
  return (ctx, ox, oy) => {
    ctx.clearRect(ox, oy, TILE, TILE);
    const rng = mulberry32(seed);
    ctx.fillStyle = "#6b5232";
    ctx.fillRect(ox + 7, oy + 9, 2, 7);
    ctx.fillStyle = leafCol;
    const spots: Array<[number, number, number]> = [
      [5, 4, 6],
      [7, 3, 6],
      [9, 4, 6],
      [6, 2, 5],
      [8, 2, 5],
    ];
    for (const [sx, sy, ss] of spots) {
      ctx.fillRect(ox + sx + Math.floor(rng() * 2) - 1, oy + sy, ss - 2, ss - 2);
    }
    ctx.fillStyle = shade(leafCol, 1.2);
    ctx.fillRect(ox + 6, oy + 3, 4, 2);
  };
}

function drawTNT(ctx: Ctx, ox: number, oy: number): void {
  // letters T N T in 3x5 pixels each, 1px spacing => 11 px wide
  ctx.fillStyle = "#1a1a1a";
  const T = [
    [1, 1, 1],
    [0, 1, 0],
    [0, 1, 0],
    [0, 1, 0],
    [0, 1, 0],
  ];
  const N = [
    [1, 0, 1],
    [1, 1, 1],
    [1, 1, 1],
    [1, 0, 1],
    [1, 0, 1],
  ];
  const letters = [T, N, T];
  let x = ox;
  for (const letter of letters) {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (letter[r]![c]) ctx.fillRect(x + c, oy + r, 1, 1);
      }
    }
    x += 4;
  }
}

// ---- Atlas --------------------------------------------------------------

let atlasCanvas: HTMLCanvasElement | null = null;
const tileIndex = new Map<string, number>();

export function buildAtlas(): HTMLCanvasElement {
  if (atlasCanvas) return atlasCanvas;
  const names = Object.keys(painters);
  const { c, ctx } = makeCanvas(ATLAS_COLS * TILE, ATLAS_ROWS * TILE);
  ctx.clearRect(0, 0, c.width, c.height);
  names.forEach((name, i) => {
    const ox = (i % ATLAS_COLS) * TILE;
    const oy = Math.floor(i / ATLAS_COLS) * TILE;
    painters[name]!(ctx, ox, oy);
    tileIndex.set(name, i);
  });
  atlasCanvas = c;
  return c;
}

/** UV rect of a tile in the atlas: [u0, v0, u1, v1] with a small inset to avoid bleeding. */
export function tileUV(name: string): [number, number, number, number] {
  const i = tileIndex.get(name);
  const idx = i === undefined ? 0 : i;
  const col = idx % ATLAS_COLS;
  const row = Math.floor(idx / ATLAS_COLS);
  const e = 0.35 / (ATLAS_COLS * TILE); // half-pixel inset
  const u0 = col / ATLAS_COLS + e;
  const u1 = (col + 1) / ATLAS_COLS - e;
  const v1 = 1 - row / ATLAS_ROWS - e;
  const v0 = 1 - (row + 1) / ATLAS_ROWS + e;
  return [u0, v0, u1, v1];
}

export function atlasTexture(): THREE.Texture {
  const tex = new THREE.CanvasTexture(buildAtlas());
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Resolve a block's tile name for a given face. */
export function faceTile(blockId: number, face: number): string {
  const d = BLOCKS[blockId];
  if (!d) return "stone";
  if (Array.isArray(d.tiles)) return d.tiles[face] ?? d.tiles[0] ?? "stone";
  return d.tiles || "stone";
}

// ---- Crack (mining progress) textures -----------------------------------

export function buildCrackTextures(): THREE.Texture[] {
  const stages: THREE.Texture[] = [];
  for (let s = 0; s < 8; s++) {
    const { c, ctx } = makeCanvas(TILE, TILE);
    ctx.clearRect(0, 0, TILE, TILE);
    const rng = mulberry32(9000 + s);
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    const cracks = 2 + s * 2;
    for (let i = 0; i < cracks; i++) {
      let x = Math.floor(rng() * TILE);
      let y = Math.floor(rng() * TILE);
      const len = 3 + Math.floor(rng() * (4 + s));
      for (let j = 0; j < len; j++) {
        ctx.fillRect(x, y, 1, 1);
        x += Math.floor(rng() * 3) - 1;
        y += Math.floor(rng() * 3) - 1;
        x = Math.max(0, Math.min(TILE - 1, x));
        y = Math.max(0, Math.min(TILE - 1, y));
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    stages.push(tex);
  }
  return stages;
}

// ---- Item icons ----------------------------------------------------------

let iconCache: Map<number, string> | null = null;

/** Isometric block icon (for cube blocks). */
function drawBlockIcon(ctx: Ctx, size: number, blockId: number): void {
  const atlas = buildAtlas();
  const d = BLOCKS[blockId];
  if (!d) return;
  const topTile = Array.isArray(d.tiles) ? (d.tiles[2] ?? "stone") : d.tiles || "stone";
  const leftTile = Array.isArray(d.tiles) ? (d.tiles[0] ?? "stone") : d.tiles || "stone";
  const rightTile = Array.isArray(d.tiles) ? (d.tiles[4] ?? "stone") : d.tiles || "stone";
  const src = (name: string) => {
    const i = tileIndex.get(name) ?? 0;
    const col = i % ATLAS_COLS;
    const row = Math.floor(i / ATLAS_COLS);
    return { x: col * TILE, y: row * TILE };
  };
  const s = size / 2;
  const top = src(topTile);
  const left = src(leftTile);
  const right = src(rightTile);
  ctx.save();
  // top face (diamond)
  ctx.save();
  ctx.translate(size / 2, s * 0.5);
  ctx.transform(1, 0.5, -1, 0.5, 0, 0);
  ctx.scale((s / TILE) * 1.03, (s / TILE) * 1.03);
  ctx.drawImage(atlas, top.x, top.y, TILE, TILE, 0, 0, TILE, TILE);
  ctx.restore();
  // left face
  ctx.save();
  ctx.translate(0, s * 0.5);
  ctx.transform(1, 0.5, 0, 1.2, 0, 0);
  ctx.scale((s / TILE) * 1.02, s / TILE);
  ctx.globalAlpha = 0.82;
  ctx.drawImage(atlas, left.x, left.y, TILE, TILE, 0, 0, TILE, TILE);
  ctx.restore();
  // right face
  ctx.save();
  ctx.translate(size / 2, s * 1.0);
  ctx.transform(1, -0.5, 0, 1.2, 0, 0);
  ctx.scale((s / TILE) * 1.02, s / TILE);
  ctx.globalAlpha = 0.62;
  ctx.drawImage(atlas, right.x, right.y, TILE, TILE, 0, 0, TILE, TILE);
  ctx.restore();
  ctx.restore();
}

function drawFlatTileIcon(ctx: Ctx, size: number, tileName: string): void {
  const atlas = buildAtlas();
  const i = tileIndex.get(tileName) ?? 0;
  const col = i % ATLAS_COLS;
  const row = Math.floor(i / ATLAS_COLS);
  ctx.drawImage(
    atlas,
    col * TILE,
    row * TILE,
    TILE,
    TILE,
    size / 2 - size / 2,
    size / 2 - size / 2,
    size,
    size,
  );
}

// Pixel-art item icons, drawn in a 16x16 virtual space then scaled.
const itemPainters: Record<
  string,
  (p: (x: number, y: number, col: string) => void, rng: () => number) => void
> = {
  stick: (p) => {
    for (let i = 0; i < 9; i++) {
      p(4 + i, 12 - i, "#8a6d44");
      p(5 + i, 12 - i, "#6e5636");
    }
  },
  coal: (p, rng) => {
    for (let i = 0; i < 30; i++)
      p(
        3 + Math.floor(rng() * 10),
        3 + Math.floor(rng() * 10),
        rng() > 0.4 ? "#2e2e2e" : "#171717",
      );
  },
  charcoal: (p, rng) => {
    for (let i = 0; i < 30; i++)
      p(
        3 + Math.floor(rng() * 10),
        3 + Math.floor(rng() * 10),
        rng() > 0.4 ? "#3a2f26" : "#1e1a16",
      );
  },
  ingot_iron: (p) => ingot(p, "#d9d9d9", "#a8a8a8", "#f2f2f2"),
  ingot_gold: (p) => ingot(p, "#f6cf3a", "#c99e1c", "#fff0a8"),
  diamond: (p) => {
    const col = "#5ce0d8";
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 12 - y * 2; x++) p(2 + y + x, 4 + y, y < 2 ? "#b5fff8" : col);
    }
    for (let x = 0; x < 4; x++) p(5 + x, 9, "#3aa8a2");
    p(6, 10, "#3aa8a2");
    p(8, 10, "#3aa8a2");
  },
  flint: (p, rng) => {
    for (let i = 0; i < 22; i++)
      p(4 + Math.floor(rng() * 8), 5 + Math.floor(rng() * 7), rng() > 0.5 ? "#4a4a4a" : "#2e2e2e");
    p(6, 5, "#7a7a7a");
    p(7, 4, "#7a7a7a");
  },
  feather: (p) => {
    for (let i = 0; i < 10; i++) p(4 + i, 12 - i, "#f2f2f2");
    for (let i = 0; i < 8; i++) p(3 + i, 13 - i, "#dcdcdc");
    p(4, 13, "#8a8a8a");
  },
  leather: (p, rng) => {
    for (let y = 3; y < 12; y++)
      for (let x = 3; x < 13; x++) p(x, y, rng() > 0.3 ? "#9c6b3c" : "#8a5c32");
    p(5, 5, "#7d4f2a");
    p(10, 8, "#7d4f2a");
  },
  string: (p) => {
    const pts: Array<[number, number]> = [
      [4, 4],
      [5, 5],
      [6, 5],
      [7, 6],
      [8, 6],
      [9, 7],
      [10, 8],
      [11, 9],
      [10, 10],
      [9, 10],
      [8, 11],
      [7, 11],
      [6, 12],
      [5, 12],
    ];
    for (const [x, y] of pts) p(x, y, "#e8e8e8");
    p(11, 10, "#cfcfcf");
    p(6, 13, "#cfcfcf");
  },
  bone: (p) => {
    for (let i = 0; i < 8; i++) {
      p(4 + i, 11 - i, "#f2f2f2");
      p(5 + i, 11 - i, "#dcdcdc");
    }
    p(3, 12, "#f2f2f2");
    p(4, 13, "#f2f2f2");
    p(3, 13, "#e0e0e0");
    p(12, 3, "#f2f2f2");
    p(11, 2, "#f2f2f2");
    p(12, 2, "#e0e0e0");
    p(13, 3, "#e0e0e0");
  },
  gunpowder: (p, rng) => {
    for (let i = 0; i < 26; i++) {
      const x = 3 + Math.floor(rng() * 10);
      const y = 8 + Math.floor(rng() * 5);
      p(x, y, rng() > 0.5 ? "#5a5a5a" : "#3e3e3e");
    }
  },
  apple: (p) => {
    for (let y = 0; y < 8; y++) {
      const w = y < 2 ? 6 : 9 - Math.abs(4 - y);
      for (let x = 0; x < w; x++)
        p(8 - Math.floor(w / 2) + x, 5 + y, y < 1 ? "#e34a3f" : y < 3 ? "#c62828" : "#d43a2f");
    }
    p(8, 4, "#6b5232");
    p(8, 3, "#6b5232");
    p(9, 3, "#5a9a3c");
    p(10, 2, "#5a9a3c");
    p(6, 6, "#ff8a80");
  },
  bread: (p) => {
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 11; x++) {
        if (x > 0 && x < 10 && y > 0 && y < 5) p(3 + x, 5 + y, y < 2 ? "#d9a45e" : "#c08a4a");
      }
    }
    p(4, 5, "#a8764a");
    p(7, 6, "#a8764a");
    p(10, 8, "#a8764a");
  },
  wheat_item: (p) => {
    for (let i = 0; i < 3; i++) {
      const bx = 4 + i * 3;
      for (let y = 0; y < 9; y++) p(bx, 5 + y, y < 3 ? "#e8c95e" : "#d4b04a");
      p(bx, 4, "#f0d878");
      p(bx - 1, 6, "#d4b04a");
      p(bx + 1, 7, "#d4b04a");
    }
  },
  seeds: (p, rng) => {
    for (let i = 0; i < 10; i++)
      p(3 + Math.floor(rng() * 10), 5 + Math.floor(rng() * 7), rng() > 0.5 ? "#7aa844" : "#5d8a3c");
  },
  porkchop: (p) => meat(p, "#f2a0a8", "#e07880"),
  porkchop_cooked: (p) => meat(p, "#c98a5a", "#a86840"),
  beef: (p) => meat(p, "#c6585c", "#a83c42"),
  beef_cooked: (p) => meat(p, "#8a5230", "#6e3e22"),
  chicken_raw: (p) => meat(p, "#f2c4a8", "#e0a482"),
  chicken_cooked: (p) => meat(p, "#c99a5a", "#a87840"),
  mutton: (p) => meat(p, "#d4707a", "#b05260"),
  mutton_cooked: (p) => meat(p, "#a86840", "#8a5030"),
  rotten_flesh: (p, rng) => {
    for (let y = 3; y < 13; y++)
      for (let x = 3; x < 13; x++) p(x, y, rng() > 0.5 ? "#8a6d3c" : "#6e5630");
    p(5, 5, "#4e7a2e");
    p(9, 7, "#4e7a2e");
    p(7, 10, "#4e7a2e");
    p(10, 4, "#4e7a2e");
  },
  bow: (p) => {
    for (let i = 0; i < 10; i++) p(4 + i, 3 + i, "#8a6d44");
    p(3, 2, "#8a6d44");
    p(2, 3, "#8a6d44");
    p(14, 12, "#8a6d44");
    p(15, 13, "#8a6d44");
    for (let i = 0; i < 10; i++) p(14 - i, 3 + i, "#e8e8e8");
    p(3, 2, "#c9c9c9");
    p(15, 13, "#c9c9c9");
  },
  arrow: (p) => {
    for (let i = 0; i < 8; i++) p(4 + i, 11 - i, "#8a6d44");
    p(12, 3, "#dcdcdc");
    p(13, 2, "#dcdcdc");
    p(12, 2, "#b5b5b5");
    p(3, 12, "#f2f2f2");
    p(4, 13, "#f2f2f2");
    p(2, 13, "#f2f2f2");
  },
};

function ingot(
  p: (x: number, y: number, col: string) => void,
  mid: string,
  dark: string,
  light: string,
): void {
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 11; x++) {
      p(3 + x + (4 - y), 5 + y, y === 0 ? light : y === 4 ? dark : mid);
    }
  }
}

function meat(p: (x: number, y: number, col: string) => void, mid: string, dark: string): void {
  for (let y = 0; y < 7; y++) {
    const w = y < 1 || y > 5 ? 6 : 9;
    for (let x = 0; x < w; x++) p(8 - Math.floor(w / 2) + x, 5 + y, y > 4 ? dark : mid);
  }
  p(11, 11, "#f2f2f2");
  p(12, 12, "#f2f2f2");
  p(10, 12, "#f2f2f2");
}

function drawItemIcon(ctx: Ctx, size: number, itemId: number): void {
  const def = ITEMS[itemId];
  if (!def) return;
  if (def.tile) {
    drawFlatTileIcon(ctx, size, def.tile);
    return;
  }
  const painter = def.icon ? itemPainters[def.icon.replace(/_[0-9a-f]{6}$/, "")] : undefined;
  if (!painter) {
    // fallback: gray box with question mark
    ctx.fillStyle = "#777";
    ctx.fillRect(0, 0, size, size);
    return;
  }
  const virt = 16;
  const scale = size / virt;
  const p = (x: number, y: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(
      Math.floor(x * scale),
      Math.floor(y * scale),
      Math.max(1, scale),
      Math.max(1, scale),
    );
  };
  // Tool icons: compose stick + head by tool class.
  const icon = def.icon!;
  if (icon.startsWith("tool_")) {
    const m = icon.match(/^tool_(pickaxe|axe|shovel|sword|hoe)_([0-9a-f]{6})$/);
    if (m) {
      drawTool(p, m[1]!, "#" + m[2]!);
      return;
    }
  }
  if (icon.startsWith("armor_")) {
    const m = icon.match(/^armor_(helmet|chest|legs|boots)_(\w+)$/);
    if (m) {
      const cols: Record<string, string> = {
        leather: "#9c6b3c",
        iron: "#d9d9d9",
        golden: "#f6cf3a",
        diamond: "#5ce0d8",
      };
      drawArmor(p, m[1]!, cols[m[2]!] ?? "#d9d9d9");
      return;
    }
  }
  painter(p, mulberry32(itemId * 7919 + 1));
}

function drawTool(
  p: (x: number, y: number, col: string) => void,
  kind: string,
  headCol: string,
): void {
  const handle = "#8a6d44";
  const handleD = "#6e5636";
  // diagonal handle from (3,12) to (10,5)
  for (let i = 0; i < 8; i++) {
    p(3 + i, 12 - i, handle);
    p(4 + i, 12 - i, handleD);
  }
  switch (kind) {
    case "pickaxe":
      p(6, 2, headCol);
      p(7, 2, headCol);
      p(8, 2, headCol);
      p(9, 2, headCol);
      p(10, 2, headCol);
      p(5, 3, headCol);
      p(6, 3, headCol);
      p(10, 3, headCol);
      p(11, 3, headCol);
      p(4, 4, headCol);
      p(11, 4, headCol);
      p(3, 5, headCol);
      p(12, 5, headCol);
      p(11, 3, shade(headCol, 1.2));
      break;
    case "axe":
      p(7, 1, headCol);
      p(8, 1, headCol);
      p(9, 1, headCol);
      p(7, 2, headCol);
      p(8, 2, headCol);
      p(9, 2, headCol);
      p(10, 2, headCol);
      p(6, 3, headCol);
      p(7, 3, headCol);
      p(8, 3, headCol);
      p(9, 3, headCol);
      p(10, 3, headCol);
      p(6, 4, headCol);
      p(7, 4, headCol);
      p(8, 4, headCol);
      p(9, 4, shade(headCol, 1.25));
      break;
    case "shovel":
      p(9, 1, headCol);
      p(10, 1, headCol);
      p(11, 1, headCol);
      p(9, 2, headCol);
      p(10, 2, headCol);
      p(11, 2, headCol);
      p(10, 3, headCol);
      p(11, 3, shade(headCol, 0.85));
      p(12, 3, headCol);
      break;
    case "sword": {
      for (let i = 0; i < 9; i++) {
        p(6 + i, 11 - i, headCol);
        p(7 + i, 11 - i, shade(headCol, 1.25));
      }
      p(5, 11, "#5e4626");
      p(4, 12, "#5e4626");
      p(6, 12, "#5e4626");
      p(5, 13, "#5e4626");
      p(3, 14, handle);
      p(2, 15, handleD);
      break;
    }
    case "hoe":
      p(8, 3, headCol);
      p(9, 3, headCol);
      p(10, 3, headCol);
      p(11, 3, headCol);
      p(8, 4, headCol);
      p(11, 4, shade(headCol, 0.85));
      break;
  }
}

function drawArmor(
  p: (x: number, y: number, col: string) => void,
  piece: string,
  col: string,
): void {
  const dark = shade(col, 0.8);
  switch (piece) {
    case "helmet":
      for (let y = 0; y < 6; y++)
        for (let x = 3; x < 13; x++) if (y === 0 || y === 5 || x < 5 || x > 10) p(x, 5 + y, col);
      p(5, 8, dark);
      p(10, 8, dark);
      break;
    case "chest":
      for (let y = 0; y < 8; y++) for (let x = 3; x < 13; x++) p(x, 4 + y, y === 7 ? dark : col);
      for (let y = 0; y < 3; y++) {
        p(3, 4 + y, dark);
        p(12, 4 + y, dark);
      }
      p(7, 6, dark);
      p(8, 6, dark);
      break;
    case "legs":
      for (let y = 0; y < 9; y++) {
        for (let x = 3; x < 13; x++) {
          if (y > 6 && x > 5 && x < 10) continue;
          p(x, 4 + y, y === 0 ? col : x < 5 || x > 10 ? dark : col);
        }
      }
      break;
    case "boots":
      for (let y = 0; y < 4; y++) {
        for (let x = 4; x < 9; x++) p(x, 6 + y, y === 3 ? dark : col);
        for (let x = 9; x < 14; x++) p(x, 6 + y, y === 3 ? dark : col);
      }
      break;
  }
}

/** Get a data-URL icon for any item id (cached). */
export function itemIconUrl(itemId: number): string {
  if (!iconCache) iconCache = new Map();
  const cached = iconCache.get(itemId);
  if (cached) return cached;
  const { c, ctx } = makeCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const def = ITEMS[itemId];
  if (def && def.block !== undefined) {
    const bd = BLOCKS[def.block];
    if (bd && (bd.shape === "cube" || bd.shape === "water")) drawBlockIcon(ctx, 32, def.block);
    else drawFlatTileIcon(ctx, 32, def.tile ?? "stone");
  } else {
    drawItemIcon(ctx, 32, itemId);
  }
  const url = c.toDataURL();
  iconCache.set(itemId, url);
  return url;
}

/** Texture for a single tile (used for held item sprites and drops). */
const singleTileCache = new Map<string, THREE.CanvasTexture>();
export function tileTexture(name: string): THREE.CanvasTexture {
  const cached = singleTileCache.get(name);
  if (cached) return cached;
  buildAtlas();
  const { c, ctx } = makeCanvas(TILE, TILE);
  const i = tileIndex.get(name) ?? 0;
  const col = i % ATLAS_COLS;
  const row = Math.floor(i / ATLAS_COLS);
  ctx.drawImage(atlasCanvas!, col * TILE, row * TILE, TILE, TILE, 0, 0, TILE, TILE);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  singleTileCache.set(name, tex);
  return tex;
}

/** Texture for an item icon (flat sprite) used for drops / held tools. */
export function itemSpriteTexture(itemId: number): THREE.CanvasTexture {
  const key = "item" + itemId;
  const cached = singleTileCache.get(key);
  if (cached) return cached;
  const { c, ctx } = makeCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const def = ITEMS[itemId];
  if (def && def.block !== undefined) {
    const bd = BLOCKS[def.block];
    if (bd && (bd.shape === "cube" || bd.shape === "water")) drawBlockIcon(ctx, 32, def.block);
    else drawFlatTileIcon(ctx, 32, def.tile ?? "stone");
  } else {
    drawItemIcon(ctx, 32, itemId);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  singleTileCache.set(key, tex);
  return tex;
}
