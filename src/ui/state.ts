import type * as THREE from "three";
import type { BoxAutoElement, EnclosureFeature, EnclosureModel } from "../cad/enclosure";
import type { TextAlign } from "../cad/strokeFont";
import type { PcbPlacement } from "../cad/pcbLayout";
import type { ObjBoundsInfo } from "../cad/easyedaObj";
import {
  createDefaultProjectConfig,
  createEmptyAutoElementEdits,
  type AutoElementEdits,
  type SavedCustomItem,
  type SavedPcb3dSource,
} from "../cad/project";

export type PlacingItem =
  | { kind: "hole"; label: string; width: number; height: number; shape: "round" | "rect" | "slot" }
  | { kind: "text"; text: string; fontSize: number; width: number; height: number; rotation: number; align: TextAlign };

/** Single mutable application state (singleton shared across UI modules). */
export const state = {
  // --- Document: circuits & enclosure parameters (serialized in project) ---
  doc: createDefaultProjectConfig(),
  pcbSeq: 0,
  customHoleSeq: 0,
  loadedPcb3dMap: new Map<string, { group: THREE.Group; info: ObjBoundsInfo; alignedToJson: boolean }>(),
  loadedPcb3dSources: new Map<string, SavedPcb3dSource>(),
  hasImportedEasyEda: false,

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
  suppressedAutoIds: new Set<string>(),
  autoFeatureOverrides: new Map<string, EnclosureFeature>(),
  autoRibPosOverrides: new Map<string, number>(),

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
  lidVisualOffset: { x: 0, y: 0 },

  // --- Three.js scene objects ---
  sceneGroup: null as THREE.Group | null,
  boxMeshObj: null as THREE.Mesh | null,
  lidMeshObj: null as THREE.Mesh | null,
  lidGroupObj: null as THREE.Group | null,
  dinGroupObj: null as THREE.Group | null,
  lidGuidesGroupObj: null as THREE.Group | null,
  pcbGroupObj: null as THREE.Group | null,
  pcbVisualGroups: new Map<string, THREE.Group>(),
};

export const hasActiveEnclosure = (): boolean => state.doc.pcbs.length > 0 || state.doc.freeBox;

export function applyAutoElementEdits(edits: AutoElementEdits): void {
  state.suppressedAutoIds = new Set(edits.suppressedIds);
  state.autoFeatureOverrides = new Map(
    Object.entries(edits.featureOverrides).map(([id, feature]) => [id, structuredClone(feature)]),
  );
  state.autoRibPosOverrides = new Map(Object.entries(edits.ribPositionOverrides));
  state.doc.autoElementEdits = structuredClone(edits);
}

export function clearAutoElementEdits(): void {
  state.suppressedAutoIds.clear();
  state.autoFeatureOverrides.clear();
  state.autoRibPosOverrides.clear();
  state.doc.autoElementEdits = createEmptyAutoElementEdits();
  state.model.excludedElementIds = undefined;
  state.model.elementPositionOverrides = undefined;
}

export function snapshotAutoElementEdits(): AutoElementEdits {
  const edits = {
    suppressedIds: [...state.suppressedAutoIds],
    featureOverrides: Object.fromEntries(
      [...state.autoFeatureOverrides].map(([id, feature]) => [id, structuredClone(feature)]),
    ),
    ribPositionOverrides: Object.fromEntries(state.autoRibPosOverrides),
  };
  state.doc.autoElementEdits = edits;
  return edits;
}
