import type { CrossSection } from "manifold-3d";
import type { WallPattern } from "./enclosureTypes";
import { getApi, safeDelete } from "./manifoldPrimitives";

/** Returns the horizontal repeat period (mm) for seamless cylindrical wrapping, or `null` if non-periodic. */
export function getWallPatternPeriodX(pattern: WallPattern): number | null {
  switch (pattern) {
    case "diamond":
      return 7.0;
    case "dots":
      return 5.4;
    case "hex":
      return Math.sqrt(3) * 3.2 + 1.6;
    case "triangles":
      return (Math.sqrt(3) * 2.6 + 1.4) * 0.54 * 2;
    case "grid":
      return 5.4;
    case "chevron":
      return 15.0;
    case "waves":
      return 16.0;
    case "weave":
      return 8.8;
    case "scales":
      return 9.2;
    case "geo":
      return 16.0;
    case "voronoi":
      return 16.8;
    default:
      return null;
  }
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
  const w = 1.1;

  const pushBar = (x1: number, y1: number, x2: number, y2: number, thickness = w) => {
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
    if (pattern === "flutes") {
      const pitch = 4.2;
      const count = Math.floor(availW / pitch);
      for (let i = 0; i < count; i++) {
        const x = -((count - 1) * pitch) / 2 + i * pitch;
        pushBar(x, -availH / 2 + 0.5, x, availH / 2 - 0.5, 1.3);
      }
    } else if (pattern === "rings") {
      const pitch = 4.2;
      const count = Math.floor(availH / pitch);
      for (let i = 0; i < count; i++) {
        const y = -((count - 1) * pitch) / 2 + i * pitch;
        pushBar(-availW / 2 + 0.5, y, availW / 2 - 0.5, y, 1.3);
      }
    } else if (pattern === "chevron") {
      const colW = 7.5;
      const rowH = 5.2;
      const cols = Math.ceil(availW / colW) + 2;
      const rows = Math.ceil(availH / rowH) + 2;
      for (let c = -Math.floor(cols / 2); c <= Math.floor(cols / 2); c++) {
        const x0 = c * colW;
        const x1 = x0 + colW;
        const up = c % 2 === 0;
        for (let r = -Math.floor(rows / 2); r <= Math.floor(rows / 2); r++) {
          const y0 = r * rowH;
          pushBar(x0, up ? y0 : y0 + rowH, x1, up ? y0 + rowH : y0);
        }
      }
    } else if (pattern === "diamond") {
      const pitch = 7.0;
      const span = availW + availH;
      const count = Math.ceil(span / pitch) + 2;
      for (let i = -Math.floor(count / 2); i <= Math.floor(count / 2); i++) {
        const off = i * pitch;
        pushBar(off - availH / 2, -availH / 2, off + availH / 2, availH / 2);
        pushBar(off + availH / 2, -availH / 2, off - availH / 2, availH / 2);
      }
    } else if (pattern === "dots") {
      // Staggered hexagonal dimple grid
      const dx = 5.4;
      const dy = 4.7;
      const r = 1.65;
      const cols = Math.floor((availW - 2 * r) / dx) + 1;
      const rows = Math.floor((availH - 2 * r) / dy) + 1;
      const colStart = wrapX ? -1 : 0;
      const colEnd = wrapX ? cols : cols - 1;
      for (let row = 0; row < rows; row++) {
        const y = -((rows - 1) * dy) / 2 + row * dy;
        const xShift = row % 2 === 1 ? dx / 2 : 0;
        for (let col = colStart; col <= colEnd; col++) {
          const x = -((cols - 1) * dx) / 2 + col * dx + xShift;
          if ((!wrapX && Math.abs(x) + r > availW / 2) || Math.abs(y) + r > availH / 2) continue;
          let c: CrossSection | null = null;
          try {
            c = CrossSection.circle(r, 16);
            bars.push(c.translate([x, y]));
          } finally {
            safeDelete(c);
          }
        }
      }
    } else if (pattern === "hex") {
      // Staggered honeycomb hexagonal grid with uniform 1.6 mm ribs
      const r = 3.2;
      const rib = 1.6;
      const dx = Math.sqrt(3) * r + rib;
      const dy = 1.5 * r + (Math.sqrt(3) / 2) * rib;
      const cols = Math.floor((availW - 2 * r) / dx) + 1;
      const rows = Math.floor((availH - 2 * r) / dy) + 1;
      const colStart = wrapX ? -1 : 0;
      const colEnd = wrapX ? cols : cols - 1;
      for (let row = 0; row < rows; row++) {
        const y = -((rows - 1) * dy) / 2 + row * dy;
        const xShift = row % 2 === 1 ? dx / 2 : 0;
        for (let col = colStart; col <= colEnd; col++) {
          const x = -((cols - 1) * dx) / 2 + col * dx + xShift;
          if ((!wrapX && Math.abs(x) + r > availW / 2) || Math.abs(y) + r > availH / 2) continue;
          let hex: CrossSection | null = null;
          let rot: CrossSection | null = null;
          try {
            hex = CrossSection.circle(r, 6);
            rot = hex.rotate(30);
            bars.push(rot.translate([x, y]));
          } finally {
            safeDelete(rot, hex);
          }
        }
      }
    } else if (pattern === "waves") {
      const pitch = 5.2;
      const amp = 1.75;
      const period = 16;
      const halfT = 0.65;
      const rows = Math.ceil(availH / pitch) + 2;
      const step = 0.7;
      const xStart = -availW / 2 - 1;
      const xEnd = availW / 2 + 1;
      const k = (2 * Math.PI) / period;
      for (let r = -Math.floor(rows / 2); r <= Math.floor(rows / 2); r++) {
        const y0 = r * pitch;
        const topPts: [number, number][] = [];
        const botPts: [number, number][] = [];
        for (let x = xStart; x <= xEnd + 0.01; x += step) {
          const y = y0 + Math.sin(x * k) * amp;
          const dydx = Math.cos(x * k) * amp * k;
          const invLen = 1 / Math.hypot(1, dydx);
          const nx = -dydx * invLen * halfT;
          const ny = invLen * halfT;
          topPts.push([x + nx, y + ny]);
          botPts.push([x - nx, y - ny]);
        }
        bars.push(CrossSection.ofPolygons([[...botPts, ...topPts.reverse()]]));
      }
    } else if (pattern === "triangles") {
      const r = 2.6;
      const rib = 1.4;
      const dx = (Math.sqrt(3) * r + rib) * 0.54;
      const dy = 1.5 * r + rib * 0.9;
      const cols = Math.floor(availW / dx) + 2;
      const rows = Math.floor(availH / dy) + 2;
      for (let row = 0; row < rows; row++) {
        const yBase = -((rows - 1) * dy) / 2 + row * dy;
        for (let col = 0; col < cols; col++) {
          const x = -((cols - 1) * dx) / 2 + col * dx;
          const flip = (row + col) % 2 === 1;
          const y = yBase + (flip ? r * 0.25 : -r * 0.25);
          if ((!wrapX && Math.abs(x) + r > availW / 2) || Math.abs(y) + r > availH / 2) continue;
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
    } else if (pattern === "grid") {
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
    } else if (pattern === "weave") {
      const bw = 7.4;
      const bh = 3.2;
      const gap = 1.4;
      const dx = bw + gap;
      const dy = bh + gap;
      const cols = Math.ceil(availW / dx) + 2;
      const rows = Math.floor((availH - bh) / dy) + 1;
      for (let row = 0; row < rows; row++) {
        const y = -((rows - 1) * dy) / 2 + row * dy;
        const xShift = row % 2 === 1 ? dx / 2 : 0;
        for (let col = -Math.floor(cols / 2); col <= Math.floor(cols / 2); col++) {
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
    } else if (pattern === "scales") {
      const r = 4.6;
      const dx = 9.2;
      const dy = 4.2;
      const cols = Math.ceil(availW / dx) + 2;
      const rows = Math.ceil(availH / dy) + 2;
      const steps = 6;
      for (let row = -Math.floor(rows / 2); row <= Math.floor(rows / 2); row++) {
        const y0 = row * dy;
        const xShift = Math.abs(row) % 2 === 1 ? dx / 2 : 0;
        for (let col = -Math.floor(cols / 2); col <= Math.floor(cols / 2); col++) {
          const cx = col * dx + xShift;
          for (const rad of [r]) {
            for (let s = 0; s < steps; s++) {
              const a0 = ((20 + (140 * s) / steps) * Math.PI) / 180;
              const a1 = ((20 + (140 * (s + 1)) / steps) * Math.PI) / 180;
              pushBar(
                cx + Math.cos(a0) * rad,
                y0 + Math.sin(a0) * rad,
                cx + Math.cos(a1) * rad,
                y0 + Math.sin(a1) * rad,
                1.05,
              );
            }
          }
        }
      }
    } else if (pattern === "voronoi") {
      const pitch = 8.4;
      const rib = 1.5;
      const cols = Math.ceil(availW / pitch) + 2;
      const rows = Math.ceil(availH / pitch) + 2;
      const cMin = -Math.floor(cols / 2);
      const cMax = Math.floor(cols / 2);
      const rMin = -Math.floor(rows / 2);
      const rMax = Math.floor(rows / 2);
      const seedPt = (c: number, r: number): [number, number] => {
        const hc = wrapCols ? ((c % wrapCols) + wrapCols) % wrapCols : c;
        const h1 = Math.sin(hc * 12.9898 + r * 78.233) * 43758.5453;
        const h2 = Math.sin(hc * 93.989 + r * 67.345) * 24634.6345;
        const jx = (h1 - Math.floor(h1) - 0.5) * pitch * 0.62;
        const jy = (h2 - Math.floor(h2) - 0.5) * pitch * 0.62;
        return [c * pitch + jx, r * pitch + jy];
      };
      const clipHalf = (poly: [number, number][], nx: number, ny: number, d: number): [number, number][] => {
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
      };
      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          const [sx, sy] = seedPt(c, r);
          if (Math.abs(sx) > availW / 2 + pitch || Math.abs(sy) > availH / 2 + pitch) continue;
          let poly: [number, number][] = [
            [sx - pitch, sy - pitch],
            [sx + pitch, sy - pitch],
            [sx + pitch, sy + pitch],
            [sx - pitch, sy + pitch],
          ];
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const [nx, ny] = seedPt(c + dc, r + dr);
              const vx = nx - sx;
              const vy = ny - sy;
              const dist = Math.hypot(vx, vy);
              if (dist < 0.5) continue;
              const ux = vx / dist;
              const uy = vy / dist;
              const mx = (sx + nx) / 2;
              const my = (sy + ny) / 2;
              const d = ux * mx + uy * my - rib / 2;
              poly = clipHalf(poly, ux, uy, d);
              if (poly.length < 3) break;
            }
            if (poly.length < 3) break;
          }
          if (poly.length >= 3) {
            bars.push(CrossSection.ofPolygons([poly]));
          }
        }
      }
    } else if (pattern === "geo") {
      // Modern 3-way isometric nested-chevron pattern
      const dx = 16;
      const dy = 13.8;
      const cols = Math.ceil(availW / dx) + 2;
      const rows = Math.ceil(availH / dy) + 2;
      const rOuter = 6.2;
      const rInner = 3.2;
      for (let row = -Math.floor(rows / 2); row <= Math.floor(rows / 2); row++) {
        const xShift = (Math.abs(row) % 2) * (dx / 2);
        for (let col = -Math.floor(cols / 2); col <= Math.floor(cols / 2); col++) {
          const cx = col * dx + xShift;
          const cy = row * dy;
          for (const baseDeg of [0, 120, 240]) {
            const a0 = (baseDeg * Math.PI) / 180;
            const a1 = ((baseDeg + 60) * Math.PI) / 180;
            const a2 = ((baseDeg - 60) * Math.PI) / 180;
            for (const rad of [rOuter, rInner]) {
              const vx = cx + Math.cos(a0) * rad;
              const vy = cy + Math.sin(a0) * rad;
              pushBar(vx, vy, cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad, 0.95);
              pushBar(vx, vy, cx + Math.cos(a2) * rad, cy + Math.sin(a2) * rad, 0.95);
            }
          }
        }
      }
    }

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
