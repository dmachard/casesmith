import { type EnclosureFeature, WALL_SIDES, type WallSide } from "./enclosureTypes";

export type FeatureKind = EnclosureFeature["kind"];

type FeatureCoordsKind = "xy" | "wallPosZ" | "faceUV";

export interface FeatureCapabilities {
  /** Coordinate parameterization used when shifting/transforming the feature. */
  coords: FeatureCoordsKind;
  /** Whether this feature can be mounted on a side wall (`front`/`back`/`left`/`right`). */
  wallMountable: "never" | "always" | "byFace";
  /** Whether a wall-mounted instance disables clamshell split-lid mode. */
  blocksClamshellWhenOnWall: boolean;
  /** Whether this feature can produce an embossed protrusion on the top lid (triggers auto-split lid). */
  canEmbossTopLid: boolean;
  /** How its face label is resolved for UI/i18n display. */
  faceSource: "floor" | "lid" | "wallField" | "faceField" | "standoff";
}

/**
 * Exhaustive capability registry keyed by `EnclosureFeature["kind"]`.
 * Adding a new feature kind fails type-checking until declared here.
 */
export const FEATURE_CAPABILITIES: Record<FeatureKind, FeatureCapabilities> = {
  hole: {
    coords: "xy",
    wallMountable: "never",
    blocksClamshellWhenOnWall: false,
    canEmbossTopLid: false,
    faceSource: "floor",
  },
  cutout: {
    coords: "xy",
    wallMountable: "never",
    blocksClamshellWhenOnWall: false,
    canEmbossTopLid: false,
    faceSource: "floor",
  },
  standoff: {
    coords: "xy",
    wallMountable: "byFace",
    blocksClamshellWhenOnWall: false,
    canEmbossTopLid: false,
    faceSource: "standoff",
  },
  "wall-cutout": {
    coords: "wallPosZ",
    wallMountable: "always",
    blocksClamshellWhenOnWall: false,
    canEmbossTopLid: false,
    faceSource: "wallField",
  },
  "lid-cutout": {
    coords: "xy",
    wallMountable: "never",
    blocksClamshellWhenOnWall: false,
    canEmbossTopLid: false,
    faceSource: "lid",
  },
  "lid-button": {
    coords: "xy",
    wallMountable: "never",
    blocksClamshellWhenOnWall: false,
    canEmbossTopLid: false,
    faceSource: "lid",
  },
  text: {
    coords: "faceUV",
    wallMountable: "byFace",
    blocksClamshellWhenOnWall: false,
    canEmbossTopLid: true,
    faceSource: "faceField",
  },
  svg: {
    coords: "faceUV",
    wallMountable: "byFace",
    blocksClamshellWhenOnWall: false,
    canEmbossTopLid: true,
    faceSource: "faceField",
  },
  "screen-clamp": {
    coords: "faceUV",
    wallMountable: "byFace",
    blocksClamshellWhenOnWall: true,
    canEmbossTopLid: false,
    faceSource: "faceField",
  },
  "sma-bracket": {
    coords: "faceUV",
    wallMountable: "always",
    blocksClamshellWhenOnWall: true,
    canEmbossTopLid: false,
    faceSource: "faceField",
  },
};

const WALL_FACE_SET: ReadonlySet<string> = new Set<WallSide>(WALL_SIDES);

/** Returns `true` when `face` is one of the four vertical enclosure walls. */
export function isWallFace(face?: string): face is WallSide {
  return face !== undefined && WALL_FACE_SET.has(face);
}

/** Returns `true` when the feature is currently mounted on a vertical side wall. */
export function isWallMountedFeature(f: { kind: FeatureKind; face?: string }): boolean {
  const mode = FEATURE_CAPABILITIES[f.kind].wallMountable;
  if (mode === "always") return true;
  if (mode === "never") return false;
  return isWallFace(f.face);
}

/** Returns `true` when a feature disables clamshell split-lid mode on its current face. */
export function blocksClamshell(f: { kind: FeatureKind; face?: string }): boolean {
  return FEATURE_CAPABILITIES[f.kind].blocksClamshellWhenOnWall && f.face !== "lid";
}

/** Narrows an `EnclosureFeature` to one parameterized by face-local `(u, v)` coordinates. */
export function isFaceUVFeature(
  f: EnclosureFeature,
): f is Extract<EnclosureFeature, { u: number; v: number; face: "lid" | WallSide }> {
  return FEATURE_CAPABILITIES[f.kind].coords === "faceUV";
}
