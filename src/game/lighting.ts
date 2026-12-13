// Voxel lighting engine: sky light (from above) + block light (torches, lava).
// Classic flood-fill BFS with incremental add/remove on block changes.

import { B, blockDef, isOpaque } from "./blocks";
import { Chunk } from "./chunk";
import { WORLD_HEIGHT } from "./constants";
import type { World } from "./world";

const NEIGHBORS: Array<[number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/** Cost of light crossing into a cell. Sky light loses 3 per water block. */
function attenuation(id: number, kind: "sky" | "blk"): number {
  if (kind === "sky" && (id === B.WATER || id === B.ICE)) return 3;
  return 1;
}

interface QueueEntry {
  x: number;
  y: number;
  z: number;
  level: number;
}

class LightQueue {
  private items: QueueEntry[] = [];
  get size(): number {
    return this.items.length;
  }
  push(e: QueueEntry): void {
    this.items.push(e);
  }
  pop(): QueueEntry | undefined {
    return this.items.pop();
  }
}

function canEnter(world: World, x: number, y: number, z: number, kind: "sky" | "blk"): boolean {
  const id = world.getBlock(x, y, z);
  if (isOpaque(id)) return false;
  return true;
}

// ---------- Sky light ----------

/** Compute sky light for a freshly generated chunk and seed propagation. */
export function initChunkSkyLight(world: World, chunk: Chunk): void {
  chunk.sky.fill(0);
  const queue = new LightQueue();
  const ox = chunk.cx * 16;
  const oz = chunk.cz * 16;

  for (let lx = 0; lx < 16; lx++) {
    for (let lz = 0; lz < 16; lz++) {
      // Straight-down sky columns
      for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
        const id = chunk.get(lx, y, lz);
        if (isOpaque(id)) break;
        let level = 15;
        // sky light going straight down stays 15 only through air
        if (y < WORLD_HEIGHT - 1) {
          const aboveId = chunk.get(lx, y + 1, lz);
          const cost = attenuation(id, "sky");
          if (aboveId === B.WATER || aboveId === B.ICE || id === B.WATER || id === B.ICE) {
            level = Math.max(0, 15 - cost * 1);
          }
        }
        chunk.setSky(lx, y, lz, level);
      }
    }
  }
  // Seed BFS: any cell that can brighten a neighbor
  for (let lx = 0; lx < 16; lx++) {
    for (let lz = 0; lz < 16; lz++) {
      for (let y = 0; y < WORLD_HEIGHT; y++) {
        const lvl = chunk.getSky(lx, y, lz);
        if (lvl <= 0) continue;
        if (spreadCandidate(world, ox + lx, y, oz + lz, lvl, "sky")) {
          queue.push({ x: ox + lx, y, z: oz + lz, level: lvl });
        }
      }
    }
  }
  // Border seeding from loaded neighbors so caves light correctly across seams
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const n = world.chunkAt(chunk.cx + dx, chunk.cz + dz);
    if (!n || n.state === "empty") continue;
    for (let i = 0; i < 16; i++) {
      for (let y = 0; y < WORLD_HEIGHT; y++) {
        let nx: number;
        let nz: number;
        if (dx === 1) {
          nx = (chunk.cx + dx) * 16;
          nz = oz + i;
        } else if (dx === -1) {
          nx = (chunk.cx + dx) * 16 + 15;
          nz = oz + i;
        } else if (dz === 1) {
          nx = ox + i;
          nz = (chunk.cz + dz) * 16;
        } else {
          nx = ox + i;
          nz = (chunk.cz + dz) * 16 + 15;
        }
        const lvl = world.getSky(nx, y, nz);
        if (lvl > 1) queue.push({ x: nx, y, z: nz, level: lvl });
      }
    }
  }
  propagateSky(world, queue);
  chunk.state = "lit";
}

function spreadCandidate(
  world: World,
  x: number,
  y: number,
  z: number,
  level: number,
  kind: "sky" | "blk",
): boolean {
  for (const [dx, dy, dz] of NEIGHBORS) {
    const nx = x + dx;
    const ny = y + dy;
    const nz = z + dz;
    if (ny < 0 || ny >= WORLD_HEIGHT) continue;
    if (!world.chunkAt(nx >> 4, nz >> 4)) continue;
    const id = world.getBlock(nx, ny, nz);
    if (isOpaque(id)) continue;
    const cur = kind === "sky" ? world.getSky(nx, ny, nz) : world.getBlk(nx, ny, nz);
    if (cur < level - 1) return true;
  }
  return false;
}

/** Spread sky light from queue. Marks touched chunks dirty. */
export function propagateSky(world: World, queue: LightQueue): void {
  while (queue.size > 0) {
    const e = queue.pop();
    if (!e) break;
    const { x, y, z } = e;
    const cur = world.getSky(x, y, z);
    if (cur > e.level) continue; // already brighter
    for (const [dx, dy, dz] of NEIGHBORS) {
      const nx = x + dx;
      const ny = y + dy;
      const nz = z + dz;
      if (ny < 0 || ny >= WORLD_HEIGHT) continue;
      const targetChunk = world.chunkAt(nx >> 4, nz >> 4);
      if (!targetChunk || targetChunk.state === "empty") continue;
      const id = world.getBlock(nx, ny, nz);
      if (isOpaque(id)) continue;
      let newLevel = e.level - attenuation(id, "sky");
      // Sky light falls straight down without loss (through air)
      if (dy === -1 && e.level === 15 && id !== B.WATER && id !== B.ICE) newLevel = 15;
      if (newLevel > world.getSky(nx, ny, nz)) {
        world.setSky(nx, ny, nz, newLevel);
        world.markMeshDirtyAt(nx, ny, nz);
        queue.push({ x: nx, y, z: nz, level: newLevel });
      }
    }
  }
}

/** Remove sky light (e.g. a block now blocks the sky). */
function removeSkyLight(world: World, x: number, y: number, z: number): void {
  const removal = new LightQueue();
  const readd = new LightQueue();
  const start = world.getSky(x, y, z);
  world.setSky(x, y, z, 0);
  world.markMeshDirtyAt(x, y, z);
  removal.push({ x, y, z, level: start });
  while (removal.size > 0) {
    const e = removal.pop();
    if (!e) break;
    for (const [dx, dy, dz] of NEIGHBORS) {
      const nx = x + dx;
      const ny = y + dy;
      const nz = z + dz;
      if (ny < 0 || ny >= WORLD_HEIGHT) continue;
      const nChunk = world.chunkAt(nx >> 4, nz >> 4);
      if (!nChunk || nChunk.state === "empty") continue;
      const nl = world.getSky(nx, ny, nz);
      if (nl === 0) continue;
      // Straight-down 15 keeps flowing down: remove it as part of this column
      const downColumn = dy === -1 && e.level === 15 && nl === 15;
      if (nl < e.level || downColumn) {
        world.setSky(nx, ny, nz, 0);
        world.markMeshDirtyAt(nx, ny, nz);
        removal.push({ x: nx, y, z: nz, level: nl });
      } else {
        readd.push({ x: nx, y, z: nz, level: nl });
      }
    }
  }
  propagateSky(world, readd);
}

// ---------- Block light ----------

export function initChunkBlockLight(world: World, chunk: Chunk): void {
  chunk.blk.fill(0);
  const queue = new LightQueue();
  const ox = chunk.cx * 16;
  const oz = chunk.cz * 16;
  for (let lx = 0; lx < 16; lx++) {
    for (let lz = 0; lz < 16; lz++) {
      for (let y = 0; y < WORLD_HEIGHT; y++) {
        const id = chunk.get(lx, y, lz);
        const emit = blockDef(id)?.light ?? 0;
        if (emit > 0) {
          chunk.setBlk(lx, y, lz, emit);
          queue.push({ x: ox + lx, y, z: oz + lz, level: emit });
        }
      }
    }
  }
  // Light bleeding in from loaded neighbors
  for (let s = 0; s < 16; s++) {
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      const edges: Array<[number, number]> = [
        [ox + 16, oz + s],
        [ox - 1, oz + s],
        [ox + s, oz + 16],
        [ox + s, oz - 1],
      ];
      for (const [ex, ez] of edges) {
        const lvl = world.getBlk(ex, y, ez);
        if (lvl > 1) queue.push({ x: ex, y, z: ez, level: lvl });
      }
    }
  }
  propagateBlk(world, queue);
}

export function propagateBlk(world: World, queue: LightQueue): void {
  while (queue.size > 0) {
    const e = queue.pop();
    if (!e) break;
    const { x, y, z } = e;
    const cur = world.getBlk(x, y, z);
    if (cur > e.level) continue;
    for (const [dx, dy, dz] of NEIGHBORS) {
      const nx = x + dx;
      const ny = y + dy;
      const nz = z + dz;
      if (ny < 0 || ny >= WORLD_HEIGHT) continue;
      const targetChunk = world.chunkAt(nx >> 4, nz >> 4);
      if (!targetChunk || targetChunk.state === "empty") continue;
      const id = world.getBlock(nx, ny, nz);
      if (isOpaque(id)) continue;
      const newLevel = e.level - attenuation(id, "blk");
      if (newLevel > world.getBlk(nx, ny, nz)) {
        world.setBlk(nx, ny, nz, newLevel);
        world.markMeshDirtyAt(nx, ny, nz);
        queue.push({ x: nx, y, z: nz, level: newLevel });
      }
    }
  }
}

function removeBlkLight(world: World, x: number, y: number, z: number): void {
  const removal = new LightQueue();
  const readd = new LightQueue();
  const start = world.getBlk(x, y, z);
  if (start === 0) return;
  world.setBlk(x, y, z, 0);
  world.markMeshDirtyAt(x, y, z);
  removal.push({ x, y, z, level: start });
  while (removal.size > 0) {
    const e = removal.pop();
    if (!e) break;
    for (const [dx, dy, dz] of NEIGHBORS) {
      const nx = x + dx;
      const ny = y + dy;
      const nz = z + dz;
      if (ny < 0 || ny >= WORLD_HEIGHT) continue;
      const nChunk = world.chunkAt(nx >> 4, nz >> 4);
      if (!nChunk || nChunk.state === "empty") continue;
      const nl = world.getBlk(nx, ny, nz);
      if (nl === 0) continue;
      if (nl < e.level) {
        world.setBlk(nx, ny, nz, 0);
        world.markMeshDirtyAt(nx, ny, nz);
        removal.push({ x: nx, y, z: nz, level: nl });
      } else {
        readd.push({ x: nx, y, z: nz, level: nl });
      }
    }
  }
  propagateBlk(world, readd);
}

// ---------- Block change entry point ----------

/** Update both light channels after a block changed at (x,y,z). */
export function onBlockLightChanged(
  world: World,
  x: number,
  y: number,
  z: number,
  oldId: number,
  newId: number,
): void {
  // Block light
  const newEmit = blockDef(newId)?.light ?? 0;
  if (newEmit > 0) {
    // Replacing with a source: clear whatever light was in the cell, then emit
    removeBlkLight(world, x, y, z);
    world.setBlk(x, y, z, newEmit);
    const q = new LightQueue();
    q.push({ x, y, z, level: newEmit });
    propagateBlk(world, q);
  } else {
    const hadLight = world.getBlk(x, y, z) > 0;
    if (hadLight || isOpaque(newId)) {
      // The cell lost its light (source removed / covered by an opaque block):
      // flood-remove from this cell, re-seeding from brighter neighbors.
      removeBlkLight(world, x, y, z);
    } else {
      // A new transparent cell (block broken): pull light in from neighbors.
      const q = new LightQueue();
      for (const [dx, dy, dz] of NEIGHBORS) {
        const nl = world.getBlk(x + dx, y + dy, z + dz);
        if (nl > 1) q.push({ x: x + dx, y: y + dy, z: z + dz, level: nl });
      }
      propagateBlk(world, q);
    }
  }

  // Sky light
  if (isOpaque(newId) && !isOpaque(oldId)) {
    removeSkyLight(world, x, y, z);
  } else if (!isOpaque(newId) && isOpaque(oldId)) {
    // Reopen: pull light from neighbors; direct sky if the cell above is fully lit
    const above = world.getSky(x, y + 1, z);
    const q = new LightQueue();
    let level = 0;
    for (const [dx, dy, dz] of NEIGHBORS) {
      const nl = world.getSky(x + dx, y + dy, z + dz);
      const nid = world.getBlock(x + dx, y + dy, z + dz);
      let cand = nl - attenuation(newId, "sky");
      if (dy === 1 && nl === 15 && nid !== B.WATER && nid !== B.ICE) cand = 15;
      if (cand > level) level = cand;
      if (nl > 1) q.push({ x: x + dx, y: y + dy, z: z + dz, level: nl });
    }
    if (level > 0) {
      world.setSky(x, y, z, level);
      q.push({ x, y, z, level });
    }
    propagateSky(world, q);
  }
  world.markMeshDirtyAt(x, y, z);
}

/** Relight a whole chunk region (used after batch edits like trees/explosions). */
export function relightRegion(
  world: World,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): void {
  // Cheap approach: remove all light in region, recompute columns, reseed
  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = Math.min(minY, 0); y <= Math.min(maxY, WORLD_HEIGHT - 1); y++) {
        world.setSky(x, y, z, 0);
        world.setBlk(x, y, z, 0);
      }
    }
  }
  const skyQ = new LightQueue();
  const blkQ = new LightQueue();
  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
        const id = world.getBlock(x, y, z);
        if (isOpaque(id)) break;
        const aboveId = world.getBlock(x, y + 1, z);
        let level = 15;
        if (aboveId === B.WATER || aboveId === B.ICE || id === B.WATER || id === B.ICE) {
          level = 15 - attenuation(id, "sky");
        }
        world.setSky(x, y, z, level);
        if (spreadCandidate(world, x, y, z, level, "sky")) skyQ.push({ x, y, z, level });
        const emit = blockDef(id)?.light ?? 0;
        if (emit > 0) {
          world.setBlk(x, y, z, emit);
          blkQ.push({ x, y, z, level: emit });
        }
      }
      // seed from horizontal neighbors outside region
      for (const [nx, nz] of [
        [x - 1, z],
        [x + 1, z],
        [x, z - 1],
        [x, z + 1],
      ] as const) {
        const inRegion = nx >= minX && nx <= maxX && nz >= minZ && nz <= maxZ;
        if (inRegion) continue;
        for (let y = 0; y <= Math.min(maxY, WORLD_HEIGHT - 1); y++) {
          const sl = world.getSky(nx, y, nz);
          if (sl > 1) skyQ.push({ x: nx, y, z: nz, level: sl });
          const bl = world.getBlk(nx, y, nz);
          if (bl > 1) blkQ.push({ x: nx, y, z: nz, level: bl });
        }
      }
    }
  }
  propagateSky(world, skyQ);
  propagateBlk(world, blkQ);
}

export { canEnter };
