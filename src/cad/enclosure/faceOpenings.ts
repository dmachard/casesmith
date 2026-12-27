import { type EnclosureModel, type WallSide } from "./enclosureTypes";
import { getScreenClampMetrics } from "./screenClamp";

interface Rect2D {
  u: number;
  v: number;
  hw: number;
  hh: number;
}

function rectsOverlap(a: Rect2D, b: Rect2D): boolean {
  return Math.abs(a.u - b.u) < a.hw + b.hw && Math.abs(a.v - b.v) < a.hh + b.hh;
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
  const probe: Rect2D = { u, v, hw, hh };
  for (const f of model.features) {
    if (f.kind === "screen-clamp" && f.face === face) {
      const faceThick = face === "lid" ? (model.lidThickness ?? model.wallThickness) : model.wallThickness;
      const m = getScreenClampMetrics(f, faceThick);
      if (rectsOverlap(probe, { u: f.u + m.winOffsetX, v: f.v + m.winOffsetY, hw: m.winW / 2, hh: m.winH / 2 })) {
        return true;
      }
    } else if (f.kind === "lid-cutout" && face === "lid" && f.mode !== "emboss") {
      if (rectsOverlap(probe, { u: f.x, v: f.y, hw: f.width / 2, hh: f.height / 2 })) {
        return true;
      }
    } else if (f.kind === "wall-cutout" && f.wall === face && f.mode !== "emboss") {
      if (rectsOverlap(probe, { u: f.pos, v: f.z, hw: f.width / 2, hh: f.height / 2 })) {
        return true;
      }
    }
  }
  return false;
}
