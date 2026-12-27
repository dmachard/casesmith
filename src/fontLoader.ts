import type { TtfFontLoader } from "./cad/enclosure/ttfFont";

/** Creates a browser/Web Worker `TtfFontLoader` fetching `.ttf` assets from `public/fonts/`. */
export function createFetchFontLoader(baseUrl?: string): TtfFontLoader {
  const base = baseUrl ?? (typeof import.meta !== "undefined" ? (import.meta.env?.BASE_URL ?? "/") : "/");
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return async (_fontId, fileName) => {
    if (typeof fetch !== "function") return null;
    const res = await fetch(`${normalizedBase}fonts/${fileName}`);
    return res.ok ? res.arrayBuffer() : null;
  };
}
