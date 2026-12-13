import "@testing-library/jest-dom/vitest";

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

// jsdom ships no PointerEvent, so React's pointer handlers would receive an
// event with no coordinates and no pointerType. Provide a small stand-in that
// copies the init fields the controls read.
if (typeof window.PointerEvent === "undefined") {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number;
    pointerType: string;
    isPrimary: boolean;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? "mouse";
      this.isPrimary = init.isPrimary ?? true;
    }
  }
  Object.defineProperty(window, "PointerEvent", {
    writable: true,
    value: PointerEventPolyfill,
  });
}

// jsdom has no layout engine: every rect is 0x0. Controls measure themselves
// with getBoundingClientRect, so give elements a stable square at (0,0).
if (!("__arenaRectPatched" in window)) {
  Object.defineProperty(window, "__arenaRectPatched", { value: true });
  const rect = {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    width: 132,
    height: 132,
    right: 132,
    bottom: 132,
    toJSON: () => ({}),
  } as DOMRect;
  Element.prototype.getBoundingClientRect = () => rect;
}
