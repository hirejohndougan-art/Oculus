import { describe, expect, it } from "vitest";

import { MAX_ROUTE_POINTS, routePoints, routeText } from "./tour-route.js";
import { checkBlock } from "./site-pages.js";
import type { Issue } from "./issues.js";

describe("a tour's route (T-214)", () => {
  it("is written and read back as text", () => {
    const text = "29.46000,-95.05000;29.46120,-95.05110";
    expect(routePoints(text)).toEqual([
      { lat: 29.46, lng: -95.05 },
      { lat: 29.4612, lng: -95.0511 },
    ]);
    expect(routeText(routePoints(text) ?? [])).toBe(text);
    expect(routePoints("")).toEqual([]);
  });

  it("refuses anything that isn't one", () => {
    for (const bad of [
      7,
      "here",
      "29.46",
      "95,29,1",
      "91,0;0,0",
      "0,181",
      "1,1;",
      '1,1"><script>',
      Array.from({ length: MAX_ROUTE_POINTS + 1 }, () => "1,1").join(";"),
    ]) {
      expect(routePoints(bad), String(bad).slice(0, 30)).toBeUndefined();
    }
  });

  it("is kept with a map's places, and a wrong one is refused", () => {
    const places = [{ recordId: "3f2c1a90-1111-4222-8333-444455556666" }];
    const read = (tour: unknown) => {
      const issues: Issue[] = [];
      return { block: checkBlock({ type: "map", places, tour }, [], issues), issues };
    };
    expect(read({ by: "walking", route: "1,1;1,2" }).block).toMatchObject({
      tour: { by: "walking", route: "1,1;1,2" },
    });
    expect(read({ by: "driving" }).block).toMatchObject({ tour: { by: "driving" } });
    for (const bad of [
      "walking",
      { by: "flying" },
      { by: "walking", route: "x" },
      { by: "walking", speed: 3 },
    ]) {
      expect(read(bad).issues.length, JSON.stringify(bad)).toBeGreaterThan(0);
    }
  });
});
