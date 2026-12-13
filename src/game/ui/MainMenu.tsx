// Main menu: title screen, world list, world creation, settings.

import { useMemo, useState } from "react";
import { createWorldMeta, deleteWorld, listWorlds, type WorldMeta } from "../save";
import { seedFromString } from "../rng";
import type { GameMode, GameMode as _GM } from "../constants";
import type { Settings } from "../settings";

export interface MainMenuProps {
  onPlay: (meta: WorldMeta) => void;
  settings: Settings;
  onSettings: (s: Settings) => void;
}

export function MainMenu({ onPlay, settings, onSettings }: MainMenuProps) {
  const [view, setView] = useState<"title" | "worlds" | "create" | "settings">("title");
  const [worlds, setWorlds] = useState<WorldMeta[]>(() => listWorlds());
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const refresh = () => setWorlds(listWorlds());

  const modeLabel: Record<GameMode, string> = {
    survival: "Survival",
    creative: "Creative",
    hardcore: "Hardcore",
  };

  return (
    <div className="menu-wrap">
      {view === "title" ? (
        <div className="menu-wrap" style={{ background: "transparent", position: "absolute" }}>
          <div className="pixel-title" style={{ marginBottom: 6 }}>
            BETTER
          </div>
          <div className="pixel-title" style={{ marginBottom: 30, color: "#9fdc6f" }}>
            BEGINNINGS
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, width: 320 }}>
            <button className="pixel-btn" onClick={() => setView("worlds")}>
              Play
            </button>
            <button className="pixel-btn" onClick={() => setView("create")}>
              Create New World
            </button>
            <button className="pixel-btn" onClick={() => setView("settings")}>
              Settings
            </button>
          </div>
          <p className="small-note" style={{ marginTop: 26, textAlign: "center", maxWidth: 420 }}>
            Mine, craft, build and survive in an infinite voxel world. Press <b>WASD</b> to move,{" "}
            <b>mouse</b> to look,
            <b> E</b> for inventory — everything else you'll discover.
          </p>
        </div>
      ) : null}

      {view === "worlds" ? (
        <MenuCard title="Select World" onBack={() => setView("title")}>
          {worlds.length === 0 ? (
            <p className="small-note">No worlds yet. Create one to start your adventure.</p>
          ) : null}
          {worlds.map((w) => (
            <div key={w.id}>
              <div className="world-row" onClick={() => !w.over && onPlay(w)}>
                <img
                  src="/favicon.svg"
                  alt=""
                  style={{
                    width: 30,
                    height: 30,
                    imageRendering: "pixelated",
                    opacity: w.over ? 0.4 : 1,
                  }}
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = "none";
                  }}
                />
                <div className="meta">
                  <div
                    className="name"
                    style={
                      w.over ? { textDecoration: "line-through", color: "#a06a6a" } : undefined
                    }
                  >
                    {w.name}
                  </div>
                  <div className="sub">
                    {modeLabel[w.mode]} · Seed {w.seedText || w.seed} ·{" "}
                    {Math.round(w.playedMs / 60000)} min played
                    {w.over ? " · WORLD OVER" : ""}
                  </div>
                </div>
                {confirmDelete === w.id ? (
                  <>
                    <button
                      className="pixel-btn danger"
                      style={{ width: "auto", padding: "6px 10px" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteWorld(w.id);
                        setConfirmDelete(null);
                        refresh();
                      }}
                    >
                      Sure?
                    </button>
                    <button
                      className="pixel-btn"
                      style={{ width: "auto", padding: "6px 10px" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDelete(null);
                      }}
                    >
                      No
                    </button>
                  </>
                ) : (
                  <button
                    className="pixel-btn danger"
                    style={{ width: "auto", padding: "6px 10px" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDelete(w.id);
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          ))}
          <div style={{ height: 8 }} />
          <button className="pixel-btn" onClick={() => setView("create")}>
            + Create New World
          </button>
        </MenuCard>
      ) : null}

      {view === "create" ? (
        <CreateWorld
          onCreate={(name, seedText, mode) => {
            const seed = seedFromString(seedText || String(Math.floor(Math.random() * 2147483647)));
            const meta = createWorldMeta(name, seed, seedText, mode);
            onPlay(meta);
          }}
          onCancel={() => setView("worlds")}
        />
      ) : null}

      {view === "settings" ? (
        <MenuCard title="Settings" onBack={() => setView("title")}>
          <SettingsForm settings={settings} onChange={onSettings} />
        </MenuCard>
      ) : null}
    </div>
  );
}

function MenuCard({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="pixel-panel menu-card" style={{ maxHeight: "86vh", overflow: "auto" }}>
      <h2 style={{ fontSize: 22, fontWeight: 900, marginBottom: 14, marginTop: 0 }}>{title}</h2>
      {children}
      <div style={{ height: 10 }} />
      <button className="pixel-btn" onClick={onBack}>
        ← Back
      </button>
    </div>
  );
}

function CreateWorld({
  onCreate,
  onCancel,
}: {
  onCreate: (name: string, seed: string, mode: GameMode) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("New World");
  const [seed, setSeed] = useState("");
  const [mode, setMode] = useState<GameMode>("survival");
  const modes: Array<{ id: GameMode; label: string; desc: string }> = [
    {
      id: "survival",
      label: "Survival",
      desc: "Gather resources, craft and survive. Health & hunger.",
    },
    {
      id: "creative",
      label: "Creative",
      desc: "Unlimited blocks, flight, instant mining. Build freely.",
    },
    { id: "hardcore", label: "Hardcore", desc: "Survival at its hardest — death is permanent." },
  ];
  const invalid = name.trim().length === 0;
  return (
    <div className="pixel-panel menu-card" style={{ maxHeight: "88vh", overflow: "auto" }}>
      <h2 style={{ fontSize: 22, fontWeight: 900, marginBottom: 14, marginTop: 0 }}>
        Create New World
      </h2>
      <label style={{ fontSize: 12, color: "#9aa4b0", fontWeight: 700 }}>WORLD NAME</label>
      <input
        className="pixel-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={32}
      />
      <div style={{ height: 10 }} />
      <label style={{ fontSize: 12, color: "#9aa4b0", fontWeight: 700 }}>
        SEED (optional — blank is random)
      </label>
      <input
        className="pixel-input"
        value={seed}
        onChange={(e) => setSeed(e.target.value)}
        placeholder="e.g. 12345 or dragonstone"
        maxLength={32}
      />
      <div style={{ height: 14 }} />
      <label style={{ fontSize: 12, color: "#9aa4b0", fontWeight: 700 }}>GAME MODE</label>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
        {modes.map((m) => (
          <button
            key={m.id}
            className="pixel-btn"
            style={{
              background: mode === m.id ? "linear-gradient(#5e8a46, #3f6a2f)" : undefined,
              textAlign: "left",
            }}
            onClick={() => setMode(m.id)}
          >
            <span style={{ fontWeight: 900 }}>{m.label}</span>
            <span style={{ display: "block", fontSize: 11, fontWeight: 400, opacity: 0.85 }}>
              {m.desc}
            </span>
          </button>
        ))}
      </div>
      <div style={{ height: 14 }} />
      <div style={{ display: "flex", gap: 8 }}>
        <button
          className="pixel-btn"
          disabled={invalid}
          onClick={() => onCreate(name.trim(), seed.trim(), mode)}
        >
          Create World
        </button>
        <button className="pixel-btn danger" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function SettingsForm({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
}) {
  const set = (partial: Partial<Settings>) => onChange({ ...settings, ...partial });
  return (
    <div>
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
      <Toggle label="View bobbing" value={settings.viewBob} onChange={(v) => set({ viewBob: v })} />
      <Toggle
        label="Invert mouse Y"
        value={settings.invertY}
        onChange={(v) => set({ invertY: v })}
      />
      <Toggle
        label="Debug overlay"
        value={settings.showDebug}
        onChange={(v) => set({ showDebug: v })}
      />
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
