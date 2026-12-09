import { describe, it, expect } from "vitest";
import { analyzeEasyEdaObj, computeObjOffset, extractObjFromZip } from "../src/cad/importers/easyedaObj";

describe("EasyEDA 3D Model Import (.obj / .zip)", () => {
  it("detects EasyEDA scale (10 mil = 0.254 mm) and computes exact dimensions in mm", () => {
    const sampleObj = ["v 4046.765 -3203.665 -3.386", "v 4401.289 -3047.207 68.898"].join("\n");

    const info = analyzeEasyEdaObj(sampleObj);
    expect(info.scale).toBeCloseTo(0.254, 4);
    expect(info.widthMm).toBeCloseTo(90.05, 1);
    expect(info.depthMm).toBeCloseTo(39.74, 1);
    expect(info.heightMm).toBeCloseTo(18.36, 1);
  });

  it("preserves 1:1 scale for an OBJ file already in millimeters", () => {
    const sampleObj = ["v 0 0 0", "v 50 30 12"].join("\n");

    const info = analyzeEasyEdaObj(sampleObj);
    expect(info.scale).toBe(1);
    expect(info.widthMm).toBeCloseTo(50, 1);
    expect(info.depthMm).toBeCloseTo(30, 1);
    expect(info.heightMm).toBeCloseTo(12, 1);
  });

  it("extracts .obj and .mtl files from a ZIP buffer (STORE compression)", async () => {
    // Build a minimal ZIP (STORE, method 0) containing board.obj + board.mtl
    const files: { name: string; data: Uint8Array }[] = [
      { name: "board.obj", data: new TextEncoder().encode("v 0 0 0\nv 10 10 5\n") },
      { name: "board.mtl", data: new TextEncoder().encode("newmtl m1\nKd 0 0 1\n") },
    ];
    const zipBytes = buildStoreZip(files);
    const extracted = await extractObjFromZip(zipBytes.buffer as ArrayBuffer);
    expect(extracted.objText).toContain("v 10 10 5");
    expect(extracted.mtlText).toContain("newmtl m1");
    expect(extracted.name).toBe("board");
  });

  it("decompresses a large DEFLATE ZIP (> 200 KB) without deadlock", async () => {
    const { deflateRawSync } = await import("node:zlib");
    const bigObj = "v 0 0 0\n" + "v 10 20 5\n".repeat(20_000);
    const compressed = new Uint8Array(deflateRawSync(Buffer.from(bigObj, "utf-8")));
    const zipBytes = buildZipWithMethod([{ name: "big.obj", data: compressed, rawLen: bigObj.length, method: 8 }]);
    const extracted = await extractObjFromZip(zipBytes.buffer as ArrayBuffer);
    expect(extracted.objText.length).toBe(bigObj.length);
    expect(analyzeEasyEdaObj(extracted.objText).widthMm).toBeCloseTo(10, 1);
  });

  it("rejects a ZIP whose central directory offset points outside the archive", async () => {
    const zipBytes = buildStoreZip([{ name: "board.obj", data: new TextEncoder().encode("v 0 0 0\n") }]);
    new DataView(zipBytes.buffer).setUint32(zipBytes.length - 22 + 16, 0xfffffff0, true);

    await expect(extractObjFromZip(zipBytes.buffer as ArrayBuffer)).rejects.toMatchObject({
      code: "ERR_ZIP_INVALID",
    });
  });

  it("caps actual inflated bytes even when a ZIP entry understates its size", async () => {
    const { deflateRawSync } = await import("node:zlib");
    const oversizedObj = "x".repeat(65 * 1024 * 1024);
    const compressed = new Uint8Array(deflateRawSync(Buffer.from(oversizedObj)));
    const zipBytes = buildZipWithMethod([{ name: "oversized.obj", data: compressed, rawLen: 1, method: 8 }]);

    await expect(extractObjFromZip(zipBytes.buffer as ArrayBuffer)).rejects.toMatchObject({
      code: "ERR_ZIP_TOO_LARGE",
    });
  });

  it("aligns the 3D mesh to the JSON origin when matching, and falls back to the bounding box on mismatch", () => {
    const info = analyzeEasyEdaObj("v 4046.765 -3203.665 0\nv 4401.289 -3047.207 68.898\n");

    // Consistent origin (offset < 5 mm) -> exact JSON alignment
    const aligned = computeObjOffset(info, { minX: 4050, maxY: 3203 });
    expect(aligned.alignedToJson).toBe(true);
    expect(Math.abs(info.minX * info.scale + aligned.x)).toBeLessThanOrEqual(5);
    expect(Math.abs(info.minY * info.scale + aligned.y)).toBeLessThanOrEqual(5);

    // Shifted origin (e.g. different PCB or export offset by 50 mm) -> fallback to bounding box at (0, 0)
    const fallback = computeObjOffset(info, { minX: 4250, maxY: 3000 });
    expect(fallback.alignedToJson).toBe(false);
    expect(info.minX * info.scale + fallback.x).toBeCloseTo(0, 5);
    expect(info.minY * info.scale + fallback.y).toBeCloseTo(0, 5);
  });
});

function buildZipWithMethod(files: { name: string; data: Uint8Array; rawLen: number; method: number }[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = new TextEncoder().encode(f.name);
    const lh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(8, f.method, true);
    ldv.setUint32(18, f.data.length, true);
    ldv.setUint32(22, f.rawLen, true);
    ldv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, f.data);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(ch.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(10, f.method, true);
    cdv.setUint32(20, f.data.length, true);
    cdv.setUint32(24, f.rawLen, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + f.data.length;
  }

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, files.length, true);
  edv.setUint16(10, files.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, offset, true);

  const all = [...localParts, ...centralParts, eocd];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const part of all) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function buildStoreZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = new TextEncoder().encode(f.name);
    const lh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(8, 0, true);
    ldv.setUint32(18, f.data.length, true);
    ldv.setUint32(22, f.data.length, true);
    ldv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, f.data);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(ch.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint32(20, f.data.length, true);
    cdv.setUint32(24, f.data.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + f.data.length;
  }

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, files.length, true);
  edv.setUint16(10, files.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, offset, true);

  const all = [...localParts, ...centralParts, eocd];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const part of all) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}
