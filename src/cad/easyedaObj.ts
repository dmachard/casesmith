import { CadError } from "./errors";

export interface ObjBoundsInfo {
  scale: number;
  minX: number;
  minY: number;
  minZ: number;
  widthMm: number;
  depthMm: number;
  heightMm: number;
}

export interface ExtractedObjZip {
  name: string;
  objText: string;
  mtlText?: string;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function analyzeEasyEdaObj(objText: string): ObjBoundsInfo {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let count = 0;

  for (const line of objText.split(/\r?\n/)) {
    if (!line.startsWith("v ")) continue;
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const x = Number(parts[1]);
    const y = Number(parts[2]);
    const z = Number(parts[3]);
    if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    count++;
  }

  if (count === 0) {
    throw new CadError("ERR_OBJ_NO_VERTICES", "Aucun sommet 3D trouvé dans le fichier .obj.");
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const spanZ = maxZ - minZ;

  // EasyEDA exports .obj files in 10 mil units (= 0.254 mm) with coordinates around 4000 / -3000
  const isEasyEdaUnits = Math.abs(minX) > 500 || Math.abs(minY) > 500 || spanX > 250 || spanY > 250;
  const scale = isEasyEdaUnits ? 0.254 : 1;

  return {
    scale,
    minX,
    minY,
    minZ,
    widthMm: round2(spanX * scale),
    depthMm: round2(spanY * scale),
    heightMm: round2(spanZ * scale),
  };
}

/**
 * Computes the offset of a 3D OBJ mesh in the local [0..width, 0..depth] PCB coordinate frame.
 * Uses the EasyEDA JSON origin if it actually matches the OBJ vertices (5 mm tolerance),
 * otherwise falls back to the OBJ bounding box so the PCB never extends outside the enclosure.
 */
export function computeObjOffset(
  info: ObjBoundsInfo,
  jsonOrigin?: { minX: number; maxY: number },
): { x: number; y: number; z: number; alignedToJson: boolean } {
  if (jsonOrigin && info.scale < 0.5) {
    const ox = -jsonOrigin.minX * info.scale;
    const oy = jsonOrigin.maxY * info.scale;
    const localMinX = info.minX * info.scale + ox;
    const localMinY = info.minY * info.scale + oy;
    if (Math.abs(localMinX) <= 5 && Math.abs(localMinY) <= 5) {
      return { x: ox, y: oy, z: 0, alignedToJson: true };
    }
  }
  return {
    x: -info.minX * info.scale,
    y: -info.minY * info.scale,
    z: -info.minZ * info.scale,
    alignedToJson: false,
  };
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function extractObjFromZip(buffer: ArrayBuffer): Promise<ExtractedObjZip> {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);

  // Search for the EOCD signature (0x06054b50) from the end
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) {
    throw new CadError("ERR_ZIP_INVALID", "Archive ZIP invalide.");
  }

  const entryCount = dv.getUint16(eocdPos + 10, true);
  let cdOffset = dv.getUint32(eocdPos + 16, true);
  const decoder = new TextDecoder("utf-8");

  let objText: string | undefined;
  let mtlText: string | undefined;
  let objName = "PCB 3D";

  for (let i = 0; i < entryCount; i++) {
    if (dv.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = dv.getUint16(cdOffset + 10, true);
    const compSize = dv.getUint32(cdOffset + 20, true);
    const nameLen = dv.getUint16(cdOffset + 28, true);
    const extraLen = dv.getUint16(cdOffset + 30, true);
    const commentLen = dv.getUint16(cdOffset + 32, true);
    const localHeaderOffset = dv.getUint32(cdOffset + 42, true);
    const fileName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    const lower = fileName.toLowerCase();
    if (!lower.endsWith(".obj") && !lower.endsWith(".mtl")) continue;

    const lhNameLen = dv.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = dv.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    let contentBytes: Uint8Array;
    if (method === 0) {
      contentBytes = rawSlice;
    } else if (method === 8) {
      contentBytes = await inflateRaw(rawSlice);
    } else {
      throw new CadError("ERR_ZIP_METHOD", `Méthode de compression ZIP non supportée (${method}).`, { method });
    }

    const text = decoder.decode(contentBytes);
    if (lower.endsWith(".obj")) {
      objText = text;
      objName = fileName.replace(/^.*\//, "").replace(/\.obj$/i, "");
    } else if (lower.endsWith(".mtl")) {
      mtlText = text;
    }
  }

  if (!objText) {
    throw new CadError("ERR_ZIP_NO_OBJ", "Aucun fichier .obj trouvé dans l'archive ZIP.");
  }

  return { name: objName, objText, mtlText };
}
