import { describe, expect, it } from "vitest";
import { inferConnectorPort } from "../src/cad/importers/pcbImport";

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
    expect(inferConnectorPort("USB-C-SMD_TYPE-C16PIN")?.label).toBe("USB-C");
    expect(inferConnectorPort("MICRO-USB-B_SMD")?.label).toBe("Micro-USB");
    expect(inferConnectorPort("USB-A_FEMALE")?.label).toBe("USB-A");
    expect(inferConnectorPort("CONN-TH_S2B-PH-K-S-GW")?.label).toBe("JST / Conn");
    expect(inferConnectorPort("BARREL_JACK_5.5MM")?.label).toBe("Power / Terminal");
    expect(inferConnectorPort("SS-12D00G3_SLIDE")?.label).toBe("Switch");
  });
});
