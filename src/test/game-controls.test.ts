import { describe, expect, it } from "vitest";
import { Player, movementAxis, type PlayerInput } from "@/game/player";
import { B } from "@/game/blocks";
import { World } from "@/game/world";

const idle: PlayerInput = {
  forward: false,
  back: false,
  left: false,
  right: false,
  jump: false,
  sneak: false,
  sprint: false,
};
function setup(mode: Player["mode"]) {
  const world = new World(123);
  world.getBlock = (_x, y, _z) => (y < 10 ? B.STONE : B.AIR);
  const player = new Player();
  player.mode = mode;
  player.y = 10;
  player.onGround = true;
  return { player, world };
}

describe("jump and flight controls", () => {
  it("jump lifts a grounded survival player", () => {
    const { player, world } = setup("survival");
    player.update(0.05, world, { ...idle, jump: true });
    expect(player.y).toBeGreaterThan(10);
  });
  it.each(["survival", "hardcore"] as const)("cannot enable flight in %s", (mode) => {
    const { player } = setup(mode);
    player.toggleFlight();
    expect(player.flying).toBe(false);
  });
  it("flight stays armed on the ground until Jump is held, then rises", () => {
    const { player, world } = setup("creative");
    player.toggleFlight();
    player.update(0.05, world, idle);
    expect(player.flying).toBe(true);
    for (let i = 0; i < 10; i++) player.update(0.05, world, { ...idle, jump: true });
    expect(player.y).toBeGreaterThan(12);
    player.update(0.05, world, idle);
    expect(player.velY).toBeLessThan(6);
    player.toggleFlight();
    expect(player.flying).toBe(false);
    expect(player.velY).toBe(0);
  });
});

describe("touch controls reach the physics, not just the buttons", () => {
  // The stick reports screen space: -y is forward, +x is right.
  it("walks forward on a full-up stick and stays put on a dead zone", () => {
    const { player, world } = setup("survival");
    player.yaw = 0; // looking toward -z
    for (let i = 0; i < 20; i++) player.update(0.05, world, { ...idle, moveX: 0, moveY: -1 });
    expect(player.z).toBeLessThan(-0.5);

    player.x = 0;
    player.z = 0;
    player.velX = 0;
    player.velZ = 0;
    for (let i = 0; i < 20; i++) player.update(0.05, world, { ...idle, moveX: 0, moveY: 0 });
    expect(Math.abs(player.z)).toBeLessThan(1e-6);
  });

  it("scales walking speed with how far the stick is pushed", () => {
    const full = setup("survival");
    const half = setup("survival");
    for (let i = 0; i < 25; i++) {
      full.player.update(0.05, full.world, { ...idle, moveX: 0, moveY: -1 });
      half.player.update(0.05, half.world, { ...idle, moveX: 0, moveY: -0.5 });
    }
    expect(Math.abs(half.player.z)).toBeLessThan(Math.abs(full.player.z) * 0.85);
    expect(Math.abs(half.player.z)).toBeGreaterThan(Math.abs(full.player.z) * 0.35);
  });

  it("walks right when the stick is pushed right", () => {
    const { player, world } = setup("survival");
    player.yaw = 0;
    for (let i = 0; i < 20; i++) player.update(0.05, world, { ...idle, moveX: 1, moveY: 0 });
    expect(player.x).toBeGreaterThan(0.5);
  });

  it("sneaks slower than it walks", () => {
    const walk = setup("survival");
    const sneak = setup("survival");
    for (let i = 0; i < 25; i++) {
      walk.player.update(0.05, walk.world, { ...idle, moveX: 0, moveY: -1 });
      sneak.player.update(0.05, sneak.world, { ...idle, moveX: 0, moveY: -1, sneak: true });
    }
    expect(Math.abs(sneak.player.z)).toBeLessThan(Math.abs(walk.player.z));
  });

  it("sprints faster than it walks when the sprint button is held", () => {
    const walk = setup("survival");
    const sprint = setup("survival");
    for (let i = 0; i < 30; i++) {
      walk.player.update(0.05, walk.world, { ...idle, moveX: 0, moveY: -1 });
      sprint.player.update(0.05, sprint.world, {
        ...idle,
        moveX: 0,
        moveY: -1,
        sprint: true,
      });
    }
    expect(Math.abs(sprint.player.z)).toBeGreaterThan(Math.abs(walk.player.z));
  });

  it("flies up while Jump is held in creative flight", () => {
    const { player, world } = setup("creative");
    player.toggleFlight();
    for (let i = 0; i < 15; i++) player.update(0.05, world, { ...idle, jump: true });
    expect(player.flying).toBe(true);
    expect(player.y).toBeGreaterThan(12);
  });

  it("flies along the stick while flying", () => {
    const { player, world } = setup("creative");
    player.toggleFlight();
    player.y = 40;
    for (let i = 0; i < 20; i++) player.update(0.05, world, { ...idle, moveX: 0, moveY: -1 });
    expect(player.flying).toBe(true);
    expect(player.z).toBeLessThan(-1);
  });
});

describe("movementAxis", () => {
  it("normalizes keyboard flags to a unit vector", () => {
    const a = movementAxis({ ...idle, forward: true, right: true });
    expect(Math.hypot(a.ax, a.az)).toBeCloseTo(1);
    expect(a.mag).toBe(1);
    expect(a.ax).toBeGreaterThan(0);
    expect(a.az).toBeLessThan(0);
  });

  it("clamps a stick pushed past its ring and preserves direction", () => {
    const a = movementAxis({ ...idle, moveX: 3, moveY: -4 });
    expect(a.mag).toBe(1);
    expect(a.ax).toBeCloseTo(0.6);
    expect(a.az).toBeCloseTo(-0.8);
  });

  it("is idle when nothing is pressed", () => {
    const a = movementAxis(idle);
    expect(a).toEqual({ ax: 0, az: 0, mag: 0 });
  });
});
