// What a new exhibit starts with (T-207e, D-1060). Every name is invented.
import { describe, expect, it } from "vitest";
import { validateSitePages } from "../site-pages.js";
import { standardPageIssues } from "../standard-pages.js";
import { startingFirstPage, startingMainPage, startingMenu } from "./starting-exhibit.js";

const MAIN = "1b7e2b3c-4d5e-4f60-8a1b-2c3d4e5f6071";
const FIRST = "2c8f3c4d-5e6f-4a71-9b2c-3d4e5f607182";
const SHOW = "5fbc6f7a-8b9c-4da4-8e5f-60718293a4b5";

const main = startingMainPage({ id: MAIN, title: "Invented rails", address: "/exhibits/rails" });
const first = startingFirstPage({ id: FIRST, address: "/exhibits/rails/first-page" });

describe("a new exhibit's pages", () => {
  it("pass the checks a save makes, linked together", () => {
    const read = validateSitePages({
      pages: [main, first],
      exhibits: [
        {
          id: SHOW,
          title: "Invented rails",
          coverPageId: MAIN,
          pageIds: [FIRST],
          header: { blocks: [] },
          menu: startingMenu(MAIN, FIRST),
        },
      ],
    });
    expect(read.ok ? [] : read.issues).toEqual([]);
    expect(startingMenu(MAIN, FIRST).map((m) => m.label)).toEqual(["Start", "First page"]);
  });

  it("keep the main page's introduction and list, wherever they are moved", () => {
    const section = main.blueprint?.elements[0];
    const column = section?.elements[0] as { readonly elements: readonly unknown[] } | undefined;
    const kids = column?.elements ?? [];
    const withKids = (elements: readonly unknown[]) =>
      ({
        ...main,
        blueprint: { v: 1, elements: [{ ...section, elements: [{ ...column, elements }] }] },
      }) as unknown as typeof main;
    const after = (page: typeof main) =>
      standardPageIssues({ pages: [main] }, { pages: [page] }).map((i) => i.message);
    expect(after(withKids([...kids].reverse()))).toEqual([]);
    expect(after(withKids(kids.slice(0, 1))).join()).toContain("List of the exhibit's pages");
    expect(after(withKids(kids.slice(1))).join()).toContain("Introduction");
    // Unlocking one is no way round it.
    expect(after({ ...main, locks: [] })).toHaveLength(2);
  });
});
