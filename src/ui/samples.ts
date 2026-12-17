import loraWeatherNodeRaw from "../../samples/lora-weather-node.casesmith.json?raw";
import verticalPcbTowerRaw from "../../samples/vertical-pcb-tower.casesmith.json?raw";
import clamshellControllerRaw from "../../samples/clamshell-controller.casesmith.json?raw";
import deskOrganizerJarRaw from "../../samples/desk-organizer-jar.casesmith.json?raw";
import hardwareSorterTrayRaw from "../../samples/hardware-sorter-tray.casesmith.json?raw";
import sdUsbOrganizerRaw from "../../samples/sd-usb-organizer.casesmith.json?raw";
import batteryStorageBoxRaw from "../../samples/battery-storage-box.casesmith.json?raw";
import underdeskCableBinRaw from "../../samples/underdesk-cable-bin.casesmith.json?raw";
import type { I18nKey } from "./locales/en";

export interface SampleProject {
  id: string;
  fileName: string;
  titleKey: I18nKey;
  descKey: I18nKey;
  raw: string;
}

/** Curated built-in `.casesmith.json` sample projects accessible from the header Samples menu. */
export const SAMPLES: readonly SampleProject[] = [
  {
    id: "lora-weather-node",
    fileName: "lora-weather-node.casesmith.json",
    titleKey: "sample.lora.title",
    descKey: "sample.lora.desc",
    raw: loraWeatherNodeRaw,
  },
  {
    id: "vertical-pcb-tower",
    fileName: "vertical-pcb-tower.casesmith.json",
    titleKey: "sample.tower.title",
    descKey: "sample.tower.desc",
    raw: verticalPcbTowerRaw,
  },
  {
    id: "clamshell-controller",
    fileName: "clamshell-controller.casesmith.json",
    titleKey: "sample.clamshell.title",
    descKey: "sample.clamshell.desc",
    raw: clamshellControllerRaw,
  },
  {
    id: "desk-organizer-jar",
    fileName: "desk-organizer-jar.casesmith.json",
    titleKey: "sample.jar.title",
    descKey: "sample.jar.desc",
    raw: deskOrganizerJarRaw,
  },
  {
    id: "hardware-sorter-tray",
    fileName: "hardware-sorter-tray.casesmith.json",
    titleKey: "sample.hardware.title",
    descKey: "sample.hardware.desc",
    raw: hardwareSorterTrayRaw,
  },
  {
    id: "sd-usb-organizer",
    fileName: "sd-usb-organizer.casesmith.json",
    titleKey: "sample.media.title",
    descKey: "sample.media.desc",
    raw: sdUsbOrganizerRaw,
  },
  {
    id: "battery-storage-box",
    fileName: "battery-storage-box.casesmith.json",
    titleKey: "sample.battery.title",
    descKey: "sample.battery.desc",
    raw: batteryStorageBoxRaw,
  },
  {
    id: "underdesk-cable-bin",
    fileName: "underdesk-cable-bin.casesmith.json",
    titleKey: "sample.cableBin.title",
    descKey: "sample.cableBin.desc",
    raw: underdeskCableBinRaw,
  },
];
