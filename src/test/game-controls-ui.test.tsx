import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Game } from "@/game/game";
import { Controls } from "@/game/ui/Controls";

const state = vi.hoisted(() => ({ screen: "none", dead: false, mode: "creative", flying: false }));
vi.mock("@/game/ui/useStore", () => ({ useStore: () => state }));
afterEach(() => {
  cleanup();
  state.mode = "creative";
});

function setup() {
  const actions = { setJumpHeld: vi.fn(), toggleFlight: vi.fn(), openInventory: vi.fn() };
  render(<Controls game={actions as unknown as Game} />);
  return actions;
}

describe("on-screen game controls", () => {
  it.each(["survival", "hardcore"])("hides the airplane in %s but keeps Jump", (mode) => {
    state.mode = mode;
    setup();
    expect(screen.queryByRole("button", { name: "Fly" })).toBeNull();
    expect(screen.getByRole("button", { name: "Jump" })).toBeVisible();
  });
  it("routes Fly and Tab to game actions", () => {
    const actions = setup();
    fireEvent.click(screen.getByRole("button", { name: "Fly" }));
    fireEvent.click(screen.getByRole("button", { name: "Tab: inventory" }));
    expect(actions.toggleFlight).toHaveBeenCalledOnce();
    expect(actions.openInventory).toHaveBeenCalledOnce();
  });
  it("holds Jump with the keyboard and clears it on release", () => {
    const actions = setup();
    const jump = screen.getByRole("button", { name: "Jump" });
    fireEvent.keyDown(jump, { code: "Space" });
    expect(actions.setJumpHeld).toHaveBeenLastCalledWith(true);
    fireEvent.keyUp(jump, { code: "Space" });
    expect(actions.setJumpHeld).toHaveBeenLastCalledWith(false);
  });
  it("lets gameplay receive mouse releases over controls without receiving presses", () => {
    setup();
    const down = vi.fn();
    const up = vi.fn();
    window.addEventListener("mousedown", down);
    window.addEventListener("mouseup", up);
    try {
      const jump = screen.getByRole("button", { name: "Jump" });
      fireEvent.mouseDown(jump);
      fireEvent.mouseUp(jump);
      expect(down).not.toHaveBeenCalled();
      expect(up).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("mouseup", up);
    }
  });
});
