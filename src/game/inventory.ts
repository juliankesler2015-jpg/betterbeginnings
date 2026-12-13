// ItemStack type + inventory manipulation helpers.
// An inventory is an array of (ItemStack | null). Slot 0..8 = hotbar in player
// inventories, 9..35 = backpack. Stack = { id, count, dur? }.

import { maxStack } from "./items";

export interface ItemStack {
  id: number;
  count: number;
  /** Remaining durability for tools/armor. */
  dur?: number;
}

export function makeStack(id: number, count = 1, dur?: number): ItemStack {
  const def = maxStack(id);
  const stack: ItemStack = { id, count };
  if (def === 1 && dur !== undefined) stack.dur = dur;
  return stack;
}

export function cloneStack(s: ItemStack | null): ItemStack | null {
  return s ? { ...s } : null;
}

export function sameItem(a: ItemStack | null, b: ItemStack | null): boolean {
  if (!a || !b) return false;
  if (a.id !== b.id) return false;
  if (a.dur !== undefined && b.dur !== undefined && a.dur !== b.dur) return false;
  if (a.dur !== undefined || b.dur !== undefined) return false;
  return true;
}

/** Add items to an inventory (hotbar-first ordering for slots after index start). Returns leftover count. */
export function addToInventory(
  inv: Array<ItemStack | null>,
  id: number,
  count: number,
  dur?: number,
  stackSize?: number,
): number {
  const cap = stackSize ?? maxStack(id);
  // First: fill existing matching stacks (non-durability items merge)
  if (cap > 1 && dur === undefined) {
    for (let i = 0; i < inv.length && count > 0; i++) {
      const s = inv[i];
      if (s && s.id === id && s.dur === undefined && s.count < cap) {
        const give = Math.min(cap - s.count, count);
        s.count += give;
        count -= give;
      }
    }
  }
  // Then: empty slots
  for (let i = 0; i < inv.length && count > 0; i++) {
    if (!inv[i]) {
      const give = Math.min(cap, count);
      inv[i] = makeStack(id, give, dur);
      count -= give;
    }
  }
  return count;
}

export function countItem(inv: Array<ItemStack | null>, id: number): number {
  let n = 0;
  for (const s of inv) if (s && s.id === id) n += s.count;
  return n;
}

/** Remove up to `count` of item id. Returns how many were removed. */
export function removeItem(inv: Array<ItemStack | null>, id: number, count: number): number {
  let need = count;
  for (let i = 0; i < inv.length && need > 0; i++) {
    const s = inv[i];
    if (s && s.id === id) {
      const take = Math.min(s.count, need);
      s.count -= take;
      need -= take;
      if (s.count <= 0) inv[i] = null;
    }
  }
  return count - need;
}

/** Consume 1 from a specific slot; clears slot when empty. */
export function consumeOne(slot: ItemStack | null): ItemStack | null {
  if (!slot) return null;
  slot.count -= 1;
  return slot.count <= 0 ? null : slot;
}

/** Serialize/deserialize inventories for saving. */
export function serializeInv(
  inv: Array<ItemStack | null>,
): Array<[number, number] | [number, number, number]> {
  return inv.map((s) =>
    s ? (s.dur !== undefined ? [s.id, s.count, s.dur] : [s.id, s.count]) : [0, 0],
  ) as Array<[number, number] | [number, number, number]>;
}

export function deserializeInv(
  data: Array<[number, number] | [number, number, number]> | unknown,
  size: number,
): Array<ItemStack | null> {
  const inv: Array<ItemStack | null> = new Array(size).fill(null);
  if (!Array.isArray(data)) return inv;
  for (let i = 0; i < Math.min(size, data.length); i++) {
    const entry = data[i] as [number, number, number?] | undefined;
    if (!entry || !entry[0]) continue;
    const id = entry[0]!;
    const count = entry[1] ?? 1;
    const dur = entry[2];
    const st = makeStack(id, count, dur);
    if (count > 0 && (dur === undefined || maxStack(id) === 1)) inv[i] = st;
    else if (count > 0) inv[i] = st;
  }
  return inv;
}
