export interface BadgeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clampRects(rects: BadgeRect[], paneW: number, paneH: number): void {
  const clampW = Number.isFinite(paneW);
  const clampH = Number.isFinite(paneH);
  for (const r of rects) {
    if (clampW && paneW > r.w) r.x = Math.max(r.w / 2, Math.min(paneW - r.w / 2, r.x));
    if (clampH && paneH > r.h) r.y = Math.max(r.h / 2, Math.min(paneH - r.h / 2, r.y));
  }
}

function separatePair(a: BadgeRect, b: BadgeRect, i: number, j: number, gap: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ox = (a.w + b.w) / 2 + gap - Math.abs(dx);
  const oy = (a.h + b.h) / 2 + gap - Math.abs(dy);
  if (ox <= 0 || oy <= 0) return false;
  // Prefer vertical separation for wide horizontal pills unless horizontal gap is much smaller.
  if (oy <= ox * 1.15) {
    const dir = dy === 0 ? (i < j ? -1 : 1) : Math.sign(dy);
    const push = oy / 2;
    a.y -= dir * push;
    b.y += dir * push;
  } else {
    const dir = dx === 0 ? (i < j ? -1 : 1) : Math.sign(dx);
    const push = ox / 2;
    a.x -= dir * push;
    b.x += dir * push;
  }
  return true;
}

function separatePass(rects: BadgeRect[], gap: number): boolean {
  let moved = false;
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (separatePair(rects[i], rects[j], i, j, gap)) moved = true;
    }
  }
  return moved;
}

/** Iteratively pushes overlapping 2D screen-space badge rects apart (preferring vertical separation) within viewport bounds. */
export function resolveBadgeOverlaps(
  input: readonly BadgeRect[],
  gap = 6,
  paneW = Infinity,
  paneH = Infinity,
): BadgeRect[] {
  const rects = input.map((r) => ({ ...r }));
  for (let pass = 0; pass < 10; pass++) {
    const moved = separatePass(rects, gap);
    clampRects(rects, paneW, paneH);
    if (!moved) break;
  }
  return rects;
}

function readBadgeRect(el: HTMLElement | undefined): BadgeRect | null {
  if (!el || el.style.display === "none") return null;
  const x = parseFloat(el.style.left);
  const y = parseFloat(el.style.top);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, w: el.offsetWidth || 72, h: el.offsetHeight || 22 };
}

/** Reads visible dimension badges, separates any overlapping rects, and writes back adjusted screen coordinates. */
export function deoverlapBadges(elements: readonly HTMLElement[], paneW: number, paneH: number, gap = 6): void {
  if (typeof document === "undefined") return;
  const visible: HTMLElement[] = [];
  const rects: BadgeRect[] = [];
  for (const el of elements) {
    const rect = readBadgeRect(el);
    if (!rect) continue;
    visible.push(el);
    rects.push(rect);
  }
  if (rects.length < 2) return;
  const resolved = resolveBadgeOverlaps(rects, gap, paneW, paneH);
  for (let i = 0; i < visible.length; i++) {
    visible[i].style.left = `${resolved[i].x}px`;
    visible[i].style.top = `${resolved[i].y}px`;
  }
}
