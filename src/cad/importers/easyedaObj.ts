import { CadError } from "../errors";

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

/** Scans Wavefront `.obj` vertex coordinates to infer unit scale (mil vs mm) and 3D board bounding box. */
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
    throw new CadError("ERR_OBJ_NO_VERTICES", "No 3D vertices found in the .obj file.");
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

const MAX_ZIP_ARCHIVE_BYTES = 128 * 1024 * 1024;
const MAX_ZIP_EXTRACTED_BYTES = 64 * 1024 * 1024;

function invalidZip(): CadError {
  return new CadError("ERR_ZIP_INVALID", "Invalid ZIP archive.");
}

function zipTooLarge(): CadError {
  return new CadError("ERR_ZIP_TOO_LARGE", "The ZIP archive contains too much uncompressed data.");
}

function hasZipRange(bytes: Uint8Array, offset: number, length: number): boolean {
  return (
    Number.isSafeInteger(offset) &&
    Number.isSafeInteger(length) &&
    offset >= 0 &&
    length >= 0 &&
    offset <= bytes.length - length
  );
}

async function inflateRaw(compressed: Uint8Array, maxOutputBytes: number): Promise<Uint8Array> {
  try {
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let outputSize = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.byteLength > maxOutputBytes - outputSize) {
          await reader.cancel().catch(() => undefined);
          throw zipTooLarge();
        }
        chunks.push(value);
        outputSize += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }

    const output = new Uint8Array(outputSize);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return output;
  } catch (error) {
    if (error instanceof CadError) throw error;
    throw invalidZip();
  }
}

/** Extracts the primary `.obj` mesh and optional `.mtl` material text from a ZIP archive in memory. */
export async function extractObjFromZip(buffer: ArrayBuffer): Promise<ExtractedObjZip> {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > MAX_ZIP_ARCHIVE_BYTES) throw zipTooLarge();
  const dv = new DataView(buffer);

  // Search for a valid end-of-central-directory record from the end.
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (dv.getUint32(i, true) !== 0x06054b50) continue;
    const commentLength = dv.getUint16(i + 20, true);
    if (i + 22 + commentLength === bytes.length) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) throw invalidZip();

  const diskNumber = dv.getUint16(eocdPos + 4, true);
  const centralDirectoryDisk = dv.getUint16(eocdPos + 6, true);
  const diskEntryCount = dv.getUint16(eocdPos + 8, true);
  const entryCount = dv.getUint16(eocdPos + 10, true);
  const cdSize = dv.getUint32(eocdPos + 12, true);
  let cdOffset = dv.getUint32(eocdPos + 16, true);
  const cdEnd = cdOffset + cdSize;
  if (
    diskNumber !== 0 ||
    centralDirectoryDisk !== 0 ||
    diskEntryCount !== entryCount ||
    entryCount === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    !hasZipRange(bytes, cdOffset, cdSize) ||
    cdEnd > eocdPos
  ) {
    throw invalidZip();
  }

  const decoder = new TextDecoder("utf-8");

  let objText: string | undefined;
  let mtlText: string | undefined;
  let objName = "PCB 3D";
  let extractedBytes = 0;

  for (let i = 0; i < entryCount; i++) {
    if (!hasZipRange(bytes, cdOffset, 46) || cdOffset + 46 > cdEnd || dv.getUint32(cdOffset, true) !== 0x02014b50) {
      throw invalidZip();
    }
    const flags = dv.getUint16(cdOffset + 8, true);
    const method = dv.getUint16(cdOffset + 10, true);
    const compSize = dv.getUint32(cdOffset + 20, true);
    const uncompressedSize = dv.getUint32(cdOffset + 24, true);
    const nameLen = dv.getUint16(cdOffset + 28, true);
    const extraLen = dv.getUint16(cdOffset + 30, true);
    const commentLen = dv.getUint16(cdOffset + 32, true);
    const startDisk = dv.getUint16(cdOffset + 34, true);
    const localHeaderOffset = dv.getUint32(cdOffset + 42, true);
    const recordLength = 46 + nameLen + extraLen + commentLen;
    if (
      startDisk !== 0 ||
      compSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      !hasZipRange(bytes, cdOffset, recordLength) ||
      cdOffset + recordLength > cdEnd
    ) {
      throw invalidZip();
    }
    const fileName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += recordLength;

    const lower = fileName.toLowerCase();
    if (!lower.endsWith(".obj") && !lower.endsWith(".mtl")) continue;
    if ((flags & 0x41) !== 0) throw invalidZip();
    if (uncompressedSize > MAX_ZIP_EXTRACTED_BYTES - extractedBytes) throw zipTooLarge();

    if (
      !hasZipRange(bytes, localHeaderOffset, 30) ||
      dv.getUint32(localHeaderOffset, true) !== 0x04034b50 ||
      dv.getUint16(localHeaderOffset + 8, true) !== method
    ) {
      throw invalidZip();
    }
    const localFlags = dv.getUint16(localHeaderOffset + 6, true);
    const lhNameLen = dv.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = dv.getUint16(localHeaderOffset + 28, true);
    const localDataOffset = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    if (
      (localFlags & 0x41) !== 0 ||
      !hasZipRange(bytes, localHeaderOffset + 30, lhNameLen + lhExtraLen) ||
      !hasZipRange(bytes, localDataOffset, compSize) ||
      localDataOffset + compSize > dv.getUint32(eocdPos + 16, true)
    ) {
      throw invalidZip();
    }
    const rawSlice = bytes.subarray(localDataOffset, localDataOffset + compSize);

    let contentBytes: Uint8Array;
    if (method === 0) {
      if (compSize !== uncompressedSize) throw invalidZip();
      contentBytes = rawSlice;
    } else if (method === 8) {
      contentBytes = await inflateRaw(rawSlice, MAX_ZIP_EXTRACTED_BYTES - extractedBytes);
    } else {
      throw new CadError("ERR_ZIP_METHOD", `Unsupported ZIP compression method (${method}).`, { method });
    }
    if (contentBytes.byteLength !== uncompressedSize) throw invalidZip();
    extractedBytes += contentBytes.byteLength;

    const text = decoder.decode(contentBytes);
    if (lower.endsWith(".obj")) {
      objText = text;
      objName = fileName.replace(/^.*\//, "").replace(/\.obj$/i, "");
    } else if (lower.endsWith(".mtl")) {
      mtlText = text;
    }
  }

  if (!objText) {
    throw new CadError("ERR_ZIP_NO_OBJ", "No .obj file found inside the ZIP archive.");
  }

  return { name: objName, objText, mtlText };
}
