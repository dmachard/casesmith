import type { EnclosureFeature, VerticalPcbGuide } from "./enclosure";
import type { EnclosureProposal, MultiLayout, PcbPlacement, PcbSpec } from "./pcbTransform";

export function buildTowerProposal(
  pcbs: PcbSpec[],
  layout: MultiLayout = "col",
  wallThickness = 2
): EnclosureProposal {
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
    const pcbY = flipped
      ? Math.round(baseY * 10) / 10
      : Math.round((baseY + pcb.height) * 10) / 10;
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
    id: "tower",
    title: "Tour verticale",
    description: "PCB glissés dans rails internes + socle",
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

export function buildCylinderProposal(
  pcbs: PcbSpec[],
  layout: MultiLayout = "col",
  wallThickness = 2
): EnclosureProposal {
  const wall = Math.max(1.2, wallThickness);
  const floor = wall;
  const maxW = Math.max(...pcbs.map((p) => p.width));
  const maxD = Math.max(...pcbs.map((p) => p.depth));
  const maxH = Math.max(...pcbs.map((p) => p.height));

  const topGap = 1;
  let innerDia: number;
  let height: number;
  if (layout === "stack" && pcbs.length > 1) {
    // Stacked along Z -> tall, slim cylindrical tube!
    const sumW = pcbs.reduce((s, p) => s + p.width, 0) + (pcbs.length - 1) * 5;
    innerDia = Math.ceil(Math.hypot(maxD, maxH + 2) + 3);
    height = Math.ceil(floor + 2 + sumW + topGap);
  } else if (layout === "row" && pcbs.length > 1) {
    // Lined up along Y -> same X plane, wider
    const sumD = pcbs.reduce((s, p) => s + p.depth, 0) + (pcbs.length - 1) * 5;
    innerDia = Math.ceil(Math.hypot(sumD, maxH + 2) + 3);
    height = Math.ceil(floor + 2 + maxW + topGap);
  } else {
    const totalThickness = pcbs.reduce((s, p) => s + p.height + 4, -4);
    innerDia = Math.ceil(Math.hypot(maxD, totalThickness + 2) + 3);
    height = Math.ceil(floor + 2 + maxW + topGap);
  }

  const dia = innerDia + 2 * wall;
  const R = dia / 2;
  const rIn = innerDia / 2;

  const placements: PcbPlacement[] = [];
  const features: EnclosureFeature[] = [];
  const verticalGuides: VerticalPcbGuide[] = [];
  let portIdx = 1;

  const backToBack = layout === "col" && pcbs.length === 2;
  const centerX = backToBack ? R + (pcbs[1].height - pcbs[0].height) / 2 : R;
  const totalThickness = pcbs.reduce((s, p) => s + p.height + 4, -4);
  let xCursor = R - totalThickness / 2;
  const totalRowD = pcbs.reduce((s, p) => s + p.depth, 0) + Math.max(0, pcbs.length - 1) * 5;
  let yRowCursor = R - totalRowD / 2;
  let zStackCursor = floor + 2;

  for (let i = 0; i < pcbs.length; i++) {
    const pcb = pcbs[i];
    const ports = pcb.ports ?? [];
    const leftCount = ports.filter((u) => u.wall === "left").length;
    const rightCount = ports.filter((u) => u.wall === "right").length;
    const flipped = backToBack ? i === 0 : leftCount > rightCount;

    let pcbX: number;
    let dxMax: number;
    if (backToBack) {
      pcbX = Math.round((i === 0 ? centerX + 2 : centerX - 2) * 10) / 10;
      dxMax = Math.abs(pcbX - R);
    } else if (layout === "stack" || layout === "row") {
      const startX = R - pcb.height / 2;
      pcbX = Math.round((flipped ? startX : startX + pcb.height) * 10) / 10;
      dxMax = pcb.height / 2;
    } else {
      pcbX = flipped
        ? Math.round(xCursor * 10) / 10
        : Math.round((xCursor + pcb.height) * 10) / 10;
      dxMax = Math.max(Math.abs(xCursor - R), Math.abs(xCursor + pcb.height - R));
    }
    const halfChord = Math.sqrt(Math.max(0, (rIn - 0.8) ** 2 - dxMax ** 2));

    let rawY = R - pcb.depth / 2;
    if (layout === "row" && pcbs.length > 1) {
      rawY = yRowCursor;
    } else {
      const hasFrontPort = ports.some((u) => u.wall === "front");
      const hasBackPort = ports.some((u) => u.wall === "back");
      if (hasFrontPort && !hasBackPort && halfChord * 2 >= pcb.depth) {
        rawY = R - halfChord;
      } else if (hasBackPort && !hasFrontPort && halfChord * 2 >= pcb.depth) {
        rawY = R + halfChord - pcb.depth;
      }
    }
    const pcbY = Math.round(rawY * 10) / 10;
    const hasTopPort = ports.some((u) => (flipped ? u.wall === "left" : u.wall === "right"));
    const pcbZ =
      layout === "stack" && pcbs.length > 1
        ? zStackCursor
        : hasTopPort
          ? Math.max(floor + 2, Math.round((height - topGap - pcb.width) * 10) / 10)
          : floor + 2;
    const slotCenter = flipped ? pcbX + 0.8 : pcbX - 0.8;

    placements.push({
      pcbId: pcb.id,
      name: pcb.name,
      x: pcbX,
      y: pcbY,
      z: pcbZ,
      cylinderVertical: true,
      flipped,
      width: pcb.width,
      depth: pcb.depth,
    });
    verticalGuides.push({
      axis: "y",
      slotCenter: Math.round(slotCenter * 10) / 10,
      spanStart: pcbY,
      spanEnd: pcbY + pcb.depth,
      zStart: layout === "stack" && pcbZ > floor + 3 ? pcbZ - 1 : floor,
      zEnd: pcbZ + pcb.width,
      pcbBottomZ: layout !== "stack" && pcbZ > floor + 0.5 ? pcbZ : undefined,
    });

    for (const u of ports) {
      const compOffset = 1.6 + u.centerAbovePcb;
      const portX = Math.round((flipped ? pcbX + compOffset : pcbX - compOffset) * 10) / 10;
      if (u.wall === "front" || u.wall === "back") {
        const portZ = flipped ? pcbZ + (pcb.width - u.pos) : pcbZ + u.pos;
        features.push({
          id: `cport_${pcb.id}_${portIdx++}`,
          kind: "wall-cutout",
          wall: u.wall,
          pos: portX,
          z: Math.round(portZ * 10) / 10,
          width: u.height,
          height: u.width,
          shape: u.shape,
        });
      } else {
        const facesTop = flipped ? u.wall === "left" : u.wall === "right";
        const portY = Math.round((pcbY + u.pos) * 10) / 10;
        if (facesTop) {
          features.push({
            id: `clid_${pcb.id}_${portIdx++}`,
            kind: "lid-cutout",
            x: portX,
            y: portY,
            width: u.height,
            height: u.width,
            shape: u.shape,
          });
        } else {
          features.push({
            id: `cbot_${pcb.id}_${portIdx++}`,
            kind: "cutout",
            x: portX,
            y: portY,
            width: u.height,
            height: u.width,
          });
        }
      }
    }
    xCursor += pcb.height + 4;
    yRowCursor += pcb.depth + 5;
    zStackCursor += pcb.width + 5;
  }

  return {
    id: "cylinder",
    title: "Cylindre vertical",
    description: `Tube Ø${dia} mm avec rails internes PCB`,
    placements,
    model: {
      width: dia,
      depth: dia,
      height,
      hollow: true,
      wallThickness: wall,
      floorThickness: floor,
      cornerRadius: 0,
      profileShape: "cylinder",
      lidClosure: "snap",
      verticalGuides,
      features,
    },
  };
}
