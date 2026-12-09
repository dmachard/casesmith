import { state } from "../state";
import {
  placeBarEl,
  placeRotateBtn,
  placeBarLabelEl,
  tabCountCircuits,
  pcbListEl,
  pcbInspectorSection,
  pcbInspectorEl,
} from "../dom";
import { attachRowHoverActions } from "../viewport/sceneHelpers";
import { rotatePcbSpec90, flipPcbSpecX } from "../../cad/pcb/pcbLayout";
import { clonePcbSpec, isVerticalPcbMount } from "../../cad/project/project";
import { actions } from "../actions";
import { t } from "../i18n";

/** Enters or exits interactive 3D drag mode for a PCB (disabled in vertical rail mount mode). */
export function setMovingPcb(id: string | null) {
  if (id && !state.doc.pcbs.some((p) => p.id === id)) id = null;
  if (id && isVerticalPcbMount(state.doc)) id = null;
  if (id) {
    if (state.measureActive) actions.setMeasureMode(false);
    if (state.placingHole) actions.setPlacingHole(null);
    state.selectedPcbId = id;
  }
  state.movingPcbId = id;
  state.pcbDrag = null;
  actions.setOrbitEnabled(true);
  if (id) {
    const spec = state.doc.pcbs.find((p) => p.id === id);
    placeBarEl.style.display = "flex";
    placeRotateBtn.style.display = "inline-flex";
    placeBarLabelEl.textContent = t("circuits.dragBar", { name: spec?.name ?? t("circuits.defaultName") });
    actions.setCanvasCursor("grab");
  } else {
    actions.hidePlacementGuides();
    if (!state.measureActive && !state.placingHole) {
      placeBarEl.style.display = "none";
      actions.setCanvasCursor("");
    }
  }
  renderPcbList();
  actions.refreshPcbPreviewGroup();
}

// --- Circuits & Layouts Panel ---
/** Renders the imported PCB list, hover actions, multi-board layout toggles, and selected PCB inspector. */
export function renderPcbList() {
  tabCountCircuits.textContent = String(state.doc.pcbs.length);
  if (state.selectedPcbId && !state.doc.pcbs.some((p) => p.id === state.selectedPcbId)) {
    state.selectedPcbId = null;
  }
  if (state.movingPcbId && (!state.doc.pcbs.some((p) => p.id === state.movingPcbId) || isVerticalPcbMount(state.doc))) {
    state.movingPcbId = null;
    state.pcbDrag = null;
    actions.setOrbitEnabled(true);
    if (!state.measureActive && !state.placingHole) {
      placeBarEl.style.display = "none";
      actions.setCanvasCursor("");
    }
  }
  pcbListEl.innerHTML = "";
  if (state.doc.pcbs.length === 0) {
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = state.doc.freeBox ? t("circuits.emptyFree") : t("circuits.emptyNone");
    pcbListEl.appendChild(hint);
    pcbInspectorSection.style.display = "none";
    return;
  }
  for (const pcb of state.doc.pcbs) {
    const isSelected = pcb.id === state.selectedPcbId;
    const row = document.createElement("div");
    row.className = isSelected ? "pcb-row selected" : "pcb-row";
    row.addEventListener("click", () => {
      if (state.movingPcbId && state.movingPcbId !== pcb.id) setMovingPcb(null);
      state.selectedPcbId = isSelected ? null : pcb.id;
      if (!state.selectedPcbId && state.movingPcbId) setMovingPcb(null);
      renderPcbList();
      actions.refreshPcbPreviewGroup();
    });

    const nameSpan = document.createElement("div");
    nameSpan.className = "pcb-name";
    nameSpan.textContent = pcb.name;
    nameSpan.title = pcb.name;
    row.appendChild(nameSpan);

    const meta = document.createElement("div");
    meta.className = "pcb-meta";
    meta.textContent = `${pcb.width} × ${pcb.depth} × ${pcb.height} mm`;
    if (pcb.rotationDeg) {
      const tag = document.createElement("span");
      tag.className = "pcb-tag";
      tag.textContent = `${pcb.rotationDeg}°`;
      meta.appendChild(tag);
    }
    if (pcb.flippedFace) {
      const tag = document.createElement("span");
      tag.className = "pcb-tag";
      tag.textContent = t("circuits.mirrorTag");
      meta.appendChild(tag);
    }
    if (pcb.manualPos) {
      const tag = document.createElement("span");
      tag.className = "pcb-tag";
      tag.textContent = t("circuits.movedTag");
      meta.appendChild(tag);
    }
    row.appendChild(meta);
    const canMovePcb = !isVerticalPcbMount(state.doc);
    attachRowHoverActions(row, [
      ...(canMovePcb
        ? [
            {
              icon: "✥",
              title: t("circuits.move3d"),
              onClick: () => setMovingPcb(state.movingPcbId === pcb.id ? null : pcb.id),
            },
          ]
        : []),
      {
        icon: "✎",
        title: t("circuits.editOptions"),
        onClick: () => {
          state.selectedPcbId = pcb.id;
          renderPcbList();
          actions.refreshPcbPreviewGroup();
          pcbInspectorSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
        },
      },
      {
        icon: "✕",
        title: t("circuits.delete"),
        del: true,
        onClick: () => {
          if (state.movingPcbId === pcb.id) setMovingPcb(null);
          if (state.selectedPcbId === pcb.id) state.selectedPcbId = null;
          actions.dispatchProject({
            label: "Delete PCB",
            reduce: (doc) => ({ ...doc, pcbs: doc.pcbs.filter((p) => p.id !== pcb.id) }),
          });
          actions.recomputeProposals(true);
          actions.evictPcb3dCache(pcb.id);
        },
      },
    ]);
    pcbListEl.appendChild(row);
  }

  // Options block below the circuit list (prevents list jumping)
  const selected = state.doc.pcbs.find((p) => p.id === state.selectedPcbId);
  if (!selected) {
    pcbInspectorSection.style.display = "none";
    return;
  }
  pcbInspectorSection.style.display = "flex";
  pcbInspectorEl.innerHTML = "";

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "pcb-name-input";
  nameInput.value = selected.name;
  nameInput.placeholder = t("circuits.namePlaceholder");
  const commitName = () => {
    const next = nameInput.value.trim();
    if (next && next !== selected.name) {
      actions.dispatchProject({
        label: "Rename PCB",
        reduce: (doc) => ({
          ...doc,
          pcbs: doc.pcbs.map((p) => (p.id === selected.id ? { ...p, name: next } : p)),
        }),
      });
      renderPcbList();
    } else {
      nameInput.value = selected.name;
    }
  };
  nameInput.addEventListener("blur", commitName);
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      nameInput.blur();
    } else if (e.key === "Escape") {
      nameInput.value = selected.name;
      nameInput.blur();
    }
  });
  pcbInspectorEl.appendChild(nameInput);

  const actionsEl = document.createElement("div");
  actionsEl.className = "pcb-drawer-actions";
  const rotBtn = document.createElement("button");
  rotBtn.type = "button";
  rotBtn.textContent = t("circuits.rotate90");
  if (selected.rotationDeg) rotBtn.classList.add("active");
  rotBtn.addEventListener("click", () => {
    actions.dispatchProject({
      label: "Rotate PCB",
      reduce: (doc) => ({
        ...doc,
        pcbs: doc.pcbs.map((p) => (p.id === selected.id ? rotatePcbSpec90(clonePcbSpec(p)) : p)),
      }),
    });
    actions.recomputeProposals(true);
  });
  const flipBtn = document.createElement("button");
  flipBtn.type = "button";
  flipBtn.textContent = t("circuits.flip");
  if (selected.flippedFace) flipBtn.classList.add("active");
  flipBtn.addEventListener("click", () => {
    actions.dispatchProject({
      label: "Flip PCB",
      reduce: (doc) => ({
        ...doc,
        pcbs: doc.pcbs.map((p) => (p.id === selected.id ? flipPcbSpecX(clonePcbSpec(p)) : p)),
      }),
    });
    actions.recomputeProposals(true);
  });
  actionsEl.appendChild(rotBtn);
  actionsEl.appendChild(flipBtn);
  pcbInspectorEl.appendChild(actionsEl);

  const canMove = !isVerticalPcbMount(state.doc);
  const isMoving = state.movingPcbId === selected.id;
  const moveBtn = document.createElement("button");
  moveBtn.type = "button";
  moveBtn.className = isMoving ? "primary" : "";
  moveBtn.style.padding = "6px 8px";
  moveBtn.style.fontSize = "11.5px";
  moveBtn.disabled = !canMove;
  moveBtn.title = canMove ? t("circuits.moveTooltipOk") : t("circuits.moveTooltipDisabled");
  moveBtn.textContent = isMoving ? t("circuits.moveDone") : t("circuits.moveBtn");
  moveBtn.addEventListener("click", () => {
    setMovingPcb(isMoving ? null : selected.id);
  });
  pcbInspectorEl.appendChild(moveBtn);

  if (selected.manualPos) {
    const resetPosBtn = document.createElement("button");
    resetPosBtn.type = "button";
    resetPosBtn.style.padding = "5px 8px";
    resetPosBtn.style.fontSize = "11px";
    resetPosBtn.textContent = t("circuits.resetPos");
    resetPosBtn.addEventListener("click", () => {
      actions.dispatchProject({
        label: "Reset PCB position",
        reduce: (doc) => ({
          ...doc,
          pcbs: doc.pcbs.map((p) => (p.id === selected.id ? { ...p, manualPos: undefined } : p)),
        }),
      });
      actions.recomputeProposals(true);
    });
    pcbInspectorEl.appendChild(resetPosBtn);
  }

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "pcb-del-btn";
  delBtn.textContent = t("circuits.delete");
  delBtn.addEventListener("click", () => {
    if (state.movingPcbId === selected.id) setMovingPcb(null);
    state.selectedPcbId = null;
    actions.dispatchProject({
      label: "Delete PCB",
      reduce: (doc) => ({ ...doc, pcbs: doc.pcbs.filter((p) => p.id !== selected.id) }),
    });
    actions.recomputeProposals(true);
    actions.evictPcb3dCache(selected.id);
  });
  pcbInspectorEl.appendChild(delBtn);
}

/** Rotates the currently 3D-dragged PCB by 90° around its center while preserving any uncommitted drag offset. */
export function rotateMovingPcb() {
  if (!state.movingPcbId) return;
  const id = state.movingPcbId;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  let draggedPos: { x: number; y: number } | null = null;
  if (state.pcbDrag && state.pcbDrag.pcbId === id) {
    draggedPos = {
      x: r1(state.pcbDrag.startPlX + state.pcbDrag.curDx),
      y: r1(state.pcbDrag.startPlY + state.pcbDrag.curDy),
    };
    state.pcbDrag = null;
    actions.setOrbitEnabled(true);
    actions.setCanvasCursor("grab");
    actions.hidePlacementGuides();
  }
  actions.dispatchProject({
    label: "Rotate PCB",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((p) => {
        if (p.id !== id) return p;
        const base = draggedPos ? { ...p, manualPos: draggedPos } : p;
        return rotatePcbSpec90(clonePcbSpec(base));
      }),
    }),
  });
  actions.recomputeProposals(true);
}
