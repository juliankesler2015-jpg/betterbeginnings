// Chunk: a 16xWORLD_HEIGHTx16 column of blocks + light + meshing state.

import { WORLD_HEIGHT, CHUNK_SIZE, CHUNK_VOLUME, CHUNK_AREA, blockIndex } from "./constants";
import type { BiomeId } from "./worldgen";
import type { MeshBucket } from "./mesher";

export type ChunkState = "empty" | "generated" | "lit" | "meshed";

export class Chunk {
  readonly cx: number;
  readonly cz: number;
  blocks: Uint8Array;
  sky: Uint8Array;
  blk: Uint8Array;
  /** Topmost non-air block per column (for sky init, rain, spawning). */
  heights: Uint8Array;
  biomes: Uint8Array;
  state: ChunkState = "empty";
  /** Bumped whenever geometry/light changes; used by mesher cache. */
  meshVersion = 0;
  meshDirty = false;
  /** Three.js mesh data (set by the renderer layer). */
  opaqueMesh: MeshBucket | null = null;
  cutoutMesh: MeshBucket | null = null;
  waterMesh: MeshBucket | null = null;

  constructor(cx: number, cz: number) {
    this.cx = cx;
    this.cz = cz;
    this.blocks = new Uint8Array(CHUNK_VOLUME);
    this.sky = new Uint8Array(CHUNK_VOLUME);
    this.blk = new Uint8Array(CHUNK_VOLUME);
    this.heights = new Uint8Array(CHUNK_AREA);
    this.biomes = new Uint8Array(CHUNK_AREA);
  }

  get(x: number, y: number, z: number): number {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    return this.blocks[blockIndex(x, y, z)] ?? 0;
  }

  set(x: number, y: number, z: number, id: number): void {
    if (y < 0 || y >= WORLD_HEIGHT) return;
    this.blocks[blockIndex(x, y, z)] = id;
  }

  getSky(x: number, y: number, z: number): number {
    if (y < 0) return 0;
    if (y >= WORLD_HEIGHT) return 15;
    return this.sky[blockIndex(x, y, z)] ?? 0;
  }

  setSky(x: number, y: number, z: number, v: number): void {
    if (y < 0 || y >= WORLD_HEIGHT) return;
    this.sky[blockIndex(x, y, z)] = v;
  }

  getBlk(x: number, y: number, z: number): number {
    if (y < 0 || y >= WORLD_HEIGHT) return 0;
    return this.blk[blockIndex(x, y, z)] ?? 0;
  }

  setBlk(x: number, y: number, z: number, v: number): void {
    if (y < 0 || y >= WORLD_HEIGHT) return;
    this.blk[blockIndex(x, y, z)] = v;
  }

  biomeAt(lx: number, lz: number): BiomeId {
    return (this.biomes[lz * CHUNK_SIZE + lx] ?? 0) as BiomeId;
  }

  dispose(): void {
    this.opaqueMesh = null;
    this.cutoutMesh = null;
    this.waterMesh = null;
  }
}
