import { describe, expect, it } from "vitest";
import { resolveBadgeOverlaps, type BadgeRect } from "../src/ui/viewport/badgeLayout";

function overlaps(a: BadgeRect, b: BadgeRect, gap = 0): boolean {
  return Math.abs(b.x - a.x) < (a.w + b.w) / 2 + gap && Math.abs(b.y - a.y) < (a.h + b.h) / 2 + gap;
}

describe("resolveBadgeOverlaps", () => {
  it("separates overlapping horizontal dimension badges cleanly (screenshot case)", () => {
    const rects: BadgeRect[] = [
      { x: 200, y: 200, w: 96, h: 24 }, // L 28.0 mm
      { x: 240, y: 202, w: 80, h: 24 }, // 0.0 mm
      { x: 245, y: 170, w: 86, h: 24 }, // 57.5 mm
    ];
    const out = resolveBadgeOverlaps(rects, 6, 800, 600);
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        expect(overlaps(out[i], out[j], 5.5)).toBe(false);
      }
    }
  });

  it("separates badges placed at identical coordinates", () => {
    const rects: BadgeRect[] = [
      { x: 150, y: 150, w: 80, h: 22 },
      { x: 150, y: 150, w: 80, h: 22 },
    ];
    const out = resolveBadgeOverlaps(rects, 6, 800, 600);
    expect(overlaps(out[0], out[1], 5.5)).toBe(false);
  });

  it("leaves non-overlapping badges untouched", () => {
    const rects: BadgeRect[] = [
      { x: 100, y: 100, w: 70, h: 22 },
      { x: 300, y: 100, w: 70, h: 22 },
      { x: 200, y: 240, w: 70, h: 22 },
    ];
    const out = resolveBadgeOverlaps(rects, 6, 800, 600);
    expect(out).toEqual(rects);
  });

  it("clamps badges inside the viewport bounds", () => {
    const rects: BadgeRect[] = [
      { x: 10, y: 5, w: 80, h: 22 },
      { x: 10, y: 5, w: 80, h: 22 },
    ];
    const out = resolveBadgeOverlaps(rects, 6, 400, 300);
    for (const r of out) {
      expect(r.x).toBeGreaterThanOrEqual(r.w / 2);
      expect(r.x).toBeLessThanOrEqual(400 - r.w / 2);
      expect(r.y).toBeGreaterThanOrEqual(r.h / 2);
      expect(r.y).toBeLessThanOrEqual(300 - r.h / 2);
    }
  });
});
