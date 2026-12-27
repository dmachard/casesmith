import type * as THREE from "three";
import {
  computeDividerElements,
  computeLidElements,
  computeMountAutoElements,
  computeReinforcementElements,
  computeVentElements,
  getWallElementMoveBounds,
  isFootElementId,
} from "../../cad/enclosure/enclosureElements";
import { hasLid } from "../../cad/enclosure/enclosureMetrics";
import type { BoxAutoElement } from "../../cad/enclosure/enclosureTypes";
import { state } from "../state";
import { addBoxHighlight, createForbiddenFrameMesh, getLidTopWorldZ } from "./placementOverlays";

/** Expands a grouped mount element (`__tabs__` / `__feet__`) to the bounding box of its sibling pair/set. */
export function expandGroupedMountElement(el: BoxAutoElement): BoxAutoElement {
  if (el.id !== "__tabs__" && el.id !== "__feet__") return el;
  const isFrontBack = (state.model.mountingTabPlacement ?? "sides") === "frontBack";
  const groupEls = computeMountAutoElements(state.model).filter((m) =>
    el.id === "__tabs__"
      ? m.id === "__tabs__" && (isFrontBack ? Math.abs(m.box.cy - el.box.cy) < 1 : Math.abs(m.box.cx - el.box.cx) < 1)
      : m.id === "__feet__",
  );
  if (groupEls.length <= 1) return el;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const ge of groupEls) {
    minX = Math.min(minX, ge.box.cx - ge.box.w / 2);
    maxX = Math.max(maxX, ge.box.cx + ge.box.w / 2);
    minY = Math.min(minY, ge.box.cy - ge.box.d / 2);
    maxY = Math.max(maxY, ge.box.cy + ge.box.d / 2);
  }
  return {
    ...el,
    box: {
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      z0: el.box.z0,
      w: maxX - minX,
      d: maxY - minY,
      h: el.box.h,
    },
  };
}

/** Finds all auto-generated enclosure elements matching `id`. */
export function findMatchingAutoElements(id: string): BoxAutoElement[] {
  return [
    ...computeReinforcementElements(state.model),
    ...computeDividerElements(state.model),
    ...computeVentElements(state.model),
    ...computeMountAutoElements(state.model),
    ...computeLidElements(state.model),
  ].filter((e) => e.id === id);
}

/** Appends highlight boxes for a list of auto elements into `group`, honoring lid visibility and exploded offset. */
export function renderAutoHighlightBoxes(
  group: THREE.Group,
  list: BoxAutoElement[],
  lidOffset: { x: number; y: number },
  style: { fill: number; wire: number; opacity: number },
): void {
  const lidOpen = state.showLid && hasLid(state.model);
  for (const el of list) {
    if (el.onLid && !lidOpen) continue;
    const { cx, cy, z0, w, d, h } = el.box;
    addBoxHighlight(
      group,
      { w, d, h },
      {
        x: el.onLid ? cx + lidOffset.x : cx,
        y: el.onLid ? cy + lidOffset.y : cy,
        z: el.onLid ? getLidTopWorldZ() - h / 2 : z0 + h / 2,
      },
      style,
    );
  }
}

function renderForbiddenRibFrame(
  group: THREE.Group,
  movingRib: Extract<typeof state.tool, { mode: "movingRib" }>,
): void {
  const { cx, cy, h } = movingRib.el.box;
  if (movingRib.el.onLid) return;
  if (movingRib.axis === "xz" || movingRib.axis === "yz") {
    const isXz = movingRib.axis === "xz";
    const { span, wallH, slotSpan, minCenterH, maxCenterH, minCenterZ, maxCenterZ } = getWallElementMoveBounds(
      state.model,
      movingRib.el,
      movingRib.axis,
    );
    const frame = createForbiddenFrameMesh(
      span,
      wallH,
      Math.max(0, minCenterH - slotSpan / 2),
      Math.min(span, maxCenterH + slotSpan / 2),
      Math.max(0, minCenterZ - h / 2),
      Math.min(wallH, maxCenterZ + h / 2),
    );
    if (isXz) {
      const isBack = cy > state.model.depth / 2;
      frame.rotation.x = Math.PI / 2;
      frame.position.set(0, isBack ? state.model.depth + 0.08 : -0.08, 0);
    } else {
      const isRight = cx > state.model.width / 2;
      frame.rotation.order = "ZYX";
      frame.rotation.x = Math.PI / 2;
      frame.rotation.z = Math.PI / 2;
      frame.position.set(isRight ? state.model.width + 0.08 : -0.08, 0, 0);
    }
    group.add(frame);
    return;
  }
  if (movingRib.axis === "xy" && isFootElementId(movingRib.id)) {
    const margin = state.model.wallThickness + 1;
    const frame = createForbiddenFrameMesh(
      state.model.width,
      state.model.depth,
      margin,
      state.model.width - margin,
      margin,
      state.model.depth - margin,
    );
    frame.position.set(0, 0, -0.08);
    group.add(frame);
  }
}

/** Renders the green highlight and forbidden-zone boundary frame for an active `movingRib` tool session. */
export function renderMovingRibHighlight(
  group: THREE.Group,
  movingRib: Extract<typeof state.tool, { mode: "movingRib" }>,
  lidOffset: { x: number; y: number },
): void {
  const { cx, cy, z0, w, d, h } = movingRib.el.box;
  renderForbiddenRibFrame(group, movingRib);
  const basePx = movingRib.axis === "y" ? cx : movingRib.curX;
  const basePy = movingRib.axis === "x" ? cy : movingRib.curY;
  const z = movingRib.el.onLid
    ? getLidTopWorldZ() - h / 2
    : movingRib.axis === "xz" || movingRib.axis === "yz"
      ? movingRib.curZ
      : z0 + h / 2;
  addBoxHighlight(
    group,
    { w, d, h },
    {
      x: movingRib.el.onLid ? basePx + lidOffset.x : basePx,
      y: movingRib.el.onLid ? basePy + lidOffset.y : basePy,
      z,
    },
    { fill: 0x22c55e, wire: 0x4ade80, opacity: 0.36 },
  );
}
