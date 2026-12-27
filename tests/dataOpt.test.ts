import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { OPTION_BOUNDS } from "../src/cad/enclosure/enclosureOptionDefaults";
import { createDefaultProjectConfig } from "../src/cad/project/projectTypes";

describe("index.html data-opt attributes", () => {
  it("only references valid boolean ProjectConfig keys on buttons and bounded numeric keys on inputs", () => {
    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const defaults = createDefaultProjectConfig() as unknown as Record<string, unknown>;

    const btnMatches = [...html.matchAll(/<(button)\b[^>]*data-opt="([^"]+)"[^>]*>/g)].map((m) => m[2]);
    expect(btnMatches.length).toBeGreaterThanOrEqual(21);
    for (const key of btnMatches) {
      expect(Object.prototype.hasOwnProperty.call(defaults, key), `Unknown button data-opt="${key}"`).toBe(true);
      expect(typeof defaults[key], `button data-opt="${key}" must reference a boolean option`).toBe("boolean");
    }

    const inputMatches = [...html.matchAll(/<(input)\b[^>]*data-opt="([^"]+)"[^>]*>/g)].map((m) => m[2]);
    expect(inputMatches.length).toBeGreaterThanOrEqual(16);
    for (const key of inputMatches) {
      expect(Object.prototype.hasOwnProperty.call(defaults, key), `Unknown input data-opt="${key}"`).toBe(true);
      expect(typeof defaults[key], `input data-opt="${key}" must reference a numeric option`).toBe("number");
      expect(
        Object.prototype.hasOwnProperty.call(OPTION_BOUNDS, key),
        `input data-opt="${key}" missing OPTION_BOUNDS`,
      ).toBe(true);
    }
  });
});
