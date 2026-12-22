import { type BoxAutoElement, type EnclosureModel, type WallSide } from "../enclosureTypes";
import { getConsoleSlopeMetrics, getFeetMetrics, getHandleMetrics, r1 } from "../enclosureMetrics";
import { getHingeMetrics, getHingePositions } from "../hingeMetrics";
import { computeKeyholePositions, getWallEffectiveHeight } from "./keyholesAndWarnings";

export interface RadialMountingTab {
  angleDeg: number;
  tx: number;
  ty: number;
  hx: number;
  hy: number;
  tabLen: number;
}

export interface MountingTabEntry {
  id: string;
  side: -1 | 1;
  pos: number;
  perpC: number;
  holePerp: number;
  radial?: RadialMountingTab;
}

export interface MountingTabMetrics {
  isFrontBack: boolean;
  count: 2 | 4;
  tabW: number;
  tabD: number;
  tabH: number;
  alongSpan: number;
  acrossSpan: number;
  minCenter: number;
  maxCenter: number;
  minSingleCenter: number;
  maxSingleCenter: number;
  alongCenters: number[];
  tabs: MountingTabEntry[];
}

/**
 * Single source of truth for wall mounting tab geometry and position.
 * Honors `elementPositionOverrides["__tabs__"]` when linked, or per-tab
 * `"__tab_<i>__"` overrides (plus `excludedElementIds`) when unlinked.
 */
function buildCylinderMountingTabs(
  model: EnclosureModel,
  tabW: number,
  isFrontBack: boolean,
  count: 2 | 4,
  unlinked: boolean,
  excluded: Set<string>,
): MountingTabEntry[] {
  const R = Math.min(model.width, model.depth) / 2;
  const cx = model.width / 2;
  const cy = model.depth / 2;
  // 4 mm inward embed keeps both outer corners anchored into the curved shell even at small radii.
  const tabLen = tabW + 4;
  const perpR = R + tabW / 2 - 2;
  const holeR = R + tabW / 2;
  const angles: { side: -1 | 1; angleDeg: number }[] =
    count === 4
      ? isFrontBack
        ? [
            { side: -1, angleDeg: -120 },
            { side: -1, angleDeg: -60 },
            { side: 1, angleDeg: 60 },
            { side: 1, angleDeg: 120 },
          ]
        : [
            { side: -1, angleDeg: 150 },
            { side: -1, angleDeg: 210 },
            { side: 1, angleDeg: -30 },
            { side: 1, angleDeg: 30 },
          ]
      : isFrontBack
        ? [
            { side: -1, angleDeg: -90 },
            { side: 1, angleDeg: 90 },
          ]
        : [
            { side: -1, angleDeg: 180 },
            { side: 1, angleDeg: 0 },
          ];
  const tabs: MountingTabEntry[] = [];
  for (let i = 0; i < angles.length; i++) {
    const id = unlinked ? `__tab_${i}__` : "__tabs__";
    if (unlinked && excluded.has(id)) continue;
    const { side, angleDeg } = angles[i];
    const rad = (angleDeg * Math.PI) / 180;
    const tx = cx + perpR * Math.cos(rad);
    const ty = cy + perpR * Math.sin(rad);
    const hx = cx + holeR * Math.cos(rad);
    const hy = cy + holeR * Math.sin(rad);
    tabs.push({
      id,
      side,
      pos: isFrontBack ? tx : ty,
      perpC: perpR,
      holePerp: holeR,
      radial: { angleDeg, tx, ty, hx, hy, tabLen },
    });
  }
  return tabs;
}

export function getMountingTabMetrics(model: EnclosureModel): MountingTabMetrics {
  const isFrontBack = (model.mountingTabPlacement ?? "sides") === "frontBack";
  const count: 2 | 4 = model.mountingTabCount === 4 ? 4 : 2;
  const alongSpan = isFrontBack ? model.width : model.depth;
  const acrossSpan = isFrontBack ? model.depth : model.width;
  const tabW = 12;
  const tabD = Math.min(16, alongSpan);
  const tabH = 3;
  const mid = alongSpan / 2;
  const cornerInset = (model.cornerRadius ?? 0) * 0.5;
  let off = 0;
  if (count === 4 && alongSpan >= tabD * 2 + 6) {
    const candidate = Math.min(mid - tabD / 2 - cornerInset, alongSpan * 0.28);
    if (candidate >= tabD * 0.6) off = candidate;
  }
  const minSingleCenter = Math.min(mid, tabD / 2 + cornerInset);
  const maxSingleCenter = Math.max(minSingleCenter, alongSpan - minSingleCenter);
  const minCenter = Math.min(mid, tabD / 2 + cornerInset + off);
  const maxCenter = Math.max(minCenter, alongSpan - minCenter);
  const ov = model.elementPositionOverrides?.["__tabs__"];
  const center = typeof ov === "number" && Number.isFinite(ov) ? Math.max(minCenter, Math.min(maxCenter, ov)) : mid;
  const alongCenters = off > 0 ? [center - off, center + off] : [center];
  const unlinked = model.mountingTabLinked === false;
  const excluded = new Set(model.excludedElementIds ?? []);
  const tabs: MountingTabEntry[] =
    model.profileShape === "cylinder"
      ? buildCylinderMountingTabs(model, tabW, isFrontBack, count, unlinked, excluded)
      : (() => {
          const out: MountingTabEntry[] = [];
          let idx = 0;
          for (const side of [-1, 1] as const) {
            const perpC = side < 0 ? -tabW / 2 + 1 : acrossSpan + tabW / 2 - 1;
            const holePerp = side < 0 ? -tabW / 2 : acrossSpan + tabW / 2;
            for (const ac of alongCenters) {
              const id = unlinked ? `__tab_${idx}__` : "__tabs__";
              idx++;
              if (unlinked && excluded.has(id)) continue;
              const tabOv = unlinked ? model.elementPositionOverrides?.[id] : undefined;
              const pos =
                typeof tabOv === "number" && Number.isFinite(tabOv)
                  ? Math.max(minSingleCenter, Math.min(maxSingleCenter, tabOv))
                  : ac;
              out.push({ id, side, pos, perpC, holePerp });
            }
          }
          return out;
        })();
  return {
    isFrontBack,
    count,
    tabW,
    tabD,
    tabH,
    alongSpan,
    acrossSpan,
    minCenter,
    maxCenter,
    minSingleCenter,
    maxSingleCenter,
    alongCenters,
    tabs,
  };
}

/** Returns 3D-printability warning keys for combinations that require supports or risk fragile/detached parts. */
export function computeMountAutoElements(model: EnclosureModel): BoxAutoElement[] {
  const out: BoxAutoElement[] = [];
  if (model.mountingTabs) {
    const { isFrontBack, count, tabW, tabD, tabH, tabs } = getMountingTabMetrics(model);
    const screw = model.mountingTabScrewSize ?? "M4";
    for (const tab of tabs) {
      const box = tab.radial
        ? (() => {
            const rad = (tab.radial.angleDeg * Math.PI) / 180;
            const ac = Math.abs(Math.cos(rad));
            const as = Math.abs(Math.sin(rad));
            return {
              cx: tab.radial.tx,
              cy: tab.radial.ty,
              z0: 0,
              w: ac * tab.radial.tabLen + as * tabD,
              d: as * tab.radial.tabLen + ac * tabD,
              h: tabH,
            };
          })()
        : isFrontBack
          ? { cx: tab.pos, cy: tab.perpC, z0: 0, w: tabD, d: tabW + 2, h: tabH }
          : { cx: tab.perpC, cy: tab.pos, z0: 0, w: tabW + 2, d: tabD, h: tabH };
      out.push({
        id: tab.id,
        kind: "mount",
        label: "Wall mounting tabs",
        faceLabel: screw,
        sizeText: `${model.mountingTabLinked === false ? 1 : count}× ${screw}`,
        box,
      });
    }
  }
  if (model.dinRailClip) {
    out.push({
      id: "__din__",
      kind: "mount",
      label: "DIN rail clip",
      faceLabel: "Floor",
      sizeText: `DIN ${model.dinRailSize ?? 35} mm`,
      box: {
        cx: model.width / 2,
        cy: model.depth / 2,
        z0: 0,
        w: Math.max(20, model.dinClipWidth ?? 20),
        d: model.dinRailSize === 15 ? 24 : 38,
        h: model.floorThickness,
      },
    });
  }
  if (model.keyholeMounts) {
    for (const [kx, ky] of computeKeyholePositions(model)) {
      out.push({
        id: "__keyhole__",
        kind: "mount",
        label: "Keyhole mounts",
        faceLabel: "Floor",
        sizeText: "M3/M4",
        box: { cx: kx, cy: ky - 3, z0: 0, w: 8, d: 14, h: model.floorThickness },
      });
    }
  }
  const shape = model.profileShape ?? "rounded";
  const slope = getConsoleSlopeMetrics(model);
  const isSloped = slope.angleDeg > 0.1;
  const effectiveHeight = isSloped ? slope.backH : model.height;

  if (model.hollow && model.feet) {
    const { footH, footR, footRadii, positions, footIds } = getFeetMetrics(model);
    for (let i = 0; i < positions.length; i++) {
      const [fx, fy] = positions[i];
      const r = footRadii[i] ?? footR;
      out.push({
        id: footIds[i] ?? "__feet__",
        kind: "mount",
        label: "Snap-in feet",
        faceLabel: "Floor",
        sizeText: `Ø${r1(r * 2)}×${r1(footH)}`,
        box: { cx: fx, cy: fy, z0: -footH, w: r * 2, d: r * 2, h: footH },
      });
    }
  }

  if (model.hollow && model.handles && !isSloped && shape !== "cylinder") {
    const { valid, handleW, handleH, handlePos } = getHandleMetrics(model, effectiveHeight);
    if (valid) {
      if (model.handleStyle === "frontNotch") {
        const isBack = model.handlePlacement === "back";
        out.push({
          id: "__handles__",
          kind: "mount",
          label: isBack ? "Back notch pull" : "Front notch pull",
          faceLabel: isBack ? "Back" : "Front",
          sizeText: `${r1(handleW)}×${r1(handleH)}`,
          box: {
            cx: handlePos,
            cy: isBack ? model.depth - model.wallThickness / 2 : model.wallThickness / 2,
            z0: effectiveHeight - handleH,
            w: handleW,
            d: model.wallThickness + 1,
            h: handleH,
          },
        });
      } else if (model.handlePlacement === "frontBack") {
        const excluded = new Set(model.excludedElementIds ?? []);
        const fbFaces: { wall: "front" | "back"; faceLabel: string; cy: number }[] = [
          { wall: "front", faceLabel: "Front", cy: model.wallThickness / 2 },
          { wall: "back", faceLabel: "Back", cy: model.depth - model.wallThickness / 2 },
        ];
        for (const face of fbFaces) {
          const elId = model.handleLinked === false ? `__handle_${face.wall}__` : "__handles__";
          if (model.handleLinked === false && excluded.has(elId)) continue;
          const wm = getHandleMetrics(model, effectiveHeight, face.wall);
          out.push({
            id: elId,
            kind: "mount",
            label: "Side handles",
            faceLabel: face.faceLabel,
            sizeText: `${r1(wm.handleW)}×${r1(wm.handleH)}`,
            box: {
              cx: wm.handlePos,
              cy: face.cy,
              z0: wm.handleZ - (wm.handleH + 3) / 2,
              w: wm.handleW + 3,
              d: model.wallThickness + 1,
              h: wm.handleH + 3,
            },
          });
        }
      } else {
        const excluded = new Set(model.excludedElementIds ?? []);
        const sideFaces: { wall: "left" | "right"; faceLabel: string; cx: number }[] = [
          { wall: "left", faceLabel: "Left", cx: model.wallThickness / 2 },
          { wall: "right", faceLabel: "Right", cx: model.width - model.wallThickness / 2 },
        ];
        for (const side of sideFaces) {
          const elId = model.handleLinked === false ? `__handle_${side.wall}__` : "__handles__";
          if (model.handleLinked === false && excluded.has(elId)) continue;
          const wm = getHandleMetrics(model, effectiveHeight, side.wall);
          out.push({
            id: elId,
            kind: "mount",
            label: "Side handles",
            faceLabel: side.faceLabel,
            sizeText: `${r1(wm.handleW)}×${r1(wm.handleH)}`,
            box: {
              cx: side.cx,
              cy: wm.handlePos,
              z0: wm.handleZ - (wm.handleH + 3) / 2,
              w: model.wallThickness + 1,
              d: wm.handleW + 3,
              h: wm.handleH + 3,
            },
          });
        }
      }
    }
  }

  if (model.hollow && model.lidClosure === "hinge" && !isSloped && model.width >= 24) {
    const { hingeStyle, barrelR, yOffset, pivotZ, armGap, armThick, pinKnuckleW, clipArmW } = getHingeMetrics(model);
    const outerPad = hingeStyle === "pin" ? pinKnuckleW : hingeStyle === "clip" ? clipArmW : armThick;
    const hinges = getHingePositions(model);
    const bridgeH = barrelR * 2;
    for (const hPos of hinges) {
      const totalSpan = hPos.barrelSpan + 2 * (armGap + outerPad);
      out.push({
        id: "__hinges__",
        kind: "mount",
        label: "Hinge",
        faceLabel: "Back",
        sizeText: `${r1(totalSpan)} mm`,
        box: {
          cx: hPos.cx,
          cy: model.depth + yOffset,
          z0: effectiveHeight + pivotZ - barrelR,
          w: totalSpan,
          d: barrelR * 2,
          h: bridgeH,
        },
      });
    }
  }

  if (model.hollow && !isSloped && model.lidClosure === "snap" && model.snapLatches && shape !== "cylinder") {
    const latchLen = Math.min(20, Math.max(10, model.depth * 0.22));
    const latchSides: { faceLabel: string; cx: number }[] = [
      { faceLabel: "Left", cx: 0.35 },
      { faceLabel: "Right", cx: model.width - 0.35 },
    ];
    for (const side of latchSides) {
      out.push({
        id: "__latches__",
        kind: "mount",
        label: "Snap latches",
        faceLabel: side.faceLabel,
        sizeText: `${r1(latchLen)} mm`,
        box: {
          cx: side.cx,
          cy: model.depth / 2,
          z0: effectiveHeight - 2,
          w: 1.6,
          d: latchLen,
          h: 2,
        },
      });
    }
  }
  return out;
}

export interface WallElementMoveBounds {
  wallSide: WallSide;
  span: number;
  wallH: number;
  slotSpan: number;
  boxH: number;
  topMargin: number;
  botMargin: number;
  sideMargin: number;
  minCenterH: number;
  maxCenterH: number;
  minCenterZ: number;
  maxCenterZ: number;
}

/**
 * Single source of truth for allowed wall drag bounds (`xz`/`yz` axes).
 * Shared by both pointer drag clamping (`viewportDrag.ts`) and the red
 * forbidden-margin overlay (`placementTool.ts`) so visual limits match CSG exactly.
 */
/** Shared element-ID predicates used by CAD bounds, UI panels, drag clamping, and badges. */
export const isHandleElementId = (id: string): boolean => id === "__handles__" || id.startsWith("__handle_");
export const isTabElementId = (id: string): boolean => id === "__tabs__" || id.startsWith("__tab_");
export const isFootElementId = (id: string): boolean => id === "__feet__" || id.startsWith("__foot_");

export function getWallElementMoveBounds(
  model: EnclosureModel,
  el: BoxAutoElement,
  axis: "xz" | "yz",
): WallElementMoveBounds {
  const isXz = axis === "xz";
  const wall = model.wallThickness;
  const isHandle = isHandleElementId(el.id);
  const wallSide = (
    el.id === "__handles__"
      ? isXz
        ? "front"
        : "left"
      : el.id.startsWith("__handle_")
        ? el.id.slice("__handle_".length, -2)
        : el.id.slice("vent_".length)
  ) as WallSide;
  const wallH = getWallEffectiveHeight(model, wallSide);
  const span = isXz ? model.width : model.depth;
  const slotSpan = isXz ? el.box.w : el.box.d;
  const boxH = el.box.h;
  const sideMargin = isHandle ? wall + 6 : wall + 4;
  const topMargin = isHandle
    ? model.lidClosure === "slide" && !model.slideOuter
      ? 8.5
      : model.lidClosure === "slide" && model.slideOuter
        ? 5.5
        : 4.5
    : 2;
  const botMargin = model.floorThickness + 2;
  const minCenterH = isHandle ? sideMargin + Math.max(0, slotSpan - 3) / 2 : sideMargin;
  const maxCenterH = Math.max(minCenterH, span - minCenterH);
  const minCenterZ = botMargin + boxH / 2;
  const maxCenterZ = Math.max(minCenterZ, wallH - boxH / 2 - topMargin);
  return {
    wallSide,
    span,
    wallH,
    slotSpan,
    boxH,
    topMargin,
    botMargin,
    sideMargin,
    minCenterH,
    maxCenterH,
    minCenterZ,
    maxCenterZ,
  };
}
