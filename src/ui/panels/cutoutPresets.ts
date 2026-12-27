import type { I18nKey } from "../i18n";

/** Common connector and hardware cutout presets (dimensions in mm, including clearance). */
export const CUTOUT_PRESETS: {
  labelKey: I18nKey;
  label: string;
  width: number;
  height: number;
  shape: "round" | "rect" | "slot";
}[] = [
  { labelKey: "preset.usbc", label: "USB-C", width: 11.5, height: 5.2, shape: "slot" },
  { labelKey: "preset.microusb", label: "Micro-USB", width: 9.5, height: 4.5, shape: "slot" },
  { labelKey: "preset.usba", label: "USB-A", width: 14.5, height: 7.0, shape: "rect" },
  { labelKey: "preset.sma", label: "SMA Antenna", width: 6.5, height: 6.5, shape: "round" },
  { labelKey: "preset.dc55", label: "DC Jack 5.5", width: 8.2, height: 8.2, shape: "round" },
  { labelKey: "preset.led5", label: "5 mm LED", width: 5.2, height: 5.2, shape: "round" },
  { labelKey: "preset.btn12", label: "12 mm Button", width: 12.2, height: 12.2, shape: "round" },
  { labelKey: "preset.switch", label: "Toggle Switch", width: 13.2, height: 8.8, shape: "rect" },
  { labelKey: "preset.oled096", label: '0.96" OLED', width: 26.0, height: 14.5, shape: "rect" },
  { labelKey: "preset.rj45", label: "RJ45 Ethernet", width: 16.5, height: 14.0, shape: "rect" },
];
