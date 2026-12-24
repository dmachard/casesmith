import { describe, expect, it } from "vitest";
import { inferConnectorPort, inferPushButton } from "../src/cad/importers/pcbImport";

describe("inferConnectorPort heuristics", () => {
  it("ignores ESD protection ICs, USB-UART bridges, and SMD IC packages that contain USB", () => {
    expect(inferConnectorPort("USBLC6-2SC6")).toBeNull();
    expect(inferConnectorPort("SOT-23-6_USBLC6")).toBeNull();
    expect(inferConnectorPort("TPD2E02B06_USB_ESD")).toBeNull();
    expect(inferConnectorPort("CH340G_SOIC-16_USB")).toBeNull();
    expect(inferConnectorPort("CP2102N-GQFN28_USB")).toBeNull();
    expect(inferConnectorPort("FT232RL_SSOP28_USB")).toBeNull();
  });

  it("ignores pin headers and sockets even when named with CONN", () => {
    expect(inferConnectorPort("CONN_01X04_PINHEADER")).toBeNull();
    expect(inferConnectorPort("PinHeader_1x06_P2.54mm_CONN")).toBeNull();
    expect(inferConnectorPort("CONN_PINSOCKET_2X05")).toBeNull();
    expect(inferConnectorPort("HEADER_2X04_CONN")).toBeNull();
  });

  it("distinguishes DVI from HDMI with its own label and dimensions", () => {
    const dvi = inferConnectorPort("DVI-I_CONNECTOR");
    const hdmi = inferConnectorPort("HDMI_MOLEX_47151");
    expect(dvi).toMatchObject({ label: "DVI", width: 24, height: 8, shape: "rect" });
    expect(hdmi).toMatchObject({ label: "HDMI", width: 16, height: 5.5, shape: "slot" });
  });

  it("still matches real USB, JST/CONN, barrel jack, and switch connectors", () => {
    expect(inferConnectorPort("USB-C-SMD_TYPE-C16PIN")).toMatchObject({
      label: "USB-C",
      centerAbovePcb: 1.6,
      height: 5.2,
    });
    expect(inferConnectorPort("MICRO-USB-B_SMD")?.label).toBe("Micro-USB");
    expect(inferConnectorPort("USB-A_FEMALE")?.label).toBe("USB-A");
    expect(inferConnectorPort("CONN-TH_S2B-PH-K-S-GW")?.label).toBe("JST / Conn");
    expect(inferConnectorPort("BARREL_JACK_5.5MM")?.label).toBe("Power / Terminal");
    expect(inferConnectorPort("SS-12D00G3_SLIDE")?.label).toBe("Switch");
  });
});

describe("inferPushButton heuristics", () => {
  it("detects common tactile and push-button footprints with SMD vs THT actuator heights", () => {
    const smd = inferPushButton("SW-SMD_4P-L5.1-W5.1-P3.70-LS6.5", "SW1");
    expect(smd).toMatchObject({ shape: "round", capDiameter: 5.5, actuatorHeight: 3.5, label: "SW1" });

    const ts = inferPushButton("TS-1187A-B-A-B");
    expect(ts).toMatchObject({ shape: "round", actuatorHeight: 3.5 });

    const tht = inferPushButton("SW_PUSH_6mm_THT_B3F-1000", "SW2");
    expect(tht).toMatchObject({ shape: "round", actuatorHeight: 5, label: "SW2" });

    expect(inferPushButton("EVQ-Q2F03W")).toMatchObject({ shape: "round", actuatorHeight: 3.5 });
    expect(inferPushButton("KMR231GLFS")).toMatchObject({ shape: "round", actuatorHeight: 3.5 });
    expect(inferPushButton("PTS526SM15SMTR2LFS")).toMatchObject({ shape: "round", actuatorHeight: 3.5 });
    expect(inferPushButton("C&K_TACT_BTN")).not.toBeNull();
    expect(inferPushButton("KEY_CAP_SQUARE", "KEY1")).toMatchObject({ shape: "rect", label: "KEY1" });
    expect(inferPushButton("UNKNOWN_FOOTPRINT", "BTN1")).not.toBeNull();
  });

  it("excludes slide/toggle/rocker switches and ICs", () => {
    expect(inferPushButton("SLIDE-SWITCH-SMD", "SW1")).toBeNull();
    expect(inferPushButton("SW-TH_SS-12D00G3", "SW2")).toBeNull();
    expect(inferPushButton("TOGGLE_SWITCH_SPDT", "SW3")).toBeNull();
    expect(inferPushButton("ROCKER_SWITCH", "SW4")).toBeNull();
    expect(inferPushButton("CH340G_SOIC-16_USB", "U1")).toBeNull();
    expect(inferPushButton("USBLC6-2SC6", "U2")).toBeNull();
    expect(inferPushButton("BARREL_JACK_5.5MM", "J1")).toBeNull();
    expect(inferPushButton("CONN_01X04_PINHEADER", "J2")).toBeNull();
  });
});
