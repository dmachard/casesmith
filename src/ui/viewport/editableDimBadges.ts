import * as THREE from "three";
import type { EnclosureFeature } from "../../cad/enclosure/enclosureTypes";
import { isEdgeEditBlocked, type EdgeKey, type SizeKey } from "../../cad/enclosure/measure";
import { pane3d } from "../dom";
import { t } from "../i18n";
import { state } from "../state";
import { deoverlapBadges } from "./badgeLayout";
import type { FeatureBox3D } from "./placementOverlays";

const LOCK_SVG_CLOSED =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
const LOCK_SVG_OPEN =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.6-1.4"/></svg>';

export interface EditableDimBadgesDeps {
  badges: readonly HTMLElement[];
  sizeBadgeA: HTMLElement;
  sizeBadgeB: HTMLElement;
  getEditingBadgeIdx: () => number;
  setEditingBadgeIdx: (idx: number) => void;
  positionBadge: (el: HTMLElement, worldPos: THREE.Vector3, text: string, centered: boolean) => void;
  showFourBadges: (segs: [THREE.Vector3, THREE.Vector3, number, boolean][], normal?: THREE.Vector3) => void;
}

/** Creates the editable 3D dimension badge binder and renderer (extracted from `placementOverlays.ts`). */
export function createEditableDimBadgeRenderer(deps: EditableDimBadgesDeps) {
  const { badges, sizeBadgeA, sizeBadgeB, positionBadge, showFourBadges } = deps;

  function bindEditableBadge(
    el: HTMLElement,
    idx: number,
    dist: number,
    label: string,
    onCommit: (v: number) => void,
    locked = false,
    onToggleLock?: () => void,
  ) {
    el.classList.add("editable");
    el.style.display = "inline-flex";
    el.classList.toggle("locked", locked);
    el.textContent = "";
    const valSpan = document.createElement("span");
    valSpan.textContent = label;
    el.appendChild(valSpan);
    if (onToggleLock) {
      const lockBtn = document.createElement("button");
      lockBtn.type = "button";
      lockBtn.className = "dim-lock-btn";
      lockBtn.title = t(locked ? "dim.unlock" : "dim.lock");
      lockBtn.innerHTML = locked ? LOCK_SVG_CLOSED : LOCK_SVG_OPEN;
      for (const evt of ["pointerdown", "mousedown", "dblclick"] as const) {
        lockBtn.addEventListener(evt, (e) => e.stopPropagation());
      }
      lockBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        onToggleLock();
      });
      el.appendChild(lockBtn);
    }
    el.onclick = (ev) => {
      ev.stopPropagation();
      if (locked || deps.getEditingBadgeIdx() === idx) return;
      deps.setEditingBadgeIdx(idx);
      el.textContent = "";
      const input = document.createElement("input");
      input.type = "number";
      input.className = "dim-badge-input";
      input.min = "0";
      input.step = "0.5";
      input.value = String(Math.round(dist * 10) / 10);
      for (const evt of ["pointerdown", "mousedown", "click", "dblclick"] as const) {
        input.addEventListener(evt, (e) => e.stopPropagation());
      }
      let done = false;
      const finish = (commit: boolean) => {
        if (done) return;
        done = true;
        deps.setEditingBadgeIdx(-1);
        const val = Number(input.value);
        el.textContent = label;
        if (commit && Number.isFinite(val) && val >= 0) {
          onCommit(val);
        }
      };
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      });
      input.addEventListener("blur", () => finish(true));
      el.appendChild(input);
      input.focus();
      input.select();
    };
  }

  type EdgeSeg = [THREE.Vector3, THREE.Vector3, number, boolean, EdgeKey];

  function computeHorizontalSegs(
    c: THREE.Vector3,
    hw: number,
    hh: number,
    box: FeatureBox3D,
    lidOffset: { x: number; y: number },
  ): EdgeSeg[] {
    const ox = box.onLid ? lidOffset.x : 0;
    const oy = box.onLid ? lidOffset.y : 0;
    const flatMirror = box.onLid && state.lidViewMode === "flat";
    const localY = flatMirror ? state.model.depth - c.y : c.y - oy;
    const localX = c.x - ox;
    const dL = Math.max(0, localX - hw);
    const dR = Math.max(0, state.model.width - (localX + hw));
    const dY0 = Math.max(0, localY - hh);
    const dY1 = Math.max(0, state.model.depth - (localY + hh));
    const cX = Math.abs(dL - dR) < 0.2;
    const cY = Math.abs(dY0 - dY1) < 0.2;
    const edgeY0 = flatMirror ? state.model.depth : oy;
    const edgeY1 = flatMirror ? 0 : state.model.depth + oy;
    const signY = flatMirror ? -1 : 1;
    return [
      [new THREE.Vector3(c.x - hw, c.y, c.z), new THREE.Vector3(ox, c.y, c.z), dL, cX, "minX"],
      [new THREE.Vector3(c.x + hw, c.y, c.z), new THREE.Vector3(ox + state.model.width, c.y, c.z), dR, cX, "maxX"],
      [new THREE.Vector3(c.x, c.y - signY * hh, c.z), new THREE.Vector3(c.x, edgeY0, c.z), dY0, cY, "minY"],
      [new THREE.Vector3(c.x, c.y + signY * hh, c.z), new THREE.Vector3(c.x, edgeY1, c.z), dY1, cY, "maxY"],
    ];
  }

  function computeSideWallSegs(c: THREE.Vector3, hw: number, hh: number): EdgeSeg[] {
    const dF = Math.max(0, c.y - hw);
    const dB = Math.max(0, state.model.depth - (c.y + hw));
    const dBot = Math.max(0, c.z - hh);
    const dTop = Math.max(0, state.model.height - (c.z + hh));
    const c1 = Math.abs(dF - dB) < 0.2;
    const c2 = Math.abs(dBot - dTop) < 0.2;
    return [
      [new THREE.Vector3(c.x, c.y - hw, c.z), new THREE.Vector3(c.x, 0, c.z), dF, c1, "minY"],
      [new THREE.Vector3(c.x, c.y + hw, c.z), new THREE.Vector3(c.x, state.model.depth, c.z), dB, c1, "maxY"],
      [new THREE.Vector3(c.x, c.y, c.z - hh), new THREE.Vector3(c.x, c.y, 0), dBot, c2, "minZ"],
      [new THREE.Vector3(c.x, c.y, c.z + hh), new THREE.Vector3(c.x, c.y, state.model.height), dTop, c2, "maxZ"],
    ];
  }

  function computeFrontWallSegs(c: THREE.Vector3, hw: number, hh: number): EdgeSeg[] {
    const dL = Math.max(0, c.x - hw);
    const dR = Math.max(0, state.model.width - (c.x + hw));
    const dBot = Math.max(0, c.z - hh);
    const dTop = Math.max(0, state.model.height - (c.z + hh));
    const c1 = Math.abs(dL - dR) < 0.2;
    const c2 = Math.abs(dBot - dTop) < 0.2;
    return [
      [new THREE.Vector3(c.x - hw, c.y, c.z), new THREE.Vector3(0, c.y, c.z), dL, c1, "minX"],
      [new THREE.Vector3(c.x + hw, c.y, c.z), new THREE.Vector3(state.model.width, c.y, c.z), dR, c1, "maxX"],
      [new THREE.Vector3(c.x, c.y, c.z - hh), new THREE.Vector3(c.x, c.y, 0), dBot, c2, "minZ"],
      [new THREE.Vector3(c.x, c.y, c.z + hh), new THREE.Vector3(c.x, c.y, state.model.height), dTop, c2, "maxZ"],
    ];
  }

  function bindSingleSizeBadge(opts: {
    el: HTMLElement;
    idx: number;
    value: number;
    label: string;
    worldPos: THREE.Vector3;
    isBlocked: boolean;
    isLocked: boolean;
    onCommit: (v: number) => void;
    onToggle?: () => void;
  }) {
    const { el, idx, value, label, worldPos, isBlocked, isLocked, onCommit, onToggle } = opts;
    positionBadge(el, worldPos, label, false);
    bindEditableBadge(el, idx, value, label, onCommit, isLocked, isBlocked ? undefined : onToggle);
    el.classList.toggle("blocked", isBlocked);
    if (isBlocked) el.onclick = (ev) => ev.stopPropagation();
  }

  function getSizeBadgePositions(c: THREE.Vector3, hw: number, hh: number, normal: THREE.Vector3) {
    if (Math.abs(normal.z) > 0.7) {
      return {
        posW: new THREE.Vector3(c.x - hw * 0.55, c.y - hh, c.z),
        posH: new THREE.Vector3(c.x + hw, c.y + hh * 0.55, c.z),
      };
    }
    if (Math.abs(normal.x) > 0.7) {
      return {
        posW: new THREE.Vector3(c.x, c.y - hw * 0.55, c.z - hh),
        posH: new THREE.Vector3(c.x, c.y + hw, c.z + hh * 0.55),
      };
    }
    return {
      posW: new THREE.Vector3(c.x - hw * 0.55, c.y, c.z - hh),
      posH: new THREE.Vector3(c.x + hw, c.y, c.z + hh * 0.55),
    };
  }

  function computeEdgeSegs(
    c: THREE.Vector3,
    hw: number,
    hh: number,
    box: FeatureBox3D,
    lidOffset: { x: number; y: number },
  ): EdgeSeg[] {
    if (Math.abs(box.normal.z) > 0.7) return computeHorizontalSegs(c, hw, hh, box, lidOffset);
    if (Math.abs(box.normal.x) > 0.7) return computeSideWallSegs(c, hw, hh);
    return computeFrontWallSegs(c, hw, hh);
  }

  function bindVisibleEdgeBadges(
    visibleSegs: EdgeSeg[],
    lockedSet: Set<string>,
    lockedDims: readonly string[] | undefined,
    onEdit: (edge: EdgeKey, newDist: number) => void,
    toggle: (key: string) => (() => void) | undefined,
  ) {
    for (let i = 0; i < visibleSegs.length; i++) {
      const dist = visibleSegs[i][2];
      const edge = visibleSegs[i][4];
      const isLocked = lockedSet.has(edge);
      const isBlocked = !isLocked && isEdgeEditBlocked(edge, lockedDims);
      bindEditableBadge(badges[i], i, dist, `${dist.toFixed(1)} mm`, (v) => onEdit(edge, v), isLocked, toggle(edge));
      badges[i].classList.toggle("blocked", isBlocked);
      if (isBlocked) badges[i].onclick = (ev) => ev.stopPropagation();
    }
  }

  function bindSizeBadges(opts: {
    box: FeatureBox3D;
    c: THREE.Vector3;
    hw: number;
    hh: number;
    blockedSizes: readonly SizeKey[] | undefined;
    lockedSet: Set<string>;
    onEditSize: (dim: SizeKey, newValue: number) => void;
    toggle: (key: string) => (() => void) | undefined;
    sizeOverride?: { width: number; height: number };
  }) {
    const { box, c, hw, hh, blockedSizes, lockedSet, onEditSize, toggle, sizeOverride } = opts;
    const blockedSizeSet = new Set(blockedSizes ?? []);
    if (box.isRound) {
      bindSingleSizeBadge({
        el: sizeBadgeA,
        idx: 4,
        value: box.w,
        label: `Ø ${box.w.toFixed(1)} mm`,
        worldPos: c,
        isBlocked: blockedSizeSet.has("diameter"),
        isLocked: lockedSet.has("diameter"),
        onCommit: (v) => onEditSize("diameter", v),
        onToggle: toggle("diameter"),
      });
      return;
    }
    const dispW = sizeOverride?.width ?? box.w;
    const dispH = sizeOverride?.height ?? box.h;
    const { posW, posH } = getSizeBadgePositions(c, hw, hh, box.normal);
    bindSingleSizeBadge({
      el: sizeBadgeA,
      idx: 4,
      value: dispW,
      label: `L ${dispW.toFixed(1)} mm`,
      worldPos: posW,
      isBlocked: blockedSizeSet.has("width"),
      isLocked: lockedSet.has("width"),
      onCommit: (v) => onEditSize("width", v),
      onToggle: toggle("width"),
    });
    bindSingleSizeBadge({
      el: sizeBadgeB,
      idx: 5,
      value: dispH,
      label: `H ${dispH.toFixed(1)} mm`,
      worldPos: posH,
      isBlocked: blockedSizeSet.has("height"),
      isLocked: lockedSet.has("height"),
      onCommit: (v) => onEditSize("height", v),
      onToggle: toggle("height"),
    });
  }

  function showEditableFeatureDimensions(opts: {
    feature: EnclosureFeature;
    box: FeatureBox3D;
    lidOffset: { x: number; y: number };
    onEdit: (edge: EdgeKey, newDist: number) => void;
    onEditSize?: (dim: SizeKey, newValue: number) => void;
    lockedDims?: readonly string[];
    onToggleLock?: (key: string) => void;
    hiddenEdges?: readonly EdgeKey[];
    blockedSizes?: readonly SizeKey[];
    sizeOverride?: { width: number; height: number };
  }) {
    const { box, lidOffset, onEdit, onEditSize, lockedDims, onToggleLock, hiddenEdges, blockedSizes, sizeOverride } =
      opts;
    const hw = box.w / 2;
    const hh = box.h / 2;
    const c = box.center.clone().addScaledVector(box.normal, 0.35);
    const segs = computeEdgeSegs(c, hw, hh, box, lidOffset);
    const hiddenSet = new Set(hiddenEdges ?? []);
    const visibleSegs = hiddenSet.size > 0 ? segs.filter((s) => !hiddenSet.has(s[4])) : segs;
    showFourBadges(
      visibleSegs.map(([a, b, d, cent]) => [a, b, d, cent]),
      box.normal,
    );
    const lockedSet = new Set(lockedDims ?? []);
    const toggle = (key: string) => (onToggleLock ? () => onToggleLock(key) : undefined);
    bindVisibleEdgeBadges(visibleSegs, lockedSet, lockedDims, onEdit, toggle);
    sizeBadgeA.style.display = "none";
    sizeBadgeB.style.display = "none";
    if (!onEditSize) {
      deoverlapBadges(badges, pane3d.clientWidth, pane3d.clientHeight);
      return;
    }
    bindSizeBadges({ box, c, hw, hh, blockedSizes, lockedSet, onEditSize, toggle, sizeOverride });
    deoverlapBadges([...badges, sizeBadgeA, sizeBadgeB], pane3d.clientWidth, pane3d.clientHeight);
  }

  return { showEditableFeatureDimensions };
}
