import type { LidClosure } from "./enclosureTypes";

export interface LidCapabilities {
  /** Whether the closure produces a separate lid with configurable thickness. */
  hasLid: boolean;
  /** Whether a box enclosure supports this lid in flat horizontal mount. */
  allowBoxFlat: boolean;
  /** Whether a box enclosure supports this lid in vertical mount. */
  allowBoxVertical: boolean;
  /** Whether a box enclosure supports this lid when sloped-face is active. */
  allowBoxSloped: boolean;
  /** Whether a round enclosure supports this lid. */
  allowRound: boolean;
  /** Whether active lid buttons keep this closure available. */
  allowWithLidButtons: boolean;
  /** Whether wall-mounted attachments keep this closure available. */
  allowWithWallAttachment: boolean;
  /** Whether lid stiffening ribs can be toggled. */
  supportsRibs: boolean;
  /** Whether split-lid (2-STL support-free) export applies when lid ribs are enabled. */
  supportsSplitWithRibs: boolean;
  /** Whether split-lid toggle is always available (without requiring lid ribs). */
  supportsSplitAlways: boolean;
  /** Whether domed lid and magnet closure are supported (rectangular, non-sloped). */
  supportsDomeAndMagnets: boolean;
  /** Whether a pry notch is supported (non-sloped). */
  supportsPryNotch: boolean;
  /** Whether snap latches are supported (non-sloped). */
  supportsSnapLatches: boolean;
  /** Whether round flat-side cuts are compatible. */
  supportsCylinderFlat: boolean;
}

/**
 * Exhaustive capability matrix keyed by `LidClosure`.
 * Adding a new lid closure fails type-checking until declared here.
 */
export const LID_CAPABILITIES: Record<LidClosure, LidCapabilities> = {
  snap: {
    hasLid: true,
    allowBoxFlat: true,
    allowBoxVertical: true,
    allowBoxSloped: true,
    allowRound: true,
    allowWithLidButtons: true,
    allowWithWallAttachment: true,
    supportsRibs: true,
    supportsSplitWithRibs: true,
    supportsSplitAlways: true,
    supportsDomeAndMagnets: true,
    supportsPryNotch: true,
    supportsSnapLatches: true,
    supportsCylinderFlat: true,
  },
  slide: {
    hasLid: true,
    allowBoxFlat: true,
    allowBoxVertical: true,
    allowBoxSloped: false,
    allowRound: false,
    allowWithLidButtons: false,
    allowWithWallAttachment: true,
    supportsRibs: false,
    supportsSplitWithRibs: false,
    supportsSplitAlways: false,
    supportsDomeAndMagnets: false,
    supportsPryNotch: false,
    supportsSnapLatches: false,
    supportsCylinderFlat: true,
  },
  screws: {
    hasLid: true,
    allowBoxFlat: true,
    allowBoxVertical: true,
    allowBoxSloped: false,
    allowRound: true,
    allowWithLidButtons: true,
    allowWithWallAttachment: true,
    supportsRibs: true,
    supportsSplitWithRibs: true,
    supportsSplitAlways: false,
    supportsDomeAndMagnets: false,
    supportsPryNotch: false,
    supportsSnapLatches: false,
    supportsCylinderFlat: true,
  },
  clamshell: {
    hasLid: true,
    allowBoxFlat: true,
    allowBoxVertical: false,
    allowBoxSloped: false,
    allowRound: true,
    allowWithLidButtons: true,
    allowWithWallAttachment: false,
    supportsRibs: true,
    supportsSplitWithRibs: true,
    supportsSplitAlways: false,
    supportsDomeAndMagnets: false,
    supportsPryNotch: true,
    supportsSnapLatches: false,
    supportsCylinderFlat: true,
  },
  hinge: {
    hasLid: true,
    allowBoxFlat: true,
    allowBoxVertical: false,
    allowBoxSloped: false,
    allowRound: false,
    allowWithLidButtons: true,
    allowWithWallAttachment: true,
    supportsRibs: true,
    supportsSplitWithRibs: true,
    supportsSplitAlways: true,
    supportsDomeAndMagnets: true,
    supportsPryNotch: false,
    supportsSnapLatches: false,
    supportsCylinderFlat: true,
  },
  swivel: {
    hasLid: true,
    allowBoxFlat: true,
    allowBoxVertical: false,
    allowBoxSloped: false,
    allowRound: true,
    allowWithLidButtons: false,
    allowWithWallAttachment: true,
    supportsRibs: true,
    supportsSplitWithRibs: true,
    supportsSplitAlways: false,
    supportsDomeAndMagnets: false,
    supportsPryNotch: false,
    supportsSnapLatches: false,
    supportsCylinderFlat: true,
  },
  thread: {
    hasLid: true,
    allowBoxFlat: false,
    allowBoxVertical: false,
    allowBoxSloped: false,
    allowRound: true,
    allowWithLidButtons: false,
    allowWithWallAttachment: true,
    supportsRibs: true,
    supportsSplitWithRibs: true,
    supportsSplitAlways: false,
    supportsDomeAndMagnets: false,
    supportsPryNotch: false,
    supportsSnapLatches: false,
    supportsCylinderFlat: false,
  },
  open: {
    hasLid: false,
    allowBoxFlat: true,
    allowBoxVertical: true,
    allowBoxSloped: true,
    allowRound: true,
    allowWithLidButtons: true,
    allowWithWallAttachment: true,
    supportsRibs: true,
    supportsSplitWithRibs: false,
    supportsSplitAlways: false,
    supportsDomeAndMagnets: false,
    supportsPryNotch: false,
    supportsSnapLatches: false,
    supportsCylinderFlat: true,
  },
  tower: {
    hasLid: true,
    allowBoxFlat: false,
    allowBoxVertical: false,
    allowBoxSloped: false,
    allowRound: false,
    allowWithLidButtons: true,
    allowWithWallAttachment: true,
    supportsRibs: true,
    supportsSplitWithRibs: false,
    supportsSplitAlways: false,
    supportsDomeAndMagnets: false,
    supportsPryNotch: false,
    supportsSnapLatches: false,
    supportsCylinderFlat: true,
  },
};
