// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { setLang } from "../src/ui/i18n";
import { computeFaceDimensions, createFaceDimensionController } from "../src/ui/viewport/faceDimensions";
import type { EnclosureModel } from "../src/cad/enclosure/enclosureTypes";

describe("Face dimensions overlay & inline editing", () => {
  const model: EnclosureModel = {
    width: 100,
    depth: 70,
    height: 36,
    hollow: true,
    wallThickness: 2,
    floorThickness: 2,
    cornerRadius: 4,
    profileShape: "rounded",
    lidClosure: "snap",
    features: [],
  };

  it("computes width & height axes for front/back faces and depth & height for side faces", () => {
    const front = computeFaceDimensions(
      { point: new THREE.Vector3(50, 0, 18), normal: new THREE.Vector3(0, -1, 0), onLid: false },
      model,
      new THREE.Vector3(0, 0, 0),
      38.4,
    );
    expect(front.axes.map((a) => a.key)).toEqual(["customWidth", "customHeight"]);
    expect(front.axes.map((a) => a.value)).toEqual([100, 36]);
    expect(front.axes[0].a.z).toBe(0);
    expect(front.axes[0].a.y).toBeLessThan(0);
    expect(front.axes[0].segments.length).toBe(26);

    const right = computeFaceDimensions(
      { point: new THREE.Vector3(100, 35, 18), normal: new THREE.Vector3(1, 0, 0), onLid: false },
      model,
      new THREE.Vector3(0, 0, 0),
      38.4,
    );
    expect(right.axes.map((a) => a.key)).toEqual(["customDepth", "customHeight"]);
    expect(right.axes.map((a) => a.value)).toEqual([70, 36]);

    const lid = computeFaceDimensions(
      { point: new THREE.Vector3(50, 35, 48), normal: new THREE.Vector3(0, 0, 1), onLid: true },
      model,
      new THREE.Vector3(0, 10, 0),
      48,
    );
    expect(lid.axes.map((a) => a.key)).toEqual(["customWidth", "customDepth"]);
    expect(lid.axes[0].a.y).toBeLessThan(10);
    expect(lid.axes[0].a.z).toBe(48);

    const cylModel: EnclosureModel = { ...model, width: 80, depth: 80, profileShape: "cylinder" };
    const cylSide = computeFaceDimensions(
      { point: new THREE.Vector3(40, 0, 18), normal: new THREE.Vector3(0, -1, 0), onLid: false },
      cylModel,
      new THREE.Vector3(0, 0, 0),
      38.4,
    );
    expect(cylSide.axes.map((a) => a.key)).toEqual(["customWidth", "customHeight"]);
    expect(cylSide.axes[0].segments[2].y).toBe(40);
    expect(cylSide.axes[1].segments[2].x).toBe(80);
    expect(cylSide.axes[1].segments[2].y).toBe(40);
  });

  it("shows editable badges on face click and commits new dimension on double-click + Enter", () => {
    const badge1 = document.createElement("div");
    const badge2 = document.createElement("div");
    const setLines = vi.fn();
    const hideGuides = vi.fn();
    const positionBadge = vi.fn((el: HTMLElement, _pos: THREE.Vector3, text: string) => {
      el.textContent = text;
      el.style.display = "block";
    });
    const onResize = vi.fn();

    const ctrl = createFaceDimensionController({
      badges: [badge1, badge2],
      getModel: () => model,
      isFreeBox: () => true,
      getLidVisualOffset: () => new THREE.Vector3(0, 0, 0),
      getLidTopWorldZ: () => 38.4,
      setDimGuideLines: setLines,
      positionBadge,
      hideGuides,
      onCommitDimension: onResize,
    });

    ctrl.showForHit({ point: new THREE.Vector3(50, 0, 18), normal: new THREE.Vector3(0, -1, 0), onLid: false });
    expect(ctrl.isOnLid()).toBe(false);
    expect(badge1.style.display).toBe("inline-flex");
    expect(badge1.classList.contains("editable")).toBe(true);
    expect(badge1.textContent).toContain("100");
    // Lock blocks inline editing until unlocked
    badge1.querySelector<HTMLButtonElement>(".dim-lock-btn")!.click();
    expect(badge1.classList.contains("locked")).toBe(true);
    badge1.dispatchEvent(new MouseEvent("dblclick"));
    expect(badge1.querySelector("input")).toBeNull();
    badge1.querySelector<HTMLButtonElement>(".dim-lock-btn")!.click();
    expect(badge1.classList.contains("locked")).toBe(false);

    badge1.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = badge1.querySelector("input");
    expect(input).not.toBeNull();
    input!.value = "125";
    input!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    expect(onResize).toHaveBeenCalledWith("customWidth", 125);
    ctrl.clear();
    expect(badge1.classList.contains("editable")).toBe(false);
    expect(hideGuides).toHaveBeenCalled();
  });

  it("allows editing width and depth badges even when a PCB is present (non-freeBox mode)", () => {
    const badge1 = document.createElement("div");
    const badge2 = document.createElement("div");
    const onResize = vi.fn();

    const ctrl = createFaceDimensionController({
      badges: [badge1, badge2],
      getModel: () => model,
      isFreeBox: () => false,
      getLidVisualOffset: () => new THREE.Vector3(0, 0, 0),
      getLidTopWorldZ: () => 38.4,
      setDimGuideLines: vi.fn(),
      positionBadge: (el, _pos, text) => {
        el.textContent = text;
        el.style.display = "block";
      },
      hideGuides: vi.fn(),
      onCommitDimension: onResize,
    });

    ctrl.showForHit({ point: new THREE.Vector3(50, 0, 18), normal: new THREE.Vector3(0, -1, 0), onLid: false });
    expect(badge1.classList.contains("editable")).toBe(true);
    badge1.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = badge1.querySelector("input");
    expect(input).not.toBeNull();
    input!.value = "130";
    input!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onResize).toHaveBeenCalledWith("customWidth", 130);
  });

  it("rotates lid face dimension lines to match a swivel lid angle around its pivot", () => {
    const badge1 = document.createElement("div");
    const badge2 = document.createElement("div");
    let capturedLines: THREE.Vector3[] = [];
    const ctrl = createFaceDimensionController({
      badges: [badge1, badge2],
      getModel: () => model,
      isFreeBox: () => true,
      getLidVisualOffset: () => ({ x: 0, y: 0 }),
      getLidTopWorldZ: () => 38.4,
      getLidSwivelTransform: () => ({ pivotX: 6, pivotY: 6, angle: -Math.PI / 2 }),
      setDimGuideLines: (pts) => {
        capturedLines = pts;
      },
      positionBadge: vi.fn(),
      hideGuides: vi.fn(),
      onCommitDimension: vi.fn(),
    });
    ctrl.showForHit({ point: new THREE.Vector3(50, 30, 38.4), normal: new THREE.Vector3(0, 0, 1), onLid: true });
    expect(ctrl.isOnLid()).toBe(true);
    expect(capturedLines.length).toBeGreaterThan(0);
    // Unrotated width line goes along +X; rotated by -(-PI/2) = +PI/2 around pivot (6, 6), it goes along +Y
    const firstDir = capturedLines[1].clone().sub(capturedLines[0]);
    expect(Math.abs(firstDir.y)).toBeGreaterThan(Math.abs(firstDir.x));
  });

  it("reuses the lock button DOM node across refresh() so clicks are never swallowed during orbit damping", () => {
    const badge1 = document.createElement("div");
    const badge2 = document.createElement("div");
    let lockedKeys: string[] = [];
    const onToggleLock = vi.fn((key: string) => {
      lockedKeys = lockedKeys.includes(key) ? lockedKeys.filter((k) => k !== key) : [...lockedKeys, key];
    });

    const ctrl = createFaceDimensionController({
      badges: [badge1, badge2],
      getModel: () => model,
      isFreeBox: () => true,
      getLidVisualOffset: () => new THREE.Vector3(0, 0, 0),
      getLidTopWorldZ: () => 38.4,
      setDimGuideLines: vi.fn(),
      positionBadge: (el, _pos, text) => {
        const span = el.querySelector<HTMLElement>(":scope > span");
        if (span && el.querySelector(":scope > .dim-lock-btn")) span.textContent = text;
        else el.textContent = text;
        el.style.display = "inline-flex";
      },
      hideGuides: vi.fn(),
      onCommitDimension: vi.fn(),
      getLockedKeys: () => lockedKeys,
      onToggleLock,
    });

    ctrl.showForHit({ point: new THREE.Vector3(50, 0, 18), normal: new THREE.Vector3(0, -1, 0), onLid: false });
    const lockBtnBefore = badge1.querySelector<HTMLButtonElement>(".dim-lock-btn")!;
    expect(lockBtnBefore).not.toBeNull();

    // Simulate an OrbitControls damping "change" event occurring between pointerdown and click
    ctrl.refresh();
    const lockBtnAfter = badge1.querySelector<HTMLButtonElement>(".dim-lock-btn")!;
    expect(lockBtnAfter).toBe(lockBtnBefore);

    lockBtnBefore.click();
    expect(onToggleLock).toHaveBeenCalledTimes(1);
    expect(onToggleLock).toHaveBeenCalledWith("customWidth");
    expect(badge1.classList.contains("locked")).toBe(true);
    expect(lockBtnBefore.title).toBe("Unlock");

    setLang("fr");
    try {
      ctrl.refresh();
      expect(lockBtnBefore.title).toBe("Déverrouiller");
      lockBtnBefore.click();
      expect(lockBtnBefore.title).toBe("Verrouiller");
    } finally {
      setLang("en");
    }
  });
});
