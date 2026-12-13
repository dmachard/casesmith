import type { CrossSection, Manifold } from "manifold-3d";
import {
  getConsoleSlopeMetrics,
  getLidClearance,
  hasLid,
  type EnclosureFeature,
  type EnclosureModel,
} from "./enclosureTypes";
import { boxAt, cylAt, extrude2D, getApi, safeDelete, unionAll } from "./manifoldPrimitives";

export type LidButtonFeature = Extract<EnclosureFeature, { kind: "lid-button" }>;

const BUTTON = {
  protrusionMm: 1.5,
  collarOverhangMm: 1.0,
  collarThicknessMm: 1.2,
  sleeveWallMm: 1.2,
  minSleeveHeightMm: 0.6,
  verticalGapMm: 0.25,
  minPlungerHeightMm: 0.8,
  minPlungerSizeMm: 2.0,
  gridGapMm: 4.0,
} as const;

export interface LidButtonMetrics {
  lidThickness: number;
  clearance: number;
  lidTopWorldZ: number;
  lidInnerWorldZ: number;
  cutW: number;
  cutH: number;
  collarW: number;
  collarH: number;
  collarT: number;
  sleeveInW: number;
  sleeveInH: number;
  sleeveOutW: number;
  sleeveOutH: number;
  sleeveH: number;
  headH: number;
  plungerW: number;
  plungerLen: number;
}

/** Computes coupled lid cutout, sleeve, collar, head, and plunger dimensions (mm) for a `lid-button` feature. */
export function getLidButtonMetrics(f: LidButtonFeature, model: EnclosureModel): LidButtonMetrics {
  const lidThickness = Math.max(1.2, model.lidThickness ?? 2.4);
  const clearance = getLidClearance(model);
  const lidTopWorldZ = model.lidClosure === "clamshell" ? model.height : model.height + lidThickness;
  const lidInnerWorldZ = lidTopWorldZ - lidThickness;

  const baseW = Math.max(2, f.width);
  const baseH = Math.max(2, f.shape === "round" ? f.width : f.height);
  const cutW = baseW + 2 * clearance;
  const cutH = baseH + 2 * clearance;
  const collarW = cutW + 2 * BUTTON.collarOverhangMm;
  const collarH = cutH + 2 * BUTTON.collarOverhangMm;
  const collarT = BUTTON.collarThicknessMm;

  const sleeveInW = collarW + 2 * clearance;
  const sleeveInH = collarH + 2 * clearance;
  const sleeveOutW = sleeveInW + 2 * BUTTON.sleeveWallMm;
  const sleeveOutH = sleeveInH + 2 * BUTTON.sleeveWallMm;
  const rawSleeveH = Math.min(collarT, lidInnerWorldZ - f.contactZ - 0.5);
  const sleeveH = rawSleeveH >= BUTTON.minSleeveHeightMm ? rawSleeveH : 0;

  const headH = lidThickness + BUTTON.protrusionMm;
  const plungerLen = Math.max(
    BUTTON.minPlungerHeightMm,
    lidInnerWorldZ - collarT - (f.contactZ + BUTTON.verticalGapMm),
  );
  const plungerW = Math.max(BUTTON.minPlungerSizeMm, Math.min(baseW, baseH) * 0.65);

  return {
    lidThickness,
    clearance,
    lidTopWorldZ,
    lidInnerWorldZ,
    cutW,
    cutH,
    collarW,
    collarH,
    collarT,
    sleeveInW,
    sleeveInH,
    sleeveOutW,
    sleeveOutH,
    sleeveH,
    headH,
    plungerW,
    plungerLen,
  };
}

/** Appends lid through-cutouts and concentric guide sleeves for all `lid-button` features onto `cuts` and `adds`. */
export function collectLidButtonParts(
  model: EnclosureModel,
  thickness: number,
  depthCut: number,
  mirrorY: boolean,
  adds: Manifold[],
  cuts: Manifold[],
): void {
  const { CrossSection } = getApi();
  for (const f of model.features) {
    if (f.kind !== "lid-button" || f.width <= 0 || f.height <= 0) continue;
    const m = getLidButtonMetrics(f, model);
    const ly = mirrorY ? model.depth - f.y : f.y;

    const cutProf =
      f.shape === "round" ? CrossSection.circle(m.cutW / 2, 32) : CrossSection.square([m.cutW, m.cutH], true);
    cuts.push(extrude2D(cutProf, depthCut, -1, [f.x, ly]));

    if (m.sleeveH > 0) {
      let outer: CrossSection | null = null;
      let inner: CrossSection | null = null;
      let ring: CrossSection | null = null;
      try {
        if (f.shape === "round") {
          outer = CrossSection.circle(m.sleeveOutW / 2, 32);
          inner = CrossSection.circle(m.sleeveInW / 2, 32);
        } else {
          outer = CrossSection.square([m.sleeveOutW, m.sleeveOutH], true);
          inner = CrossSection.square([m.sleeveInW, m.sleeveInH], true);
        }
        ring = outer.subtract(inner);
        safeDelete(outer, inner);
        outer = null;
        inner = null;
        const sleeve = extrude2D(ring, m.sleeveH, thickness, [f.x, ly]);
        ring = null;
        adds.push(sleeve);
      } finally {
        safeDelete(outer, inner, ring);
      }
    }
  }
}

/** Builds a single push-button cap (head flat on Z = 0, anti-extraction collar, and plunger toward +Z). */
export function buildSingleButtonSolid(f: LidButtonFeature, model: EnclosureModel): Manifold {
  const m = getLidButtonMetrics(f, model);
  const parts: Manifold[] = [];
  let head: Manifold | null = null;
  try {
    if (f.shape === "round") {
      head = cylAt(0, 0, 0, Math.max(1, f.width / 2), m.headH, 32);
      parts.push(cylAt(0, 0, m.headH, m.collarW / 2, m.collarT, 32));
    } else {
      head = boxAt(0, 0, 0, Math.max(2, f.width), Math.max(2, f.height), m.headH);
      parts.push(boxAt(0, 0, m.headH, m.collarW, m.collarH, m.collarT));
    }
    parts.push(cylAt(0, 0, m.headH + m.collarT, m.plungerW / 2, m.plungerLen, 24));
    const result = unionAll(head, parts);
    head = null;
    parts.length = 0;
    return result;
  } finally {
    safeDelete(head, ...parts);
  }
}

function collectPrintableLidButtons(model: EnclosureModel): LidButtonFeature[] {
  if (!hasLid(model) || model.lidClosure === "slide" || getConsoleSlopeMetrics(model).angleDeg > 0.1) {
    return [];
  }
  return model.features.filter((f): f is LidButtonFeature => f.kind === "lid-button" && f.width > 0 && f.height > 0);
}

/** Builds the separate printable STL solid with all active lid push-buttons arranged flat (head on Z = 0) in a grid. */
export function buildButtonsExport(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  const buttons = collectPrintableLidButtons(model);
  if (buttons.length === 0) return null;

  const metrics = buttons.map((b) => getLidButtonMetrics(b, model));
  const cols = Math.ceil(Math.sqrt(buttons.length));
  const cellW = Math.max(...metrics.map((m) => m.collarW)) + BUTTON.gridGapMm;
  const cellD = Math.max(...metrics.map((m) => m.collarH)) + BUTTON.gridGapMm;

  const solids: Manifold[] = [];
  let first: Manifold | null = null;
  try {
    for (let i = 0; i < buttons.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const raw = buildSingleButtonSolid(buttons[i], model);
      let placed: Manifold;
      try {
        placed = raw.translate([col * cellW, row * cellD, 0]);
      } finally {
        safeDelete(raw);
      }
      if (!first) first = placed;
      else solids.push(placed);
    }
    const merged = solids.length > 0 ? unionAll(first!, solids) : first!;
    first = null;
    solids.length = 0;
    return { solid: merged, volume: merged.volume() };
  } finally {
    safeDelete(first, ...solids);
  }
}

/** Builds assembled push-buttons in lid-local coordinates (`lidGroupObj` space) for the 3D viewport preview. */
export function buildLidButtonsPreview(model: EnclosureModel): { solid: Manifold; volume: number } | null {
  const buttons = collectPrintableLidButtons(model);
  if (buttons.length === 0) return null;

  const solids: Manifold[] = [];
  let first: Manifold | null = null;
  try {
    for (const btn of buttons) {
      const raw = buildSingleButtonSolid(btn, model);
      let placed: Manifold;
      try {
        placed = raw.translate([btn.x, model.depth - btn.y, -BUTTON.protrusionMm]);
      } finally {
        safeDelete(raw);
      }
      if (!first) first = placed;
      else solids.push(placed);
    }
    const merged = solids.length > 0 ? unionAll(first!, solids) : first!;
    first = null;
    solids.length = 0;
    return { solid: merged, volume: merged.volume() };
  } finally {
    safeDelete(first, ...solids);
  }
}
