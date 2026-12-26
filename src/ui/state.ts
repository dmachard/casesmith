import type * as THREE from "three";
import type { BoxAutoElement, EnclosureFeature, EnclosureModel, TextMode } from "../cad/enclosure/enclosure";
import type { TextAlign, TextFont } from "../cad/enclosure/strokeFont";
import type { PcbPlacement } from "../cad/pcb/pcbLayout";
import type { ObjBoundsInfo } from "../cad/importers/easyedaObj";
import {
  createDefaultProjectConfig,
  isVerticalPcbMount,
  type AutoElementEdits,
  type ProjectSnapshot,
  type SavedCustomItem,
  type SavedPcb3dSource,
} from "../cad/project/project";
import { ProjectStore, type ProjectCommand } from "../cad/project/projectStore";

export type LidViewMode = "closed" | "exploded" | "flat";

export type PlacingItem =
  | {
      kind: "hole";
      label: string;
      width: number;
      height: number;
      shape: "round" | "rect" | "slot";
      depth?: number;
      mode?: "cutout" | "pocket" | "emboss";
      side?: "inner" | "outer";
    }
  | {
      kind: "text";
      text: string;
      fontSize: number;
      width: number;
      height: number;
      rotation: number;
      align: TextAlign;
      mode: TextMode;
      font: TextFont;
    }
  | {
      kind: "svg";
      name: string;
      polygons: readonly (readonly (readonly number[])[])[];
      aspect: number;
      fillRule: "EvenOdd" | "NonZero";
      size: number;
      depth: number;
      width: number;
      height: number;
      rotation: number;
      mode: TextMode;
    }
  | {
      kind: "standoff";
      outerDiameter: number;
      holeDiameter: number;
      standoffHeight: number;
      side: "inner" | "outer";
      width: number;
      height: number;
    }
  | {
      kind: "screen-clamp";
      windowWidth: number;
      windowHeight: number;
      pcbWidth: number;
      pcbHeight: number;
      pcbThickness: number;
      pocketDepth: number;
      lipWidth: number;
      screwCount: 2 | 4;
      screwSize: "M1.7" | "M2" | "M2.5" | "M3";
      windowRadius?: number;
      windowChamfer?: number;
      windowMarginLeft?: number;
      windowMarginTop?: number;
      frameStyle?: "full" | "sides" | "corners";
      rotation: number;
      width: number;
      height: number;
    }
  | {
      kind: "sma-bracket";
      width: number;
      height: number;
      depth: number;
      thickness: number;
      holeDiameter: number;
      cableHoleDiameter: number;
    };

export type PlacingEditSource =
  | { kind: "custom"; backup: SavedCustomItem }
  | { kind: "autoPort"; backup: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }> }
  | null;

export type SelectionState =
  { kind: "none" } | { kind: "pcb"; id: string } | { kind: "custom"; id: string } | { kind: "boxElem"; id: string };

export interface PcbDragState {
  startHitX: number;
  startHitY: number;
  startPlX: number;
  startPlY: number;
  zPlane: number;
  curDx: number;
  curDy: number;
}

export interface MovingRibState {
  id: string;
  axis: "x" | "y" | "xy" | "xz" | "yz";
  el: BoxAutoElement;
  curX: number;
  curY: number;
  curZ: number;
}

export type ToolState =
  | { mode: "idle" }
  | { mode: "placing"; item: PlacingItem; editing: PlacingEditSource }
  | { mode: "movingPcb"; pcbId: string; drag: PcbDragState | null }
  | ({ mode: "movingRib" } & MovingRibState)
  | { mode: "measuring"; ptA: THREE.Vector3 | null; ptB: THREE.Vector3 | null };

export interface ToolTransitionEvent {
  prev: ToolState;
  next: ToolState;
  restoredBackup: PlacingEditSource;
}

type ToolChangeListener = (event: ToolTransitionEvent) => void;

const toolListeners = new Set<ToolChangeListener>();

function notifyToolChange(event: ToolTransitionEvent): void {
  for (const listener of toolListeners) listener(event);
}

export const projectStore = new ProjectStore(createDefaultProjectConfig());

projectStore.subscribe((doc) => {
  const activeTool = state.tool;
  if (
    activeTool.mode === "movingPcb" &&
    (!doc.pcbs.some((pcb) => pcb.id === activeTool.pcbId) || isVerticalPcbMount(doc))
  ) {
    cancelActiveTool();
  }
});

/** Shared runtime state; `doc` is an immutable ProjectConfig snapshot. */
export const state = {
  // --- Document: circuits & enclosure parameters (serialized in project) ---
  get doc(): ProjectSnapshot {
    return projectStore.getSnapshot();
  },
  pcbSeq: 0,
  customHoleSeq: 0,
  loadedPcb3dMap: new Map<string, { group: THREE.Group; info: ObjBoundsInfo; alignedToJson: boolean }>(),
  loadedPcb3dSources: new Map<string, SavedPcb3dSource>(),
  get hasImportedPcb(): boolean {
    return projectStore.getSnapshot().pcbs.length > 0;
  },

  // --- Derived model (applied proposal) ---
  activePlacements: [] as PcbPlacement[],
  model: {
    width: 60,
    depth: 40,
    height: 20,
    hollow: true,
    wallThickness: 2,
    floorThickness: 2,
    cornerRadius: 3,
    lidClosure: "snap",
    features: [],
  } as EnclosureModel,

  // --- Selection & active 3D tool ---
  selection: { kind: "none" } as SelectionState,
  get selectedPcbId(): string | null {
    return this.selection.kind === "pcb" ? this.selection.id : null;
  },
  get selectedCustomId(): string | null {
    return this.selection.kind === "custom" ? this.selection.id : null;
  },
  get selectedBoxElemId(): string | null {
    return this.selection.kind === "boxElem" ? this.selection.id : null;
  },
  hoveredPcbId: null as string | null,
  tool: { mode: "idle" } as ToolState,
  currentTextAlign: "center" as TextAlign,
  currentTextMode: "engrave" as TextMode,
  currentTextFont: "inter" as TextFont,

  // --- Display ---
  showLid: true,
  showPcb: true,
  showLidScreenFrames: true,
  showWallScreenFrames: true,
  showButtons: true,
  showScrews: true,
  showInserts: true,
  showFeet: true,
  showDin: true,
  lidViewMode: "exploded" as LidViewMode,
  get lidExploded(): boolean {
    return this.lidViewMode === "exploded";
  },
  stackPreviewCount: 0 as 0 | 1 | 2,
  editMode3d: false,
  needsCameraFit: true,
};

export const hasActiveEnclosure = (): boolean => state.doc.pcbs.length > 0 || state.doc.freeBox;

/** Returns a mutable deep clone of `state.doc.autoElementEdits` for constructing update commands. */
export function snapshotAutoElementEdits(): AutoElementEdits {
  return structuredClone(state.doc.autoElementEdits) as AutoElementEdits;
}

/** Subscribes to discrete 3D tool mode transitions (`idle`, `placing`, `movingPcb`, `movingRib`, `measuring`). */
export function onToolChange(listener: ToolChangeListener): () => void {
  toolListeners.add(listener);
  return () => toolListeners.delete(listener);
}

function restoreDetachedEditBackup(tool: ToolState, shouldRestore: boolean): PlacingEditSource {
  if (!shouldRestore || tool.mode !== "placing" || !tool.editing) return null;
  const feature = tool.editing.kind === "custom" ? tool.editing.backup.feature : tool.editing.backup;
  if (!state.model.features.some((existing) => existing.id === feature.id)) {
    state.model.features.push(feature);
  }
  return tool.editing;
}

/** Selects a PCB (or clears selection when `id` is null). */
export function selectPcb(id: string | null): void {
  state.selection = id ? { kind: "pcb", id } : { kind: "none" };
}

/** Selects a custom cutout/text item (or clears selection when `id` is null). */
export function selectCustom(id: string | null): void {
  state.selection = id ? { kind: "custom", id } : { kind: "none" };
}

/** Selects an automatic box/lid element or port (or clears selection when `id` is null). */
export function selectBoxElem(id: string | null): void {
  state.selection = id ? { kind: "boxElem", id } : { kind: "none" };
}

/** Clears any active PCB, custom item, or box/lid element selection. */
export function clearSelection(): void {
  state.selection = { kind: "none" };
}

/** Exits any active 3D tool back to `idle`, optionally restoring an uncommitted edited cutout/port. */
export function cancelActiveTool(opts?: { restoreBackup?: boolean }): ToolTransitionEvent {
  const restoreBackup = opts?.restoreBackup ?? true;
  const prev = state.tool;
  if (prev.mode === "idle") return { prev, next: prev, restoredBackup: null };

  const restoredBackup = restoreDetachedEditBackup(prev, restoreBackup);
  const next: ToolState = { mode: "idle" };
  state.tool = next;
  const event = { prev, next, restoredBackup };
  notifyToolChange(event);
  return event;
}

/** Enters 3D hole/text placement mode, detaching `editing.backup` from `state.model.features` when relocating an existing item. */
export function enterPlacingTool(item: PlacingItem, editing: PlacingEditSource = null): ToolTransitionEvent {
  const prev = state.tool;
  const restoredBackup = restoreDetachedEditBackup(prev, true);
  if (editing) {
    const targetId = editing.backup.id;
    state.model.features = state.model.features.filter((f) => f.id !== targetId);
  }
  const next: ToolState = { mode: "placing", item, editing };
  state.tool = next;
  const event = { prev, next, restoredBackup };
  notifyToolChange(event);
  return event;
}

/** Updates the active `PlacingItem` in-place (e.g. rotation or live text input) while preserving any `editing` backup. */
export function updatePlacingItem(item: PlacingItem): boolean {
  if (state.tool.mode !== "placing") return false;
  const prev = state.tool;
  const next: ToolState = { mode: "placing", item, editing: prev.editing };
  state.tool = next;
  notifyToolChange({ prev, next, restoredBackup: null });
  return true;
}

/** Rotates the active rectangular/slot cutout or text placement by 90°, preserving any active edit backup. */
export function rotateToolPlacement(): PlacingItem | null {
  if (state.tool.mode !== "placing") return null;
  const cur = state.tool.item;
  if (cur.kind === "hole" && (cur.shape === "rect" || cur.shape === "slot")) {
    const rotated: PlacingItem = { ...cur, width: cur.height, height: cur.width };
    updatePlacingItem(rotated);
    return rotated;
  }
  if (cur.kind === "text" || cur.kind === "svg" || cur.kind === "screen-clamp") {
    const rotated: PlacingItem = {
      ...cur,
      width: cur.height,
      height: cur.width,
      rotation: (cur.rotation + 90) % 360,
    };
    updatePlacingItem(rotated);
    return rotated;
  }
  return null;
}

/** Enters (or exits when `pcbId` is null/invalid) 3D PCB drag mode. */
export function enterMovingPcbTool(pcbId: string | null): boolean {
  if (!pcbId || !state.doc.pcbs.some((pcb) => pcb.id === pcbId) || isVerticalPcbMount(state.doc)) {
    if (state.tool.mode === "movingPcb") cancelActiveTool();
    return false;
  }
  const prev = state.tool;
  const restoredBackup = restoreDetachedEditBackup(prev, true);
  selectPcb(pcbId);
  const next: ToolState = { mode: "movingPcb", pcbId, drag: null };
  state.tool = next;
  notifyToolChange({ prev, next, restoredBackup });
  return true;
}

/** Begins an active pointer drag gesture while in `movingPcb` mode. */
export function startPcbDrag(drag: PcbDragState): boolean {
  if (state.tool.mode !== "movingPcb") return false;
  state.tool = { ...state.tool, drag };
  return true;
}

/** Updates the live X/Y drag delta of an active PCB drag gesture. */
export function updatePcbDragOffset(curDx: number, curDy: number): void {
  if (state.tool.mode !== "movingPcb" || !state.tool.drag) return;
  state.tool.drag.curDx = curDx;
  state.tool.drag.curDy = curDy;
}

/** Finishes an active pointer drag gesture while staying in `movingPcb` mode, returning the final drag state. */
export function endPcbDrag(): { pcbId: string; drag: PcbDragState } | null {
  if (state.tool.mode !== "movingPcb" || !state.tool.drag) return null;
  const { pcbId, drag } = state.tool;
  state.tool = { mode: "movingPcb", pcbId, drag: null };
  return { pcbId, drag };
}

/** Enters (or exits when `el` is null) 3D rib/screw/vent repositioning mode. */
export function enterMovingRibTool(el: BoxAutoElement | null, axis: MovingRibState["axis"] = "x"): boolean {
  if (!el) {
    if (state.tool.mode === "movingRib") cancelActiveTool();
    return false;
  }
  const prev = state.tool;
  const restoredBackup = restoreDetachedEditBackup(prev, true);
  selectBoxElem(el.id);
  const next: ToolState = {
    mode: "movingRib",
    id: el.id,
    axis,
    el,
    curX: el.box.cx,
    curY: el.box.cy,
    curZ: el.box.z0 + el.box.h / 2,
  };
  state.tool = next;
  notifyToolChange({ prev, next, restoredBackup });
  return true;
}

/** Updates the live X/Y/Z preview coordinates of the currently moved rib/screw/vent. */
export function updateMovingRibPos(curX: number, curY: number, curZ?: number): void {
  if (state.tool.mode !== "movingRib") return;
  state.tool.curX = curX;
  state.tool.curY = curY;
  if (curZ !== undefined) state.tool.curZ = curZ;
}

/** Enters (or exits when `active` is false) interactive 3D ruler measurement mode. */
export function enterMeasureTool(active = true): boolean {
  if (!active) {
    if (state.tool.mode === "measuring") cancelActiveTool();
    return false;
  }
  const prev = state.tool;
  const restoredBackup = restoreDetachedEditBackup(prev, true);
  const next: ToolState = { mode: "measuring", ptA: null, ptB: null };
  state.tool = next;
  notifyToolChange({ prev, next, restoredBackup });
  return true;
}

/** Records a snapped 3D measurement endpoint (`ptA` first, then `ptB`, cycling back to a new `ptA` on the 3rd click). */
export function recordMeasurePoint(pt: THREE.Vector3): { ptA: THREE.Vector3; ptB: THREE.Vector3 | null } | null {
  if (state.tool.mode !== "measuring") return null;
  if (!state.tool.ptA || state.tool.ptB) {
    state.tool = { mode: "measuring", ptA: pt, ptB: null };
  } else {
    state.tool = { mode: "measuring", ptA: state.tool.ptA, ptB: pt };
  }
  return { ptA: state.tool.ptA!, ptB: state.tool.ptB };
}

/** Dispatches a named project command through `projectStore`. */
export function dispatchProject(command: ProjectCommand): boolean {
  return projectStore.dispatch(command);
}

/** Undoes the last project command after cancelling any active 3D tool and clearing selection. */
export function undoProject(): boolean {
  if (!projectStore.canUndo) return false;
  cancelActiveTool({ restoreBackup: true });
  clearSelection();
  return projectStore.undo();
}

/** Redoes the next project command after cancelling any active 3D tool and clearing selection. */
export function redoProject(): boolean {
  if (!projectStore.canRedo) return false;
  cancelActiveTool({ restoreBackup: true });
  clearSelection();
  return projectStore.redo();
}

/** Subscribes to undo/redo availability changes on `projectStore`. */
export function subscribeProjectHistory(listener: (canUndo: boolean, canRedo: boolean) => void): () => void {
  return projectStore.subscribe((_doc, canUndo, canRedo) => listener(canUndo, canRedo));
}

/** Returns persisted locked dimension keys for an auto element or auto port. */
export function getLockedAutoDims(id: string): readonly string[] | undefined {
  return state.doc.autoElementEdits.lockedAutoDims?.[id];
}
