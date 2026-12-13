import type { EnclosureFeature, VerticalPcbGuide } from "../enclosure/enclosure";
import type { EnclosureProposal, MultiLayout, PcbPlacement, PcbSpec } from "./pcbTransform";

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

/** Builds a vertical tower enclosure proposal with card-edge guide rails for upright PCBs. */
export function buildTowerProposal(pcbs: PcbSpec[], layout: MultiLayout = "col", wallThickness = 2): EnclosureProposal {
  const wall = Math.max(TOWER.minWallMm, wallThickness);
  const floor = wall;
  const marginX = TOWER.sideClearanceMm;
  const maxW = Math.max(...pcbs.map((p) => p.width));
  const maxD = Math.max(...pcbs.map((p) => p.depth));
  const maxH = Math.max(...pcbs.map((p) => p.height));

  const topGap = TOWER.topGapMm;
  let width: number;
  let depth: number;
  let height: number;
  if (layout === "row" && pcbs.length > 1) {
    const sumW = pcbs.reduce((s, p) => s + p.width, 0) + (pcbs.length - 1) * TOWER.rowGapMm;
    width = Math.ceil(sumW + 2 * (wall + marginX));
    depth = Math.ceil(maxH + TOWER.boardThicknessPadMm + 2 * (wall + TOWER.frontBackClearanceMm));
    height = Math.ceil(floor + TOWER.bottomLiftMm + maxD + topGap);
  } else if (layout === "stack" && pcbs.length > 1) {
    const sumD = pcbs.reduce((s, p) => s + p.depth, 0) + (pcbs.length - 1) * TOWER.stackGapMm;
    width = Math.ceil(maxW + 2 * (wall + marginX));
    depth = Math.ceil(maxH + TOWER.boardThicknessPadMm + 2 * (wall + TOWER.frontBackClearanceMm));
    height = Math.ceil(floor + TOWER.bottomLiftMm + sumD + topGap);
  } else {
    const totalThickness = pcbs.reduce((s, p) => s + p.height + TOWER.boardThicknessPadMm, 0);
    width = Math.ceil(maxW + 2 * (wall + marginX));
    depth = Math.ceil(totalThickness + 2 * (wall + TOWER.frontBackClearanceMm));
    height = Math.ceil(floor + TOWER.bottomLiftMm + maxD + topGap);
  }

  const placements: PcbPlacement[] = [];
  const features: EnclosureFeature[] = [];
  const verticalGuides: VerticalPcbGuide[] = [];
  let yCursor = wall + TOWER.frontBackClearanceMm;
  let xCursor = wall + marginX;
  let zCursor = floor + TOWER.bottomLiftMm;
  let portIdx = 1;

  for (const pcb of pcbs) {
    const ports = pcb.ports ?? [];
    const frontCount = ports.filter((u) => u.wall === "front").length;
    const backCount = ports.filter((u) => u.wall === "back").length;
    const flipped = frontCount > backCount;
    const hasTopPort = ports.some((u) => (flipped ? u.wall === "front" : u.wall === "back"));

    const plX = layout === "row" && pcbs.length > 1 ? xCursor : wall + marginX;
    // Align top of PCBs with top-facing ports 1 mm below the lid (bottom stop in the U-rail)
    const pcbZ =
      layout === "stack" && pcbs.length > 1
        ? zCursor
        : hasTopPort
          ? Math.max(floor + TOWER.bottomLiftMm, Math.round((height - topGap - pcb.depth) * 10) / 10)
          : floor + TOWER.bottomLiftMm;
    const baseY = layout === "col" || pcbs.length === 1 ? yCursor : wall + TOWER.frontBackClearanceMm;
    const pcbY = flipped ? Math.round(baseY * 10) / 10 : Math.round((baseY + pcb.height) * 10) / 10;
    const slotCenter = flipped ? pcbY + TOWER.pcbHalfThicknessMm : pcbY - TOWER.pcbHalfThicknessMm;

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

    for (const u of ports) {
      const compOffset = TOWER.pcbThicknessMm + u.centerAbovePcb;
      const portY = Math.round((flipped ? pcbY + compOffset : pcbY - compOffset) * 10) / 10;
      if (u.wall === "left" || u.wall === "right") {
        const portZ = flipped ? pcbZ + (pcb.depth - u.pos) : pcbZ + u.pos;
        features.push({
          id: `tport_${pcb.id}_${portIdx++}`,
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
        if (facesTop) {
          features.push({
            id: `tlid_${pcb.id}_${portIdx++}`,
            kind: "lid-cutout",
            x: portX,
            y: portY,
            width: u.width,
            height: u.height,
            shape: u.shape,
          });
        } else {
          features.push({
            id: `tbot_${pcb.id}_${portIdx++}`,
            kind: "cutout",
            x: portX,
            y: portY,
            width: u.width,
            height: u.height,
          });
        }
      }
    }
    yCursor += pcb.height + TOWER.boardThicknessPadMm;
    xCursor += pcb.width + TOWER.rowGapMm;
    zCursor += pcb.depth + TOWER.stackGapMm;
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
