import type { PcbHole, PcbPort } from "../importers/pcbImport";
import type { PcbSpec } from "./pcbTransform";

export interface PcbPreset {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly holes: readonly PcbHole[];
  readonly ports: readonly PcbPort[];
}

const presetModules = import.meta.glob<PcbPreset>("./presets/*.json", { eager: true, import: "default" });

/** Built-in board and module presets loaded from `src/cad/pcb/presets/*.json`. */
export const PCB_PRESETS: readonly PcbPreset[] = Object.values(presetModules).sort((a, b) =>
  a.name.localeCompare(b.name),
);

/** Builds a fresh `PcbSpec` clone from a built-in preset ID, or `null` if unknown. */
export function createPcbFromPreset(presetId: string, pcbId: string): PcbSpec | null {
  const preset = PCB_PRESETS.find((p) => p.id === presetId);
  if (!preset) return null;
  return {
    id: pcbId,
    name: preset.name,
    width: preset.width,
    depth: preset.depth,
    height: preset.height,
    holeInset: 0,
    holes: preset.holes.map((h) => ({ ...h })),
    ports: preset.ports.map((p) => ({ ...p })),
  };
}
