import { blocksClamshell, FEATURE_CAPABILITIES, type FeatureKind } from "../enclosure/featureRegistry";
import { LID_CAPABILITIES } from "../enclosure/lidCapabilities";
import {
  buildEnclosureConfig,
  type BoxForm,
  type EnclosureProposal,
  type LidStyle,
  type MultiLayout,
  type PcbSpec,
} from "../pcb/pcbLayout";
import {
  clonePcbSpec,
  createDefaultProjectConfig,
  type AutoElementEdits,
  type Immutable,
  type ProjectConfig,
  type ProjectFileData,
  type ProjectSerializeInput,
  type ProjectSnapshot,
  type SavedPcb3dSource,
} from "./projectTypes";

export {
  type SavedCustomItem,
  type SavedPcb3dSource,
  type AutoElementEdits,
  type ProjectConfig,
  type Immutable,
  type ProjectSnapshot,
  type ProjectSerializeInput,
  type ProjectFileData,
  clonePcbSpec,
  createDefaultProjectConfig,
  createEmptyAutoElementEdits,
} from "./projectTypes";

export function isSlopedBox(doc: { boxForm: string; slopedFace?: boolean }): boolean {
  return doc.boxForm === "box" && Boolean(doc.slopedFace);
}

/** Returns `true` when vertical card-rail PCB mounting is active and permitted by the current enclosure form. */
export function isVerticalPcbMount(doc: {
  boxForm: string;
  verticalMount?: boolean;
  slopedFace?: boolean;
  pcbs: readonly unknown[];
}): boolean {
  return doc.boxForm === "box" && !doc.slopedFace && Boolean(doc.verticalMount) && doc.pcbs.length > 0;
}

/** Returns `true` when at least one active (non-obstructed, non-suppressed) PCB push-button projects onto the lid. */
export function hasActiveLidButtons(doc: {
  boxForm: string;
  lidStyle?: LidStyle;
  verticalMount?: boolean;
  multiLayout?: MultiLayout;
  pcbs: readonly (Partial<Immutable<PcbSpec>> & { id: string })[];
  autoElementEdits?: Partial<Immutable<AutoElementEdits>>;
}): boolean {
  if (doc.pcbs.length === 0) return false;
  if (
    isVerticalPcbMount({ boxForm: doc.boxForm, verticalMount: doc.verticalMount, slopedFace: false, pcbs: doc.pcbs })
  ) {
    return false;
  }
  if (doc.pcbs.every((p) => !p.buttons || p.buttons.length === 0)) return false;

  const pcbs: PcbSpec[] = doc.pcbs.map((p) =>
    clonePcbSpec({
      name: p.name ?? p.id,
      width: p.width ?? 50,
      depth: p.depth ?? 30,
      height: p.height ?? 10,
      holeInset: p.holeInset ?? 0,
      ...p,
    } as ProjectSnapshot["pcbs"][number]),
  );
  const form: BoxForm = doc.boxForm === "round" ? "round" : "box";
  const lid: LidStyle = doc.lidStyle === "screws" ? "screws" : "snap";
  const prop = buildEnclosureConfig(pcbs, form, doc.multiLayout ?? "col", lid, undefined, {
    verticalMount: false,
    slopedFace: false,
  });
  const suppressed = new Set(doc.autoElementEdits?.suppressedIds ?? []);
  return prop.model.features.some((f) => f.kind === "lid-button" && !suppressed.has(f.id));
}

const ORDERED_LID_STYLES: readonly LidStyle[] = [
  "snap",
  "slide",
  "screws",
  "clamshell",
  "hinge",
  "swivel",
  "thread",
  "open",
];

/** Returns the lid closure styles geometrically compatible with a given enclosure form and mount mode. */
export function getAllowedLids(
  form: BoxForm,
  verticalMount = false,
  slopedFace = false,
  hasLidButtons = false,
): LidStyle[] {
  return ORDERED_LID_STYLES.filter((lid) => {
    const cap = LID_CAPABILITIES[lid];
    if (hasLidButtons && !cap.allowWithLidButtons) return false;
    if (form === "round") return cap.allowRound;
    if (slopedFace) return cap.allowBoxSloped;
    if (verticalMount) return cap.allowBoxVertical;
    return cap.allowBoxFlat;
  });
}

/** Returns `true` when any custom attachment disables clamshell split mode on its current face. */
export function hasWallMountedAttachment(doc: {
  customHoles?: readonly { feature: { kind: FeatureKind; face?: string } }[];
}): boolean {
  return Boolean(doc.customHoles?.some((h) => blocksClamshell(h.feature)));
}

/** Falls back `doc.lidStyle` and `slopedFace` whenever incompatible with `boxForm`, `verticalMount`, `slopedFace`, active lid buttons, or wall attachments. */
export function normalizeProjectLid<
  T extends {
    boxForm: BoxForm;
    lidStyle: LidStyle;
    multiLayout?: MultiLayout;
    verticalMount?: boolean;
    slopedFace?: boolean;
    pcbs: readonly (Partial<Immutable<PcbSpec>> & { id: string })[];
    customHoles?: readonly { feature: { kind: FeatureKind; face?: string } }[];
    autoElementEdits?: Partial<Immutable<AutoElementEdits>>;
  },
>(doc: T): T {
  const hasButtons = hasActiveLidButtons(doc);
  const nextDoc = hasButtons && doc.slopedFace ? { ...doc, slopedFace: false } : doc;
  const rawAllowed = getAllowedLids(nextDoc.boxForm, isVerticalPcbMount(nextDoc), isSlopedBox(nextDoc), hasButtons);
  const hasWallMount = hasWallMountedAttachment(nextDoc);
  const allowed = hasWallMount ? rawAllowed.filter((lid) => LID_CAPABILITIES[lid].allowWithWallAttachment) : rawAllowed;
  return allowed.includes(nextDoc.lidStyle) ? nextDoc : { ...nextDoc, lidStyle: allowed[0] };
}

/** Returns `true` when the lid has any embossed/raised feature on its top face. */
function hasTopLidEmboss(
  doc: Pick<ProjectSnapshot, "lidBorder" | "lidBorderMode" | "lidFlutes" | "lidPatternMode" | "customHoles">,
): boolean {
  return (
    (doc.lidBorder && doc.lidBorderMode !== "engrave") ||
    (doc.lidFlutes && doc.lidPatternMode === "emboss") ||
    doc.customHoles.some(
      (c) =>
        FEATURE_CAPABILITIES[c.feature.kind].canEmbossTopLid &&
        "face" in c.feature &&
        c.feature.face === "lid" &&
        "mode" in c.feature &&
        c.feature.mode === "emboss",
    )
  );
}

/** Returns `true` when the project automatically splits the lid into 2 STLs for support-free printing. */
export function isAutoSplitLidConfig(
  doc: Pick<
    ProjectSnapshot,
    "lidStyle" | "lidRibs" | "lidBorder" | "lidBorderMode" | "lidFlutes" | "lidPatternMode" | "customHoles"
  >,
): boolean {
  return (
    (doc.lidStyle === "snap" || (doc.lidRibs && LID_CAPABILITIES[doc.lidStyle].supportsSplitWithRibs)) &&
    hasTopLidEmboss(doc)
  );
}

/** Builds an `EnclosureProposal` directly from a `ProjectConfig`, including ventilation and mounting tabs. */
export function buildProposalFromConfig(doc: ProjectSnapshot): EnclosureProposal {
  const isFreeOnly = doc.pcbs.length === 0;
  const prop = buildEnclosureConfig(
    doc.pcbs.map(clonePcbSpec),
    doc.boxForm,
    doc.multiLayout,
    doc.lidStyle,
    { size: doc.screwSize, count: doc.screwCount },
    {
      wall: doc.wallThickness,
      floor: doc.floorThickness,
      lid: doc.lidThickness,
      reinforced: doc.reinforced,
      reinforcedExterior: doc.reinforcedExterior,
      wallFlutes: doc.wallFlutes,
      wallPattern: doc.wallPattern,
      baseChamfer: doc.baseChamfer,
      baseChamferSize: doc.baseChamferSize,
      lidChamfer: doc.lidChamfer,
      lidChamferSize: doc.lidChamferSize,
      lidFlutes: doc.lidFlutes,
      lidBorder: doc.lidBorder,
      lidBorderMode: doc.lidBorderMode,
      lidRibs: doc.lidRibs,
      lidPattern: doc.lidPattern,
      feet: doc.feet,
      feetHeight: doc.feetHeight,
      feetCount: doc.feetCount,
      feetDiameter: doc.feetDiameter,
      feetLinked: doc.feetLinked,
      stackable: doc.stackable,
      domedLid: doc.domedLid,
      magnetClosure: doc.magnetClosure,
      magnetSize: doc.magnetSize,
      handles: doc.handles,
      handleStyle: doc.handleStyle,
      handlePlacement: doc.handlePlacement,
      handleLinked: doc.handleLinked,
      handleWidth: doc.handleWidth,
      handleHeight: doc.handleHeight,
      lidPryNotch: doc.lidPryNotch,
      lidButtonSleeves: doc.lidButtonSleeves !== false,
      dividers: doc.dividers,
      dividerDir: doc.dividerDir,
      dividerCount: doc.dividerCount,
      dividerThickness: doc.dividerThickness,
      slideLockScrew: doc.slideLockScrew,
      slideOuter: doc.slideOuter,
      slideStyle: doc.slideStyle,
      slideThumbNotch: doc.slideThumbNotch,
      snapLatches: doc.lidStyle === "snap" && doc.snapLatches,
      hingeCount: doc.lidStyle === "hinge" ? doc.hingeCount : 1,
      hingeStyle: doc.lidStyle === "hinge" ? doc.hingeStyle : "snap",
      hingePinDiameter: doc.hingePinDiameter,
      hingeLatch: doc.lidStyle === "hinge" && doc.hingeLatch,
      hingeLatchStyle: doc.hingeLatchStyle,
      hingeLatchEdge: doc.hingeLatchEdge,
      hingeStop: doc.lidStyle === "hinge" && doc.hingeStop,
      hingeStopAngle: doc.hingeStopAngle,
      clamshellScrews: doc.clamshellScrews,
      swivelMode: doc.swivelMode,
      screwsInverted: doc.screwsInverted,
      heatSetInserts: doc.heatSetInserts,
      cornerStyle: doc.cornerStyle,
      cornerSize: doc.cornerSize,
      cylinderFlatSides: doc.cylinderFlatSides,
      cylinderFlatDepth: doc.cylinderFlatDepth,
      customWidth: isFreeOnly ? doc.customWidth : undefined,
      customDepth: isFreeOnly ? doc.customDepth : undefined,
      customHeight: doc.customHeight,
      enclosureWidth: isFreeOnly ? undefined : doc.enclosureWidth,
      enclosureDepth: isFreeOnly ? undefined : doc.enclosureDepth,
      keyholeMounts: doc.keyholeMounts,
      dinRailClip: doc.dinRailClip,
      dinRailSize: doc.dinRailSize,
      dinClipWidth: doc.dinClipWidth,
      mountingTabs: doc.mountingTabs,
      mountingTabScrewSize: doc.mountingTabScrewSize,
      mountingTabPlacement: doc.mountingTabPlacement,
      mountingTabCount: doc.mountingTabCount,
      mountingTabLinked: doc.mountingTabLinked,
      gasketGroove: doc.gasketGroove,
      verticalMount: doc.verticalMount,
      slopedFace: doc.slopedFace,
      slopeAngleDeg: doc.slopeAngleDeg,
    },
  );
  return {
    ...prop,
    model: {
      ...prop.model,
      ventilation: doc.ventilation,
      wallPatternMode: doc.wallPatternMode,
      lidPatternMode: doc.lidPatternMode,
      wallVentCount: doc.wallVentCount,
      dividerRounded: doc.dividerRounded,
      dividerScoop: doc.dividerScoop,
      dividerHeight: doc.dividerHeight,
      wallVentHeight: doc.wallVentHeight,
      ribWidth: doc.ribWidth,
      wallVentPattern: doc.wallVentPattern,
      lidVentCount: doc.lidVentCount,
      lidVentLength: doc.lidVentLength,
      lidVentPattern: doc.lidVentPattern,
      mountingTabs: doc.mountingTabs,
      lidClearance: doc.lidClearance,
      splitLid: doc.splitLid || isAutoSplitLidConfig(doc),
    },
  };
}

/** Serializes the current enclosure state into a versioned `.casesmith.json` string. */
export function serializeProject(data: ProjectSerializeInput): string {
  return JSON.stringify({
    app: "casesmith",
    version: 1,
    ...data,
  });
}

/** Serializes a `ProjectConfig` and its 3D PCB sources without manual per-field copying. */
export function serializeProjectConfig(
  doc: ProjectSnapshot,
  pcb3dSources: Record<string, SavedPcb3dSource> = {},
  autoElementEdits: AutoElementEdits = structuredClone(doc.autoElementEdits) as AutoElementEdits,
): string {
  const isFreeOnly = doc.pcbs.length === 0;
  const mutableDoc = structuredClone(doc) as ProjectConfig;
  return serializeProject({
    ...mutableDoc,
    freeBox: doc.freeBox && isFreeOnly ? true : undefined,
    customWidth: isFreeOnly ? doc.customWidth : undefined,
    customDepth: isFreeOnly ? doc.customDepth : undefined,
    enclosureWidth: isFreeOnly ? undefined : doc.enclosureWidth,
    enclosureDepth: isFreeOnly ? undefined : doc.enclosureDepth,
    pcb3dSources,
    autoElementEdits: structuredClone(autoElementEdits),
  });
}

/** Converts parsed `ProjectFileData` into a complete `ProjectConfig` using default fallbacks. */
export function projectDataToConfig(data: ProjectFileData): ProjectConfig {
  const def = createDefaultProjectConfig();
  const { app: _app, version: _version, pcb3dSources: _sources, ...rest } = data;
  return normalizeProjectLid({
    ...def,
    ...rest,
    freeBox: Boolean(data.freeBox) || data.pcbs.length === 0,
    customWidth: data.customWidth ?? def.customWidth,
    customDepth: data.customDepth ?? def.customDepth,
    pcbs: structuredClone(data.pcbs),
    customHoles: structuredClone(data.customHoles),
    autoElementEdits: structuredClone(data.autoElementEdits),
  });
}
