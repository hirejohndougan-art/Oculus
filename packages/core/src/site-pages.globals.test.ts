// A site's global blocks in its pages document (T-088f1, D-172): checked
// like a page's blocks, never nested, placed only if the site has them,
// named once, and their records and page links counted with the pages'.
import { describe, expect, it } from "vitest";
import {
  MAX_GLOBAL_BLOCK_BLOCKS,
  MAX_GLOBAL_BLOCKS,
  pageLinkIds,
  pageRecordIds,
  placedGlobalIds,
  validateGlobalBlock,
  validateSitePages,
} from "./site-pages.js";

const G1 = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const G2 = "7b3f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const P1 = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const P2 = "2d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const REC = "e1111111-1111-4111-8111-111111111111";
const REC2 = "e2222222-2222-4222-8222-222222222222";

const hours = {
  id: G1,
  name: "Opening hours",
  blocks: [
    { type: "heading", level: 2, text: "Opening hours" },
    { type: "text", paragraphs: ["Tuesday to Saturday, 10 to 4."] },
  ],
};
const page = (id: string, address: string, blocks: unknown[]) => ({
  id,
  title: "Invented page",
  address,
  blocks,
});

function codes(result: ReturnType<typeof validateSitePages>): string[] {
  return result.ok ? [] : result.issues.map((i) => `${i.path.join(".")}:${i.code}`);
}

describe("global blocks", () => {
  it("are kept with the pages and placed by ID", () => {
    const result = validateSitePages({
      pages: [page(P1, "/visit", [{ type: "global", globalId: G1 }])],
      globals: [hours],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.globals?.[0]?.name).toBe("Opening hours");
    expect(result.value.pages[0]?.blocks[0]).toEqual({ type: "global", globalId: G1 });
    const first = result.value.pages[0];
    expect(first === undefined ? [] : placedGlobalIds(first)).toEqual([G1]);
  });

  it("leave the document as it was when there are none", () => {
    const result = validateSitePages({ pages: [], globals: [] });
    expect(result).toEqual({ ok: true, value: { pages: [] } });
  });

  it("can't be placed unless the site has them, and can't be removed while placed", () => {
    expect(
      codes(
        validateSitePages({
          pages: [page(P1, "/visit", [{ type: "global", globalId: G2 }])],
          globals: [hours],
        }),
      ),
    ).toEqual(["pages.0.blocks.0.globalId:unknown_global"]);
    expect(
      codes(validateSitePages({ pages: [page(P1, "/visit", [{ type: "global", globalId: G1 }])] })),
    ).toEqual(["pages.0.blocks.0.globalId:unknown_global"]);
    expect(
      codes(
        validateSitePages({ pages: [page(P1, "/visit", [{ type: "global", globalId: "x" }])] }),
      ),
    ).toEqual(["pages.0.blocks.0.globalId:invalid_global"]);
    expect(
      codes(
        validateSitePages({
          pages: [page(P1, "/visit", [{ type: "global", globalId: G1, extra: 1 }])],
          globals: [hours],
        }),
      ),
    ).toEqual(["pages.0.blocks.0.extra:unknown_key"]);
  });

  it("never hold another global block, and hold 1 to 20 blocks", () => {
    expect(
      codes(
        validateSitePages({
          pages: [],
          globals: [{ ...hours, blocks: [{ type: "global", globalId: G1 }] }],
        }),
      ),
    ).toEqual(["globals.0.blocks.0.type:nested_global"]);
    expect(codes(validateSitePages({ pages: [], globals: [{ ...hours, blocks: [] }] }))).toEqual([
      "globals.0.blocks:invalid_blocks",
    ]);
    const many = Array.from({ length: MAX_GLOBAL_BLOCK_BLOCKS + 1 }, () => hours.blocks[0]);
    expect(codes(validateSitePages({ pages: [], globals: [{ ...hours, blocks: many }] }))).toEqual([
      "globals.0.blocks:invalid_blocks",
    ]);
  });

  it("have their own IDs and names, at most 50", () => {
    expect(
      codes(validateSitePages({ pages: [], globals: [hours, { ...hours, name: "Other" }] })),
    ).toEqual(["globals.1.id:duplicate_id"]);
    expect(
      codes(
        validateSitePages({
          pages: [],
          globals: [hours, { ...hours, id: G2, name: "opening HOURS" }],
        }),
      ),
    ).toEqual(["globals.1.name:duplicate_name"]);
    expect(codes(validateSitePages({ pages: [], globals: [{ ...hours, name: "" }] }))[0]).toMatch(
      /^globals\.0\.name:/,
    );
    const lots = Array.from({ length: MAX_GLOBAL_BLOCKS + 1 }, (_, i) => ({
      ...hours,
      id: `${String(i).padStart(8, "0")}-3b5d-4e7f-8a9b-0c1d2e3f4a5b`,
      name: `Block ${String(i)}`,
    }));
    expect(codes(validateSitePages({ pages: [], globals: lots }))).toEqual(["globals:too_many"]);
    expect(codes(validateSitePages({ pages: [], globals: "x" }))).toEqual(["globals:not_a_list"]);
  });

  it("count their records and page links with the pages'", () => {
    const result = validateSitePages({
      pages: [page(P1, "/visit", [{ type: "global", globalId: G1 }]), page(P2, "/about", [])],
      globals: [
        {
          id: G1,
          name: "Featured",
          blocks: [
            { type: "image", recordId: REC, description: "An invented lantern" },
            {
              type: "links",
              items: [
                { label: "About", link: { type: "page", pageId: P2 } },
                { label: "Kettle", link: { type: "record", recordId: REC2 } },
              ],
            },
          ],
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...pageRecordIds(result.value)].sort()).toEqual([REC, REC2]);
    expect(pageLinkIds(result.value)).toEqual([P2]);
    // A link from a global block to a page the site doesn't have.
    expect(
      codes(
        validateSitePages({
          pages: [],
          globals: [
            {
              ...hours,
              blocks: [
                { type: "links", items: [{ label: "Gone", link: { type: "page", pageId: P2 } }] },
              ],
            },
          ],
        }),
      ),
    ).toEqual(["globals.0.blocks.0.items.0.link.pageId:unknown_page"]);
  });

  it("are checked one at a time for the public pages", () => {
    expect(validateGlobalBlock(hours).ok).toBe(true);
    expect(validateGlobalBlock({ ...hours, blocks: [{ type: "script", src: "x" }] }).ok).toBe(
      false,
    );
    expect(validateGlobalBlock("x").ok).toBe(false);
  });
});

describe("a page's popup (T-088g)", () => {
  it("shows one of the site's global blocks, with a title", () => {
    const result = validateSitePages({
      pages: [{ ...page(P1, "/visit", []), popup: { globalId: G1, title: "Closed Monday" } }],
      globals: [hours],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const first = result.value.pages[0];
    expect(first?.popup).toEqual({ globalId: G1, title: "Closed Monday" });
    expect(first === undefined ? [] : placedGlobalIds(first)).toEqual([G1]);
  });

  it("refuses a global block the site doesn't have, a missing title and unknown keys", () => {
    const with_ = (popup: unknown, globals: unknown[] = [hours]) =>
      codes(validateSitePages({ pages: [{ ...page(P1, "/visit", []), popup }], globals }));
    expect(with_({ globalId: G2, title: "x" })).toEqual(["pages.0.popup.globalId:unknown_global"]);
    // So a global block shown as a popup can't be removed either.
    expect(with_({ globalId: G1, title: "x" }, [])).toEqual([
      "pages.0.popup.globalId:unknown_global",
    ]);
    expect(with_({ globalId: G1, title: "" })[0]).toMatch(/^pages\.0\.popup\.title:/);
    expect(with_({ globalId: G1, title: "x".repeat(81) })[0]).toMatch(/^pages\.0\.popup\.title:/);
    expect(with_({ globalId: "nope", title: "x" })).toEqual([
      "pages.0.popup.globalId:invalid_global",
    ]);
    expect(with_({ globalId: G1, title: "x", html: "<b>" })).toEqual([
      "pages.0.popup.html:unknown_key",
    ]);
    expect(with_("x")).toEqual(["pages.0.popup:not_an_object"]);
  });

  it("is left out when the page has none", () => {
    const result = validateSitePages({ pages: [page(P1, "/visit", [])] });
    expect(result.ok && "popup" in (result.value.pages[0] ?? {})).toBe(false);
  });
});
