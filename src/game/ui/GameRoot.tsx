// GameRoot: mounts the canvas, owns the screen state machine
// (main menu ↔ in-game), and connects React UI to the imperative Game engine.

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorldMeta } from "../save";
import { loadSettings, saveSettings, type Settings } from "../settings";
import { Game } from "../game";
import { MainMenu } from "./MainMenu";
import { Hud } from "./Hud";
import { Controls } from "./Controls";
import { isTouchUi } from "./touch";
import {
  ChestScreen,
  CraftingScreen,
  DeathScreen,
  FurnaceScreen,
  InventoryScreen,
  PauseScreen,
  SettingsScreen,
  SleepOverlay,
} from "./Screens";
import { useStore } from "./useStore";
import "./game.css";

type Phase = "menu" | "starting" | "playing";

export function GameRoot() {
  const [phase, setPhase] = useState<Phase>("menu");
  const [meta, setMeta] = useState<WorldMeta | null>(null);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [showPauseSettings, setShowPauseSettings] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<Game | null>(null);
  const [gameReady, setGameReady] = useState(0);
  const [touchUi] = useState(isTouchUi);

  const persistSettings = useCallback((s: Settings) => {
    setSettings(s);
    saveSettings(s);
    gameRef.current?.applySettings(s);
  }, []);

  const startWorld = useCallback((m: WorldMeta) => {
    setMeta(m);
    setPhase("starting");
  }, []);

  const exitToMenu = useCallback(() => {
    gameRef.current?.dispose();
    gameRef.current = null;
    setGameReady((v) => v + 1);
    setMeta(null);
    setPhase("menu");
    setShowPauseSettings(false);
  }, []);

  // Boot the engine when a world is chosen. Keyed on `meta` only — NOT on
  // `phase` — so the start→playing transition doesn't re-run this effect and
  // dispose the freshly-started engine.
  useEffect(() => {
    if (!meta || !canvasRef.current) return;
    let disposed = false;
    const canvas = canvasRef.current;
    const game = new Game({ meta, canvas, onExit: () => exitToMenu() });
    gameRef.current = game;
    game.applySettings(loadSettings());
    let cancelled = false;
    (async () => {
      await game.preload();
      if (cancelled || disposed) return;
      game.start();
      setPhase("playing");
    })();
    const onFirstClick = () => game.startAudio();
    window.addEventListener("pointerdown", onFirstClick, { once: true });
    window.addEventListener("keydown", onFirstClick, { once: true });
    return () => {
      cancelled = true;
      disposed = true;
      window.removeEventListener("pointerdown", onFirstClick);
      window.removeEventListener("keydown", onFirstClick);
      game.dispose();
      gameRef.current = null;
    };
  }, [meta, exitToMenu]);

  // Escape guard while settings opened from pause
  useEffect(() => {
    const game = gameRef.current;
    if (!game || phase !== "playing") return;
    if (showPauseSettings) {
      game.screen = "pause";
      game.pushScreen();
    }
  }, [showPauseSettings, phase, gameReady]);

  const game = gameRef.current;

  return (
    <div
      className={`game-root${touchUi ? " is-touch" : ""}`}
      data-touch={touchUi ? "true" : "false"}
    >
      {meta ? (
        <>
          <canvas key={meta.id} ref={canvasRef} className="game-canvas" />
          {phase === "starting" ? <LoadingScreen /> : null}
          {phase === "playing" && game ? (
            <GameUI
              game={game}
              showPauseSettings={showPauseSettings}
              setShowPauseSettings={setShowPauseSettings}
              settings={settings}
              onSettings={persistSettings}
            />
          ) : null}
        </>
      ) : (
        <MainMenu onPlay={startWorld} settings={settings} onSettings={persistSettings} />
      )}
    </div>
  );
}

function LoadingScreen() {
  return (
    <div className="loading-screen">
      <div className="pixel-title" style={{ fontSize: 26 }}>
        Building your world…
      </div>
      <div className="loading-bar">
        <div style={{ width: "100%", animation: "pulse 1.2s ease-in-out infinite alternate" }} />
      </div>
      <p className="small-note">Carving mountains, digging caves, planting forests…</p>
      <style>{`@keyframes pulse { from { width: 30% } to { width: 95% } }`}</style>
    </div>
  );
}

function GameUI({
  game,
  showPauseSettings,
  setShowPauseSettings,
  settings,
  onSettings,
}: {
  game: Game;
  showPauseSettings: boolean;
  setShowPauseSettings: (v: boolean) => void;
  settings: Settings;
  onSettings: (s: Settings) => void;
}) {
  const s = useStore(game.store);
  const [clickHint, setClickHint] = useState(false);
  // Pointer lock is a desktop-only concept; telling a phone to "click to
  // capture the mouse" is nonsense, so never show that hint there.
  const [touchUi] = useState(isTouchUi);

  useEffect(() => {
    if (touchUi) return undefined;
    if (s.screen === "none" && !s.pointerLockActive && !s.dead) {
      const t = setTimeout(() => setClickHint(true), 600);
      return () => {
        clearTimeout(t);
      };
    }
    setClickHint(false);
    return undefined;
  }, [touchUi, s.screen, s.pointerLockActive, s.dead, s.invVersion]);

  // Click-to-lock when playing (mouse only)
  useEffect(() => {
    if (touchUi) return undefined;
    const onDown = (e: MouseEvent) => {
      if (
        (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } })
          .sourceCapabilities?.firesTouchEvents
      )
        return;
      if (s.screen === "none" && !s.pointerLockActive && !s.dead) {
        game.requestLock();
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [game, touchUi, s.screen, s.pointerLockActive, s.dead]);

  switch (s.screen) {
    case "inventory":
      return (
        <>
          <Hud game={game} />
          <InventoryScreen game={game} />
        </>
      );
    case "crafting":
      return (
        <>
          <Hud game={game} />
          <CraftingScreen game={game} />
        </>
      );
    case "furnace":
      return (
        <>
          <Hud game={game} />
          <FurnaceScreen game={game} />
        </>
      );
    case "chest":
      return (
        <>
          <Hud game={game} />
          <ChestScreen game={game} />
        </>
      );
    case "pause":
      return showPauseSettings ? (
        <SettingsScreen
          settings={settings}
          onChange={onSettings}
          onClose={() => setShowPauseSettings(false)}
          inGame
        />
      ) : (
        <>
          <Hud game={game} />
          <PauseScreen game={game} onSettings={() => setShowPauseSettings(true)} />
        </>
      );
    case "death":
      return (
        <>
          <Hud game={game} />
          <DeathScreen game={game} />
        </>
      );
    default:
      return (
        <>
          <Hud game={game} />
          <SleepOverlay game={game} />
          <Controls game={game} />
          {clickHint ? (
            <div className="hint-text">Click to capture the mouse (or drag to look)</div>
          ) : null}
        </>
      );
  }
}
