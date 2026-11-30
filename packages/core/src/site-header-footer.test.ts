// A site's header and footer as data (T-084f1, D-161): headings, text and
// links only, at most 10 blocks each, nothing unknown. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  EMPTY_HEADER_FOOTER,
  headerFooterLinks,
  validateSiteHeaderFooter,
} from "./site-header-footer.js";

const codes = (input: unknown) => {
  const r = validateSiteHeaderFooter(input);
  return r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
};
const RECORD = "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";

describe("a site's header and footer", () => {
  it("accept headings, text and links, trimmed and frozen", () => {
    const r = validateSiteHeaderFooter({
      header: { blocks: [{ type: "text", paragraphs: [" Since 1909 "] }] },
      footer: {
        blocks: [
          { type: "heading", level: 3, text: "Visit" },
          {
            type: "links",
            items: [
              { label: "Lantern", link: { type: "record", recordId: RECORD } },
              { label: "Home", link: { type: "home" } },
            ],
          },
        ],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.header.blocks).toEqual([{ type: "text", paragraphs: ["Since 1909"] }]);
    expect(Object.isFrozen(r.value.footer.blocks)).toBe(true);
    expect(headerFooterLinks(r.value).map((l) => l.path.join("."))).toEqual([
      "footer.blocks.1.items.0.link",
      "footer.blocks.1.items.1.link",
    ]);
    expect(validateSiteHeaderFooter({})).toEqual({ ok: true, value: EMPTY_HEADER_FOOTER });
  });

  it("refuse images, unknown blocks and keys, too many blocks and bad links", () => {
    expect(
      codes({ header: { blocks: [{ type: "image", recordId: RECORD, description: "x" }] } }),
    ).toEqual(["header.blocks.0.type:not_here"]);
    // The collection blocks go on pages only (T-085a).
    expect(
      codes({
        header: { blocks: [{ type: "search" }, { type: "recent", count: 3 }] },
        footer: {
          blocks: [{ type: "featured", recordId: RECORD, description: "x" }, { type: "decades" }],
        },
      }),
    ).toEqual([
      "header.blocks.0.type:not_here",
      "header.blocks.1.type:not_here",
      "footer.blocks.0.type:not_here",
      "footer.blocks.1.type:not_here",
    ]);
    expect(codes({ footer: { blocks: [{ type: "html", html: "<b>" }] } })).toEqual([
      "footer.blocks.0.type:unknown_block",
    ]);
    expect(codes({ sidebar: {} })).toEqual(["sidebar:unknown_key"]);
    expect(codes({ header: { blocks: [], style: "x" } })).toEqual(["header.style:unknown_key"]);
    const many = Array.from({ length: 11 }, () => ({ type: "heading", level: 2, text: "x" }));
    expect(codes({ header: { blocks: many } })).toEqual(["header.blocks:invalid_blocks"]);
    expect(
      codes({
        footer: {
          blocks: [
            {
              type: "links",
              items: [{ label: "x", link: { type: "url", url: "data:text/html,x" } }],
            },
          ],
        },
      }),
    ).toEqual(["footer.blocks.0.items.0.link.url:invalid_url"]);
    expect(codes("no")).toEqual([":not_an_object"]);
  });
});
