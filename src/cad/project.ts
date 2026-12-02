import type { EnclosureFeature, ScrewSize, VentilationMode } from "./enclosure";
import type { BoxForm, CornerStyle, LidStyle, MultiLayout, PcbSpec } from "./pcbLayout";

export interface SavedCustomItem {
  id: string;
  label: string;
  sizeText: string;
  faceLabel: string;
  feature: EnclosureFeature;
}

export interface SavedPcb3dSource {
  name: string;
  objText: string;
  mtlText?: string;
  jsonOrigin?: { minX: number; maxY: number };
}

export interface ProjectFileData {
  app: "casesmith";
  version: 1;
  freeBox?: boolean;
  pcbs: PcbSpec[];
  boxForm: BoxForm;
  lidStyle: LidStyle;
  screwSize?: ScrewSize;
  screwCount?: 2 | 4 | 6;
  slideLockScrew?: boolean;
  wallThickness?: number;
  lidThickness?: number;
  cornerStyle?: CornerStyle;
  cornerSize?: number;
  customWidth?: number;
  customDepth?: number;
  customHeight?: number;
  multiLayout: MultiLayout;
  ventilation: VentilationMode;
  mountingTabs: boolean;
  keyholeMounts?: boolean;
  gasketGroove?: boolean;
  reinforced?: boolean;
  boxColor: number;
  lidColor: number;
  customHoles: SavedCustomItem[];
  pcb3dSources: Record<string, SavedPcb3dSource>;
}

/** Serializes the current enclosure state into a versioned `.casesmith.json` string. */
export function serializeProject(data: Omit<ProjectFileData, "app" | "version">): string {
  const payload: ProjectFileData = {
    app: "casesmith",
    version: 1,
    ...data,
  };
  return JSON.stringify(payload);
}

/**
 * Parses and validates a `.casesmith.json` (or legacy `.minicad.json`) project file,
 * clamping numeric fields to safe bounds and migrating retired enclosure forms.
 */
export function parseProject(rawText: string): ProjectFileData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Fichier projet JSON invalide.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Format de projet non reconnu.");
  }
  const obj = parsed as Record<string, unknown>;
  const validApp = obj.app === "casesmith" || obj.app === "mini-cad-elec";
  if (!validApp || obj.version !== 1 || !Array.isArray(obj.pcbs)) {
    throw new Error("Ce fichier n'est pas un projet Casesmith (.casesmith.json).");
  }
  const validLayouts: MultiLayout[] = ["col", "row", "stack"];
  const validVents: VentilationMode[] = ["none", "lid", "sides", "both"];
  const validForms: BoxForm[] = ["box", "round", "din", "console", "tower"];
  const validCorners: CornerStyle[] = ["rounded", "chamfer", "square"];
  const validLids: LidStyle[] = ["snap", "slide", "screws", "clamshell", "open"];
  const validScrewSizes: ScrewSize[] = ["M2", "M3", "M4"];
  const validScrewCounts = [2, 4, 6] as const;

  // Migrate legacy forms: octagon -> box + chamfer, weatherproof -> box + gasketGroove, cylinder -> round
  const rawForm = obj.boxForm;
  const boxForm: BoxForm =
    rawForm === "octagon" || rawForm === "weatherproof"
      ? "box"
      : rawForm === "cylinder"
        ? "round"
        : validForms.includes(rawForm as BoxForm)
          ? (rawForm as BoxForm)
          : "box";
  const cornerStyle: CornerStyle =
    rawForm === "octagon"
      ? "chamfer"
      : validCorners.includes(obj.cornerStyle as CornerStyle)
        ? (obj.cornerStyle as CornerStyle)
        : "rounded";

  return {
    app: "casesmith",
    version: 1,
    freeBox: Boolean(obj.freeBox) || (obj.pcbs as PcbSpec[]).length === 0,
    pcbs: obj.pcbs as PcbSpec[],
    boxForm,
    lidStyle: validLids.includes(obj.lidStyle as LidStyle) ? (obj.lidStyle as LidStyle) : "snap",
    screwSize: validScrewSizes.includes(obj.screwSize as ScrewSize) ? (obj.screwSize as ScrewSize) : "M3",
    screwCount: validScrewCounts.includes(obj.screwCount as 2 | 4 | 6) ? (obj.screwCount as 2 | 4 | 6) : 4,
    slideLockScrew: Boolean(obj.slideLockScrew),
    wallThickness:
      typeof obj.wallThickness === "number" && obj.wallThickness >= 1.2 && obj.wallThickness <= 6
        ? obj.wallThickness
        : 2,
    lidThickness:
      typeof obj.lidThickness === "number" && obj.lidThickness >= 1.2 && obj.lidThickness <= 6
        ? obj.lidThickness
        : 2.4,
    cornerStyle,
    cornerSize:
      typeof obj.cornerSize === "number" && obj.cornerSize >= 0 && obj.cornerSize <= 25
        ? obj.cornerSize
        : undefined,
    customWidth:
      typeof obj.customWidth === "number" && obj.customWidth >= 20 && obj.customWidth <= 300
        ? obj.customWidth
        : undefined,
    customDepth:
      typeof obj.customDepth === "number" && obj.customDepth >= 20 && obj.customDepth <= 300
        ? obj.customDepth
        : undefined,
    customHeight:
      typeof obj.customHeight === "number" && obj.customHeight >= 12 && obj.customHeight <= 300
        ? obj.customHeight
        : undefined,
    multiLayout: validLayouts.includes(obj.multiLayout as MultiLayout) ? (obj.multiLayout as MultiLayout) : "col",
    ventilation: validVents.includes(obj.ventilation as VentilationMode) ? (obj.ventilation as VentilationMode) : "none",
    mountingTabs: Boolean(obj.mountingTabs),
    keyholeMounts: Boolean(obj.keyholeMounts),
    gasketGroove: Boolean(obj.gasketGroove) || rawForm === "weatherproof",
    reinforced: Boolean(obj.reinforced),
    boxColor: typeof obj.boxColor === "number" ? obj.boxColor : 0x4a6fa5,
    lidColor: typeof obj.lidColor === "number" ? obj.lidColor : 0x7c9bc9,
    customHoles: Array.isArray(obj.customHoles) ? (obj.customHoles as SavedCustomItem[]) : [],
    pcb3dSources:
      obj.pcb3dSources && typeof obj.pcb3dSources === "object"
        ? (obj.pcb3dSources as Record<string, SavedPcb3dSource>)
        : {},
  };
}
