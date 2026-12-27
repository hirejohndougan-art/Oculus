// The numbers scripts/shared-host-pages.mjs prints (review run 3): its
// options, what it counts of PostgreSQL's log, and the middle of its times.
// The measurement itself is run by hand, after a build.
import { describe, expect, it } from "vitest";
import { middle, optionsFrom, statementsIn } from "./shared-host-pages.mjs";

describe("shared-host-pages", () => {
  it("reads its options, and refuses what isn't a whole number", () => {
    expect(optionsFrom([])).toEqual({ records: 1000, times: 7, cores: 1 });
    expect(optionsFrom(["--records", "60", "--times", "3", "--cores", "2"])).toEqual({
      records: 60,
      times: 3,
      cores: 2,
    });
    expect(() => optionsFrom(["--times", "0"])).toThrow(/whole number/);
    expect(() => optionsFrom(["--records", "many"])).toThrow(/whole number/);
  });

  it("counts each statement once, however many steps PostgreSQL logs of it", () => {
    const log = [
      "2026-12-27 07:00:00.000 UTC [1] LOG:  duration: 0.250 ms  parse <unnamed>: SELECT 1",
      "2026-12-27 07:00:00.000 UTC [1] LOG:  duration: 0.250 ms  bind <unnamed>: SELECT 1",
      "2026-12-27 07:00:00.000 UTC [1] LOG:  duration: 1.500 ms  execute <unnamed>: SELECT 1",
      "2026-12-27 07:00:00.001 UTC [1] LOG:  duration: 1.000 ms  statement: COMMIT",
      "\tFROM public.records",
      "2026-12-27 07:00:00.002 UTC [1] LOG:  checkpoint starting: time",
    ].join("\n");
    expect(statementsIn(log)).toEqual({ count: 2, ms: 3 });
  });

  it("takes the middle time", () => {
    expect(middle([9, 1, 5])).toBe(5);
    expect(middle([])).toBe(0);
  });
});
