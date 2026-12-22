import { beforeEach, describe, expect, it, vi } from "vitest";

describe("the ADA lock's steps (T-199f)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("window", { BPB_CONFIG: { locked: true, widgets: {} } });
  });
  const load = () => import("../lock");

  it("offers text sizes by the reader's own size, spacing in even steps and widths in either unit", async () => {
    const { stepsFor, locked } = await load();
    expect(locked()).toBe(true);
    expect(stepsFor({ basis: "font", units: ["px", "rem"] })?.every((s) => s.unit === "rem")).toBe(
      true,
    );
    // Nothing smaller than 14 of 16 pixels.
    expect(Math.min(...(stepsFor({ basis: "font" }) ?? []).map((s) => s.size))).toBeGreaterThan(
      0.8,
    );
    expect(stepsFor({ units: ["px"], range: { px: { min: 0, max: 100 } } })?.at(-1)).toEqual({
      size: 96,
      unit: "px",
    });
    expect(stepsFor({ units: ["px"], range: { px: { min: 0, max: 10 } } })?.at(-1)?.size).toBe(8);
    expect(stepsFor({ units: ["px", "%"], range: { px: { min: 0, max: 1200 } } })).toContainEqual({
      size: 50,
      unit: "%",
    });
  });

  it("leaves what isn't a length alone", async () => {
    const { stepsFor } = await load();
    expect(stepsFor({ units: ["deg"] })).toBeNull();
    expect(stepsFor({ units: [""] })).toBeNull();
  });
});
