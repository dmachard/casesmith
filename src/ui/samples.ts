import type { I18nKey } from "./locales/en";

export interface SampleProject {
  id: string;
  fileName: string;
  titleKey: I18nKey;
  descKey: I18nKey;
  load: () => Promise<string>;
}

/** Curated built-in `.casesmith.json` sample projects accessible from the header Samples menu. */
export const SAMPLES: readonly SampleProject[] = [
  {
    id: "lora-weather-node",
    fileName: "lora-weather-node.casesmith.json",
    titleKey: "sample.lora.title",
    descKey: "sample.lora.desc",
    load: () => import("../../samples/lora-weather-node.casesmith.json?raw").then((m) => m.default),
  },
  {
    id: "vertical-pcb-tower",
    fileName: "vertical-pcb-tower.casesmith.json",
    titleKey: "sample.tower.title",
    descKey: "sample.tower.desc",
    load: () => import("../../samples/vertical-pcb-tower.casesmith.json?raw").then((m) => m.default),
  },
  {
    id: "clamshell-controller",
    fileName: "clamshell-controller.casesmith.json",
    titleKey: "sample.clamshell.title",
    descKey: "sample.clamshell.desc",
    load: () => import("../../samples/clamshell-controller.casesmith.json?raw").then((m) => m.default),
  },
  {
    id: "desk-organizer-jar",
    fileName: "desk-organizer-jar.casesmith.json",
    titleKey: "sample.jar.title",
    descKey: "sample.jar.desc",
    load: () => import("../../samples/desk-organizer-jar.casesmith.json?raw").then((m) => m.default),
  },
  {
    id: "hardware-sorter-tray",
    fileName: "hardware-sorter-tray.casesmith.json",
    titleKey: "sample.hardware.title",
    descKey: "sample.hardware.desc",
    load: () => import("../../samples/hardware-sorter-tray.casesmith.json?raw").then((m) => m.default),
  },
  {
    id: "organizer-box",
    fileName: "organizer-box.casesmith.json",
    titleKey: "sample.media.title",
    descKey: "sample.media.desc",
    load: () => import("../../samples/organizer-box.casesmith.json?raw").then((m) => m.default),
  },
  {
    id: "battery-storage-box",
    fileName: "battery-storage-box.casesmith.json",
    titleKey: "sample.battery.title",
    descKey: "sample.battery.desc",
    load: () => import("../../samples/battery-storage-box.casesmith.json?raw").then((m) => m.default),
  },
  {
    id: "underdesk-cable-bin",
    fileName: "underdesk-cable-bin.casesmith.json",
    titleKey: "sample.cableBin.title",
    descKey: "sample.cableBin.desc",
    load: () => import("../../samples/underdesk-cable-bin.casesmith.json?raw").then((m) => m.default),
  },
];
