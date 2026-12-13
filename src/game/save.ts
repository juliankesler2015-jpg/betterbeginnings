// World persistence: localStorage-backed world index + per-world save data.

import type { GameMode } from "./constants";

export interface WorldMeta {
  id: string;
  name: string;
  seed: number;
  seedText: string;
  mode: GameMode;
  createdAt: number;
  playedMs: number;
  over?: boolean;
}

export interface FurnaceData {
  input: [number, number, number?] | null;
  fuel: [number, number, number?] | null;
  output: [number, number, number?] | null;
  burn: number;
  burnMax: number;
  cook: number;
}

export interface SaveDataV1 {
  version: 1;
  time: number;
  weather: string;
  weatherTimer: number;
  player: Record<string, unknown>;
  diffs: Record<string, number[]>;
  chests: Record<string, Array<[number, number] | [number, number, number] | null>>;
  furnaces: Record<string, FurnaceData>;
  playedMs: number;
  over?: boolean;
}

const INDEX_KEY = "bb.worlds.index";
const WORLD_KEY = "bb.world.";

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function listWorlds(): WorldMeta[] {
  const arr = safeParse<WorldMeta[]>(localStorage.getItem(INDEX_KEY));
  return Array.isArray(arr) ? arr : [];
}

function saveIndex(list: WorldMeta[]): void {
  localStorage.setItem(INDEX_KEY, JSON.stringify(list));
}

export function createWorldMeta(
  name: string,
  seed: number,
  seedText: string,
  mode: GameMode,
): WorldMeta {
  const meta: WorldMeta = {
    id: "w" + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36),
    name,
    seed,
    seedText,
    mode,
    createdAt: Date.now(),
    playedMs: 0,
  };
  const list = listWorlds();
  list.unshift(meta);
  saveIndex(list);
  return meta;
}

export function deleteWorld(id: string): void {
  const list = listWorlds().filter((w) => w.id !== id);
  saveIndex(list);
  try {
    localStorage.removeItem(WORLD_KEY + id);
  } catch {
    // ignore
  }
}

export function loadWorld(id: string): SaveDataV1 | null {
  return safeParse<SaveDataV1>(localStorage.getItem(WORLD_KEY + id));
}

export function saveWorld(id: string, data: SaveDataV1): boolean {
  try {
    localStorage.setItem(WORLD_KEY + id, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function updateMeta(meta: WorldMeta): void {
  const list = listWorlds();
  const idx = list.findIndex((w) => w.id === meta.id);
  if (idx >= 0) {
    list[idx] = meta;
  } else {
    list.unshift(meta);
  }
  saveIndex(list);
}
