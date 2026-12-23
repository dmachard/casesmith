import type { BoxAutoElement } from "../cad/enclosure/enclosure";
import type { PcbSpec } from "../cad/pcb/pcbTransform";
import type { ProjectCommand } from "../cad/project/projectStore";
import type { SavedCustomItem } from "../cad/project/project";
import type { PlacingItem } from "./state";

/** Coordination actions defined in main.ts and called by UI modules (avoids circular imports). */
export interface MainActions {
  dispatchProject(command: ProjectCommand): boolean;
  importPcbSpec(pcb: PcbSpec, appendMode: boolean, statusText: string): void;
  undoProject(): boolean;
  redoProject(): boolean;
  subscribeProjectHistory(listener: (canUndo: boolean, canRedo: boolean) => void): () => void;
  rebuild3D(): void;
  recomputeProposals(autoApply: boolean): void;
  setPlacingHole(next: PlacingItem | null, restoreBackupOnCancel?: boolean): void;
  startEditingItem(item: SavedCustomItem): void;
  setMovingRib(el: BoxAutoElement | null): void;
  setEditMode3d?(active: boolean): void;
  refreshCustomHighlight(): void;
  setMeasureMode(active: boolean): void;
  hidePlacementGuides(): void;
  refreshPcbPreviewGroup(): void;
  refreshStackPreview(): void;
  syncScreenFramesVisibility?(): void;
  evictPcb3dCache(id: string): void;
  setOrbitEnabled(enabled: boolean): void;
  setCanvasCursor(cursor: string): void;
}

export const actions = {} as MainActions;

/** Binds the composition-root `MainActions` implementation into the shared `actions` facade at startup. */
export function registerActions(impl: MainActions): void {
  Object.assign(actions, impl);
}
