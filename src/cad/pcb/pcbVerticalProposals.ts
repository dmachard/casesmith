import type { EnclosureFeature, VerticalPcbGuide } from "../enclosure/enclosure";
import type { EnclosureProposal, MultiLayout, PcbPlacement, PcbSpec } from "./pcbTransform";

/** Builds a vertical tower enclosure proposal with card-edge guide rails for upright PCBs. */
export function buildTowerProposal(pcbs: PcbSpec[], layout: MultiLayout = "col", wallThickness = 2): EnclosureProposal {
  const wall = Math.max(1.2, wallThickness);
  const floor = wall;
  // 2 mm side clearance so a ~1.5 mm protruding USB-C can slide in from the top without snagging the wall
  const marginX = 2;
  const maxW = Math.max(...pcbs.map((p) => p.width));
  const maxD = Math.max(...pcbs.map((p) => p.depth));
  const maxH = Math.max(...pcbs.map((p) => p.height));

  const topGap = 1;
  let width: number;
  let depth: number;
  let height: number;
  if (layout === "row" && pcbs.length > 1) {
    const sumW = pcbs.reduce((s, p) => s + p.width, 0) + (pcbs.length - 1) * 6;
    width = Math.ceil(sumW + 2 * (wall + marginX));
    depth = Math.ceil(maxH + 5 + 2 * (wall + 3));
    height = Math.ceil(floor + 2 + maxD + topGap);
  } else if (layout === "stack" && pcbs.length > 1) {
    const sumD = pcbs.reduce((s, p) => s + p.depth, 0) + (pcbs.length - 1) * 5;
    width = Math.ceil(maxW + 2 * (wall + marginX));
    depth = Math.ceil(maxH + 5 + 2 * (wall + 3));
    height = Math.ceil(floor + 2 + sumD + topGap);
  } else {
    const totalThickness = pcbs.reduce((s, p) => s + p.height + 5, 0);
    width = Math.ceil(maxW + 2 * (wall + marginX));
    depth = Math.ceil(totalThickness + 2 * (wall + 3));
    height = Math.ceil(floor + 2 + maxD + topGap);
  }

  const placements: PcbPlacement[] = [];
  const features: EnclosureFeature[] = [];
  const verticalGuides: VerticalPcbGuide[] = [];
  let yCursor = wall + 3;
  let xCursor = wall + marginX;
  let zCursor = floor + 2;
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
          ? Math.max(floor + 2, Math.round((height - topGap - pcb.depth) * 10) / 10)
          : floor + 2;
    const baseY = layout === "col" || pcbs.length === 1 ? yCursor : wall + 3;
    const pcbY = flipped ? Math.round(baseY * 10) / 10 : Math.round((baseY + pcb.height) * 10) / 10;
    const slotCenter = flipped ? pcbY + 0.8 : pcbY - 0.8;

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
      zStart: layout === "stack" && pcbZ > floor + 3 ? pcbZ - 1 : floor,
      zEnd: pcbZ + pcb.depth,
      pcbBottomZ: layout !== "stack" && pcbZ > floor + 0.5 ? pcbZ : undefined,
    });

    for (const u of ports) {
      const compOffset = 1.6 + u.centerAbovePcb;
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
    yCursor += pcb.height + 5;
    xCursor += pcb.width + 6;
    zCursor += pcb.depth + 5;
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
      cornerRadius: 3,
      lidClosure: "tower",
      stabilizerFoot: true,
      verticalGuides,
      features,
    },
  };
}
