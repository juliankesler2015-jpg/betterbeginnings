import { describe, expect, it } from "vitest";
import { Player, type PlayerInput } from "@/game/player";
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
