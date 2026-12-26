import { describe, expect, it } from "vitest";
import { LID_CAPABILITIES } from "../src/cad/enclosure/lidCapabilities";
import { type LidClosure } from "../src/cad/enclosure/enclosureTypes";
import { CURRENT_PROJECT_VERSION, migrateProjectRecord } from "../src/cad/project/projectCodec";
import { getAllowedLids } from "../src/cad/project/project";
import { CadError } from "../src/cad/errors";

const ALL_LIDS: LidClosure[] = ["snap", "screws", "slide", "clamshell", "hinge", "swivel", "thread", "open", "tower"];

describe("LID_CAPABILITIES", () => {
  it("defines capabilities for every LidClosure", () => {
    expect(Object.keys(LID_CAPABILITIES).sort()).toEqual([...ALL_LIDS].sort());
  });

  it("matches getAllowedLids across all form and mount modes", () => {
    expect(getAllowedLids("round", false, false, false)).toEqual([
      "snap",
      "screws",
      "clamshell",
      "swivel",
      "thread",
      "open",
    ]);
    expect(getAllowedLids("round", false, false, true)).toEqual(["snap", "screws", "clamshell", "open"]);
    expect(getAllowedLids("box", false, true, false)).toEqual(["snap", "open"]);
    expect(getAllowedLids("box", true, false, false)).toEqual(["snap", "slide", "screws", "open"]);
    expect(getAllowedLids("box", false, false, true)).toEqual(["snap", "screws", "clamshell", "hinge", "open"]);
    expect(getAllowedLids("box", false, false, false)).toEqual([
      "snap",
      "slide",
      "screws",
      "clamshell",
      "hinge",
      "swivel",
      "open",
    ]);
  });

  it("encodes surface/feature capabilities accurately", () => {
    expect(LID_CAPABILITIES.open.hasLid).toBe(false);
    expect(LID_CAPABILITIES.snap.supportsDomeAndMagnets).toBe(true);
    expect(LID_CAPABILITIES.hinge.supportsDomeAndMagnets).toBe(true);
    expect(LID_CAPABILITIES.screws.supportsDomeAndMagnets).toBe(false);
    expect(LID_CAPABILITIES.slide.supportsRibs).toBe(false);
    expect(LID_CAPABILITIES.snap.supportsSnapLatches).toBe(true);
    expect(LID_CAPABILITIES.snap.supportsPryNotch).toBe(true);
    expect(LID_CAPABILITIES.clamshell.supportsPryNotch).toBe(true);
    expect(LID_CAPABILITIES.clamshell.allowWithWallAttachment).toBe(false);
    expect(LID_CAPABILITIES.thread.supportsCylinderFlat).toBe(false);
    expect(LID_CAPABILITIES.swivel.allowWithLidButtons).toBe(false);
    expect(LID_CAPABILITIES.thread.allowWithLidButtons).toBe(false);
    expect(LID_CAPABILITIES.slide.allowWithLidButtons).toBe(false);
  });
});

describe("migrateProjectRecord", () => {
  it("returns current-version record unchanged", () => {
    const raw = { app: "casesmith", version: CURRENT_PROJECT_VERSION, pcbs: [] };
    expect(migrateProjectRecord(raw)).toBe(raw);
  });

  it("runs chained migrations sequentially up to targetVersion", () => {
    const migrated = migrateProjectRecord(
      { app: "casesmith", version: 1, oldField: "hello" },
      {
        1: (r) => ({ ...r, renamedField: r.oldField }),
        2: (r) => ({ ...r, tag: `${String(r.renamedField)}!` }),
      },
      3,
    );
    expect(migrated).toEqual({
      app: "casesmith",
      version: 3,
      oldField: "hello",
      renamedField: "hello",
      tag: "hello!",
    });
  });

  it("rejects out-of-range versions and missing migration steps with CadError", () => {
    expect(() => migrateProjectRecord({ app: "casesmith", version: 0 }, {}, 1)).toThrow(CadError);
    expect(() => migrateProjectRecord({ app: "casesmith", version: 99 }, {}, 1)).toThrow(CadError);
    expect(() => migrateProjectRecord({ app: "casesmith", version: "1" }, {}, 1)).toThrow(CadError);
    expect(() => migrateProjectRecord({ app: "casesmith", version: 1 }, {}, 2)).toThrow(CadError);
  });
});
