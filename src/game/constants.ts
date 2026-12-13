// Core engine constants shared across all game modules.

export const CHUNK_SIZE = 16;
export const WORLD_HEIGHT = 96;
export const SEA_LEVEL = 32;

export const CHUNK_AREA = CHUNK_SIZE * CHUNK_SIZE;
export const CHUNK_VOLUME = CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE;

/** Local index inside a chunk: x | z<<4 | y<<8 */
export function blockIndex(x: number, y: number, z: number): number {
  return (y << 8) | (z << 4) | x;
}

export function decodeIndex(idx: number): { x: number; y: number; z: number } {
  return { x: idx & 15, y: idx >> 8, z: (idx >> 4) & 15 };
}

export type GameMode = "survival" | "creative" | "hardcore";

export const DAY_LENGTH = 600; // seconds for a full day/night cycle
export const TICK_INTERVAL = 0.05; // fixed step for entity/AI updates

// Player physics
export const GRAVITY = 28;
export const JUMP_VELOCITY = 8.6;
export const PLAYER_WIDTH = 0.6;
export const PLAYER_HEIGHT = 1.8;
export const PLAYER_EYE = 1.62;
export const WALK_SPEED = 4.3;
export const SPRINT_SPEED = 5.9;
export const SNEAK_SPEED = 1.5;
export const FLY_SPEED = 11;
export const REACH_SURVIVAL = 4.6;
export const REACH_CREATIVE = 6.0;

// World interaction
export const LAVA_DAMAGE = 3;
export const FALL_DAMAGE_THRESHOLD = 3.2;
export const DROWN_SECONDS = 12;

// Spawning
export const HOSTILE_CAP = 14;
export const HOSTILE_CAP_HARD = 22;
export const PASSIVE_CAP = 10;
export const DESPAWN_DIST = 96;
export const MOB_SPAWN_INTERVAL = 2.5;

export const AUTOSAVE_INTERVAL = 20;

export const MAX_STACK = 64;

export type ScreenName =
  | "none"
  | "inventory"
  | "crafting"
  | "furnace"
  | "chest"
  | "creative"
  | "pause"
  | "death"
  | "sleep";

export function chunkKey(cx: number, cz: number): string {
  return cx + "," + cz;
}

export function posKey(x: number, y: number, z: number): string {
  return x + "," + y + "," + z;
}

export function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}
