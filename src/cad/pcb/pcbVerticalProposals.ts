import type { EnclosureFeature, VerticalPcbGuide } from "../enclosure/enclosureTypes";
import {
  getPcbThickness,
  type EnclosureProposal,
  type MultiLayout,
  type PcbPlacement,
  type PcbSpec,
} from "./pcbTransform";

const TOWER = {
  /** Minimum wall thickness enforced on vertical tower enclosures. */
  minWallMm: 1.2,
  /** Side clearance (mm) so ~1.5 mm protruding USB-C connectors slide in from the top without snagging. */
  sideClearanceMm: 2,
  /** Front/back clearance (mm) from inner wall to board envelope. */
  frontBackClearanceMm: 3,
  /** Clearance (mm) between the top of the tallest PCB and the lid. */
  topGapMm: 1,
  /** Height (mm) above the floor where the bottom-most PCB starts. */
  bottomLiftMm: 2,
  /** Extra envelope allowance (mm) per PCB thickness in col/depth sizing. */
  boardThicknessPadMm: 5,
  /** Horizontal gap (mm) between adjacent boards in row layout. */
  rowGapMm: 6,
  /** Vertical gap (mm) between stacked boards in stack layout. */
  stackGapMm: 5,
  /** Standard 1.6 mm PCB thickness and half-thickness for guide slot centering. */
  pcbThicknessMm: 1.6,
  pcbHalfThicknessMm: 0.8,
  /** Minimum lift above floor (mm) to treat a stacked PCB as an upper tier. */
  upperTierMinLiftMm: 3,
  /** Guide rail extension (mm) below an upper-tier PCB's bottom edge. */
  upperTierGuideBelowMm: 1,
  /** Minimum lift above floor (mm) before adding a bottom support in the U-channel. */
  pcbSupportMinLiftMm: 0.5,
  /** Default outer corner radius (mm) for tower enclosures. */
  cornerRadiusMm: 3,
} as const;

function computeTowerEnvelope(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  wall: number,
  floor: number,
  marginX: number,
): { width: number; depth: number; height: number } {
  const maxW = Math.max(...pcbs.map((p) => p.width));
  const maxD = Math.max(...pcbs.map((p) => p.depth));
  const maxH = Math.max(...pcbs.map((p) => p.height));
  const topGap = TOWER.topGapMm;
  if (layout === "row" && pcbs.length > 1) {
    const sumW = pcbs.reduce((s, p) => s + p.width, 0) + (pcbs.length - 1) * TOWER.rowGapMm;
    return {
      width: Math.ceil(sumW + 2 * (wall + marginX)),
      depth: Math.ceil(maxH + TOWER.boardThicknessPadMm + 2 * (wall + TOWER.frontBackClearanceMm)),
      height: Math.ceil(floor + TOWER.bottomLiftMm + maxD + topGap),
    };
  }
  if (layout === "stack" && pcbs.length > 1) {
    const sumD = pcbs.reduce((s, p) => s + p.depth, 0) + (pcbs.length - 1) * TOWER.stackGapMm;
    return {
      width: Math.ceil(maxW + 2 * (wall + marginX)),
      depth: Math.ceil(maxH + TOWER.boardThicknessPadMm + 2 * (wall + TOWER.frontBackClearanceMm)),
      height: Math.ceil(floor + TOWER.bottomLiftMm + sumD + topGap),
    };
  }
  const totalThickness = pcbs.reduce((s, p) => s + p.height + TOWER.boardThicknessPadMm, 0);
  return {
    width: Math.ceil(maxW + 2 * (wall + marginX)),
    depth: Math.ceil(totalThickness + 2 * (wall + TOWER.frontBackClearanceMm)),
    height: Math.ceil(floor + TOWER.bottomLiftMm + maxD + topGap),
  };
}

/** Builds a vertical tower enclosure proposal with card-edge guide rails for upright PCBs. */
function appendTowerPortFeatures(
  features: EnclosureFeature[],
  pcb: PcbSpec,
  flipped: boolean,
  plX: number,
  pcbY: number,
  pcbZ: number,
  nextIdx: () => number,
): void {
  for (const u of pcb.ports ?? []) {
    const compOffset = getPcbThickness(pcb) + u.centerAbovePcb;
    const portY = Math.round((flipped ? pcbY + compOffset : pcbY - compOffset) * 10) / 10;
    if (u.wall === "left" || u.wall === "right") {
      const portZ = flipped ? pcbZ + (pcb.depth - u.pos) : pcbZ + u.pos;
      features.push({
        id: `tport_${pcb.id}_${nextIdx()}`,
        kind: "wall-cutout",
        wall: u.wall,
        pos: portY,
        z: Math.round(portZ * 10) / 10,
        width: u.height,
        height: u.width,
        shape: u.shape,
      });
    } else {
      const facesTop = flipped ? u.wall === "front" : u.wall === "back";
      const portX = Math.round((plX + u.pos) * 10) / 10;
      features.push(
        facesTop
          ? {
              id: `tlid_${pcb.id}_${nextIdx()}`,
              kind: "lid-cutout",
              x: portX,
              y: portY,
              width: u.width,
              height: u.height,
              shape: u.shape,
            }
          : { id: `tbot_${pcb.id}_${nextIdx()}`, kind: "cutout", x: portX, y: portY, width: u.width, height: u.height },
      );
    }
  }
}

interface TowerPcbCoordsOpts {
  pcb: PcbSpec;
  layout: MultiLayout;
  pcbCount: number;
  wall: number;
  floor: number;
  marginX: number;
  topGap: number;
  height: number;
  cursors: { x: number; y: number; z: number };
}

function computeTowerPcbCoords({
  pcb,
  layout,
  pcbCount,
  wall,
  floor,
  marginX,
  topGap,
  height,
  cursors,
}: TowerPcbCoordsOpts) {
  const ports = pcb.ports ?? [];
  const flipped = ports.filter((u) => u.wall === "front").length > ports.filter((u) => u.wall === "back").length;
  const hasTopPort = ports.some((u) => (flipped ? u.wall === "front" : u.wall === "back"));
  const plX = layout === "row" && pcbCount > 1 ? cursors.x : wall + marginX;
  const pcbZ =
    layout === "stack" && pcbCount > 1
      ? cursors.z
      : hasTopPort
        ? Math.max(floor + TOWER.bottomLiftMm, Math.round((height - topGap - pcb.depth) * 10) / 10)
        : floor + TOWER.bottomLiftMm;
  const baseY = layout === "col" || pcbCount === 1 ? cursors.y : wall + TOWER.frontBackClearanceMm;
  const pcbY = flipped ? Math.round(baseY * 10) / 10 : Math.round((baseY + pcb.height) * 10) / 10;
  const slotCenter = flipped ? pcbY + TOWER.pcbHalfThicknessMm : pcbY - TOWER.pcbHalfThicknessMm;
  return { flipped, plX, pcbY, pcbZ, slotCenter };
}

export function buildTowerProposal(pcbs: PcbSpec[], layout: MultiLayout = "col", wallThickness = 2): EnclosureProposal {
  const wall = Math.max(TOWER.minWallMm, wallThickness);
  const floor = wall;
  const marginX = TOWER.sideClearanceMm;
  const topGap = TOWER.topGapMm;
  const { width, depth, height } = computeTowerEnvelope(pcbs, layout, wall, floor, marginX);

  const placements: PcbPlacement[] = [];
  const features: EnclosureFeature[] = [];
  const verticalGuides: VerticalPcbGuide[] = [];
  const cursors = { x: wall + marginX, y: wall + TOWER.frontBackClearanceMm, z: floor + TOWER.bottomLiftMm };
  let portIdx = 1;

  for (const pcb of pcbs) {
    const { flipped, plX, pcbY, pcbZ, slotCenter } = computeTowerPcbCoords({
      pcb,
      layout,
      pcbCount: pcbs.length,
      wall,
      floor,
      marginX,
      topGap,
      height,
      cursors,
    });

    placements.push({
      pcbId: pcb.id,
      name: pcb.name,
      x: plX,
      y: pcbY,
      z: pcbZ,
      vertical: true,
      flipped,
      width: pcb.width,
      depth: pcb.depth,
    });
    verticalGuides.push({
      axis: "x",
      slotCenter: Math.round(slotCenter * 10) / 10,
      spanStart: plX,
      spanEnd: plX + pcb.width,
      zStart:
        layout === "stack" && pcbZ > floor + TOWER.upperTierMinLiftMm ? pcbZ - TOWER.upperTierGuideBelowMm : floor,
      zEnd: pcbZ + pcb.depth,
      pcbBottomZ: layout !== "stack" && pcbZ > floor + TOWER.pcbSupportMinLiftMm ? pcbZ : undefined,
    });
    appendTowerPortFeatures(features, pcb, flipped, plX, pcbY, pcbZ, () => portIdx++);
    cursors.y += pcb.height + TOWER.boardThicknessPadMm;
    cursors.x += pcb.width + TOWER.rowGapMm;
    cursors.z += pcb.depth + TOWER.stackGapMm;
  }

  return {
    placements,
    model: {
      width,
      depth,
      height,
      hollow: true,
      wallThickness: wall,
      floorThickness: floor,
      cornerRadius: TOWER.cornerRadiusMm,
      lidClosure: "tower",
      stabilizerFoot: true,
      verticalGuides,
      features,
    },
  };
}
