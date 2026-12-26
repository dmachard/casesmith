import { getScrewSpec, type LidClosure, type ScrewSize } from "../enclosure/enclosure";
import { makeProposal } from "./pcbMountHelpers";
import type { EnclosureProposal, LidStyle, MultiLayout, PcbSpec } from "./pcbTransform";

const ROUND_ALLOWED_LIDS = new Set<LidClosure>(["snap", "screws", "clamshell", "swivel", "thread", "open"]);

/** Builds a cylindrical flat-mounted PCB enclosure proposal with inscribed circular clearance and lid fit. */
export function buildRoundFlatProposal(
  pcbs: PcbSpec[],
  layout: MultiLayout,
  lid: LidStyle,
  screwOpts?: { size: ScrewSize; count: 2 | 4 | 6 },
  wallThickness = 2,
): EnclosureProposal {
  const effectiveLayout: MultiLayout = pcbs.length === 1 ? "row" : layout;
  const base = makeProposal(pcbs, effectiveLayout, {
    marginX: 1,
    marginY: 1,
    gap: 4,
    extraWiringX: 0,
    extraHeight: 0,
    screws: false,
    wallThickness,
  });

  const wall = base.model.wallThickness;
  const minX = Math.min(...base.placements.map((p) => p.x));
  const minY = Math.min(...base.placements.map((p) => p.y));
  const maxX = Math.max(...base.placements.map((p) => p.x + p.width));
  const maxY = Math.max(...base.placements.map((p) => p.y + p.depth));
  const spanW = maxX - minX;
  const spanD = maxY - minY;

  const isScrews = lid === "screws";
  const screwSize = screwOpts?.size ?? "M3";
  const screwCount = screwOpts?.count ?? 4;
  const spec = getScrewSpec(screwSize);
  const extraR = isScrews ? spec.bossRadius * 2 + 2 : 2;
  const innerDia = Math.ceil(Math.hypot(spanW, spanD) + 2 * extraR);
  const dia = innerDia + 2 * wall;
  const dx = Math.round((dia / 2 - (minX + spanW / 2)) * 10) / 10;
  const dy = Math.round((dia / 2 - (minY + spanD / 2)) * 10) / 10;

  const shiftedPlacements = base.placements.map((pl) => ({
    ...pl,
    x: Math.round((pl.x + dx) * 10) / 10,
    y: Math.round((pl.y + dy) * 10) / 10,
  }));
  const shiftedFeatures = base.model.features.map((f) => {
    if (f.kind === "wall-cutout") {
      const shift = f.wall === "front" || f.wall === "back" ? dx : dy;
      return { ...f, pos: Math.round((f.pos + shift) * 10) / 10 };
    }
    if (f.kind === "text" || f.kind === "svg" || f.kind === "screen-clamp" || f.kind === "sma-bracket") return f;
    return { ...f, x: Math.round((f.x + dx) * 10) / 10, y: Math.round((f.y + dy) * 10) / 10 };
  });

  const effectiveLid: LidClosure = ROUND_ALLOWED_LIDS.has(lid) ? lid : "snap";

  return {
    placements: shiftedPlacements,
    model: {
      ...base.model,
      width: dia,
      depth: dia,
      height: base.model.height,
      cornerRadius: 0,
      profileShape: "cylinder",
      lidClosure: effectiveLid,
      pcbCradles: base.model.pcbCradles?.map((c) => ({
        ...c,
        x: Math.round((c.x + dx) * 10) / 10,
        y: Math.round((c.y + dy) * 10) / 10,
      })),
      screwSize: isScrews ? screwSize : undefined,
      screwCount: isScrews ? screwCount : undefined,
      features: shiftedFeatures,
    },
  };
}
