import type { Manifold } from "manifold-3d";
import { getApi } from "./manifoldPrimitives";

export interface HelicalThreadOpts {
  cx: number;
  cy: number;
  zStart: number;
  rRoot: number;
  depth: number;
  pitch: number;
  turns: number;
  halfRoot: number;
  halfCrest: number;
  segsPerTurn?: number;
}

/**
 * Builds a watertight helical trapezoidal screw-thread ridge around `+Z` centered at `(cx, cy)`.
 * Positive `depth` protrudes radially outward (male thread or female cutter).
 */
export function makeHelicalThread({
  cx,
  cy,
  zStart,
  rRoot,
  depth,
  pitch,
  turns,
  halfRoot,
  halfCrest,
  segsPerTurn = 36,
}: HelicalThreadOpts): Manifold {
  const { Manifold, Mesh } = getApi();
  const steps = Math.max(8, Math.round(turns * segsPerTurn));
  const maxTheta = turns * Math.PI * 2;
  const fadeTheta = Math.min(Math.PI * 0.5, maxTheta * 0.25);
  const verts: number[] = [];
  const tris: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * maxTheta;
    const taper = fadeTheta > 0 ? Math.min(1, theta / fadeTheta, (maxTheta - theta) / fadeTheta) : 1;
    const d = depth * Math.max(0.08, taper);
    const rOut = rRoot + d;
    const zC = zStart + (theta / (Math.PI * 2)) * pitch;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    verts.push(
      cx + rRoot * c,
      cy + rRoot * s,
      zC - halfRoot,
      cx + rOut * c,
      cy + rOut * s,
      zC - halfCrest,
      cx + rOut * c,
      cy + rOut * s,
      zC + halfCrest,
      cx + rRoot * c,
      cy + rRoot * s,
      zC + halfRoot,
    );
  }

  for (let i = 0; i < steps; i++) {
    const b0 = i * 4;
    const b1 = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      tris.push(b0 + k, b1 + k, b1 + kn, b0 + k, b1 + kn, b0 + kn);
    }
  }
  tris.push(0, 1, 2, 0, 2, 3);
  const last = steps * 4;
  tris.push(last, last + 3, last + 2, last, last + 2, last + 1);

  const mesh = new Mesh({
    numProp: 3,
    vertProperties: new Float32Array(verts),
    triVerts: new Uint32Array(tris),
  });
  return new Manifold(mesh);
}
