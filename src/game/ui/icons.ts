// HUD stat icons drawn procedurally as pixel art (hearts, hunger, armor, air).

let cache: Map<string, string> | null = null;

function draw(
  size: number,
  painter: (p: (x: number, y: number, c: string) => void, s: number) => void,
): string {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const s = size / 9; // virtual 9x9 grid
  const p = (x: number, y: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(Math.floor(x * s), Math.floor(y * s), Math.ceil(s), Math.ceil(s));
  };
  painter(p, s);
  return c.toDataURL();
}

const HEART_SHAPE: Array<[number, number]> = [
  [1, 1],
  [2, 1],
  [5, 1],
  [6, 1],
  [0, 2],
  [1, 2],
  [2, 2],
  [3, 2],
  [4, 2],
  [5, 2],
  [6, 2],
  [7, 2],
  [0, 3],
  [1, 3],
  [2, 3],
  [3, 3],
  [4, 3],
  [5, 3],
  [6, 3],
  [7, 3],
  [1, 4],
  [2, 4],
  [3, 4],
  [4, 4],
  [5, 4],
  [6, 4],
  [2, 5],
  [3, 5],
  [4, 5],
  [5, 5],
  [3, 6],
  [4, 6],
];

function heartPainter(fill: string, shade: string, highlight?: string) {
  return (p: (x: number, y: number, c: string) => void) => {
    // dark outline container
    for (const [x, y] of HEART_SHAPE) p(x, y, shade);
    if (fill !== "empty") {
      for (const [x, y] of HEART_SHAPE) {
        if (
          y >= 2 &&
          y <= 6 &&
          !(y === 2 && (x === 0 || x === 7)) &&
          !(y === 3 && (x === 0 || x === 7))
        )
          p(x, y, fill);
      }
      p(1, 2, highlight ?? "#ff8a80");
      p(2, 2, highlight ?? "#ff8a80");
    }
  };
}

const HUNGER_SHAPE: Array<[number, number]> = [
  [3, 0],
  [4, 0],
  [5, 0],
  [2, 1],
  [3, 1],
  [4, 1],
  [5, 1],
  [6, 1],
  [2, 2],
  [3, 2],
  [4, 2],
  [5, 2],
  [6, 2],
  [3, 3],
  [4, 3],
  [5, 3],
  [4, 4],
  [3, 5],
  [4, 5],
  [2, 6],
  [3, 6],
  [1, 7],
  [2, 7],
];

function hungerPainter(fill: string, shade: string) {
  return (p: (x: number, y: number, c: string) => void) => {
    for (const [x, y] of HUNGER_SHAPE) p(x, y, shade);
    if (fill !== "empty") {
      for (const [x, y] of HUNGER_SHAPE) {
        if ((x > 1 || y > 6) && !(y === 1 && x === 2)) p(x, y, fill);
      }
    }
  };
}

function armorPainter(p: (x: number, y: number, c: string) => void): void {
  const col = "#c8c8d0";
  const dark = "#7d7d88";
  for (let y = 1; y < 7; y++) {
    for (let x = 1; x < 8; x++) {
      if (y === 1 || y === 6 || x === 1 || x === 7 || (y > 2 && y < 6 && x > 3 && x < 5))
        p(x, y, y === 1 ? dark : col);
    }
  }
}

function bubblePainter(p: (x: number, y: number, c: string) => void): void {
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const dx = x - 3.5;
      const dy = y - 3.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 3.6) p(x, y, d > 2.6 ? "#cfe4ff" : "#6aa8e8");
    }
  }
  p(2, 2, "#ffffff");
}

export function hudIcon(name: string): string {
  if (!cache) cache = new Map();
  const hit = cache.get(name);
  if (hit) return hit;
  let url = "";
  const S = 18;
  switch (name) {
    case "heart_full":
      url = draw(S, heartPainter("#e53935", "#5e1010"));
      break;
    case "heart_half": {
      // draw container then half fill
      url = draw(S, (p) => {
        heartPainter("#e53935", "#5e1010")(p);
        // wipe right half to container color
        for (const [x, y] of HEART_SHAPE) {
          if (x >= 4) p(x, y, "#3a2020");
        }
      });
      break;
    }
    case "heart_empty":
      url = draw(S, heartPainter("empty", "#3a2020"));
      break;
    case "hunger_full":
      url = draw(S, hungerPainter("#c98a4a", "#4a2c10"));
      break;
    case "hunger_half":
      url = draw(S, (p) => {
        hungerPainter("#c98a4a", "#4a2c10")(p);
        for (const [x, y] of HUNGER_SHAPE) {
          if (x >= 4) p(x, y, "#2c2218");
        }
      });
      break;
    case "hunger_empty":
      url = draw(S, hungerPainter("empty", "#2c2218"));
      break;
    case "armor":
      url = draw(S, armorPainter);
      break;
    case "bubble":
      url = draw(S, bubblePainter);
      break;
    default:
      url = draw(S, () => undefined);
  }
  cache.set(name, url);
  return url;
}
