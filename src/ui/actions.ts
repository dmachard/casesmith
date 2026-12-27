import type { BoxAutoElement } from "../cad/enclosure/enclosureTypes";
import type { PcbSpec } from "../cad/pcb/pcbTransform";
import type { SavedCustomItem } from "../cad/project/project";
import type { PlacingItem } from "./state";

/** Coordination actions defined in main.ts and called by UI modules (avoids circular imports). */
export interface MainActions {
  importPcbSpec(pcb: PcbSpec, appendMode: boolean, statusText: string): void;
  setPlacingHole(next: PlacingItem | null, restoreBackupOnCancel?: boolean): void;
  startEditingItem(item: SavedCustomItem): void;
  setMovingRib(el: BoxAutoElement | null): void;
  setEditMode3d?(active: boolean): void;
  refreshCustomHighlight(): void;
  setMeasureMode(active: boolean): void;
  hidePlacementGuides(): void;
  refreshPcbPreviewGroup(): void;
  refreshStackPreview(): void;
  evictPcb3dCache(id: string): void;
  setOrbitEnabled(enabled: boolean): void;
  setCanvasCursor(cursor: string): void;
  renderCustomHoles(): void;
  renderBoxElements(): void;
  renderPcbList(): void;
  rotateMovingPcb(): void;
  setMovingPcb(id: string | null): void;
}

const actionTarget = {} as MainActions;

/** Shared facade populated by `registerActions`; throws explicitly on unregistered required calls. */
export const actions = new Proxy(actionTarget, {
  get(target, prop, receiver) {
    if (prop in target) return Reflect.get(target, prop, receiver);
    if (typeof prop === "string" && prop !== "setEditMode3d") {
      throw new Error(`actions.${prop} called before registerActions()`);
    }
    return undefined;
  },
});

/** Binds the composition-root `MainActions` implementation into the shared `actions` facade at startup. */
export function registerActions(impl: MainActions): void {
  Object.assign(actionTarget, impl);
}
