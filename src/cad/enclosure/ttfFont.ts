import type { Font, Path } from "opentype.js";
import { measureStrokeText, type TextAlign, type TextFont, type TtfTextFont } from "./strokeFont";

const TTF_FONT_FILES: Record<TtfTextFont, string> = {
  inter: "inter.ttf",
  orbitron: "orbitron.ttf",
  "jetbrains-mono": "jetbrains-mono.ttf",
  "allerta-stencil": "allerta-stencil.ttf",
  pacifico: "pacifico.ttf",
  caveat: "caveat.ttf",
};

export type TtfFontLoader = (fontId: TtfTextFont, fileName: string) => Promise<ArrayBuffer | null>;
export type TtfFontErrorListener = (fontId: TtfTextFont, reason: unknown) => void;

const loadedFonts = new Map<TtfTextFont, Font>();
const loadingPromises = new Map<TtfTextFont, Promise<boolean>>();
let fontLoader: TtfFontLoader | null = null;
let fontErrorListener: TtfFontErrorListener | null = null;
let opentypePromise: Promise<typeof import("opentype.js")> | null = null;

function loadOpentype(): Promise<typeof import("opentype.js")> {
  opentypePromise ??= import("opentype.js");
  return opentypePromise;
}

/** Registers the environment-specific adapter used by `ensureTtfFontLoaded` to load `.ttf` bytes. */
export function setTtfFontLoader(loader: TtfFontLoader | null): void {
  fontLoader = loader;
}

/** Registers a callback invoked when a configured `TtfFontLoader` fails to fetch or parse a `.ttf` font. */
export function onTtfFontError(listener: TtfFontErrorListener | null): void {
  fontErrorListener = listener;
}

export function isTtfTextFont(font: string | undefined): font is TtfTextFont {
  return Boolean(font && font in TTF_FONT_FILES);
}

export function isTtfFontLoaded(font: string | undefined): boolean {
  return isTtfTextFont(font) && loadedFonts.has(font);
}

export async function registerTtfFont(fontId: TtfTextFont, buffer: ArrayBuffer): Promise<void> {
  const opentype = await loadOpentype();
  loadedFonts.set(fontId, opentype.parse(buffer));
}

/** Loads and caches a `.ttf` font through the injected `TtfFontLoader` adapter. */
export async function ensureTtfFontLoaded(fontId: TextFont): Promise<boolean> {
  if (!isTtfTextFont(fontId)) return false;
  if (loadedFonts.has(fontId)) return true;
  const loader = fontLoader;
  if (!loader) return false;
  const existing = loadingPromises.get(fontId);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const buf = await loader(fontId, TTF_FONT_FILES[fontId]);
      if (!buf) {
        fontErrorListener?.(fontId, new Error(`Font asset unavailable: ${TTF_FONT_FILES[fontId]}`));
        return false;
      }
      await registerTtfFont(fontId, buf);
      return true;
    } catch (err) {
      fontErrorListener?.(fontId, err);
      return false;
    } finally {
      loadingPromises.delete(fontId);
    }
  })();

  loadingPromises.set(fontId, promise);
  return promise;
}

function normalizeTtfLines(text: string): string[] {
  return text.replace(/\r\n/g, "\n").split("\n");
}

function getPolygonGroupsBounds(groups: number[][][][]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const rings of groups) {
    for (const ring of rings) {
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, maxX, minY, maxY };
}

/** Measures multi-line text using a loaded TrueType font, or returns `null` if not loaded. */
export function measureTtfText(
  text: string,
  fontSize: number,
  fontId: TextFont,
): { width: number; height: number } | null {
  const groups = buildTtfTextPolygons(text, fontSize, "center", fontId);
  if (groups === null) return null;
  if (groups.length === 0) return { width: 0, height: fontSize };
  const { minX, maxX, minY, maxY } = getPolygonGroupsBounds(groups);
  if (!Number.isFinite(minX)) return { width: 0, height: fontSize };
  return { width: maxX - minX, height: maxY - minY };
}

/** Measures text using the loaded TrueType font when available, falling back to vector stroke metrics. */
export function measureTextBox(
  text: string,
  fontSize: number,
  font: TextFont = "sans",
): { width: number; height: number } {
  return measureTtfText(text, fontSize, font) ?? measureStrokeText(text, fontSize, font);
}

/** Computes padded axis-aligned exclusion dimensions `{ w, h }` (in mm) around a text feature for pattern clearance. */
export function getTextExclusionBox(
  f: { text: string; fontSize: number; rotation?: number; font?: TextFont },
  marginMm = 3,
): { w: number; h: number } {
  const font = f.font ?? "sans";
  const { width, height } = measureTextBox(f.text, f.fontSize, font);
  const pad = marginMm * 2 + Math.max(0.6, f.fontSize * 0.14);
  const quarter = Math.abs(f.rotation ?? 0) % 180 === 90;
  return {
    w: (quarter ? height : width) + pad,
    h: (quarter ? width : height) + pad,
  };
}

/** Computes padded axis-aligned exclusion box (with center offset) around an SVG feature's actual rotated polygons. */
export function getSvgExclusionBox(
  f: { polygons: readonly (readonly (readonly number[])[])[]; size: number; aspect: number; rotation?: number },
  marginMm = 3,
): { offsetX: number; offsetY: number; w: number; h: number } {
  const rad = ((f.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const poly of f.polygons) {
    for (const [px, py] of poly) {
      const sx = px * f.size;
      const sy = py * f.size;
      const rx = sx * cos - sy * sin;
      const ry = sx * sin + sy * cos;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    }
  }
  if (!Number.isFinite(minX)) {
    const rawW = f.aspect >= 1 ? f.size : f.size * f.aspect;
    const rawH = f.aspect >= 1 ? f.size / f.aspect : f.size;
    return { offsetX: 0, offsetY: 0, w: rawW + marginMm * 2, h: rawH + marginMm * 2 };
  }
  return {
    offsetX: (minX + maxX) / 2,
    offsetY: (minY + maxY) / 2,
    w: maxX - minX + marginMm * 2,
    h: maxY - minY + marginMm * 2,
  };
}

function polygonArea2(pts: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    const [x2, y2] = pts[(i + 1) % pts.length]!;
    area += x1 * y2 - x2 * y1;
  }
  return area;
}

function pathToPolygons(path: Path, curveSteps = 8): [number, number][][] {
  const rings: [number, number][][] = [];
  let cur: [number, number][] = [];
  let cx = 0;
  let cy = 0;

  const flushRing = () => {
    if (cur.length >= 2) {
      const first = cur[0]!;
      const last = cur[cur.length - 1]!;
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) cur.pop();
    }
    if (cur.length >= 3 && Math.abs(polygonArea2(cur)) > 1e-6) {
      rings.push(cur);
    }
    cur = [];
  };

  for (const cmd of path.commands) {
    if (cmd.type === "M") {
      flushRing();
      cx = cmd.x;
      cy = -cmd.y;
      cur.push([cx, cy]);
    } else if (cmd.type === "L") {
      cx = cmd.x;
      cy = -cmd.y;
      cur.push([cx, cy]);
    } else if (cmd.type === "Q") {
      const x0 = cx;
      const y0 = cy;
      const x1 = cmd.x1;
      const y1 = -cmd.y1;
      const x2 = cmd.x;
      const y2 = -cmd.y;
      for (let i = 1; i <= curveSteps; i++) {
        const t = i / curveSteps;
        const mt = 1 - t;
        cur.push([mt * mt * x0 + 2 * mt * t * x1 + t * t * x2, mt * mt * y0 + 2 * mt * t * y1 + t * t * y2]);
      }
      cx = x2;
      cy = y2;
    } else if (cmd.type === "C") {
      const x0 = cx;
      const y0 = cy;
      const x1 = cmd.x1;
      const y1 = -cmd.y1;
      const x2 = cmd.x2;
      const y2 = -cmd.y2;
      const x3 = cmd.x;
      const y3 = -cmd.y;
      for (let i = 1; i <= curveSteps; i++) {
        const t = i / curveSteps;
        const mt = 1 - t;
        cur.push([
          mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3,
          mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3,
        ]);
      }
      cx = x3;
      cy = y3;
    } else if (cmd.type === "Z") {
      flushRing();
    }
  }
  flushRing();
  return rings;
}

/**
 * Converts multi-line text into 2D polygon ring groups (Y-up, centered at `(0, 0)`)
 * using a loaded TrueType font. Returns `null` if the font is not loaded.
 */
export function buildTtfTextPolygons(
  text: string,
  fontSize: number,
  align: TextAlign,
  fontId: TextFont,
): [number, number][][][] | null {
  if (!isTtfTextFont(fontId)) return null;
  const font = loadedFonts.get(fontId);
  if (!font) return null;
  const lines = normalizeTtfLines(text);
  if (lines.length === 0) return [];

  const lineStep = fontSize * 1.3;
  const widths = lines.map((l) => (l.length > 0 ? font.getAdvanceWidth(l, fontSize) : 0));
  const maxW = Math.max(0, ...widths);
  const totalH = fontSize + (lines.length - 1) * lineStep;
  const firstBaselineY = totalH / 2 - fontSize * 0.8;

  const groups: [number, number][][][] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    const lw = widths[i]!;
    const xStart = align === "left" ? -maxW / 2 : align === "right" ? maxW / 2 - lw : -lw / 2;
    const yBaseline = firstBaselineY - i * lineStep;
    // opentype.getPath uses Y-down (+y goes down), so pass -yBaseline and negate y in pathToPolygons
    const path = font.getPath(line, xStart, -yBaseline, fontSize);
    const rings = pathToPolygons(path);
    if (rings.length > 0) groups.push(rings);
  }
  if (groups.length > 0) {
    const { minX, maxX, minY, maxY } = getPolygonGroupsBounds(groups);
    const ox = (minX + maxX) / 2;
    const oy = (minY + maxY) / 2;
    for (const rings of groups) {
      for (const ring of rings) {
        for (const pt of ring) {
          pt[0] -= ox;
          pt[1] -= oy;
        }
      }
    }
  }
  return groups;
}
