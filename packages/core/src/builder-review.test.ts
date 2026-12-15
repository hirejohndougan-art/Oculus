// Fixes from the page builder's review (T-131t): a header or footer can't
// place a global block, and a builder page can't ask for more pictures than
// the public host reads for a page.
import { describe, expect, it } from "vitest";
import { newRecordId } from "./record-id.js";
import { validateSiteHeaderFooter } from "./site-header-footer.js";
import { MAX_PAGE_PICTURES, validateSitePages } from "./site-pages.js";

const column = (children: unknown[]) => ({
  sections: [
    {
      id: "sec001",
      kind: "section",
      children: [{ id: "col001", kind: "column", span: { desktop: 12 }, children }],
    },
  ],
});

describe("the builder's review fixes", () => {
  it("refuses a global block in a built header", () => {
    const read = validateSiteHeaderFooter({
      header: {
        blocks: [],
        layout: column([
          {
            id: "wid001",
            kind: "widget",
            widget: "global",
            settings: { globalId: newRecordId() },
          },
        ]),
      },
      footer: { blocks: [] },
    });
    expect(read.ok ? [] : read.issues.map((i) => i.code)).toEqual(["not_here"]);
  });

  it("refuses a builder page with more records' pictures than the host reads", () => {
    const gallery = (n: number, i: number) => ({
      id: `gal${String(i).padStart(3, "0")}`,
      kind: "widget",
      widget: "gallery",
      settings: {
        items: Array.from({ length: n }, () => ({
          recordId: newRecordId(),
          description: "An invented picture",
        })),
      },
    });
    const page = (widgets: unknown[]) => ({
      pages: [
        {
          id: newRecordId(),
          title: "Pictures",
          address: "/pictures",
          blocks: [],
          layout: column(widgets),
        },
      ],
    });
    expect(validateSitePages(page([gallery(20, 1), gallery(20, 2)])).ok).toBe(true);
    const over = validateSitePages(page([gallery(20, 1), gallery(MAX_PAGE_PICTURES - 19, 2)]));
    expect(over.ok ? [] : over.issues.map((i) => i.code)).toEqual(["too_many_pictures"]);
  });
});
