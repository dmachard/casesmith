import { isFootElementId, isHandleElementId, isTabElementId } from "../cad/enclosure/enclosureElements";
import { getSlideEntryWall } from "../cad/enclosure/enclosureMetrics";
import type { BoxAutoElement, EnclosureFeature } from "../cad/enclosure/enclosureTypes";
import { t } from "./i18n";
import { enterPlacingTool, state } from "./state";

/** Returns `true` when an automatic box/lid element supports interactive 3D drag repositioning. */
export function isMovableRib(el: BoxAutoElement): boolean {
  if (el.kind === "rib") return !el.id.startsWith("gusset_");
  if (el.kind === "screw") return true;
  if (isHandleElementId(el.id) || isTabElementId(el.id) || isFootElementId(el.id)) return true;
  if (
    el.id === "vent_lid" ||
    el.id === "vent_front" ||
    el.id === "vent_back" ||
    el.id === "vent_left" ||
    el.id === "vent_right"
  ) {
    return true;
  }
  return false;
}

const EXACT_RIB_MOVE_AXIS: Record<string, "x" | "y" | "xy" | "xz" | "yz"> = {
  __handle_front__: "xz",
  __handle_back__: "xz",
  __handle_left__: "yz",
  __handle_right__: "yz",
  vent_lid: "xy",
  vent_front: "xz",
  vent_back: "xz",
  vent_left: "yz",
  vent_right: "yz",
};

const Y_AXIS_PREFIXES = ["rib_floor_x_", "rib_left_", "rib_right_", "div_y_"];

/** Returns the allowed drag axis(es) for an auto element ("x", "y", "xy", "xz", or "yz"). */
export function getRibMoveAxis(id: string): "x" | "y" | "xy" | "xz" | "yz" {
  const exact = EXACT_RIB_MOVE_AXIS[id];
  if (exact) return exact;
  if (id === "__handles__") {
    return state.model.handleStyle === "frontNotch" ? "x" : state.model.handlePlacement === "frontBack" ? "xz" : "yz";
  }
  if (isTabElementId(id)) return (state.model.mountingTabPlacement ?? "sides") === "frontBack" ? "x" : "y";
  if (isFootElementId(id) || id.startsWith("lid_screw_")) return "xy";
  if (id === "lid_slide_lock") {
    const entry = getSlideEntryWall(state.model);
    return entry === "left" || entry === "right" ? "y" : "x";
  }
  return Y_AXIS_PREFIXES.some((p) => id.startsWith(p)) ? "y" : "x";
}

/** Returns auto-generated wall/lid port cutouts (excluding user-placed custom holes). */
export function getAutoPortFeatures(): Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>[] {
  const customIds = new Set(state.doc.customHoles.map((h) => h.id));
  return state.model.features.filter(
    (f): f is Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }> =>
      (f.kind === "wall-cutout" || f.kind === "lid-cutout") && !customIds.has(f.id),
  );
}

/** Detaches an auto port from the model (backing it up) and enters 3D drag placement mode. */
export function startEditingAutoPort(f: Extract<EnclosureFeature, { kind: "wall-cutout" | "lid-cutout" }>): void {
  const label = f.shape === "slot" ? t("elem.autoUsb") : f.shape === "round" ? t("elem.autoRound") : t("elem.autoPort");
  enterPlacingTool(
    { kind: "hole", label, width: f.width, height: f.height, shape: f.shape },
    { kind: "autoPort", backup: f },
  );
}
