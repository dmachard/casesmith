import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createDefaultProjectConfig } from "../src/cad/project/projectTypes";

describe("index.html data-opt attributes", () => {
  it("only references valid boolean ProjectConfig keys", () => {
    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const defaults = createDefaultProjectConfig() as unknown as Record<string, unknown>;
    const matches = [...html.matchAll(/data-opt="([^"]+)"/g)].map((m) => m[1]);
    expect(matches.length).toBeGreaterThan(0);
    for (const key of matches) {
      expect(Object.prototype.hasOwnProperty.call(defaults, key), `Unknown data-opt="${key}"`).toBe(true);
      expect(typeof defaults[key], `data-opt="${key}" must reference a boolean option`).toBe("boolean");
    }
  });
});
