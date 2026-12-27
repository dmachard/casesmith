import { describe, it, expect, beforeAll } from "vitest";
import Module from "manifold-3d";
import { parseEasyEdaJson } from "../../src/cad/importers/easyeda";
import { buildButtonsExport } from "../../src/cad/enclosure/enclosureButtons";
import { buildEnclosure } from "../../src/cad/enclosure/buildEnclosure";
import { buildLid } from "../../src/cad/enclosure/enclosureLid";
import { manifoldToBinaryStl, setManifold } from "../../src/cad/enclosure/manifoldPrimitives";
import { buildEnclosureConfig } from "../../src/cad/pcb/pcbLayout";

const MM_TO_EASY = 1 / 0.254;

describe("Integration: EasyEDA JSON -> 3D Enclosure + Lid -> STL Export", () => {
  beforeAll(async () => {
    const wasm = await Module();
    wasm.setup();
    setManifold(wasm);
  }, 30_000);

  it("builds a ventilated enclosure + 4-screw M3 lid exportable to STL from an EasyEDA PCB", async () => {
    const x0 = 4000;
    const y0 = 3000;
    const x1 = x0 + 60 * MM_TO_EASY;
    const y1 = y0 + 40 * MM_TO_EASY;
    const r = 1.6 * MM_TO_EASY;

    const doc = {
      shape: [
        `TRACK~1~10~~${x0} ${y0} ${x1} ${y0} ${x1} ${y1} ${x0} ${y1} ${x0} ${y0}~gge1~0`,
        `HOLE~${x0 + 4 * MM_TO_EASY}~${y0 + 4 * MM_TO_EASY}~${r}~gge2~0`,
        `HOLE~${x1 - 4 * MM_TO_EASY}~${y0 + 4 * MM_TO_EASY}~${r}~gge3~0`,
        `HOLE~${x0 + 4 * MM_TO_EASY}~${y1 - 4 * MM_TO_EASY}~${r}~gge4~0`,
        `HOLE~${x1 - 4 * MM_TO_EASY}~${y1 - 4 * MM_TO_EASY}~${r}~gge5~0`,
        `LIB~${x0 + 2 * MM_TO_EASY}~${y0 + 20 * MM_TO_EASY}~package\`USB-C\`~0~~gge6`,
      ],
    };

    const pcb = parseEasyEdaJson(doc);
    const proposal = buildEnclosureConfig(
      [
        {
          id: "eda_1",
          name: "ProjetTest",
          width: pcb.width,
          depth: pcb.depth,
          height: 18,
          holeInset: 0,
          holes: pcb.holes,
          ports: pcb.usbPorts,
        },
      ],
      "box",
      "col",
      "screws",
    );
    proposal.model.ventilation = "lid";
    proposal.model.mountingTabs = true;

    const box = buildEnclosure(proposal.model);
    const lid = buildLid(proposal.model);

    expect(box.volume).toBeGreaterThan(0);
    expect(lid.volume).toBeGreaterThan(0);

    const boxStl = manifoldToBinaryStl(box.solid);
    const lidStl = manifoldToBinaryStl(lid.solid);

    const boxTris = new DataView(boxStl).getUint32(80, true);
    const lidTris = new DataView(lidStl).getUint32(80, true);
    expect(boxTris).toBeGreaterThan(100);
    expect(boxStl.byteLength).toBe(84 + boxTris * 50);
    expect(lidTris).toBeGreaterThan(100);
    expect(lidStl.byteLength).toBe(84 + lidTris * 50);

    box.solid.delete();
    lid.solid.delete();
  });

  it("exports enclosure, pierced+sleeved lid, and separate printable push-buttons STL for an EasyEDA board with tactile switch", () => {
    const x0 = 4000;
    const y0 = 3000;
    const x1 = x0 + 60 * MM_TO_EASY;
    const y1 = y0 + 40 * MM_TO_EASY;

    const doc = {
      shape: [
        `TRACK~1~10~~${x0} ${y0} ${x1} ${y0} ${x1} ${y1} ${x0} ${y1} ${x0} ${y0}~gge1~0`,
        `LIB~${x0 + 30 * MM_TO_EASY}~${y1 - 20 * MM_TO_EASY}~package\`SW-SMD_4P-L5.1-W5.1\`Prefix\`SW1\`~0~~gge20`,
      ],
    };

    const pcb = parseEasyEdaJson(doc);
    expect(pcb.buttons).toHaveLength(1);

    const proposal = buildEnclosureConfig(
      [
        {
          id: "eda_btn",
          name: "BtnBoard",
          width: pcb.width,
          depth: pcb.depth,
          height: 18,
          holeInset: 3,
          holes: pcb.holes,
          ports: pcb.usbPorts,
          buttons: pcb.buttons,
        },
      ],
      "box",
      "col",
      "snap",
    );

    const box = buildEnclosure(proposal.model);
    const lid = buildLid(proposal.model);
    const buttons = buildButtonsExport(proposal.model);
    expect(buttons).not.toBeNull();

    const btnStl = manifoldToBinaryStl(buttons!.solid);
    const btnTris = new DataView(btnStl).getUint32(80, true);
    expect(btnTris).toBeGreaterThan(20);
    expect(btnStl.byteLength).toBe(84 + btnTris * 50);

    box.solid.delete();
    lid.solid.delete();
    buttons!.solid.delete();
  });
});
