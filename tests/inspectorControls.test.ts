// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  createInspectorDeleteBtn,
  createInspectorMoveBtn,
  createListHint,
  createListRow,
  createRectDimRow,
  createScalarMmRow,
} from "../src/ui/panels/inspectorControls";

describe("shared inspector DOM controls", () => {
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
    });

    const input = row.querySelector("input")!;
    const rotBtn = row.querySelector("button")!;
    expect(input.value).toBe("8");

    input.value = "99";
    input.dispatchEvent(new Event("change"));
    expect(onChange).toHaveBeenLastCalledWith(40);

    input.value = "abc";
    input.dispatchEvent(new Event("change"));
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
    });

    const inputs = row.querySelectorAll("input");
    const rotBtn = row.querySelector("button")!;
    expect(inputs).toHaveLength(2);

    inputs[0].value = "1";
    inputs[1].value = "200";
    inputs[0].dispatchEvent(new Event("change"));
    expect(onChange).toHaveBeenLastCalledWith(3, 120);

    rotBtn.click();
    expect(onChange).toHaveBeenLastCalledWith(6, 12);
  });

  it("createListRow renders title, meta, tags, selection state, and click handler", () => {
    const onClick = vi.fn();
    const row = createListRow({ title: "Board", meta: "50 × 30 mm", tags: ["90°", "Moved"], selected: true, onClick });

    expect(row.className).toBe("pcb-row selected");
    const name = row.querySelector<HTMLElement>(".pcb-name")!;
    expect(name.textContent).toBe("Board");
    expect(name.title).toBe("Board");
    const meta = row.querySelector<HTMLElement>(".pcb-meta")!;
    expect(meta.firstChild?.textContent).toBe("50 × 30 mm");
    expect(Array.from(meta.querySelectorAll(".pcb-tag")).map((t) => t.textContent)).toEqual(["90°", "Moved"]);

    row.click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(createListRow({ title: "x", meta: "", tags: [], selected: false, onClick }).className).toBe("pcb-row");
  });

  it("createListHint renders a muted hint span as text, never markup", () => {
    const hint = createListHint("<b>none</b>");
    expect(hint.className).toBe("hint");
    expect(hint.textContent).toBe("<b>none</b>");
    expect(hint.children).toHaveLength(0);
  });

  it("createInspectorMoveBtn and createInspectorDeleteBtn wire labels, classes, and click callbacks", () => {
    const onMove = vi.fn();
    const onDelete = vi.fn();
    const moveBtn = createInspectorMoveBtn("Move in 3D", onMove, true);
    const delBtn = createInspectorDeleteBtn("Delete", onDelete);

    expect(moveBtn.className).toBe("primary");
    expect(delBtn.className).toBe("pcb-del-btn");

    moveBtn.click();
    delBtn.click();
    expect(onMove).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
  });
});
