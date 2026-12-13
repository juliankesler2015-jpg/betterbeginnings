// Deterministic pseudo-random number generation and noise utilities.
// Everything here is pure so the same seed always yields the same world.

/** Fast, high-quality 32-bit PRNG. Returns floats in [0,1). */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash arbitrary integer coordinates + a seed into [0,1). Deterministic. */
export function hash2(seed: number, x: number, z: number): number {
  let h = seed | 0;
  h = Math.imul(h ^ (x | 0), 0x27d4eb2d);
  h ^= h >>> 15;
  h = Math.imul(h ^ (z | 0), 0x165667b1);
  h ^= h >>> 13;
  h = Math.imul(h, 0x9e3779b1);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function hash3(seed: number, x: number, y: number, z: number): number {
  return hash2(hash2(seed, x, y) * 4294967296, z, y ^ (x << 8));
}

/** Seed a number derived from a (possibly fractional/NaN) user string. */
export function seedFromString(str: string): number {
  const asNum = Number(str);
  if (Number.isFinite(asNum) && str.trim() !== "") {
    return asNum | 0;
  }
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

// ---- Value noise ----

function valueAt(seed: number, x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const a = hash2(seed, xi, zi);
  const b = hash2(seed, xi + 1, zi);
  const c = hash2(seed, xi, zi + 1);
  const d = hash2(seed, xi + 1, zi + 1);
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const top = a + (b - a) * ux;
  const bot = c + (d - c) * ux;
  return top + (bot - top) * uz;
}

/** 2D value noise, output [0,1]. */
export function noise2(seed: number, x: number, z: number): number {
  return valueAt(seed, x, z);
}

/** Fractal brownian motion over 2D value noise, output roughly [-1,1]. */
export function fbm2(seed: number, x: number, z: number, octaves: number): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueAt(seed + o * 131, x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return (sum / norm) * 2 - 1;
}

function valueAt3(seed: number, x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  function h(dx: number, dy: number, dz: number): number {
    return hash3(seed, xi + dx, yi + dy, zi + dz);
  }
  const c000 = h(0, 0, 0);
  const c100 = h(1, 0, 0);
  const c010 = h(0, 1, 0);
  const c110 = h(1, 1, 0);
  const c001 = h(0, 0, 1);
  const c101 = h(1, 0, 1);
  const c011 = h(0, 1, 1);
  const c111 = h(1, 1, 1);
  const x00 = c000 + (c100 - c000) * ux;
  const x10 = c010 + (c110 - c010) * ux;
  const x01 = c001 + (c101 - c001) * ux;
  const x11 = c011 + (c111 - c011) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

/** 3D value noise, output [0,1]. */
export function noise3(seed: number, x: number, y: number, z: number): number {
  return valueAt3(seed, x, y, z);
}

/** Fractal 3D noise, output roughly [-1,1]. */
export function fbm3(seed: number, x: number, y: number, z: number, octaves: number): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueAt3(seed + o * 77, x * freq, y * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return (sum / norm) * 2 - 1;
}
