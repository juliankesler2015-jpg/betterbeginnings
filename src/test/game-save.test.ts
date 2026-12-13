// Tests for persistence (localStorage world index + save data) and mining tiers.

import { beforeEach, describe, expect, it } from "vitest";
import { B } from "@/game/blocks";
import { I } from "@/game/items";
import { makeStack } from "@/game/inventory";
import { breakTime } from "@/game/player";
import {
  createWorldMeta,
  deleteWorld,
  listWorlds,
  loadWorld,
  saveWorld,
  updateMeta,
  type SaveDataV1,
} from "@/game/save";

describe("world persistence", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("creates, lists, updates and deletes world metadata", () => {
    const meta = createWorldMeta("Test World", 12345, "12345", "survival");
    expect(meta.name).toBe("Test World");
    expect(meta.seed).toBe(12345);
    expect(meta.mode).toBe("survival");
    expect(listWorlds()).toHaveLength(1);

    updateMeta({ ...meta, name: "Renamed", playedMs: 5000 });
    const after = listWorlds();
    expect(after).toHaveLength(1);
    expect(after[0]!.name).toBe("Renamed");
    expect(after[0]!.playedMs).toBe(5000);

    deleteWorld(meta.id);
    expect(listWorlds()).toHaveLength(0);
    expect(loadWorld(meta.id)).toBeNull();
  });

  it("round-trips save data through localStorage", () => {
    const meta = createWorldMeta("Save World", 777, "777", "creative");
    const data: SaveDataV1 = {
      version: 1,
      time: 0.3,
      weather: "clear",
      weatherTimer: 120,
      player: { x: 8.5, y: 40, z: -3.25, yaw: 1.2, health: 17, food: 20, mode: "creative" },
      diffs: { "0,0": [5, 1, 3], "-1,2": [200, 4] },
      chests: { "5,40,-6": [[B.COBBLESTONE, 32], null, null] },
      furnaces: {
        "1,35,2": {
          input: [B.IRON_ORE, 5],
          fuel: [I.COAL, 3],
          output: null,
          burn: 4.5,
          burnMax: 8,
          cook: 12,
        },
      },
      playedMs: 90_000,
    };
    expect(saveWorld(meta.id, data)).toBe(true);

    const loaded = loadWorld(meta.id);
    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(1);
    expect(loaded!.time).toBeCloseTo(0.3);
    expect(loaded!.player["x"]).toBe(8.5);
    expect(loaded!.diffs["0,0"]).toEqual([5, 1, 3]);
    expect(loaded!.diffs["-1,2"]).toEqual([200, 4]);
    expect(loaded!.chests["5,40,-6"]![0]).toEqual([B.COBBLESTONE, 32]);
    expect(loaded!.chests["5,40,-6"]![1]).toBeNull();
    expect(loaded!.furnaces["1,35,2"]!.input).toEqual([B.IRON_ORE, 5]);
    expect(loaded!.furnaces["1,35,2"]!.burn).toBeCloseTo(4.5);
    expect(loaded!.playedMs).toBe(90_000);
  });

  it("marks worlds over and still loads their data", () => {
    const meta = createWorldMeta("Hardcore", 1, "1", "hardcore");
    updateMeta({ ...meta, over: true });
    saveWorld(meta.id, {
      version: 1,
      time: 0.5,
      weather: "clear",
      weatherTimer: 0,
      player: {},
      diffs: {},
      chests: {},
      furnaces: {},
      playedMs: 10,
    });
    const list = listWorlds();
    expect(list[0]!.over).toBe(true);
    expect(loadWorld(meta.id)).not.toBeNull();
  });
});

describe("breakTime mining tiers", () => {
  it("gives instant break for zero hardness", () => {
    expect(breakTime(B.AIR, null).time).toBe(0);
  });

  it("makes bedrock unbreakable", () => {
    const r = breakTime(B.BEDROCK, null);
    expect(Number.isFinite(r.time)).toBe(false);
    expect(r.drops).toBe(false);
  });

  it("is faster with the correct tool tier and gates drops by tier", () => {
    const hand = breakTime(B.STONE, null);
    const woodPick = breakTime(B.STONE, makeStack(I.WOOD_PICKAXE));
    const stonePick = breakTime(B.STONE, makeStack(I.STONE_PICKAXE));
    expect(hand.drops).toBe(false); // stone needs tier 1
    expect(woodPick.drops).toBe(true);
    expect(woodPick.time).toBeLessThan(hand.time);
    expect(stonePick.time).toBeLessThan(woodPick.time);

    // dirt is harvestable by hand
    expect(breakTime(B.DIRT, null).drops).toBe(true);

    // diamond ore requires an iron pick (tier 3)
    expect(breakTime(B.DIAMOND_ORE, makeStack(I.STONE_PICKAXE)).drops).toBe(false);
    expect(breakTime(B.DIAMOND_ORE, makeStack(I.IRON_PICKAXE)).drops).toBe(true);
  });
});
