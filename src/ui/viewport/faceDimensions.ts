import * as THREE from "three";
import type { EnclosureModel } from "../../cad/enclosure/enclosureTypes";
import { t } from "../i18n";

type DimensionKey = "customWidth" | "customDepth" | "customHeight";

export interface FaceSurfaceHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  onLid: boolean;
}

interface FaceAxisDim {
  key: DimensionKey;
  label: string;
  value: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
  segments: THREE.Vector3[];
  centered: boolean;
}

const DIM_OFFSET_MM = 7;
const EXT_OVERSHOOT_MM = 1.5;
const ARROW_LEN_MM = 2.4;
const ARROW_HALF_W_MM = 0.52;

function makeOffsetAxis(
  key: DimensionKey,
  label: string,
  value: number,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  outward: THREE.Vector3,
  offsetDist = DIM_OFFSET_MM,
): FaceAxisDim {
  const dimOff = outward.clone().multiplyScalar(offsetDist);
  const extOff = outward.clone().multiplyScalar(offsetDist + EXT_OVERSHOOT_MM);
  const a = p0.clone().add(dimOff);
  const b = p1.clone().add(dimOff);
  const dir = b.clone().sub(a).normalize();
  const wing = outward.clone().multiplyScalar(ARROW_HALF_W_MM);
  const innerWing = outward.clone().multiplyScalar(ARROW_HALF_W_MM * 0.48);
  const step = dir.clone().multiplyScalar(ARROW_LEN_MM);
  const baseA = a.clone().add(step);
  const baseB = b.clone().sub(step);
  const segments = [
    a,
    b,
    p0.clone(),
    p0.clone().add(extOff),
    p1.clone(),
    p1.clone().add(extOff),
    // Sleek closed CAD arrowheads at both ends
    a,
    baseA.clone().add(wing),
    a,
    baseA.clone().sub(wing),
    baseA.clone().add(wing),
    baseA.clone().sub(wing),
    a,
    baseA.clone().add(innerWing),
    a,
    baseA.clone().sub(innerWing),
    b,
    baseB.clone().add(wing),
    b,
    baseB.clone().sub(wing),
    baseB.clone().add(wing),
    baseB.clone().sub(wing),
    b,
    baseB.clone().add(innerWing),
    b,
    baseB.clone().sub(innerWing),
  ];
  return {
    key,
    label,
    value,
    a,
    b,
    segments,
    centered: true,
  };
}

export interface FaceDimensionsResult {
  axes: FaceAxisDim[];
}

type FaceKind = "top" | "bottom" | "lid" | "front" | "back" | "left" | "right";

function detectFaceKind(hit: FaceSurfaceHit, model: EnclosureModel): FaceKind {
  if (hit.onLid) return "lid";
  if (Math.abs(hit.normal.z) > 0.7) {
    return hit.normal.z > 0 && hit.point.z > model.height * 0.5 ? "top" : "bottom";
  }
  if (Math.abs(hit.normal.y) >= Math.abs(hit.normal.x)) {
    return hit.normal.y < 0 ? "front" : "back";
  }
  return hit.normal.x < 0 ? "left" : "right";
}

function computeCylinderFaceDimensions(
  face: FaceKind,
  model: EnclosureModel,
  lidOffset: { x: number; y: number },
  lidTopWorldZ: number,
): FaceDimensionsResult & { face: FaceKind } {
  const { width: w, depth: d, height: h } = model;
  const isHorizontal = face === "lid" || face === "top" || face === "bottom";
  const ox = face === "lid" ? lidOffset.x : 0;
  const oy = face === "lid" ? lidOffset.y : 0;
  const z = isHorizontal ? (face === "lid" ? lidTopWorldZ : face === "top" ? h : 0) : 0;
  const axes = [
    makeOffsetAxis(
      "customWidth",
      "Ø",
      w,
      new THREE.Vector3(ox, oy + d / 2, z),
      new THREE.Vector3(ox + w, oy + d / 2, z),
      new THREE.Vector3(0, -1, 0),
      d / 2 + DIM_OFFSET_MM,
    ),
  ];
  if (!isHorizontal) {
    axes.push(
      makeOffsetAxis(
        "customHeight",
        "H",
        h,
        new THREE.Vector3(w, d / 2, 0),
        new THREE.Vector3(w, d / 2, h),
        new THREE.Vector3(1, 0, 0),
      ),
    );
  }
  return { face, axes };
}

/** Computes the two primary dimension edge segments and config keys for a clicked enclosure/lid face. */
export function computeFaceDimensions(
  hit: FaceSurfaceHit,
  model: EnclosureModel,
  lidOffset: { x: number; y: number },
  lidTopWorldZ: number,
): FaceDimensionsResult & { face: FaceKind } {
  const face = detectFaceKind(hit, model);
  if (model.profileShape === "cylinder") {
    return computeCylinderFaceDimensions(face, model, lidOffset, lidTopWorldZ);
  }
  const { width: w, depth: d, height: h } = model;

  if (face === "lid" || face === "top" || face === "bottom") {
    const ox = face === "lid" ? lidOffset.x : 0;
    const oy = face === "lid" ? lidOffset.y : 0;
    const z = face === "lid" ? lidTopWorldZ : face === "top" ? h : 0;
    return {
      face,
      axes: [
        makeOffsetAxis(
          "customWidth",
          "W",
          w,
          new THREE.Vector3(ox, oy, z),
          new THREE.Vector3(ox + w, oy, z),
          new THREE.Vector3(0, -1, 0),
        ),
        makeOffsetAxis(
          "customDepth",
          "D",
          d,
          new THREE.Vector3(ox + w, oy, z),
          new THREE.Vector3(ox + w, oy + d, z),
          new THREE.Vector3(1, 0, 0),
        ),
      ],
    };
  }

  if (face === "front" || face === "back") {
    const y = face === "front" ? 0 : d;
    const outY = face === "front" ? -1 : 1;
    return {
      face,
      axes: [
        makeOffsetAxis(
          "customWidth",
          "W",
          w,
          new THREE.Vector3(0, y, 0),
          new THREE.Vector3(w, y, 0),
          new THREE.Vector3(0, outY, 0),
        ),
        makeOffsetAxis(
          "customHeight",
          "H",
          h,
          new THREE.Vector3(w, y, 0),
          new THREE.Vector3(w, y, h),
          new THREE.Vector3(1, 0, 0),
        ),
      ],
    };
  }

  const x = face === "left" ? 0 : w;
  const outX = face === "left" ? -1 : 1;
  return {
    face,
    axes: [
      makeOffsetAxis(
        "customDepth",
        "D",
        d,
        new THREE.Vector3(x, 0, 0),
        new THREE.Vector3(x, d, 0),
        new THREE.Vector3(outX, 0, 0),
      ),
      makeOffsetAxis(
        "customHeight",
        "H",
        h,
        new THREE.Vector3(x, 0, 0),
        new THREE.Vector3(x, 0, h),
        new THREE.Vector3(0, -1, 0),
      ),
    ],
  };
}

export interface FaceDimensionControllerDeps {
  badges: [HTMLElement, HTMLElement];
  getModel: () => EnclosureModel;
  isFreeBox: () => boolean;
  getLidVisualOffset: () => { x: number; y: number };
  getLidTopWorldZ: () => number;
  getLidSwivelTransform?: () => { pivotX: number; pivotY: number; angle: number } | null;
  setDimGuideLines: (points: THREE.Vector3[]) => void;
  positionBadge: (el: HTMLElement, worldPos: THREE.Vector3, text: string, centered: boolean) => void;
  hideGuides: () => void;
  onCommitDimension: (key: DimensionKey, value: number) => void;
  getLockedKeys?: () => readonly string[];
  onToggleLock?: (key: DimensionKey) => void;
}

export interface FaceDimensionController {
  showForHit: (hit: FaceSurfaceHit) => void;
  refresh: () => void;
  clear: () => void;
  isActive: () => boolean;
  isOnLid: () => boolean;
}

function clampDim(key: DimensionKey, raw: number): number {
  const min = key === "customHeight" ? 12 : 20;
  const max = key === "customHeight" ? 200 : 300;
  return Math.round(Math.max(min, Math.min(max, raw)) * 10) / 10;
}

const LOCK_SVG_CLOSED =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
const LOCK_SVG_OPEN =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.6-1.4"/></svg>';

/** Manages clickable 3D face dimension badges with inline double-click numeric editing and lock toggles. */
export function createFaceDimensionController(deps: FaceDimensionControllerDeps): FaceDimensionController {
  let activeHit: FaceSurfaceHit | null = null;
  let editingBadgeIdx: number | null = null;
  const localLocked = new Set<DimensionKey>();
  const isLocked = (key: DimensionKey) =>
    deps.getLockedKeys ? deps.getLockedKeys().includes(key) : localLocked.has(key);
  const toggleLock = (key: DimensionKey) => {
    if (deps.onToggleLock) {
      deps.onToggleLock(key);
    } else if (localLocked.has(key)) {
      localLocked.delete(key);
    } else {
      localLocked.add(key);
    }
    render();
  };

  const stopEvt = (e: Event) => e.stopPropagation();

  function clear(): void {
    activeHit = null;
    editingBadgeIdx = null;
    for (const badge of deps.badges) {
      badge.classList?.toggle?.("editable", false);
      badge.classList?.toggle?.("locked", false);
      badge.removeAttribute?.("title");
    }
    deps.hideGuides();
  }

  function isAxisEditable(_key: DimensionKey): boolean {
    return true;
  }

  function render(): void {
    if (!activeHit) return;
    const model = deps.getModel();
    const { face, axes } = computeFaceDimensions(activeHit, model, deps.getLidVisualOffset(), deps.getLidTopWorldZ());
    const swivel = face === "lid" ? deps.getLidSwivelTransform?.() : null;
    if (swivel && Math.abs(swivel.angle) > 1e-4) {
      const cos = Math.cos(-swivel.angle);
      const sin = Math.sin(-swivel.angle);
      const rotPt = (p: THREE.Vector3) => {
        const dx = p.x - swivel.pivotX;
        const dy = p.y - swivel.pivotY;
        return new THREE.Vector3(swivel.pivotX + dx * cos - dy * sin, swivel.pivotY + dx * sin + dy * cos, p.z);
      };
      for (const ax of axes) {
        ax.a = rotPt(ax.a);
        ax.b = rotPt(ax.b);
        ax.segments = ax.segments.map(rotPt);
      }
    }
    deps.setDimGuideLines(axes.flatMap((ax) => ax.segments));
    deps.badges.forEach((badge, i) => {
      const ax = axes[i];
      if (!ax) {
        badge.style.display = "none";
        badge.classList?.toggle?.("editable", false);
        return;
      }
      if (editingBadgeIdx === i) return;
      const mid = ax.a.clone().lerp(ax.b, 0.5);
      const prefix = ax.label === "Ø" ? "Ø " : "";
      const text = `${prefix}${ax.value.toFixed(1)} mm`;
      deps.positionBadge(badge, mid, text, ax.centered);
      const editable = isAxisEditable(ax.key);
      const locked = isLocked(ax.key);
      badge.classList.toggle("editable", editable);
      badge.classList.toggle("locked", locked);
      if (editable) {
        badge.dataset.dimKey = ax.key;
        if (typeof document !== "undefined") {
          badge.style.display = "inline-flex";
          let valSpan = badge.querySelector<HTMLSpanElement>(":scope > span");
          let lockBtn = badge.querySelector<HTMLButtonElement>(":scope > .dim-lock-btn");
          if (!valSpan || !lockBtn) {
            badge.textContent = "";
            valSpan = document.createElement("span");
            lockBtn = document.createElement("button");
            lockBtn.type = "button";
            lockBtn.className = "dim-lock-btn";
            for (const evt of ["pointerdown", "mousedown", "dblclick"] as const) {
              lockBtn.addEventListener(evt, stopEvt);
            }
            lockBtn.addEventListener("click", (ev) => {
              ev.stopPropagation();
              const k = badge.dataset.dimKey as DimensionKey | undefined;
              if (k) toggleLock(k);
            });
            badge.append(valSpan, lockBtn);
          }
          valSpan.textContent = text;
          const nextTitle = t(locked ? "dim.unlock" : "dim.lock");
          if (lockBtn.title !== nextTitle) {
            lockBtn.title = nextTitle;
            lockBtn.innerHTML = locked ? LOCK_SVG_CLOSED : LOCK_SVG_OPEN;
          }
        }
      } else {
        delete badge.dataset.dimKey;
      }
    });
  }

  function openInlineEditor(idx: number): void {
    if (!activeHit) return;
    const { axes } = computeFaceDimensions(
      activeHit,
      deps.getModel(),
      deps.getLidVisualOffset(),
      deps.getLidTopWorldZ(),
    );
    const ax = axes[idx];
    if (!ax || !isAxisEditable(ax.key) || isLocked(ax.key)) return;

    editingBadgeIdx = idx;
    const badge = deps.badges[idx];
    badge.textContent = "";
    const input = document.createElement("input");
    input.type = "number";
    input.className = "dim-badge-input";
    input.min = ax.key === "customHeight" ? "12" : "20";
    input.max = ax.key === "customHeight" ? "200" : "300";
    input.step = "1";
    input.value = String(ax.value);
    for (const evt of ["pointerdown", "mousedown", "click", "dblclick"] as const) {
      input.addEventListener(evt, stopEvt);
    }

    let finished = false;
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      editingBadgeIdx = null;
      if (commit) {
        const parsed = Number(input.value);
        if (Number.isFinite(parsed)) {
          deps.onCommitDimension(ax.key, clampDim(ax.key, parsed));
        }
      }
      render();
    };

    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") finish(true);
      else if (e.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    badge.appendChild(input);
    input.focus();
    input.select();
  }

  deps.badges.forEach((badge, idx) => {
    for (const evt of ["pointerdown", "mousedown", "click"] as const) {
      badge.addEventListener?.(evt, (e) => {
        if (activeHit && badge.classList?.contains?.("editable")) stopEvt(e);
      });
    }
    badge.addEventListener?.("dblclick", (e) => {
      if (!activeHit || !badge.classList?.contains?.("editable")) return;
      stopEvt(e);
      openInlineEditor(idx);
    });
  });

  return {
    showForHit(hit: FaceSurfaceHit) {
      activeHit = { point: hit.point.clone(), normal: hit.normal.clone(), onLid: hit.onLid };
      editingBadgeIdx = null;
      render();
    },
    refresh() {
      if (activeHit) render();
    },
    clear,
    isActive: () => activeHit !== null,
    isOnLid: () => Boolean(activeHit?.onLid),
  };
}
