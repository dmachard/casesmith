import { CadError } from "../errors";
import { parsePathData } from "./svgPathParser";
import { applyMatrix, IDENTITY_MATRIX, mulMatrix, parseSvgTransform, type Matrix2D } from "./svgTransform";

const MAX_SVG_CHARS = 5 * 1024 * 1024;
const MAX_SVG_DEPTH = 64;
const MAX_SVG_POINTS = 25_000;

export interface SvgShapeData {
  polygons: [number, number][][];
  aspect: number;
  fillRule: "EvenOdd" | "NonZero";
}

export interface SvgLibraryIcon {
  id: string;
  labelKey: string;
  svg: string;
}

export const SVG_ICON_LIBRARY: readonly SvgLibraryIcon[] = [
  {
    id: "power",
    labelKey: "icon.power",
    svg: `<svg viewBox="0 0 24 24"><path d="M11 2h2v10h-2V2zm4.6 2.6l-1.4 1.4A7 7 0 1 1 9.8 6L8.4 4.6a9 9 0 1 0 7.2 0z"/></svg>`,
  },
  {
    id: "bolt",
    labelKey: "icon.bolt",
    svg: `<svg viewBox="0 0 24 24"><path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/></svg>`,
  },
  {
    id: "wifi",
    labelKey: "icon.wifi",
    svg: `<svg viewBox="0 0 24 24"><path d="M12 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-4.9-2.3l1.4 1.4a5 5 0 0 1 7 0l1.4-1.4a7 7 0 0 0-9.8 0zm-3.6-3.5l1.4 1.4a10 10 0 0 1 14.2 0l1.4-1.4a12 12 0 0 0-17 0zM1 9.6l1.4 1.4a14 14 0 0 1 19.2 0L23 9.6a16 16 0 0 0-22 0z"/></svg>`,
  },
  {
    id: "bluetooth",
    labelKey: "icon.bluetooth",
    svg: `<svg viewBox="0 0 24 24"><path fill="none" stroke="#000" stroke-width="2.2" d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>`,
  },
  {
    id: "usb",
    labelKey: "icon.usb",
    svg: `<svg viewBox="0 0 24 24"><path fill="none" stroke="#000" stroke-width="2" d="M12 2v16M12 2l-2.5 3.5h5L12 2zM12 14l-5-3v-2M12 12l5-3V7"/><circle cx="7" cy="8" r="1.8"/><rect x="15.5" y="4.5" width="3" height="3"/><circle cx="12" cy="19.5" r="2.3"/></svg>`,
  },
  {
    id: "battery",
    labelKey: "icon.battery",
    svg: `<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M2 7h17a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zm0 2v6h17V9H2zm2 1.5h10v3H4v-3zm18 0h2v3h-2v-3z"/></svg>`,
  },
  {
    id: "lock",
    labelKey: "icon.lock",
    svg: `<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h1zm2 0h6V7a3 3 0 0 0-6 0v3zm3 4a2 2 0 0 1 1 3.7V19h-2v-1.3A2 2 0 0 1 12 14z"/></svg>`,
  },
  {
    id: "gear",
    labelKey: "icon.gear",
    svg: `<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M10.4 2h3.2l.5 2.4a7.5 7.5 0 0 1 1.9.8l2-1.3 2.3 2.3-1.3 2a7.5 7.5 0 0 1 .8 1.9l2.2.5v3.2l-2.2.5a7.5 7.5 0 0 1-.8 1.9l1.3 2-2.3 2.3-2-1.3a7.5 7.5 0 0 1-1.9.8l-.5 2.2h-3.2l-.5-2.2a7.5 7.5 0 0 1-1.9-.8l-2 1.3-2.3-2.3 1.3-2a7.5 7.5 0 0 1-.8-1.9L2 13.6v-3.2l2.2-.5a7.5 7.5 0 0 1 .8-1.9l-1.3-2 2.3-2.3 2 1.3a7.5 7.5 0 0 1 1.9-.8L10.4 2zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/></svg>`,
  },
  {
    id: "wrench",
    labelKey: "icon.wrench",
    svg: `<svg viewBox="0 0 24 24"><path d="M21.7 6.3a5.5 5.5 0 0 1-7.4 7.4l-7.6 7.6a1.5 1.5 0 0 1-2.1-2.1l7.6-7.6a5.5 5.5 0 0 1 7.4-7.4l-3.1 3.1 2.1 2.1 3.1-3.1z"/></svg>`,
  },
  {
    id: "star",
    labelKey: "icon.star",
    svg: `<svg viewBox="0 0 24 24"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1L12 2z"/></svg>`,
  },
  {
    id: "heart",
    labelKey: "icon.heart",
    svg: `<svg viewBox="0 0 24 24"><path d="M12 21.3l-1.4-1.3C5.4 15.4 2 12.3 2 8.5A5.5 5.5 0 0 1 7.5 3c1.7 0 3.4.8 4.5 2.1A6 6 0 0 1 16.5 3 5.5 5.5 0 0 1 22 8.5c0 3.8-3.4 6.9-8.6 11.5L12 21.3z"/></svg>`,
  },
  {
    id: "warning",
    labelKey: "icon.warning",
    svg: `<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 2L1 21h22L12 2zm-1 7h2v6h-2V9zm0 8h2v2h-2v-2z"/></svg>`,
  },
  {
    id: "home",
    labelKey: "icon.home",
    svg: `<svg viewBox="0 0 24 24"><path d="M12 3L2 12h3v9h5v-6h4v6h5v-9h3L12 3z"/></svg>`,
  },
  {
    id: "arrow",
    labelKey: "icon.arrow",
    svg: `<svg viewBox="0 0 24 24"><path d="M4 10h10V5l7 7-7 7v-5H4v-4z"/></svg>`,
  },
];

function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const m = re.exec(tag);
  return m ? (m[1] ?? m[2] ?? "") : null;
}

function numAttr(tag: string, name: string, fallback = 0): number {
  const raw = getAttr(tag, name);
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

function expandStroke(pts: [number, number][], halfW: number, closed: boolean): [number, number][][] {
  if (pts.length < 2 || halfW <= 0) return [];
  const polys: [number, number][][] = [];
  const count = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;
    const tx = (dx / len) * (halfW * 0.45);
    const ty = (dy / len) * (halfW * 0.45);
    polys.push([
      [a[0] - tx + nx, a[1] - ty + ny],
      [b[0] + tx + nx, b[1] + ty + ny],
      [b[0] + tx - nx, b[1] + ty - ny],
      [a[0] - tx - nx, a[1] - ty - ny],
    ]);
  }
  return polys;
}

type AddShapeFn = (
  tag: string,
  subpaths: { pts: [number, number][]; closed: boolean }[],
  mat: Matrix2D,
  forceClosed?: boolean,
) => void;

function appendRectShape(tag: string, mat: Matrix2D, addShape: AddShapeFn): void {
  const [x, y, w, h] = [numAttr(tag, "x"), numAttr(tag, "y"), numAttr(tag, "width"), numAttr(tag, "height")];
  if (w <= 0 || h <= 0) return;
  addShape(
    tag,
    [
      {
        pts: [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
        ],
        closed: true,
      },
    ],
    mat,
    true,
  );
}

function appendEllipseShape(tag: string, tagName: string, mat: Matrix2D, addShape: AddShapeFn): void {
  const [cx, cy] = [numAttr(tag, "cx"), numAttr(tag, "cy")];
  const rx = tagName === "circle" ? numAttr(tag, "r") : numAttr(tag, "rx");
  const ry = tagName === "circle" ? rx : numAttr(tag, "ry");
  if (rx <= 0 || ry <= 0) return;
  const pts: [number, number][] = Array.from({ length: 24 }, (_, k) => {
    const a = (k / 24) * Math.PI * 2;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });
  addShape(tag, [{ pts, closed: true }], mat, true);
}

function appendPolyShape(tag: string, tagName: string, mat: Matrix2D, addShape: AddShapeFn): void {
  const nums = (getAttr(tag, "points") ?? "").match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g)?.map(Number) ?? [];
  const pts: [number, number][] = [];
  for (let k = 0; k + 1 < nums.length; k += 2) pts.push([nums[k], nums[k + 1]]);
  if (pts.length < 2) return;
  const closed = tagName === "polygon";
  addShape(tag, [{ pts, closed }], mat, closed);
}

function dispatchShapeTag(tag: string, tagName: string, mat: Matrix2D, addShape: AddShapeFn): void {
  if (tagName === "path") {
    const d = getAttr(tag, "d");
    if (d) addShape(tag, parsePathData(d), mat);
  } else if (tagName === "rect") {
    appendRectShape(tag, mat, addShape);
  } else if (tagName === "circle" || tagName === "ellipse") {
    appendEllipseShape(tag, tagName, mat, addShape);
  } else if (tagName === "polygon" || tagName === "polyline") {
    appendPolyShape(tag, tagName, mat, addShape);
  }
}

function collectSvgShapePolygons(cleaned: string): { rawPolys: [number, number][][]; fillRule: "EvenOdd" | "NonZero" } {
  let fillRule: "EvenOdd" | "NonZero" = /\bfill-rule\s*=\s*["']evenodd["']/i.test(cleaned) ? "EvenOdd" : "NonZero";
  const rawPolys: [number, number][][] = [];
  let totalPoints = 0;
  const pushPoly = (poly: [number, number][]) => {
    totalPoints += poly.length;
    if (totalPoints > MAX_SVG_POINTS) {
      throw new CadError(
        "ERR_SVG_PARSE",
        `SVG is too complex (exceeds ${MAX_SVG_POINTS} vector points). Simplify it before importing.`,
      );
    }
    rawPolys.push(poly);
  };
  const addShape: AddShapeFn = (tag, subpaths, mat, forceClosed = false) => {
    const fillAttr = getAttr(tag, "fill")?.trim().toLowerCase();
    const strokeAttr = getAttr(tag, "stroke")?.trim().toLowerCase();
    const strokeW = Math.max(0.5, numAttr(tag, "stroke-width", 1.5));
    const hasFill = fillAttr !== "none";
    const hasStroke = Boolean(strokeAttr && strokeAttr !== "none");
    const transformPoly = (poly: [number, number][]) => poly.map((p) => applyMatrix(mat, p));
    for (const sp of subpaths) {
      if (hasFill && sp.pts.length >= 3) pushPoly(transformPoly(sp.pts));
      else if (hasStroke || (!hasFill && sp.pts.length >= 2)) {
        for (const strokePoly of expandStroke(sp.pts, strokeW / 2, forceClosed || sp.closed)) {
          pushPoly(transformPoly(strokePoly));
        }
        fillRule = "NonZero";
      }
    }
  };
  const stack: Matrix2D[] = [IDENTITY_MATRIX];
  for (const m of cleaned.matchAll(/<(\/?)(g|path|rect|circle|ellipse|polygon|polyline)\b[^>]*>/gi)) {
    const isClose = m[1] === "/";
    const tagName = m[2].toLowerCase();
    const tag = m[0];
    if (tagName === "g") {
      if (isClose) {
        if (stack.length > 1) stack.pop();
      } else if (!/\/\s*>$/.test(tag)) {
        if (stack.length > MAX_SVG_DEPTH) {
          throw new CadError("ERR_SVG_PARSE", `SVG nesting is too deep (exceeds ${MAX_SVG_DEPTH} <g> levels).`);
        }
        stack.push(mulMatrix(stack[stack.length - 1], parseSvgTransform(getAttr(tag, "transform"))));
      }
      continue;
    }
    if (!isClose) {
      const elMat = mulMatrix(stack[stack.length - 1], parseSvgTransform(getAttr(tag, "transform")));
      dispatchShapeTag(tag, tagName, elMat, addShape);
    }
  }
  return { rawPolys, fillRule };
}

function computePolygonBounds(polys: [number, number][][]): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const poly of polys) {
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, maxX, minY, maxY };
}

/** Parses an SVG string into normalized `[-0.5..0.5]` 2D polygons for Manifold extrusion. */
export function parseSvgPaths(svgText: string): SvgShapeData {
  if (svgText.length > MAX_SVG_CHARS) {
    throw new CadError("ERR_SVG_PARSE", `SVG file is too large (exceeds ${MAX_SVG_CHARS / (1024 * 1024)} MB).`);
  }
  const cleaned = svgText.replace(/<!--[\s\S]*?-->/g, "").replace(/<(defs|clipPath|mask)[\s\S]*?<\/\1>/gi, "");
  if (!/<svg\b[^>]*>/i.test(cleaned)) {
    throw new CadError("ERR_SVG_PARSE", "Invalid SVG: missing <svg> root element.");
  }
  const { rawPolys, fillRule } = collectSvgShapePolygons(cleaned);
  if (rawPolys.length === 0) {
    throw new CadError("ERR_SVG_PARSE", "SVG contains no supported filled or stroked vector shapes.");
  }

  const { minX, maxX, minY, maxY } = computePolygonBounds(rawPolys);
  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);
  const scale = Math.max(spanX, spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const r4 = (v: number) => Math.round(v * 10000) / 10000;

  const polygons = rawPolys.map((poly) =>
    poly.map(([px, py]): [number, number] => [r4((px - cx) / scale), r4((cy - py) / scale)]),
  );

  return {
    polygons,
    aspect: Math.round((spanX / spanY) * 1000) / 1000,
    fillRule,
  };
}
