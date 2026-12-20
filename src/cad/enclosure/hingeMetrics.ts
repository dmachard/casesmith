import { clamp, getConsoleSlopeMetrics, getLidClearance } from "./enclosureMetrics";
import type { EnclosureModel, HingeLatchEdge, HingeLatchStyle, HingeStyle } from "./enclosureTypes";

/** Returns true when the enclosure uses the external pin/knuckle hinge (and thus has printable hinge pins). */
export function hasPinHinge(model: EnclosureModel): boolean {
  const isSloped = getConsoleSlopeMetrics(model).angleDeg > 0.1;
  return model.hollow && model.lidClosure === "hinge" && model.hingeStyle === "pin" && !isSloped && model.width >= 24;
}

/** Returns shared hinge barrel, snap-in peg / pin knuckle, and front latch metrics (in mm) for a hinged enclosure & lid. */
export function getHingeMetrics(model: EnclosureModel) {
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const pivotZ = lidT / 2;
  const earR = pivotZ;
  const hingeStyle: HingeStyle = model.hingeStyle === "pin" ? "pin" : model.hingeStyle === "clip" ? "clip" : "snap";
  const armGap = Math.max(0.12, getLidClearance(model));
  const pinDiameter =
    typeof model.hingePinDiameter === "number" && Number.isFinite(model.hingePinDiameter)
      ? clamp(model.hingePinDiameter, 1.0, 4.0)
      : 1.75;
  const pegBaseR = Math.round(Math.min(1.0, Math.max(0.5, lidT * 0.42)) * 100) / 100;
  const pegTipR = Math.round(pegBaseR * 0.78 * 100) / 100;
  const pinHoleR = Math.round((pinDiameter / 2 + Math.max(0.12, Math.min(0.25, armGap * 0.6))) * 100) / 100;
  const pinR =
    hingeStyle === "pin" ? Math.round((pinDiameter / 2) * 100) / 100 : Math.round((pegBaseR + 0.12) * 100) / 100;
  const knuckleWall = Math.max(1.2, (pinDiameter / 2) * 1.1);
  const clipPinR = 1.6;
  const clipHoleR = Math.round((clipPinR + Math.max(0.15, Math.min(0.25, armGap * 0.6))) * 100) / 100;
  const clipSlotH = Math.round(clipPinR * 1.68 * 100) / 100;
  const clipArmW = 4.0;
  const barrelR =
    hingeStyle === "pin"
      ? Math.round(Math.max(2.4, pinHoleR + knuckleWall) * 100) / 100
      : hingeStyle === "clip"
        ? Math.round((clipHoleR + 1.55) * 100) / 100
        : 2.4;
  const pegLen = 1.4;
  const armThick = 1.6;
  const pinKnuckleW = 5.0;
  const yOffset = barrelR + 0.4;
  const maxSpan = Math.max(12, model.width - 2 * Math.max(model.cornerRadius ?? 0, model.wallThickness) - 10);
  const barrelSpan = Math.min(maxSpan, Math.max(20, model.width * 0.55));
  const latchW = Math.min(14, Math.max(8, model.width * 0.22));
  const latchCatchW = Math.round(Math.max(7, latchW * 0.72) * 100) / 100;
  const latchCatchD = 2.0;
  const latchCatchH = 2.6;
  const latchTopOffsetZ = 5.2;
  const latchTabT = 2.2;
  const latchTabWall = 2.2;
  const latchTabW = Math.round((latchCatchW + 2 * latchTabWall) * 100) / 100;
  // Window ends at latchTopOffsetZ + latchCatchH + latchCatchD + 0.35 (= 10.15); keep ~2.65 mm closed bottom bar
  const latchTabDrop = 12.8;
  const latchPocketW = Math.round(Math.max(9.6, latchW * 0.85) * 100) / 100;
  const latchPocketD = 4.2;
  const latchPocketWall = 1.6;
  const latchPocketH = 4.8;
  const latchPocketCavityD = 4.0;
  const hingeLatchStyle: HingeLatchStyle = model.hingeLatchStyle === "pocket" ? "pocket" : "tab";
  const hingeLatchEdge: HingeLatchEdge =
    model.hingeLatchEdge === "square" ? "square" : model.hingeLatchEdge === "chamfer" ? "chamfer" : "rounded";
  return {
    hingeStyle,
    hingeLatchStyle,
    hingeLatchEdge,
    pinDiameter,
    pinHoleR,
    pinKnuckleW,
    clipPinR,
    clipHoleR,
    clipSlotH,
    clipArmW,
    barrelR,
    pinR,
    pegBaseR,
    pegTipR,
    pegLen,
    armThick,
    armGap,
    yOffset,
    barrelSpan,
    latchW,
    latchCatchW,
    latchCatchD,
    latchCatchH,
    latchTopOffsetZ,
    latchTabT,
    latchTabWall,
    latchTabW,
    latchTabDrop,
    latchPocketW,
    latchPocketD,
    latchPocketWall,
    latchPocketH,
    latchPocketCavityD,
    pivotZ,
    earR,
  };
}

/** Computes centered `{ cx, barrelSpan }` segments for 1, 2, or 3 rear hinges. */
export function getHingePositions(model: EnclosureModel): { cx: number; barrelSpan: number }[] {
  const { hingeStyle, armThick, armGap, pinKnuckleW, clipArmW, barrelSpan } = getHingeMetrics(model);
  const outerPad = hingeStyle === "pin" ? pinKnuckleW : hingeStyle === "clip" ? clipArmW : armThick;
  const requested = model.hingeCount === 2 ? 2 : model.hingeCount === 3 ? 3 : 1;
  if (requested === 1) {
    const maxSingle = Math.max(
      10,
      model.width - 2 * Math.max(model.cornerRadius ?? 0, model.wallThickness) - 6 - 2 * (outerPad + armGap),
    );
    return [{ cx: model.width / 2, barrelSpan: Math.min(barrelSpan, maxSingle) }];
  }
  const maxTotal = Math.max(12, model.width - 2 * Math.max(model.cornerRadius ?? 0, model.wallThickness) - 6);
  const gapBetween = 4;
  const minSeg = 2 * (outerPad + armGap) + 8;
  const n = Math.min(requested, Math.max(1, Math.floor((maxTotal + gapBetween) / (minSeg + gapBetween))));
  if (n === 1) return [{ cx: model.width / 2, barrelSpan: Math.min(barrelSpan, maxTotal - 2 * (outerPad + armGap)) }];
  const segW = (maxTotal - (n - 1) * gapBetween) / n;
  const subBarrel = Math.max(8, Math.round((segW - 2 * (outerPad + armGap)) * 10) / 10);
  const startCx = model.width / 2 - maxTotal / 2 + segW / 2;
  return Array.from({ length: n }, (_, i) => ({
    cx: Math.round((startCx + i * (segW + gapBetween)) * 100) / 100,
    barrelSpan: subBarrel,
  }));
}
