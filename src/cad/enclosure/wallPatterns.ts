import type { CrossSection } from "manifold-3d";
import type { WallPattern } from "./enclosureTypes";
import { getApi, safeDelete } from "./manifoldPrimitives";

interface PatternBuildCtx {
  CrossSection: ReturnType<typeof getApi>["CrossSection"];
  bars: CrossSection[];
  availW: number;
  availH: number;
  wrapX: boolean;
  wrapCols?: number;
  pushBar: (x1: number, y1: number, x2: number, y2: number, thickness?: number) => void;
}

type PatternBuilder = (ctx: PatternBuildCtx) => void;

const WALL_PATTERN_PERIOD_X: Partial<Record<WallPattern, number>> = {
  diamond: 7.0,
  dots: 5.4,
  hex: Math.sqrt(3) * 3.2 + 1.6,
  triangles: (Math.sqrt(3) * 2.6 + 1.4) * 0.54 * 2,
  grid: 5.4,
  chevron: 15.0,
  waves: 16.0,
  weave: 8.8,
  scales: 9.2,
  geo: 16.0,
  voronoi: 16.8,
};

interface StaggeredGridOpts {
  bars: CrossSection[];
  availW: number;
  availH: number;
  wrapX: boolean;
  r: number;
  dx: number;
  dy: number;
  makeShape: (x: number, y: number) => CrossSection;
}

function pushStaggeredGrid({ bars, availW, availH, wrapX, r, dx, dy, makeShape }: StaggeredGridOpts): void {
  const cols = Math.floor((availW - 2 * r) / dx) + 1;
  const rowsFit = Math.floor((availH - 2 * r) / dy) + 1;
  // Fall back to one centered row when availH < 2 * r; buildWallPattern2D clips it to availH.
  const clipY = rowsFit < 1;
  const rows = clipY ? 1 : rowsFit;
  const colStart = wrapX ? -1 : 0;
  const colEnd = wrapX ? cols : cols - 1;
  for (let row = 0; row < rows; row++) {
    const y = -((rows - 1) * dy) / 2 + row * dy;
    const xShift = row % 2 === 1 ? dx / 2 : 0;
    for (let col = colStart; col <= colEnd; col++) {
      const x = -((cols - 1) * dx) / 2 + col * dx + xShift;
      if ((!wrapX && Math.abs(x) + r > availW / 2) || (!clipY && Math.abs(y) + r > availH / 2)) continue;
      bars.push(makeShape(x, y));
    }
  }
}

function buildFlutes({ availW, availH, pushBar }: PatternBuildCtx): void {
  const pitch = 4.2;
  const count = Math.floor(availW / pitch);
  for (let i = 0; i < count; i++) {
    const x = -((count - 1) * pitch) / 2 + i * pitch;
    pushBar(x, -availH / 2 + 0.5, x, availH / 2 - 0.5, 1.3);
  }
}

function buildRings({ availW, availH, pushBar }: PatternBuildCtx): void {
  const pitch = 4.2;
  const count = Math.floor(availH / pitch);
  for (let i = 0; i < count; i++) {
    const y = -((count - 1) * pitch) / 2 + i * pitch;
    pushBar(-availW / 2 + 0.5, y, availW / 2 - 0.5, y, 1.3);
  }
}

function buildChevron({ availW, availH, pushBar }: PatternBuildCtx): void {
  const colW = 7.5;
  const rowH = 5.2;
  const halfCols = Math.floor((Math.ceil(availW / colW) + 2) / 2);
  const halfRows = Math.floor((Math.ceil(availH / rowH) + 2) / 2);
  for (let c = -halfCols; c <= halfCols; c++) {
    const x0 = c * colW;
    const up = c % 2 === 0;
    for (let r = -halfRows; r <= halfRows; r++) {
      const y0 = r * rowH;
      pushBar(x0, up ? y0 : y0 + rowH, x0 + colW, up ? y0 + rowH : y0);
    }
  }
}

function buildDiamond({ availW, availH, pushBar }: PatternBuildCtx): void {
  const pitch = 7.0;
  const half = Math.floor((Math.ceil((availW + availH) / pitch) + 2) / 2);
  for (let i = -half; i <= half; i++) {
    const off = i * pitch;
    pushBar(off - availH / 2, -availH / 2, off + availH / 2, availH / 2);
    pushBar(off + availH / 2, -availH / 2, off - availH / 2, availH / 2);
  }
}

function buildDots({ CrossSection, bars, availW, availH, wrapX }: PatternBuildCtx): void {
  pushStaggeredGrid({
    bars,
    availW,
    availH,
    wrapX,
    r: 1.65,
    dx: 5.4,
    dy: 4.7,
    makeShape: (x, y) => {
      let c: CrossSection | null = null;
      try {
        c = CrossSection.circle(1.65, 16);
        return c.translate([x, y]);
      } finally {
        safeDelete(c);
      }
    },
  });
}

function buildHex({ CrossSection, bars, availW, availH, wrapX }: PatternBuildCtx): void {
  const r = 3.2;
  const rib = 1.6;
  pushStaggeredGrid({
    bars,
    availW,
    availH,
    wrapX,
    r,
    dx: Math.sqrt(3) * r + rib,
    dy: 1.5 * r + (Math.sqrt(3) / 2) * rib,
    makeShape: (x, y) => {
      let hex: CrossSection | null = null;
      let rot: CrossSection | null = null;
      try {
        hex = CrossSection.circle(r, 6);
        rot = hex.rotate(30);
        return rot.translate([x, y]);
      } finally {
        safeDelete(rot, hex);
      }
    },
  });
}

function buildWaves({ CrossSection, bars, availW, availH }: PatternBuildCtx): void {
  const pitch = 5.2;
  const amp = 1.75;
  const halfT = 0.65;
  const halfRows = Math.floor((Math.ceil(availH / pitch) + 2) / 2);
  const k = (2 * Math.PI) / 16;
  for (let r = -halfRows; r <= halfRows; r++) {
    const y0 = r * pitch;
    const topPts: [number, number][] = [];
    const botPts: [number, number][] = [];
    for (let x = -availW / 2 - 1; x <= availW / 2 + 1.01; x += 0.7) {
      const y = y0 + Math.sin(x * k) * amp;
      const dydx = Math.cos(x * k) * amp * k;
      const invLen = 1 / Math.hypot(1, dydx);
      topPts.push([x - dydx * invLen * halfT, y + invLen * halfT]);
      botPts.push([x + dydx * invLen * halfT, y - invLen * halfT]);
    }
    bars.push(CrossSection.ofPolygons([[...botPts, ...topPts.reverse()]]));
  }
}

function buildTriangles({ CrossSection, bars, availW, availH, wrapX }: PatternBuildCtx): void {
  const r = 2.6;
  const rib = 1.4;
  const dx = (Math.sqrt(3) * r + rib) * 0.54;
  const dy = 1.5 * r + rib * 0.9;
  const halfW = (Math.sqrt(3) / 2) * r;
  const halfH = 0.75 * r;
  const cols = Math.floor(availW / dx) + 2;
  const rows = Math.floor((availH - 2 * halfH) / dy) + 1;
  for (let row = 0; row < rows; row++) {
    const yBase = -((rows - 1) * dy) / 2 + row * dy;
    for (let col = 0; col < cols; col++) {
      const x = -((cols - 1) * dx) / 2 + col * dx;
      const flip = (row + col) % 2 === 1;
      const y = yBase + (flip ? r * 0.25 : -r * 0.25);
      if ((!wrapX && Math.abs(x) + halfW > availW / 2) || Math.abs(yBase) + halfH > availH / 2) continue;
      let tri: CrossSection | null = null;
      let rot: CrossSection | null = null;
      try {
        tri = CrossSection.circle(r, 3);
        rot = tri.rotate(flip ? -90 : 90);
        bars.push(rot.translate([x, y]));
      } finally {
        safeDelete(rot, tri);
      }
    }
  }
}

function buildGrid({ CrossSection, bars, availW, availH }: PatternBuildCtx): void {
  const pitch = 5.4;
  const sq = 3.4;
  const cols = Math.floor((availW - sq) / pitch) + 1;
  const rows = Math.floor((availH - sq) / pitch) + 1;
  for (let row = 0; row < rows; row++) {
    const y = -((rows - 1) * pitch) / 2 + row * pitch;
    for (let col = 0; col < cols; col++) {
      const x = -((cols - 1) * pitch) / 2 + col * pitch;
      let cell: CrossSection | null = null;
      try {
        cell = CrossSection.square([sq, sq], true);
        bars.push(cell.translate([x, y]));
      } finally {
        safeDelete(cell);
      }
    }
  }
}

function buildWeave({ CrossSection, bars, availW, availH }: PatternBuildCtx): void {
  const bw = 7.4;
  const bh = 3.2;
  const dx = bw + 1.4;
  const dy = bh + 1.4;
  const halfCols = Math.floor((Math.ceil(availW / dx) + 2) / 2);
  const rows = Math.floor((availH - bh) / dy) + 1;
  for (let row = 0; row < rows; row++) {
    const y = -((rows - 1) * dy) / 2 + row * dy;
    const xShift = row % 2 === 1 ? dx / 2 : 0;
    for (let col = -halfCols; col <= halfCols; col++) {
      const x = col * dx + xShift;
      if (Math.abs(x) - bw / 2 > availW / 2) continue;
      let cell: CrossSection | null = null;
      try {
        cell = CrossSection.square([bw, bh], true);
        bars.push(cell.translate([x, y]));
      } finally {
        safeDelete(cell);
      }
    }
  }
}

function buildScales({ availW, availH, pushBar }: PatternBuildCtx): void {
  const r = 4.6;
  const dx = 9.2;
  const dy = 4.2;
  const halfCols = Math.floor((Math.ceil(availW / dx) + 2) / 2);
  const halfRows = Math.floor((Math.ceil(availH / dy) + 2) / 2);
  const steps = 6;
  for (let row = -halfRows; row <= halfRows; row++) {
    const y0 = row * dy;
    const xShift = Math.abs(row) % 2 === 1 ? dx / 2 : 0;
    for (let col = -halfCols; col <= halfCols; col++) {
      const cx = col * dx + xShift;
      for (let s = 0; s < steps; s++) {
        const a0 = ((20 + (140 * s) / steps) * Math.PI) / 180;
        const a1 = ((20 + (140 * (s + 1)) / steps) * Math.PI) / 180;
        pushBar(cx + Math.cos(a0) * r, y0 + Math.sin(a0) * r, cx + Math.cos(a1) * r, y0 + Math.sin(a1) * r, 1.05);
      }
    }
  }
}

function clipHalfPlane(poly: [number, number][], nx: number, ny: number, d: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = nx * a[0] + ny * a[1] - d;
    const db = nx * b[0] + ny * b[1] - d;
    if (da <= 0) out.push(a);
    if (da <= 0 !== db <= 0) {
      const t = da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

function buildVoronoi({ CrossSection, bars, availW, availH, wrapCols }: PatternBuildCtx): void {
  const pitch = 8.4;
  const rib = 1.5;
  const halfCols = Math.floor((Math.ceil(availW / pitch) + 2) / 2);
  const halfRows = Math.floor((Math.ceil(availH / pitch) + 2) / 2);
  const seedPt = (c: number, r: number): [number, number] => {
    const hc = wrapCols ? ((c % wrapCols) + wrapCols) % wrapCols : c;
    const h1 = Math.sin(hc * 12.9898 + r * 78.233) * 43758.5453;
    const h2 = Math.sin(hc * 93.989 + r * 67.345) * 24634.6345;
    return [
      c * pitch + (h1 - Math.floor(h1) - 0.5) * pitch * 0.62,
      r * pitch + (h2 - Math.floor(h2) - 0.5) * pitch * 0.62,
    ];
  };
  for (let r = -halfRows; r <= halfRows; r++) {
    for (let c = -halfCols; c <= halfCols; c++) {
      const [sx, sy] = seedPt(c, r);
      if (Math.abs(sx) > availW / 2 + pitch || Math.abs(sy) > availH / 2 + pitch) continue;
      let poly: [number, number][] = [
        [sx - pitch, sy - pitch],
        [sx + pitch, sy - pitch],
        [sx + pitch, sy + pitch],
        [sx - pitch, sy + pitch],
      ];
      for (let dr = -1; dr <= 1 && poly.length >= 3; dr++) {
        for (let dc = -1; dc <= 1 && poly.length >= 3; dc++) {
          if (dr === 0 && dc === 0) continue;
          const [nx, ny] = seedPt(c + dc, r + dr);
          const dist = Math.hypot(nx - sx, ny - sy);
          if (dist < 0.5) continue;
          const ux = (nx - sx) / dist;
          const uy = (ny - sy) / dist;
          poly = clipHalfPlane(poly, ux, uy, ux * ((sx + nx) / 2) + uy * ((sy + ny) / 2) - rib / 2);
        }
      }
      if (poly.length >= 3) bars.push(CrossSection.ofPolygons([poly]));
    }
  }
}

function buildGeo({ availW, availH, pushBar }: PatternBuildCtx): void {
  const dx = 16;
  const dy = 13.8;
  const halfCols = Math.floor((Math.ceil(availW / dx) + 2) / 2);
  const halfRows = Math.floor((Math.ceil(availH / dy) + 2) / 2);
  for (let row = -halfRows; row <= halfRows; row++) {
    const xShift = (Math.abs(row) % 2) * (dx / 2);
    for (let col = -halfCols; col <= halfCols; col++) {
      const cx = col * dx + xShift;
      const cy = row * dy;
      for (const baseDeg of [0, 120, 240]) {
        const a0 = (baseDeg * Math.PI) / 180;
        const a1 = ((baseDeg + 60) * Math.PI) / 180;
        const a2 = ((baseDeg - 60) * Math.PI) / 180;
        for (const rad of [6.2, 3.2]) {
          const vx = cx + Math.cos(a0) * rad;
          const vy = cy + Math.sin(a0) * rad;
          pushBar(vx, vy, cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad, 0.95);
          pushBar(vx, vy, cx + Math.cos(a2) * rad, cy + Math.sin(a2) * rad, 0.95);
        }
      }
    }
  }
}

const PATTERN_BUILDERS: Record<WallPattern, PatternBuilder> = {
  flutes: buildFlutes,
  rings: buildRings,
  chevron: buildChevron,
  diamond: buildDiamond,
  dots: buildDots,
  hex: buildHex,
  waves: buildWaves,
  triangles: buildTriangles,
  grid: buildGrid,
  weave: buildWeave,
  scales: buildScales,
  voronoi: buildVoronoi,
  geo: buildGeo,
};

/** Returns the horizontal repeat period (mm) for seamless cylindrical wrapping, or `null` if non-periodic. */
export function getWallPatternPeriodX(pattern: WallPattern): number | null {
  return WALL_PATTERN_PERIOD_X[pattern] ?? null;
}

/**
 * Builds a clipped 2D `CrossSection` of decorative wall grooves centered at `(0, 0)`
 * within `[-availW/2, availW/2] × [-availH/2, availH/2]`, with optional 2D cutout exclusions.
 */
export function buildWallPattern2D(
  availW: number,
  availH: number,
  pattern: WallPattern,
  exclusions: { cx: number; cy: number; w: number; h: number }[],
  clipProfile?: CrossSection | null,
  wrapCols?: number,
  wrapX = false,
): CrossSection | null {
  const { CrossSection } = getApi();
  const bars: CrossSection[] = [];
  const pushBar = (x1: number, y1: number, x2: number, y2: number, thickness = 1.1) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    let sq: CrossSection | null = null;
    let rot: CrossSection | null = null;
    try {
      sq = CrossSection.square([len + thickness * 0.4, thickness], true);
      rot = sq.rotate(deg);
      bars.push(rot.translate([(x1 + x2) / 2, (y1 + y2) / 2]));
    } finally {
      safeDelete(rot, sq);
    }
  };

  try {
    PATTERN_BUILDERS[pattern]({ CrossSection, bars, availW, availH, wrapX, wrapCols, pushBar });
    if (bars.length === 0) return null;

    let combined: CrossSection | null = null;
    let bounds: CrossSection | null = null;
    let clipped: CrossSection | null = null;
    try {
      combined = CrossSection.union(bars);
      bounds = clipProfile ? null : CrossSection.square([availW, availH], true);
      clipped = combined.intersect(clipProfile ?? bounds!);
      for (const ex of exclusions) {
        let rawBox: CrossSection | null = null;
        let box: CrossSection | null = null;
        let next: CrossSection | null = null;
        try {
          rawBox = CrossSection.square([ex.w, ex.h], true);
          box = rawBox.translate([ex.cx, ex.cy]);
          next = clipped.subtract(box);
          clipped.delete();
          clipped = next;
          next = null;
        } finally {
          safeDelete(rawBox, box, next);
        }
      }
      const out = clipped;
      clipped = null;
      return out;
    } finally {
      safeDelete(combined, bounds, clipped);
    }
  } finally {
    safeDelete(...bars);
  }
}
