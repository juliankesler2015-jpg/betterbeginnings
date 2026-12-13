// Tests for items, recipes, inventory and slot interactions.

import { describe, expect, it } from "vitest";
import { B } from "@/game/blocks";
import { I, ITEMS, toolSpeed } from "@/game/items";
import { RECIPES, matchRecipe, SMELTING, FUEL } from "@/game/recipes";
import {
  addToInventory,
  countItem,
  makeStack,
  removeItem,
  serializeInv,
  deserializeInv,
  type ItemStack,
} from "@/game/inventory";
import { slotClick } from "@/game/slots";

function armorSlotOk(stack: { id: number }, slot: number): boolean {
  const def = ITEMS[stack.id];
  if (!def?.armor) return false;
  const idx = { helmet: 0, chest: 1, legs: 2, boots: 3 }[def.armor];
  return idx === slot;
}
import { breakTime } from "@/game/player";

describe("items registry", () => {
  it("registers blocks as items", () => {
    expect(ITEMS[B.STONE]?.block).toBe(B.STONE);
    expect(ITEMS[B.PLANKS]?.name).toBe("Oak Planks");
  });

  it("has tools with tiers and speeds", () => {
    const woodPick = ITEMS[I.WOOD_PICKAXE]!;
    const ironPick = ITEMS[I.IRON_PICKAXE]!;
    expect(woodPick.tool).toBe("pickaxe");
    expect(toolSpeed(woodPick, "pickaxe")).toBe(2);
    expect(toolSpeed(ironPick, "pickaxe")).toBe(6);
    expect(toolSpeed(woodPick, "axe")).toBe(1);
  });

  it("has food definitions", () => {
    expect(ITEMS[I.BREAD]?.food?.hunger).toBe(5);
    expect(ITEMS[I.APPLE]?.food?.hunger).toBe(4);
  });

  it("every recipe references known items", () => {
    for (const r of RECIPES) {
      expect(ITEMS[r.out], `recipe output ${r.out}`).toBeDefined();
      if (r.pattern) {
        for (const row of r.pattern) {
          for (const id of row) if (id) expect(ITEMS[id], `pattern item ${id}`).toBeDefined();
        }
      }
      if (r.ingredients) {
        for (const id of r.ingredients) expect(ITEMS[id], `ingredient ${id}`).toBeDefined();
      }
    }
    for (const id of Object.keys(SMELTING)) expect(ITEMS[SMELTING[Number(id)]!]).toBeDefined();
    for (const id of Object.keys(FUEL)) expect(FUEL[Number(id)]).toBeGreaterThan(0);
  });
});

describe("recipe matching", () => {
  it("matches planks from a log (shapeless, any slot)", () => {
    const r = matchRecipe({ cells: [B.LOG_OAK, null, null, null], size: 2 });
    expect(r?.out).toBe(B.PLANKS);
    expect(r?.count).toBe(4);
  });

  it("matches sticks in 2x2 (vertical pair)", () => {
    const r = matchRecipe({ cells: [B.PLANKS, null, B.PLANKS, null], size: 2 });
    expect(r?.out).toBe(I.STICK);
  });

  it("matches offset patterns (crafting table centered in 3x3)", () => {
    const cells = new Array(9).fill(null);
    cells[4] = B.PLANKS;
    cells[5] = B.PLANKS;
    cells[7] = B.PLANKS;
    cells[8] = B.PLANKS;
    const r = matchRecipe({ cells, size: 3 });
    expect(r?.out).toBe(B.CRAFTING_TABLE);
  });

  it("requires a table for 3-wide recipes", () => {
    const cells = new Array(9).fill(null);
    cells[0] = B.COBBLESTONE;
    cells[1] = B.COBBLESTONE;
    cells[2] = B.COBBLESTONE;
    cells[3] = B.COBBLESTONE;
    cells[5] = B.COBBLESTONE;
    cells[6] = B.COBBLESTONE;
    cells[7] = B.COBBLESTONE;
    cells[8] = B.COBBLESTONE;
    const in2x2 = matchRecipe({
      cells: [B.COBBLESTONE, B.COBBLESTONE, B.COBBLESTONE, B.COBBLESTONE],
      size: 2,
    });
    expect(in2x2).toBeNull(); // furnace needs table
    const in3x3 = matchRecipe({ cells, size: 3 });
    expect(in3x3?.out).toBe(B.FURNACE);
  });

  it("matches a sword with tier head", () => {
    const cells = new Array(9).fill(null);
    cells[2] = I.IRON_INGOT;
    cells[5] = I.IRON_INGOT;
    cells[8] = I.STICK;
    const r = matchRecipe({ cells, size: 3 });
    expect(r?.out).toBe(I.IRON_SWORD);
  });

  it("rejects empty grids", () => {
    expect(matchRecipe({ cells: [null, null, null, null], size: 2 })).toBeNull();
  });
});

describe("inventory", () => {
  it("stacks identical items", () => {
    const inv = new Array(36).fill(null);
    expect(addToInventory(inv, B.STONE, 70)).toBe(0);
    expect(inv[0]!.count).toBe(64);
    expect(inv[1]!.count).toBe(6);
  });

  it("respects 64 cap and returns leftover", () => {
    const inv = new Array(3).fill(null);
    expect(addToInventory(inv, B.DIRT, 200)).toBe(8);
    expect(inv[0]!.count).toBe(64);
    expect(inv[2]!.count).toBe(64);
  });

  it("tools do not merge", () => {
    const inv = new Array(36).fill(null);
    addToInventory(inv, I.WOOD_SWORD, 1);
    addToInventory(inv, I.WOOD_SWORD, 1);
    expect(inv[0]!.count).toBe(1);
    expect(inv[1]!.count).toBe(1);
  });

  it("removeItem removes across stacks", () => {
    const inv = new Array(4).fill(null);
    inv[0] = makeStack(B.SAND, 10);
    inv[1] = makeStack(B.SAND, 5);
    expect(removeItem(inv, B.SAND, 12)).toBe(12);
    expect(countItem(inv, B.SAND)).toBe(3);
  });

  it("serialize roundtrip preserves stacks", () => {
    const inv = new Array(9).fill(null);
    inv[0] = makeStack(B.STONE, 12);
    inv[1] = makeStack(I.IRON_PICKAXE, 1, 200);
    const ser = serializeInv(inv);
    const back = deserializeInv(ser, 9);
    expect(back[0]).toEqual({ id: B.STONE, count: 12 });
    expect(back[1]!.id).toBe(I.IRON_PICKAXE);
    expect(back[1]!.dur).toBe(200);
  });
});

describe("slot interactions", () => {
  const mkInv = () => new Array(36).fill(null);

  it("left click picks up and puts down a stack", () => {
    const inv = mkInv();
    inv[0] = makeStack(B.STONE, 10);
    let cursor = slotClick(
      { area: "inv", index: 0 },
      "left",
      false,
      null,
      inv,
      [],
      [],
      null,
      null,
      () => false,
    ).cursor;
    expect(inv[0]).toBeNull();
    expect(cursor?.count).toBe(10);
    cursor = slotClick(
      { area: "inv", index: 5 },
      "left",
      false,
      cursor,
      inv,
      [],
      [],
      null,
      null,
      () => false,
    ).cursor;
    expect(inv[5]!.count).toBe(10);
    expect(cursor).toBeNull();
  });

  it("right click places one item", () => {
    const inv = mkInv();
    let cursor: ItemStack | null = makeStack(B.PLANKS, 5);
    cursor = slotClick(
      { area: "inv", index: 0 },
      "right",
      false,
      cursor,
      inv,
      [],
      [],
      null,
      null,
      () => false,
    ).cursor;
    expect(inv[0]!.count).toBe(1);
    expect(cursor!.count).toBe(4);
  });

  it("right click splits half", () => {
    const inv = mkInv();
    inv[2] = makeStack(B.SAND, 10);
    const cursor = slotClick(
      { area: "inv", index: 2 },
      "right",
      false,
      null,
      inv,
      [],
      [],
      null,
      null,
      () => false,
    ).cursor;
    expect(inv[2]!.count).toBe(5);
    expect(cursor!.count).toBe(5);
  });

  it("merges same items on left click", () => {
    const inv = mkInv();
    inv[0] = makeStack(B.STONE, 60);
    const cursor = makeStack(B.STONE, 10);
    const res = slotClick(
      { area: "inv", index: 0 },
      "left",
      false,
      cursor,
      inv,
      [],
      [],
      null,
      null,
      () => false,
    );
    expect(inv[0]!.count).toBe(64);
    expect(res.cursor!.count).toBe(6);
  });

  it("shift-click moves between container and inventory", () => {
    const inv = mkInv();
    const chest = new Array(27).fill(null);
    inv[0] = makeStack(B.COBBLESTONE, 8);
    slotClick({ area: "inv", index: 0 }, "left", true, null, inv, [], [], chest, null, () => false);
    expect(inv[0]).toBeNull();
    expect(chest[0]!.count).toBe(8);
  });

  it("armor slots only accept matching pieces", () => {
    const inv = mkInv();
    const armor = new Array(4).fill(null);
    const res = slotClick(
      { area: "armor", index: 0 },
      "left",
      false,
      makeStack(I.IRON_CHEST, 1),
      inv,
      [],
      armor,
      null,
      null,
      armorSlotOk,
    );
    expect(res.cursor!.id).toBe(I.IRON_CHEST); // rejected, stays on cursor
    const ok = slotClick(
      { area: "armor", index: 1 },
      "left",
      false,
      makeStack(I.IRON_CHEST, 1),
      inv,
      [],
      armor,
      null,
      null,
      armorSlotOk,
    );
    expect(ok.cursor).toBeNull();
    expect(armor[1]!.id).toBe(I.IRON_CHEST);
  });

  it("furnace fuel goes to fuel slot via shift-click", () => {
    const inv = mkInv();
    inv[0] = makeStack(I.COAL, 3);
    const furnace = { input: null, fuel: null, output: null } as {
      input: ItemStack | null;
      fuel: ItemStack | null;
      output: ItemStack | null;
    };
    slotClick(
      { area: "inv", index: 0 },
      "left",
      true,
      null,
      inv,
      [],
      [],
      null,
      furnace,
      () => false,
    );
    expect(furnace.fuel!.count).toBe(3);
    expect(inv[0]).toBeNull();
  });
});

describe("mining times", () => {
  it("stone requires a pickaxe tier", () => {
    const hand = breakTime(B.STONE, null);
    expect(hand.drops).toBe(false);
    expect(hand.time).toBeGreaterThan(5);
    const woodPick = breakTime(B.STONE, makeStack(I.WOOD_PICKAXE, 1));
    expect(woodPick.drops).toBe(true);
    expect(woodPick.time).toBeLessThan(hand.time);
  });

  it("diamond ore needs an iron pick", () => {
    expect(breakTime(B.DIAMOND_ORE, makeStack(I.STONE_PICKAXE, 1)).drops).toBe(false);
    expect(breakTime(B.DIAMOND_ORE, makeStack(I.IRON_PICKAXE, 1)).drops).toBe(true);
  });

  it("bedrock cannot be mined", () => {
    expect(Number.isFinite(breakTime(B.BEDROCK, null).time)).toBe(false);
  });

  it("dirt is fast by hand", () => {
    const t = breakTime(B.DIRT, null);
    expect(t.drops).toBe(true);
    expect(t.time).toBeLessThan(1.5);
  });
});
