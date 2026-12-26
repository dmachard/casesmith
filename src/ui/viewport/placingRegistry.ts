import type { PlacingItem } from "../state";

type PlacingKind = PlacingItem["kind"];

interface PlacingDescriptor<K extends PlacingKind> {
  canRotate(item: Extract<PlacingItem, { kind: K }>): boolean;
  rotate(item: Extract<PlacingItem, { kind: K }>): Extract<PlacingItem, { kind: K }> | null;
  formatLabel(item: Extract<PlacingItem, { kind: K }>): string;
}

function rotateWithAngle<T extends { width: number; height: number; rotation: number }>(item: T): T {
  return { ...item, width: item.height, height: item.width, rotation: (item.rotation + 90) % 360 };
}

/**
 * Exhaustive UI descriptor registry keyed by `PlacingItem["kind"]`.
 * Adding a new placing kind fails type-checking until declared here.
 */
const PLACING_REGISTRY: { [K in PlacingKind]: PlacingDescriptor<K> } = {
  hole: {
    canRotate: (item) => item.shape === "rect" || item.shape === "slot",
    rotate: (item) =>
      item.shape === "rect" || item.shape === "slot" ? { ...item, width: item.height, height: item.width } : null,
    formatLabel: (item) =>
      item.shape === "round" ? `${item.label} Ø${item.width} mm` : `${item.label} ${item.width}×${item.height} mm`,
  },
  text: {
    canRotate: () => true,
    rotate: rotateWithAngle,
    formatLabel: (item) =>
      `"${item.text.replace(/\s+/g, " ").toUpperCase()}" (${item.fontSize} mm • ${item.rotation}°)`,
  },
  svg: {
    canRotate: () => true,
    rotate: rotateWithAngle,
    formatLabel: (item) => `${item.name} (${item.size} mm • ${item.rotation}°)`,
  },
  standoff: {
    canRotate: () => false,
    rotate: () => null,
    formatLabel: (item) => `Ø${item.outerDiameter} / Ø${item.holeDiameter} × ${item.standoffHeight} mm`,
  },
  "screen-clamp": {
    canRotate: () => true,
    rotate: rotateWithAngle,
    formatLabel: (item) =>
      `${item.windowWidth}×${item.windowHeight} / PCB ${item.pcbWidth}×${item.pcbHeight} mm • ${item.rotation}°`,
  },
  "sma-bracket": {
    canRotate: () => false,
    rotate: () => null,
    formatLabel: (item) => `SMA Ø${item.holeDiameter} (${item.width}×${item.depth} mm)`,
  },
};

function getDescriptor<K extends PlacingKind>(item: Extract<PlacingItem, { kind: K }>): PlacingDescriptor<K> {
  return PLACING_REGISTRY[item.kind];
}

export function canRotatePlacingItem(item: PlacingItem): boolean {
  return (getDescriptor(item) as PlacingDescriptor<PlacingKind>).canRotate(item);
}

export function rotatePlacingItem(item: PlacingItem): PlacingItem | null {
  return (getDescriptor(item) as PlacingDescriptor<PlacingKind>).rotate(item);
}

export function formatPlacingLabel(item: PlacingItem): string {
  return (getDescriptor(item) as PlacingDescriptor<PlacingKind>).formatLabel(item);
}
