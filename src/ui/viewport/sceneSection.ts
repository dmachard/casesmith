import * as THREE from "three";
import { sectionSlider, toggleSectionBtn, byId, queryAll } from "../dom";

const sectionBarEl = byId("section-bar");
const sectionAxisBtns = queryAll<HTMLButtonElement>("#section-axis-pills .seg-btn");
const sectionValEl = byId("section-val");
const sectionCloseBtn = byId<HTMLButtonElement>("section-close-btn");
import { state } from "../state";
import type { ThreeViewport } from "./threeViewport";

export interface SectionController {
  syncBounds: (resetHalf: boolean) => void;
  applyClipping: () => void;
}

/**
 * Manages the interactive cross-section clipping plane, axis selector, slider, and wheel nudge.
 */
export function createSectionController(
  viewport: ThreeViewport,
  getSceneGroup: () => THREE.Group | null,
): SectionController {
  let sectionEnabled = false;
  let sectionAxis: "z" | "y" | "x" = "z";
  const sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 20);

  const getAxisSpan = () => {
    if (sectionAxis === "x") return Math.max(10, state.model.width);
    if (sectionAxis === "y") return Math.max(10, state.model.depth);
    return Math.max(10, state.model.height + (state.doc.lidThickness || 2.4) + (state.lidExploded ? 18 : 2));
  };

  const syncBounds = (resetHalf: boolean) => {
    const maxVal = Math.round(getAxisSpan() * 2) / 2;
    sectionSlider.min = "0";
    sectionSlider.max = String(maxVal);
    if (resetHalf) {
      sectionSlider.value = String(Math.round(maxVal) / 2);
    } else {
      const clamped = Math.max(0, Math.min(maxVal, Number(sectionSlider.value) || maxVal / 2));
      sectionSlider.value = String(clamped);
    }
    sectionValEl.textContent = `${Number(sectionSlider.value).toFixed(1)} mm`;
  };

  const applyClipping = () => {
    const pos = Number(sectionSlider.value) || 0;
    sectionValEl.textContent = `${pos.toFixed(1)} mm`;
    if (sectionAxis === "x") sectionPlane.set(new THREE.Vector3(-1, 0, 0), pos);
    else if (sectionAxis === "y") sectionPlane.set(new THREE.Vector3(0, -1, 0), pos);
    else sectionPlane.set(new THREE.Vector3(0, 0, -1), pos);
    getSceneGroup()?.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.Material) {
          const hadClip = Boolean(mat.clippingPlanes?.length);
          if (hadClip !== sectionEnabled) {
            mat.clippingPlanes = sectionEnabled ? [sectionPlane] : null;
            mat.clipShadows = true;
            mat.side = sectionEnabled ? THREE.DoubleSide : THREE.FrontSide;
            mat.needsUpdate = true;
          }
        }
      }
    });
    viewport.invalidate?.();
  };

  const closeSection = () => {
    sectionEnabled = false;
    toggleSectionBtn.classList.remove("active");
    sectionBarEl.style.display = "none";
    applyClipping();
  };

  toggleSectionBtn.addEventListener("click", () => {
    if (sectionEnabled) {
      closeSection();
      return;
    }
    sectionEnabled = true;
    toggleSectionBtn.classList.add("active");
    sectionBarEl.style.display = "flex";
    syncBounds(true);
    applyClipping();
  });

  sectionCloseBtn.addEventListener("click", closeSection);

  for (const btn of sectionAxisBtns) {
    btn.addEventListener("click", () => {
      sectionAxis = (btn.dataset.axis as "z" | "y" | "x") || "z";
      for (const b of sectionAxisBtns) b.classList.toggle("selected", b === btn);
      syncBounds(true);
      applyClipping();
    });
  }

  sectionSlider.addEventListener("input", () => {
    applyClipping();
  });

  sectionBarEl.addEventListener(
    "wheel",
    (e) => {
      if (!sectionEnabled) return;
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 2 : 0.5;
      const delta = e.deltaY < 0 ? step : -step;
      const min = Number(sectionSlider.min) || 0;
      const max = Number(sectionSlider.max) || 100;
      const next = Math.max(min, Math.min(max, Math.round(((Number(sectionSlider.value) || 0) + delta) * 10) / 10));
      sectionSlider.value = String(next);
      applyClipping();
    },
    { passive: false },
  );

  return { syncBounds, applyClipping };
}
