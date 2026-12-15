import loraWeatherNodeRaw from "../../samples/lora-weather-node.casesmith.json?raw";
import slopedMacropadRaw from "../../samples/sloped-macropad.casesmith.json?raw";
import deskOrganizerJarRaw from "../../samples/desk-organizer-jar.casesmith.json?raw";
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
    id: "sloped-macropad",
    fileName: "sloped-macropad.casesmith.json",
    titleKey: "sample.macropad.title",
    descKey: "sample.macropad.desc",
    raw: slopedMacropadRaw,
  },
  {
    id: "desk-organizer-jar",
    fileName: "desk-organizer-jar.casesmith.json",
    titleKey: "sample.jar.title",
    descKey: "sample.jar.desc",
    raw: deskOrganizerJarRaw,
  },
];
