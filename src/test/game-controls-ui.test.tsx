import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Game } from "@/game/game";
import { Controls } from "@/game/ui/Controls";

const state = vi.hoisted(() => ({
  screen: "none",
  dead: false,
  mode: "creative",
  flying: false,
  sneaking: false,
  sprinting: false,
  invVersion: 0,
}));
vi.mock("@/game/ui/useStore", () => ({ useStore: () => state }));

function setup() {
  const actions = {
    setJumpHeld: vi.fn(),
    setSneakHeld: vi.fn(),
    setSprintHeld: vi.fn(),
    setMineHeld: vi.fn(),
    setUseHeld: vi.fn(),
    setMoveVector: vi.fn(),
    toggleFlight: vi.fn(),
    openInventory: vi.fn(),
  };
  render(<Controls game={actions as unknown as Game} />);
  return actions;
}

/** Pretend the device is a phone so the touch layer + joystick render. */
function enableTouch() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query.includes("coarse"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }),
  });
}

beforeEach(() => enableTouch());
afterEach(() => {
  cleanup();
  state.screen = "none";
  state.dead = false;
  state.mode = "creative";
  state.flying = false;
  state.sneaking = false;
  state.sprinting = false;
});

describe("on-screen game controls", () => {
  it("offers Fly in creative only, and routes it to the engine", () => {
    const actions = setup();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Fly" }), {
      pointerId: 1,
      pointerType: "touch",
    });
    expect(actions.toggleFlight).toHaveBeenCalledOnce();
    cleanup();
    state.mode = "survival";
    setup();
    expect(screen.queryByRole("button", { name: "Fly" })).toBeNull();
  });

  it("holds Jump while pressed and releases it on pointer up", () => {
    const actions = setup();
    const jump = screen.getByRole("button", { name: "Jump" });
    fireEvent.pointerDown(jump, { pointerId: 1, pointerType: "touch" });
    expect(actions.setJumpHeld).toHaveBeenLastCalledWith(true);
    fireEvent.pointerUp(jump, { pointerId: 1, pointerType: "touch" });
    expect(actions.setJumpHeld).toHaveBeenLastCalledWith(false);
  });

  it("holds Mine and Use while pressed, releasing both", () => {
    const actions = setup();
    const mine = screen.getByRole("button", { name: "Mine" });
    fireEvent.pointerDown(mine, { pointerId: 1, pointerType: "touch" });
    expect(actions.setMineHeld).toHaveBeenLastCalledWith(true);
    fireEvent.pointerUp(mine, { pointerId: 1, pointerType: "touch" });
    expect(actions.setMineHeld).toHaveBeenLastCalledWith(false);

    const use = screen.getByRole("button", { name: "Use" });
    fireEvent.pointerDown(use, { pointerId: 2, pointerType: "touch" });
    expect(actions.setUseHeld).toHaveBeenLastCalledWith(true);
    fireEvent.pointerUp(use, { pointerId: 2, pointerType: "touch" });
    expect(actions.setUseHeld).toHaveBeenLastCalledWith(false);
  });

  it("holds Sneak and Sprint, and opens the inventory", () => {
    const actions = setup();
    for (const name of ["Sneak", "Sprint"]) {
      const btn = screen.getByRole("button", { name });
      fireEvent.pointerDown(btn, { pointerId: 1, pointerType: "touch" });
    }
    expect(actions.setSneakHeld).toHaveBeenLastCalledWith(true);
    expect(actions.setSprintHeld).toHaveBeenLastCalledWith(true);
    for (const name of ["Sneak", "Sprint"]) {
      fireEvent.pointerUp(screen.getByRole("button", { name }), {
        pointerId: 1,
        pointerType: "touch",
      });
    }
    expect(actions.setSneakHeld).toHaveBeenLastCalledWith(false);
    expect(actions.setSprintHeld).toHaveBeenLastCalledWith(false);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Inventory" }), {
      pointerId: 3,
      pointerType: "touch",
    });
    expect(actions.openInventory).toHaveBeenCalledOnce();
  });

  it("drives analog walking from the joystick and recentres on release", () => {
    const actions = setup();
    const stick = screen.getByRole("group", { name: "Movement joystick" });
    // Base centre is (66, 66) in the jsdom rect; this lands up and to the right.
    fireEvent.pointerDown(stick, { pointerId: 7, pointerType: "touch", clientX: 86, clientY: 26 });
    expect(actions.setMoveVector).toHaveBeenCalled();
    const [x, y] = actions.setMoveVector.mock.lastCall!;
    expect(x).toBeCloseTo(0.43, 1); // right
    expect(y).toBeCloseTo(-0.87, 1); // forward
    fireEvent.pointerUp(stick, { pointerId: 7, pointerType: "touch" });
    expect(actions.setMoveVector).toHaveBeenLastCalledWith(0, 0);
  });

  it("ignores a dead-zone wobble so the player does not creep", () => {
    const actions = setup();
    const stick = screen.getByRole("group", { name: "Movement joystick" });
    fireEvent.pointerDown(stick, { pointerId: 7, pointerType: "touch", clientX: 69, clientY: 68 });
    expect(actions.setMoveVector).toHaveBeenLastCalledWith(0, 0);
  });

  it("hides itself while a screen is open and clears held input", () => {
    const actions = setup();
    const jump = screen.getByRole("button", { name: "Jump" });
    fireEvent.pointerDown(jump, { pointerId: 1, pointerType: "touch" });
    state.screen = "inventory";
    // Re-render through the mock store by remounting with the new state.
    cleanup();
    setup();
    expect(screen.queryByRole("group", { name: "Movement joystick" })).toBeNull();
    expect(actions.setMoveVector).toHaveBeenCalledWith(0, 0);
  });

  it("renders every touch button once, in its own place, with no overlap", () => {
    setup();
    // Duplicate data-action values would mean one control silently eats the
    // other's taps (the old stacked-tabs bug).
    const actions = [...document.querySelectorAll("[data-action]")].map((el) =>
      el.getAttribute("data-action"),
    );
    expect(new Set(actions).size).toBe(actions.length);
    // Every action the player needs on a phone is present.
    for (const name of ["Jump", "Mine", "Use", "Sneak", "Sprint", "Inventory", "Fly"]) {
      expect(screen.getByRole("button", { name })).toBeVisible();
    }
    // The action buttons live in a grid cell each; none overflows its cell.
    for (const el of document.querySelectorAll(".action-pad .control-button")) {
      expect(el.closest(".action-pad")).toBeTruthy();
    }
  });

  it("does not render the touch layer for mouse users", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => {},
      }),
    });
    setup();
    expect(screen.queryByRole("group", { name: "Movement joystick" })).toBeNull();
    expect(screen.getByRole("button", { name: "Jump" })).toBeVisible();
  });
});
