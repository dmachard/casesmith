import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildEnclosure } from "../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../src/cad/enclosure/enclosureLid";
import { hasLid } from "../src/cad/enclosure/enclosureMetrics";
import { setManifold } from "../src/cad/enclosure/manifoldPrimitives";
import { buildProposalFromConfig, projectDataToConfig } from "../src/cad/project/project";
import { parseProject } from "../src/cad/project/projectCodec";
import { SAMPLES } from "../src/ui/samples";

let manifoldApi: ManifoldToplevel;

describe("Sample .casesmith.json projects", () => {
  beforeAll(async () => {
    manifoldApi = await Module();
    manifoldApi.setup();
    setManifold(manifoldApi);
  }, 30_000);

  it("provides at least 8 sample projects", () => {
    expect(SAMPLES.length).toBeGreaterThanOrEqual(8);
  });

  it.each(SAMPLES)("builds valid manifold geometry for sample $id", async ({ fileName, load }) => {
    expect(fileName).toMatch(/\.casesmith\.json$/);
    const parsed = parseProject(await load());
    const config = projectDataToConfig(parsed);
    const prop = buildProposalFromConfig(config);
    prop.model.features.push(...config.customHoles.map((c) => c.feature));

    const box = buildEnclosure(prop.model);
    try {
      expect(box.solid.status()).toBe("NoError");
      expect(box.solid.isEmpty()).toBe(false);
      expect(box.volume).toBeGreaterThan(0);

      if (hasLid(prop.model)) {
        const lid = buildLid(prop.model);
        try {
          expect(lid.solid.status()).toBe("NoError");
          expect(lid.solid.isEmpty()).toBe(false);
          expect(lid.volume).toBeGreaterThan(0);
        } finally {
          lid.solid.delete();
        }
      }
    } finally {
      box.solid.delete();
    }
  });
});
