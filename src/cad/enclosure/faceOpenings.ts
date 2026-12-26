import { type EnclosureModel, type WallSide } from "./enclosureTypes";
import { getScreenClampMetrics } from "./screenClamp";

function rectsOverlap(
  u1: number,
  v1: number,
  hw1: number,
  hh1: number,
  u2: number,
  v2: number,
  hw2: number,
  hh2: number,
): boolean {
  return Math.abs(u1 - u2) < hw1 + hw2 && Math.abs(v1 - v2) < hh1 + hh2;
}

/**
 * Returns `true` when the face-local rectangle `(u, v, hw, hh)` overlaps any
 * through-opening on the same enclosure face (`screen-clamp` window,
 * `lid-cutout`, or `wall-cutout` whose mode is not `"emboss"`).
 */
export function overlapsFaceOpening(
  face: "lid" | WallSide,
  u: number,
  v: number,
  hw: number,
  hh: number,
  model: EnclosureModel,
): boolean {
  for (const f of model.features) {
    if (f.kind === "screen-clamp" && f.face === face) {
      const faceThick = face === "lid" ? (model.lidThickness ?? model.wallThickness) : model.wallThickness;
      const m = getScreenClampMetrics(f, faceThick);
      if (rectsOverlap(u, v, hw, hh, f.u + m.winOffsetX, f.v + m.winOffsetY, m.winW / 2, m.winH / 2)) {
        return true;
      }
    } else if (f.kind === "lid-cutout" && face === "lid" && f.mode !== "emboss") {
      if (rectsOverlap(u, v, hw, hh, f.x, f.y, f.width / 2, f.height / 2)) {
        return true;
      }
    } else if (f.kind === "wall-cutout" && f.wall === face && f.mode !== "emboss") {
      if (rectsOverlap(u, v, hw, hh, f.pos, f.z, f.width / 2, f.height / 2)) {
        return true;
      }
    }
  }
  return false;
}
