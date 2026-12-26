/** 2D affine transform matrix `[a, b, c, d, e, f]`: x' = ax + cy + e, y' = bx + dy + f. */
export type Matrix2D = readonly [number, number, number, number, number, number];

export const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0];

/** Composes two 2D affine matrices (`parent * child`). */
export function mulMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/** Applies a 2D affine matrix to a point. */
export function applyMatrix(m: Matrix2D, [x, y]: [number, number]): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function numsFrom(args: string): number[] {
  return args.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g)?.map(Number) ?? [];
}

const TRANSFORM_BUILDERS: Record<string, (n: number[]) => Matrix2D | null> = {
  matrix: (n) => (n.length >= 6 ? [n[0], n[1], n[2], n[3], n[4], n[5]] : null),
  translate: (n) => (n.length >= 1 ? [1, 0, 0, 1, n[0], n[1] ?? 0] : null),
  scale: (n) => (n.length >= 1 ? [n[0], 0, 0, n[1] ?? n[0], 0, 0] : null),
  skewx: (n) => (n.length >= 1 ? [1, 0, Math.tan((n[0] * Math.PI) / 180), 1, 0, 0] : null),
  skewy: (n) => (n.length >= 1 ? [1, Math.tan((n[0] * Math.PI) / 180), 0, 1, 0, 0] : null),
  rotate: (n) => {
    if (n.length < 1) return null;
    const rad = (n[0] * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rot: Matrix2D = [cos, sin, -sin, cos, 0, 0];
    if (n.length >= 3) {
      return mulMatrix(mulMatrix([1, 0, 0, 1, n[1], n[2]], rot), [1, 0, 0, 1, -n[1], -n[2]]);
    }
    return rot;
  },
};

/** Parses an SVG `transform` attribute string into a composed 2D affine matrix. */
export function parseSvgTransform(raw: string | null): Matrix2D {
  if (!raw) return IDENTITY_MATRIX;
  let result = IDENTITY_MATRIX;
  for (const m of raw.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const fn = TRANSFORM_BUILDERS[m[1].toLowerCase()];
    const mat = fn ? fn(numsFrom(m[2])) : null;
    if (mat) result = mulMatrix(result, mat);
  }
  return result;
}
