// In-game overlay screens: inventory & crafting, furnace, chest, creative
// palette, pause menu, settings, death. All share the slot-click system.

import { useEffect, useState } from "react";
import type { Game } from "../game";
import { useStore } from "./useStore";
import { Slot, StackIcon, Tooltip, CursorStack, useMousePos, itemIcon } from "./Slot";
import { slotClick, type SlotRef } from "../slots";
import { RECIPES, recipeIngredientCounts, SMELTING } from "../recipes";
import { itemName, maxStack, ITEMS } from "../items";
import { sameItem, type ItemStack } from "../inventory";
import type { Settings } from "../settings";

function armorSlotOk(stack: ItemStack, slot: number): boolean {
  const def = ITEMS[stack.id];
  if (!def?.armor) return false;
  const idx = { helmet: 0, chest: 1, legs: 2, boots: 3 }[def.armor];
  return idx === slot;
}

function bump(game: Game): void {
  game.screenVersion++;
  game.store.set({
    invVersion: game.screenVersion,
    hotbar: game.player.inventory.slice(0, 9),
    hotbarSel: game.player.hotbarSel,
  });
}

export function ContainerScreen({
  game,
  title,
  extra,
  onClose,
}: {
  game: Game;
  title: string;
  extra?: React.ReactNode;
  onClose?: () => void;
}) {
  const s = useStore(game.store);
  const mouse = useMousePos();
  const [hover, setHover] = useState<{
    stack: ItemStack | null;
    pos: { x: number; y: number } | null;
  }>({ stack: null, pos: null });

  const chest =
    game.screen === "chest" && game.openPos
      ? (game.chests.get(`${game.openPos.x},${game.openPos.y},${game.openPos.z}`) ?? null)
      : null;
  const furnace =
    game.screen === "furnace" && game.openPos
      ? (game.furnaces.get(`${game.openPos.x},${game.openPos.y},${game.openPos.z}`) ?? null)
      : null;

  const clickSlot = (ref: SlotRef) => (button: "left" | "right", shift: boolean) => {
    // Output slots are special: take + consume inputs
    if (ref.area === "craftOut") {
      const out = game.crafting[9];
      if (!out) return;
      const cursor = game.cursorStack;
      if (!cursor) {
        game.cursorStack = { ...out };
        game.consumeCraftIngredients();
      } else if (
        sameItem(cursor, out) &&
        cursor.dur === undefined &&
        out.dur === undefined &&
        cursor.count + out.count <= maxStack(out.id)
      ) {
        cursor.count += out.count;
        game.consumeCraftIngredients();
      }
      game.audio.play("click");
      bump(game);
      return;
    }
    if (ref.area === "furnaceOut") {
      const out = furnace?.output ?? null;
      if (!out) return;
      const cursor = game.cursorStack;
      if (!cursor) {
        game.cursorStack = { ...out };
        furnace!.output = null;
      } else if (sameItem(cursor, out) && cursor.count + out.count <= maxStack(out.id)) {
        cursor.count += out.count;
        furnace!.output = null;
      }
      game.audio.play("click");
      bump(game);
      return;
    }
    const res = slotClick(
      ref,
      button,
      shift,
      game.cursorStack,
      game.player.inventory,
      game.crafting,
      game.player.armor,
      chest,
      furnace,
      armorSlotOk,
    );
    game.cursorStack = res.cursor;
    if (res.sound) game.audio.play(res.sound);
    if (ref.area === "craft") game.refreshCraftOutput();
    bump(game);
  };

  const hotbarRow = (
    <div className="inventory-grid" style={{ marginTop: 10 }}>
      {game.player.inventory.slice(0, 9).map((st, i) => (
        <Slot
          key={i}
          stack={st}
          selected={i === game.player.hotbarSel}
          onClick={clickSlot({ area: "inv", index: i })}
          onHover={(stack, pos) => setHover({ stack, pos })}
        />
      ))}
    </div>
  );
  const invRows = (
    <div className="inventory-grid">
      {game.player.inventory.slice(9, 36).map((st, i) => (
        <Slot
          key={i}
          stack={st}
          onClick={clickSlot({ area: "inv", index: i + 9 })}
          onHover={(stack, pos) => setHover({ stack, pos })}
        />
      ))}
    </div>
  );

  return (
    <div className="screen-overlay" onContextMenu={(e) => e.preventDefault()}>
      <div className="pixel-panel screen-panel wide">
        <h2>{title}</h2>
        {extra}
        {hotbarRow}
        {invRows}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginTop: 12,
          }}
        >
          <span className="small-note">
            Left-click move · Right-click split · Shift-click quick move
          </span>
          <button
            className="pixel-btn"
            style={{ width: "auto" }}
            onClick={() => (onClose ? onClose() : game.closeScreen())}
          >
            Close
          </button>
        </div>
      </div>
      <CursorStack stack={game.cursorStack} mouse={mouse} />
      <Tooltip stack={hover.stack} pos={hover.pos} />
      <button hidden aria-hidden>
        {s.invVersion}
      </button>
    </div>
  );
}

export function InventoryScreen({ game }: { game: Game }) {
  const creative = game.player.mode === "creative";
  const s = useStore(game.store);
  return (
    <ContainerScreen
      game={game}
      title="Inventory"
      extra={
        creative ? (
          <CreativePalette game={game} />
        ) : (
          <div style={{ display: "flex", gap: 16 }}>
            <CraftArea game={game} size={2} />
            <RecipeBook game={game} size={2} />
          </div>
        )
      }
    />
  );
}

export function CraftingScreen({ game }: { game: Game }) {
  const s = useStore(game.store);
  return (
    <ContainerScreen
      game={game}
      title="Crafting Table"
      extra={
        <div style={{ display: "flex", gap: 16 }}>
          <CraftArea game={game} size={3} />
          <RecipeBook game={game} size={3} />
        </div>
      }
    />
  );
}

function CraftArea({ game, size }: { game: Game; size: 2 | 3 }) {
  const s = useStore(game.store);
  const mouse = useMousePos();
  const [hover, setHover] = useState<{
    stack: ItemStack | null;
    pos: { x: number; y: number } | null;
  }>({ stack: null, pos: null });

  const clickSlot = (ref: SlotRef) => (button: "left" | "right", shift: boolean) => {
    if (ref.area === "craftOut") {
      const out = game.crafting[9];
      if (!out) return;
      const cursor = game.cursorStack;
      if (!cursor) {
        game.cursorStack = { ...out };
        game.consumeCraftIngredients();
      } else if (sameItem(cursor, out) && cursor.count + out.count <= maxStack(out.id)) {
        cursor.count += out.count;
        game.consumeCraftIngredients();
      }
      game.audio.play("click");
      bump(game);
      return;
    }
    const res = slotClick(
      ref,
      button,
      shift,
      game.cursorStack,
      game.player.inventory,
      game.crafting,
      game.player.armor,
      null,
      null,
      armorSlotOk,
    );
    game.cursorStack = res.cursor;
    if (res.sound) game.audio.play(res.sound);
    if (ref.area === "craft") game.refreshCraftOutput();
    bump(game);
  };

  const cells = [];
  for (let i = 0; i < size * size; i++) {
    cells.push(
      <Slot
        key={i}
        stack={game.crafting[i] ?? null}
        onClick={clickSlot({ area: "craft", index: i })}
        onHover={(stack, pos) => setHover({ stack, pos })}
      />,
    );
  }

  return (
    <div className="craft-area">
      <div className="craft-grid" style={{ gridTemplateColumns: `repeat(${size}, 44px)` }}>
        {cells}
      </div>
      <div style={{ fontSize: 22, color: "#888" }}>→</div>
      <Slot
        stack={game.crafting[9] ?? null}
        onClick={clickSlot({ area: "craftOut", index: 9 })}
        onHover={(stack, pos) => setHover({ stack, pos })}
      />
      <CursorStack stack={game.cursorStack} mouse={mouse} />
      <Tooltip stack={hover.stack} pos={hover.pos} />
      <button hidden aria-hidden>
        {s.invVersion}
      </button>
    </div>
  );
}

function RecipeBook({ game, size }: { game: Game; size: 2 | 3 }) {
  const s = useStore(game.store);
  const inv = game.player.inventory;
  const countAll = (id: number): number => {
    let n = 0;
    for (const st of inv) if (st && st.id === id) n += st.count;
    return n;
  };

  const craft = (index: number) => {
    const recipe = RECIPES[index];
    if (!recipe) return;
    if (recipe.needsTable && size !== 3) return;
    const counts = recipeIngredientCounts(recipe);
    for (const [id, need] of counts) {
      if (countAll(id) < need) return;
    }
    // return grid contents to inventory first
    for (let i = 0; i < 9; i++) {
      const st = game.crafting[i];
      if (st) {
        for (let k = 0; k < st.count; k++) {
          addToInv(game, st.id);
        }
        game.crafting[i] = null;
      }
    }
    if (recipe.pattern) {
      const stride = 3;
      for (let r = 0; r < recipe.pattern.length; r++) {
        const row = recipe.pattern[r]!;
        for (let c = 0; c < row.length; c++) {
          const id = row[c]!;
          const gridIdx = r * stride + c;
          if (id) {
            removeFromInv(game, id, 1);
            const existing = game.crafting[gridIdx];
            if (existing && existing.id === id) existing.count += 1;
            else if (!existing) game.crafting[gridIdx] = { id, count: 1 };
          }
        }
      }
    } else if (recipe.ingredients) {
      let i = 0;
      for (const id of recipe.ingredients) {
        removeFromInv(game, id, 1);
        const existing = game.crafting[i];
        if (existing && existing.id === id) existing.count += 1;
        else if (!existing) game.crafting[i] = { id, count: 1 };
        i++;
      }
    }
    game.refreshCraftOutput();
    game.audio.play("click");
    bump(game);
  };

  return (
    <div className="recipe-book">
      <div style={{ fontSize: 12, fontWeight: 800, color: "#9ab", padding: "2px 4px" }}>
        RECIPES ({size}×{size})
      </div>
      {RECIPES.map((recipe, i) => {
        const ok = !recipe.needsTable || size === 3;
        const counts = recipeIngredientCounts(recipe);
        const haveAll = [...counts.entries()].every(([id, need]) => countAll(id) >= need);
        return (
          <button
            key={i}
            className={`recipe-row ${ok && haveAll ? "ok" : "missing"}`}
            onClick={() => ok && haveAll && craft(i)}
          >
            <img src={itemIcon(recipe.out)} alt="" />
            <span style={{ flex: 1 }}>
              {itemName(recipe.out)}
              {recipe.count > 1 ? ` ×${recipe.count}` : ""}
              <br />
              <span className="need">
                {[...counts.entries()].map(([id, need]) => `${need}× ${itemName(id)}`).join(", ")}
              </span>
            </span>
          </button>
        );
      })}
      <button hidden aria-hidden>
        {s.invVersion}
      </button>
    </div>
  );
}

function addToInv(game: Game, id: number): void {
  for (const st of game.player.inventory) {
    if (st && st.id === id && st.dur === undefined && st.count < maxStack(id)) {
      st.count += 1;
      return;
    }
  }
  for (let i = 0; i < game.player.inventory.length; i++) {
    if (!game.player.inventory[i]) {
      game.player.inventory[i] = { id, count: 1 };
      return;
    }
  }
}

function removeFromInv(game: Game, id: number, count: number): void {
  let need = count;
  for (let i = 0; i < game.player.inventory.length && need > 0; i++) {
    const st = game.player.inventory[i];
    if (st && st.id === id) {
      const take = Math.min(st.count, need);
      st.count -= take;
      need -= take;
      if (st.count <= 0) game.player.inventory[i] = null;
    }
  }
}

function CreativePalette({ game }: { game: Game }) {
  const s = useStore(game.store);
  return (
    <div className="creative-palette">
      {game.allItems().map((id) => (
        <Slot
          key={id}
          stack={{ id, count: 1 }}
          onClick={() => {
            if (game.cursorStack && game.cursorStack.id === id) {
              game.cursorStack = null;
            } else {
              game.giveCreativeStack(id);
            }
            game.audio.play("click");
            bump(game);
          }}
        />
      ))}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#f66",
          fontSize: 20,
        }}
      >
        🗑
      </div>
      <Slot
        stack={null}
        onClick={() => {
          game.cursorStack = null;
          bump(game);
        }}
      />
      <button hidden aria-hidden>
        {s.invVersion}
      </button>
    </div>
  );
}

export function FurnaceScreen({ game }: { game: Game }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((v) => v + 1), 200);
    return () => clearInterval(t);
  }, []);
  const key = game.openPos ? `${game.openPos.x},${game.openPos.y},${game.openPos.z}` : "";
  const f = game.furnaces.get(key);
  const smeltOut = f?.input ? SMELTING[f.input.id] !== undefined : false;
  return (
    <ContainerScreen
      game={game}
      title="Furnace"
      extra={
        f ? (
          <div className="craft-area" style={{ justifyContent: "center", minHeight: 90 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
              <FurnaceSlot game={game} area="furnaceIn" stack={f.input} />
              <div className="furnace-flame">
                <div style={{ height: `${f.burnMax > 0 ? (f.burn / f.burnMax) * 100 : 0}%` }} />
              </div>
              <FurnaceSlot game={game} area="furnaceFuel" stack={f.fuel} />
            </div>
            <div className="furnace-arrow">
              <div style={{ width: `${(f.cook / 10) * 100}%` }} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "center" }}>
              <FurnaceSlot game={game} area="furnaceOut" stack={f.output} />
              <span className="small-note">{smeltOut ? "Smelting…" : "Add ore/food + fuel"}</span>
            </div>
          </div>
        ) : null
      }
    />
  );
}

function FurnaceSlot({
  game,
  area,
  stack,
}: {
  game: Game;
  area: "furnaceIn" | "furnaceFuel" | "furnaceOut";
  stack: ItemStack | null;
}) {
  const mouse = useMousePos();
  const [hover, setHover] = useState<{
    stack: ItemStack | null;
    pos: { x: number; y: number } | null;
  }>({ stack: null, pos: null });
  const key = game.openPos ? `${game.openPos.x},${game.openPos.y},${game.openPos.z}` : "";
  const furnace = game.furnaces.get(key) ?? null;
  const onClick = (button: "left" | "right", shift: boolean) => {
    if (area === "furnaceOut") {
      if (!stack) return;
      const cursor = game.cursorStack;
      if (!cursor) {
        game.cursorStack = { ...stack };
        if (furnace) furnace.output = null;
      } else if (sameItem(cursor, stack) && cursor.count + stack.count <= maxStack(stack.id)) {
        cursor.count += stack.count;
        if (furnace) furnace.output = null;
      }
      game.audio.play("click");
      bump(game);
      return;
    }
    const res = slotClick(
      { area, index: 0 },
      button,
      shift,
      game.cursorStack,
      game.player.inventory,
      game.crafting,
      game.player.armor,
      null,
      furnace,
      armorSlotOk,
    );
    game.cursorStack = res.cursor;
    if (res.sound) game.audio.play(res.sound);
    bump(game);
  };
  return (
    <>
      <Slot stack={stack} onClick={onClick} onHover={(st, pos) => setHover({ stack: st, pos })} />
      <CursorStack stack={game.cursorStack} mouse={mouse} />
      <Tooltip stack={hover.stack} pos={hover.pos} />
    </>
  );
}

export function ChestScreen({ game }: { game: Game }) {
  const s = useStore(game.store);
  const key = game.openPos ? `${game.openPos.x},${game.openPos.y},${game.openPos.z}` : "";
  const chest = game.chests.get(key) ?? new Array(27).fill(null);
  const mouse = useMousePos();
  const [hover, setHover] = useState<{
    stack: ItemStack | null;
    pos: { x: number; y: number } | null;
  }>({ stack: null, pos: null });
  const clickSlot = (ref: SlotRef) => (button: "left" | "right", shift: boolean) => {
    const res = slotClick(
      ref,
      button,
      shift,
      game.cursorStack,
      game.player.inventory,
      game.crafting,
      game.player.armor,
      chest,
      null,
      armorSlotOk,
    );
    game.cursorStack = res.cursor;
    if (res.sound) game.audio.play(res.sound);
    bump(game);
  };
  return (
    <ContainerScreen
      game={game}
      title="Chest"
      extra={
        <div className="inventory-grid" style={{ marginBottom: 4 }}>
          {chest.map((st, i) => (
            <Slot
              key={i}
              stack={st}
              onClick={clickSlot({ area: "chest", index: i })}
              onHover={(stack, pos) => setHover({ stack, pos })}
            />
          ))}
        </div>
      }
    />
  );
}

// ---------------------------------------------------------------- pause/death

export function PauseScreen({ game, onSettings }: { game: Game; onSettings: () => void }) {
  return (
    <div className="screen-overlay">
      <div className="pixel-panel screen-panel" style={{ width: 380 }}>
        <h2>Game Paused</h2>
        <button className="pixel-btn" onClick={() => game.closeScreen()}>
          Back to Game
        </button>
        <div style={{ height: 8 }} />
        <button className="pixel-btn" onClick={onSettings}>
          Settings…
        </button>
        <div style={{ height: 8 }} />
        <button
          className="pixel-btn"
          onClick={() => {
            game.save();
            game.toast("Game saved");
            game.closeScreen();
          }}
        >
          Save Game
        </button>
        <div style={{ height: 8 }} />
        <button className="pixel-btn danger" onClick={() => game.exitToTitle()}>
          Save & Quit to Title
        </button>
        <p className="small-note" style={{ marginTop: 12 }}>
          Tip: your world autosaves every 20 seconds.
        </p>
      </div>
    </div>
  );
}

export function DeathScreen({ game }: { game: Game }) {
  const s = useStore(game.store);
  const hardcore = s.hardcore;
  const causes: Record<string, string> = {
    fall: "You fell from a high place",
    drown: "You drowned",
    lava: "You tried to swim in lava",
    starve: "You starved to death",
    mob: "You were slain by a monster",
    arrow: "You were shot by a skeleton",
    explosion: "You were blown up",
    void: "You fell out of the world",
  };
  return (
    <div className="screen-overlay" style={{ background: "rgba(80, 0, 0, 0.5)" }}>
      <div className="pixel-panel screen-panel" style={{ width: 420, textAlign: "center" }}>
        <div className="death-title">You Died!</div>
        <p style={{ color: "#c8c8c8", marginBottom: 16 }}>{causes[s.deathCause] ?? "You died"}</p>
        {hardcore ? (
          <>
            <p className="small-note" style={{ marginBottom: 14 }}>
              Hardcore world — death is permanent. This world will be deleted.
            </p>
            <button
              className="pixel-btn danger"
              onClick={() => {
                game.deleteWorldSelf();
                game.exitToTitle();
              }}
            >
              Delete World & Quit
            </button>
          </>
        ) : (
          <>
            <button className="pixel-btn" onClick={() => game.respawn()}>
              Respawn
            </button>
            <div style={{ height: 8 }} />
            <button className="pixel-btn" onClick={() => game.exitToTitle()}>
              Title Screen
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function SettingsScreen({
  game,
  settings,
  onChange,
  onClose,
  inGame,
}: {
  game?: Game;
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
  inGame?: boolean;
}) {
  const set = (partial: Partial<Settings>) => {
    onChange({ ...settings, ...partial });
  };
  return (
    <div className="screen-overlay" style={inGame ? undefined : { background: "transparent" }}>
      <div className="pixel-panel screen-panel" style={{ width: 460 }}>
        <h2>Settings</h2>
        <div className="setting-row">
          <span>Render distance</span>
          <input
            type="range"
            min={3}
            max={10}
            step={1}
            value={settings.renderDistance}
            onChange={(e) => set({ renderDistance: Number(e.target.value) })}
          />
          <span className="slider-value">{settings.renderDistance}</span>
        </div>
        <div className="setting-row">
          <span>Field of view</span>
          <input
            type="range"
            min={60}
            max={110}
            step={1}
            value={settings.fov}
            onChange={(e) => set({ fov: Number(e.target.value) })}
          />
          <span className="slider-value">{settings.fov}</span>
        </div>
        <div className="setting-row">
          <span>Mouse sensitivity</span>
          <input
            type="range"
            min={0.2}
            max={2.5}
            step={0.1}
            value={settings.sensitivity}
            onChange={(e) => set({ sensitivity: Number(e.target.value) })}
          />
          <span className="slider-value">{settings.sensitivity.toFixed(1)}</span>
        </div>
        <div className="setting-row">
          <span>Master volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.masterVolume}
            onChange={(e) => set({ masterVolume: Number(e.target.value) })}
          />
          <span className="slider-value">{Math.round(settings.masterVolume * 100)}%</span>
        </div>
        <div className="setting-row">
          <span>Music volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.musicVolume}
            onChange={(e) => set({ musicVolume: Number(e.target.value) })}
          />
          <span className="slider-value">{Math.round(settings.musicVolume * 100)}%</span>
        </div>
        <div className="setting-row">
          <span>Effects volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.sfxVolume}
            onChange={(e) => set({ sfxVolume: Number(e.target.value) })}
          />
          <span className="slider-value">{Math.round(settings.sfxVolume * 100)}%</span>
        </div>
        <Toggle label="Clouds" value={settings.clouds} onChange={(v) => set({ clouds: v })} />
        <Toggle
          label="Particles"
          value={settings.particles}
          onChange={(v) => set({ particles: v })}
        />
        <Toggle
          label="View bobbing"
          value={settings.viewBob}
          onChange={(v) => set({ viewBob: v })}
        />
        <Toggle
          label="Invert mouse Y"
          value={settings.invertY}
          onChange={(v) => set({ invertY: v })}
        />
        <Toggle
          label="Debug overlay (F3)"
          value={settings.showDebug}
          onChange={(v) => set({ showDebug: v })}
        />
        <div style={{ height: 10 }} />
        <button className="pixel-btn" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="setting-row">
      <span>{label}</span>
      <button
        className="pixel-btn"
        style={{ width: 90, padding: "5px 0" }}
        onClick={() => onChange(!value)}
      >
        {value ? "ON" : "OFF"}
      </button>
    </div>
  );
}

export function SleepOverlay({ game }: { game: Game }) {
  const s = useStore(game.store);
  if (s.screen !== "sleep") return null;
  return <div className="sleep-fade">Sleeping…</div>;
}
