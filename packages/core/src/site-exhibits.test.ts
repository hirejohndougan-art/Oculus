// Where an exhibit's pages are (T-207a, D-1050). Every name is invented.
import { describe, expect, it } from "vitest";
import { isUnderPage, placeExhibitPages, type ExhibitToPlace } from "./site-exhibits.js";

const none = new Set<string>();
const rail = (extra: Partial<ExhibitToPlace> = {}): ExhibitToPlace => ({
  id: "e1",
  title: "Railroads",
  coverPageId: "main",
  pageIds: ["a", "b"],
  ...extra,
});
const at = (addresses: Readonly<Record<string, string>>) => new Map(Object.entries(addresses));

describe("an exhibit's pages are under its main page (T-207a)", () => {
  it("puts the ones that aren't there under it, and leaves the rest", () => {
    const { moves, problems } = placeExhibitPages(
      [rail()],
      at({ main: "/exhibits/railroads", a: "/history/depot", b: "/exhibits/railroads/line" }),
      none,
      none,
    );
    expect([...moves]).toEqual([["a", "/exhibits/railroads/depot"]]);
    expect(problems).toEqual([]);
  });

  it("keeps the touch screen's address free, for one put there and one that would be moved there (T-207q)", () => {
    for (const a of ["/exhibits/railroads/touch", "/exhibits/railroads/touch/x", "/touch"]) {
      const { moves, problems } = placeExhibitPages(
        [rail()],
        at({ main: "/exhibits/railroads", a, b: "/exhibits/railroads/touching" }),
        none,
        none,
      );
      expect([a, problems.map((p) => [p.pageId, p.code])]).toEqual([a, [["a", "touch_address"]]]);
      expect(moves.size).toBe(0);
    }
  });

  it("moves them with the main page, whatever is under them", () => {
    const { moves } = placeExhibitPages(
      [rail({ coverWas: "/rail" })],
      at({ main: "/trains", a: "/rail/depot", b: "/rail/depot/plans" }),
      none,
      none,
    );
    expect([...moves.values()]).toEqual(["/trains/depot", "/trains/depot/plans"]);
  });

  it("tells two that would share an address apart, and keeps off other pages' addresses", () => {
    const { moves } = placeExhibitPages(
      [rail()],
      at({ main: "/rail", a: "/x/depot", b: "/y/depot" }),
      new Set(["/rail/depot"]),
      none,
    );
    expect([...moves.values()]).toEqual(["/rail/depot-2", "/rail/depot-3"]);
    const long = `/${"a".repeat(90)}`;
    const found = placeExhibitPages(
      [rail({ pageIds: ["a"] })],
      at({ main: "/q", a: `/z${long}aaaaaa` }),
      new Set([`/q${long}aaaaaa`]),
      none,
    );
    expect([...found.moves.values()][0]?.length).toBeLessThanOrEqual(100);
  });

  it("never takes a standard page, unless it was there before", () => {
    const addresses = at({ main: "/rail", a: "/contact", b: "/" });
    const { moves, problems } = placeExhibitPages([rail()], addresses, none, none);
    expect(moves.size).toBe(0);
    expect(problems.map((p) => [p.pageId, p.code])).toEqual([
      ["a", "standard_page"],
      ["b", "standard_page"],
    ]);
    expect(placeExhibitPages([rail()], addresses, none, new Set(["a", "b"])).problems).toEqual([]);
    const main = placeExhibitPages([rail()], at({ main: "/about" }), none, none);
    expect(main.problems.map((p) => p.pageId)).toEqual(["main"]);
  });

  it("says when an address under it would be too long", () => {
    const { moves, problems } = placeExhibitPages(
      [rail({ pageIds: ["a"] })],
      at({ main: "/a/b/c/d", a: "/depot" }),
      none,
      none,
    );
    expect(moves.size).toBe(0);
    expect(problems[0]?.code).toBe("exhibit_too_deep");
    expect(problems[0]?.message).toContain("/a/b/c/d/depot");
  });

  it("knows what is under a page", () => {
    expect(isUnderPage("/rail/depot", "/rail")).toBe(true);
    expect(isUnderPage("/railway", "/rail")).toBe(false);
    expect(isUnderPage("/rail", "/")).toBe(true);
    expect(isUnderPage("/", "/")).toBe(false);
  });
});
