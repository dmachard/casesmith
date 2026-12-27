import type { WallSide } from "../enclosure/enclosureTypes";
import { r1 as round1 } from "../math";

export interface PcbHole {
  x: number;
  y: number;
  diameter: number;
}

export interface PcbPort {
  wall: WallSide;
  pos: number;
  label: string;
  width: number;
  height: number;
  centerAbovePcb: number;
  shape: "rect" | "slot";
}

export interface PcbButton {
  x: number;
  y: number;
  label: string;
  shape: "round" | "rect";
  capDiameter: number;
  capHeight?: number;
  actuatorHeight: number;
}

export interface PcbImportGeometry {
  width: number;
  depth: number;
  originMinX: number;
  originMaxY: number;
  holes: PcbHole[];
  usbPorts: PcbPort[];
  buttons?: PcbButton[];
}

export interface ConnectorPortHint extends Omit<PcbPort, "wall" | "pos"> {
  maxEdgeDist: number;
}

const NON_CONNECTOR_USB_RE =
  /(?:USBLC|TPD\d|SRV05|PRTR5V|ESD|CH34\d|CP210\d|FT232|PL2303|SOT-?23|SOIC|SSOP|TSSOP|MSOP|QFN|DFN|LQFP|TQFP)/;
const PIN_HEADER_RE = /(?:PIN[-_ ]?HEADER|PIN[-_ ]?SOCKET|(?:^|[^A-Z0-9])HEADER(?:[-_ 0-9]|$))/;
const EXCLUDED_SWITCH_RE = /(?:SLIDE|TOGGLE|ROCKER|ROTARY|DIP[-_ ]?SW|(?:^|[^A-Z0-9])(?:SS|SK|MSK)-?12)/;
const NON_BUTTON_PKG_RE =
  /(?:USBLC|TPD\d|SRV05|PRTR5V|ESD|CH34\d|CP210\d|FT232|PL2303|SOT-?\d|SOIC|SSOP|TSSOP|MSOP|QFN|UFQFPN|DFN|LQFP|TQFP|BGA|SC-?70|DIP-?\d+|TESTPOINT|JUMPER|FIDUCIAL|MOUNT(?:ING)?[-_ ]?HOLE|USB|HDMI|DVI|JACK|BARREL)/;
const PUSH_BUTTON_FP_RE =
  /(?:TACT|PUSH|SW_PUSH|BUTTON|BTN|B3F|TS-?1187|EVQ|KMR|PTS|(?:^|[^A-Z0-9])C&?K(?:[-_ ]|$)|(?:^|[^A-Z0-9])SW[-_ ]?(?:SMD|TH|THT|PUSH|TACT))/;
const PUSH_BUTTON_REF_RE = /^(?:SW|KEY|BTN)(?:[-_]?\d+[A-Z]?)?$/;

/** Matches a component footprint/reference against tactile/push-button patterns, excluding slide/toggle/rocker switches and ICs. */
export function inferPushButton(identifier: string, reference = ""): Omit<PcbButton, "x" | "y"> | null {
  const upper = identifier.toUpperCase();
  const refUpper = reference.trim().toUpperCase();
  if (EXCLUDED_SWITCH_RE.test(upper) || NON_BUTTON_PKG_RE.test(upper) || PIN_HEADER_RE.test(upper)) {
    return null;
  }
  if (!PUSH_BUTTON_FP_RE.test(upper) && !PUSH_BUTTON_REF_RE.test(refUpper)) {
    return null;
  }
  const isTht = /(?:^|[^A-Z0-9])(?:TH|THT|B3F)(?:[-_ 0-9]|$)/.test(upper) && !/(?:SMD|SMT)/.test(upper);
  const isRect = /(?:RECT|SQUARE)/.test(upper);
  return {
    label: reference.trim() || "Push Button",
    shape: isRect ? "rect" : "round",
    capDiameter: isRect ? 6 : 5.5,
    ...(isRect ? { capHeight: 6 } : {}),
    actuatorHeight: isTht ? 5 : 3.5,
  };
}

const CONNECTOR_RULES: { match: (upper: string) => boolean; hint: ConnectorPortHint }[] = [
  {
    match: (u) => u.includes("TYPE-C") || u.includes("TYPEC") || u.includes("USB-C") || u.includes("USBC"),
    hint: { label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot", maxEdgeDist: 9 },
  },
  {
    match: (u) => u.includes("MICRO") && u.includes("USB"),
    hint: { label: "Micro-USB", width: 10, height: 5, centerAbovePcb: 1.5, shape: "slot", maxEdgeDist: 9 },
  },
  {
    match: (u) => u.includes("MINI") && u.includes("USB"),
    hint: { label: "Mini-USB", width: 10.5, height: 5.8, centerAbovePcb: 2, shape: "slot", maxEdgeDist: 9 },
  },
  {
    match: (u) => u.includes("USB") && !NON_CONNECTOR_USB_RE.test(u),
    hint: { label: "USB-A", width: 15, height: 7.5, centerAbovePcb: 3.5, shape: "rect", maxEdgeDist: 9 },
  },
  {
    match: (u) => u.includes("HDMI"),
    hint: { label: "HDMI", width: 16, height: 5.5, centerAbovePcb: 2.5, shape: "slot", maxEdgeDist: 9 },
  },
  {
    match: (u) => u.includes("DVI"),
    hint: { label: "DVI", width: 24, height: 8, centerAbovePcb: 4, shape: "rect", maxEdgeDist: 9 },
  },
  {
    match: (u) =>
      !PIN_HEADER_RE.test(u) &&
      (u.includes("S2B-PH") || u.includes("JST") || /(?:^|[^A-Z0-9])CONN(?:ECTOR|[-_\s0-9]|$)/.test(u)),
    hint: { label: "JST / Conn", width: 9, height: 6, centerAbovePcb: 2.8, shape: "rect", maxEdgeDist: 9 },
  },
  {
    match: (u) => u.includes("JACK") || u.includes("BARREL") || u.includes("TERMINAL"),
    hint: { label: "Power / Terminal", width: 10, height: 8, centerAbovePcb: 4, shape: "rect", maxEdgeDist: 9 },
  },
  {
    match: (u) =>
      u.includes("SLIDE") || u.includes("TOGGLE") || u.includes("ROCKER") || /(?:^|[^A-Z0-9])(?:SS|SK|MSK)-?12/.test(u),
    hint: { label: "Switch", width: 9, height: 5, centerAbovePcb: 2.5, shape: "rect", maxEdgeDist: 4 },
  },
];

/** Matches a component footprint/package name against common connector patterns (USB-C, RJ45, Barrel Jack, etc.). */
export function inferConnectorPort(identifier: string): ConnectorPortHint | null {
  const upper = identifier.toUpperCase();
  const rule = CONNECTOR_RULES.find((r) => r.match(upper));
  return rule ? { ...rule.hint } : null;
}

/** Projects a detected connector onto the nearest board edge when within `hint.maxEdgeDist` mm. */
export function placePortOnBoardEdge(
  x: number,
  y: number,
  width: number,
  depth: number,
  hint: ConnectorPortHint,
): PcbPort | null {
  const candidates: { wall: WallSide; dist: number; pos: number }[] = [
    { wall: "left", dist: Math.abs(x), pos: round1(y) },
    { wall: "right", dist: Math.abs(width - x), pos: round1(y) },
    { wall: "front", dist: Math.abs(y), pos: round1(x) },
    { wall: "back", dist: Math.abs(depth - y), pos: round1(x) },
  ];
  candidates.sort((a, b) => a.dist - b.dist);
  const nearest = candidates[0];
  if (nearest.dist > hint.maxEdgeDist) return null;
  const { maxEdgeDist: _maxEdgeDist, ...port } = hint;
  return { ...port, wall: nearest.wall, pos: nearest.pos };
}

export interface Point2D {
  x: number;
  y: number;
}

export { round1 };

/** Normalizes an angle in radians into `[0, 2π)`. */
export function normalizeAngle(angle: number): number {
  const fullTurn = Math.PI * 2;
  return ((angle % fullTurn) + fullTurn) % fullTurn;
}

/** Returns `true` when `angle` lies along the directed circular arc starting at `startAngle` with signed `sweep` (radians). */
export function isAngleOnArc(angle: number, startAngle: number, sweep: number): boolean {
  const progress = sweep >= 0 ? normalizeAngle(angle - startAngle) : normalizeAngle(startAngle - angle);
  return progress <= Math.abs(sweep) + 1e-9;
}

/** Appends any cardinal (0°, 90°, 180°, 270°) extrema crossed by a chord-and-sweep circular arc to `points`. */
export function addArcExtremaFromAngle(points: Point2D[], start: Point2D, end: Point2D, angleDegrees: number): void {
  const sweep = (angleDegrees * Math.PI) / 180;
  const chordX = end.x - start.x;
  const chordY = end.y - start.y;
  const chord = Math.hypot(chordX, chordY);
  if (!Number.isFinite(sweep) || Math.abs(sweep) < 1e-8 || chord < 1e-8) return;

  const halfSweep = sweep / 2;
  const sine = Math.sin(halfSweep);
  const tangent = Math.tan(halfSweep);
  if (Math.abs(sine) < 1e-8 || Math.abs(tangent) < 1e-8) return;

  const radius = chord / (2 * Math.abs(sine));
  const offset = chord / (2 * tangent);
  const midpointX = (start.x + end.x) / 2;
  const midpointY = (start.y + end.y) / 2;
  const centerX = midpointX - (chordY / chord) * offset;
  const centerY = midpointY + (chordX / chord) * offset;
  const startAngle = Math.atan2(start.y - centerY, start.x - centerX);

  for (const angle of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
    if (Math.abs(sweep) >= Math.PI * 2 - 1e-9 || isAngleOnArc(angle, startAngle, sweep)) {
      points.push({ x: centerX + radius * Math.cos(angle), y: centerY + radius * Math.sin(angle) });
    }
  }
}

/** Computes the 2D axis-aligned bounding box `{ minX, maxX, minY, maxY }` of `points`. */
export function computePointBounds(points: Point2D[]): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, maxX, minY, maxY };
}
