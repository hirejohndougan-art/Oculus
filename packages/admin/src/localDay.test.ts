// S-1437: the day a form starts with is the person's own, not London's.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localDayOf, localToday } from "./localDay";

describe("today, for a form", () => {
  const zone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/Chicago";
  });
  afterAll(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it("is still today on an evening in Texas", () => {
    expect(localToday(new Date("2026-12-28T01:30:00Z"))).toBe("2026-12-27");
    expect(localToday(new Date("2026-12-28T06:30:00Z"))).toBe("2026-12-28");
  });

  it("is the day a stored moment fell on here, not in London (S-1774)", () => {
    expect(localDayOf("2026-12-28T01:30:00.000Z")).toBe("2026-12-27");
    expect(localDayOf("not a day")).toBe("not a day");
  });

  it("is what every screen asks for", () => {
    const root = join(import.meta.dirname, ".");
    const wrong = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      .filter((name) =>
        /new Date\(\)\s*\.toISOString\(\)\s*\.slice\(0, 10\)/.test(
          readFileSync(join(root, name), "utf8"),
        ),
      );
    expect(wrong).toEqual([]);
  });
});
