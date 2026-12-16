import { strToU8, zipSync } from "fflate";
import type { Manifold } from "manifold-3d";

export interface Export3mfPart {
  name: string;
  solid: Manifold;
  colorHex: number;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;

const RELS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

function toHexColor(colorHex: number): string {
  return `#${(colorHex & 0xffffff).toString(16).toUpperCase().padStart(6, "0")}`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function fmtCoord(n: number): string {
  const rounded = Math.round(n * 10000) / 10000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * Packages one or more Manifold solids into a binary `.3mf` archive (ZIP)
 * with millimeter units, per-part colors, and non-overlapping `Z = 0` build-plate transforms.
 */
export function build3mfArchive(parts: Export3mfPart[]): ArrayBuffer {
  const colorIndices = new Map<string, number>();
  const baseMaterials: string[] = [];
  const objectsXml: string[] = [];
  const itemsXml: string[] = [];

  let cursorX = 0;
  const partGapMm = 8;

  parts.forEach((part, idx) => {
    const objectId = idx + 2;
    const hex = toHexColor(part.colorHex);
    let pindex = colorIndices.get(hex);
    if (pindex === undefined) {
      pindex = baseMaterials.length;
      colorIndices.set(hex, pindex);
      baseMaterials.push(`      <base name="${escapeXml(part.name)}" displaycolor="${hex}"/>`);
    }

    const mesh = part.solid.getMesh();
    const stride = mesh.numProp;
    const verts = mesh.vertProperties;
    const tris = mesh.triVerts;

    const vLines: string[] = [];
    for (let i = 0; i < verts.length; i += stride) {
      vLines.push(
        `          <vertex x="${fmtCoord(verts[i]!)}" y="${fmtCoord(verts[i + 1]!)}" z="${fmtCoord(verts[i + 2]!)}" />`,
      );
    }

    const tLines: string[] = [];
    for (let i = 0; i < tris.length; i += 3) {
      tLines.push(`          <triangle v1="${tris[i]!}" v2="${tris[i + 1]!}" v3="${tris[i + 2]!}" />`);
    }

    objectsXml.push(
      `    <object id="${objectId}" name="${escapeXml(part.name)}" type="model" pid="1" pindex="${pindex}">
      <mesh>
        <vertices>
${vLines.join("\n")}
        </vertices>
        <triangles>
${tLines.join("\n")}
        </triangles>
      </mesh>
    </object>`,
    );

    const bb = part.solid.boundingBox();
    const sizeX = bb.max[0] - bb.min[0];
    const tx = cursorX - bb.min[0];
    const ty = -bb.min[1];
    const tz = -bb.min[2];
    cursorX += sizeX + partGapMm;

    itemsXml.push(
      `    <item objectid="${objectId}" transform="1 0 0 0 1 0 0 0 1 ${fmtCoord(tx)} ${fmtCoord(ty)} ${fmtCoord(tz)}"/>`,
    );
  });

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <basematerials id="1">
${baseMaterials.join("\n")}
    </basematerials>
${objectsXml.join("\n")}
  </resources>
  <build>
${itemsXml.join("\n")}
  </build>
</model>`;

  const zipped = zipSync(
    {
      "[Content_Types].xml": strToU8(CONTENT_TYPES_XML),
      "_rels/.rels": strToU8(RELS_XML),
      "3D/3dmodel.model": strToU8(modelXml),
    },
    { level: 6 },
  );
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
}
