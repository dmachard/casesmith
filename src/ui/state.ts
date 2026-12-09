import type * as THREE from "three";
import type { BoxAutoElement, EnclosureFeature, EnclosureModel } from "../cad/enclosure/enclosure";
import type { TextAlign } from "../cad/enclosure/strokeFont";
import type { PcbPlacement } from "../cad/pcb/pcbLayout";
import type { ObjBoundsInfo } from "../cad/importers/easyedaObj";
import {
  createDefaultProjectConfig,
  type AutoElementEdits,
  type ProjectSnapshot,
  type SavedCustomItem,
  type SavedPcb3dSource,
} from "../cad/project/project";
import { ProjectStore } from "../cad/project/projectStore";

export type PlacingItem =
  | { kind: "hole"; label: string; width: number; height: number; shape: "round" | "rect" | "slot" }
  | { kind: "text"; text: string; fontSize: number; width: number; height: number; rotation: number; align: TextAlign };

export const projectStore = new ProjectStore(createDefaultProjectConfig());

let suppressedAutoIds = new Set<string>();
let autoFeatureOverrides = new Map<string, EnclosureFeature>();
let autoRibPosOverrides = new Map<string, number>();

projectStore.subscribe((doc) => {
  suppressedAutoIds = new Set(doc.autoElementEdits.suppressedIds);
  autoFeatureOverrides = new Map(
    Object.entries(doc.autoElementEdits.featureOverrides).map(([id, feature]) => [id, structuredClone(feature)]),
  );
  autoRibPosOverrides = new Map(Object.entries(doc.autoElementEdits.ribPositionOverrides));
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
  hasImportedPcb: false,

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

  // --- Auto elements: user overrides ---
  get suppressedAutoIds(): ReadonlySet<string> {
    return suppressedAutoIds;
  },
  get autoFeatureOverrides(): ReadonlyMap<string, EnclosureFeature> {
    return autoFeatureOverrides;
  },
  get autoRibPosOverrides(): ReadonlyMap<string, number> {
    return autoRibPosOverrides;
  },

  // --- Selection & editing ---
  selectedPcbId: null as string | null,
  movingPcbId: null as string | null,
  pcbDrag: null as {
    pcbId: string;
    startHitX: number;
    startHitY: number;
    startPlX: number;
    startPlY: number;
    zPlane: number;
    curDx: number;
    curDy: number;
  } | null,
  selectedCustomId: null as string | null,
  editingBackup: null as SavedCustomItem | null,
  selectedBoxElemId: null as string | null,
  editingAutoPortBackup: null as EnclosureFeature | null,
  movingRib: null as { id: string; axis: "x" | "y" | "xy"; el: BoxAutoElement; curX: number; curY: number } | null,
  placingHole: null as PlacingItem | null,
  currentTextAlign: "center" as TextAlign,
  measureActive: false,
  measurePtA: null as THREE.Vector3 | null,
  measurePtB: null as THREE.Vector3 | null,
  pointerDownXY: null as [number, number] | null,

  // --- Display ---
  showLid: true,
  showPcb: true,
  lidExploded: true,
};

export const hasActiveEnclosure = (): boolean => state.doc.pcbs.length > 0 || state.doc.freeBox;

/** Returns a mutable deep clone of `state.doc.autoElementEdits` for constructing update commands. */
export function snapshotAutoElementEdits(): AutoElementEdits {
  return structuredClone(state.doc.autoElementEdits) as AutoElementEdits;
}
