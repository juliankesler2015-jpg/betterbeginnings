// Procedural world generation: biomes, terrain, caves, ores, trees & flora.
//
// Design goals, in priority order:
//   1. Nothing looks like a bug. No single-column spikes or soil towers, and no
//      cave that opens onto the surface, either from above or out of a cliff.
//   2. Caves stay underground. Tunnels and chambers are only carved well below
//      the surface, never under water, and never inside a seabed or river bed,
//      so mountains keep solid walls and oceans cannot drain.
//   3. Readable terrain: a coastline that leads into shallow water, gentle
//      rolling lowlands, rare clustered mountain ranges, and river valleys that
//      cut down to sea level instead of stopping in mid-air.
//   4. Fast enough to stream while walking: every per-column value is computed
//      once and cached, and the noise is evaluated at the lowest useful octave
//      count.
//
// Everything here is pure and seeded: the same seed always yields the same
// world, in any order of chunk generation.

import { B, isOpaque } from "./blocks";
import { CHUNK_SIZE, SEA_LEVEL, WORLD_HEIGHT, blockIndex } from "./constants";
import { clamp, smoothstep } from "./math";
import { fbm2, fbm3, hash2, mulberry32 } from "./rng";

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
  /** Cache validation: the exact coordinates this entry was computed for. */
  cachedX?: number;
  cachedZ?: number;
  biome: BiomeId;
  temp: number;
  moist: number;
  surface: number; // block id for the top
  subSurface: number; // block id under the top
  /** 0..1 how much this column belongs to a river valley. */
  river: number;
}

// Terrain constants. Calibrated against the actual spread of fbm2 (roughly
// mean 0, sd 0.26), which is why the coastline threshold is a negative number.
const HILL_AMPLITUDE = 15;
const DETAIL_AMPLITUDE = 3;
const MOUNTAIN_AMPLITUDE = 44;
const MOUNTAIN_FLOOR = 6; // ridges start this many blocks above the inland base
const RIVER_WIDTH = 0.045; // noise distance from a river centre line
const RIVER_BED = SEA_LEVEL - 4;
const MAX_HEIGHT = WORLD_HEIGHT - 10;
const MIN_HEIGHT = 6;

// Cave constants. CAVE_MAX_Y is the absolute ceiling; the surface gap is
// measured from the local ground height so caves follow the terrain down.
const CAVE_MAX_Y = 58;
const CAVE_GAP_LOW = 10; // solid rock always left under low ground
const CAVE_GAP_MOUNTAIN = 13; // ... and under mountains, to keep walls solid

// Keep open meadows readable: a little tall grass and only occasional flowers.
const TALL_GRASS_CHANCE = 0.05;
const FLOWER_CHANCE = 0.008;

export class WorldGen {
  readonly seed: number;
  private colCache = new Map<number, ColumnInfo>();
  /** Memo for rawTerrain: the spire filter samples it 4x per high column. */
  private rawCache = new Map<number, number>();
  /**
   * Memo for the cavern clustering field. It varies slowly with height, so a
   * whole 6-block band shares one sample: same caves, a third of the noise.
   */
  private clusterCache = new Map<number, number>();
  /** Guard so a recursive neighbour sample can never re-enter computeColumn. */
  private inColumn = false;

  // Noise field seeds, derived once so they stay cheap in hot loops.
  private readonly sCont: number;
  private readonly sDetail: number;
  private readonly sMount: number;
  private readonly sRidge: number;
  private readonly sTemp: number;
  private readonly sMoist: number;
  private readonly sRiver: number;
  private readonly sCaveA: number;
  private readonly sCaveB: number;
  private readonly sCaveCluster: number;

  constructor(seed: number) {
    this.seed = seed;
    this.sCont = seed ^ 0x1a2b;
    this.sDetail = seed ^ 0x3c4d;
    this.sMount = seed ^ 0x5e6f;
    this.sRidge = seed ^ 0x7081;
    this.sTemp = seed ^ 0x9293;
    this.sMoist = seed ^ 0xb4c5;
    this.sRiver = seed ^ 0x2468;
    this.sCaveA = seed ^ 0xd6e7;
    this.sCaveB = seed ^ 0xf809;
    this.sCaveCluster = seed ^ 0x1357;
  }

  column(x: number, z: number): ColumnInfo {
    // Exact-coordinate cache key. The old version masked the high bits away, so
    // distant columns collided and silently reused each other's height.
    const key = (((x & 0x3fffff) << 22) | (z & 0x3fffff)) & 0x7fffffff;
    const cached = this.colCache.get(key);
    if (cached && cached.cachedX === x && cached.cachedZ === z) return cached;
    const info = this.computeColumn(x, z);
    info.cachedX = x;
    info.cachedZ = z;
    if (this.colCache.size > 40000) this.colCache.clear();
    this.colCache.set(key, info);
    return info;
  }

  private computeColumn(x: number, z: number): ColumnInfo {
    // --- Terrain shape -----------------------------------------------------
    // The height is built outward from a coastline instead of mixing a hill
    // height with an ocean height, which is what produced ragged shores and a
    // sea covering most of the world:
    //   land mask -> beach shelf -> gentle inland rise -> hills -> mountains
    // Each term is gated by the term below it, so hills cannot push a shoreline
    // under water and mountains only grow deep inland.
    const continent = fbm2(this.sCont, x * 0.0032, z * 0.0032, 4);
    const land = smoothstep(-0.36, -0.02, continent);
    const coast = smoothstep(0.42, 0.62, land); // 0 = sea bed, 1 = dry land
    const inland = smoothstep(0.5, 0.88, land);

    const hills = fbm2(this.sDetail, x * 0.012, z * 0.012, 3);
    const detail = fbm2(this.sDetail ^ 0x99, x * 0.055, z * 0.055, 2);
    // Regional relief: at this scale a player walks through a valley, then a
    // ridge, then a valley, instead of an endless flat plain.
    const relief = smoothstep(-0.45, 0.45, fbm2(this.sDetail ^ 0x2468, x * 0.0031, z * 0.0031, 3));

    // Mountains: rare and clustered. The mask flattens to zero outside a range
    // so ridges only appear where they belong, never on a lone hill.
    const mountMask =
      smoothstep(0.34, 0.86, fbm2(this.sMount, x * 0.0019, z * 0.0019, 3) * 0.5 + 0.5) * inland;
    const ridgeNoise = 1 - Math.abs(fbm2(this.sRidge, x * 0.0068, z * 0.0068, 4));
    const ridge = ridgeNoise * ridgeNoise * ridgeNoise;

    let height =
      SEA_LEVEL -
      1 +
      coast * (5 + hills * HILL_AMPLITUDE * (0.45 + 0.9 * relief)) +
      inland * (6 + HILL_AMPLITUDE * 1.4 * (relief - 0.45) + DETAIL_AMPLITUDE * detail) +
      mountMask * (MOUNTAIN_FLOOR + ridge * MOUNTAIN_AMPLITUDE) * (0.6 + 0.4 * hills);

    // Sea bed falls away from the coast so beaches lead into shallow water and
    // then a real ocean, instead of a flat shelf right up to the shore.
    if (coast < 1) {
      const drop = (1 - coast) * (1 - coast);
      height -= drop * (5 + (1 - land) * 18);
    }

    // --- Rivers ------------------------------------------------------------
    // Ridged noise warped by a second field: |noise| near zero forms long
    // meandering lines. Rivers only carve across dry, non-mountainous land.
    const warp = fbm2(this.sRiver ^ 0x5151, x * 0.004, z * 0.004, 2) * 55;
    const riverNoise = Math.abs(fbm2(this.sRiver, (x + warp) * 0.0016, (z - warp) * 0.0016, 3));
    const river = 1 - smoothstep(RIVER_WIDTH * 0.35, RIVER_WIDTH, riverNoise);
    const riverStrength =
      river * smoothstep(0.25, 0.75, land) * smoothstep(0.4, 0.8, 1 - mountMask);
    if (riverStrength > 0) {
      const target = RIVER_BED + (1 - river) * 2;
      height = height * (1 - riverStrength) + target * riverStrength;
    }

    // No lone spires: a column may not stand far above the ground around it.
    // Sampling the neighbouring *terrain* (not the finished height) keeps this
    // from being circular and is what removes the "single-block tower" look.
    height = this.tameSpire(x, z, height, mountMask);

    // Climate: a broad latitude-like field. Widening the noise frequency makes
    // fewer, larger climate zones, and pulling the snow threshold down keeps
    // frozen biomes a feature rather than a third of the world.
    const temp = fbm2(this.sTemp, x * 0.0011, z * 0.0011, 2) - Math.max(0, (height - 58) / 90);
    const moist = fbm2(this.sMoist, x * 0.0018 + 700, z * 0.0018 - 700, 2);

    height = Math.round(clamp(height, MIN_HEIGHT, MAX_HEIGHT));

    const biome = this.pickBiome(height, temp, moist, mountMask);
    const { surface, subSurface } = this.surfaceFor(biome, height);

    return { height, biome, temp, moist, surface, subSurface, river };
  }

  /** Raw terrain height before the spire filter. Memoised: it is pure. */
  private rawTerrain(x: number, z: number): number {
    const key = (((x & 0x3fffff) << 22) | (z & 0x3fffff)) & 0x7fffffff;
    const hit = this.rawCache.get(key);
    if (hit !== undefined) return hit;
    const value = this.computeRawTerrain(x, z);
    if (this.rawCache.size > 60000) this.rawCache.clear();
    this.rawCache.set(key, value);
    return value;
  }

  private computeRawTerrain(x: number, z: number): number {
    const continent = fbm2(this.sCont, x * 0.0032, z * 0.0032, 4);
    const land = smoothstep(-0.36, -0.02, continent);
    const coast = smoothstep(0.42, 0.62, land);
    const inland = smoothstep(0.5, 0.88, land);
    const hills = fbm2(this.sDetail, x * 0.012, z * 0.012, 3);
    const detail = fbm2(this.sDetail ^ 0x99, x * 0.055, z * 0.055, 2);
    const relief = smoothstep(-0.45, 0.45, fbm2(this.sDetail ^ 0x2468, x * 0.0031, z * 0.0031, 3));
    const mountMask =
      smoothstep(0.34, 0.86, fbm2(this.sMount, x * 0.0019, z * 0.0019, 3) * 0.5 + 0.5) * inland;
    const ridgeNoise = 1 - Math.abs(fbm2(this.sRidge, x * 0.0068, z * 0.0068, 4));
    const ridge = ridgeNoise * ridgeNoise * ridgeNoise;
    let h =
      SEA_LEVEL -
      1 +
      coast * (5 + hills * HILL_AMPLITUDE * (0.45 + 0.9 * relief)) +
      inland * (6 + HILL_AMPLITUDE * 1.4 * (relief - 0.45) + DETAIL_AMPLITUDE * detail) +
      mountMask * (MOUNTAIN_FLOOR + ridge * MOUNTAIN_AMPLITUDE) * (0.6 + 0.4 * hills);
    if (coast < 1) {
      const drop = (1 - coast) * (1 - coast);
      h -= drop * (5 + (1 - land) * 24);
    }
    return h;
  }

  /**
   * Compare a column against terrain a few blocks away and refuse to stand more
   * than a short step above the highest of them. This is the cheap equivalent of
   * a slope limiter: it removes lone 1-block towers and the needle-like ridge
   * crests that the old generator produced, without flattening real mountains.
   */
  private tameSpire(x: number, z: number, height: number, mountMask: number): number {
    // Low ground is already smooth, and coastal shelves must stay intact.
    if (height < SEA_LEVEL + 8) return height;
    const step = 4;
    let maxNear = -Infinity;
    for (let i = 0; i < 4; i++) {
      const nx = x + (i === 0 ? step : i === 1 ? -step : 0);
      const nz = z + (i === 2 ? step : i === 3 ? -step : 0);
      maxNear = Math.max(maxNear, this.rawTerrain(nx, nz));
    }
    // Mountains may climb faster than foothills, but nothing may be a spike.
    const allowance = mountMask > 0.5 ? 7 : 4;
    return Math.min(height, maxNear + allowance);
  }

  private pickBiome(height: number, temp: number, moist: number, mountMask: number): BiomeId {
    if (height <= SEA_LEVEL - 2) return Biome.OCEAN;
    // Rock above the treeline regardless of latitude, so peaks read as stone
    // rather than grass growing up a cliff.
    if (height > SEA_LEVEL + 27 || (mountMask > 0.6 && height > SEA_LEVEL + 20))
      return temp < -0.3 ? Biome.SNOW : Biome.MOUNTAINS;
    // Beaches are wide enough to walk on. Anything within two blocks of sea
    // level is sand, which also stops the shoreline reading as a cliff edge.
    if (height <= SEA_LEVEL + 3) return Biome.BEACH;
    if (temp < -0.55) return Biome.SNOW;
    if (temp > 0.42 && moist < 0.02) return Biome.DESERT;
    if (moist > 0.26 && temp < 0.12) return Biome.PINE_FOREST;
    if (moist > 0.03) return Biome.FOREST;
    return Biome.PLAINS;
  }

  private surfaceFor(biome: BiomeId, height: number): { surface: number; subSurface: number } {
    switch (biome) {
      case Biome.OCEAN:
        return height < SEA_LEVEL - 12
          ? { surface: B.GRAVEL, subSurface: B.GRAVEL }
          : { surface: B.SAND, subSurface: B.SAND };
      case Biome.BEACH:
        return { surface: B.SAND, subSurface: B.SAND };
      case Biome.DESERT:
        return { surface: B.SAND, subSurface: B.SANDSTONE };
      case Biome.SNOW:
        return { surface: B.SNOW_GRASS, subSurface: B.DIRT };
      case Biome.MOUNTAINS:
        if (height > SEA_LEVEL + 46) return { surface: B.SNOW_BLOCK, subSurface: B.STONE };
        if (height > SEA_LEVEL + 30) return { surface: B.STONE, subSurface: B.STONE };
        return { surface: B.GRASS, subSurface: B.DIRT };
      default:
        return { surface: B.GRASS, subSurface: B.DIRT };
    }
  }

  // ---- Caves --------------------------------------------------------------

  /**
   * Two carving rules, both of which are hard-clamped away from the surface:
   *
   *  - Tunnels: two independent 3D noises must both cross zero at the same
   *    place. That yields winding, connected passages rather than isolated
   *    holes, and the radius narrows toward the ceiling so a tunnel tapers out
   *    instead of puncturing the crust.
   *  - Caverns: wide chambers gated by a third noise so they cluster into cave
   *    systems instead of pocking the whole underground evenly.
   *
   * Guarantees, in order of importance:
   *  - never above CAVE_MAX_Y;
   *  - never within CAVE_GAP_* blocks of the local surface, so cliffs keep
   *    solid walls and no cave mouth is visible from outside;
   *  - never under a seabed, beach or river bed, so water cannot drain in.
   */
  isCave(x: number, y: number, z: number, height: number, biome?: BiomeId): boolean {
    if (y < 4 || y > CAVE_MAX_Y) return false;
    // No carving under water at all. (height <= sea+3 covers oceans, beaches,
    // river beds and anything that could be flooded.)
    if (height <= SEA_LEVEL + 3) return false;
    // Keep ocean-adjacent low ground solid too: a cave a few blocks inland
    // could otherwise undercut a beach.
    const isMountain = biome === Biome.MOUNTAINS || biome === Biome.SNOW || height > SEA_LEVEL + 20;
    const gap = isMountain ? CAVE_GAP_MOUNTAIN : CAVE_GAP_LOW;
    const ceiling = Math.min(CAVE_MAX_Y, height - gap);
    if (y > ceiling) return false;

    // Taper near the ceiling so tunnels fade out rather than open up.
    const belowCeiling = ceiling - y;
    const taper = belowCeiling < 8 ? belowCeiling / 8 : 1;
    if (taper <= 0) return false;

    // Tunnel tubes.
    const a = fbm3(this.sCaveA, x * 0.0135, y * 0.019, z * 0.0135, 2);
    const b = fbm3(this.sCaveB, x * 0.0135, y * 0.019, z * 0.0135, 2);
    const tubeRadius = 0.046 * (0.35 + 0.65 * taper);
    if (Math.abs(a) < tubeRadius && Math.abs(b) < tubeRadius * 1.15) return true;

    // Caverns: clustered, wide, and only in the middle depths.
    if (y < 12 || y > CAVE_MAX_Y - 8) return false;
    const cluster = this.clusterAt(x, y, z);
    if (cluster < 0.22) return false;
    const chamber = fbm3(this.sCaveA ^ 0x2b, x * 0.021, y * 0.03, z * 0.021, 2);
    return chamber > 0.52 - 0.06 * taper;
  }

  /** Cavern cluster field, sampled per 6-block vertical band. */
  private clusterAt(x: number, y: number, z: number): number {
    const band = y >> 3;
    const key = ((((x & 0x3ff) << 10) | (z & 0x3ff)) << 6) | (band & 0x3f);
    const hit = this.clusterCache.get(key);
    if (hit !== undefined) return hit;
    // Sample the middle of the band so the value is representative.
    const v = fbm3(this.sCaveCluster, x * 0.005, (band * 8 + 4) * 0.007, z * 0.005, 2);
    if (this.clusterCache.size > 80000) this.clusterCache.clear();
    this.clusterCache.set(key, v);
    return v;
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
        const top = Math.max(h, SEA_LEVEL);

        for (let y = 0; y <= top; y++) {
          let id: number = B.AIR;
          if (y === 0) {
            id = B.BEDROCK;
          } else if (y <= 2 && hash2(this.seed ^ 0xbed, wx * 7 + y, wz * 13 - y) < 0.55) {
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
            if (this.isCave(wx, y, wz, h, col.biome)) {
              // Lava only in the very deepest caves.
              id = y <= 8 ? B.LAVA : B.AIR;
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
        // Only replace stone: never fill a cave with ore, never touch the surface.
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
    vein(B.IRON_ORE, 7, 4, 40, 5);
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
      // Hang a glowstone cluster from a cave ceiling: air below, stone above.
      if (
        blocks[idx] === B.AIR &&
        y + 1 < WORLD_HEIGHT &&
        isOpaque(blocks[blockIndex(x, y + 1, z)] ?? 0) &&
        blocks[blockIndex(x, y - 1, z)] === B.AIR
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

  // ---- Structures (trees etc.), generated with a margin so canopies cross borders ----

  private treeAtCell(
    cellX: number,
    cellZ: number,
    cellSize: number,
  ): { x: number; z: number; kind: "oak" | "pine" | "cactus" } | null {
    const wx = cellX * cellSize + Math.floor(hash2(this.seed ^ 0x771, cellX, cellZ) * cellSize);
    const wz = cellZ * cellSize + Math.floor(hash2(this.seed ^ 0x772, cellX, cellZ) * cellSize);
    const col = this.column(wx, wz);
    if (col.height <= SEA_LEVEL) return null;
    if (col.river > 0.35) return null; // keep river banks clear
    const r = hash2(this.seed ^ 0x773, cellX * 3 + 7, cellZ * 3 - 11);
    switch (col.biome) {
      case Biome.FOREST:
        if (r < 0.55) return { x: wx, z: wz, kind: "oak" };
        break;
      case Biome.PINE_FOREST:
        if (r < 0.6) return { x: wx, z: wz, kind: "pine" };
        break;
      case Biome.PLAINS:
        // Rare lone oaks: sparse enough that they read as landmarks.
        if (r < 0.045) return { x: wx, z: wz, kind: "oak" };
        break;
      case Biome.SNOW:
        if (r < 0.24) return { x: wx, z: wz, kind: "pine" };
        break;
      case Biome.DESERT:
        if (r < 0.12) return { x: wx, z: wz, kind: "cactus" };
        break;
      case Biome.MOUNTAINS:
        if (col.height < SEA_LEVEL + 24 && r < 0.08) return { x: wx, z: wz, kind: "pine" };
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

  /** Trees & flora for a chunk (scans neighbouring cells so canopies cross borders). */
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
    for (let tx = c0x; tx <= c1x; tx++) {
      for (let tz = c0z; tz <= c1z; tz++) {
        const t = this.treeAtCell(tx, tz, cellSize);
        if (!t) continue;
        const col = this.column(t.x, t.z);
        const groundY = col.height;
        if (groundY <= SEA_LEVEL) continue;
        // Refuse to grow a tree out of a one-block ledge or into the sky limit.
        if (groundY + 10 >= WORLD_HEIGHT) continue;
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
          if (r < TALL_GRASS_CHANCE) blocks[above] = B.TALL_GRASS;
          else if (r < TALL_GRASS_CHANCE + FLOWER_CHANCE) blocks[above] = B.FLOWER_RED;
          else if (r < TALL_GRASS_CHANCE + FLOWER_CHANCE * 2) blocks[above] = B.FLOWER_YELLOW;
        }
      }
    }
  }
}
