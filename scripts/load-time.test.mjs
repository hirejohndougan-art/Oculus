// The start-up load time, measured against a yardstick (S-550).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkLoadTime, loadMs, measureLoad, median, yardstickSource } from "./load-time.mjs";

let dir;
afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});
/** A stand-in for the clock: `machine` times the work, and the file's own cost. */
const machine = (speed, cost) => (file) => (file.endsWith("yardstick.mjs") ? 100 : cost) * speed;

describe("the load time next to a yardstick (S-550)", () => {
  it("gives the same answer on a fast and a slow machine", () => {
    const fast = measureLoad("cgi.bundle.js", { measure: machine(1, 140) });
    const slow = measureLoad("cgi.bundle.js", { measure: machine(9, 140) });
    expect(fast.ratio).toBeCloseTo(1.4);
    expect(slow.ratio).toBeCloseTo(1.4);
    expect(slow.ms).toBe(1260);
  });

  it("passes at the budget and fails a server that got slower", () => {
    expect(checkLoadTime("x.js", 1.7, { measure: machine(3, 140) }).ok).toBe(true);
    const slower = checkLoadTime("x.js", 1.7, { measure: machine(3, 200) });
    expect(slower.ok).toBe(false);
    expect(slower.ratio).toBeCloseTo(2);
  });

  it("measures again before failing, so one busy moment fails nothing", () => {
    let calls = 0;
    const busyAtFirst = (file) => {
      calls += 1;
      if (file.endsWith("yardstick.mjs")) return 100;
      return calls <= 16 ? 500 : 140;
    };
    const result = checkLoadTime("x.js", 1.7, { measure: busyAtFirst });
    expect(result.ok).toBe(true);
    expect(calls).toBe(32);
    calls = 0;
    checkLoadTime("x.js", 1.7, { measure: (f) => ((calls += 1), machine(1, 500)(f)) });
    expect(calls).toBe(48);
  });

  it("takes the middle pair, so one slow load in a run changes nothing", () => {
    expect(median([5, 1, 900])).toBe(5);
    let n = 0;
    const { ratio } = measureLoad("x.js", {
      measure: (file) => {
        n += 1;
        return file.endsWith("yardstick.mjs") ? 100 : n === 6 ? 9000 : 130;
      },
    });
    expect(ratio).toBeCloseTo(1.3);
  });

  it("times a real module in a fresh Node, and says so when it can't load", () => {
    dir = mkdtempSync(join(tmpdir(), "oculus-load-"));
    const file = join(dir, "slow.mjs");
    writeFileSync(file, "const t = performance.now(); while (performance.now() - t < 40);");
    expect(loadMs(file)).toBeGreaterThanOrEqual(40);
    writeFileSync(file, 'throw new Error("no");');
    expect(() => loadMs(file)).toThrow();
  });

  it("writes the same yardstick every time, and it runs", async () => {
    expect(yardstickSource(50)).toBe(yardstickSource(50));
    dir = mkdtempSync(join(tmpdir(), "oculus-load-"));
    const file = join(dir, "yardstick.mjs");
    writeFileSync(file, yardstickSource(50));
    expect((await import(file)).size).toBe(50);
  });
});
