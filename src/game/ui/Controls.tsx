import { useEffect, useRef, useState } from "react";
import { ArrowUp, Plane, Backpack } from "lucide-react";
import type { Game } from "../game";
import { useStore } from "./useStore";

export function Controls({ game }: { game: Game }) {
  const s = useStore(game.store);
  const pointer = useRef<number | null>(null);
  const [jumping, setJumping] = useState(false);

  const release = () => {
    pointer.current = null;
    setJumping(false);
    game.setJumpHeld(false);
  };

  useEffect(() => {
    const clear = () => {
      pointer.current = null;
      setJumping(false);
      game.setJumpHeld(false);
    };
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    return () => {
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
      game.setJumpHeld(false);
    };
  }, [game]);

  if (s.screen !== "none" || s.dead) return null;

  return (
    <div
      className="game-controls"
      role="group"
      aria-label="Game controls"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="pixel-btn control-button"
        aria-label="Tab: inventory"
        title="Open inventory (Tab or E)"
        onClick={() => game.openInventory()}
      >
        <Backpack aria-hidden="true" size={26} />
        <span>Tab</span>
      </button>
      {s.mode === "creative" ? (
        <button
          type="button"
          className="pixel-btn control-button"
          aria-label="Fly"
          aria-pressed={s.flying}
          title="Toggle flight, then hold Jump to rise"
          onClick={() => game.toggleFlight()}
        >
          <Plane aria-hidden="true" size={26} />
          <span>Fly</span>
        </button>
      ) : null}
      <button
        type="button"
        className="pixel-btn control-button"
        aria-label="Jump"
        aria-pressed={jumping}
        title={s.flying ? "Hold to fly upward" : "Hold to jump"}
        onPointerDown={(e) => {
          if (e.button !== 0 || pointer.current !== null) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          pointer.current = e.pointerId;
          setJumping(true);
          game.setJumpHeld(true);
        }}
        onPointerUp={(e) => {
          if (pointer.current === e.pointerId) release();
        }}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={(e) => {
          if (e.code === "Space" || e.code === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            setJumping(true);
            game.setJumpHeld(true);
          }
        }}
        onKeyUp={(e) => {
          if (e.code === "Space" || e.code === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            release();
          }
        }}
        onBlur={release}
      >
        <ArrowUp aria-hidden="true" size={26} />
        <span>Jump</span>
      </button>
      {s.flying ? <span className="control-hint">Hold Jump to rise</span> : null}
    </div>
  );
}
