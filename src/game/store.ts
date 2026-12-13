// Tiny reactive store bridging the imperative game engine and React UI.

import type { GameMode, ScreenName } from "./constants";
import type { ItemStack } from "./inventory";

export interface HotbarSlotView {
  id: number;
  count: number;
  dur?: number;
  maxDur?: number;
}

export interface HudState {
  screen: ScreenName;
  health: number;
  maxHealth: number;
  food: number;
  air: number;
  armorPoints: number;
  mode: GameMode;
  flying: boolean;
  sneaking: boolean;
  sprinting: boolean;
  hotbar: Array<ItemStack | null>;
  hotbarSel: number;
  invVersion: number;
  fps: number;
  timeLabel: string;
  posLabel: string;
  dayLabel: number;
  weather: string;
  paused: boolean;
  dead: boolean;
  underwater: boolean;
  toast: string;
  toastTime: number;
  loading: boolean;
  loadingProgress: number;
  pointerLockActive: boolean;
  heldName: string;
  hurtFlash: number;
  deathCause: string;
  worldName: string;
  eating: number;
  bowCharge: number;
  hardcore: boolean;
}

export type Listener = () => void;

export class UiStore {
  private state: HudState;
  private listeners = new Set<Listener>();

  constructor(initial: HudState) {
    this.state = initial;
  }

  getState(): HudState {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  set(partial: Partial<HudState>): void {
    this.state = { ...this.state, ...partial };
    for (const l of this.listeners) l();
  }
}
