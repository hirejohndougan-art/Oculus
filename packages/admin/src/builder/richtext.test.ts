// Formatted text typed with a few marks (T-131m, D-512).
import { checkRichText } from "@oculus/core/site-checks";
import { describe, expect, it } from "vitest";
import type { SitePage } from "../sitedesign/types";
import { readRuns, richToText, textToRich, type RichBlock } from "./richtext";

const PAGES: SitePage[] = [
  { id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b", title: "About", address: "/about", blocks: [] },
];
const RECORD = "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";

describe("formatted text as typed words", () => {
  it("reads paragraphs, lists, bold, italic and links", () => {
    const read = textToRich(
      `Open **daily**, *except* ***Mondays***.\nSee [our story](/about).\n\n- [The lantern](record:${RECORD})\n- [Maps](search:maps)\n\n1. [Home](/)\n2. [A site](https://example.org/x)`,
      PAGES,
    );
    expect(read).toEqual({
      ok: true,
      value: [
        {
          type: "paragraph",
          runs: [
            { text: "Open " },
            { text: "daily", bold: true },
            { text: ", " },
            { text: "except", italic: true },
            { text: " " },
            { text: "Mondays", bold: true, italic: true },
            { text: ". See " },
            { text: "our story", link: { type: "page", pageId: PAGES[0]?.id } },
            { text: "." },
          ],
        },
        {
          type: "list",
          ordered: false,
          items: [
            [{ text: "The lantern", link: { type: "record", recordId: RECORD } }],
            [{ text: "Maps", link: { type: "search", query: "maps" } }],
          ],
        },
        {
          type: "list",
          ordered: true,
          items: [
            [{ text: "Home", link: { type: "home" } }],
            [{ text: "A site", link: { type: "url", url: "https://example.org/x" } }],
          ],
        },
      ],
    });
    // What it reads passes core's check.
    const issues: unknown[] = [];
    expect(read.ok && checkRichText(read.value, [], issues as never[])).toBeTruthy();
    expect(issues).toEqual([]);
  });

  it("writes formatted text back as the same words", () => {
    const blocks: RichBlock[] = [
      {
        type: "paragraph",
        runs: [
          { text: "Stars * and [brackets] \\ stay " },
          { text: "bold", bold: true },
          { text: " and ", italic: true },
          { text: "linked", bold: true, link: { type: "page", pageId: PAGES[0]?.id ?? "" } },
        ],
      },
      { type: "list", ordered: true, items: [[{ text: "one" }], [{ text: "two" }]] },
    ];
    const text = richToText(blocks, PAGES);
    expect(text).toBe(
      // "***" ends the bold and starts the italic at once.
      "Stars \\* and \\[brackets\\] \\\\ stay **bold*** and *[**linked**](/about)\n\n1. one\n2. two",
    );
    expect(textToRich(text, PAGES)).toEqual({ ok: true, value: blocks });
  });

  it("says what it can't read", () => {
    const why = (text: string) => {
      const read = textToRich(text, PAGES);
      return read.ok ? "" : read.message;
    };
    expect(why("**open")).toBe("A * or ** isn't closed.");
    expect(why("[words](/nowhere)")).toMatch(/isn't somewhere a link can go/);
    expect(why("[words]")).toMatch(/A link is \[words\]\(where\)/);
    expect(why("[[a](/)](/)")).toBe("A link can't hold another link.");
    expect(why("[](/)")).toBe("A link needs words to read.");
    expect(why("   \n\n  ")).toBe("Write something to show.");
    expect(why("<script>alert(1)</script>")).toBe("");
    expect(readRuns("<b>x</b>", PAGES)).toEqual({ ok: true, value: [{ text: "<b>x</b>" }] });
  });
});
