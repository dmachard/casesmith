import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeElement } from "./helpers/fakeDom";
import {
  createInspectorDeleteBtn,
  createInspectorMoveBtn,
  createRectDimRow,
  createScalarMmRow,
} from "../src/ui/panels/inspectorControls";

describe("shared inspector DOM controls", () => {
  beforeEach(() => {
    Object.assign(globalThis, {
      document: {
        createElement: (tag: string) => new FakeElement(tag),
      },
    });
  });

  it("createScalarMmRow clamps input values to [min, max], falls back on invalid input, and fires optional rotate", () => {
    const onChange = vi.fn();
    const onRotate = vi.fn();
    const row = createScalarMmRow({
      label: "Ø",
      value: 8,
      min: 2,
      max: 40,
      step: 0.5,
      onChange,
      onRotate,
    }) as unknown as FakeElement;

    const input = row.children.find((c) => c.tagName === "INPUT")!;
    const rotBtn = row.children.find((c) => c.tagName === "BUTTON")!;
    expect(input.value).toBe("8");

    input.value = "99";
    input.dispatchEvent("change");
    expect(onChange).toHaveBeenLastCalledWith(40);

    input.value = "abc";
    input.dispatchEvent("change");
    expect(onChange).toHaveBeenLastCalledWith(8);

    rotBtn.click();
    expect(onRotate).toHaveBeenCalledOnce();
  });

  it("createRectDimRow clamps width/height edits and swaps dimensions on 90-degree rotate", () => {
    const onChange = vi.fn();
    const row = createRectDimRow({
      width: 12,
      height: 6,
      min: 3,
      max: 120,
      step: 0.5,
      onChange,
    }) as unknown as FakeElement;

    const inputs = row.children.filter((c) => c.tagName === "INPUT");
    const rotBtn = row.children.find((c) => c.tagName === "BUTTON")!;
    expect(inputs).toHaveLength(2);

    inputs[0].value = "1";
    inputs[1].value = "200";
    inputs[0].dispatchEvent("change");
    expect(onChange).toHaveBeenLastCalledWith(3, 120);

    rotBtn.click();
    expect(onChange).toHaveBeenLastCalledWith(6, 12);
  });

  it("createInspectorMoveBtn and createInspectorDeleteBtn wire labels, classes, and click callbacks", () => {
    const onMove = vi.fn();
    const onDelete = vi.fn();
    const moveBtn = createInspectorMoveBtn("Move in 3D", onMove, true) as unknown as FakeElement;
    const delBtn = createInspectorDeleteBtn("Delete", onDelete) as unknown as FakeElement;

    expect(moveBtn.className).toBe("primary");
    expect(delBtn.className).toBe("pcb-del-btn");

    moveBtn.click();
    delBtn.click();
    expect(onMove).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
  });
});
