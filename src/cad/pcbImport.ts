import type { WallSide } from "./enclosure";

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

export interface PcbImportGeometry {
  width: number;
  depth: number;
  originMinX: number;
  originMaxY: number;
  holes: PcbHole[];
  usbPorts: PcbPort[];
}

export interface ConnectorPortHint extends Omit<PcbPort, "wall" | "pos"> {
  maxEdgeDist: number;
}

export function inferConnectorPort(identifier: string): ConnectorPortHint | null {
  const upper = identifier.toUpperCase();
  if (upper.includes("TYPE-C") || upper.includes("TYPEC") || upper.includes("USB-C") || upper.includes("USBC")) {
    return { label: "USB-C", width: 11.5, height: 5.2, centerAbovePcb: 1.6, shape: "slot", maxEdgeDist: 9 };
  }
  if (upper.includes("MICRO") && upper.includes("USB")) {
    return { label: "Micro-USB", width: 10, height: 5, centerAbovePcb: 1.5, shape: "slot", maxEdgeDist: 9 };
  }
  if (upper.includes("MINI") && upper.includes("USB")) {
    return { label: "Mini-USB", width: 10.5, height: 5.8, centerAbovePcb: 2, shape: "slot", maxEdgeDist: 9 };
  }
  if (upper.includes("USB")) {
    return { label: "USB-A", width: 15, height: 7.5, centerAbovePcb: 3.5, shape: "rect", maxEdgeDist: 9 };
  }
  if (upper.includes("HDMI") || upper.includes("DVI")) {
    return { label: "HDMI", width: 16, height: 5.5, centerAbovePcb: 2.5, shape: "slot", maxEdgeDist: 9 };
  }
  if (
    upper.includes("S2B-PH") ||
    upper.includes("JST") ||
    /(?:^|[^A-Z0-9])CONN(?:ECTOR|[-_\s0-9]|$)/.test(upper)
  ) {
    return { label: "JST / Conn", width: 9, height: 6, centerAbovePcb: 2.8, shape: "rect", maxEdgeDist: 9 };
  }
  if (upper.includes("JACK") || upper.includes("BARREL") || upper.includes("TERMINAL")) {
    return { label: "Power / Terminal", width: 10, height: 8, centerAbovePcb: 4, shape: "rect", maxEdgeDist: 9 };
  }
  if (
    upper.includes("SLIDE") ||
    upper.includes("TOGGLE") ||
    upper.includes("ROCKER") ||
    /(?:^|[^A-Z0-9])(?:SS|SK|MSK)-?12/.test(upper)
  ) {
    return { label: "Switch", width: 9, height: 5, centerAbovePcb: 2.5, shape: "rect", maxEdgeDist: 4 };
  }
  return null;
}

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

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
