/**
 * Deterministic pseudo-random generator (mulberry32) so SAMPLE DATA is identical on every run.
 * Not for any security purpose.
 */
export function createRandom(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    /** Float in [0, 1). */
    next,
    /** Integer in [min, max] inclusive. */
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    /** Float in [min, max). */
    range: (min: number, max: number) => min + next() * (max - min),
  };
}

export type Random = ReturnType<typeof createRandom>;
