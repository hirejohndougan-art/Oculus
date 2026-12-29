// What the measuring script (T-208d) fills a site with is what Oculus would
// itself have saved, and its options are checked. The measuring itself is run
// by hand: it needs a build and takes minutes.
import { describe, expect, it } from "vitest";
import { validateSitePages } from "@oculus/core/site-checks";
import { inventedPage, optionsFrom } from "./many-pages.mjs";

describe("the many pages measured (T-208d)", () => {
  it("are pages Oculus takes, as heavy as asked, in today's format and an older one", () => {
    const pages = [inventedPage(1, 20), inventedPage(2, 20, true), inventedPage(3, 200)];
    expect(validateSitePages({ pages })).toMatchObject({ ok: true, value: { pages } });
    const size = (page) => JSON.stringify(page).length / 1000;
    expect(size(pages[1])).toBeGreaterThan(19);
    expect(size(pages[1])).toBeLessThan(25);
    expect(size(pages[2])).toBeGreaterThan(190);
  });

  it("reads its options, and refuses what they can't be", () => {
    expect(optionsFrom([])).toEqual({ pages: 10_000, exhibits: 1000, kb: 20 });
    expect(optionsFrom(["--pages", "500", "--exhibits", "50", "--kb", "5"])).toEqual({
      pages: 500,
      exhibits: 50,
      kb: 5,
    });
    expect(() => optionsFrom(["--pages", "none"])).toThrow("--pages is a whole number");
    expect(() => optionsFrom(["--pages", "100"])).toThrow("Each exhibit takes five");
    // The steps change and publish the site's first pages, which no exhibit may hold (S-2036).
    expect(() => optionsFrom(["--pages", "500", "--exhibits", "100"])).toThrow("ten are left");
  });
});
