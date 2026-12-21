/** Clamps `v` into the inclusive `[min, max]` interval. */
export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Rounds a coordinate or dimension to 0.1 mm precision. */
export function r1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** Rounds a coordinate or dimension to 0.01 mm precision. */
export function r2(v: number): number {
  return Math.round(v * 100) / 100;
}
