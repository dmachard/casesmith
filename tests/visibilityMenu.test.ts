// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { state } from "../src/ui/state";
import { renderVisibilityMenu } from "../src/ui/viewport/sceneHardware";

describe("renderVisibilityMenu", () => {
  it("syncs dependent screws and updates object visibility when toggling PCB or screen frames", () => {
    state.showPcb = true;
    state.showLidScreenFrames = true;
    state.showWallScreenFrames = true;
    const wrap = document.createElement("div");
    const menu = document.createElement("div");
    const quickLid = document.createElement("button");
    const pcbObj = new THREE.Group();
    const lidFrameObj = new THREE.Group();
    const wallFrameObj = new THREE.Group();
    const onSyncLid = vi.fn();
    const onRedraw = vi.fn();

    const render = () =>
      renderVisibilityMenu(
        wrap,
        menu,
        {
          lid: null,
          pcb: pcbObj,
          lidFrame: lidFrameObj,
          wallFrame: wallFrameObj,
          buttons: null,
          screws: null,
          inserts: null,
          feet: null,
          din: null,
        },
        (k) => k,
        quickLid,
        onSyncLid,
        onRedraw,
      );

    render();
    menu.querySelectorAll("button")[0]!.click();
    expect(state.showPcb).toBe(false);
    expect(pcbObj.visible).toBe(false);
    expect(onSyncLid).toHaveBeenCalledTimes(1);

    menu.querySelectorAll("button")[1]!.click();
    expect(state.showLidScreenFrames).toBe(false);
    expect(lidFrameObj.visible).toBe(false);
    expect(onSyncLid).toHaveBeenCalledTimes(2);

    menu.querySelectorAll("button")[2]!.click();
    expect(state.showWallScreenFrames).toBe(false);
    expect(wallFrameObj.visible).toBe(false);
    expect(onSyncLid).toHaveBeenCalledTimes(3);

    state.showPcb = true;
    state.showLidScreenFrames = true;
    state.showWallScreenFrames = true;
  });
});
