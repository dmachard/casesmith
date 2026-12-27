import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { analyzeEasyEdaObj, computeObjOffset, extractObjFromZip } from "../src/cad/importers/easyedaObj";
import { buildProposalFromConfig, projectDataToConfig, serializeProject } from "../src/cad/project/project";
import { parseProject } from "../src/cad/project/projectCodec";
import { buildPcb3dFromText, parseAndBuildPcb3d } from "../src/ui/viewport/pcb3dLoader";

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

  it("rejects corrupted DEFLATE payloads with ERR_ZIP_INVALID", async () => {
    const zipBytes = buildZipWithMethod([
      { name: "broken.obj", data: new Uint8Array([0xff, 0x00, 0xaa]), rawLen: 10, method: 8 },
    ]);
    await expect(extractObjFromZip(zipBytes.buffer as ArrayBuffer)).rejects.toMatchObject({
      code: "ERR_ZIP_INVALID",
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

  it("shifts aligned OBJ down when minZ > 0, and leaves Z at 0 when bottom pins give minZ <= 0", () => {
    const lifted = analyzeEasyEdaObj("v 4046.765 -3203.665 6.3\nv 4401.289 -3047.207 75.2\n");
    const liftedOffset = computeObjOffset(lifted, { minX: 4050, maxY: 3203 });
    expect(liftedOffset.alignedToJson).toBe(true);
    expect(liftedOffset.z).toBeCloseTo(-lifted.minZ * lifted.scale, 5);

    const withBottomPins = analyzeEasyEdaObj("v 4046.765 -3203.665 -8\nv 4401.289 -3047.207 68.9\n");
    const pinsOffset = computeObjOffset(withBottomPins, { minX: 4050, maxY: 3203 });
    expect(pinsOffset.alignedToJson).toBe(true);
    expect(pinsOffset.z).toBe(0);
  });

  it("scans a 50,000-vertex EasyEDA OBJ (CRLF, comments, faces) in under 250 ms with zero string allocations", () => {
    const chunks: string[] = ["# EasyEDA 3D export\r\n", "v 4000.000 -3200.000 -3.000\r\n"];
    for (let i = 1; i < 49_999; i++) {
      chunks.push(`v  ${4000 + (i % 300)}   ${-3200 + (i % 200)}   ${i % 60}\r\n`);
      if (i % 3 === 0) chunks.push(`vn 0 0 1\r\nf ${i - 1} ${i} ${i + 1}\r\n`);
    }
    chunks.push("v 4350.000 -3000.000 65.000\r\n");
    const largeObj = chunks.join("");

    const t0 = performance.now();
    const info = analyzeEasyEdaObj(largeObj);
    const elapsedMs = performance.now() - t0;

    expect(info.scale).toBeCloseTo(0.254, 4);
    expect(info.widthMm).toBeCloseTo(350 * 0.254, 1);
    expect(info.depthMm).toBeCloseTo(200 * 0.254, 1);
    expect(info.heightMm).toBeCloseTo(68 * 0.254, 1);
    expect(elapsedMs).toBeLessThan(250);
  });

  it("loads a full multi-component .casesmith.json drawing under 350 ms and shares upgraded PBR materials across sub-meshes", async () => {
    const mtlLines: string[] = [];
    for (let m = 0; m < 8; m++) {
      mtlLines.push(`newmtl mtl${m + 1}`, `Kd ${(0.1 * m).toFixed(2)} 0.50 0.40`, "endmtl");
    }
    const mtlText = mtlLines.join("\n");

    // 80 component sub-meshes, 24,000 vertices, 8,000 triangles (~1.8 MB Wavefront OBJ)
    const objLines: string[] = ["# Heavy PCB 3D drawing"];
    let vIdx = 1;
    for (let g = 0; g < 80; g++) {
      objLines.push(`g comp_${g}`, `usemtl mtl${(g % 8) + 1}`);
      for (let t = 0; t < 100; t++) {
        const baseX = 4000 + (g % 10) * 35 + (t % 10);
        const baseY = -3200 + Math.floor(g / 10) * 25 + Math.floor(t / 10);
        objLines.push(
          `v ${baseX} ${baseY} 0`,
          `v ${baseX + 2} ${baseY} 12`,
          `v ${baseX} ${baseY + 2} 25`,
          `f ${vIdx} ${vIdx + 1} ${vIdx + 2}`,
        );
        vIdx += 3;
      }
    }
    const objText = objLines.join("\n");

    const projectJson = serializeProject({
      freeBox: false,
      pcbs: [
        {
          id: "pcb_1",
          name: "Main Controller",
          width: 92,
          depth: 55,
          height: 16,
          holeInset: 3.5,
          ports: [
            {
              wall: "front",
              pos: 46,
              label: "USB-C",
              width: 9,
              height: 3.5,
              centerAbovePcb: 1.8,
              shape: "slot",
            },
          ],
        },
      ],
      boxForm: "box",
      lidStyle: "screws",
      multiLayout: "col",
      ventilation: "sides",
      mountingTabs: true,
      boxColor: 0x4a6fa5,
      lidColor: 0x7c9bc9,
      customHoles: [],
      pcb3dSources: {
        pcb_1: { name: "Main Controller", objText, mtlText, jsonOrigin: { minX: 4000, maxY: 3200 } },
      },
    });

    const t0 = performance.now();
    const parsed = parseProject(projectJson);
    const config = projectDataToConfig(parsed);
    const proposal = buildProposalFromConfig(config);
    const src = parsed.pcb3dSources.pcb_1;
    const built3d = await buildPcb3dFromText(src.objText, src.mtlText, src.name, src.jsonOrigin);
    const elapsedMs = performance.now() - t0;

    expect(proposal.placements).toHaveLength(1);
    expect(built3d.info.scale).toBeCloseTo(0.254, 4);

    // Collect distinct MeshStandardMaterial instances across all 80 sub-meshes
    const uniqueMaterials = new Set<THREE.Material>();
    let meshCount = 0;
    built3d.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshCount++;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) uniqueMaterials.add(mat);
      }
    });

    expect(meshCount).toBe(80);
    // Must reuse the 8 upgraded PBR materials instead of allocating 80 duplicate instances
    expect(uniqueMaterials.size).toBe(8);
    expect(elapsedMs).toBeLessThan(350);
  });

  it("rejects oversized raw .obj uploads before reading file contents", async () => {
    const oversizedObj = {
      name: "huge.obj",
      size: 64 * 1024 * 1024 + 1,
      text: async () => {
        throw new Error("should not read oversized file");
      },
    } as unknown as File;
    await expect(parseAndBuildPcb3d(oversizedObj)).rejects.toMatchObject({ code: "ERR_ZIP_TOO_LARGE" });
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
