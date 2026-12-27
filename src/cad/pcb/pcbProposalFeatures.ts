import type { EnclosureFeature } from "../enclosure/enclosureTypes";
import { getPcbThickness, type PcbPlacement, type PcbSpec } from "./pcbTransform";

function portTouchesWall(
  wallSide: NonNullable<PcbSpec["ports"]>[number]["wall"],
  pl: PcbPlacement,
  width: number,
  depth: number,
  wall: number,
  opts: { marginX: number; marginY: number; extraWiringX: number },
): boolean {
  if (wallSide === "left") return pl.x <= wall + opts.marginX + 2;
  if (wallSide === "right") return pl.x + pl.width >= width - wall - opts.marginX - opts.extraWiringX - 2;
  if (wallSide === "front") return pl.y <= wall + opts.marginY + 2;
  return pl.y + pl.depth >= depth - wall - opts.marginY - 2;
}

export interface ProposalPortsOpts {
  placements: PcbPlacement[];
  byId: Map<string, PcbSpec>;
  width: number;
  depth: number;
  wall: number;
  floor: number;
  standoffH: number;
  opts: { marginX: number; marginY: number; extraWiringX: number };
}

export function collectProposalPorts(p: ProposalPortsOpts): EnclosureFeature[] {
  const { placements, byId, width, depth, wall, floor, standoffH, opts } = p;
  const out: EnclosureFeature[] = [];
  let portIdx = 1;
  let hasCustomPorts = false;
  for (const pl of placements) {
    const spec = byId.get(pl.pcbId);
    if (!spec?.ports) continue;
    hasCustomPorts = true;
    const pcbTopZ = (pl.z ?? floor + standoffH) + getPcbThickness(spec);
    for (const u of spec.ports) {
      if (!portTouchesWall(u.wall, pl, width, depth, wall, opts)) continue;
      const pos =
        u.wall === "front" || u.wall === "back"
          ? Math.round((pl.x + u.pos) * 10) / 10
          : Math.round((pl.y + u.pos) * 10) / 10;
      out.push({
        id: `port_${pl.pcbId}_${portIdx++}`,
        kind: "wall-cutout",
        wall: u.wall,
        pos,
        z: Math.round((pcbTopZ + u.centerAbovePcb) * 10) / 10,
        width: u.width,
        height: u.height,
        shape: u.shape,
      });
    }
  }
  if (!hasCustomPorts && placements.length > 0) {
    const first = placements[0];
    const pcbTopZ = (first.z ?? floor + standoffH) + getPcbThickness(byId.get(first.pcbId));
    out.push({
      id: `usb_${first.pcbId}`,
      kind: "wall-cutout",
      wall: "left",
      pos: Math.round((first.y + first.depth / 2) * 10) / 10,
      z: Math.round((pcbTopZ + 1.6) * 10) / 10,
      width: 11.5,
      height: 5.2,
      shape: "slot",
    });
  }
  return out;
}

export function collectProposalButtons(
  placements: PcbPlacement[],
  byId: Map<string, PcbSpec>,
  floor: number,
  standoffH: number,
): EnclosureFeature[] {
  const out: EnclosureFeature[] = [];
  for (const pl of placements) {
    if (pl.vertical) continue;
    const spec = byId.get(pl.pcbId);
    if (!spec?.buttons || spec.buttons.length === 0) continue;
    const plZ = pl.z ?? floor + standoffH;
    const pcbTopZ = plZ + getPcbThickness(spec);
    for (let i = 0; i < spec.buttons.length; i++) {
      const b = spec.buttons[i];
      const bx = Math.round((pl.x + b.x) * 10) / 10;
      const by = Math.round((pl.y + b.y) * 10) / 10;
      const bw = b.capDiameter;
      const bh = b.shape === "rect" ? (b.capHeight ?? b.capDiameter) : b.capDiameter;
      const obstructed = placements.some((other) => {
        if (other === pl || other.vertical) return false;
        if ((other.z ?? floor + standoffH) <= plZ + 0.5) return false;
        return (
          bx + bw / 2 > other.x - 1 &&
          bx - bw / 2 < other.x + other.width + 1 &&
          by + bh / 2 > other.y - 1 &&
          by - bh / 2 < other.y + other.depth + 1
        );
      });
      if (obstructed) continue;
      out.push({
        id: `lid_btn_${pl.pcbId}_${i + 1}`,
        kind: "lid-button",
        x: bx,
        y: by,
        shape: b.shape,
        width: bw,
        height: bh,
        contactZ: Math.round((pcbTopZ + b.actuatorHeight) * 10) / 10,
      });
    }
  }
  return out;
}
