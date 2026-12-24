import { endPcbDrag, enterMovingPcbTool, onToolChange, state } from "../state";
import {
  placeBarEl,
  placeRotateBtn,
  placeBarLabelEl,
  tabCountCustom,
  pcbListSection,
  pcbListEl,
  pcbInspectorSection,
  pcbInspectorEl,
} from "../dom";
import { attachRowHoverActions } from "../viewport/sceneHelpers";
import { getPcbThickness } from "../../cad/pcb/pcbLayout";
import { isVerticalPcbMount } from "../../cad/project/project";
import { setPcbThickness } from "../../cad/project/pcbCommands";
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
import { createListHint, createListRow } from "./inspectorControls";

const BUTTON_GRID_COLS = "46px 1fr 1fr 1fr 1fr 24px";

function appendButtonColHeader(container: HTMLElement, buttons: readonly unknown[] | undefined): void {
  if (!buttons?.length) return;
  const colHeader = document.createElement("div");
  colHeader.className = "hint";
  colHeader.style.display = "grid";
  colHeader.style.gridTemplateColumns = BUTTON_GRID_COLS;
  colHeader.style.gap = "4px";
  colHeader.style.fontSize = "10px";
  colHeader.style.textAlign = "center";
  for (const lbl of ["", "X", "Y", "Ø", "H", ""]) {
    const span = document.createElement("span");
    span.textContent = lbl;
    colHeader.appendChild(span);
  }
  container.appendChild(colHeader);
}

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

function buildPcbRowTags(pcb: (typeof state.doc.pcbs)[number]): string[] {
  const tags: string[] = [];
  if (pcb.rotationDeg) tags.push(`${pcb.rotationDeg}°`);
  if (pcb.flippedFace) tags.push(t("circuits.mirrorTag"));
  if (pcb.manualPos) tags.push(t("circuits.movedTag"));
  return tags;
}

// --- Circuits & Layouts Panel ---
/** Renders the imported PCB list, hover actions, multi-board layout toggles, and selected PCB inspector. */
export function renderPcbList() {
  tabCountCustom.textContent = String(state.doc.pcbs.length + state.doc.customHoles.length);
  if (state.selectedPcbId && !state.doc.pcbs.some((p) => p.id === state.selectedPcbId)) {
    state.selectedPcbId = null;
  }
  const activeMovingPcbId = state.tool.mode === "movingPcb" ? state.tool.pcbId : null;
  pcbListEl.replaceChildren();
  if (state.doc.pcbs.length === 0) {
    pcbListSection.style.display = "none";
    pcbInspectorSection.style.display = "none";
    return;
  }
  pcbListSection.style.display = "flex";
  for (const pcb of state.doc.pcbs) {
    const isSelected = pcb.id === state.selectedPcbId;
    const row = createListRow({
      title: pcb.name,
      meta: `${pcb.width} × ${pcb.depth} × ${pcb.height} mm`,
      tags: buildPcbRowTags(pcb),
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
          if (state.hoveredPcbId === pcb.id) state.hoveredPcbId = null;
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

  const thickRow = document.createElement("div");
  thickRow.className = "row";
  const thickLabel = document.createElement("label");
  thickLabel.textContent = t("circuits.thickness");
  const thickInput = document.createElement("input");
  thickInput.type = "number";
  thickInput.min = "0.4";
  thickInput.max = "5";
  thickInput.step = "0.1";
  thickInput.value = String(getPcbThickness(selected));
  thickInput.style.width = "64px";
  thickInput.addEventListener("change", () => {
    const val = Number(thickInput.value);
    if (!Number.isFinite(val)) return;
    actions.dispatchProject(setPcbThickness(selected.id, val));
    actions.recomputeProposals(true);
  });
  const thickUnit = document.createElement("span");
  thickUnit.className = "hint";
  thickUnit.textContent = "mm";
  thickRow.append(thickLabel, thickInput, thickUnit);
  pcbInspectorEl.appendChild(thickRow);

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

  appendButtonColHeader(btnSection, selected.buttons);
  for (let i = 0; i < (selected.buttons?.length ?? 0); i++) {
    const b = selected.buttons![i];
    const row = document.createElement("div");
    row.style.display = "grid";
    row.style.gridTemplateColumns = BUTTON_GRID_COLS;
    row.style.alignItems = "center";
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
