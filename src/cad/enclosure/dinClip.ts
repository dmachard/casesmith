import type { Manifold, Vec2 } from "manifold-3d";
import { diffAll, extrude2D, getApi, rotateAndTranslate, safeDelete } from "./manifoldPrimitives";

/**
 * Builds the separate 35 mm DIN rail clip (EN 60715), laid flat on its side (z = 0..20 mm):
 * support-free, layers aligned with the C-profile (5x stronger clip flex), with 2 M3 pilot holes (20 mm pitch).
 */
export function buildDinClip(opts?: { railSize?: 15 | 35; clipWidth?: number }): { solid: Manifold; volume: number } {
  const { CrossSection, Manifold } = getApi();
  const railSize = opts?.railSize === 15 ? 15 : 35;
  const clipWidth = Math.max(10, Math.min(40, opts?.clipWidth ?? 20));
  const half = railSize === 15 ? 7.7 : 17.7;
  const holeX = railSize === 15 ? 5 : 10;
  // 2D profile in the XY plane: X = rail axis, Y = depth under box (0 = box mounting face, +11 = rail side)
  const poly: Vec2[] = [
    [-(half + 7.3), 0], // screwdriver release tab on spring side
    [half + 3.8, 0], // top base edge
    [half + 3.8, 10.5], // top fixed hook (outer)
    [half - 2.9, 10.5], // top fixed hook lip
    [half - 2.9, 8.2], // top rail underside seat
    [half, 8.2], // top rail groove bottom
    [half, 4.0], // rail back (4 mm base)
    [-half, 4.0], // rail back on spring side
    [-half, 8.0], // bottom rail groove bottom
    [-(half - 2.5), 8.0], // bottom spring hook lip
    [-(half - 2.5), 9.8], // 45° snap-in ramp
    [-(half - 0.2), 11.2],
    [-(half + 3.5), 11.2], // spring arm
    [-(half + 3.5), 3.2], // tab junction
    [-(half + 7.3), 3.2], // release tab tip
  ];
  const cs = CrossSection.ofPolygons([poly]);
  let clip = extrude2D(cs, clipWidth, 0);
  const cuts: Manifold[] = [];
  try {
    // 2 M3 pilot holes (Ø2.8 mm) at x = ±holeX, drilled perpendicular to the base (Y axis) centered at Z = clipWidth/2
    for (const hx of [-holeX, holeX]) {
      const raw = Manifold.cylinder(6, 1.4, 1.4, 24, true);
      cuts.push(rotateAndTranslate(raw, [90, 0, 0], [hx, 2.0, clipWidth / 2]));
    }
    clip = diffAll(clip, cuts);
    return { solid: clip, volume: clip.volume() };
  } catch (error) {
    safeDelete(clip, ...cuts);
    throw error;
  }
}
