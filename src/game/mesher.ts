// Chunk mesher: converts voxel data into render geometry.
// Produces three buckets per chunk: opaque, cutout (leaves/glass/plants),
// water (translucent). Includes per-vertex ambient occlusion and smooth
// voxel light sampling.

import * as THREE from "three";
import { B, blockDef } from "./blocks";
import { faceTile, tileUV } from "./textures";
import { WORLD_HEIGHT } from "./constants";
import type { World } from "./world";

const AO_LEVELS = [0.42, 0.62, 0.82, 1.0];
const FACE_SHADE = [0.78, 0.78, 1.0, 0.55, 0.86, 0.86]; // +x,-x,+y,-y,+z,-z

export interface MeshBucket {
  positions: number[];
  uvs: number[];
  light: number[]; // per vertex: [sky, blk, aoShade]
  tint: number[];
  indices: number[];
  vertexCount: number;
}

function newBucket(): MeshBucket {
  return { positions: [], uvs: [], light: [], tint: [], indices: [], vertexCount: 0 };
}

interface Vert {
  x: number;
  y: number;
  z: number;
  u: number;
  v: number;
}

interface FaceInfo {
  verts: [Vert, Vert, Vert, Vert];
  /** The cell the face looks into. */
  nx: number;
  ny: number;
  nz: number;
  face: number;
}

function addQuad(
  bucket: MeshBucket,
  f: FaceInfo,
  world: World,
  selfX: number,
  selfY: number,
  selfZ: number,
  tint: [number, number, number] | undefined,
  selfLightSky: number,
  selfLightBlk: number,
  smooth: boolean,
  flipDiagonal: boolean,
): void {
  const v0 = bucket.vertexCount;
  const ao: number[] = [];
  const sky: number[] = [];
  const blk: number[] = [];

  const cornerAOs: Array<Array<[number, number, number]>> = FACE_AO_OFFSETS[f.face] ?? [];

  for (let i = 0; i < 4; i++) {
    // Smooth light: average light of the face cell + its transparent neighbors around this corner
    let sSum = selfLightSky;
    let bSum = selfLightBlk;
    let cnt = 1;
    if (smooth && cornerAOs[i]) {
      const offs = cornerAOs[i]!;
      for (const [ox, oy, oz] of offs) {
        const sx = f.nx + ox;
        const sy = f.ny + oy;
        const sz = f.nz + oz;
        const id = world.getBlock(sx, sy, sz);
        if (!blockDef(id)?.opaque) {
          sSum += world.getSky(sx, sy, sz);
          bSum += world.getBlk(sx, sy, sz);
          cnt++;
        }
      }
    }
    sky.push(sSum / cnt / 15);
    blk.push(bSum / cnt / 15);

    let aoVal = 1;
    if (smooth && cornerAOs[i]) {
      const offs = cornerAOs[i]!;
      const side1 = isOccluder(world, f.nx + offs[0]![0], f.ny + offs[0]![1], f.nz + offs[0]![2]);
      const side2 = isOccluder(world, f.nx + offs[1]![0], f.ny + offs[1]![1], f.nz + offs[1]![2]);
      const corner = isOccluder(world, f.nx + offs[2]![0], f.ny + offs[2]![1], f.nz + offs[2]![2]);
      const level = side1 && side2 ? 0 : 3 - ((side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0));
      aoVal = AO_LEVELS[level]!;
    }
    ao.push(aoVal);
  }

  const shade = FACE_SHADE[f.face] ?? 1;
  const vv = f.verts;
  const order = flipDiagonal ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0];

  for (let i = 0; i < 4; i++) {
    const vert = vv[i]!;
    bucket.positions.push(vert.x, vert.y, vert.z);
    bucket.uvs.push(vert.u, vert.v);
    const aoShade = ao[i]! * shade;
    bucket.light.push(sky[i]!, blk[i]!, aoShade);
    bucket.tint.push(tint ? tint[0]! : 1, tint ? tint[1]! : 1, tint ? tint[2]! : 1);
  }
  for (const o of order) bucket.indices.push(v0 + o);
  bucket.vertexCount += 4;
}

function isOccluder(world: World, x: number, y: number, z: number): boolean {
  return !!blockDef(world.getBlock(x, y, z))?.opaque;
}

// For each face: the 4 corner triples of neighbor offsets (side1, side2, corner)
// relative to the face cell. Corners ordered to match vertex order below.
const FACE_AO_OFFSETS: Record<number, Array<Array<[number, number, number]>>> = {
  0: [
    // +x face: corners (y,z) = (0,1),(1,1),(1,0),(0,0) in vert order
    [
      [0, -1, 1],
      [0, 0, 1],
      [0, 1, 1],
    ],
    [
      [0, 1, 1],
      [0, 1, 0],
      [0, 1, -1],
    ],
    [
      [0, 1, -1],
      [0, 0, -1],
      [0, -1, -1],
    ],
    [
      [0, -1, -1],
      [0, -1, 0],
      [0, -1, 1],
    ],
  ],
  1: [
    [
      [0, -1, -1],
      [0, 0, -1],
      [0, 1, -1],
    ],
    [
      [0, 1, -1],
      [0, 1, 0],
      [0, 1, 1],
    ],
    [
      [0, 1, 1],
      [0, 0, 1],
      [0, -1, 1],
    ],
    [
      [0, -1, 1],
      [0, -1, 0],
      [0, -1, -1],
    ],
  ],
  2: [
    [
      [-1, 0, 1],
      [0, 0, 1],
      [1, 0, 1],
    ],
    [
      [1, 0, 1],
      [1, 0, 0],
      [1, 0, -1],
    ],
    [
      [1, 0, -1],
      [0, 0, -1],
      [-1, 0, -1],
    ],
    [
      [-1, 0, -1],
      [-1, 0, 0],
      [-1, 0, 1],
    ],
  ],
  3: [
    [
      [-1, 0, -1],
      [0, 0, -1],
      [1, 0, -1],
    ],
    [
      [1, 0, -1],
      [1, 0, 0],
      [1, 0, 1],
    ],
    [
      [1, 0, 1],
      [0, 0, 1],
      [-1, 0, 1],
    ],
    [
      [-1, 0, 1],
      [-1, 0, 0],
      [-1, 0, -1],
    ],
  ],
  4: [
    [
      [-1, -1, 0],
      [-1, 0, 0],
      [-1, 1, 0],
    ],
    [
      [-1, 1, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    [
      [1, 1, 0],
      [1, 0, 0],
      [1, -1, 0],
    ],
    [
      [1, -1, 0],
      [0, -1, 0],
      [-1, -1, 0],
    ],
  ],
  5: [
    [
      [1, -1, 0],
      [1, 0, 0],
      [1, 1, 0],
    ],
    [
      [1, 1, 0],
      [0, 1, 0],
      [-1, 1, 0],
    ],
    [
      [-1, 1, 0],
      [-1, 0, 0],
      [-1, -1, 0],
    ],
    [
      [-1, -1, 0],
      [0, -1, 0],
      [1, -1, 0],
    ],
  ],
};

/** Build cube faces for a block. */
function meshCube(
  world: World,
  x: number,
  y: number,
  z: number,
  id: number,
  buckets: { opaque: MeshBucket; cutout: MeshBucket; water: MeshBucket },
): void {
  const def = blockDef(id)!;
  const cutout = !!def.cutout;
  const translucent = !!def.translucent && id !== B.LAVA;
  const bucket = translucent ? buckets.water : cutout ? buckets.cutout : buckets.opaque;
  const smooth = !cutout || id === B.LEAVES_OAK || id === B.LEAVES_PINE;

  // Face definitions: [dir, verts in CCW as seen from outside]
  // +x (0), -x (1), +y (2), -y (3), +z (4), -z (5)
  const cubeX0 = x;
  const cubeX1 = x + 1;
  const cubeY0 = y;
  const cubeY1 = y + 1;
  const cubeZ0 = z;
  const cubeZ1 = z + 1;

  const faces: Array<{
    face: number;
    nx: number;
    ny: number;
    nz: number;
    verts: [Vert, Vert, Vert, Vert];
  }> = [
    {
      face: 0,
      nx: x + 1,
      ny: y,
      nz: z,
      verts: [
        { x: cubeX1, y: cubeY0, z: cubeZ1, u: 0, v: 0 },
        { x: cubeX1, y: cubeY1, z: cubeZ1, u: 0, v: 1 },
        { x: cubeX1, y: cubeY1, z: cubeZ0, u: 1, v: 1 },
        { x: cubeX1, y: cubeY0, z: cubeZ0, u: 1, v: 0 },
      ],
    },
    {
      face: 1,
      nx: x - 1,
      ny: y,
      nz: z,
      verts: [
        { x: cubeX0, y: cubeY0, z: cubeZ0, u: 0, v: 0 },
        { x: cubeX0, y: cubeY1, z: cubeZ0, u: 0, v: 1 },
        { x: cubeX0, y: cubeY1, z: cubeZ1, u: 1, v: 1 },
        { x: cubeX0, y: cubeY0, z: cubeZ1, u: 1, v: 0 },
      ],
    },
    {
      face: 2,
      nx: x,
      ny: y + 1,
      nz: z,
      verts: [
        { x: cubeX0, y: cubeY1, z: cubeZ1, u: 0, v: 0 },
        { x: cubeX0, y: cubeY1, z: cubeZ0, u: 0, v: 1 },
        { x: cubeX1, y: cubeY1, z: cubeZ0, u: 1, v: 1 },
        { x: cubeX1, y: cubeY1, z: cubeZ1, u: 1, v: 0 },
      ],
    },
    {
      face: 3,
      nx: x,
      ny: y - 1,
      nz: z,
      verts: [
        { x: cubeX0, y: cubeY0, z: cubeZ0, u: 0, v: 0 },
        { x: cubeX0, y: cubeY0, z: cubeZ1, u: 0, v: 1 },
        { x: cubeX1, y: cubeY0, z: cubeZ1, u: 1, v: 1 },
        { x: cubeX1, y: cubeY0, z: cubeZ0, u: 1, v: 0 },
      ],
    },
    {
      face: 4,
      nx: x,
      ny: y,
      nz: z + 1,
      verts: [
        { x: cubeX0, y: cubeY0, z: cubeZ1, u: 0, v: 0 },
        { x: cubeX0, y: cubeY1, z: cubeZ1, u: 0, v: 1 },
        { x: cubeX1, y: cubeY1, z: cubeZ1, u: 1, v: 1 },
        { x: cubeX1, y: cubeY0, z: cubeZ1, u: 1, v: 0 },
      ],
    },
    {
      face: 5,
      nx: x,
      ny: y,
      nz: z - 1,
      verts: [
        { x: cubeX1, y: cubeY0, z: cubeZ0, u: 0, v: 0 },
        { x: cubeX1, y: cubeY1, z: cubeZ0, u: 0, v: 1 },
        { x: cubeX0, y: cubeY1, z: cubeZ0, u: 1, v: 1 },
        { x: cubeX0, y: cubeY0, z: cubeZ0, u: 1, v: 0 },
      ],
    },
  ];

  for (const f of faces) {
    const nid = world.getBlock(f.nx, f.ny, f.nz);
    const ndef = blockDef(nid);
    if (ndef && ndef.opaque) continue;
    if (ndef && ndef.cullSame && nid === id) continue;
    if (ndef && ndef.translucent && id !== B.LAVA && nid === id) continue;
    if (id === B.GLASS && nid === B.GLASS) continue;
    // Don't render water sides against other fluids
    if (def.fluid && ndef && ndef.fluid && nid !== id) {
      // water next to lava: still draw both
    }

    const tileName = tileForFace(id, f.face);
    const [u0, v0, u1, v1] = tileUV(tileName);

    // Light from the neighbor cell (or self for fluids)
    let skyLevel: number;
    let blkLevel: number;
    if (def.fluid) {
      skyLevel = world.getSky(x, y, z);
      blkLevel = world.getBlk(x, y, z);
    } else {
      skyLevel = world.getSky(f.nx, f.ny, f.nz);
      blkLevel = world.getBlk(f.nx, f.ny, f.nz);
    }

    const verts: [Vert, Vert, Vert, Vert] = [f.verts[0]!, f.verts[1]!, f.verts[2]!, f.verts[3]!];
    for (const vert of verts) {
      vert.u = u0 + vert.u * (u1 - u0);
      vert.v = v0 + vert.v * (v1 - v0);
    }

    // Water top surface lowered
    if (def.fluid) {
      const above = world.getBlock(x, y + 1, z);
      const aboveSame = above === id;
      const topY = aboveSame ? 1 : 0.875;
      if (f.face === 2 && aboveSame) continue; // hidden under same fluid
      if (!aboveSame) {
        for (const vert of verts) {
          if (Math.abs(vert.y - (y + 1)) < 1e-6) vert.y = y + topY;
        }
      }
    }

    // Anisotropy fix: flip quad diagonal based on AO
    const aoOffsets = FACE_AO_OFFSETS[f.face]!;
    let flip = false;
    if (smooth) {
      const aoOf = (i: number): number => {
        const offs = aoOffsets[i]!;
        const s1 = isOccluder(world, f.nx + offs[0]![0], f.ny + offs[0]![1], f.nz + offs[0]![2])
          ? 1
          : 0;
        const s2 = isOccluder(world, f.nx + offs[1]![0], f.ny + offs[1]![1], f.nz + offs[1]![2])
          ? 1
          : 0;
        const c = isOccluder(world, f.nx + offs[2]![0], f.ny + offs[2]![1], f.nz + offs[2]![2])
          ? 1
          : 0;
        return s1 && s2 ? 0 : 3 - (s1 + s2 + c);
      };
      flip = aoOf(0) + aoOf(2) > aoOf(1) + aoOf(3);
    }

    addQuad(
      bucket,
      { verts, nx: f.nx, ny: f.ny, nz: f.nz, face: f.face },
      world,
      x,
      y,
      z,
      def.tint,
      skyLevel,
      blkLevel,
      smooth,
      flip,
    );
  }
}

export function tileForFace(id: number, face: number): string {
  return faceTile(id, face);
}

/** Crossed-quad shape for plants, crops, torches. */
function meshCross(
  world: World,
  x: number,
  y: number,
  z: number,
  id: number,
  buckets: { opaque: MeshBucket; cutout: MeshBucket; water: MeshBucket },
  thin = false,
): void {
  const def = blockDef(id)!;
  const bucket = buckets.cutout;
  const [u0, v0, u1, v1] = tileUV(Array.isArray(def.tiles) ? def.tiles[0]! : def.tiles);
  const skyLevel = world.getSky(x, y, z) / 15;
  const blkLevel = world.getBlk(x, y, z) / 15;
  const t = def.tint;
  const inset = thin ? 0.25 : 0.08;

  const quads: Array<[Vert, Vert, Vert, Vert]> = [
    [
      { x: x + inset, y: y, z: z + inset, u: u0, v: v0 },
      { x: x + inset, y: y + 1, z: z + inset, u: u0, v: v1 },
      { x: x + 1 - inset, y: y + 1, z: z + 1 - inset, u: u1, v: v1 },
      { x: x + 1 - inset, y: y, z: z + 1 - inset, u: u1, v: v0 },
    ],
    [
      { x: x + 1 - inset, y: y, z: z + inset, u: u0, v: v0 },
      { x: x + 1 - inset, y: y + 1, z: z + inset, u: u0, v: v1 },
      { x: x + inset, y: y + 1, z: z + 1 - inset, u: u1, v: v1 },
      { x: x + inset, y: y, z: z + 1 - inset, u: u1, v: v0 },
    ],
  ];
  for (const verts of quads) {
    addQuad(
      bucket,
      { verts, nx: x, ny: y, nz: z, face: 2 },
      world,
      x,
      y,
      z,
      t,
      skyLevel * 15,
      blkLevel * 15,
      false,
      false,
    );
  }
}

function meshTorch(
  world: World,
  x: number,
  y: number,
  z: number,
  buckets: { opaque: MeshBucket; cutout: MeshBucket; water: MeshBucket },
): void {
  const bucket = buckets.cutout;
  const [u0, v0, u1, v1] = tileUV("torch");
  const skyLevel = world.getSky(x, y, z) / 15;
  const blkLevel = 15 / 15;
  const cx = x + 0.5;
  const cz = z + 0.5;
  const r = 0.9 / 16;
  const h = 10 / 16;
  const uA = u0 + (7 / 16) * (u1 - u0);
  const uB = u0 + (9 / 16) * (u1 - u0);
  const vBottom = v0;
  const vTop = v0 + (6 / 16) * (v1 - v0);

  // 4 side faces of the tiny stick
  const sides: Array<[Vert, Vert, Vert, Vert]> = [
    [
      { x: cx - r, y: y, z: cz + r, u: uA, v: vBottom },
      { x: cx - r, y: y + h, z: cz + r, u: uA, v: vTop },
      { x: cx + r, y: y + h, z: cz + r, u: uB, v: vTop },
      { x: cx + r, y: y, z: cz + r, u: uB, v: vBottom },
    ],
    [
      { x: cx + r, y: y, z: cz - r, u: uA, v: vBottom },
      { x: cx + r, y: y + h, z: cz - r, u: uA, v: vTop },
      { x: cx - r, y: y + h, z: cz - r, u: uB, v: vTop },
      { x: cx - r, y: y, z: cz - r, u: uB, v: vBottom },
    ],
    [
      { x: cx + r, y: y, z: cz + r, u: uA, v: vBottom },
      { x: cx + r, y: y + h, z: cz + r, u: uA, v: vTop },
      { x: cx + r, y: y + h, z: cz - r, u: uB, v: vTop },
      { x: cx + r, y: y, z: cz - r, u: uB, v: vBottom },
    ],
    [
      { x: cx - r, y: y, z: cz - r, u: uA, v: vBottom },
      { x: cx - r, y: y + h, z: cz - r, u: uA, v: vTop },
      { x: cx - r, y: y + h, z: cz + r, u: uB, v: vTop },
      { x: cx - r, y: y, z: cz + r, u: uB, v: vBottom },
    ],
  ];
  for (const verts of sides) {
    addQuad(
      bucket,
      { verts, nx: x, ny: y, nz: z, face: 0 },
      world,
      x,
      y,
      z,
      undefined,
      skyLevel * 15,
      15,
      false,
      false,
    );
  }
  // Top cap (flame pixels)
  const topVerts: [Vert, Vert, Vert, Vert] = [
    { x: cx - r, y: y + h, z: cz + r, u: uA, v: vTop },
    { x: cx - r, y: y + h, z: cz - r, u: uA, v: vTop - 0.02 },
    { x: cx + r, y: y + h, z: cz - r, u: uB, v: vTop - 0.02 },
    { x: cx + r, y: y + h, z: cz + r, u: uB, v: vTop },
  ];
  addQuad(
    bucket,
    { verts: topVerts, nx: x, ny: y, nz: z, face: 2 },
    world,
    x,
    y,
    z,
    undefined,
    skyLevel * 15,
    15,
    false,
    false,
  );
}

export interface ChunkMeshData {
  opaque: MeshBucket;
  cutout: MeshBucket;
  water: MeshBucket;
}

/** Mesh a chunk into geometry buckets (positions are world-local to chunk origin). */
export function meshChunk(world: World, cx: number, cz: number): ChunkMeshData | null {
  const chunk = world.chunkAt(cx, cz);
  if (!chunk || chunk.state === "empty") return null;
  const buckets = { opaque: newBucket(), cutout: newBucket(), water: newBucket() };
  const ox = cx * 16;
  const oz = cz * 16;

  for (let y = 0; y < WORLD_HEIGHT; y++) {
    for (let lz = 0; lz < 16; lz++) {
      for (let lx = 0; lx < 16; lx++) {
        const id = chunk.get(lx, y, lz);
        if (id === B.AIR) continue;
        const def = blockDef(id);
        if (!def) continue;
        const x = ox + lx;
        const z = oz + lz;
        if (id === B.LAVA) {
          meshCube(world, x, y, z, id, buckets);
        } else if (def.shape === "cube" || def.shape === "water") {
          meshCube(world, x, y, z, id, buckets);
        } else if (def.shape === "cross") {
          meshCross(world, x, y, z, id, buckets);
        } else if (def.shape === "torch") {
          meshTorch(world, x, y, z, buckets);
        }
      }
    }
  }
  return buckets;
}

/** Convert buckets to BufferGeometry (positions are already in world space). */
export function bucketToGeometry(b: MeshBucket): THREE.BufferGeometry | null {
  if (b.vertexCount === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
  geo.setAttribute("lightData", new THREE.Float32BufferAttribute(b.light, 3));
  geo.setAttribute("tint", new THREE.Float32BufferAttribute(b.tint, 3));
  geo.setIndex(b.indices);
  geo.computeBoundingSphere();
  return geo;
}
