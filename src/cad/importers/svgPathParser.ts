/** Pure SVG `<path d="...">` tokenizer and curve tessellator (cubic, quadratic, elliptical arc). */

function sampleCubic(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  steps = 12,
): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

function sampleQuad(p0: [number, number], p1: [number, number], p2: [number, number], steps = 10): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return pts;
}

interface SampleArcOpts {
  p0: [number, number];
  rxIn: number;
  ryIn: number;
  xRotDeg: number;
  largeArc: boolean;
  sweep: boolean;
  p1: [number, number];
  steps?: number;
}

function sampleArc({ p0, rxIn, ryIn, xRotDeg, largeArc, sweep, p1, steps = 14 }: SampleArcOpts): [number, number][] {
  if (p0[0] === p1[0] && p0[1] === p1[1]) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6) return [p1];

  const phi = (xRotDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (p0[0] - p1[0]) / 2;
  const dy2 = (p0[1] - p1[1]) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s;
    ry *= s;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p);
  const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
  const coef = (largeArc === sweep ? -1 : 1) * Math.sqrt(den > 1e-12 ? num / den : 0);
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (coef * -ry * x1p) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (p0[0] + p1[0]) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (p0[1] + p1[1]) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const a = Math.acos(Math.max(-1, Math.min(1, len > 1e-12 ? dot / len : 1)));
    return ux * vy - uy * vx < 0 ? -a : a;
  };

  const t1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = vecAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= Math.PI * 2;
  if (sweep && dt < 0) dt += Math.PI * 2;

  const n = Math.max(4, Math.ceil((Math.abs(dt) / (Math.PI * 2)) * steps * 2));
  const pts: [number, number][] = [];
  for (let i = 1; i <= n; i++) {
    const ang = t1 + (dt * i) / n;
    const ex = rx * Math.cos(ang);
    const ey = ry * Math.sin(ang);
    pts.push([cosPhi * ex - sinPhi * ey + cx, sinPhi * ex + cosPhi * ey + cy]);
  }
  return pts;
}

function tokenizePath(d: string): string[] {
  return d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
}

interface PathCursor {
  cur: [number, number][];
  x: number;
  y: number;
  sx: number;
  sy: number;
  lastCmd: string;
  lastCtrl: [number, number] | null;
  flush: (closed: boolean) => void;
  nextNum: () => number;
}

const PATH_CMD_HANDLERS: Record<string, (st: PathCursor, rel: boolean) => void> = {
  M(st, rel) {
    st.flush(false);
    st.x = (rel ? st.x : 0) + st.nextNum();
    st.y = (rel ? st.y : 0) + st.nextNum();
    st.sx = st.x;
    st.sy = st.y;
    st.cur = [[st.x, st.y]];
    st.lastCtrl = null;
  },
  L(st, rel) {
    st.x = (rel ? st.x : 0) + st.nextNum();
    st.y = (rel ? st.y : 0) + st.nextNum();
    st.cur.push([st.x, st.y]);
    st.lastCtrl = null;
  },
  H(st, rel) {
    st.x = (rel ? st.x : 0) + st.nextNum();
    st.cur.push([st.x, st.y]);
    st.lastCtrl = null;
  },
  V(st, rel) {
    st.y = (rel ? st.y : 0) + st.nextNum();
    st.cur.push([st.x, st.y]);
    st.lastCtrl = null;
  },
  C(st, rel) {
    const p1: [number, number] = [(rel ? st.x : 0) + st.nextNum(), (rel ? st.y : 0) + st.nextNum()];
    const p2: [number, number] = [(rel ? st.x : 0) + st.nextNum(), (rel ? st.y : 0) + st.nextNum()];
    const p3: [number, number] = [(rel ? st.x : 0) + st.nextNum(), (rel ? st.y : 0) + st.nextNum()];
    st.cur.push(...sampleCubic([st.x, st.y], p1, p2, p3));
    st.lastCtrl = p2;
    st.x = p3[0];
    st.y = p3[1];
  },
  S(st, rel) {
    const prev = st.lastCmd.toUpperCase();
    const p1: [number, number] =
      prev === "C" || prev === "S"
        ? [2 * st.x - (st.lastCtrl?.[0] ?? st.x), 2 * st.y - (st.lastCtrl?.[1] ?? st.y)]
        : [st.x, st.y];
    const p2: [number, number] = [(rel ? st.x : 0) + st.nextNum(), (rel ? st.y : 0) + st.nextNum()];
    const p3: [number, number] = [(rel ? st.x : 0) + st.nextNum(), (rel ? st.y : 0) + st.nextNum()];
    st.cur.push(...sampleCubic([st.x, st.y], p1, p2, p3));
    st.lastCtrl = p2;
    st.x = p3[0];
    st.y = p3[1];
  },
  Q(st, rel) {
    const p1: [number, number] = [(rel ? st.x : 0) + st.nextNum(), (rel ? st.y : 0) + st.nextNum()];
    const p2: [number, number] = [(rel ? st.x : 0) + st.nextNum(), (rel ? st.y : 0) + st.nextNum()];
    st.cur.push(...sampleQuad([st.x, st.y], p1, p2));
    st.lastCtrl = p1;
    st.x = p2[0];
    st.y = p2[1];
  },
  T(st, rel) {
    const prev = st.lastCmd.toUpperCase();
    const p1: [number, number] =
      prev === "Q" || prev === "T"
        ? [2 * st.x - (st.lastCtrl?.[0] ?? st.x), 2 * st.y - (st.lastCtrl?.[1] ?? st.y)]
        : [st.x, st.y];
    const p2: [number, number] = [(rel ? st.x : 0) + st.nextNum(), (rel ? st.y : 0) + st.nextNum()];
    st.cur.push(...sampleQuad([st.x, st.y], p1, p2));
    st.lastCtrl = p1;
    st.x = p2[0];
    st.y = p2[1];
  },
  A(st, rel) {
    const rx = st.nextNum();
    const ry = st.nextNum();
    const rot = st.nextNum();
    const large = st.nextNum() !== 0;
    const sweep = st.nextNum() !== 0;
    const nx = (rel ? st.x : 0) + st.nextNum();
    const ny = (rel ? st.y : 0) + st.nextNum();
    st.cur.push(
      ...sampleArc({ p0: [st.x, st.y], rxIn: rx, ryIn: ry, xRotDeg: rot, largeArc: large, sweep, p1: [nx, ny] }),
    );
    st.x = nx;
    st.y = ny;
    st.lastCtrl = null;
  },
  Z(st) {
    st.flush(true);
    st.x = st.sx;
    st.y = st.sy;
    st.lastCtrl = null;
  },
};

/** Parses an SVG `d` path attribute into tessellated polylines and closed flags. */
export function parsePathData(d: string): { pts: [number, number][]; closed: boolean }[] {
  const tokens = tokenizePath(d);
  const subpaths: { pts: [number, number][]; closed: boolean }[] = [];
  let i = 0;
  const st: PathCursor = {
    cur: [],
    x: 0,
    y: 0,
    sx: 0,
    sy: 0,
    lastCmd: "",
    lastCtrl: null,
    nextNum: () => {
      const n = Number.parseFloat(tokens[i++] ?? "0");
      return Number.isFinite(n) ? n : 0;
    },
    flush: (closed) => {
      if (st.cur.length >= 2) subpaths.push({ pts: st.cur, closed });
      st.cur = [];
    },
  };
  while (i < tokens.length) {
    const tok = tokens[i];
    const cmd =
      tok && /^[a-zA-Z]$/.test(tok) ? (i++, tok) : st.lastCmd === "M" ? "L" : st.lastCmd === "m" ? "l" : st.lastCmd;
    if (!cmd) break;
    PATH_CMD_HANDLERS[cmd.toUpperCase()]?.(st, cmd === cmd.toLowerCase());
    st.lastCmd = cmd;
  }
  st.flush(false);
  return subpaths;
}
