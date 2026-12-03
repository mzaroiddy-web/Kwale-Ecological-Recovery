/**
 * Deterministic pseudo-random numbers for the sample-data service.
 * No Math.random anywhere: the same inputs must always produce the same figures
 * so that screenshots, tests and the CSV export are reproducible.
 */

/** FNV-1a, 32-bit. Turns a seed string into a well-mixed integer. */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, good enough for synthetic sample data. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A generator seeded from any number of string/number parts. */
export function seededRng(...parts: Array<string | number>): () => number {
  return mulberry32(hashString(parts.join('|')));
}

/** One deterministic value in [0, 1) for a given set of parts. */
export function seededUnit(...parts: Array<string | number>): number {
  return seededRng(...parts)();
}

/** Deterministic value in [-1, 1). */
export function seededSigned(...parts: Array<string | number>): number {
  return seededUnit(...parts) * 2 - 1;
}

/** Approximately normal deviate (sum of three uniforms), deterministic. */
export function seededNoise(...parts: Array<string | number>): number {
  const r = seededRng(...parts);
  return ((r() + r() + r()) / 3) * 2 - 1;
}
