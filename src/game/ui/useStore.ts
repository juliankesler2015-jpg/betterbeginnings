// React binding for the UiStore.

import { useSyncExternalStore } from "react";
import type { UiStore, HudState } from "../store";

export function useStore(store: UiStore): HudState {
  return useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.getState(),
    () => store.getState(),
  );
}
