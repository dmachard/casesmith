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
  makeProfile2D,
  safeDelete,
  unionAll,
} from "./manifoldPrimitives";

export type ScreenClampFeature = Extract<EnclosureFeature, { kind: "screen-clamp" }>;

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
  winOffsetX: number;
  winOffsetY: number;
  windowRadius: number;
  windowChamfer: number;
  clampStartZ: number;
  bossH: number;
  screwSpec: ScrewSpec;
  bossPositions: [number, number][];
}

/** Returns the total horizontal/vertical overhang (mm) added outside the PCB by the screw ears. */
export function getScreenClampEarMargin(
  screwSize: ScreenClampFeature["screwSize"] = CLAMP_DEFAULTS.screwSize,
  heatSetInserts = false,
  clearance = CLAMP_DEFAULTS.clearance,
): number {
  const spec = getScrewSpec(screwSize, heatSetInserts);
  return clearance + spec.bossRadius * 2 + CLAMP_DEFAULTS.bossPadMm;
}

function computeWindowOffset(f: ScreenClampFeature, rot: number): { winOffsetX: number; winOffsetY: number } {
  const maxL = Math.max(0, f.pcbWidth - f.windowWidth);
  const maxT = Math.max(0, f.pcbHeight - f.windowHeight);
  const ml = f.windowMarginLeft === undefined ? maxL / 2 : Math.max(0, Math.min(maxL, f.windowMarginLeft));
  const mt = f.windowMarginTop === undefined ? maxT / 2 : Math.max(0, Math.min(maxT, f.windowMarginTop));
  const ox0 = ml + f.windowWidth / 2 - f.pcbWidth / 2;
  const oy0 = f.pcbHeight / 2 - mt - f.windowHeight / 2;
  const rad = (rot * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    winOffsetX: ox0 * c - oy0 * s,
    winOffsetY: ox0 * s + oy0 * c,
  };
}

function clampWindowStyle(winW: number, winH: number, f: ScreenClampFeature) {
  return {
    windowRadius: Math.max(0, Math.min(Math.min(winW, winH) / 2 - 0.1, f.windowRadius ?? 0)),
    windowChamfer: Math.max(0, Math.min(2, f.windowChamfer ?? 0)),
  };
}

/** Returns whether a `screen-clamp` (including mounting ears) fits within the target lid or wall face. */
export function doesScreenClampFitFace(
  f: Pick<
    ScreenClampFeature,
    "face" | "pcbWidth" | "pcbHeight" | "rotation" | "screwSize" | "heatSetInserts" | "clearance"
  >,
  model: EnclosureModel,
): boolean {
  const rot = (((f.rotation ?? 0) % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const earMargin = getScreenClampEarMargin(f.screwSize, Boolean(f.heatSetInserts), f.clearance);
  const reqW = (swap ? f.pcbHeight : f.pcbWidth) + 2 * earMargin;
  const reqH = (swap ? f.pcbWidth : f.pcbHeight) + 2 * (f.clearance ?? 0.3);
  if (f.face === "lid") return reqW <= model.width && reqH <= model.depth;
  const faceW = f.face === "front" || f.face === "back" ? model.width : model.depth;
  const availH = model.height - (model.hollow ? model.floorThickness : 0);
  return reqW <= faceW && reqH <= availH;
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
  const { windowRadius, windowChamfer } = clampWindowStyle(winW, winH, f);
  const { winOffsetX, winOffsetY } = computeWindowOffset(f, rot);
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
    winOffsetX,
    winOffsetY,
    windowRadius,
    windowChamfer,
    clampStartZ,
    bossH,
    screwSpec,
    bossPositions,
  };
}

function getFaceThickness(model: EnclosureModel, face: ScreenClampFeature["face"]): number {
  return face === "lid" ? Math.max(1.2, model.lidThickness ?? 2.4) : Math.max(1.2, model.wallThickness);
}

/** Computes the chord inset for a wall-mounted `screen-clamp` inside a cylinder so window and screw bosses clear the wall. */
export function getCylinderChordInset(
  f: ScreenClampFeature,
  model: EnclosureModel,
): { inset: number; isChord: boolean } {
  if (model.profileShape !== "cylinder" || f.face === "lid") return { inset: 0, isChord: false };
  const flat = getCylinderFlatSpec(model);
  if (flat?.sides.includes(f.face)) return { inset: flat.depth, isChord: false };
  const R = Math.min(model.width, model.depth) / 2;
  const m = getScreenClampMetrics(f, Math.max(1.2, model.wallThickness));
  const winSag = R - Math.sqrt(Math.max(0, R * R - Math.min(R * 0.9, m.winW / 2) ** 2));
  const earHalf = m.pcbW / 2 + m.clearance + m.screwSpec.bossRadius * 2 + CLAMP_DEFAULTS.bossPadMm;
  const innerR = Math.max(2, R - m.faceThickness);
  const yInnerAtEar = R - Math.sqrt(Math.max(0, innerR * innerR - Math.min(innerR * 0.95, earHalf) ** 2));
  const minSkin = model.wallFlutes ? 1.2 : CLAMP_DEFAULTS.minFaceWallMm;
  const rSkin = Math.max(2, R - minSkin);
  const holeOuterX = Math.abs(m.bossPositions[0]?.[0] ?? 0) + m.screwSpec.pilotRadius;
  const ySkinAtHole = Math.sqrt(Math.max(0, rSkin * rSkin - Math.min(rSkin * 0.95, holeOuterX) ** 2));
  const desiredDepth = Math.min(m.bossH + 1.5, 3.5);
  const minInsetForBosses = Math.max(0, R - ySkinAtHole - (m.faceThickness + m.bossH - desiredDepth));
  return { inset: Math.max(winSag, yInnerAtEar - m.clampStartZ + 0.4, minInsetForBosses), isChord: true };
}

function getBossPilotStartZ(
  bx: number,
  m: ScreenClampMetrics,
  chord?: { R: number; inset: number; minSkin: number },
): number {
  const baseStart = Math.min(m.faceThickness - 0.25, CLAMP_DEFAULTS.minFaceWallMm);
  if (!chord) return baseStart;
  const rSkin = Math.max(2, chord.R - chord.minSkin);
  const holeOuterX = Math.abs(bx) + m.screwSpec.pilotRadius;
  const ySkinAtHole = Math.sqrt(Math.max(0, rSkin * rSkin - Math.min(rSkin * 0.95, holeOuterX) ** 2));
  return Math.max(baseStart, chord.R - chord.inset - ySkinAtHole);
}

const FACE_DEFAULT_ANGLE_DEG: Record<Exclude<ScreenClampFeature["face"], "lid">, number> = {
  right: 0,
  back: 90,
  left: 180,
  front: -90,
};

/** Transforms a local solid (z=0 outer face, +z inward) into enclosure world coordinates for wall preview. */
function placeLocalOnWallWorld(local: Manifold, f: ScreenClampFeature, model: EnclosureModel): Manifold {
  const { inset, isChord } = getCylinderChordInset(f, model);
  if (isChord && f.face !== "lid") {
    const deg = f.angleDeg ?? FACE_DEFAULT_ANGLE_DEG[f.face];
    const rad = (deg * Math.PI) / 180;
    const R = Math.min(model.width, model.depth) / 2;
    const cx = model.width / 2 + Math.cos(rad) * (R - inset);
    const cy = model.depth / 2 + Math.sin(rad) * (R - inset);
    return transformAndDispose(local.rotate([90, 0, deg - 90]), (r) => r.translate([cx, cy, f.v]));
  }
  if (f.face === "front") return transformAndDispose(local.rotate([90, 0, 180]), (r) => r.translate([f.u, inset, f.v]));
  if (f.face === "back")
    return transformAndDispose(local.rotate([90, 0, 0]), (r) => r.translate([f.u, model.depth - inset, f.v]));
  if (f.face === "left") return transformAndDispose(local.rotate([90, 0, 90]), (r) => r.translate([inset, f.u, f.v]));
  return transformAndDispose(local.rotate([90, 0, -90]), (r) => r.translate([model.width - inset, f.u, f.v]));
}

function placeLocalOnLidBuild(
  local: Manifold,
  f: ScreenClampFeature,
  model: EnclosureModel,
  lidThickness: number,
  mirrorY: boolean,
): Manifold {
  if (mirrorY) return transformAndDispose(local.mirror([0, 1, 0]), (s) => s.translate([f.u, model.depth - f.v, 0]));
  return transformAndDispose(local.mirror([0, 1, 0]), (s) =>
    transformAndDispose(s.rotate([180, 0, 0]), (r) => r.translate([f.u, f.v, lidThickness])),
  );
}

function placeLocalOnLidWorld(local: Manifold, f: ScreenClampFeature, model: EnclosureModel): Manifold {
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const lidTopZ = model.lidClosure === "clamshell" ? model.height : model.height + lidT;
  return transformAndDispose(local.mirror([0, 1, 0]), (s) =>
    transformAndDispose(s.rotate([180, 0, 0]), (r) => r.translate([f.u, f.v, lidTopZ])),
  );
}

function transformAndDispose(local: Manifold, fn: (m: Manifold) => Manifold): Manifold {
  try {
    return fn(local);
  } finally {
    safeDelete(local);
  }
}

function makeWindowSolid(w: number, h: number, z0: number, totalH: number, radius: number): Manifold {
  if (radius <= 0.05) return boxAt(0, 0, z0, w, h, totalH);
  return extrude2D(makeProfile2D(w, h, radius, "rounded"), totalH, z0);
}

function makeWindowChamferCutter(w: number, h: number, outerZ: number, chamfer: number, radius: number): Manifold {
  const outerSlice = makeWindowSolid(w + 2 * chamfer, h + 2 * chamfer, outerZ - 0.1, 0.15, radius);
  const innerSlice = makeWindowSolid(w, h, outerZ + chamfer, 0.1, radius);
  try {
    return getApi().Manifold.hull([outerSlice, innerSlice]);
  } finally {
    safeDelete(outerSlice, innerSlice);
  }
}

function buildLocalFaceParts(
  f: ScreenClampFeature,
  m: ScreenClampMetrics,
  outerWinZ = -1,
  chamferZ = 0,
  chord?: { R: number; inset: number; minSkin: number },
): { adds: Manifold[]; cuts: Manifold[] } {
  const adds: Manifold[] = [];
  const cuts: Manifold[] = [];
  cuts.push(
    transformAndDispose(
      makeWindowSolid(m.winW, m.winH, outerWinZ, m.faceThickness - outerWinZ + 1, m.windowRadius),
      (s) => s.translate([m.winOffsetX, m.winOffsetY, 0]),
    ),
  );
  if (m.windowChamfer > 0.05) {
    cuts.push(
      transformAndDispose(makeWindowChamferCutter(m.winW, m.winH, chamferZ, m.windowChamfer, m.windowRadius), (s) =>
        s.translate([m.winOffsetX, m.winOffsetY, 0]),
      ),
    );
  }
  if (m.pocketDepth > 0.05) {
    cuts.push(boxAt(0, 0, m.faceThickness - m.pocketDepth, m.pocketW, m.pocketH, m.pocketDepth + 1));
  }
  if (m.bossH > 0.05) {
    for (const [bx, by] of m.bossPositions) {
      const pilotStartZ = getBossPilotStartZ(bx, m, chord);
      const pilotH = Math.max(0.4, m.faceThickness + m.bossH - pilotStartZ + 0.35);
      adds.push(cylAt(bx, by, m.faceThickness - 0.2, m.screwSpec.bossRadius, m.bossH + 0.2, 24));
      cuts.push(cylAt(bx, by, pilotStartZ, m.screwSpec.pilotRadius, pilotH, 20));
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

function clipToOuterCylinder(solid: Manifold, model: EnclosureModel): Manifold {
  const R = Math.min(model.width, model.depth) / 2;
  const outerCyl = cylAt(model.width / 2, model.depth / 2, -1, R, model.height + 2, 64);
  try {
    return solid.intersect(outerCyl);
  } finally {
    safeDelete(solid, outerCyl);
  }
}

function buildCylinderChordPad(f: ScreenClampFeature, m: ScreenClampMetrics, model: EnclosureModel, inset: number) {
  const padW = m.pcbW + 2 * m.clearance + 4 * m.screwSpec.bossRadius + 1.6;
  const padH = m.pcbH + 2 * m.clearance + 2.4;
  const rawPad = boxAt(0, 0, -inset, padW, padH, inset + m.faceThickness);
  const worldPad = transformAndDispose(rawPad, (p) => placeLocalOnWallWorld(p, f, model));
  return clipToOuterCylinder(worldPad, model);
}

/** Appends wall window cutouts, optional PCB pockets, and mounting bosses for wall-mounted `screen-clamp` features. */
export function collectWallScreenClampParts(model: EnclosureModel, adds: Manifold[], cuts: Manifold[]): void {
  for (const f of model.features) {
    if (f.kind !== "screen-clamp" || f.face === "lid") continue;
    const m = getScreenClampMetrics(f, Math.max(1.2, model.wallThickness));
    const { inset, isChord } = getCylinderChordInset(f, model);
    if (isChord) adds.push(buildCylinderChordPad(f, m, model, inset));
    const chord = isChord
      ? {
          R: Math.min(model.width, model.depth) / 2,
          inset,
          minSkin: model.wallFlutes ? 1.2 : CLAMP_DEFAULTS.minFaceWallMm,
        }
      : undefined;
    const local = buildLocalFaceParts(f, m, isChord ? -(inset + 2) : -1, isChord ? -inset : 0, chord);
    for (const s of local.adds) {
      const world = transformAndDispose(s, (p) => placeLocalOnWallWorld(p, f, model));
      adds.push(isChord ? clipToOuterCylinder(world, model) : world);
    }
    for (const s of local.cuts) cuts.push(transformAndDispose(s, (p) => placeLocalOnWallWorld(p, f, model)));
  }
}

function buildFrameBaseSolids(f: ScreenClampFeature, m: ScreenClampMetrics, outerW: number, outerH: number): Manifold {
  if (f.frameStyle === "corners") {
    const tabW = m.lipWidth + m.clearance;
    const tabH = m.screwSpec.bossRadius * 2;
    const tabs = m.bossPositions.map(([bx, by]) => {
      const sign = bx < 0 ? -1 : 1;
      const cx = sign * (outerW / 2 - tabW / 2);
      return boxAt(cx, by, 0, tabW, tabH, m.clampThickness);
    });
    return unionAll(tabs[0]!, tabs.slice(1));
  }
  if (f.frameStyle === "sides") {
    const barW = m.lipWidth + m.clearance;
    const leftBar = boxAt(-(outerW / 2 - barW / 2), 0, 0, barW, outerH, m.clampThickness);
    const rightBar = boxAt(outerW / 2 - barW / 2, 0, 0, barW, outerH, m.clampThickness);
    return unionAll(leftBar, [rightBar]);
  }
  const { CrossSection } = getApi();
  let outerCs: CrossSection | null = null;
  let innerCs: CrossSection | null = null;
  let ringCs: CrossSection | null = null;
  try {
    outerCs = CrossSection.square([outerW, outerH], true);
    innerCs = CrossSection.square([m.innerOpeningW, m.innerOpeningH], true);
    ringCs = outerCs.subtract(innerCs);
    safeDelete(outerCs, innerCs);
    outerCs = null;
    innerCs = null;
    const solid = extrude2D(ringCs, m.clampThickness, 0);
    ringCs = null;
    return solid;
  } finally {
    safeDelete(outerCs, innerCs, ringCs);
  }
}

/** Builds a single rear clamping frame laid flat on Z = 0 for 3D printing. */
function buildSingleScreenClampSolid(f: ScreenClampFeature, faceThickness: number): Manifold {
  const m = getScreenClampMetrics(f, faceThickness);
  const bossR = m.screwSpec.bossRadius;
  const outerW = m.pcbW + 2 * m.clearance;
  const outerH = m.pcbH + 2 * m.clearance;
  const barParts: Manifold[] = [];
  let frameBody: Manifold | null = null;
  const holes: Manifold[] = [];
  try {
    frameBody = buildFrameBaseSolids(f, m, outerW, outerH);

    const earHalfH = Math.max(bossR, (m.bossPositions[0]?.[1] ?? 0) === 0 ? bossR : Math.abs(m.bossPositions[0]![1]));
    const earCenterX = Math.abs(m.bossPositions[0]?.[0] ?? outerW / 2 + bossR + CLAMP_DEFAULTS.bossPadMm);
    for (const sign of [-1, 1] as const) {
      const xOuter = sign * earCenterX;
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
    // Always keep the visible screen opening clear regardless of lipWidth or window margins.
    holes.push(boxAt(m.winOffsetX, m.winOffsetY, -0.5, m.winW, m.winH, m.clampThickness + 1));
    const merged = unionAll(frameBody, barParts);
    frameBody = null;
    barParts.length = 0;
    const finalSolid = diffAll(merged, holes);
    holes.length = 0;
    return finalSolid;
  } finally {
    safeDelete(frameBody, ...barParts, ...holes);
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
