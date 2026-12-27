import { getCylinderFlatSpec } from "./enclosureMetrics";
import { getScrewSpec, type EnclosureFeature, type EnclosureModel, type ScrewSpec } from "./enclosureTypes";

export type ScreenClampFeature = Extract<EnclosureFeature, { kind: "screen-clamp" }>;

export const CLAMP_DEFAULTS = {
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

export function getFaceThickness(model: EnclosureModel, face: ScreenClampFeature["face"]): number {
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
