/**
 * Minimalist vector stroke font (uppercase, digits, common punctuation)
 * optimized for 3D FDM engraving (uniform strokes >= 0.8 mm, 100% offline).
 * Coordinates normalized to [0..1] in X and [0..1] in Y (0 = bottom, 1 = top).
 */
export type StrokeSegment = [number, number, number, number]; // [x1, y1, x2, y2]
export type TextAlign = "left" | "center" | "right";
export type TtfTextFont = "inter" | "orbitron" | "jetbrains-mono" | "allerta-stencil" | "pacifico" | "caveat";
export type TextFont = "sans" | "bold" | "stencil" | TtfTextFont;

export const TEXT_FONT_OPTIONS: ReadonlyArray<{ id: TtfTextFont; label: string }> = [
  { id: "inter", label: "Inter" },
  { id: "orbitron", label: "Orbitron" },
  { id: "jetbrains-mono", label: "JetBrains Mono" },
  { id: "allerta-stencil", label: "Allerta Stencil" },
  { id: "pacifico", label: "Pacifico" },
  { id: "caveat", label: "Caveat" },
];

export function isValidTextFont(font: unknown): font is TextFont {
  return (
    typeof font === "string" &&
    (font === "sans" || font === "bold" || font === "stencil" || TEXT_FONT_OPTIONS.some((o) => o.id === font))
  );
}

const GLYPHS: Record<string, StrokeSegment[]> = {
  A: [
    [0, 0, 0.5, 1],
    [0.5, 1, 1, 0],
    [0.2, 0.35, 0.8, 0.35],
  ],
  B: [
    [0, 0, 0, 1],
    [0, 1, 0.75, 1],
    [0.75, 1, 0.9, 0.82],
    [0.9, 0.82, 0.75, 0.52],
    [0, 0.52, 0.8, 0.52],
    [0.8, 0.52, 1, 0.32],
    [1, 0.32, 0.8, 0],
    [0.8, 0, 0, 0],
  ],
  C: [
    [1, 0.85, 0.75, 1],
    [0.75, 1, 0.25, 1],
    [0.25, 1, 0, 0.75],
    [0, 0.75, 0, 0.25],
    [0, 0.25, 0.25, 0],
    [0.25, 0, 0.75, 0],
    [0.75, 0, 1, 0.15],
  ],
  D: [
    [0, 0, 0, 1],
    [0, 1, 0.65, 1],
    [0.65, 1, 1, 0.72],
    [1, 0.72, 1, 0.28],
    [1, 0.28, 0.65, 0],
    [0.65, 0, 0, 0],
  ],
  E: [
    [0, 0, 0, 1],
    [0, 1, 0.95, 1],
    [0, 0.52, 0.78, 0.52],
    [0, 0, 0.95, 0],
  ],
  F: [
    [0, 0, 0, 1],
    [0, 1, 0.95, 1],
    [0, 0.52, 0.78, 0.52],
  ],
  G: [
    [1, 0.85, 0.75, 1],
    [0.75, 1, 0.25, 1],
    [0.25, 1, 0, 0.75],
    [0, 0.75, 0, 0.25],
    [0, 0.25, 0.25, 0],
    [0.25, 0, 0.8, 0],
    [0.8, 0, 1, 0.22],
    [1, 0.22, 1, 0.48],
    [1, 0.48, 0.55, 0.48],
  ],
  H: [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 0.5, 1, 0.5],
  ],
  I: [
    [0.2, 1, 0.8, 1],
    [0.5, 0, 0.5, 1],
    [0.2, 0, 0.8, 0],
  ],
  J: [
    [0.25, 1, 0.95, 1],
    [0.75, 1, 0.75, 0.22],
    [0.75, 0.22, 0.5, 0],
    [0.5, 0, 0.2, 0],
    [0.2, 0, 0, 0.22],
  ],
  K: [
    [0, 0, 0, 1],
    [1, 1, 0, 0.45],
    [0.25, 0.58, 1, 0],
  ],
  L: [
    [0, 1, 0, 0],
    [0, 0, 0.95, 0],
  ],
  M: [
    [0, 0, 0, 1],
    [0, 1, 0.5, 0.42],
    [0.5, 0.42, 1, 1],
    [1, 1, 1, 0],
  ],
  N: [
    [0, 0, 0, 1],
    [0, 1, 1, 0],
    [1, 0, 1, 1],
  ],
  O: [
    [0.22, 1, 0.78, 1],
    [0.78, 1, 1, 0.75],
    [1, 0.75, 1, 0.25],
    [1, 0.25, 0.78, 0],
    [0.78, 0, 0.22, 0],
    [0.22, 0, 0, 0.25],
    [0, 0.25, 0, 0.75],
    [0, 0.75, 0.22, 1],
  ],
  P: [
    [0, 0, 0, 1],
    [0, 1, 0.75, 1],
    [0.75, 1, 1, 0.8],
    [1, 0.8, 1, 0.65],
    [1, 0.65, 0.75, 0.48],
    [0.75, 0.48, 0, 0.48],
  ],
  Q: [
    [0.22, 1, 0.78, 1],
    [0.78, 1, 1, 0.75],
    [1, 0.75, 1, 0.25],
    [1, 0.25, 0.78, 0],
    [0.78, 0, 0.22, 0],
    [0.22, 0, 0, 0.25],
    [0, 0.25, 0, 0.75],
    [0, 0.75, 0.22, 1],
    [0.6, 0.28, 1, 0],
  ],
  R: [
    [0, 0, 0, 1],
    [0, 1, 0.75, 1],
    [0.75, 1, 1, 0.8],
    [1, 0.8, 1, 0.65],
    [1, 0.65, 0.75, 0.48],
    [0.75, 0.48, 0, 0.48],
    [0.55, 0.48, 1, 0],
  ],
  S: [
    [0.95, 0.85, 0.75, 1],
    [0.75, 1, 0.22, 1],
    [0.22, 1, 0, 0.8],
    [0, 0.8, 0.22, 0.55],
    [0.22, 0.55, 0.78, 0.45],
    [0.78, 0.45, 1, 0.22],
    [1, 0.22, 0.75, 0],
    [0.75, 0, 0.22, 0],
    [0.22, 0, 0, 0.15],
  ],
  T: [
    [0, 1, 1, 1],
    [0.5, 0, 0.5, 1],
  ],
  U: [
    [0, 1, 0, 0.25],
    [0, 0.25, 0.25, 0],
    [0.25, 0, 0.75, 0],
    [0.75, 0, 1, 0.25],
    [1, 0.25, 1, 1],
  ],
  V: [
    [0, 1, 0.5, 0],
    [0.5, 0, 1, 1],
  ],
  W: [
    [0, 1, 0.22, 0],
    [0.22, 0, 0.5, 0.55],
    [0.5, 0.55, 0.78, 0],
    [0.78, 0, 1, 1],
  ],
  X: [
    [0, 1, 1, 0],
    [1, 1, 0, 0],
  ],
  Y: [
    [0, 1, 0.5, 0.5],
    [1, 1, 0.5, 0.5],
    [0.5, 0.5, 0.5, 0],
  ],
  Z: [
    [0, 1, 1, 1],
    [1, 1, 0, 0],
    [0, 0, 1, 0],
  ],
  "0": [
    [0.22, 1, 0.78, 1],
    [0.78, 1, 1, 0.75],
    [1, 0.75, 1, 0.25],
    [1, 0.25, 0.78, 0],
    [0.78, 0, 0.22, 0],
    [0.22, 0, 0, 0.25],
    [0, 0.25, 0, 0.75],
    [0, 0.75, 0.22, 1],
    [0.15, 0.2, 0.85, 0.8],
  ],
  "1": [
    [0.25, 0.8, 0.55, 1],
    [0.55, 1, 0.55, 0],
    [0.2, 0, 0.85, 0],
  ],
  "2": [
    [0, 0.78, 0.25, 1],
    [0.25, 1, 0.75, 1],
    [0.75, 1, 1, 0.78],
    [1, 0.78, 0, 0],
    [0, 0, 1, 0],
  ],
  "3": [
    [0.1, 0.85, 0.3, 1],
    [0.3, 1, 0.78, 1],
    [0.78, 1, 1, 0.78],
    [1, 0.78, 0.75, 0.52],
    [0.4, 0.52, 0.75, 0.52],
    [0.75, 0.52, 1, 0.25],
    [1, 0.25, 0.75, 0],
    [0.75, 0, 0.25, 0],
    [0.25, 0, 0.05, 0.18],
  ],
  "4": [
    [0.75, 0, 0.75, 1],
    [0.75, 1, 0, 0.35],
    [0, 0.35, 1, 0.35],
  ],
  "5": [
    [0.95, 1, 0.1, 1],
    [0.1, 1, 0.05, 0.55],
    [0.05, 0.55, 0.75, 0.55],
    [0.75, 0.55, 1, 0.32],
    [1, 0.32, 0.75, 0],
    [0.75, 0, 0.22, 0],
    [0.22, 0, 0, 0.15],
  ],
  "6": [
    [0.85, 0.9, 0.6, 1],
    [0.6, 1, 0.22, 1],
    [0.22, 1, 0, 0.7],
    [0, 0.7, 0, 0.22],
    [0, 0.22, 0.25, 0],
    [0.25, 0, 0.75, 0],
    [0.75, 0, 1, 0.25],
    [1, 0.25, 0.75, 0.52],
    [0.75, 0.52, 0, 0.52],
  ],
  "7": [
    [0, 1, 1, 1],
    [1, 1, 0.35, 0],
  ],
  "8": [
    [0.25, 1, 0.75, 1],
    [0.75, 1, 0.95, 0.78],
    [0.95, 0.78, 0.75, 0.52],
    [0.75, 0.52, 0.25, 0.52],
    [0.25, 0.52, 0.05, 0.78],
    [0.05, 0.78, 0.25, 1],
    [0.75, 0.52, 1, 0.25],
    [1, 0.25, 0.75, 0],
    [0.75, 0, 0.25, 0],
    [0.25, 0, 0, 0.25],
    [0, 0.25, 0.25, 0.52],
  ],
  "9": [
    [0.15, 0.1, 0.4, 0],
    [0.4, 0, 0.78, 0],
    [0.78, 0, 1, 0.28],
    [1, 0.28, 1, 0.78],
    [1, 0.78, 0.75, 1],
    [0.75, 1, 0.25, 1],
    [0.25, 1, 0, 0.75],
    [0, 0.75, 0.25, 0.48],
    [0.25, 0.48, 1, 0.48],
  ],
  "-": [[0.15, 0.5, 0.85, 0.5]],
  _: [[0, 0, 1, 0]],
  ".": [[0.42, 0.04, 0.58, 0.04]],
  ":": [
    [0.45, 0.72, 0.55, 0.72],
    [0.45, 0.22, 0.55, 0.22],
  ],
  "/": [[0.15, 0, 0.85, 1]],
  "+": [
    [0.15, 0.5, 0.85, 0.5],
    [0.5, 0.15, 0.5, 0.85],
  ],
};

function normalizeLines(text: string): string[] {
  const raw = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  const lines = raw.split(/\r?\n/).map((l) => l.trim());
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

const STENCIL_GLYPHS: Record<string, StrokeSegment[]> = {
  A: [
    [0, 0, 0.42, 1],
    [0.58, 1, 1, 0],
    [0.22, 0.35, 0.78, 0.35],
  ],
  B: [
    [0, 0, 0, 1],
    [0.22, 1, 0.75, 1],
    [0.75, 1, 0.9, 0.82],
    [0.9, 0.82, 0.75, 0.52],
    [0.22, 0.52, 0.8, 0.52],
    [0.8, 0.52, 1, 0.32],
    [1, 0.32, 0.8, 0],
    [0.8, 0, 0.22, 0],
  ],
  D: [
    [0, 0, 0, 1],
    [0.22, 1, 0.65, 1],
    [0.65, 1, 1, 0.72],
    [1, 0.72, 1, 0.28],
    [1, 0.28, 0.65, 0],
    [0.65, 0, 0.22, 0],
  ],
  O: [
    [0.36, 1, 0.25, 1],
    [0.25, 1, 0, 0.75],
    [0, 0.75, 0, 0.25],
    [0, 0.25, 0.25, 0],
    [0.25, 0, 0.36, 0],
    [0.64, 1, 0.75, 1],
    [0.75, 1, 1, 0.75],
    [1, 0.75, 1, 0.25],
    [1, 0.25, 0.75, 0],
    [0.75, 0, 0.64, 0],
  ],
  P: [
    [0, 0, 0, 1],
    [0.22, 1, 0.75, 1],
    [0.75, 1, 1, 0.82],
    [1, 0.82, 1, 0.65],
    [1, 0.65, 0.75, 0.48],
    [0.75, 0.48, 0.22, 0.48],
  ],
  Q: [
    [0.36, 1, 0.25, 1],
    [0.25, 1, 0, 0.75],
    [0, 0.75, 0, 0.25],
    [0, 0.25, 0.25, 0],
    [0.25, 0, 0.36, 0],
    [0.64, 1, 0.75, 1],
    [0.75, 1, 1, 0.75],
    [1, 0.75, 1, 0.25],
    [1, 0.25, 0.75, 0],
    [0.75, 0, 0.64, 0],
    [0.6, 0.25, 1, -0.08],
  ],
  R: [
    [0, 0, 0, 1],
    [0.22, 1, 0.75, 1],
    [0.75, 1, 1, 0.82],
    [1, 0.82, 1, 0.65],
    [1, 0.65, 0.75, 0.48],
    [0.75, 0.48, 0.22, 0.48],
    [0.45, 0.48, 1, 0],
  ],
  "0": [
    [0.36, 1, 0.25, 1],
    [0.25, 1, 0, 0.75],
    [0, 0.75, 0, 0.25],
    [0, 0.25, 0.25, 0],
    [0.25, 0, 0.36, 0],
    [0.64, 1, 0.75, 1],
    [0.75, 1, 1, 0.75],
    [1, 0.75, 1, 0.25],
    [1, 0.25, 0.75, 0],
    [0.75, 0, 0.64, 0],
  ],
  "4": [
    [0.75, 0, 0.75, 1],
    [0.75, 1, 0, 0.32],
    [0, 0.32, 0.54, 0.32],
    [0.88, 0.32, 1, 0.32],
  ],
  "6": [
    [0.85, 0.88, 0.6, 1],
    [0.6, 1, 0.25, 1],
    [0.25, 1, 0, 0.72],
    [0, 0.72, 0, 0.25],
    [0, 0.25, 0.25, 0],
    [0.25, 0, 0.75, 0],
    [0.75, 0, 1, 0.22],
    [1, 0.22, 1, 0.38],
    [1, 0.38, 0.75, 0.55],
    [0.75, 0.55, 0.22, 0.55],
  ],
  "8": [
    [0.22, 0.52, 0.78, 0.52],
    [0.22, 0.52, 0, 0.72],
    [0, 0.72, 0.22, 1],
    [0.22, 1, 0.38, 1],
    [0.62, 1, 0.78, 1],
    [0.78, 1, 1, 0.72],
    [1, 0.72, 0.78, 0.52],
    [0.22, 0.52, 0, 0.3],
    [0, 0.3, 0.22, 0],
    [0.22, 0, 0.38, 0],
    [0.62, 0, 0.78, 0],
    [0.78, 0, 1, 0.3],
    [1, 0.3, 0.78, 0.52],
  ],
  "9": [
    [0.15, 0.12, 0.4, 0],
    [0.4, 0, 0.75, 0],
    [0.75, 0, 1, 0.28],
    [1, 0.28, 1, 0.75],
    [1, 0.75, 0.75, 1],
    [0.75, 1, 0.25, 1],
    [0.25, 1, 0, 0.78],
    [0, 0.78, 0, 0.62],
    [0, 0.62, 0.25, 0.45],
    [0.25, 0.45, 0.78, 0.45],
  ],
};

function getFontMetrics(fontSize: number, font: TextFont) {
  if (font === "bold") {
    return {
      charW: fontSize * 0.72,
      gap: fontSize * 0.28,
      lineStep: fontSize * 1.42,
      strokeWidth: Math.max(0.85, fontSize * 0.21),
    };
  }
  return {
    charW: fontSize * 0.62,
    gap: fontSize * 0.24,
    lineStep: fontSize * 1.38,
    strokeWidth: Math.max(0.6, fontSize * 0.14),
  };
}

/** Computes the bounding box `{ width, height }` (in mm) of multi-line vector stroke text at `fontSize`. */
export function measureStrokeText(
  text: string,
  fontSize: number,
  font: TextFont = "sans",
): { width: number; height: number } {
  const lines = normalizeLines(text);
  if (lines.length === 0) return { width: 0, height: fontSize };
  const { charW, gap, lineStep } = getFontMetrics(fontSize, font);
  const maxW = Math.max(0, ...lines.map((l) => (l.length > 0 ? l.length * charW + (l.length - 1) * gap : 0)));
  const totalH = fontSize + (lines.length - 1) * lineStep;
  return { width: maxW, height: totalH };
}

/** Computes padded axis-aligned exclusion dimensions `{ w, h }` (in mm) around a text feature for pattern/flute clearance. */
export function getTextExclusionSize(
  f: { text: string; fontSize: number; rotation?: number; font?: TextFont },
  marginMm = 3,
): { w: number; h: number } {
  const font = f.font ?? "sans";
  const { width, height } = measureStrokeText(f.text, f.fontSize, font);
  const { strokeWidth } = getFontMetrics(f.fontSize, font);
  const pad = marginMm * 2 + strokeWidth;
  const quarter = Math.abs(f.rotation ?? 0) % 180 === 90;
  return {
    w: (quarter ? height : width) + pad,
    h: (quarter ? width : height) + pad,
  };
}

/**
 * Returns text stroke segments (single or multi-line) centered around (0, 0) in mm.
 */
export function layoutStrokeText(
  text: string,
  fontSize: number,
  align: TextAlign = "center",
  font: TextFont = "sans",
): {
  segments: StrokeSegment[];
  groups: StrokeSegment[][];
  strokeWidth: number;
  width: number;
  height: number;
} {
  const lines = normalizeLines(text);
  const { charW, gap, lineStep, strokeWidth } = getFontMetrics(fontSize, font);
  const lineWidths = lines.map((l) => (l.length > 0 ? l.length * charW + (l.length - 1) * gap : 0));
  const totalW = lineWidths.length > 0 ? Math.max(...lineWidths) : 0;
  const totalH = lines.length > 0 ? fontSize + (lines.length - 1) * lineStep : fontSize;

  const segments: StrokeSegment[] = [];
  const groups: StrokeSegment[][] = [];
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const lineW = lineWidths[li];
    const startX = align === "left" ? -totalW / 2 : align === "right" ? totalW / 2 - lineW : -lineW / 2;
    const startY = totalH / 2 - fontSize - li * lineStep;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const glyph = (font === "stencil" ? STENCIL_GLYPHS[ch] : undefined) ?? GLYPHS[ch];
      if (!glyph) continue;
      const ox = startX + i * (charW + gap);
      const charSegs: StrokeSegment[] = [];
      for (const [x1, y1, x2, y2] of glyph) {
        const seg: StrokeSegment = [ox + x1 * charW, startY + y1 * fontSize, ox + x2 * charW, startY + y2 * fontSize];
        segments.push(seg);
        charSegs.push(seg);
      }
      if (charSegs.length > 0) groups.push(charSegs);
    }
  }
  return { segments, groups, strokeWidth, width: totalW, height: totalH };
}
