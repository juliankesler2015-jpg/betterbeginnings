// Quality gates for world generation.
//
// These assert the properties that make the world look intentional rather than
// broken. They are the checks that caught the three artifacts a previous
// generator produced: caves opening onto the surface, sheer-sided plateaus with
// lone soil towers, and a climate distribution that buried the world in snow.
//
// Each test measures a property over a real generated chunk area (not just the
// noise functions) so it exercises the same code the game runs.

import { describe, expect, it } from "vitest";
import { B } from "@/game/blocks";
import {
  blockIndex,
  CHUNK_AREA,
  CHUNK_SIZE,
  CHUNK_VOLUME,
  SEA_LEVEL,
  WORLD_HEIGHT,
} from "@/game/constants";
import { World } from "@/game/world";
import { Biome, WorldGen } from "@/game/worldgen";

/** Blocks that are walk-through decoration: they never seal a hole. */
const DECOR = new Set<number>([
  B.TALL_GRASS,
  B.FLOWER_RED,
  B.FLOWER_YELLOW,
  B.LEAVES_OAK,
  B.LEAVES_PINE,
  B.LOG_OAK,
  B.LOG_PINE,
  B.CACTUS,
]);

interface Exposure {
  /** Columns where air reachable from the sky sits below the column's top block. */
  exposed: number;
  /** deepest reachable air below a surface, in blocks */
  deepest: number;
}

/**
 * Flood fill from the sky through air, then look down each column: any
 * reachable air cell below that column's topmost solid block is a hole in the
 * crust. This is the only measurement that catches a cave opening sideways out
 * of a cliff, because such an opening is invisible in a top-down height map.
 */
function measureExposure(w: World, chunkRadius: number): Exposure {
  for (let cx = -chunkRadius; cx <= chunkRadius; cx++) {
    for (let cz = -chunkRadius; cz <= chunkRadius; cz++) w.generateChunk(cx, cz);
  }
  const size = (chunkRadius * 2 + 1) * CHUNK_SIZE;
  const x0 = -chunkRadius * CHUNK_SIZE;
  const z0 = -chunkRadius * CHUNK_SIZE;
  const at = (x: number, y: number, z: number) => (y * size + (z - z0)) * size + (x - x0);

  const air = new Uint8Array(size * size * WORLD_HEIGHT);
  const top = new Int16Array(size * size);
  for (let x = x0; x < x0 + size; x++) {
    for (let z = z0; z < z0 + size; z++) {
      let highest = 0;
      for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
        const id = w.getBlock(x, y, z);
        if (id === B.AIR) air[at(x, y, z)] = 1;
        else if (DECOR.has(id)) continue;
        else {
          highest = y;
          break;
        }
      }
      top[(z - z0) * size + (x - x0)] = highest;
    }
  }

  const seen = new Uint8Array(air.length);
  const queue = new Int32Array(air.length);
  let head = 0;
  let tail = 0;
  for (let x = x0; x < x0 + size; x++) {
    for (let z = z0; z < z0 + size; z++) {
      const i = at(x, WORLD_HEIGHT - 1, z);
      if (air[i] && !seen[i]) {
        seen[i] = 1;
        queue[tail++] = i;
      }
    }
  }
  const emit = (x: number, y: number, z: number) => {
    if (x < x0 || x >= x0 + size || z < z0 || z >= z0 + size || y < 0 || y >= WORLD_HEIGHT)
      return 0;
    const i = at(x, y, z);
    if (!air[i] || seen[i]) return 0;
    seen[i] = 1;
    queue[tail++] = i;
    return 1;
  };
  while (head < tail) {
    const i = queue[head++]!;
    const y = Math.floor(i / (size * size));
    const rem = i - y * size * size;
    const z = Math.floor(rem / size) + z0;
    const x = (rem % size) + x0;
    for (let dy = -1; dy <= 1; dy++) {
      if (dy !== 0) {
        emit(x, y + dy, z);
        continue;
      }
      for (let d = -1; d <= 1; d += 2) {
        emit(x + d, y, z);
        emit(x, y, z + d);
      }
    }
  }

  let exposed = 0;
  let deepest = 0;
  for (let x = x0; x < x0 + size; x++) {
    for (let z = z0; z < z0 + size; z++) {
      const highest = top[(z - z0) * size + (x - x0)]!;
      for (let y = highest - 1; y > 0; y--) {
        if (seen[at(x, y, z)]) {
          exposed++;
          deepest = Math.max(deepest, highest - y);
          break;
        }
      }
    }
  }
  return { exposed, deepest };
}

describe("world generation quality", () => {
  it("never leaves a cave open to the surface", () => {
    for (const seed of [4242, 777]) {
      const { exposed, deepest } = measureExposure(new World(seed), 2);
      // Zero tolerance: one such hole is the bug the player notices first,
      // whether it is a pit in a field or a gape in a mountain wall.
      expect(exposed, `seed ${seed} has ${exposed} exposed cave mouths`).toBe(0);
      expect(deepest).toBe(0);
    }
  });

  /**
   * The direct measurement of a hole in the crust: for every land column, how
   * many solid blocks sit between the top of the ground and the first cave
   * below it. A generator that lets caves reach the surface scores 1 here,
   * which is exactly the "gaping hole in the hillside" the player sees.
   */
  it("keeps a solid roof of rock over every cave", () => {
    for (const seed of [4242, 777]) {
      const w = new World(seed);
      const radius = 3;
      for (let cx = -radius; cx <= radius; cx++) {
        for (let cz = -radius; cz <= radius; cz++) w.generateChunk(cx, cz);
      }
      let thinnest = Infinity;
      let thinnestAt = { x: 0, z: 0 };
      const span = radius * CHUNK_SIZE;
      for (let x = -span; x < span; x += 2) {
        for (let z = -span; z < span; z += 2) {
          if (w.heightAt(x, z) <= SEA_LEVEL + 3) continue;
          let top = 0;
          for (let y = WORLD_HEIGHT - 1; y > 0; y--) {
            const id = w.getBlock(x, y, z);
            if (id !== B.AIR && !DECOR.has(id)) {
              top = y;
              break;
            }
          }
          for (let y = top - 1; y > 3; y--) {
            if (w.getBlock(x, y, z) === B.AIR) {
              if (top - y < thinnest) {
                thinnest = top - y;
                thinnestAt = { x, z };
              }
              break;
            }
          }
        }
      }
      expect(
        thinnest,
        `seed ${seed} has only ${thinnest} block(s) of roof at ${thinnestAt.x},${thinnestAt.z}`,
      ).toBeGreaterThanOrEqual(8);
    }
  });

  it("never carves caves under water", () => {
    const gen = new WorldGen(4242);
    for (let x = -200; x < 200; x += 2) {
      for (let z = -200; z < 200; z += 2) {
        const col = gen.column(x, z);
        if (col.height > SEA_LEVEL + 3) continue;
        for (let y = 4; y <= SEA_LEVEL + 3; y++) {
          expect(gen.isCave(x, y, z, col.height, col.biome)).toBe(false);
        }
      }
    }
  });

  it("has no lone spikes or soil towers", () => {
    const gen = new WorldGen(4242);
    const N = 80;
    const heights: number[][] = [];
    for (let i = 0; i < N; i++) {
      const row: number[] = [];
      for (let j = 0; j < N; j++) row.push(gen.column(i * 2 - 80, j * 2 - 80).height);
      heights.push(row);
    }
    let worst = 0;
    for (let i = 1; i < N - 1; i++) {
      for (let j = 1; j < N - 1; j++) {
        let highestNeighbour = 0;
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [-1, -1],
          [1, -1],
          [-1, 1],
        ] as const) {
          highestNeighbour = Math.max(highestNeighbour, heights[i + di]![j + dj]!);
        }
        worst = Math.max(worst, heights[i]![j]! - highestNeighbour);
      }
    }
    // A column may stand a short step above its neighbours (that is a ridge),
    // but never a tower: anything near the old +40 spikes reads as a bug.
    expect(worst).toBeLessThanOrEqual(8);
  });

  it("spreads biomes across the world instead of one dominant climate", () => {
    const gen = new WorldGen(4242);
    const counts = new Map<number, number>();
    let total = 0;
    for (let x = -1200; x < 1200; x += 11) {
      for (let z = -1200; z < 1200; z += 11) {
        const b = gen.column(x, z).biome;
        counts.set(b, (counts.get(b) ?? 0) + 1);
        total++;
      }
    }
    const share = (b: number) => (counts.get(b) ?? 0) / total;
    // All three of these were either absent or dominant in the old generator.
    expect(share(Biome.OCEAN)).toBeGreaterThan(0.08);
    expect(share(Biome.OCEAN)).toBeLessThan(0.45);
    expect(share(Biome.BEACH)).toBeGreaterThan(0.01);
    expect(share(Biome.PLAINS)).toBeGreaterThan(0.1);
    expect(share(Biome.SNOW)).toBeLessThan(0.25);
    // Every biome type must be reachable somewhere in this area except the
    // rarest two, which are checked loosely.
    expect(counts.size).toBeGreaterThanOrEqual(6);
  });

  it("keeps meadow flowers and tall grass sparse", () => {
    const gen = new WorldGen(4242);
    let grassColumns = 0;
    let tallGrass = 0;
    let flowers = 0;

    // Sample enough neighboring chunks for a stable flora ratio without needing
    // a full World (and its lighting pass).
    for (let cx = -4; cx < 4; cx++) {
      for (let cz = -4; cz < 4; cz++) {
        const blocks = new Uint8Array(CHUNK_VOLUME);
        const biomes = new Uint8Array(CHUNK_AREA);
        const heights = new Uint8Array(CHUNK_AREA);
        gen.generateChunkTerrain(cx, cz, blocks, biomes, heights);
        gen.generateStructures(cx, cz, blocks, heights, biomes);

        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            const h = heights[lz * CHUNK_SIZE + lx]!;
            if (blocks[blockIndex(lx, h, lz)] !== B.GRASS) continue;
            grassColumns++;
            const above = blocks[blockIndex(lx, h + 1, lz)];
            if (above === B.TALL_GRASS) tallGrass++;
            if (above === B.FLOWER_RED || above === B.FLOWER_YELLOW) flowers++;
          }
        }
      }
    }

    expect(grassColumns).toBeGreaterThan(100);
    expect(tallGrass).toBeGreaterThan(0);
    expect(flowers).toBeGreaterThan(0);
    expect(tallGrass / grassColumns).toBeLessThan(0.08);
    expect(flowers / grassColumns).toBeLessThan(0.02);
  });

  it("keeps the ocean deep enough to read as ocean", () => {
    const gen = new WorldGen(4242);
    let deepest = 0;
    for (let x = -800; x < 800; x += 6) {
      for (let z = -800; z < 800; z += 6) {
        deepest = Math.min(deepest, gen.column(x, z).height - SEA_LEVEL);
      }
    }
    expect(deepest).toBeLessThanOrEqual(-15);
  });

  it("is deterministic per seed and different between seeds", () => {
    const a1 = new WorldGen(99).column(37, -84);
    const a2 = new WorldGen(99).column(37, -84);
    const b = new WorldGen(100).column(37, -84);
    expect(a1).toEqual(a2);
    expect(a1.height).not.toBe(b.height);
  });

  it("caches columns without collapsing distinct coordinates", () => {
    const gen = new WorldGen(4242);
    // Coordinates that differ only in high bits must not share a cache entry.
    const near = gen.column(5, 5);
    const far = gen.column(5, 5 + (1 << 21));
    expect(near).not.toBe(far);
    expect(gen.column(5, 5)).toBe(near);
  });
});
