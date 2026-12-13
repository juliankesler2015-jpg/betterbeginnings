// Procedural world generation: biomes, terrain, caves, ores, trees & flora.
// All functions are pure and seeded, so any chunk regenerates identically.

import { B, isOpaque } from "./blocks";
import { CHUNK_SIZE, SEA_LEVEL, WORLD_HEIGHT } from "./constants";
import { clamp, smoothstep } from "./math";
import { fbm2, fbm3, hash2, mulberry32 } from "./rng";
import { blockIndex } from "./constants";

export const Biome = {
  OCEAN: 0,
  BEACH: 1,
  DESERT: 2,
  PLAINS: 3,
  FOREST: 4,
  PINE_FOREST: 5,
  SNOW: 6,
  MOUNTAINS: 7,
} as const;
export type BiomeId = (typeof Biome)[keyof typeof Biome];

export interface ColumnInfo {
  height: number;
  biome: BiomeId;
  temp: number;
  moist: number;
  surface: number; // block id for the top
  subSurface: number; // block id under the top
}

export class WorldGen {
  readonly seed: number;
  private colCache = new Map<number, ColumnInfo>();

  constructor(seed: number) {
    this.seed = seed;
  }

  // Noise field seeds
  private get sCont(): number {
    return this.seed ^ 0x1a2b;
  }
  private get sDetail(): number {
    return this.seed ^ 0x3c4d;
  }
  private get sMount(): number {
    return this.seed ^ 0x5e6f;
  }
  private get sRidge(): number {
    return this.seed ^ 0x7081;
  }
  private get sTemp(): number {
    return this.seed ^ 0x9293;
  }
  private get sMoist(): number {
    return this.seed ^ 0xb4c5;
  }
  private get sCaveA(): number {
    return this.seed ^ 0xd6e7;
  }
  private get sCaveB(): number {
    return this.seed ^ 0xf809;
  }

  column(x: number, z: number): ColumnInfo {
    const key = ((x & 0xffff) * 65536 + (z & 0xffff)) ^ ((x >> 16) & 0xffff) ^ ((z >> 16) & 0xffff);
    const cached = this.colCache.get(key);
    if (cached) return cached;
    const info = this.computeColumn(x, z);
    if (this.colCache.size > 60000) this.colCache.clear();
    this.colCache.set(key, info);
    return info;
  }

  private computeColumn(x: number, z: number): ColumnInfo {
    const cont = fbm2(this.sCont, x * 0.0035, z * 0.0035, 4);
    const detail = fbm2(this.sDetail, x * 0.016, z * 0.016, 3) * 0.35;
    const mountMask = smoothstep(
      0.18,
      0.72,
      fbm2(this.sMount, x * 0.0022, z * 0.0022, 3) * 0.5 + 0.5,
    );
    const ridge = Math.pow(1 - Math.abs(fbm2(this.sRidge, x * 0.009, z * 0.009, 4)), 2.2);

    let height = 33 + cont * 20 + detail * 8 + mountMask * ridge * 42;

    const temp = fbm2(this.sTemp, x * 0.0016, z * 0.0016, 2) - Math.max(0, (height - 50) / 90);
    const moist = fbm2(this.sMoist, x * 0.0019 + 700, z * 0.0019 - 700, 2);

    let biome: BiomeId;
    if (height < SEA_LEVEL - 2) biome = Biome.OCEAN;
    else if (height > 62 + ridge * 8) biome = Biome.MOUNTAINS;
    else if (temp < -0.32) biome = Biome.SNOW;
    else if (temp > 0.42 && moist < 0.05) biome = Biome.DESERT;
    else if (height <= SEA_LEVEL + 1) biome = Biome.BEACH;
    else if (moist > 0.22 && temp < 0.18) biome = Biome.PINE_FOREST;
    else if (moist > 0.05) biome = Biome.FOREST;
    else biome = Biome.PLAINS;

    height = Math.round(clamp(height, 8, WORLD_HEIGHT - 6));

    let surface: number = B.GRASS;
    let subSurface: number = B.DIRT;
    switch (biome) {
      case Biome.OCEAN:
        surface = B.SAND;
        subSurface = B.SAND;
        if (height < SEA_LEVEL - 14) {
          surface = B.GRAVEL;
          subSurface = B.STONE;
        }
        break;
      case Biome.BEACH:
        surface = B.SAND;
        subSurface = B.SAND;
        break;
      case Biome.DESERT:
        surface = B.SAND;
        subSurface = B.SAND;
        break;
      case Biome.SNOW:
        surface = B.SNOW_GRASS;
        break;
      case Biome.MOUNTAINS:
        if (height > 72) {
          surface = B.SNOW_BLOCK;
          subSurface = B.STONE;
        } else if (height > 64) {
          surface = B.STONE;
          subSurface = B.STONE;
        }
        break;
      default:
        break;
    }
    return { height, biome, temp, moist, surface, subSurface };
  }

  isCave(x: number, y: number, z: number, height: number): boolean {
    if (y < 4 || y > height - 1) return false;
    // Limit carving near ocean floors so oceans don't drain into caves
    if (height <= SEA_LEVEL + 2 && y > height - 5) return false;
    const blob = fbm3(this.sCaveA, x * 0.021, y * 0.032, z * 0.021, 2);
    if (blob > 0.42) return true;
    // Spaghetti tunnels: intersection of two ridged noises
    const a = Math.abs(fbm3(this.sCaveA, x * 0.014, y * 0.02, z * 0.014, 2));
    const b = Math.abs(fbm3(this.sCaveB, x * 0.014, y * 0.02, z * 0.014, 2));
    return a < 0.045 && b < 0.055;
  }

  /** Fill a chunk's base terrain (no structures yet). */
  generateChunkTerrain(
    cx: number,
    cz: number,
    blocks: Uint8Array,
    biomes: Uint8Array,
    heights: Uint8Array,
  ): void {
    const ox = cx * CHUNK_SIZE;
    const oz = cz * CHUNK_SIZE;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = ox + lx;
        const wz = oz + lz;
        const col = this.column(wx, wz);
        biomes[lz * CHUNK_SIZE + lx] = col.biome;
        heights[lz * CHUNK_SIZE + lx] = col.height;
        const h = col.height;

        for (let y = 0; y <= Math.max(h, SEA_LEVEL); y++) {
          let id: number = B.AIR;
          if (y === 0) {
            id = B.BEDROCK;
          } else if (y <= 2 && hash2(this.seed ^ 0xbed, wx * 7 + y, wz * 13 - y) < 0.5) {
            id = B.BEDROCK;
          } else if (y <= h) {
            if (y === h) id = col.surface;
            else if (y >= h - 3) id = col.subSurface;
            else id = B.STONE;
          } else if (y <= SEA_LEVEL) {
            id = B.WATER;
            if (col.biome === Biome.SNOW && y === SEA_LEVEL) id = B.ICE;
          }
          if (id !== B.AIR && id !== B.BEDROCK && id !== B.WATER && id !== B.ICE) {
            if (this.isCave(wx, y, wz, h)) {
              id = y <= 10 ? B.LAVA : B.AIR;
            }
          }
          blocks[blockIndex(lx, y, lz)] = id;
        }
      }
    }
    this.generateOres(cx, cz, blocks);
    this.generateGlowlamps(cx, cz, blocks);
  }

  private tryOreVein(
    rng: () => number,
    blocks: Uint8Array,
    ore: number,
    x: number,
    y: number,
    z: number,
    size: number,
  ): void {
    let px = x;
    let py = y;
    let pz = z;
    for (let i = 0; i < size; i++) {
      if (px >= 0 && px < CHUNK_SIZE && pz >= 0 && pz < CHUNK_SIZE && py > 0 && py < WORLD_HEIGHT) {
        const idx = blockIndex(px, py, pz);
        if (blocks[idx] === B.STONE) blocks[idx] = ore;
      }
      px += Math.floor(rng() * 3) - 1;
      py += Math.floor(rng() * 3) - 1;
      pz += Math.floor(rng() * 3) - 1;
      py = clamp(py, 1, WORLD_HEIGHT - 1);
    }
  }

  private generateOres(cx: number, cz: number, blocks: Uint8Array): void {
    const rng = mulberry32(this.seed ^ (cx * 341873128 + cz * 132897987));
    const vein = (ore: number, tries: number, yMin: number, yMax: number, size: number) => {
      for (let t = 0; t < tries; t++) {
        const x = Math.floor(rng() * CHUNK_SIZE);
        const z = Math.floor(rng() * CHUNK_SIZE);
        const y = yMin + Math.floor(rng() * (yMax - yMin));
        this.tryOreVein(rng, blocks, ore, x, y, z, size + Math.floor(rng() * 3));
      }
    };
    vein(B.COAL_ORE, 10, 6, 56, 6);
    vein(B.IRON_ORE, 8, 4, 40, 5);
    vein(B.GOLD_ORE, 3, 2, 20, 4);
    vein(B.DIAMOND_ORE, 2, 2, 13, 4);
  }

  private generateGlowlamps(cx: number, cz: number, blocks: Uint8Array): void {
    const rng = mulberry32(this.seed ^ (cx * 83492791 + cz * 293871) ^ 0x606);
    for (let t = 0; t < 3; t++) {
      const x = 2 + Math.floor(rng() * (CHUNK_SIZE - 4));
      const z = 2 + Math.floor(rng() * (CHUNK_SIZE - 4));
      const y = 4 + Math.floor(rng() * 22);
      const idx = blockIndex(x, y, z);
      // Hang a glowstone blob from a cave ceiling
      if (
        blocks[idx] === B.AIR &&
        y + 1 < WORLD_HEIGHT &&
        isOpaque(blocks[blockIndex(x, y + 1, z)] ?? 0)
      ) {
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            for (let dz = 0; dz < 2; dz++) {
              const i2 = blockIndex(x - dx, y - dy, z - dz);
              if (blocks[i2] === B.AIR) blocks[i2] = B.GLOWSTONE;
            }
          }
        }
      }
    }
  }

  // ---- Structures (trees etc.), generated with 2-block margin so canopies cross borders ----

  private treeAtCell(
    cellX: number,
    cellZ: number,
    cellSize: number,
  ): { x: number; z: number; kind: "oak" | "pine" | "cactus" } | null {
    const wx = cellX * cellSize + Math.floor(hash2(this.seed ^ 0x771, cellX, cellZ) * cellSize);
    const wz = cellZ * cellSize + Math.floor(hash2(this.seed ^ 0x772, cellX, cellZ) * cellSize);
    const col = this.column(wx, wz);
    if (col.height <= SEA_LEVEL) return null;
    const r = hash2(this.seed ^ 0x773, cellX * 3 + 7, cellZ * 3 - 11);
    switch (col.biome) {
      case Biome.FOREST:
        if (r < 0.55) return { x: wx, z: wz, kind: "oak" };
        break;
      case Biome.PINE_FOREST:
        if (r < 0.6) return { x: wx, z: wz, kind: "pine" };
        break;
      case Biome.PLAINS:
        if (r < 0.08) return { x: wx, z: wz, kind: "oak" };
        break;
      case Biome.SNOW:
        if (r < 0.22) return { x: wx, z: wz, kind: "pine" };
        break;
      case Biome.DESERT:
        if (r < 0.14) return { x: wx, z: wz, kind: "cactus" };
        break;
      case Biome.MOUNTAINS:
        if (col.height < 70 && r < 0.1) return { x: wx, z: wz, kind: "pine" };
        break;
      default:
        break;
    }
    return null;
  }

  /** Write blocks only if inside this chunk. */
  private put(
    blocks: Uint8Array,
    wx: number,
    y: number,
    wz: number,
    id: number,
    ox: number,
    oz: number,
    overwriteAir = false,
  ): void {
    const lx = wx - ox;
    const lz = wz - oz;
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= WORLD_HEIGHT)
      return;
    const idx = blockIndex(lx, y, lz);
    const cur = blocks[idx]!;
    if (!overwriteAir && cur !== B.AIR && cur !== B.LEAVES_OAK && cur !== B.LEAVES_PINE) return;
    blocks[idx] = id;
  }

  private buildOak(
    blocks: Uint8Array,
    ox: number,
    oz: number,
    x: number,
    z: number,
    h: number,
    rng: () => number,
  ): void {
    const trunk = 4 + Math.floor(rng() * 3);
    for (let i = 0; i < trunk; i++) {
      this.put(blocks, x, h + 1 + i, z, B.LOG_OAK, ox, oz, true);
    }
    const top = h + trunk;
    for (let dy = -2; dy <= 1; dy++) {
      const r = dy <= -1 ? 2 : dy === 0 ? 2 : 1;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r && rng() < 0.5) continue;
          if (dx === 0 && dz === 0 && dy < 1) continue;
          this.put(blocks, x + dx, top + dy, z + dz, B.LEAVES_OAK, ox, oz);
        }
      }
    }
    this.put(blocks, x, top + 2, z, B.LEAVES_OAK, ox, oz);
  }

  private buildPine(
    blocks: Uint8Array,
    ox: number,
    oz: number,
    x: number,
    z: number,
    h: number,
    rng: () => number,
  ): void {
    const trunk = 6 + Math.floor(rng() * 4);
    for (let i = 0; i < trunk; i++) {
      this.put(blocks, x, h + 1 + i, z, B.LOG_PINE, ox, oz, true);
    }
    const top = h + trunk;
    let r = 2;
    for (let dy = trunk - 4; dy >= 0; dy -= 2) {
      const rr = Math.min(r + Math.floor(dy / 3), 3);
      for (let dx = -rr; dx <= rr; dx++) {
        for (let dz = -rr; dz <= rr; dz++) {
          if (Math.abs(dx) + Math.abs(dz) > rr + 1) continue;
          if (dx === 0 && dz === 0) continue;
          this.put(blocks, x + dx, h + 1 + dy + 1, z + dz, B.LEAVES_PINE, ox, oz);
        }
      }
      r = r === 3 ? 2 : 3;
    }
    for (let dy = 0; dy < 3; dy++) {
      this.put(blocks, x, top + dy, z, B.LEAVES_PINE, ox, oz);
      if (dy === 1) {
        this.put(blocks, x + 1, top + dy, z, B.LEAVES_PINE, ox, oz);
        this.put(blocks, x - 1, top + dy, z, B.LEAVES_PINE, ox, oz);
        this.put(blocks, x, top + dy, z + 1, B.LEAVES_PINE, ox, oz);
        this.put(blocks, x, top + dy, z - 1, B.LEAVES_PINE, ox, oz);
      }
    }
  }

  private buildCactus(
    blocks: Uint8Array,
    ox: number,
    oz: number,
    x: number,
    z: number,
    h: number,
    rng: () => number,
  ): void {
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      this.put(blocks, x, h + 1 + i, z, B.CACTUS, ox, oz, true);
    }
  }

  /** Trees & flora for a chunk (scans neighboring cells so canopies cross borders). */
  generateStructures(
    cx: number,
    cz: number,
    blocks: Uint8Array,
    heights: Uint8Array,
    biomes: Uint8Array,
  ): void {
    const ox = cx * CHUNK_SIZE;
    const oz = cz * CHUNK_SIZE;
    const rng = mulberry32(this.seed ^ (cx * 73856093) ^ (cz * 19349663) ^ 0x7ac);
    const cellSize = 5;
    const c0x = Math.floor((ox - 3) / cellSize);
    const c1x = Math.floor((ox + CHUNK_SIZE + 3) / cellSize);
    const c0z = Math.floor((oz - 3) / cellSize);
    const c1z = Math.floor((oz + CHUNK_SIZE + 3) / cellSize);
    for (let cx2 = c0x; cx2 <= c1x; cx2++) {
      for (let cz2 = c0z; cz2 <= c1z; cz2++) {
        const t = this.treeAtCell(cx2, cz2, cellSize);
        if (!t) continue;
        const col = this.column(t.x, t.z);
        const groundY = col.height;
        if (groundY <= SEA_LEVEL) continue;
        // The surface block must be soil for trees
        const lx = t.x - ox;
        const lz = t.z - oz;
        const inside = lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE;
        const surfaceBlock = inside
          ? (blocks[blockIndex(clamp(lx, 0, 15), groundY, clamp(lz, 0, 15))] ?? col.surface)
          : col.surface;
        if (t.kind === "oak" && surfaceBlock !== B.GRASS) continue;
        if (t.kind === "pine" && surfaceBlock !== B.GRASS && surfaceBlock !== B.SNOW_GRASS)
          continue;
        if (t.kind === "cactus" && surfaceBlock !== B.SAND) continue;
        if (t.kind === "oak") this.buildOak(blocks, ox, oz, t.x, t.z, groundY, rng);
        else if (t.kind === "pine") this.buildPine(blocks, ox, oz, t.x, t.z, groundY, rng);
        else this.buildCactus(blocks, ox, oz, t.x, t.z, groundY, rng);
      }
    }
    // Flora: only within chunk bounds
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const h = heights[lz * CHUNK_SIZE + lx]!;
        if (h + 1 >= WORLD_HEIGHT) continue;
        const idx = blockIndex(lx, h, lz);
        const above = blockIndex(lx, h + 1, lz);
        const surface = blocks[idx]!;
        if (surface !== B.GRASS || blocks[above] !== B.AIR) continue;
        const wx = ox + lx;
        const wz = oz + lz;
        const r = hash2(this.seed ^ 0xf10, wx, wz);
        const biome = biomes[lz * CHUNK_SIZE + lx]!;
        if (biome === Biome.PLAINS || biome === Biome.FOREST || biome === Biome.PINE_FOREST) {
          if (r < 0.14) blocks[above] = B.TALL_GRASS;
          else if (r < 0.16) blocks[above] = B.FLOWER_RED;
          else if (r < 0.18) blocks[above] = B.FLOWER_YELLOW;
        }
      }
    }
  }
}
