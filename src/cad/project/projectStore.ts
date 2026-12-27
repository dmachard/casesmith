import type { EnclosureFeature } from "../enclosure/enclosureTypes";
import type { PcbButton } from "../importers/pcbImport";
import { computeAutoRoundFlat, flipPcbSpecX, rotatePcbSpec90, type CornerStyle, type PcbSpec } from "../pcb/pcbLayout";
import { orientPcbForAppend } from "../pcb/pcbTransform";
import {
  clonePcbSpec,
  createEmptyAutoElementEdits,
  normalizeProjectLid,
  type ProjectConfig,
  type ProjectSnapshot,
  type SavedCustomItem,
} from "./project";

export interface ProjectCommand {
  label: string;
  reduce: (project: ProjectSnapshot) => ProjectSnapshot;
}

export type BoxConfigPatch = Partial<Omit<ProjectConfig, "pcbs" | "customHoles" | "autoElementEdits">>;

type StoreListener = (project: ProjectSnapshot, canUndo: boolean, canRedo: boolean) => void;

const HISTORY_LIMIT = 100;

function areEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length) return false;

  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) =>
        Object.hasOwn(right, key) &&
        areEqual((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
    )
  );
}

function freezeProject<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeProject(child);
    if (!Object.isFrozen(value)) Object.freeze(value);
  }
  return value;
}

export class ProjectStore {
  private current: ProjectSnapshot;
  private readonly past: ProjectSnapshot[] = [];
  private readonly future: ProjectSnapshot[] = [];
  private readonly listeners = new Set<StoreListener>();

  constructor(initial: ProjectConfig) {
    this.current = freezeProject(normalizeProjectLid(structuredClone(initial)));
  }

  getSnapshot(): ProjectSnapshot {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  referencesPcb(id: string): boolean {
    const snapshotContainsPcb = (project: ProjectSnapshot) => project.pcbs.some((pcb) => pcb.id === id);
    return (
      snapshotContainsPcb(this.current) || this.past.some(snapshotContainsPcb) || this.future.some(snapshotContainsPcb)
    );
  }

  dispatch(command: ProjectCommand): boolean {
    const next = normalizeProjectLid(command.reduce(this.current));
    if (areEqual(next, this.current)) return false;

    this.past.push(this.current);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.current = freezeProject(next);
    this.future.length = 0;
    this.notify();
    return true;
  }

  undo(): boolean {
    const previous = this.past.pop();
    if (!previous) return false;

    this.future.push(this.current);
    this.current = previous;
    this.notify();
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (!next) return false;

    this.past.push(this.current);
    this.current = next;
    this.notify();
    return true;
  }

  replace(project: ProjectConfig): void {
    this.current = freezeProject(normalizeProjectLid(structuredClone(project)));
    this.past.length = 0;
    this.future.length = 0;
    this.notify();
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener(this.current, this.canUndo, this.canRedo);
  }
}

const roundTenth = (value: number): number => Math.round(value * 10) / 10;

/** Returns `true` when an automatic element or rib-override key belongs to the lid assembly. */
export function isLidAutoElementId(id: string): boolean {
  return (
    id === "vent_lid" ||
    id.startsWith("vent_lid_") ||
    id.startsWith("lid_screw_") ||
    id.startsWith("lid_slide_lock") ||
    id.startsWith("lid_btn_")
  );
}

/** Updates scalar or boolean enclosure settings on `ProjectConfig`. */
export function patchBoxConfig(label: string, patch: BoxConfigPatch): ProjectCommand {
  return {
    label,
    reduce: (doc) => {
      if (patch.dividers === true && !doc.dividers) {
        const edits = doc.autoElementEdits;
        const nextSuppressed = edits.suppressedIds.filter((id) => !id.startsWith("div_"));
        const nextPos = Object.fromEntries(
          Object.entries(edits.ribPositionOverrides).filter(([id]) => !id.startsWith("div_")),
        );
        return {
          ...doc,
          ...patch,
          autoElementEdits: {
            ...edits,
            suppressedIds: nextSuppressed,
            ribPositionOverrides: nextPos,
          },
        };
      }
      return { ...doc, ...patch };
    },
  };
}

/** Enables or disables the lid gasket groove, enforcing a minimum 3 mm wall thickness when enabled. */
export function setGasketGroove(enabled: boolean, label = "Toggle gasket groove"): ProjectCommand {
  return {
    label,
    reduce: (doc) => ({
      ...doc,
      gasketGroove: enabled,
      wallThickness: enabled && doc.wallThickness < 3 ? 3 : doc.wallThickness,
    }),
  };
}

/** Removes or disables an automatic enclosure element uniformly across UI panel actions and keyboard Delete. */
export function removeAutoElement(id: string, label = "Delete element"): ProjectCommand {
  if (id === "__handles__") return patchBoxConfig("Disable handles", { handles: false });
  if (id === "__tabs__") return patchBoxConfig("Disable mounting tabs", { mountingTabs: false });
  if (id === "__feet__") return patchBoxConfig("Disable snap-in feet", { feet: false });
  if (id === "__hinges__") return patchBoxConfig("Disable lid hinge", { lidStyle: "open" });
  if (id === "__din__") return patchBoxConfig("Disable DIN rail clip", { dinRailClip: false });
  if (id === "__keyhole__") return patchBoxConfig("Disable keyhole mounts", { keyholeMounts: false });
  if (id === "__latches__") return patchBoxConfig("Disable snap latches", { snapLatches: false });
  if (id === "__gasket__") return setGasketGroove(false, "Disable gasket groove");
  return suppressAutoElement(id, label);
}

/** Changes the enclosure corner profile and resets `cornerSize` to the new profile's geometric default. */
export function setCornerStyle(cornerStyle: CornerStyle): ProjectCommand {
  return {
    label: "Change corner style",
    reduce: (doc) => ({ ...doc, cornerStyle, cornerSize: undefined }),
  };
}

/** Appends an imported PCB or replaces all PCBs (clearing stale automatic-element overrides on replace). */
export function importPcb(pcb: PcbSpec, appendMode: boolean): ProjectCommand {
  const cloned = structuredClone(pcb);
  return {
    label: appendMode ? "Import PCB" : "Replace imported PCBs",
    reduce: (doc) => {
      const appended =
        doc.pcbs.length > 0 ? orientPcbForAppend(structuredClone(cloned), doc.multiLayout) : structuredClone(cloned);
      const nextPcbs = appendMode ? [...doc.pcbs, appended] : [structuredClone(cloned)];
      const autoFlat =
        doc.boxForm === "round" && doc.cylinderFlatSides.length === 0
          ? computeAutoRoundFlat(nextPcbs.map(clonePcbSpec), doc.multiLayout, doc.lidStyle, doc.wallThickness)
          : null;
      return {
        ...doc,
        pcbs: nextPcbs,
        autoElementEdits: appendMode ? doc.autoElementEdits : createEmptyAutoElementEdits(),
        ...(autoFlat ? { cylinderFlatSides: autoFlat.sides, cylinderFlatDepth: autoFlat.depth } : {}),
      };
    },
  };
}

/** Removes a PCB from the project by ID (restoring free-box mode when the last PCB is removed). */
export function deletePcb(pcbId: string): ProjectCommand {
  return {
    label: "Delete PCB",
    reduce: (doc) => {
      const nextPcbs = doc.pcbs.filter((pcb) => pcb.id !== pcbId);
      return nextPcbs.length === 0 ? { ...doc, pcbs: nextPcbs, freeBox: true } : { ...doc, pcbs: nextPcbs };
    },
  };
}

/** Renames a PCB (trimmed; ignores empty names). */
export function renamePcb(pcbId: string, name: string): ProjectCommand {
  const trimmed = name.trim();
  return {
    label: "Rename PCB",
    reduce: (doc) =>
      !trimmed
        ? doc
        : {
            ...doc,
            pcbs: doc.pcbs.map((pcb) => (pcb.id === pcbId ? { ...pcb, name: trimmed } : pcb)),
          },
  };
}

/** Rotates a PCB by 90° around its center, optionally committing an in-flight manual drag position first. */
export function rotatePcb(pcbId: string, manualPos?: { x: number; y: number } | null): ProjectCommand {
  const roundedPos = manualPos ? { x: roundTenth(manualPos.x), y: roundTenth(manualPos.y) } : null;
  return {
    label: "Rotate PCB",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((pcb) => {
        if (pcb.id !== pcbId) return pcb;
        const base = roundedPos ? { ...pcb, manualPos: roundedPos } : pcb;
        return rotatePcbSpec90(clonePcbSpec(base));
      }),
    }),
  };
}

/** Mirrors a PCB across its X axis (top/bottom face flip). */
export function flipPcb(pcbId: string): ProjectCommand {
  return {
    label: "Flip PCB",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((pcb) => (pcb.id === pcbId ? flipPcbSpecX(clonePcbSpec(pcb)) : pcb)),
    }),
  };
}

/** Sets a PCB's manual 2D placement coordinates (rounded to 0.1 mm). */
export function movePcb(pcbId: string, pos: { x: number; y: number }): ProjectCommand {
  const nextPos = { x: roundTenth(pos.x), y: roundTenth(pos.y) };
  return {
    label: "Move PCB",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((pcb) => (pcb.id === pcbId ? { ...pcb, manualPos: nextPos } : pcb)),
    }),
  };
}

/** Clears a PCB's manual position override so automatic layout applies again. */
export function resetPcbPosition(pcbId: string): ProjectCommand {
  return {
    label: "Reset PCB position",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((pcb) => (pcb.id === pcbId ? { ...pcb, manualPos: undefined } : pcb)),
    }),
  };
}

/** Appends a push-button to a PCB's button list. */
export function addPcbButton(pcbId: string, button: PcbButton): ProjectCommand {
  const saved = structuredClone(button);
  return {
    label: "Add PCB push button",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((pcb) =>
        pcb.id === pcbId ? { ...pcb, buttons: [...(pcb.buttons ?? []), structuredClone(saved)] } : pcb,
      ),
    }),
  };
}

/** Updates fields of a specific push-button on a PCB by index. */
export function updatePcbButton(pcbId: string, index: number, patch: Partial<PcbButton>): ProjectCommand {
  const savedPatch = structuredClone(patch);
  return {
    label: "Edit PCB push button",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((pcb) => {
        if (pcb.id !== pcbId || !pcb.buttons || index < 0 || index >= pcb.buttons.length) return pcb;
        return {
          ...pcb,
          buttons: pcb.buttons.map((b, i) => (i === index ? { ...b, ...savedPatch } : b)),
        };
      }),
    }),
  };
}

/** Removes a push-button from a PCB by index. */
export function deletePcbButton(pcbId: string, index: number): ProjectCommand {
  return {
    label: "Delete PCB push button",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((pcb) => {
        if (pcb.id !== pcbId || !pcb.buttons || index < 0 || index >= pcb.buttons.length) return pcb;
        const nextButtons = pcb.buttons.filter((_, i) => i !== index);
        return { ...pcb, buttons: nextButtons.length > 0 ? nextButtons : [] };
      }),
    }),
  };
}

/** Adds a new user-placed cutout/text item or replaces an existing one with the same ID. */
export function upsertCustomFeature(item: SavedCustomItem, label = "Edit custom feature"): ProjectCommand {
  const saved = structuredClone(item);
  return {
    label,
    reduce: (doc) => {
      const nextItem = structuredClone(saved);
      const exists = doc.customHoles.some((hole) => hole.id === nextItem.id);
      return {
        ...doc,
        customHoles: exists
          ? doc.customHoles.map((hole) => (hole.id === nextItem.id ? nextItem : hole))
          : [...doc.customHoles, nextItem],
      };
    },
  };
}

/** Deletes a user-placed cutout/text item by ID. */
export function deleteCustomFeature(id: string): ProjectCommand {
  return {
    label: "Delete custom feature",
    reduce: (doc) => ({ ...doc, customHoles: doc.customHoles.filter((hole) => hole.id !== id) }),
  };
}

/** Stores a geometry/position override for an auto-generated port and unsuppresses it if previously deleted. */
export function setAutoPortOverride(
  id: string,
  feature: EnclosureFeature,
  label = "Edit automatic port",
): ProjectCommand {
  const cloned = structuredClone(feature);
  return {
    label,
    reduce: (doc) => ({
      ...doc,
      autoElementEdits: {
        ...doc.autoElementEdits,
        suppressedIds: doc.autoElementEdits.suppressedIds.filter((suppressedId) => suppressedId !== id),
        featureOverrides: {
          ...doc.autoElementEdits.featureOverrides,
          [id]: structuredClone(cloned),
        },
      },
    }),
  };
}

/** Suppresses an automatic port or structural element and drops any stale feature override for that ID. */
export function suppressAutoElement(id: string, label = "Delete automatic element"): ProjectCommand {
  return {
    label,
    reduce: (doc) => {
      const featureOverrides = { ...doc.autoElementEdits.featureOverrides };
      delete featureOverrides[id];
      return {
        ...doc,
        autoElementEdits: {
          ...doc.autoElementEdits,
          suppressedIds: [...new Set([...doc.autoElementEdits.suppressedIds, id])],
          featureOverrides,
        },
      };
    },
  };
}

/** Merges rounded (0.1 mm) coordinate overrides for movable ribs, lid screws, or lid vents. */
export function moveAutoElement(positions: Record<string, number>): ProjectCommand {
  const rounded = Object.fromEntries(Object.entries(positions).map(([key, val]) => [key, roundTenth(val)]));
  return {
    label: "Move automatic element",
    reduce: (doc) => ({
      ...doc,
      autoElementEdits: {
        ...doc.autoElementEdits,
        ribPositionOverrides: { ...doc.autoElementEdits.ribPositionOverrides, ...rounded },
      },
    }),
  };
}

/** Merges a rounded (0.1 mm) per-element size override (e.g. unlinked foot diameter). */
export function setAutoElementSizeOverride(id: string, value: number): ProjectCommand {
  return {
    label: "Resize automatic element",
    reduce: (doc) => ({
      ...doc,
      autoElementEdits: {
        ...doc.autoElementEdits,
        sizeOverrides: { ...(doc.autoElementEdits.sizeOverrides ?? {}), [id]: roundTenth(value) },
      },
    }),
  };
}

/** Toggles a persisted dimension lock key for an automatic element or auto port. */
export function toggleAutoElementLock(id: string, key: string): ProjectCommand {
  return {
    label: "Toggle auto dimension lock",
    reduce: (doc) => {
      const curMap = doc.autoElementEdits.lockedAutoDims ?? {};
      const curSet = new Set(curMap[id] ?? []);
      if (curSet.has(key)) curSet.delete(key);
      else curSet.add(key);
      const nextMap: Record<string, string[]> = Object.fromEntries(Object.entries(curMap).map(([k, v]) => [k, [...v]]));
      if (curSet.size > 0) nextMap[id] = Array.from(curSet);
      else delete nextMap[id];
      return {
        ...doc,
        autoElementEdits: {
          ...doc.autoElementEdits,
          lockedAutoDims: Object.keys(nextMap).length > 0 ? nextMap : undefined,
        },
      };
    },
  };
}

/** Restores all lid-specific automatic elements (screws, vents, slide lock, push buttons) without touching box overrides. */
export function resetLidAutoElements(): ProjectCommand {
  return {
    label: "Reset lid elements",
    reduce: (doc) => ({
      ...doc,
      autoElementEdits: {
        ...doc.autoElementEdits,
        suppressedIds: doc.autoElementEdits.suppressedIds.filter((id) => !isLidAutoElementId(id)),
        featureOverrides: Object.fromEntries(
          Object.entries(doc.autoElementEdits.featureOverrides).filter(([id]) => !isLidAutoElementId(id)),
        ),
        ribPositionOverrides: Object.fromEntries(
          Object.entries(doc.autoElementEdits.ribPositionOverrides).filter(([id]) => !isLidAutoElementId(id)),
        ),
      },
    }),
  };
}

/** Clears all automatic-element suppressions, port overrides, and rib position overrides. */
export function resetAllAutoElements(): ProjectCommand {
  return {
    label: "Reset automatic elements",
    reduce: (doc) => ({
      ...doc,
      autoElementEdits: createEmptyAutoElementEdits(),
    }),
  };
}
