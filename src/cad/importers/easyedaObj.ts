import { Inflate } from "fflate";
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

/** Derives unit scale (`0.254` for EasyEDA 10-mil units vs `1` for mm) and mm dimensions from raw OBJ bounds. */
export function boundsInfoFromBox(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): ObjBoundsInfo {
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

function parseAsciiFloat(text: string, start: number, end: number): number {
  let i = start;
  let sign = 1;
  const first = text.charCodeAt(i);
  if (first === 45) {
    sign = -1;
    i++;
  } else if (first === 43) {
    i++;
  }
  if (i >= end) return Number.NaN;

  let intPart = 0;
  let hasDigits = false;
  while (i < end) {
    const d = text.charCodeAt(i) - 48;
    if (d < 0 || d > 9) break;
    intPart = intPart * 10 + d;
    hasDigits = true;
    i++;
  }

  let fracPart = 0;
  let fracDiv = 1;
  if (i < end && text.charCodeAt(i) === 46) {
    i++;
    while (i < end) {
      const d = text.charCodeAt(i) - 48;
      if (d < 0 || d > 9) break;
      fracPart = fracPart * 10 + d;
      fracDiv *= 10;
      hasDigits = true;
      i++;
    }
  }

  if (hasDigits && i === end) {
    return sign * (intPart + fracPart / fracDiv);
  }
  return Number(text.slice(start, end));
}

function readAsciiTokenEnd(text: string, start: number, lineEnd: number): [number, number] {
  let c = start;
  while (c < lineEnd && text.charCodeAt(c) <= 32) c++;
  const tokStart = c;
  while (c < lineEnd && text.charCodeAt(c) > 32) c++;
  return [tokStart, c];
}

function parseObjVertexLine(text: string, lineStart: number, lineEnd: number): [number, number, number] | null {
  if (lineEnd - lineStart < 7 || text.charCodeAt(lineStart) !== 118 || text.charCodeAt(lineStart + 1) !== 32) {
    return null;
  }
  const [x0, x1] = readAsciiTokenEnd(text, lineStart + 2, lineEnd);
  const [y0, y1] = readAsciiTokenEnd(text, x1, lineEnd);
  const [z0, z1] = readAsciiTokenEnd(text, y1, lineEnd);
  if (x0 >= x1 || y0 >= y1 || z0 >= z1) return null;
  const x = parseAsciiFloat(text, x0, x1);
  const y = parseAsciiFloat(text, y0, y1);
  const z = parseAsciiFloat(text, z0, z1);
  return Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z) ? null : [x, y, z];
}

/** Scans Wavefront `.obj` vertex coordinates without string allocations to infer unit scale and 3D bounding box. */
export function analyzeEasyEdaObj(objText: string): ObjBoundsInfo {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let count = 0;

  const len = objText.length;
  let lineStart = 0;
  while (lineStart < len) {
    const nl = objText.indexOf("\n", lineStart);
    const lineEnd = nl === -1 ? len : nl;
    const v = parseObjVertexLine(objText, lineStart, lineEnd);
    if (v) {
      minX = Math.min(minX, v[0]);
      maxX = Math.max(maxX, v[0]);
      minY = Math.min(minY, v[1]);
      maxY = Math.max(maxY, v[1]);
      minZ = Math.min(minZ, v[2]);
      maxZ = Math.max(maxZ, v[2]);
      count++;
    }
    lineStart = nl === -1 ? len : nl + 1;
  }

  if (count === 0) {
    throw new CadError("ERR_OBJ_NO_VERTICES", "No 3D vertices found in the .obj file.");
  }
  return boundsInfoFromBox(minX, maxX, minY, maxY, minZ, maxZ);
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
      return { x: ox, y: oy, z: info.minZ > 0 ? -info.minZ * info.scale : 0, alignedToJson: true };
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
const INFLATE_CHUNK_BYTES = 64 * 1024;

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

/**
 * Streaming raw-DEFLATE via `fflate.Inflate` with strict output cap (anti-zip-bomb).
 * EOCD/Central Directory header validation below stays manual intentionally because
 * `fflate.Unzip` streams local headers only and ignores corrupted central directory offsets.
 */
function inflateRaw(compressed: Uint8Array, maxOutputBytes: number): Uint8Array {
  const chunks: Uint8Array[] = [];
  let outputSize = 0;
  try {
    const inflator = new Inflate((chunk) => {
      if (chunk.byteLength > maxOutputBytes - outputSize) {
        throw zipTooLarge();
      }
      chunks.push(chunk);
      outputSize += chunk.byteLength;
    });
    if (compressed.byteLength === 0) {
      inflator.push(compressed, true);
    } else {
      for (let i = 0; i < compressed.byteLength; i += INFLATE_CHUNK_BYTES) {
        const end = Math.min(i + INFLATE_CHUNK_BYTES, compressed.byteLength);
        inflator.push(compressed.subarray(i, end), end === compressed.byteLength);
      }
    }
  } catch (error) {
    if (error instanceof CadError) throw error;
    throw invalidZip();
  }

  const output = new Uint8Array(outputSize);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function locateZipCentralDirectory(
  bytes: Uint8Array,
  dv: DataView,
): {
  eocdPos: number;
  entryCount: number;
  cdOffset: number;
  cdEnd: number;
} {
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (dv.getUint32(i, true) === 0x06054b50 && i + 22 + dv.getUint16(i + 20, true) === bytes.length) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) throw invalidZip();
  const entryCount = dv.getUint16(eocdPos + 10, true);
  const cdSize = dv.getUint32(eocdPos + 12, true);
  const cdOffset = dv.getUint32(eocdPos + 16, true);
  const cdEnd = cdOffset + cdSize;
  const invalid =
    dv.getUint16(eocdPos + 4, true) !== 0 ||
    dv.getUint16(eocdPos + 6, true) !== 0 ||
    dv.getUint16(eocdPos + 8, true) !== entryCount ||
    entryCount === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    !hasZipRange(bytes, cdOffset, cdSize) ||
    cdEnd > eocdPos;
  if (invalid) throw invalidZip();
  return { eocdPos, entryCount, cdOffset, cdEnd };
}

function readZipEntryMeta(bytes: Uint8Array, dv: DataView, cdOffset: number, cdEnd: number) {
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
  return { flags, method, compSize, uncompressedSize, nameLen, localHeaderOffset, recordLength };
}

function readZipEntryBytes(
  bytes: Uint8Array,
  dv: DataView,
  meta: ReturnType<typeof readZipEntryMeta>,
  cdStart: number,
  remainingBytes: number,
): Uint8Array {
  const { flags, method, compSize, uncompressedSize, localHeaderOffset } = meta;
  if ((flags & 0x41) !== 0) throw invalidZip();
  if (uncompressedSize > remainingBytes) throw zipTooLarge();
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
    localDataOffset + compSize > cdStart
  ) {
    throw invalidZip();
  }
  const rawSlice = bytes.subarray(localDataOffset, localDataOffset + compSize);
  let contentBytes: Uint8Array;
  if (method === 0) {
    if (compSize !== uncompressedSize) throw invalidZip();
    contentBytes = rawSlice;
  } else if (method === 8) {
    contentBytes = inflateRaw(rawSlice, remainingBytes);
  } else {
    throw new CadError("ERR_ZIP_METHOD", `Unsupported ZIP compression method (${method}).`, { method });
  }
  if (contentBytes.byteLength !== uncompressedSize) throw invalidZip();
  return contentBytes;
}

/** Extracts the primary `.obj` mesh and optional `.mtl` material text from a ZIP archive in memory. */
export async function extractObjFromZip(buffer: ArrayBuffer): Promise<ExtractedObjZip> {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > MAX_ZIP_ARCHIVE_BYTES) throw zipTooLarge();
  const dv = new DataView(buffer);
  const { entryCount, cdOffset: cdStart, cdEnd } = locateZipCentralDirectory(bytes, dv);
  const decoder = new TextDecoder("utf-8");

  let cdOffset = cdStart;
  let objText: string | undefined;
  let mtlText: string | undefined;
  let objName = "PCB 3D";
  let extractedBytes = 0;

  for (let i = 0; i < entryCount; i++) {
    const meta = readZipEntryMeta(bytes, dv, cdOffset, cdEnd);
    const fileName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + meta.nameLen));
    cdOffset += meta.recordLength;
    const lower = fileName.toLowerCase();
    if (!lower.endsWith(".obj") && !lower.endsWith(".mtl")) continue;

    const contentBytes = readZipEntryBytes(bytes, dv, meta, cdStart, MAX_ZIP_EXTRACTED_BYTES - extractedBytes);
    extractedBytes += contentBytes.byteLength;
    const text = decoder.decode(contentBytes);
    if (lower.endsWith(".obj")) {
      objText = text;
      objName = fileName.replace(/^.*\//, "").replace(/\.obj$/i, "");
    } else {
      mtlText = text;
    }
  }

  if (!objText) throw new CadError("ERR_ZIP_NO_OBJ", "No .obj file found inside the ZIP archive.");
  return { name: objName, objText, mtlText };
}
