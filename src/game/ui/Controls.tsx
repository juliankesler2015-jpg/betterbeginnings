// On-screen controls for touch devices: analog movement stick on the left,
// drag-to-look anywhere else, and a thumb-friendly action pad on the right.
// Everything here is additive — keyboard and mouse keep working unchanged.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Backpack,
  ChevronsDown,
  ChevronsUp,
  MousePointerClick,
  Pickaxe,
  Plane,
  Wind,
} from "lucide-react";
import type { Game } from "../game";
import { useStore } from "./useStore";
import { isTouchUi } from "./touch";

/** Radius (CSS px) the stick knob can travel from its rest position. */
const STICK_RADIUS = 46;
/** Ignore small wobbles so the knob doesn't jitter while resting. */
const DEAD_ZONE = 0.14;

type ActionId = "jump" | "mine" | "use" | "sneak" | "sprint";

export function Controls({ game }: { game: Game }) {
  const s = useStore(game.store);
  const [touchUi] = useState(isTouchUi);
  const [active, setActive] = useState<ActionId | null>(null);
  const [lookActive, setLookActive] = useState(false);

  const reset = useCallback(() => {
    setActive(null);
    setLookActive(false);
    game.setJumpHeld(false);
    game.setMineHeld(false);
    game.setUseHeld(false);
    game.setSneakHeld(false);
    game.setSprintHeld(false);
    game.setMoveVector(0, 0);
  }, [game]);

  // Releases must never get stranded when the app loses focus or a screen opens.
  useEffect(() => {
    const clear = () => reset();
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    document.addEventListener("pointercancel", clear);
    return () => {
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
      document.removeEventListener("pointercancel", clear);
      reset();
    };
  }, [reset]);

  useEffect(() => {
    if (s.screen !== "none" || s.dead) reset();
  }, [s.screen, s.dead, s.invVersion, reset]);

  if (s.screen !== "none" || s.dead) return null;

  const press = (id: ActionId) => {
    setActive(id);
    if (id === "jump") game.setJumpHeld(true);
    if (id === "mine") game.setMineHeld(true);
    if (id === "use") game.setUseHeld(true);
    if (id === "sneak") game.setSneakHeld(true);
    if (id === "sprint") game.setSprintHeld(true);
  };

  const release = (id: ActionId) => {
    setActive((cur) => (cur === id ? null : cur));
    if (id === "jump") game.setJumpHeld(false);
    if (id === "mine") game.setMineHeld(false);
    if (id === "use") game.setUseHeld(false);
    if (id === "sneak") game.setSneakHeld(false);
    if (id === "sprint") game.setSprintHeld(false);
  };

  return (
    <div className="game-controls" role="group" aria-label="Game controls">
      {touchUi ? <TouchLayer game={game} onLookChange={setLookActive} /> : null}

      <div className="controls-row">
        {touchUi ? (
          <Joystick
            onChange={(x, y) => game.setMoveVector(x, y)}
            onRelease={() => game.setMoveVector(0, 0)}
          />
        ) : (
          <div className="controls-spacer" />
        )}

        <div className="action-pad">
          <ActionButton
            id="sneak"
            label="Sneak"
            pressed={s.sneaking}
            active={active === "sneak"}
            onPress={() => press("sneak")}
            onRelease={() => release("sneak")}
          >
            <ChevronsDown aria-hidden="true" size={24} />
          </ActionButton>

          <ActionButton
            id="sprint"
            label="Sprint"
            pressed={s.sprinting}
            active={active === "sprint"}
            onPress={() => press("sprint")}
            onRelease={() => release("sprint")}
          >
            <Wind aria-hidden="true" size={24} />
          </ActionButton>

          <ActionButton
            id="mine"
            label="Mine"
            pressed={active === "mine"}
            active={active === "mine"}
            onPress={() => press("mine")}
            onRelease={() => release("mine")}
            className="primary"
          >
            <Pickaxe aria-hidden="true" size={28} />
          </ActionButton>

          <ActionButton
            id="use"
            label="Use"
            pressed={active === "use"}
            active={active === "use"}
            onPress={() => press("use")}
            onRelease={() => release("use")}
            className="primary"
          >
            <MousePointerClick aria-hidden="true" size={26} />
          </ActionButton>

          <ActionButton
            id="jump"
            label="Jump"
            pressed={s.flying ? active === "jump" : false}
            active={active === "jump"}
            onPress={() => press("jump")}
            onRelease={() => release("jump")}
            className="primary"
          >
            {s.flying ? (
              <ChevronsUp aria-hidden="true" size={28} />
            ) : (
              <ArrowUp aria-hidden="true" size={28} />
            )}
          </ActionButton>
        </div>
      </div>

      {/* Top-right cluster: never under a thumb, never over the hotbar. */}
      <div className="corner-buttons">
        {s.mode === "creative" ? (
          <ActionButton
            id="fly"
            label="Fly"
            toggle={s.flying}
            pressed={false}
            active={false}
            onPress={() => game.toggleFlight()}
          >
            <Plane aria-hidden="true" size={22} />
          </ActionButton>
        ) : null}
        <ActionButton
          id="inventory"
          label="Inventory"
          pressed={false}
          active={false}
          onPress={() => game.openInventory()}
        >
          <Backpack aria-hidden="true" size={22} />
        </ActionButton>
      </div>

      {s.flying ? (
        <div className="control-hint control-hint-bottom">Hold Jump to rise</div>
      ) : touchUi && !lookActive ? (
        <div className="control-hint control-hint-bottom">
          Drag anywhere to look · stick to walk
        </div>
      ) : null}
    </div>
  );
}

function ActionButton({
  id,
  label,
  pressed,
  active,
  toggle,
  onPress,
  onRelease,
  className,
  children,
}: {
  id: string;
  label: string;
  /** Held down right now (visual state comes from `active`). */
  pressed: boolean;
  active: boolean;
  /** Sticky on/off state for latching buttons such as Fly. */
  toggle?: boolean;
  onPress: () => void;
  onRelease?: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      data-action={id}
      className={`control-button${className ? ` ${className}` : ""}${
        active || toggle ? " is-active" : ""
      }`}
      aria-label={label}
      aria-pressed={pressed || !!toggle}
      onPointerDown={(e) => {
        // Hold-to-act: capture the pointer so sliding a thumb off the button
        // still delivers the matching release instead of stranding it down.
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        onPress();
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        onRelease?.();
      }}
      onPointerCancel={() => onRelease?.()}
      onLostPointerCapture={() => onRelease?.()}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.code === "Space" || e.code === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          if (!active) onPress();
        }
      }}
      onKeyUp={(e) => {
        if (e.code === "Space" || e.code === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          onRelease?.();
        }
      }}
      onBlur={() => onRelease?.()}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

/**
 * The invisible look layer sits under the action pad and stick so a drag on
 * open space rotates the camera. It uses one pointer id and ignores anything
 * that began on a control.
 */
function TouchLayer({
  game,
  onLookChange,
}: {
  game: Game;
  onLookChange: (active: boolean) => void;
}) {
  const look = useRef<{ id: number; x: number; y: number } | null>(null);

  const end = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (look.current && look.current.id === e.pointerId) {
        look.current = null;
        onLookChange(false);
      }
    },
    [onLookChange],
  );

  return (
    <div
      className="touch-look"
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") return;
        // Only the first finger drags the camera; a second finger is ignored
        // so pressing a button never flings the view.
        if (look.current) return;
        e.preventDefault();
        look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        onLookChange(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }}
      onPointerMove={(e) => {
        const l = look.current;
        if (!l || l.id !== e.pointerId) return;
        const dx = e.clientX - l.x;
        const dy = e.clientY - l.y;
        l.x = e.clientX;
        l.y = e.clientY;
        game.addLookDelta(dx, dy);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    />
  );
}

/**
 * Analog joystick. Reports a vector in screen space where +x is right and
 * +y is back, normalized so full deflection is 1. The base stays fixed on
 * screen (it does not jump to wherever the thumb lands), so the control is
 * predictable and always in reach; the knob's travel is measured from the
 * base's live centre.
 */
function Joystick({
  onChange,
  onRelease,
}: {
  onChange: (x: number, y: number) => void;
  onRelease: () => void;
}) {
  const base = useRef<HTMLDivElement | null>(null);
  const knob = useRef<HTMLDivElement | null>(null);
  const pointer = useRef<number | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const paint = (dx: number, dy: number) => {
    const k = knob.current;
    if (k) k.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  const apply = (clientX: number, clientY: number) => {
    const dx = clientX - origin.current.x;
    const dy = clientY - origin.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, STICK_RADIUS);
    const ux = dist > 0 ? dx / dist : 0;
    const uy = dist > 0 ? dy / dist : 0;
    paint(ux * clamped, uy * clamped);
    let nx = (ux * clamped) / STICK_RADIUS;
    let ny = (uy * clamped) / STICK_RADIUS;
    if (Math.hypot(nx, ny) < DEAD_ZONE) {
      nx = 0;
      ny = 0;
    }
    onChange(nx, ny);
  };

  const release = () => {
    pointer.current = null;
    setDragging(false);
    paint(0, 0);
    onRelease();
  };

  return (
    <div
      ref={base}
      className={`joystick${dragging ? " is-dragging" : ""}`}
      role="group"
      aria-label="Movement joystick"
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") return;
        if (pointer.current !== null) return;
        e.preventDefault();
        pointer.current = e.pointerId;
        const rect = base.current!.getBoundingClientRect();
        origin.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        apply(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointer.current !== e.pointerId) return;
        apply(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pointer.current === e.pointerId) release();
      }}
      onPointerCancel={(e) => {
        if (pointer.current === e.pointerId) release();
      }}
      onLostPointerCapture={(e) => {
        if (pointer.current === e.pointerId) release();
      }}
    >
      <div className="joystick-ring" aria-hidden="true" />
      <div ref={knob} className="joystick-knob" aria-hidden="true" />
      <span className="joystick-hint" aria-hidden="true">
        MOVE
      </span>
    </div>
  );
}
