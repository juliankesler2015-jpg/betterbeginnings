// Physics: swept AABB vs voxel collision and DDA voxel raycasting.

import { blockDef } from "./blocks";
import { WORLD_HEIGHT } from "./constants";
import type { World } from "./world";

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface PhysicsWorld {
  getBlock(x: number, y: number, z: number): number;
}

export function boxIntersectsWorld(a: AABB, w: PhysicsWorld): boolean {
  for (let x = Math.floor(a.minX); x <= Math.floor(a.maxX); x++) {
    for (let y = Math.floor(a.minY); y <= Math.floor(a.maxY); y++) {
      for (let z = Math.floor(a.minZ); z <= Math.floor(a.maxZ); z++) {
        if (y < 0 || y >= WORLD_HEIGHT) continue;
        if (isSolidAt(w, x, y, z)) return true;
      }
    }
  }
  return false;
}

export function isSolidAt(w: PhysicsWorld, x: number, y: number, z: number): boolean {
  const id = w.getBlock(x, y, z);
  return !!blockDef(id)?.solid;
}

export interface MoveResult {
  onGround: boolean;
  hitX: boolean;
  hitY: boolean;
  hitZ: boolean;
}

/**
 * Move an AABB by delta with per-axis collision resolution.
 * Mutates box; returns flags. `canStepSneak` callback lets sneaking stop
 * before falling off edges (checked before X/Z moves).
 */
export function moveBox(
  world: PhysicsWorld,
  box: AABB,
  dx: number,
  dy: number,
  dz: number,
  onGround: boolean,
  sneaking = false,
): MoveResult {
  const result: MoveResult = { onGround: false, hitX: false, hitY: false, hitZ: false };
  const EPS = 1e-4;
  // Sub-step large movements so fast movers can never tunnel through blocks.
  const maxD = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  const steps = Math.max(1, Math.ceil(maxD / 0.35));
  const sx = dx / steps;
  const sy = dy / steps;
  const sz = dz / steps;
  let ground = onGround;
  for (let i = 0; i < steps; i++) {
    // --- Y axis ---
    if (sy !== 0) {
      const testMinY = box.minY + sy;
      const h = box.maxY - box.minY;
      const test: AABB = { ...box, minY: testMinY, maxY: testMinY + h };
      if (collides(test, world)) {
        // Bisect between the last free position and the colliding one: the box
        // ends flush against the obstruction instead of inside it.
        let lo = box.minY;
        let hi = testMinY;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          if (collides({ ...box, minY: mid, maxY: mid + h }, world)) hi = mid;
          else lo = mid;
        }
        box.minY = lo;
        box.maxY = lo + h;
        if (sy < 0) result.onGround = true;
        result.hitY = true;
      } else {
        box.minY = test.minY;
        box.maxY = test.maxY;
      }
    }

    // --- X axis ---
    if (sx !== 0) {
      if (sneaking && ground && !hasSupportAt(world, box, sx, 0)) {
        // blocked by sneak-edge protection; do not move on this axis
      } else {
        const w = box.maxX - box.minX;
        const testMinX = box.minX + sx;
        const test: AABB = { ...box, minX: testMinX, maxX: testMinX + w };
        if (collides(test, world)) {
          let lo = box.minX;
          let hi = testMinX;
          for (let k = 0; k < 10; k++) {
            const mid = (lo + hi) / 2;
            if (collides({ ...box, minX: mid, maxX: mid + w }, world)) hi = mid;
            else lo = mid;
          }
          box.minX = lo;
          box.maxX = lo + w;
          result.hitX = true;
        } else {
          box.minX = test.minX;
          box.maxX = test.maxX;
        }
      }
    }

    // --- Z axis ---
    if (sz !== 0) {
      if (sneaking && ground && !hasSupportAt(world, box, 0, sz)) {
        // blocked by sneak-edge protection; do not move on this axis
      } else {
        const d = box.maxZ - box.minZ;
        const testMinZ = box.minZ + sz;
        const test: AABB = { ...box, minZ: testMinZ, maxZ: testMinZ + d };
        if (collides(test, world)) {
          let lo = box.minZ;
          let hi = testMinZ;
          for (let k = 0; k < 10; k++) {
            const mid = (lo + hi) / 2;
            if (collides({ ...box, minZ: mid, maxZ: mid + d }, world)) hi = mid;
            else lo = mid;
          }
          box.minZ = lo;
          box.maxZ = lo + d;
          result.hitZ = true;
        } else {
          box.minZ = test.minZ;
          box.maxZ = test.maxZ;
        }
      }
    }

    ground = result.onGround;
  }

  // Ground check: is there something solid just below?
  const probe: AABB = { ...box, minY: box.minY - 0.05, maxY: box.minY + EPS };
  if (collides(probe, world)) result.onGround = true;
  return result;
}

/** Would moving by (dx, dz) put the box over empty space (no ground)? */
function hasSupportAt(world: PhysicsWorld, box: AABB, dx: number, dz: number): boolean {
  const test: AABB = {
    minX: box.minX + dx,
    maxX: box.maxX + dx,
    minY: box.minY - 0.1,
    maxY: box.minY,
    minZ: box.minZ + dz,
    maxZ: box.maxZ + dz,
  };
  return collides(test, world);
}

function collides(box: AABB, world: PhysicsWorld): boolean {
  const x0 = Math.floor(box.minX + 1e-6);
  const x1 = Math.floor(box.maxX - 1e-6);
  const y0 = Math.floor(box.minY + 1e-6);
  const y1 = Math.floor(box.maxY - 1e-6);
  const z0 = Math.floor(box.minZ + 1e-6);
  const z1 = Math.floor(box.maxZ - 1e-6);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        if (y < 0 || y >= WORLD_HEIGHT) continue;
        if (isSolidAt(world, x, y, z)) return true;
      }
    }
  }
  return false;
}

export function boxesOverlap(a: AABB, b: AABB): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minY < b.maxY &&
    a.maxY > b.minY &&
    a.minZ < b.maxZ &&
    a.maxZ > b.minZ
  );
}

export function boxFor(x: number, y: number, z: number, w: number, h: number): AABB {
  return {
    minX: x - w / 2,
    minY: y,
    minZ: z - w / 2,
    maxX: x + w / 2,
    maxY: y + h,
    maxZ: z + w / 2,
  };
}

// ---- Voxel raycast (Amanatides & Woo) ----

export interface RayHit {
  x: number;
  y: number;
  z: number;
  /** Face normal of the hit block. */
  nx: number;
  ny: number;
  nz: number;
  /** Hit distance */
  dist: number;
  block: number;
  /** Exact hit position. */
  px: number;
  py: number;
  pz: number;
}

export interface RayFilter {
  /** Return true when this block should be hit. */
  (id: number, x: number, y: number, z: number): boolean;
}

const defaultFilter: RayFilter = (id) => {
  const d = blockDef(id);
  return !!d && (d.solid || d.shape === "cross" || d.shape === "torch");
};

export function raycastVoxel(
  world: PhysicsWorld,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  filter: RayFilter = defaultFilter,
): RayHit | null {
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len === 0) return null;
  dx /= len;
  dy /= len;
  dz /= len;

  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;
  const tDeltaX = Math.abs(1 / dx);
  const tDeltaY = Math.abs(1 / dy);
  const tDeltaZ = Math.abs(1 / dz);
  const fx = ox - x;
  const fy = oy - y;
  const fz = oz - z;
  let tMaxX = dx > 0 ? (1 - fx) * tDeltaX : fx * tDeltaX;
  let tMaxY = dy > 0 ? (1 - fy) * tDeltaY : fy * tDeltaY;
  let tMaxZ = dz > 0 ? (1 - fz) * tDeltaZ : fz * tDeltaZ;
  if (dx === 0) tMaxX = Infinity;
  if (dy === 0) tMaxY = Infinity;
  if (dz === 0) tMaxZ = Infinity;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let t = 0;
  for (let i = 0; i < 512; i++) {
    const id = world.getBlock(x, y, z);
    if (filter(id, x, y, z)) {
      return {
        x,
        y,
        z,
        nx,
        ny,
        nz,
        dist: t,
        block: id,
        px: ox + dx * t,
        py: oy + dy * t,
        pz: oz + dz * t,
      };
    }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      t = tMaxX;
      x += stepX;
      tMaxX += tDeltaX;
      nx = -stepX;
      ny = 0;
      nz = 0;
    } else if (tMaxY < tMaxZ) {
      t = tMaxY;
      y += stepY;
      tMaxY += tDeltaY;
      nx = 0;
      ny = -stepY;
      nz = 0;
    } else {
      t = tMaxZ;
      z += stepZ;
      tMaxZ += tDeltaZ;
      nx = 0;
      ny = 0;
      nz = -stepZ;
    }
    if (t > maxDist) break;
    if (y < -2 || y > WORLD_HEIGHT + 2) break;
  }
  return null;
}
