import type { VentPattern, WallPattern } from "../../cad/enclosure/enclosure";

export const PATTERN_SVG_BODY: Record<WallPattern, string> = {
  flutes: '<path d="M4 3v14M8 3v14M12 3v14M16 3v14"/>',
  rings: '<circle cx="10" cy="10" r="2.2"/><circle cx="10" cy="10" r="5.2"/><circle cx="10" cy="10" r="8"/>',
  chevron: '<path d="M2 5l8 4 8-4M2 10l8 4 8-4M2 15l8 4 8-4"/>',
  diamond: '<path d="M10 2l8 8-8 8-8-8zM10 6l4 4-4 4-4-4z"/>',
  geo: '<rect x="2.5" y="3.5" width="15" height="13"/><path d="M2.5 3.5L10 10l7.5-6.5M2.5 16.5L10 10l7.5 6.5"/>',
  dots: '<circle cx="5" cy="5" r="1.2"/><circle cx="10" cy="5" r="1.2"/><circle cx="15" cy="5" r="1.2"/><circle cx="5" cy="10" r="1.2"/><circle cx="10" cy="10" r="1.2"/><circle cx="15" cy="10" r="1.2"/><circle cx="5" cy="15" r="1.2"/><circle cx="10" cy="15" r="1.2"/><circle cx="15" cy="15" r="1.2"/>',
  hex: '<path d="M6 3l3.5 2v4L6 11 2.5 9V5zM14 3l3.5 2v4L14 11l-3.5-2V5zM10 9l3.5 2v4L10 17l-3.5-2v-4z"/>',
  waves: '<path d="M2 5c2.7-2 5.3 2 8 0s5.3-2 8 0M2 10c2.7-2 5.3 2 8 0s5.3-2 8 0M2 15c2.7-2 5.3 2 8 0s5.3-2 8 0"/>',
  triangles: '<path d="M2 9l4-6 4 6zM10 9l4-6 4 6zM6 17l4-6 4 6z"/>',
  grid: '<path d="M2.5 7h15M2.5 13h15M7 2.5v15M13 2.5v15"/>',
  weave: '<path d="M2 5h7M11 9h7M2 13h7M11 17h7M5 9v7M15 2v7"/>',
  scales: '<path d="M2 7a4 4 0 0 0 8 0a4 4 0 0 0 8 0M6 12a4 4 0 0 0 8 0M2 16a4 4 0 0 0 8 0a4 4 0 0 0 8 0"/>',
  voronoi: '<path d="M10 2L6 7l-4 1M10 2l5 4 3 1M6 7l3 5-5 5M15 6l-6 6 5 6M9 12l7 1"/>',
};

export const VENT_PATTERN_SVG_BODY: Record<VentPattern, string> = {
  slots: PATTERN_SVG_BODY.flutes,
  hex: PATTERN_SVG_BODY.hex,
  dots: PATTERN_SVG_BODY.dots,
  grid: PATTERN_SVG_BODY.grid,
  diagonal: '<path d="M3 10l7-7M5 16L16 5M10 17l7-7"/>',
};

export function attachPatternPreviews(
  buttons: readonly HTMLButtonElement[],
  datasetKey: "pattern" | "ventpat" = "pattern",
  svgMap: Record<string, string> = PATTERN_SVG_BODY,
): void {
  const ns = "http://www.w3.org/2000/svg";
  for (const btn of buttons) {
    if (btn.querySelector(".pat-ico")) continue;
    const pat = btn.dataset[datasetKey];
    if (!pat || !(pat in svgMap)) continue;
    const label = document.createElement("span");
    label.className = "pat-label";
    if (btn.dataset.i18n) {
      label.dataset.i18n = btn.dataset.i18n;
      delete btn.dataset.i18n;
    }
    label.textContent = btn.textContent?.trim() ?? pat;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "pat-ico");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = svgMap[pat]!;
    btn.replaceChildren(svg, label);
  }
}
