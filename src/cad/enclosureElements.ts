import type { Manifold } from "manifold-3d";
import {
  clamp,
  getBaseLidScrewPositions,
  getClamshellSplitZ,
  getLidScrewPositions,
  getScrewSpec,
  getSlideGrooveMetrics,
  getSlideLockScrewPos,
  hasLid,
  r1,
  type BoxAutoElement,
  type EnclosureFeature,
  type EnclosureModel,
  type WallSide,
} from "./enclosureTypes";
import { extrude2D, makeProfile2D } from "./manifoldPrimitives";
import { measureStrokeText } from "./strokeFont";

/**
 * Computes each individual anti-torsion reinforcement (floor ribs, corner gussets, wall ribs),
 * excluding user-deleted IDs. Single source of truth for both 3D geometry and the UI list.
 */
export function computeReinforcementElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.reinforced) return [];
  const { width, depth, height, wallThickness, floorThickness, features } = model;
  const shape = model.profileShape ?? "rounded";
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const innerW = width - 2 * wallThickness;
  const innerD = depth - 2 * wallThickness;
  const innerH = effectiveHeight - floorThickness;
  if (!(innerW > 14 && innerD > 14 && innerH > 4)) return [];

  const excluded = new Set(model.excludedElementIds ?? []);
  const posOverrides = model.elementPositionOverrides ?? {};
  const out: BoxAutoElement[] = [];
  const pushIf = (el: BoxAutoElement) => {
    if (!excluded.has(el.id)) out.push(el);
  };

  const floorRibH = Math.min(2.5, Math.max(0, innerH - 3));
  const ribW = 2.0;
  const topClear =
    model.lidClosure === "slide"
      ? getSlideGrooveMetrics(model).grooveH + getSlideGrooveMetrics(model).topRail + 0.6
      : 2.4;
  const vertH = Math.max(0, effectiveHeight - topClear - floorThickness);
  const wallCutouts = features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" }> => f.kind === "wall-cutout",
  );

  if (shape !== "rounded") {
    if (floorRibH >= 1.2) {
      const R = Math.min(width, depth) / 2 - wallThickness - 1;
      const len = Math.max(4, 2 * R * 0.94);
      pushIf({
        id: "rib_floor_x_0",
        kind: "rib",
        label: "Renfort fond (X)",
        faceLabel: "Fond",
        sizeText: `${Math.round(len)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy: depth / 2, z0: floorThickness, w: len, d: ribW, h: floorRibH },
      });
      pushIf({
        id: "rib_floor_y_0",
        kind: "rib",
        label: "Renfort fond (Y)",
        faceLabel: "Fond",
        sizeText: `${Math.round(len)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy: depth / 2, z0: floorThickness, w: ribW, d: len, h: floorRibH },
      });
    }
    return out;
  }

  // 1. Floor rib grid
  if (floorRibH >= 1.2) {
    const yFracs = innerD >= 45 ? [1 / 3, 2 / 3] : [0.5];
    yFracs.forEach((yf, i) => {
      const id = `rib_floor_x_${i}`;
      const rawCy = posOverrides[id] ?? wallThickness + innerD * yf;
      const cy = r1(clamp(rawCy, wallThickness + 3, depth - wallThickness - 3));
      pushIf({
        id,
        kind: "rib",
        label: `Renfort fond X${yFracs.length > 1 ? ` #${i + 1}` : ""}`,
        faceLabel: "Fond",
        sizeText: `${Math.round(innerW)}×${floorRibH.toFixed(1)} mm`,
        box: { cx: width / 2, cy, z0: floorThickness, w: innerW + 0.8, d: ribW, h: floorRibH },
      });
    });
    const xFracs = innerW >= 45 ? [1 / 3, 2 / 3] : [0.5];
    xFracs.forEach((xf, i) => {
      const id = `rib_floor_y_${i}`;
      const rawCx = posOverrides[id] ?? wallThickness + innerW * xf;
      const cx = r1(clamp(rawCx, wallThickness + 3, width - wallThickness - 3));
      pushIf({
        id,
        kind: "rib",
        label: `Renfort fond Y${xFracs.length > 1 ? ` #${i + 1}` : ""}`,
        faceLabel: "Fond",
        sizeText: `${Math.round(innerD)}×${floorRibH.toFixed(1)} mm`,
        box: { cx, cy: depth / 2, z0: floorThickness, w: ribW, d: innerD + 0.8, h: floorRibH },
      });
    });
  }

  const zones = model.pcbZones ?? [];
  const hitsPcb = (cx: number, cy: number, bw: number, bd: number, clear = 0.8): boolean =>
    zones.some(
      (z) =>
        cx - bw / 2 < z.x + z.width + clear &&
        cx + bw / 2 > z.x - clear &&
        cy - bd / 2 < z.y + z.depth + clear &&
        cy + bd / 2 > z.y - clear,
    );

  // Existing screw posts (screw mode or slide locking screw) that must never be overlapped
  const screwBosses: { x: number; y: number; r: number }[] = [];
  const screwSpec = getScrewSpec(model.screwSize);
  if (model.lidClosure === "screws") {
    for (const [sx, sy] of getLidScrewPositions(model)) {
      screwBosses.push({ x: sx, y: sy, r: screwSpec.bossRadius });
    }
  }
  if (model.lidClosure === "slide" && model.slideLockScrew && !excluded.has("lid_slide_lock")) {
    const [sx, sy] = getSlideLockScrewPos(model);
    screwBosses.push({ x: sx, y: sy, r: screwSpec.bossRadius });
  }
  const hitsBoss = (cx: number, cy: number, bw: number, bd: number, clear = 1.5): boolean =>
    screwBosses.some((b) => {
      const nearX = Math.max(cx - bw / 2, Math.min(b.x, cx + bw / 2));
      const nearY = Math.max(cy - bd / 2, Math.min(b.y, cy + bd / 2));
      return Math.hypot(b.x - nearX, b.y - nearY) < b.r + clear;
    });

  // 2. 4 vertical corner gussets
  if (vertH >= 4 && model.lidClosure !== "screws") {
    const gSize = 3.0;
    const corners: [string, string, number, number][] = [
      ["gusset_fl", "Avant-Gauche", wallThickness - 0.3 + gSize / 2, wallThickness - 0.3 + gSize / 2],
      ["gusset_fr", "Avant-Droite", width - wallThickness + 0.3 - gSize / 2, wallThickness - 0.3 + gSize / 2],
      ["gusset_bl", "Arrière-Gauche", wallThickness - 0.3 + gSize / 2, depth - wallThickness + 0.3 - gSize / 2],
      ["gusset_br", "Arrière-Droite", width - wallThickness + 0.3 - gSize / 2, depth - wallThickness + 0.3 - gSize / 2],
    ];
    for (const [id, cornerName, cx, cy] of corners) {
      const hitsPort =
        wallCutouts.some(
          (p) =>
            ((p.wall === "front" && cy < depth / 2) || (p.wall === "back" && cy > depth / 2)) &&
            Math.abs(cx - p.pos) < p.width / 2 + gSize / 2 + 1.5,
        ) ||
        wallCutouts.some(
          (p) =>
            ((p.wall === "left" && cx < width / 2) || (p.wall === "right" && cx > width / 2)) &&
            Math.abs(cy - p.pos) < p.width / 2 + gSize / 2 + 1.5,
        );
      if (!hitsPort && !hitsPcb(cx, cy, gSize, gSize) && !hitsBoss(cx, cy, gSize, gSize)) {
        pushIf({
          id,
          kind: "rib",
          label: "Renfort angle",
          faceLabel: cornerName,
          sizeText: `${gSize}×${Math.round(vertH)} mm`,
          box: { cx, cy, z0: floorThickness, w: gSize, d: gSize, h: vertH },
        });
      }
    }
  }

  // 3. Interior vertical ribs on unobstructed walls
  if (vertH >= 4) {
    const ribD = 2.0;
    const wallLabels: Record<WallSide, string> = { front: "Avant", back: "Arrière", left: "Gauche", right: "Droite" };
    const placeWallRibs = (wallSide: WallSide, spanLen: number) => {
      if (spanLen < 40) return;
      const maxRibs = spanLen >= 110 ? 3 : 2;
      const minSpacing = 18;
      const candidates: number[] = [];
      for (let pos = wallThickness + 5; pos <= spanLen - wallThickness - 5; pos += 2) {
        const isHoriz = wallSide === "front" || wallSide === "back";
        const cx = isHoriz
          ? pos
          : wallSide === "left"
            ? wallThickness - 0.3 + ribD / 2
            : width - wallThickness + 0.3 - ribD / 2;
        const cy = isHoriz
          ? wallSide === "front"
            ? wallThickness - 0.3 + ribD / 2
            : depth - wallThickness + 0.3 - ribD / 2
          : pos;
        const bw = isHoriz ? ribW : ribD;
        const bd = isHoriz ? ribD : ribW;
        const blockedPort = wallCutouts.some(
          (p) => p.wall === wallSide && Math.abs(pos - p.pos) < p.width / 2 + ribW / 2 + 3.5,
        );
        if (!blockedPort && !hitsPcb(cx, cy, bw, bd) && !hitsBoss(cx, cy, bw, bd)) {
          candidates.push(pos);
        }
      }
      if (candidates.length === 0) return;
      const center = spanLen / 2;
      candidates.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
      const chosen: number[] = [];
      for (const pos of candidates) {
        if (chosen.length >= maxRibs) break;
        if (chosen.every((c) => Math.abs(c - pos) >= minSpacing)) {
          chosen.push(pos);
        }
      }
      chosen.sort((a, b) => a - b);
      chosen.forEach((rawPos, idx) => {
        const id = `rib_${wallSide}_${idx}`;
        const pos = r1(clamp(posOverrides[id] ?? rawPos, wallThickness + 4, spanLen - wallThickness - 4));
        const box =
          wallSide === "front"
            ? { cx: pos, cy: wallThickness - 0.3 + ribD / 2, z0: floorThickness, w: ribW, d: ribD, h: vertH }
            : wallSide === "back"
              ? { cx: pos, cy: depth - wallThickness + 0.3 - ribD / 2, z0: floorThickness, w: ribW, d: ribD, h: vertH }
              : wallSide === "left"
                ? { cx: wallThickness - 0.3 + ribD / 2, cy: pos, z0: floorThickness, w: ribD, d: ribW, h: vertH }
                : {
                    cx: width - wallThickness + 0.3 - ribD / 2,
                    cy: pos,
                    z0: floorThickness,
                    w: ribD,
                    d: ribW,
                    h: vertH,
                  };
        pushIf({
          id,
          kind: "rib",
          label: `Renfort paroi${chosen.length > 1 ? ` #${idx + 1}` : ""}`,
          faceLabel: wallLabels[wallSide],
          sizeText: `${ribW}×${Math.round(vertH)} mm`,
          box,
        });
      });
    };
    placeWallRibs("front", width);
    placeWallRibs("back", width);
    placeWallRibs("left", depth);
    placeWallRibs("right", depth);
  }
  return out;
}

function getTextBounds2D(f: Extract<EnclosureFeature, { kind: "text" }>): {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
} {
  const { width, height } = measureStrokeText(f.text, f.fontSize);
  const strokeW = Math.max(0.6, f.fontSize * 0.14);
  const w = width + strokeW;
  const h = height + strokeW;
  const rad = ((f.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = w * cos + h * sin;
  const rotH = w * sin + h * cos;
  return {
    uMin: f.u - rotW / 2,
    uMax: f.u + rotW / 2,
    vMin: f.v - rotH / 2,
    vMax: f.v + rotH / 2,
  };
}

export function computeWallVentSlotXs(
  features: EnclosureFeature[],
  wallSide: WallSide,
  startX: number,
  count: number,
  pitch: number,
  slotW: number,
  centerZ: number,
  slotH: number,
): number[] {
  const wallPorts = features.filter((f) => f.kind === "wall-cutout" && f.wall === wallSide);
  const wallTexts = features
    .filter((f): f is Extract<EnclosureFeature, { kind: "text" }> => f.kind === "text" && f.face === wallSide)
    .map(getTextBounds2D);
  const textMargin = 2.0;
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const sx = startX + i * pitch;
    if (wallPorts.some((p) => p.kind === "wall-cutout" && Math.abs(sx - p.pos) < p.width / 2 + slotW / 2 + 2.5)) {
      continue;
    }
    if (
      wallTexts.some(
        (tb) =>
          sx + slotW / 2 + textMargin > tb.uMin &&
          sx - slotW / 2 - textMargin < tb.uMax &&
          centerZ + slotH / 2 + textMargin > tb.vMin &&
          centerZ - slotH / 2 - textMargin < tb.vMax,
      )
    ) {
      continue;
    }
    xs.push(sx);
  }
  return xs;
}

function computeLidVentSlotXs(
  model: EnclosureModel,
  cx: number,
  cy: number,
  availW: number,
  slotLen: number,
  mirrorY: boolean,
): { xs: number[]; slotW: number } {
  const slotW = 2.4;
  const pitch = 5.5;
  if (availW < slotW || slotLen < 6) return { xs: [], slotW };
  const count = Math.min(8, Math.floor((availW + pitch - slotW) / pitch));
  const startX = cx - ((count - 1) * pitch) / 2;
  const margin = 2.0;
  const lidCutouts = model.features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "lid-cutout" }> =>
      f.kind === "lid-cutout" && f.width > 0 && f.height > 0,
  );
  const lidTexts = model.features
    .filter((f): f is Extract<EnclosureFeature, { kind: "text" }> => f.kind === "text" && f.face === "lid")
    .map(getTextBounds2D);
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const sx = startX + i * pitch;
    const hitCutout = lidCutouts.some((c) => {
      const ly = mirrorY ? model.depth - c.y : c.y;
      return (
        Math.abs(sx - c.x) < c.width / 2 + slotW / 2 + margin && Math.abs(cy - ly) < c.height / 2 + slotLen / 2 + margin
      );
    });
    if (hitCutout) continue;
    const hitText = lidTexts.some((tb) => {
      const vMin = mirrorY ? model.depth - tb.vMax : tb.vMin;
      const vMax = mirrorY ? model.depth - tb.vMin : tb.vMax;
      return (
        sx + slotW / 2 + margin > tb.uMin &&
        sx - slotW / 2 - margin < tb.uMax &&
        cy + slotLen / 2 + margin > vMin &&
        cy - slotLen / 2 - margin < vMax
      );
    });
    if (hitText) continue;
    xs.push(sx);
  }
  return { xs, slotW };
}

function getLidVentCenter(
  model: EnclosureModel,
  defCx: number,
  defCy: number,
  availW: number,
  slotLen: number,
): [number, number] {
  const ov = model.elementPositionOverrides;
  if (!ov) return [defCx, defCy];
  const slotW = 2.4;
  const pitch = 5.5;
  const count = Math.min(8, Math.floor((availW + pitch - slotW) / pitch));
  const halfW = ((Math.max(1, count) - 1) * pitch + slotW) / 2;
  const halfD = slotLen / 2;
  const minX = model.wallThickness + 4 + halfW;
  const maxX = Math.max(minX, model.width - model.wallThickness - 4 - halfW);
  const minY = model.wallThickness + 4 + halfD;
  const maxY = Math.max(minY, model.depth - model.wallThickness - 4 - halfD);
  const cx = ov["vent_lid_x"] !== undefined ? r1(clamp(ov["vent_lid_x"], minX, maxX)) : defCx;
  const cy = ov["vent_lid_y"] !== undefined ? r1(clamp(ov["vent_lid_y"], minY, maxY)) : defCy;
  return [cx, cy];
}

/**
 * Computes each ventilation grille per face (Front, Back, Lid),
 * excluding user-deleted IDs.
 */
export function computeVentElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !model.ventilation || model.ventilation === "none") return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const { width, depth, height, wallThickness, floorThickness, features } = model;
  const effectiveHeight = model.lidClosure === "clamshell" ? getClamshellSplitZ(model) : height;
  const out: BoxAutoElement[] = [];

  if (model.lidClosure !== "clamshell" && (model.ventilation === "sides" || model.ventilation === "both")) {
    const slotW = 2.0;
    const pitch = 4.8;
    const availW = width - 22;
    const topMargin = model.lidClosure === "slide" ? getSlideGrooveMetrics(model).grooveH + 2.8 : 3.5;
    const slotH = Math.min(8, effectiveHeight - floorThickness - topMargin - 4);
    if (availW >= slotW && slotH >= 4) {
      const count = Math.min(10, Math.floor((availW + pitch - slotW) / pitch));
      const startX = width / 2 - ((count - 1) * pitch) / 2;
      const centerZ = effectiveHeight - topMargin - slotH / 2;
      for (const [id, wallSide, faceLabel, cy] of [
        ["vent_front", "front", "Avant", wallThickness / 2],
        ["vent_back", "back", "Arrière", depth - wallThickness / 2],
      ] as [string, WallSide, string, number][]) {
        if (excluded.has(id)) continue;
        const xs = computeWallVentSlotXs(features, wallSide, startX, count, pitch, slotW, centerZ, slotH);
        if (xs.length > 0) {
          const spanW = xs[xs.length - 1] - xs[0] + slotW;
          const cx = (xs[0] + xs[xs.length - 1]) / 2;
          out.push({
            id,
            kind: "vent",
            label: "Aération paroi",
            faceLabel,
            sizeText: `${xs.length} fentes`,
            box: { cx, cy, z0: centerZ - slotH / 2, w: spanW, d: wallThickness + 0.8, h: slotH },
          });
        }
      }
    }
  }

  if (hasLid(model) && (model.ventilation === "lid" || model.ventilation === "both") && !excluded.has("vent_lid")) {
    const availW = width - 26;
    const slotLen = Math.min(34, depth - 24);
    const [vcx, vcy] = getLidVentCenter(model, width / 2, depth / 2, availW, slotLen);
    const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, false);
    if (xs.length > 0) {
      const spanW = xs[xs.length - 1] - xs[0] + slotW;
      const cx = (xs[0] + xs[xs.length - 1]) / 2;
      out.push({
        id: "vent_lid",
        kind: "vent",
        label: "Aération couvercle",
        faceLabel: "Couvercle",
        sizeText: `${xs.length} fentes`,
        box: { cx, cy: vcy, z0: height, w: spanW, d: slotLen, h: model.lidThickness ?? 2.4 },
        onLid: true,
      });
    }
  }
  return out;
}

/**
 * Computes each auto-generated element on the lid
 * (lid ventilation, individual lid screws, sliding lock screw).
 */
export function computeLidElements(model: EnclosureModel): BoxAutoElement[] {
  if (!model.hollow || !hasLid(model)) return [];
  const excluded = new Set(model.excludedElementIds ?? []);
  const overrides = model.elementPositionOverrides;
  const lidT = Math.max(1.2, model.lidThickness ?? 2.4);
  const out: BoxAutoElement[] = [];

  // 1. Lid ventilation
  for (const v of computeVentElements(model)) {
    if (v.onLid) out.push(v);
  }

  // 2. Lid mounting screws (Screwed mode)
  if (model.lidClosure === "screws") {
    const spec = getScrewSpec(model.screwSize);
    const sizeLabel = model.screwSize ?? "M3";
    const base = getBaseLidScrewPositions(model);
    const minMargin = model.wallThickness + spec.bossRadius - 0.5;
    const d = spec.counterboreRadius * 2;
    for (let i = 0; i < base.length; i++) {
      const id = `lid_screw_${i}`;
      if (excluded.has(id)) continue;
      let [sx, sy] = base[i];
      if (overrides) {
        if (overrides[`${id}_x`] !== undefined) {
          sx = r1(clamp(overrides[`${id}_x`], minMargin, Math.max(minMargin, model.width - minMargin)));
        }
        if (overrides[`${id}_y`] !== undefined) {
          sy = r1(clamp(overrides[`${id}_y`], minMargin, Math.max(minMargin, model.depth - minMargin)));
        }
      }
      out.push({
        id,
        kind: "screw",
        label: `Vis couvercle #${i + 1}`,
        faceLabel: "Couvercle",
        sizeText: `${sizeLabel} (${sx}×${sy})`,
        box: { cx: sx, cy: sy, z0: model.height, w: d, d, h: lidT },
        onLid: true,
      });
    }
  }

  // 3. Locking screw (Sliding mode)
  if (model.lidClosure === "slide" && model.slideLockScrew && !excluded.has("lid_slide_lock")) {
    const spec = getScrewSpec(model.screwSize);
    const sizeLabel = model.screwSize ?? "M3";
    const [sx, sy] = getSlideLockScrewPos(model);
    const d = spec.counterboreRadius * 2;
    out.push({
      id: "lid_slide_lock",
      kind: "screw",
      label: "Vis de blocage",
      faceLabel: "Couvercle",
      sizeText: `${sizeLabel} (${sx}×${sy})`,
      box: { cx: sx, cy: sy, z0: model.height, w: d, d, h: lidT },
      onLid: true,
    });
  }

  return out;
}

export function makeLidVentCutters(
  model: EnclosureModel,
  cx: number,
  cy: number,
  availW: number,
  slotLen: number,
  thickness: number,
  mirrorY: boolean,
): Manifold[] {
  const [vcx, rawVcy] = getLidVentCenter(model, cx, cy, availW, slotLen);
  const vcy = mirrorY ? model.depth - rawVcy : rawVcy;
  const { xs, slotW } = computeLidVentSlotXs(model, vcx, vcy, availW, slotLen, mirrorY);
  const out: Manifold[] = [];
  for (const sx of xs) {
    const cs = makeProfile2D(slotW, slotLen, 1.1);
    const shifted = cs.translate([sx, vcy]);
    cs.delete();
    out.push(extrude2D(shifted, thickness + 2, -1));
  }
  return out;
}

/**
 * Computes (kx, ky) positions for keyhole wall mounts in the floor,
 * automatically avoiding all PCB standoffs, screw posts, floor holes, and cradles.
 */
export function computeKeyholePositions(model: EnclosureModel): [number, number][] {
  if (!model.keyholeMounts || model.width < 24 || model.depth < 24) return [];
  const { width, depth, wallThickness, features } = model;
  const minX = wallThickness + 6;
  const maxX = width - wallThickness - 6;
  const minY = wallThickness + 9.5;
  const maxY = depth - wallThickness - 6;
  if (maxX < minX || maxY < minY) return [];

  const margin = 1.6;
  const circles: { x: number; y: number; r: number }[] = [];
  const rects: { x0: number; x1: number; y0: number; y1: number }[] = [];

  for (const f of features) {
    if (f.kind === "standoff" && f.outerDiameter > 0) {
      circles.push({ x: f.x, y: f.y, r: f.outerDiameter / 2 + margin });
    } else if (f.kind === "hole" && f.diameter > 0) {
      circles.push({ x: f.x, y: f.y, r: f.diameter / 2 + margin });
    } else if (f.kind === "cutout" && f.width > 0 && f.height > 0) {
      rects.push({
        x0: f.x - f.width / 2 - margin,
        x1: f.x + f.width / 2 + margin,
        y0: f.y - f.height / 2 - margin,
        y1: f.y + f.height / 2 + margin,
      });
    }
  }
  if (model.lidClosure === "screws") {
    const spec = getScrewSpec(model.screwSize);
    for (const [sx, sy] of getLidScrewPositions(model)) {
      circles.push({ x: sx, y: sy, r: spec.bossRadius + margin });
    }
  }
  if (
    model.lidClosure === "slide" &&
    model.slideLockScrew &&
    !(model.excludedElementIds ?? []).includes("lid_slide_lock")
  ) {
    const spec = getScrewSpec(model.screwSize);
    const [sx, sy] = getSlideLockScrewPos(model);
    circles.push({ x: sx, y: sy, r: spec.bossRadius + margin });
  }
  if (model.dinRailClip) {
    circles.push({ x: width / 2, y: depth / 2 - 10, r: 3.2 + margin });
    circles.push({ x: width / 2, y: depth / 2 + 10, r: 3.2 + margin });
  }
  for (const c of model.pcbCradles ?? []) {
    const pad = 2.5 + margin;
    for (const [cx, cy] of [
      [c.x, c.y],
      [c.x + c.width, c.y],
      [c.x, c.y + c.depth],
      [c.x + c.width, c.y + c.depth],
    ]) {
      rects.push({ x0: cx - pad, x1: cx + pad, y0: cy - pad, y1: cy + pad });
    }
  }
  for (const el of computeReinforcementElements(model)) {
    const { cx, cy, w, d } = el.box;
    rects.push({
      x0: cx - w / 2 - margin,
      x1: cx + w / 2 + margin,
      y0: cy - d / 2 - margin,
      y1: cy + d / 2 + margin,
    });
  }

  const isInsideShape = (kx: number, ky: number): boolean => {
    if (kx < minX - 1e-4 || kx > maxX + 1e-4 || ky < minY - 1e-4 || ky > maxY + 1e-4) return false;
    if (model.profileShape === "cylinder") {
      const R = Math.min(width, depth) / 2 - wallThickness - 1.5;
      const dHead = Math.hypot(kx - width / 2, ky - 4 - depth / 2) + 3.8;
      const dTop = Math.hypot(kx - width / 2, ky + 4.1 - depth / 2) + 2.1;
      return dHead <= R && dTop <= R;
    }
    return true;
  };

  const hitsObstacle = (kx: number, ky: number, placed: [number, number][]): boolean => {
    if (!isInsideShape(kx, ky)) return true;
    for (const [px, py] of placed) {
      if (Math.hypot(kx - px, ky - py) < 12) return true;
    }
    // Keyhole footprint: Ø7.6 head at (kx, ky - 4) + 4.2×8.2 slot at (kx, ky)
    for (const c of circles) {
      if (Math.hypot(kx - c.x, ky - 4 - c.y) < 3.8 + c.r) return true;
      const nearX = clamp(c.x, kx - 2.1, kx + 2.1);
      const nearY = clamp(c.y, ky - 4.1, ky + 4.1);
      if (Math.hypot(c.x - nearX, c.y - nearY) < c.r) return true;
    }
    const khX0 = kx - 3.8;
    const khX1 = kx + 3.8;
    const khY0 = ky - 7.8;
    const khY1 = ky + 4.1;
    for (const rc of rects) {
      if (khX0 < rc.x1 && khX1 > rc.x0 && khY0 < rc.y1 && khY1 > rc.y0) return true;
    }
    return false;
  };

  const wantTwo = maxX - minX >= 18;
  const ky0 = clamp(depth * 0.6, minY, maxY);
  const targets: { tx: number; ty: number; xMin: number; xMax: number }[] = wantTwo
    ? [
        { tx: Math.max(minX, width * 0.25), ty: ky0, xMin: minX, xMax: width / 2 - 4 },
        { tx: Math.min(maxX, width * 0.75), ty: ky0, xMin: width / 2 + 4, xMax: maxX },
      ]
    : [{ tx: width / 2, ty: ky0, xMin: minX, xMax: maxX }];

  const placed: [number, number][] = [];
  for (const t of targets) {
    if (!hitsObstacle(t.tx, t.ty, placed)) {
      placed.push([r1(t.tx), r1(t.ty)]);
      continue;
    }
    let best: [number, number] | null = null;
    let bestDist = Infinity;
    for (let x = t.xMin; x <= t.xMax + 0.01; x += 2) {
      for (let y = minY; y <= maxY + 0.01; y += 2) {
        if (hitsObstacle(x, y, placed)) continue;
        const d = Math.hypot(x - t.tx, y - t.ty);
        if (d < bestDist) {
          bestDist = d;
          best = [r1(x), r1(y)];
        }
      }
    }
    if (best) placed.push(best);
  }
  return placed;
}
