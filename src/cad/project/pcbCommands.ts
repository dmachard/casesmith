import { DEFAULT_PCB_THICKNESS_MM } from "../pcb/pcbTransform";
import { clamp, r1 } from "../math";
import type { ProjectCommand } from "./projectStore";

/** Updates a PCB's substrate thickness in mm (clamped to [0.4, 5], omitted when equal to default 1.6 mm). */
export function setPcbThickness(pcbId: string, thickness: number): ProjectCommand {
  const clamped = r1(clamp(thickness, 0.4, 5));
  return {
    label: "Set PCB thickness",
    reduce: (doc) => ({
      ...doc,
      pcbs: doc.pcbs.map((pcb) => {
        if (pcb.id !== pcbId) return pcb;
        if (Math.abs(clamped - DEFAULT_PCB_THICKNESS_MM) < 1e-6) {
          const next = { ...pcb };
          delete next.thickness;
          return next;
        }
        return { ...pcb, thickness: clamped };
      }),
    }),
  };
}
