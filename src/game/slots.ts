// Slot interaction logic shared by inventory/crafting/furnace/chest screens.
// Pure functions — unit tested.

import { maxStack } from "./items";
import { makeStack, sameItem, type ItemStack } from "./inventory";
import { FUEL, SMELTING } from "./recipes";

export type SlotArea =
  | "inv" // 36 slots (0-8 hotbar)
  | "craft" // crafting grid
  | "craftOut"
  | "armor"
  | "furnaceIn"
  | "furnaceFuel"
  | "furnaceOut"
  | "chest"
  | "creative";

export interface SlotRef {
  area: SlotArea;
  index: number;
}

/** Resolve a live stack reference for a slot. */
export function getSlotStack(
  ref: SlotRef,
  inv: Array<ItemStack | null>,
  crafting: Array<ItemStack | null>,
  armor: Array<ItemStack | null>,
  chest: Array<ItemStack | null> | null,
  furnace: { input: ItemStack | null; fuel: ItemStack | null; output: ItemStack | null } | null,
): ItemStack | null {
  switch (ref.area) {
    case "inv":
      return inv[ref.index] ?? null;
    case "craft":
      return crafting[ref.index] ?? null;
    case "craftOut":
      return crafting[9] ?? null;
    case "armor":
      return armor[ref.index] ?? null;
    case "chest":
      return chest ? (chest[ref.index] ?? null) : null;
    case "furnaceIn":
      return furnace?.input ?? null;
    case "furnaceFuel":
      return furnace?.fuel ?? null;
    case "furnaceOut":
      return furnace?.output ?? null;
    case "creative":
      return null;
  }
}

function setSlotStack(
  ref: SlotRef,
  stack: ItemStack | null,
  inv: Array<ItemStack | null>,
  crafting: Array<ItemStack | null>,
  armor: Array<ItemStack | null>,
  chest: Array<ItemStack | null> | null,
  furnace: { input: ItemStack | null; fuel: ItemStack | null; output: ItemStack | null } | null,
): void {
  switch (ref.area) {
    case "inv":
      inv[ref.index] = stack;
      break;
    case "craft":
      crafting[ref.index] = stack;
      break;
    case "armor":
      armor[ref.index] = stack;
      break;
    case "chest":
      if (chest) chest[ref.index] = stack;
      break;
    case "furnaceIn":
      if (furnace) furnace.input = stack;
      break;
    case "furnaceFuel":
      if (furnace) furnace.fuel = stack;
      break;
    case "furnaceOut":
      if (furnace) furnace.output = stack;
      break;
    case "craftOut":
    case "creative":
      break;
  }
}

export interface SlotClickResult {
  /** New cursor stack. */
  cursor: ItemStack | null;
  /** Call this to re-run crafting output after grid changes. */
  recraft?: boolean;
  /** Sound to play. */
  sound?: string;
}

/**
 * Handle a click on a slot with a cursor stack.
 * @param armorOk whether the armor slot accepts the cursor item
 */
export function slotClick(
  ref: SlotRef,
  button: "left" | "right",
  shift: boolean,
  cursorIn: ItemStack | null,
  inv: Array<ItemStack | null>,
  crafting: Array<ItemStack | null>,
  armor: Array<ItemStack | null>,
  chest: Array<ItemStack | null> | null,
  furnace: { input: ItemStack | null; fuel: ItemStack | null; output: ItemStack | null } | null,
  armorOk: (stack: ItemStack, slot: number) => boolean,
): SlotClickResult {
  // Creative palette: click picks a fresh stack
  if (ref.area === "creative") {
    return { cursor: cursorIn };
  }

  const stack = getSlotStack(ref, inv, crafting, armor, chest, furnace);
  const result: SlotClickResult = { cursor: cursorIn };

  // Shift-click: quick move between areas
  if (shift) {
    if (!stack) return result;
    return shiftMove(ref, stack, inv, crafting, armor, chest, furnace, armorOk);
  }

  const cap = maxStack(stack?.id ?? cursorIn?.id ?? 0);

  // Output slots: take-only
  if (ref.area === "craftOut" || ref.area === "furnaceOut") {
    if (!stack) return result;
    if (!cursorIn) {
      result.cursor = stack;
      setSlotStack(ref, null, inv, crafting, armor, chest, furnace);
      result.sound = "click";
      result.recraft = true;
      return result;
    }
    if (sameItem(cursorIn, stack) && cursorIn.count + stack.count <= cap) {
      cursorIn.count += stack.count;
      setSlotStack(ref, null, inv, crafting, armor, chest, furnace);
      result.recraft = true;
      result.sound = "click";
      return result;
    }
    return result;
  }

  if (button === "right") {
    // Right-click: place one / split half
    if (cursorIn) {
      if (ref.area === "armor" && !armorOk(cursorIn, ref.index)) return result;
      if (!stack) {
        setSlotStack(
          ref,
          makeStack(cursorIn.id, 1, cursorIn.dur),
          inv,
          crafting,
          armor,
          chest,
          furnace,
        );
        cursorIn.count -= 1;
        if (cursorIn.count <= 0) result.cursor = null;
        result.sound = "click";
        result.recraft = ref.area === "craft";
        return result;
      }
      if (sameItem(cursorIn, stack) && stack.count < cap) {
        stack.count += 1;
        cursorIn.count -= 1;
        if (cursorIn.count <= 0) result.cursor = null;
        result.sound = "click";
        result.recraft = ref.area === "craft";
        return result;
      }
      return result;
    }
    if (stack && stack.count > 1) {
      const half = Math.ceil(stack.count / 2);
      const kept = stack.count - half;
      const taken = makeStack(stack.id, half, stack.dur);
      stack.count = kept;
      if (kept <= 0) setSlotStack(ref, null, inv, crafting, armor, chest, furnace);
      result.cursor = taken;
      result.sound = "click";
      result.recraft = ref.area === "craft";
      return result;
    }
    if (stack) {
      setSlotStack(ref, null, inv, crafting, armor, chest, furnace);
      result.cursor = stack;
      result.sound = "click";
      result.recraft = ref.area === "craft";
      return result;
    }
    return result;
  }

  // Left click
  if (cursorIn) {
    if (ref.area === "armor" && !armorOk(cursorIn, ref.index)) return result;
    if (!stack) {
      setSlotStack(ref, cursorIn, inv, crafting, armor, chest, furnace);
      result.cursor = null;
      result.sound = "click";
      result.recraft = ref.area === "craft";
      return result;
    }
    if (sameItem(cursorIn, stack) && stack.dur === undefined && cursorIn.dur === undefined) {
      const give = Math.min(cap - stack.count, cursorIn.count);
      stack.count += give;
      cursorIn.count -= give;
      if (cursorIn.count <= 0) result.cursor = null;
      result.sound = "click";
      result.recraft = ref.area === "craft";
      return result;
    }
    // swap
    setSlotStack(ref, cursorIn, inv, crafting, armor, chest, furnace);
    result.cursor = stack;
    result.sound = "click";
    result.recraft = ref.area === "craft";
    return result;
  }
  if (stack) {
    setSlotStack(ref, null, inv, crafting, armor, chest, furnace);
    result.cursor = stack;
    result.sound = "click";
    result.recraft = ref.area === "craft";
    return result;
  }
  return result;
}

/** Shift-click quick move. */
function shiftMove(
  ref: SlotRef,
  stack: ItemStack,
  inv: Array<ItemStack | null>,
  crafting: Array<ItemStack | null>,
  armor: Array<ItemStack | null>,
  chest: Array<ItemStack | null> | null,
  furnace: { input: ItemStack | null; fuel: ItemStack | null; output: ItemStack | null } | null,
  armorOk: (stack: ItemStack, slot: number) => boolean,
): SlotClickResult {
  const result: SlotClickResult = { cursor: null };
  const isPlayerInv = ref.area === "inv";
  const removeFrom = (where: SlotRef) =>
    setSlotStack(where, null, inv, crafting, armor, chest, furnace);

  // From container/craft/output → into player inventory
  if (ref.area === "craftOut" || ref.area === "furnaceOut") {
    // Take the whole stack into inventory
    const left = addToInvRange(inv, stack);
    if (left === 0) {
      removeFrom(ref);
      result.recraft = ref.area === "craftOut";
      result.sound = "click";
      return result;
    }
    stack.count = left;
    result.sound = "click";
    return result;
  }

  if (!isPlayerInv) {
    // armor pieces going the right way
    if (ref.area === "armor") return result;
    const left = addToInvRange(inv, stack);
    if (left === 0) {
      removeFrom(ref);
      result.recraft = true;
    } else {
      stack.count = left;
      result.recraft = true;
    }
    result.sound = "click";
    return result;
  }

  // From player inventory → open container, furnace inputs, or armor
  if (chest) {
    const left = addToRange(chest, stack);
    if (left === 0) {
      removeFrom(ref);
      result.sound = "click";
      return result;
    }
    stack.count = left;
    result.sound = "click";
    return result;
  }
  if (furnace) {
    // smeltable → input, fuel → fuel, else input
    if (SMELTING[stack.id] !== undefined) {
      const target = furnace.input;
      if (!target) {
        furnace.input = stack;
        removeFrom(ref);
        result.sound = "click";
        return result;
      }
      if (sameItem(target, stack) && target.count + stack.count <= maxStack(stack.id)) {
        target.count += stack.count;
        removeFrom(ref);
        result.sound = "click";
        return result;
      }
    }
    if (FUEL[stack.id] !== undefined) {
      const target = furnace.fuel;
      if (!target) {
        furnace.fuel = stack;
        removeFrom(ref);
        result.sound = "click";
        return result;
      }
      if (sameItem(target, stack) && target.count + stack.count <= maxStack(stack.id)) {
        target.count += stack.count;
        removeFrom(ref);
        result.sound = "click";
        return result;
      }
    }
    if (SMELTING[stack.id] === undefined && FUEL[stack.id] === undefined) {
      const target = furnace.input;
      if (!target) {
        furnace.input = stack;
        removeFrom(ref);
        result.sound = "click";
        return result;
      }
    }
    return result;
  }
  // No container open: try armor slots first, else within inventory
  for (let i = 0; i < 4; i++) {
    if (!armor[i] && armorOk(stack, i)) {
      armor[i] = stack;
      removeFrom(ref);
      result.sound = "click";
      return result;
    }
  }
  // hotbar ↔ backpack swap
  const [lo, hi] = ref.index <= 8 ? [9, 36] : [0, 9];
  const left = addToRangeSlice(inv, stack, lo, hi);
  if (left === 0) {
    removeFrom(ref);
    result.sound = "click";
    return result;
  }
  stack.count = left;
  result.sound = "click";
  return result;
}

function addToInvRange(inv: Array<ItemStack | null>, stack: ItemStack): number {
  return addToRangeSlice(inv, stack, 0, inv.length);
}

function addToRange(inv: Array<ItemStack | null>, stack: ItemStack): number {
  return addToRangeSlice(inv, stack, 0, inv.length);
}

function addToRangeSlice(
  inv: Array<ItemStack | null>,
  stack: ItemStack,
  lo: number,
  hi: number,
): number {
  let count = stack.count;
  const cap = maxStack(stack.id);
  if (cap > 1 && stack.dur === undefined) {
    for (let i = lo; i < hi && count > 0; i++) {
      const s = inv[i];
      if (s && s.id === stack.id && s.dur === undefined && s.count < cap) {
        const give = Math.min(cap - s.count, count);
        s.count += give;
        count -= give;
      }
    }
  }
  for (let i = lo; i < hi && count > 0; i++) {
    if (!inv[i]) {
      inv[i] = makeStack(stack.id, count, stack.dur);
      count = 0;
    }
  }
  return count;
}
