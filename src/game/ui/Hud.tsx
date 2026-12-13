// In-game HUD: stats, hotbar, crosshair, debug, overlays.

import { useEffect, useRef, useState } from "react";
import type { Game } from "../game";
import { useStore } from "./useStore";
import { hudIcon } from "./icons";
import { StackIcon } from "./Slot";
import { itemName } from "../items";

export function Hud({ game }: { game: Game }) {
  const s = useStore(game.store);
  const [heldFlash, setHeldFlash] = useState<string>("");
  const lastSel = useRef(-1);
  const lastName = useRef("");

  // Show item name briefly when switching hotbar slots
  useEffect(() => {
    if (s.hotbarSel !== lastSel.current) {
      lastSel.current = s.hotbarSel;
      const stack = s.hotbar[s.hotbarSel];
      const name = stack ? itemName(stack.id) : "";
      if (name && name !== lastName.current) {
        lastName.current = name;
        setHeldFlash(name);
        const t = setTimeout(() => setHeldFlash(""), 1600);
        return () => {
          clearTimeout(t);
        };
      }
    }
    return undefined;
  }, [s.hotbarSel, s.hotbar, s.invVersion]);

  const hearts = [];
  for (let i = 0; i < 10; i++) {
    const hp = s.health - i * 2;
    hearts.push(hudIcon(hp >= 2 ? "heart_full" : hp >= 1 ? "heart_half" : "heart_empty"));
  }
  const food = [];
  for (let i = 0; i < 10; i++) {
    const fp = s.food - i * 2;
    food.push(hudIcon(fp >= 2 ? "hunger_full" : fp >= 1 ? "hunger_half" : "hunger_empty"));
  }
  const bubbles = [];
  if (s.underwater || s.air < 11.8) {
    for (let i = 0; i < Math.ceil(s.air / 1.5); i++) bubbles.push(hudIcon("bubble"));
  }
  const armorIcons = [];
  for (let i = 0; i < Math.ceil(s.armorPoints / 2); i++) armorIcons.push(hudIcon("armor"));

  const survival = s.mode !== "creative";

  return (
    <div className="hud">
      {s.hurtFlash > 0 && (
        <div className="damage-vignette" style={{ opacity: Math.min(1, s.hurtFlash * 1.4) }} />
      )}
      {s.underwater && <div className="water-overlay" />}

      <div className="crosshair" />

      {survival ? (
        <>
          {armorIcons.length > 0 ? (
            <div className="armor-row">
              <div className="stat-row">
                {armorIcons.map((u, i) => (
                  <img key={i} src={u} alt="" />
                ))}
              </div>
            </div>
          ) : null}
          <div className="stats-bars">
            <div className="stat-row">
              {hearts.map((u, i) => (
                <img key={i} src={u} alt="" />
              ))}
            </div>
            <div className="stat-row">
              {food.map((u, i) => (
                <img key={i} src={u} alt="" />
              ))}
            </div>
          </div>
          {bubbles.length > 0 ? (
            <div className="armor-row" style={{ bottom: 116 }}>
              <div className="stat-row">
                {bubbles.map((u, i) => (
                  <img key={i} src={u} alt="" />
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {s.eating > 0 ? (
        <div className="progress-ring">
          <div style={{ width: `${s.eating * 100}%` }} />
        </div>
      ) : null}
      {s.bowCharge > 0.05 ? (
        <div className="bow-charge">
          <div style={{ width: `${s.bowCharge * 100}%` }} />
        </div>
      ) : null}

      {heldFlash ? <div className="held-name">{heldFlash}</div> : null}
      {s.toast ? <div className="toast">{s.toast}</div> : null}

      <div className="time-chip">
        <span>Day {s.dayLabel}</span>
        <span>{s.timeLabel}</span>
        <span>{s.weather === "clear" ? "☀" : s.weather === "rain" ? "🌧" : "⛈"}</span>
      </div>

      {game.settings.showDebug ? (
        <div className="debug">
          <div>Better Beginnings · {s.fps} fps</div>
          <div>XYZ: {s.posLabel}</div>
          <div>Mode: {s.mode}</div>
          <div>
            Chunks: {game.chunkCount()} meshed · entities: {game.entities.entities.length}
          </div>
        </div>
      ) : null}

      <div className="hotbar" role="toolbar" aria-label="Hotbar">
        {s.hotbar.map((stack, i) => (
          <SlotStatic
            key={i}
            stack={stack}
            selected={i === s.hotbarSel}
            onSelect={() => game.selectHotbar(i)}
            index={i}
          />
        ))}
      </div>
    </div>
  );
}

function SlotStatic({
  stack,
  selected,
  onSelect,
  index,
}: {
  stack: import("../inventory").ItemStack | null;
  selected: boolean;
  onSelect: () => void;
  index: number;
}) {
  // A button (not a div) so tapping a slot on a phone picks that item, and so
  // keyboard users can reach the hotbar too.
  return (
    <button
      type="button"
      className={`slot${selected ? " selected" : ""}`}
      style={{ cursor: "pointer" }}
      aria-label={`Hotbar slot ${index + 1}`}
      aria-pressed={selected}
      onPointerDown={(e) => {
        // Do not let the tap fall through to the look layer or lock the mouse.
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {stack ? (
        <>
          <StackIcon stack={stack} />
          {stack.count > 1 ? <span className="count">{stack.count}</span> : null}
        </>
      ) : null}
    </button>
  );
}
