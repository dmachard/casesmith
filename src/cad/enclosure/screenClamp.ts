import type { CrossSection, Manifold } from "manifold-3d";
import { getCylinderFlatSpec } from "./enclosureMetrics";
import { getScrewSpec, type EnclosureFeature, type EnclosureModel, type ScrewSpec } from "./enclosureTypes";
import {
  boxAt,
  cylAt,
  diffAll,
  extrude2D,
  getApi,
  insertEntryChamfer,
  safeDelete,
  unionAll,
} from "./manifoldPrimitives";

export type ScreenClampFeature = Extract<EnclosureFeature, { kind: "screen-clamp" }>;

export interface ScreenClampPreset {
  id: string;
  label: string;
  windowWidth: number;
  windowHeight: number;
  pcbWidth: number;
  pcbHeight: number;
  pcbThickness: number;
}

/** Common off-the-shelf display module presets (mm). */
export const SCREEN_CLAMP_PRESETS: readonly ScreenClampPreset[] = [
  {
    id: "oled-096",
    label: 'OLED 0.96" I2C (SSD1306)',
    windowWidth: 23,
    windowHeight: 13,
    pcbWidth: 27.3,
    pcbHeight: 27.3,
    pcbThickness: 1.6,
  },
  {
    id: "oled-130",
    label: 'OLED 1.3" I2C (SH1106)',
    windowWidth: 30.5,
    windowHeight: 15.5,
    pcbWidth: 35.4,
    pcbHeight: 33.5,
    pcbThickness: 1.6,
  },
  {
    id: "lcd-1602",
    label: "LCD 16×2 (1602)",
    windowWidth: 64.5,
    windowHeight: 16.5,
    pcbWidth: 80,
    pcbHeight: 36,
    pcbThickness: 1.6,
  },
  {
    id: "tft-180",
    label: 'TFT 1.8" (ST7735)',
    windowWidth: 29,
    windowHeight: 35,
    pcbWidth: 35,
    pcbHeight: 56,
    pcbThickness: 1.6,
  },
];

const CLAMP_DEFAULTS = {
  clearance: 0.3,
  pocketDepth: 0.6,
  lipWidth: 2.5,
  clampThickness: 2.4,
  screwCount: 4 as const,
  screwSize: "M2.5" as const,
  gridGapMm: 6,
  minFaceWallMm: 0.8,
  bossPadMm: 0.4,
};

export interface ScreenClampMetrics {
  winW: number;
  winH: number;
  pcbW: number;
  pcbH: number;
  pcbT: number;
  clearance: number;
  pocketW: number;
  pocketH: number;
  pocketDepth: number;
  faceThickness: number;
  lipWidth: number;
  clampThickness: number;
  innerOpeningW: number;
  innerOpeningH: number;
  clampStartZ: number;
  bossH: number;
  screwSpec: ScrewSpec;
  bossPositions: [number, number][];
}

/** Computes coupled window, inner pocket, mounting boss, and clamp plate dimensions for a `screen-clamp` feature. */
export function getScreenClampMetrics(f: ScreenClampFeature, faceThickness: number): ScreenClampMetrics {
  const rot = (((f.rotation ?? 0) % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const winW = Math.max(2, swap ? f.windowHeight : f.windowWidth);
  const winH = Math.max(2, swap ? f.windowWidth : f.windowHeight);
  const pcbW = Math.max(winW + 1, swap ? f.pcbHeight : f.pcbWidth);
  const pcbH = Math.max(winH + 1, swap ? f.pcbWidth : f.pcbHeight);
  const pcbT = Math.max(0.8, f.pcbThickness);
  const clearance = Math.max(0, f.clearance ?? CLAMP_DEFAULTS.clearance);
  const maxPocket = Math.max(0, faceThickness - CLAMP_DEFAULTS.minFaceWallMm);
  const pocketDepth = Math.max(0, Math.min(maxPocket, f.pocketDepth ?? CLAMP_DEFAULTS.pocketDepth));
  const lipWidth = Math.max(1.2, f.lipWidth ?? CLAMP_DEFAULTS.lipWidth);
  const clampThickness = Math.max(1.2, f.clampThickness ?? CLAMP_DEFAULTS.clampThickness);
  const screwSpec = getScrewSpec(f.screwSize ?? CLAMP_DEFAULTS.screwSize, Boolean(f.heatSetInserts));
  const screwCount = f.screwCount ?? CLAMP_DEFAULTS.screwCount;

  const bossX = pcbW / 2 + clearance + screwSpec.bossRadius + CLAMP_DEFAULTS.bossPadMm;
  const bossY = Math.max(0, pcbH / 2 - screwSpec.bossRadius - CLAMP_DEFAULTS.bossPadMm);
  const bossPositions: [number, number][] =
    screwCount === 2
      ? [
          [-bossX, 0],
          [bossX, 0],
        ]
      : [
          [-bossX, -bossY],
          [bossX, -bossY],
          [-bossX, bossY],
          [bossX, bossY],
        ];

  const clampStartZ = faceThickness - pocketDepth + pcbT;
  const bossH = Math.max(0, clampStartZ - faceThickness);
  return {
    winW,
    winH,
    pcbW,
    pcbH,
    pcbT,
    clearance,
    pocketW: pcbW + 2 * clearance,
    pocketH: pcbH + 2 * clearance,
    pocketDepth,
    faceThickness,
    lipWidth,
    clampThickness,
    innerOpeningW: Math.max(2, pcbW - 2 * lipWidth),
    innerOpeningH: Math.max(2, pcbH - 2 * lipWidth),
    clampStartZ,
    bossH,
    screwSpec,
    bossPositions,
  };
}

function getFaceThickness(model: EnclosureModel, face: ScreenClampFeature["face"]): number {
  return face === "lid" ? Math.max(1.2, model.lidThickness ?? 2.4) : Math.max(1.2, model.wallThickness);
}

function wallFlatInset(f: ScreenClampFeature, model: EnclosureModel): number {
  if (model.profileShape !== "cylinder" || f.face === "lid") return 0;
  const flat = getCylinderFlatSpec(model);
  return flat?.sides.includes(f.face) ? flat.depth : 0;
}

/** Transforms a local solid (z=0 outer face, +z inward) into enclosure world coordinates for wall preview. */
function placeLocalOnWallWorld(local: Manifold, f: ScreenClampFeature, model: EnclosureModel): Manifold {
  const inset = wallFlatInset(f, model);
  if (f.face === "front") return local.rotate([90, 0, 180]).translate([f.u, inset, f.v]);
  if (f.face === "back") return local.rotate([90, 0, 0]).translate([f.u, model.depth - inset, f.v]);
  if (f.face === "left") return local.rotate([90, 0, 90]).translate([inset, f.u, f.v]);
  return local.rotate([90, 0, -90]).translate([model.width - inset, f.u, f.v]);
}

function placeLocalOnLidBuild(
  local: Manifold,
  f: ScreenClampFeature,
  model: EnclosureModel,
  lidThickness: number,
  mirrorY: boolean,
): Manifold {
  if (mirrorY) return local.translate([f.u, model.depth - f.v, 0]);
  return local.rotate([180, 0, 0]).translate([f.u, f.v, lidThickness]);
}

function placeLocalOnLidWorld(local: Manifold, f: ScreenClampFeature, model: EnclosureModel): Manifold {
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const lidTopZ = model.lidClosure === "clamshell" ? model.height : model.height + lidT;
  return local.rotate([180, 0, 0]).translate([f.u, f.v, lidTopZ]);
}

function transformAndDispose(local: Manifold, fn: (m: Manifold) => Manifold): Manifold {
  try {
    return fn(local);
  } finally {
    safeDelete(local);
  }
}

function buildLocalFaceParts(f: ScreenClampFeature, m: ScreenClampMetrics): { adds: Manifold[]; cuts: Manifold[] } {
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  cuts.push(boxAt(0, 0, -1, m.winW, m.winH, m.faceThickness + 2));
  if (m.pocketDepth > 0.05) {
    cuts.push(boxAt(0, 0, m.faceThickness - m.pocketDepth, m.pocketW, m.pocketH, m.pocketDepth + 1));
  }
  if (m.bossH > 0.05) {
    for (const [bx, by] of m.bossPositions) {
      adds.push(cylAt(bx, by, m.faceThickness - 0.2, m.screwSpec.bossRadius, m.bossH + 0.2, 24));
      cuts.push(cylAt(bx, by, m.faceThickness - 0.25, m.screwSpec.pilotRadius, m.bossH + 0.6, 20));
      if (f.heatSetInserts) {
        cuts.push(insertEntryChamfer(bx, by, m.faceThickness + m.bossH, m.screwSpec.pilotRadius));
      }
    }
  }
  return { adds, cuts };
}

/** Appends lid window cutout, optional PCB pocket, and mounting bosses for `screen-clamp` features on the lid. */
export function collectLidScreenClampParts(
  model: EnclosureModel,
  lidThickness: number,
  mirrorY: boolean,
  adds: Manifold[],
  cuts: Manifold[],
): void {
  for (const f of model.features) {
    if (f.kind !== "screen-clamp" || f.face !== "lid") continue;
    const m = getScreenClampMetrics(f, lidThickness);
    const local = buildLocalFaceParts(f, m);
    for (const s of local.adds)
      adds.push(transformAndDispose(s, (p) => placeLocalOnLidBuild(p, f, model, lidThickness, mirrorY)));
    for (const s of local.cuts)
      cuts.push(transformAndDispose(s, (p) => placeLocalOnLidBuild(p, f, model, lidThickness, mirrorY)));
  }
}

/** Appends wall window cutouts, optional PCB pockets, and mounting bosses for wall-mounted `screen-clamp` features. */
export function collectWallScreenClampParts(model: EnclosureModel, adds: Manifold[], cuts: Manifold[]): void {
  for (const f of model.features) {
    if (f.kind !== "screen-clamp" || f.face === "lid") continue;
    const m = getScreenClampMetrics(f, Math.max(1.2, model.wallThickness));
    const local = buildLocalFaceParts(f, m);
    for (const s of local.adds) adds.push(transformAndDispose(s, (p) => placeLocalOnWallWorld(p, f, model)));
    for (const s of local.cuts) cuts.push(transformAndDispose(s, (p) => placeLocalOnWallWorld(p, f, model)));
  }
}

/** Builds a single rear clamping frame laid flat on Z = 0 for 3D printing. */
export function buildSingleScreenClampSolid(f: ScreenClampFeature, faceThickness: number): Manifold {
  const m = getScreenClampMetrics(f, faceThickness);
  const { CrossSection } = getApi();
  const bossR = m.screwSpec.bossRadius;
  const earW = m.pcbW + 2 * m.clearance + 2 * bossR + CLAMP_DEFAULTS.bossPadMm * 2;
  const barParts: Manifold[] = [];
  let frameBody: Manifold | null = null;
  let outerCs: CrossSection | null = null;
  let innerCs: CrossSection | null = null;
  let ringCs: CrossSection | null = null;
  const holes: Manifold[] = [];
  try {
    outerCs = CrossSection.square([m.pcbW + 2 * m.clearance, m.pcbH + 2 * m.clearance], true);
    innerCs = CrossSection.square([m.innerOpeningW, m.innerOpeningH], true);
    ringCs = outerCs.subtract(innerCs);
    safeDelete(outerCs, innerCs);
    outerCs = null;
    innerCs = null;
    frameBody = extrude2D(ringCs, m.clampThickness, 0);
    ringCs = null;

    const earHalfH = Math.max(bossR, (m.bossPositions[0]?.[1] ?? 0) === 0 ? bossR : Math.abs(m.bossPositions[0]![1]));
    for (const sign of [-1, 1] as const) {
      const xOuter = sign * (earW / 2 - bossR);
      const bridgeStart = sign * (m.pcbW / 2 + m.clearance);
      const bridgeW = Math.abs(xOuter - bridgeStart) + 0.4;
      const bridgeCx = (bridgeStart + xOuter) / 2;
      if (f.screwCount === 2) {
        barParts.push(boxAt(bridgeCx, 0, 0, bridgeW, bossR * 2, m.clampThickness));
      } else {
        barParts.push(boxAt(bridgeCx, -earHalfH, 0, bridgeW, bossR * 2, m.clampThickness));
        barParts.push(boxAt(bridgeCx, earHalfH, 0, bridgeW, bossR * 2, m.clampThickness));
      }
    }
    for (const [bx, by] of m.bossPositions) {
      barParts.push(cylAt(bx, by, 0, bossR, m.clampThickness, 24));
      holes.push(cylAt(bx, by, -0.5, m.screwSpec.throughRadius, m.clampThickness + 1, 20));
    }
    const merged = unionAll(frameBody, barParts);
    frameBody = null;
    barParts.length = 0;
    const finalSolid = diffAll(merged, holes);
    holes.length = 0;
    return finalSolid;
  } finally {
    safeDelete(frameBody, outerCs, innerCs, ringCs, ...barParts, ...holes);
  }
}

function collectScreenClamps(model: EnclosureModel): ScreenClampFeature[] {
  return model.features.filter(
    (f): f is ScreenClampFeature => f.kind === "screen-clamp" && f.windowWidth > 0 && f.windowHeight > 0,
  );
}

/** Builds all rear clamping frames laid flat side-by-side on Z = 0 for standalone STL export. */
export function buildScreenFramesExport(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  const clamps = collectScreenClamps(model);
  if (clamps.length === 0) return null;
  const solids: Manifold[] = [];
  let xCursor = 0;
  let first: Manifold | null = null;
  try {
    for (const f of clamps) {
      const m = getScreenClampMetrics(f, getFaceThickness(model, f.face));
      const spanX = m.pcbW + 2 * m.clearance + 4 * m.screwSpec.bossRadius + 1;
      const raw = buildSingleScreenClampSolid(f, m.faceThickness);
      const placed = transformAndDispose(raw, (s) => s.translate([xCursor + spanX / 2, 0, 0]));
      xCursor += spanX + CLAMP_DEFAULTS.gridGapMm;
      if (!first) first = placed;
      else solids.push(placed);
    }
    const merged = unionAll(first!, solids);
    first = null;
    solids.length = 0;
    return { solid: merged, volume: merged.volume() };
  } finally {
    safeDelete(first, ...solids);
  }
}

function mergePlacedClamps(
  clamps: ScreenClampFeature[],
  model: EnclosureModel,
  place: (s: Manifold, f: ScreenClampFeature, m: ScreenClampMetrics) => Manifold,
): { solid: Manifold; volume: number } | null {
  if (clamps.length === 0) return null;
  const solids: Manifold[] = [];
  let first: Manifold | null = null;
  try {
    for (const f of clamps) {
      const m = getScreenClampMetrics(f, getFaceThickness(model, f.face));
      const raw = buildSingleScreenClampSolid(f, m.faceThickness);
      const placed = transformAndDispose(raw, (s) => place(s, f, m));
      if (!first) first = placed;
      else solids.push(placed);
    }
    const merged = unionAll(first!, solids);
    first = null;
    solids.length = 0;
    return { solid: merged, volume: merged.volume() };
  } finally {
    safeDelete(first, ...solids);
  }
}

/** Builds lid clamping frames in lid-local build coordinates so they move with `lidGroup` (closed/exploded/flat). */
export function buildLidScreenFramesPreview(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  const mirrorY = model.lidClosure !== "slide";
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const clamps = collectScreenClamps(model).filter((f) => f.face === "lid");
  return mergePlacedClamps(clamps, model, (s, f, m) => {
    const atBack = transformAndDispose(s, (p) => p.translate([0, 0, m.clampStartZ]));
    return placeLocalOnLidBuild(atBack, f, model, lidT, mirrorY);
  });
}

/** Builds wall clamping frames in box world coordinates. */
export function buildWallScreenFramesPreview(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  const clamps = collectScreenClamps(model).filter((f) => f.face !== "lid");
  return mergePlacedClamps(clamps, model, (s, f, m) => {
    const atBack = transformAndDispose(s, (p) => p.translate([0, 0, m.clampStartZ]));
    return placeLocalOnWallWorld(atBack, f, model);
  });
}

/** Builds all rear clamping frames positioned in world space inside the enclosure for 3D preview & collision checks. */
export function buildScreenFramesPreview(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  return mergePlacedClamps(collectScreenClamps(model), model, (s, f, m) => {
    const atBack = transformAndDispose(s, (p) => p.translate([0, 0, m.clampStartZ]));
    return f.face === "lid" ? placeLocalOnLidWorld(atBack, f, model) : placeLocalOnWallWorld(atBack, f, model);
  });
}
