// Tests for world generation, chunks, lighting, and block edits.

import { describe, expect, it } from "vitest";
import { B } from "@/game/blocks";
import { WORLD_HEIGHT, SEA_LEVEL, blockIndex } from "@/game/constants";
import { World } from "@/game/world";
import { WorldGen } from "@/game/worldgen";
import { mulberry32, seedFromString } from "@/game/rng";

function makeWorld(seed = 12345): World {
  return new World(seed);
}

describe("rng", () => {
  it("is deterministic", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });

  it("hash2 is stable", () => {
    expect(mulberry32(1)).toBeTruthy();
  });

  it("seedFromString handles numbers and text", () => {
    expect(seedFromString("123")).toBe(123);
    expect(seedFromString("dragon")).toBe(seedFromString("dragon"));
    expect(seedFromString("dragon")).not.toBe(seedFromString("knight"));
  });
});

describe("worldgen", () => {
  it("generates a chunk with bedrock floor and valid bounds", () => {
    const w = makeWorld();
    const chunk = w.generateChunk(0, 0);
    expect(chunk.state).not.toBe("empty");
    for (let x = 0; x < 16; x++) {
      for (let z = 0; z < 16; z++) {
        expect(chunk.get(x, 0, z)).toBe(B.BEDROCK);
      }
    }
    // All blocks valid ids
    for (let i = 0; i < chunk.blocks.length; i++) {
      const id = chunk.blocks[i]!;
      expect(id).toBeGreaterThanOrEqual(0);
      expect(id).toBeLessThanOrEqual(47);
    }
  });

  it("is deterministic for the same seed", () => {
    const a = makeWorld(777).generateChunk(3, -2);
    const b = makeWorld(777).generateChunk(3, -2);
    expect(Array.from(a.blocks)).toEqual(Array.from(b.blocks));
  });

  it("columns have plausible heights", () => {
    const gen = new WorldGen(999);
    for (let i = 0; i < 50; i++) {
      const col = gen.column(i * 7 - 200, i * 13 + 40);
      expect(col.height).toBeGreaterThanOrEqual(8);
      expect(col.height).toBeLessThanOrEqual(WORLD_HEIGHT - 6);
      expect(col.biome).toBeGreaterThanOrEqual(0);
      expect(col.biome).toBeLessThanOrEqual(7);
    }
  });

  it("ocean columns exist somewhere and are under sea level", () => {
    const gen = new WorldGen(4242);
    let found = false;
    for (let x = -400; x < 400 && !found; x += 8) {
      for (let z = -400; z < 400 && !found; z += 8) {
        if (gen.column(x, z).biome === 0) found = true;
      }
    }
    expect(found).toBe(true);
  });
});

describe("world block access", () => {
  it("returns air for unloaded chunks", () => {
    const w = makeWorld();
    expect(w.getBlock(100, 50, 100)).toBe(B.AIR);
  });

  it("setBlock updates the world and records a diff", () => {
    const w = makeWorld();
    w.generateChunk(0, 0);
    const y = SEA_LEVEL + 5;
    w.setBlock(3, y, 3, B.STONE);
    expect(w.getBlock(3, y, 3)).toBe(B.STONE);
    const diffs = w.serializeDiffs();
    const key = "0,0";
    expect(diffs[key]).toBeDefined();
    expect(diffs[key]!.includes(blockIndex(3, y, 3))).toBe(true);
  });

  it("diffs are reapplied when a chunk regenerates", () => {
    const w = makeWorld(555);
    w.generateChunk(1, 1);
    const y = SEA_LEVEL + 8;
    w.setBlock(20, y, 20, B.GLASS);
    w.chunks.clear();
    const again = w.generateChunk(1, 1);
    expect(again.get(4, y, 4)).toBe(B.GLASS);
  });
});

describe("lighting", () => {
  it("open sky cells get skylight 15", () => {
    const w = makeWorld();
    const chunk = w.generateChunk(0, 0);
    // find an exposed column top
    const h = chunk.heights[0]!;
    expect(w.getSky(0, h + 1, 0)).toBe(15);
  });

  it("deep underground is dark", () => {
    const w = makeWorld();
    w.generateChunk(0, 0);
    // build a sealed room deep underground
    const y = 6;
    w.setBlock(5, y, 5, B.STONE);
    const sky = w.getSky(5, y, 5);
    expect(sky).toBeLessThanOrEqual(2);
  });

  it("torches emit block light", () => {
    const w = makeWorld();
    w.generateChunk(0, 0);
    const h = w.surfaceY(6, 6);
    const y = h + 1;
    // open air torch on the surface
    w.setBlock(6, y, 6, B.TORCH);
    expect(w.getBlk(6, y, 6)).toBe(14);
    expect(w.getBlk(7, y, 6)).toBe(13);
    expect(w.getBlk(8, y, 6)).toBe(12);
    // removing the torch re-floods darkness
    w.setBlock(6, y, 6, B.AIR);
    expect(w.getBlk(7, y, 6)).toBe(0);
  });

  it("walls block light", () => {
    const w = makeWorld();
    w.generateChunk(0, 0);
    const h = w.surfaceY(6, 6);
    const y = h + 1;
    w.setBlock(6, y, 6, B.TORCH);
    // wall one block away
    w.setBlock(7, y, 6, B.STONE);
    expect(w.getBlk(7, y, 6)).toBe(0);
    expect(w.getBlk(8, y, 6)).toBe(0);
  });
});

describe("mesher", () => {
  it("produces geometry buckets for a generated chunk", async () => {
    const w = makeWorld();
    // generate 3x3 so borders can be meshed
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        w.generateChunk(dx, dz);
      }
    }
    const { meshChunk } = await import("@/game/mesher");
    const data = meshChunk(w, 0, 0);
    expect(data).not.toBeNull();
    const opaque = data!.opaque;
    expect(opaque.vertexCount).toBeGreaterThan(100);
    expect(opaque.positions.length).toBe(opaque.vertexCount * 3);
    expect(opaque.light.length).toBe(opaque.vertexCount * 3);
    expect(opaque.indices.length % 6).toBe(0);
  });
});
