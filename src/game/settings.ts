// Global settings persisted across sessions.

export interface Settings {
  renderDistance: number;
  fov: number;
  sensitivity: number;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  clouds: boolean;
  particles: boolean;
  viewBob: boolean;
  showDebug: boolean;
  invertY: boolean;
}

const KEY = "bb.settings";

const DEFAULTS: Settings = {
  renderDistance: 6,
  fov: 75,
  sensitivity: 1.0,
  masterVolume: 0.8,
  musicVolume: 0.55,
  sfxVolume: 1.0,
  clouds: true,
  particles: true,
  viewBob: true,
  showDebug: false,
  invertY: false,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}
