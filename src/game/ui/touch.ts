// Shared touch-device detection for the game UI and engine.
//
// We only treat a device as "touch-first" when it has no fine pointer at all.
// A touchscreen laptop reports touch points but also a fine pointer, and there
// the mouse + keyboard controls are the better experience — the on-screen pad
// would just sit on top of the game and block clicks.

/** True for phones/tablets: coarse pointer and no precise mouse. */
export function isTouchUi(): boolean {
  if (typeof window === "undefined") return false;
  const mm = window.matchMedia?.bind(window);
  if (!mm) return false;
  // A fine pointer that can hover means desktop-style input is available.
  if (mm("(hover: hover) and (pointer: fine)").matches) return false;
  return mm("(pointer: coarse)").matches || (navigator.maxTouchPoints ?? 0) > 0;
}
