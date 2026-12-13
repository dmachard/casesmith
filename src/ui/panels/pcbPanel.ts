import { endPcbDrag, enterMovingPcbTool, onToolChange, state } from "../state";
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
import { isVerticalPcbMount } from "../../cad/project/project";
import {
  addPcbButton,
  deletePcb,
  deletePcbButton,
  flipPcb,
  renamePcb,
  resetPcbPosition,
  rotatePcb,
  updatePcbButton,
} from "../../cad/project/projectStore";
import { actions } from "../actions";
import { t } from "../i18n";
import { createInspectorDeleteBtn, createListHint, createListRow } from "./inspectorControls";

onToolChange(({ prev, next }) => {
  if (next.mode === "movingPcb") {
    actions.setOrbitEnabled(true);
    const spec = state.doc.pcbs.find((p) => p.id === next.pcbId);
    placeBarEl.style.display = "flex";
    placeRotateBtn.style.display = "inline-flex";
    placeBarLabelEl.textContent = t("circuits.dragBar", { name: spec?.name ?? t("circuits.defaultName") });
    actions.setCanvasCursor("grab");
    renderPcbList();
    actions.refreshPcbPreviewGroup();
  } else if (prev.mode === "movingPcb") {
    actions.setOrbitEnabled(true);
    actions.hidePlacementGuides();
    if (next.mode === "idle") {
      placeBarEl.style.display = "none";
      actions.setCanvasCursor("");
    }
    renderPcbList();
    actions.refreshPcbPreviewGroup();
  }
});

/** Enters or exits interactive 3D drag mode for a PCB (disabled in vertical rail mount mode). */
export function setMovingPcb(id: string | null) {
  enterMovingPcbTool(id);
}

// --- Circuits & Layouts Panel ---
/** Renders the imported PCB list, hover actions, multi-board layout toggles, and selected PCB inspector. */
export function renderPcbList() {
  tabCountCircuits.textContent = String(state.doc.pcbs.length);
  if (state.selectedPcbId && !state.doc.pcbs.some((p) => p.id === state.selectedPcbId)) {
    state.selectedPcbId = null;
  }
  const activeMovingPcbId = state.tool.mode === "movingPcb" ? state.tool.pcbId : null;
  pcbListEl.replaceChildren();
  if (state.doc.pcbs.length === 0) {
    pcbListEl.appendChild(createListHint(state.doc.freeBox ? t("circuits.emptyFree") : t("circuits.emptyNone")));
    pcbInspectorSection.style.display = "none";
    return;
  }
  for (const pcb of state.doc.pcbs) {
    const isSelected = pcb.id === state.selectedPcbId;
    const tags = [
      ...(pcb.rotationDeg ? [`${pcb.rotationDeg}°`] : []),
      ...(pcb.flippedFace ? [t("circuits.mirrorTag")] : []),
      ...(pcb.manualPos ? [t("circuits.movedTag")] : []),
    ];
    const row = createListRow({
      title: pcb.name,
      meta: `${pcb.width} × ${pcb.depth} × ${pcb.height} mm`,
      tags,
      selected: isSelected,
      onClick: () => {
        if (activeMovingPcbId && activeMovingPcbId !== pcb.id) setMovingPcb(null);
        state.selectedPcbId = isSelected ? null : pcb.id;
        if (!state.selectedPcbId && activeMovingPcbId) setMovingPcb(null);
        renderPcbList();
        actions.refreshPcbPreviewGroup();
      },
    });
    const canMovePcb = !isVerticalPcbMount(state.doc);
    attachRowHoverActions(row, [
      ...(canMovePcb
        ? [
            {
              icon: "✥",
              title: t("circuits.move3d"),
              onClick: () => setMovingPcb(activeMovingPcbId === pcb.id ? null : pcb.id),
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
          if (state.selectedPcbId === pcb.id) state.selectedPcbId = null;
          actions.dispatchProject(deletePcb(pcb.id));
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
  pcbInspectorEl.replaceChildren();

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "pcb-name-input";
  nameInput.value = selected.name;
  nameInput.placeholder = t("circuits.namePlaceholder");
  const commitName = () => {
    const next = nameInput.value.trim();
    if (next && next !== selected.name) {
      actions.dispatchProject(renamePcb(selected.id, next));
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
    actions.dispatchProject(rotatePcb(selected.id));
    actions.recomputeProposals(true);
  });
  const flipBtn = document.createElement("button");
  flipBtn.type = "button";
  flipBtn.textContent = t("circuits.flip");
  if (selected.flippedFace) flipBtn.classList.add("active");
  flipBtn.addEventListener("click", () => {
    actions.dispatchProject(flipPcb(selected.id));
    actions.recomputeProposals(true);
  });
  actionsEl.appendChild(rotBtn);
  actionsEl.appendChild(flipBtn);
  pcbInspectorEl.appendChild(actionsEl);

  const canMove = !isVerticalPcbMount(state.doc);
  const isMoving = activeMovingPcbId === selected.id;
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
      actions.dispatchProject(resetPcbPosition(selected.id));
      actions.recomputeProposals(true);
    });
    pcbInspectorEl.appendChild(resetPosBtn);
  }

  const btnSection = document.createElement("div");
  btnSection.style.display = "flex";
  btnSection.style.flexDirection = "column";
  btnSection.style.gap = "5px";
  const btnHdr = document.createElement("div");
  btnHdr.style.display = "flex";
  btnHdr.style.alignItems = "center";
  btnHdr.style.justifyContent = "space-between";
  btnHdr.style.gap = "6px";
  btnHdr.appendChild(createListHint(t("circuits.buttonsTitle")));
  const addBtnBtn = document.createElement("button");
  addBtnBtn.type = "button";
  addBtnBtn.className = "small";
  addBtnBtn.textContent = t("circuits.addButton");
  addBtnBtn.addEventListener("click", () => {
    const idx = (selected.buttons?.length ?? 0) + 1;
    actions.dispatchProject(
      addPcbButton(selected.id, {
        x: Math.round((selected.width / 2) * 10) / 10,
        y: Math.round((selected.depth / 2) * 10) / 10,
        label: `SW${idx}`,
        shape: "round",
        capDiameter: 5.5,
        actuatorHeight: 3.5,
      }),
    );
    actions.recomputeProposals(true);
  });
  btnHdr.appendChild(addBtnBtn);
  btnSection.appendChild(btnHdr);

  const makeNumInput = (
    val: number,
    min: number,
    max: number,
    step: number,
    title: string,
    onSave: (n: number) => void,
  ) => {
    const inp = document.createElement("input");
    inp.type = "number";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(val);
    inp.title = title;
    inp.style.width = "48px";
    inp.addEventListener("change", () => {
      const parsed = Number(inp.value);
      const next = Number.isFinite(parsed) ? Math.round(Math.max(min, Math.min(max, parsed)) * 10) / 10 : val;
      inp.value = String(next);
      onSave(next);
    });
    return inp;
  };

  for (let i = 0; i < (selected.buttons?.length ?? 0); i++) {
    const b = selected.buttons![i];
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.flexWrap = "wrap";
    row.style.gap = "4px";
    const shapeBtn = document.createElement("button");
    shapeBtn.type = "button";
    shapeBtn.className = "small";
    shapeBtn.textContent = b.shape === "round" ? t("circuits.btnShapeRound") : t("circuits.btnShapeRect");
    shapeBtn.addEventListener("click", () => {
      const nextShape = b.shape === "round" ? "rect" : "round";
      actions.dispatchProject(
        updatePcbButton(selected.id, i, {
          shape: nextShape,
          capHeight: nextShape === "rect" ? (b.capHeight ?? b.capDiameter) : undefined,
        }),
      );
      actions.recomputeProposals(true);
    });
    const xInp = makeNumInput(b.x, 0, selected.width, 0.5, "X (mm)", (v) => {
      actions.dispatchProject(updatePcbButton(selected.id, i, { x: v }));
      actions.recomputeProposals(true);
    });
    const yInp = makeNumInput(b.y, 0, selected.depth, 0.5, "Y (mm)", (v) => {
      actions.dispatchProject(updatePcbButton(selected.id, i, { y: v }));
      actions.recomputeProposals(true);
    });
    const dInp = makeNumInput(b.capDiameter, 2, 25, 0.5, "Ø / W (mm)", (v) => {
      actions.dispatchProject(
        updatePcbButton(selected.id, i, { capDiameter: v, ...(b.shape === "rect" ? { capHeight: v } : {}) }),
      );
      actions.recomputeProposals(true);
    });
    const hInp = makeNumInput(b.actuatorHeight, 0.5, 30, 0.5, t("circuits.btnHeightTitle"), (v) => {
      actions.dispatchProject(updatePcbButton(selected.id, i, { actuatorHeight: v }));
      actions.recomputeProposals(true);
    });
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "small";
    delBtn.dataset.btnDel = String(i);
    delBtn.textContent = "✕";
    delBtn.addEventListener("click", () => {
      actions.dispatchProject(deletePcbButton(selected.id, i));
      actions.recomputeProposals(true);
    });
    row.append(shapeBtn, xInp, yInp, dInp, hInp, delBtn);
    btnSection.appendChild(row);
  }
  pcbInspectorEl.appendChild(btnSection);

  pcbInspectorEl.appendChild(
    createInspectorDeleteBtn(t("circuits.delete"), () => {
      state.selectedPcbId = null;
      actions.dispatchProject(deletePcb(selected.id));
      actions.recomputeProposals(true);
      actions.evictPcb3dCache(selected.id);
    }),
  );
}

/** Rotates the currently 3D-dragged PCB by 90° around its center while preserving any uncommitted drag offset. */
export function rotateMovingPcb() {
  if (state.tool.mode !== "movingPcb") return;
  const id = state.tool.pcbId;
  const finished = endPcbDrag();
  let draggedPos: { x: number; y: number } | null = null;
  if (finished) {
    draggedPos = {
      x: finished.drag.startPlX + finished.drag.curDx,
      y: finished.drag.startPlY + finished.drag.curDy,
    };
    actions.setOrbitEnabled(true);
    actions.setCanvasCursor("grab");
    actions.hidePlacementGuides();
  }
  actions.dispatchProject(rotatePcb(id, draggedPos));
  actions.recomputeProposals(true);
}
