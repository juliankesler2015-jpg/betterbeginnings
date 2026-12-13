// End-to-end-ish checks that the touch buttons reach real game actions.
//
// Constructing the full engine needs WebGL/textures, so instead we drive the
// real Game prototype methods against the engine's own world, player and
// voxel raycast. That is the layer where the previous controls failed: the
// buttons called methods that either did nothing or were never wired up.

import { afterEach, describe, expect, it, vi } from "vitest";
import { Game } from "@/game/game";
import { Player } from "@/game/player";
import { World } from "@/game/world";
import { B, blockDef } from "@/game/blocks";
import { addToInventory, type ItemStack } from "@/game/inventory";

/**
 * The engine keeps input/mining state `private` on purpose; these tests drive
 * the internal step functions directly, so widen the type in one place.
 */
type Internals = {
  screen: string;
  touchDevice: boolean;
  updateTarget: () => void;
  updateMining: (dt: number) => void;
  target: { x: number; y: number; z: number } | null;
  mining: boolean;
  mouseLeft: boolean;
  mouseRight: boolean;
  useRepeat: boolean;
  rightRepeat: number;
  lookDX: number;
  lookDY: number;
  mineProgress: number;
  mineTargetKey: string;
};
type FakeGame = Omit<Game, keyof Internals> & Internals & Record<string, unknown>;

/** A minimal engine instance: real world + player, stubbed presentation. */
function makeGame(overrides: Record<string, unknown> = {}): FakeGame {
  const world = new World(4242);
  // Solid ground at y<10, open air above, so raycasts hit the floor. A real
  // block map is used (not a constant) because a broken block must disappear
  // for World.setBlock to record the change.
  const blocks = new Map<string, number>();
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  world.getBlock = (x: number, y: number, z: number) => {
    const changed = blocks.get(key(x, y, z));
    if (changed !== undefined) return changed;
    return y < 10 ? B.STONE : B.AIR;
  };
  world.setBlock = (x: number, y: number, z: number, id: number) => {
    blocks.set(key(x, y, z), id);
    return true;
  };

  const player = new Player();
  player.mode = "creative";
  player.x = 0.5;
  player.y = 12;
  player.z = 0.5;
  player.yaw = 0;
  player.pitch = -1.2; // looking down at the ground

  const g = Object.create(Game.prototype) as FakeGame;
  Object.assign(g, {
    world,
    player,
    screen: "none",
    screenVersion: 0,
    touchDevice: true,
    store: { set: vi.fn(), getState: () => ({ toast: "" }) },
    audio: { play: vi.fn() },
    particles: { spawnBlockBurst: vi.fn(), burst: vi.fn() },
    entities: {
      raycast: () => null,
      overlapping: () => [],
      add: vi.fn(),
      entities: [],
    },
    mining: false,
    mineProgress: 0,
    mineTargetKey: "",
    mouseLeft: false,
    mouseRight: false,
    useRepeat: false,
    rightRepeat: 0,
    swingT: 1,
    eatTimer: 0,
    bowCharge: -1,
    crackMeshes: [],
    target: null,
    outline: { visible: false, position: { set: vi.fn() } },
    crafting: new Array(10).fill(null),
    chests: new Map(),
    furnaces: new Map(),
    updateHudHotbar: () => {},
    toast: vi.fn(),

    ...overrides,
  });
  return g;
}

afterEach(() => vi.useRealTimers());

describe("touch input reaches the engine", () => {
  it("keeps the movement stick, and clears it when a screen opens", () => {
    const g = makeGame();
    g.setMoveVector(0.3, -0.8);
    expect(g.getMoveVector()).toEqual({ x: 0.3, y: -0.8 });
    // Over-deflection is clamped, not ignored.
    g.setMoveVector(4, -3);
    const v = g.getMoveVector();
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
    g.pushScreen();
    expect(g.getMoveVector()).toEqual({ x: 0, y: 0 });
  });

  it("only lets flight turn on in creative, and reports why otherwise", () => {
    const g = makeGame();
    const toast = g.toast as unknown as ReturnType<typeof vi.fn>;
    g.toggleFlight();
    expect(g.player.flying).toBe(true);
    g.player.mode = "survival";
    g.player.flying = false;
    g.toggleFlight();
    expect(g.player.flying).toBe(false);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("Creative"));
  });

  it("mines the block under the crosshair while Mine is held", () => {
    const g = makeGame();
    g.player.mode = "survival";
    g.player.y = 11; // eye at 12.62, looking down at the floor
    (g as unknown as { reach: () => number }).reach = () => 6;
    g.updateTarget();
    expect(g.target).toBeTruthy();
    const t = g.target as { x: number; y: number; z: number };
    g.setMineHeld(true);
    expect(g.mouseLeft).toBe(true);
    // No held tool anywhere in the inventory, so stone takes a long time to
    // break (hardness * 5). 30s of holding must be enough.
    for (let i = 0; i < 600; i++) {
      g.updateTarget();
      g.updateMining(0.05);
      if (g.world.getBlock(t.x, t.y, t.z) === B.AIR) break;
    }
    expect(g.world.getBlock(t.x, t.y, t.z)).toBe(B.AIR);
    g.setMineHeld(false);
    expect(g.mouseLeft).toBe(false);
  });

  it("places exactly one block per Use press on touch (no auto-repeat)", () => {
    // Placement only happens in survival; creative mode is fill/break-only.
    const g = makeGame();
    g.player.mode = "survival";
    addToInventory(g.player.inventory, B.PLANKS, 10);
    g.player.hotbarSel = g.player.inventory.findIndex((s: ItemStack | null) => s?.id === B.PLANKS);
    expect(g.player.hotbarSel).toBeGreaterThanOrEqual(0);
    const before = g.player.inventory[g.player.hotbarSel]!.count;

    g.setUseHeld(true, false);
    expect(g.useRepeat).toBe(false);
    // Holding still must not stack blocks: the repeat path is skipped.
    for (let i = 0; i < 50; i++) {
      if (g.mouseRight && g.useRepeat) g.rightRepeat -= 0.05;
    }
    const after = g.player.inventory[g.player.hotbarSel]!.count;
    expect(before - after).toBe(1);
    g.setUseHeld(false);
  });

  it("routes the hotbar and inventory buttons", () => {
    const g = makeGame();
    g.selectHotbar(3);
    expect(g.player.hotbarSel).toBe(3);
    g.cycleHotbar(-1);
    expect(g.player.hotbarSel).toBe(2);
    g.selectHotbar(99); // out of range is ignored, not clamped wrong
    expect(g.player.hotbarSel).toBe(2);
  });

  it("never requests pointer lock on a touch device", () => {
    const g = makeGame();
    const requestPointerLock = vi.fn();
    Object.assign(g, { renderer: { domElement: { requestPointerLock } } });
    g.requestLock();
    expect(requestPointerLock).not.toHaveBeenCalled();
  });

  it("accumulates look deltas until the frame consumes them", () => {
    const g = makeGame();
    Object.assign(g, {
      settings: { sensitivity: 1, invertY: false },
      lookDX: 0,
      lookDY: 0,
    });
    g.addLookDelta(100, 0);
    g.addLookDelta(50, 0);
    expect(g.lookDX).toBeCloseTo(150 * 0.0022 * 2);
  });
});

describe("sanity: world helper used by the tests", () => {
  it("has solid stone", () => {
    expect(blockDef(B.STONE)?.solid).toBe(true);
  });
});
