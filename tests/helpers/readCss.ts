import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const IMPORT_RE = /^\s*@import\s+["']([^"']+)["'];\s*$/gm;

/** Read a CSS entry file with local `@import` statements inlined in cascade order. */
export function readBundledCss(entryPath = resolve(process.cwd(), "src/style.css")): string {
  const dir = dirname(entryPath);
  const raw = readFileSync(entryPath, "utf8");
  return raw.replace(IMPORT_RE, (_, rel: string) => readBundledCss(resolve(dir, rel)));
}
