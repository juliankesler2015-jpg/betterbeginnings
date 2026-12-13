// World: chunk lifecycle (generate → light → mesh), block get/set with light
// updates, block-change diffs for persistence, and random ticks.

import { B, blockDef } from "./blocks";
import { Chunk } from "./chunk";
import { CHUNK_SIZE, WORLD_HEIGHT, SEA_LEVEL, chunkKey, blockIndex, floorDiv } from "./constants";
import {
  initChunkBlockLight,
  initChunkSkyLight,
  onBlockLightChanged,
  relightRegion,
} from "./lighting";
import { meshChunk, bucketToGeometry } from "./mesher";
import { WorldGen } from "./worldgen";
import type { BiomeId } from "./worldgen";
import { hash2, mulberry32 } from "./rng";
import { clamp } from "./math";

export interface BlockEdit {
  x: number;
  y: number;
  z: number;
  id: number;
}

export class World {
  readonly gen: WorldGen;
  readonly chunks = new Map<string, Chunk>();
  /** Chunk edits (index → block id) for persistence. */
  readonly diffs = new Map<string, Map<number, number>>();
  /** Shared scene objects. The renderer registers callbacks. */
  onChunkMeshed: ((chunk: Chunk) => void) | null = null;
  onChunkUnloaded: ((chunk: Chunk) => void) | null = null;

  private meshDirty = new Set<string>();
  private genQueue: Array<{ cx: number; cz: number; d: number }> = [];

  constructor(seed: number) {
    this.gen = new WorldGen(seed);
  }

  // ---- Chunk access ----

  chunkAt(cx: number, cz: number): Chunk | undefined {
    return this.chunks.get(chunkKey(cx, cz));
  }

  getBlock(x: number, y: number, z: number): number {
    if (y < 0 || y >= WORLD_HEIGHT) return B.AIR;
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c || c.state === "empty") return B.AIR;
    return c.get(x & 15, y, z & 15);
  }

  getBlockOr(x: number, y: number, z: number, fallback: number): number {
    if (y < 0) return fallback;
    if (y >= WORLD_HEIGHT) return B.AIR;
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c || c.state === "empty") return fallback;
    return c.get(x & 15, y, z & 15);
  }

  getSky(x: number, y: number, z: number): number {
    if (y >= WORLD_HEIGHT) return 15;
    if (y < 0) return 0;
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c || c.state === "empty") return 15;
    return c.getSky(x & 15, y, z & 15);
  }

  setSky(x: number, y: number, z: number, v: number): void {
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c) return;
    c.setSky(x & 15, y, z & 15, v);
  }

  getBlk(x: number, y: number, z: number): number {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c || c.state === "empty") return 0;
    return c.getBlk(x & 15, y, z & 15);
  }

  setBlk(x: number, y: number, z: number, v: number): void {
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c) return;
    c.setBlk(x & 15, y, z & 15, v);
  }

  /** Combined light 0..15 as seen by the renderer. */
  lightAt(x: number, y: number, z: number, dayFactor: number): number {
    const sky = (this.getSky(x, y, z) / 15) * dayFactor;
    const blk = this.getBlk(x, y, z) / 15;
    return Math.max(sky, blk);
  }

  markMeshDirtyAt(x: number, y: number, z: number): void {
    const cx = x >> 4;
    const cz = z >> 4;
    this.meshDirty.add(chunkKey(cx, cz));
    const lx = x & 15;
    const lz = z & 15;
    if (lx === 0) this.meshDirty.add(chunkKey(cx - 1, cz));
    if (lx === 15) this.meshDirty.add(chunkKey(cx + 1, cz));
    if (lz === 0) this.meshDirty.add(chunkKey(cx, cz - 1));
    if (lz === 15) this.meshDirty.add(chunkKey(cx, cz + 1));
  }

  markChunkDirty(cx: number, cz: number): void {
    this.meshDirty.add(chunkKey(cx, cz));
  }

  // ---- Chunk generation ----

  ensureChunk(cx: number, cz: number): Chunk {
    const key = chunkKey(cx, cz);
    let c = this.chunks.get(key);
    if (c) return c;
    c = new Chunk(cx, cz);
    this.chunks.set(key, c);
    c.state = "empty";
    return c;
  }

  generateChunk(cx: number, cz: number): Chunk {
    const c = this.ensureChunk(cx, cz);
    if (c.state !== "empty") return c;
    this.gen.generateChunkTerrain(cx, cz, c.blocks, c.biomes, c.heights);
    this.gen.generateStructures(cx, cz, c.blocks, c.heights, c.biomes);
    // Recompute heights (trees may have raised them)
    this.recomputeHeights(c);
    // Apply saved diffs
    const diff = this.diffs.get(chunkKey(cx, cz));
    if (diff) {
      for (const [idx, id] of diff) {
        c.blocks[idx] = id;
      }
      this.recomputeHeights(c);
    }
    c.state = "generated";
    initChunkSkyLight(this, c);
    initChunkBlockLight(this, c);
    this.markChunkDirty(cx, cz);
    // Neighbors need remesh (their border faces may now be visible)
    this.markChunkDirty(cx - 1, cz);
    this.markChunkDirty(cx + 1, cz);
    this.markChunkDirty(cx, cz - 1);
    this.markChunkDirty(cx, cz + 1);
    return c;
  }

  private recomputeHeights(c: Chunk): void {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        let h = 0;
        for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
          if (c.get(lx, y, lz) !== B.AIR) {
            h = y;
            break;
          }
        }
        c.heights[lz * CHUNK_SIZE + lx] = h;
      }
    }
  }

  updateHeightsAt(x: number, z: number): void {
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c) return;
    const lx = x & 15;
    const lz = z & 15;
    let h = 0;
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      if (c.get(lx, y, lz) !== B.AIR) {
        h = y;
        break;
      }
    }
    c.heights[lz * CHUNK_SIZE + lx] = h;
  }

  heightAt(x: number, z: number): number {
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c) return SEA_LEVEL;
    return c.heights[(z & 15) * CHUNK_SIZE + (x & 15)] ?? SEA_LEVEL;
  }

  biomeAt(x: number, z: number): BiomeId {
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c || c.state === "empty") return this.gen.column(x, z).biome;
    return c.biomeAt(x & 15, z & 15);
  }

  // ---- Block set ----

  setBlock(x: number, y: number, z: number, id: number, record = true): boolean {
    if (y < 0 || y >= WORLD_HEIGHT) return false;
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c || c.state === "empty") return false;
    const lx = x & 15;
    const lz = z & 15;
    const oldId = c.get(lx, y, lz);
    if (oldId === id) return false;
    c.set(lx, y, lz, id);
    if (record) {
      const key = chunkKey(x >> 4, z >> 4);
      let diff = this.diffs.get(key);
      if (!diff) {
        diff = new Map();
        this.diffs.set(key, diff);
      }
      diff.set(blockIndex(lx, y, lz), id);
    }
    onBlockLightChanged(this, x, y, z, oldId, id);
    this.updateHeightsAt(x, z);
    this.markMeshDirtyAt(x, y, z);
    return true;
  }

  /** Batch set (explosions, tree growth). Efficient: single relight for the region. */
  setBlocksBatch(edits: BlockEdit[], record = true): void {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const e of edits) {
      const c = this.chunks.get(chunkKey(e.x >> 4, e.z >> 4));
      if (!c || c.state === "empty") continue;
      const lx = e.x & 15;
      const lz = e.z & 15;
      if (e.y < 0 || e.y >= WORLD_HEIGHT) continue;
      const idx = blockIndex(lx, e.y, lz);
      c.blocks[idx] = e.id;
      minX = Math.min(minX, e.x);
      minY = Math.min(minY, e.y);
      minZ = Math.min(minZ, e.z);
      maxX = Math.max(maxX, e.x);
      maxY = Math.max(maxY, e.y);
      maxZ = Math.max(maxZ, e.z);
      if (record) {
        const key = chunkKey(e.x >> 4, e.z >> 4);
        let diff = this.diffs.get(key);
        if (!diff) {
          diff = new Map();
          this.diffs.set(key, diff);
        }
        diff.set(idx, e.id);
      }
      this.updateHeightsAt(e.x, e.z);
    }
    if (minX === Infinity) return;
    relightRegion(this, minX - 1, minY - 1, minZ - 1, maxX + 1, maxY + 1, maxZ + 1);
    for (let cx = minX >> 4; cx <= maxX >> 4; cx++) {
      for (let cz = minZ >> 4; cz <= maxZ >> 4; cz++) {
        this.markChunkDirty(cx, cz);
      }
    }
  }

  // ---- Streaming ----

  /** Queue chunks around the player for generation, nearest first. */
  updateStreaming(px: number, pz: number, renderDistance: number): void {
    const pcx = floorDiv(Math.floor(px), CHUNK_SIZE);
    const pcz = floorDiv(Math.floor(pz), CHUNK_SIZE);
    this.genQueue.length = 0;
    for (let r = 0; r <= renderDistance + 1; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = pcx + dx;
          const cz = pcz + dz;
          const key = chunkKey(cx, cz);
          const c = this.chunks.get(key);
          if (!c || c.state === "empty") {
            this.genQueue.push({ cx, cz, d: dx * dx + dz * dz });
          }
        }
      }
    }
    // Unload far chunks
    const maxDist = renderDistance + 3;
    for (const [key, c] of this.chunks) {
      const dx = c.cx - pcx;
      const dz = c.cz - pcz;
      if (Math.abs(dx) > maxDist || Math.abs(dz) > maxDist) {
        if (this.onChunkUnloaded) this.onChunkUnloaded(c);
        c.dispose();
        this.chunks.delete(key);
        this.meshDirty.delete(key);
      }
    }
  }

  /**
   * Process generation & meshing with a per-frame time budget (ms).
   * Returns work done.
   */
  processQueues(
    px: number,
    pz: number,
    budgetMs: number,
    renderDistance: number,
  ): { generated: number; meshed: number } {
    const t0 = performance.now();
    let generated = 0;
    let meshed = 0;

    // 1. Generation (nearest first)
    this.genQueue.sort((a, b) => a.d - b.d);
    while (this.genQueue.length > 0 && performance.now() - t0 < budgetMs * 0.6) {
      const job = this.genQueue.shift();
      if (!job) break;
      this.generateChunk(job.cx, job.cz);
      generated++;
    }

    // 2. Meshing: dirty chunks that have all 4 neighbors generated
    if (this.meshDirty.size > 0) {
      const pcx = floorDiv(Math.floor(px), CHUNK_SIZE);
      const pcz = floorDiv(Math.floor(pz), CHUNK_SIZE);
      const sorted: Array<{ cx: number; cz: number; d: number }> = [];
      for (const key of this.meshDirty) {
        const [cxStr, czStr] = key.split(",");
        const cx = parseInt(cxStr!, 10);
        const cz = parseInt(czStr!, 10);
        if (Math.abs(cx - pcx) > renderDistance + 1 || Math.abs(cz - pcz) > renderDistance + 1)
          continue;
        if (!this.neighborsReady(cx, cz)) continue;
        sorted.push({ cx, cz, d: (cx - pcx) * (cx - pcx) + (cz - pcz) * (cz - pcz) });
      }
      sorted.sort((a, b) => a.d - b.d);
      for (const { cx, cz } of sorted) {
        if (performance.now() - t0 >= budgetMs) break;
        const c = this.chunks.get(chunkKey(cx, cz));
        if (!c || c.state === "empty") {
          this.meshDirty.delete(chunkKey(cx, cz));
          continue;
        }
        const data = meshChunk(this, cx, cz);
        if (data) {
          c.opaqueMesh = data.opaque;
          c.cutoutMesh = data.cutout;
          c.waterMesh = data.water;
          c.meshVersion++;
          c.meshDirty = false;
          c.state = "meshed";
          if (this.onChunkMeshed) this.onChunkMeshed(c);
        }
        this.meshDirty.delete(chunkKey(cx, cz));
        meshed++;
      }
    }
    return { generated, meshed };
  }

  private neighborsReady(cx: number, cz: number): boolean {
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const n = this.chunks.get(chunkKey(cx + dx, cz + dz));
      if (!n || n.state === "empty") return false;
    }
    return true;
  }

  /** True when the chunk containing the point is meshed. */
  isLoadedAt(x: number, z: number): boolean {
    const c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    return !!c && c.state === "meshed";
  }

  // ---- Random ticks (growth) ----

  randomTicks(n: number, px: number, pz: number, radius: number): void {
    const pcx = floorDiv(Math.floor(px), CHUNK_SIZE);
    const pcz = floorDiv(Math.floor(pz), CHUNK_SIZE);
    for (let i = 0; i < n; i++) {
      const cx =
        pcx +
        Math.floor(
          (hash2(this.gen.seed + i, Math.floor(px), Math.floor(pz)) * 2 - 1) *
            (radius / CHUNK_SIZE),
        );
      const cz =
        pcz +
        Math.floor(
          (hash2(this.gen.seed + i + 99, Math.floor(px), Math.floor(pz)) * 2 - 1) *
            (radius / CHUNK_SIZE),
        );
      const c = this.chunks.get(chunkKey(cx, cz));
      if (!c || c.state === "empty") continue;
      const lx = Math.floor(Math.random() * CHUNK_SIZE);
      const lz = Math.floor(Math.random() * CHUNK_SIZE);
      const y = Math.floor(Math.random() * WORLD_HEIGHT);
      const id = c.get(lx, y, lz);
      const wx = cx * CHUNK_SIZE + lx;
      const wz = cz * CHUNK_SIZE + lz;
      switch (id) {
        case B.WHEAT_0:
        case B.WHEAT_1:
        case B.WHEAT_2: {
          if (this.getBlk(wx, y, wz) > 0 || this.getSky(wx, y, wz) > 8) {
            this.setBlock(wx, y, wz, id + 1);
          }
          break;
        }
        case B.SAPLING_OAK:
        case B.SAPLING_PINE: {
          if (this.getSky(wx, y, wz) > 8 && Math.random() < 0.25) {
            this.growTree(wx, y, wz, id === B.SAPLING_OAK ? "oak" : "pine");
          }
          break;
        }
        case B.DIRT: {
          // Grass spreads onto exposed dirt next to grass
          if (
            this.getBlock(wx, y + 1, wz) === B.AIR &&
            this.getSky(wx, y + 1, wz) > 8 &&
            Math.random() < 0.15
          ) {
            for (const [dx, dz] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
              [1, 1],
              [-1, -1],
              [1, -1],
              [-1, 1],
            ] as const) {
              if (
                this.getBlock(wx + dx, y, wz + dz) === B.GRASS ||
                this.getBlock(wx + dx, y + 1, wz + dz) === B.GRASS
              ) {
                this.setBlock(wx, y, wz, B.GRASS);
                break;
              }
            }
          }
          break;
        }
        case B.FARMLAND: {
          // Dry out farmland with no crop
          const above = this.getBlock(wx, y + 1, wz);
          if (
            above !== B.WHEAT_0 &&
            above !== B.WHEAT_1 &&
            above !== B.WHEAT_2 &&
            above !== B.WHEAT_3
          ) {
            if (Math.random() < 0.05 && !this.hasWaterNear(wx, y, wz)) {
              this.setBlock(wx, y, wz, B.DIRT);
            }
          } else if (!this.hasWaterNear(wx, y, wz)) {
            // crop on dry farmland dies slowly
            if (Math.random() < 0.02) this.setBlock(wx, y + 1, wz, B.AIR);
          }
          break;
        }
        default:
          break;
      }
    }
  }

  private hasWaterNear(x: number, y: number, z: number): boolean {
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dy = 0; dy <= 1; dy++) {
          if (this.getBlock(x + dx, y + dy, z + dz) === B.WATER) return true;
        }
      }
    }
    return false;
  }

  growTree(x: number, y: number, z: number, kind: "oak" | "pine"): boolean {
    const edits: BlockEdit[] = [];
    const rng = mulberry32(Math.floor(Math.random() * 2147483647));
    const ground = this.getBlock(x, y - 1, z);
    if (ground !== B.GRASS && ground !== B.DIRT && ground !== B.SNOW_GRASS) return false;
    if (kind === "oak") {
      const trunk = 4 + Math.floor(rng() * 3);
      for (let i = 0; i < trunk; i++) edits.push({ x, y: y + i, z, id: B.LOG_OAK });
      const top = y + trunk;
      for (let dy = -2; dy <= 1; dy++) {
        const r = dy <= -1 ? 2 : dy === 0 ? 2 : 1;
        for (let dx = -r; dx <= r; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            if (Math.abs(dx) === r && Math.abs(dz) === r && rng() < 0.5) continue;
            if (dx === 0 && dz === 0 && dy < 1) continue;
            const tx = x + dx;
            const ty = top + dy;
            const tz = z + dz;
            if (this.getBlock(tx, ty, tz) === B.AIR)
              edits.push({ x: tx, y: ty, z: tz, id: B.LEAVES_OAK });
          }
        }
      }
      if (this.getBlock(x, top + 2, z) === B.AIR)
        edits.push({ x, y: top + 2, z, id: B.LEAVES_OAK });
    } else {
      const trunk = 6 + Math.floor(rng() * 3);
      for (let i = 0; i < trunk; i++) edits.push({ x, y: y + i, z, id: B.LOG_PINE });
      const top = y + trunk;
      let r = 2;
      for (let dy = trunk - 4; dy >= 0; dy -= 2) {
        const rr = Math.min(r + Math.floor(dy / 3), 3);
        for (let dx = -rr; dx <= rr; dx++) {
          for (let dz = -rr; dz <= rr; dz++) {
            if (Math.abs(dx) + Math.abs(dz) > rr + 1) continue;
            if (dx === 0 && dz === 0) continue;
            const tx = x + dx;
            const ty = y + dy + 2;
            const tz = z + dz;
            if (this.getBlock(tx, ty, tz) === B.AIR)
              edits.push({ x: tx, y: ty, z: tz, id: B.LEAVES_PINE });
          }
        }
        r = r === 3 ? 2 : 3;
      }
      for (let dy = 0; dy < 3; dy++) {
        if (this.getBlock(x, top + dy, z) === B.AIR)
          edits.push({ x, y: top + dy, z, id: B.LEAVES_PINE });
        if (dy === 1) {
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            if (this.getBlock(x + dx, top + dy, z + dz) === B.AIR)
              edits.push({ x: x + dx, y: top + dy, z: z + dz, id: B.LEAVES_PINE });
          }
        }
      }
    }
    this.setBlocksBatch(edits);
    return true;
  }

  // ---- Save support ----

  serializeDiffs(): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    for (const [key, diff] of this.diffs) {
      const arr: number[] = [];
      for (const [idx, id] of diff) {
        arr.push(idx, id);
      }
      if (arr.length > 0) out[key] = arr;
    }
    return out;
  }

  loadDiffs(data: Record<string, number[]>): void {
    this.diffs.clear();
    for (const key of Object.keys(data)) {
      const arr = data[key]!;
      const m = new Map<number, number>();
      for (let i = 0; i + 1 < arr.length; i += 2) {
        m.set(arr[i]!, arr[i + 1]!);
      }
      this.diffs.set(key, m);
    }
  }

  /** Apply a pending diff to an already generated chunk (used when chunk regenerates). */
  applyDiffToChunk(cx: number, cz: number): void {
    const c = this.chunks.get(chunkKey(cx, cz));
    const diff = this.diffs.get(chunkKey(cx, cz));
    if (!c || !diff || c.state === "empty") return;
    let changed = false;
    for (const [idx, id] of diff) {
      if (c.blocks[idx] !== id) {
        c.blocks[idx] = id;
        changed = true;
      }
    }
    if (changed) {
      this.recomputeHeights(c);
      initChunkSkyLight(this, c);
      initChunkBlockLight(this, c);
      this.markChunkDirty(cx, cz);
    }
  }

  /** Surface Y for spawn logic: first solid ground below the top. */
  surfaceY(x: number, z: number): number {
    for (let y = WORLD_HEIGHT - 1; y > 0; y--) {
      const id = this.getBlock(x, y, z);
      if (id !== B.AIR && !blockDef(id)?.fluid && !blockDef(id)?.nonCollidable) return y;
    }
    return SEA_LEVEL;
  }

  /** Prevent falling forever below the world. */
  clampY(y: number): number {
    return clamp(y, -40, WORLD_HEIGHT + 40);
  }
}
