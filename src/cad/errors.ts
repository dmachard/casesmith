/** Machine-readable error codes emitted by pure `src/cad/` modules so the UI layer can localize messages. */
export type CadErrorCode =
  | "ERR_MANIFOLD_NOT_INIT"
  | "ERR_BOX_DIMS"
  | "ERR_PHOTO_DIMS"
  | "ERR_EASYEDA_JSON"
  | "ERR_EASYEDA_SCHEMATIC"
  | "ERR_EASYEDA_OUTLINE"
  | "ERR_EASYEDA_NOT_PCB"
  | "ERR_EASYEDA_DIMS"
  | "ERR_EAGLE_XML"
  | "ERR_EAGLE_BOARD"
  | "ERR_EAGLE_OUTLINE"
  | "ERR_EAGLE_DIMS"
  | "ERR_EAGLE_TOO_LARGE"
  | "ERR_KICAD_FORMAT"
  | "ERR_KICAD_BOARD"
  | "ERR_KICAD_OUTLINE"
  | "ERR_KICAD_DIMS"
  | "ERR_KICAD_TOO_LARGE"
  | "ERR_OBJ_NO_VERTICES"
  | "ERR_ZIP_INVALID"
  | "ERR_ZIP_TOO_LARGE"
  | "ERR_ZIP_METHOD"
  | "ERR_ZIP_NO_OBJ"
  | "ERR_PROJECT_JSON"
  | "ERR_PROJECT_FORMAT"
  | "ERR_PROJECT_NOT_CASESMITH"
  | "ERR_PROJECT_TOO_LARGE"
  | "ERR_PROJECT_PCB"
  | "ERR_PROJECT_CUSTOM_HOLE"
  | "ERR_SVG_PARSE"
  | "ERR_PROJECT_3D_SOURCE"
  | "ERR_PROJECT_AUTO_ELEMENT_EDITS";

export class CadError extends Error {
  readonly code: CadErrorCode;
  readonly params?: Record<string, string | number>;

  constructor(code: CadErrorCode, defaultMessage: string, params?: Record<string, string | number>) {
    super(defaultMessage);
    this.name = "CadError";
    this.code = code;
    this.params = params;
  }
}
