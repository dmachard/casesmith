import type { CrossSection } from "manifold-3d";
import type { WallPattern } from "./enclosureTypes";
import { getApi, safeDelete } from "./manifoldPrimitives";

/**
 * Builds a clipped 2D `CrossSection` of decorative wall grooves centered at `(0, 0)`
 * within `[-availW/2, availW/2] × [-availH/2, availH/2]`, with optional 2D cutout exclusions.
 */
export function buildWallPattern2D(
  availW: number,
  availH: number,
  pattern: WallPattern,
  exclusions: { cx: number; cy: number; w: number; h: number }[],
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
      for (let row = 0; row < rows; row++) {
        const y = -((rows - 1) * dy) / 2 + row * dy;
        const xShift = row % 2 === 1 ? dx / 2 : 0;
        for (let col = 0; col < cols; col++) {
          const x = -((cols - 1) * dx) / 2 + col * dx + xShift;
          if (Math.abs(x) + r > availW / 2 || Math.abs(y) + r > availH / 2) continue;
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
      for (let row = 0; row < rows; row++) {
        const y = -((rows - 1) * dy) / 2 + row * dy;
        const xShift = row % 2 === 1 ? dx / 2 : 0;
        for (let col = 0; col < cols; col++) {
          const x = -((cols - 1) * dx) / 2 + col * dx + xShift;
          if (Math.abs(x) + r > availW / 2 || Math.abs(y) + r > availH / 2) continue;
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
    } else {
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
      bounds = CrossSection.square([availW, availH], true);
      clipped = combined.intersect(bounds);
      for (const ex of exclusions) {
        let box: CrossSection | null = null;
        let next: CrossSection | null = null;
        try {
          box = CrossSection.square([ex.w, ex.h], true).translate([ex.cx, ex.cy]);
          next = clipped.subtract(box);
          clipped.delete();
          clipped = next;
          next = null;
        } finally {
          safeDelete(box, next);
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
