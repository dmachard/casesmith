// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadIndexHtml, mountIndexHtml } from "./helpers/domTestEnv";

describe("HTML <-> src/ui/dom.ts ID integrity", () => {
  it("contains every byId() and #id selector referenced by src/ui/dom.ts without duplicate HTML IDs", () => {
    const html = loadIndexHtml();
    const domSource = readFileSync(resolve(process.cwd(), "src/ui/dom.ts"), "utf8");

    const htmlIds = new Set<string>();
    const duplicates: string[] = [];
    for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
      const id = match[1]!;
      if (htmlIds.has(id)) duplicates.push(id);
      htmlIds.add(id);
    }
    expect(duplicates, `Duplicate HTML IDs: ${duplicates.join(", ")}`).toEqual([]);

    const byIdRefs = [...domSource.matchAll(/byId(?:<[^>]+>)?\("([^"]+)"\)/g)].map((m) => m[1]!);
    expect(byIdRefs.length).toBeGreaterThan(50);
    for (const id of byIdRefs) {
      expect(htmlIds.has(id), `Missing #${id} referenced by byId() in src/ui/dom.ts`).toBe(true);
    }

    const querySelectors = [...domSource.matchAll(/queryAll(?:<[^>]+>)?\(\s*"([^"]+)"\s*,?\s*\)/g)].map((m) => m[1]!);
    expect(querySelectors.length).toBeGreaterThan(15);
    mountIndexHtml();
    for (const selector of querySelectors) {
      expect(document.querySelectorAll(selector).length, `Selector "${selector}" matched 0 elements`).toBeGreaterThan(
        0,
      );
    }
  });
});
