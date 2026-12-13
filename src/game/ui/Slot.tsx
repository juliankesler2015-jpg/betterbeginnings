// Shared slot component + cursor stack + tooltip handling for container UIs.

import { useEffect, useState } from "react";
import { itemIconUrl } from "../textures";
import { itemName, maxStack, ITEMS } from "../items";
import type { ItemStack } from "../inventory";

export function itemIcon(itemId: number): string {
  return itemIconUrl(itemId);
}

export function DurabilityBar({ stack }: { stack: ItemStack }) {
  const def = ITEMS[stack.id];
  if (!def?.durability || stack.dur === undefined || stack.dur >= def.durability) return null;
  const frac = Math.max(0, stack.dur / def.durability);
  return (
    <div className="durbar">
      <div
        style={{
          width: `${frac * 100}%`,
          background:
            frac > 0.4
              ? "linear-gradient(#61e861,#3aa83a)"
              : frac > 0.15
                ? "linear-gradient(#ffd75e,#e8a616)"
                : "linear-gradient(#ff6b5e,#c62828)",
        }}
      />
    </div>
  );
}

export function StackIcon({ stack, size = 36 }: { stack: ItemStack; size?: number }) {
  return (
    <img src={itemIcon(stack.id)} alt="" style={{ width: size, height: size }} draggable={false} />
  );
}

export interface SlotProps {
  stack: ItemStack | null;
  selected?: boolean;
  onPickStack?: () => void;
  onClick?: (button: "left" | "right", shift: boolean) => void;
  showName?: boolean;
  onHover?: (stack: ItemStack | null, screenPos: { x: number; y: number } | null) => void;
}

export function Slot({ stack, selected, onClick, onHover }: SlotProps) {
  return (
    <button
      type="button"
      className={`slot${selected ? " selected" : ""}`}
      onClick={(e) => onClick?.(e.shiftKey ? "left" : "left", e.shiftKey)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick?.("right", e.shiftKey);
      }}
      onMouseMove={(e) => onHover?.(stack, { x: e.clientX, y: e.clientY })}
      onMouseLeave={() => onHover?.(null, null)}
    >
      {stack ? (
        <>
          <StackIcon stack={stack} />
          {stack.count > 1 ? <span className="count">{stack.count}</span> : null}
          <DurabilityBar stack={stack} />
        </>
      ) : null}
    </button>
  );
}

export function CursorStack({
  stack,
  mouse,
}: {
  stack: ItemStack | null;
  mouse: { x: number; y: number } | null;
}) {
  if (!stack || !mouse) return null;
  return (
    <div className="cursor-stack" style={{ left: mouse.x, top: mouse.y }}>
      <StackIcon stack={stack} size={40} />
      {stack.count > 1 ? <span className="count">{stack.count}</span> : null}
    </div>
  );
}

export function Tooltip({
  stack,
  pos,
}: {
  stack: ItemStack | null;
  pos: { x: number; y: number } | null;
}) {
  const [line2, setLine2] = useState("");
  useEffect(() => {
    if (stack) {
      const def = ITEMS[stack.id];
      const parts: string[] = [];
      if (def?.durability && stack.dur !== undefined)
        parts.push(`Durability ${stack.dur}/${def.durability}`);
      if (def?.food) parts.push(`+${def.food.hunger} hunger`);
      if (def?.damage) parts.push(`Attack ${def.damage}`);
      if (def?.armorPoints) parts.push(`Armor +${def.armorPoints}`);
      setLine2(parts.join(" · "));
    }
  }, [stack]);
  if (!stack || !pos) return null;
  const cap = maxStack(stack.id);
  return (
    <div className="tooltip" style={{ left: pos.x + 14, top: pos.y + 10 }}>
      <div>{itemName(stack.id)}</div>
      {line2 ? (
        <div style={{ color: "#9a9ab0", fontSize: 11, fontWeight: 400 }}>{line2}</div>
      ) : null}
      {cap > 1 && stack.count > 1 ? null : null}
    </div>
  );
}

/** Tracks the mouse for the floating cursor stack. */
export function useMousePos(): { x: number; y: number } | null {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const fn = (e: MouseEvent) => setPos({ x: e.clientX, y: e.clientY });
    window.addEventListener("mousemove", fn);
    return () => window.removeEventListener("mousemove", fn);
  }, []);
  return pos;
}
