import { describe, expect, it } from "vitest";
import { actions } from "../src/ui/actions";

describe("actions facade guard", () => {
  it("throws explicitly when a required action is accessed before registerActions()", () => {
    expect(() => actions.refreshCustomHighlight()).toThrow(
      "actions.refreshCustomHighlight called before registerActions()",
    );
  });

  it("allows optional setEditMode3d access before registerActions()", () => {
    expect(actions.setEditMode3d).toBeUndefined();
  });
});
