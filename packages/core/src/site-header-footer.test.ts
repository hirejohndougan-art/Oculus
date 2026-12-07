// A site's header and footer as data (T-084f1, D-161): headings, text and
// links only, at most 10 blocks each, nothing unknown. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  EMPTY_HEADER_FOOTER,
  headerFooterLinks,
  MAX_ITEM_TAB_LABEL,
  MAX_NOTICE_TEXT,
  noticeInstant,
  noticeRunning,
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

describe("a site's dated notice (T-088b, D-168)", () => {
  const notice = (over: Record<string, unknown> = {}) => ({
    text: " The reading room closes early on 24 December. ",
    startsAt: "2026-12-20T06:00Z",
    endsAt: "2026-12-25T06:00:00.000Z",
    ...over,
  });

  it("is kept with the header and footer, trimmed, its times as toISOString writes them", () => {
    const r = validateSiteHeaderFooter({ header: { blocks: [] }, notice: notice() });
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value.notice).toEqual({
      text: "The reading room closes early on 24 December.",
      startsAt: "2026-12-20T06:00:00.000Z",
      endsAt: "2026-12-25T06:00:00.000Z",
    });
    expect(Object.isFrozen(r.value.notice)).toBe(true);
  });

  it("is none when left out or null", () => {
    for (const input of [{}, { notice: null }]) {
      const r = validateSiteHeaderFooter(input);
      expect(r.ok && r.value.notice === undefined && !("notice" in r.value)).toBe(true);
    }
    expect("notice" in EMPTY_HEADER_FOOTER).toBe(false);
  });

  it("refuses what isn't plain text, real times, or an end after the start", () => {
    expect(codes({ notice: "Closed" })).toEqual(["notice:not_an_object"]);
    expect(codes({ notice: notice({ text: "" }) })).toEqual(["notice.text:empty"]);
    expect(codes({ notice: notice({ text: "x".repeat(MAX_NOTICE_TEXT + 1) }) })).toEqual([
      "notice.text:too_long",
    ]);
    expect(codes({ notice: notice({ text: "Closed\u202eworld" }) })).toEqual([
      "notice.text:bad_characters",
    ]);
    expect(codes({ notice: notice({ link: "https://example.org" }) })).toEqual([
      "notice.link:unknown_key",
    ]);
    expect(codes({ notice: notice({ startsAt: "2026-12-20" }) })).toEqual([
      "notice.startsAt:invalid_notice_time",
    ]);
    expect(codes({ notice: notice({ endsAt: "2026-12-20T06:00:00+01:00" }) })).toEqual([
      "notice.endsAt:invalid_notice_time",
    ]);
    expect(codes({ notice: notice({ endsAt: "2026-12-20T06:00Z" }) })).toEqual([
      "notice.endsAt:ends_before_start",
    ]);
    expect(codes({ notice: notice({ endsAt: "2026-12-19T06:00Z" }) })).toEqual([
      "notice.endsAt:ends_before_start",
    ]);
    const missing = validateSiteHeaderFooter({ notice: { text: "Closed" } });
    expect(missing.ok ? [] : missing.issues.map((i) => i.code)).toEqual([
      "invalid_notice_time",
      "invalid_notice_time",
    ]);
  });

  it("reads only real UTC instants", () => {
    expect(noticeInstant("2026-12-20T06:00Z")).toBe("2026-12-20T06:00:00.000Z");
    expect(noticeInstant("2026-12-20T06:00:05.5Z")).toBe("2026-12-20T06:00:05.500Z");
    for (const bad of [
      "2026-02-30T06:00Z",
      "2026-12-20T24:00Z",
      "2026-12-20T06:60Z",
      "2026-12-20T06:00:60Z",
      "1999-12-31T23:59Z",
      "2026-12-20 06:00Z",
      "2026-12-20T06:00",
      "Dec 20 2026",
      "",
      1766210400000,
      null,
    ]) {
      expect([bad, noticeInstant(bad)]).toEqual([bad, undefined]);
    }
  });

  it("runs from its start up to, not including, its end", () => {
    const r = validateSiteHeaderFooter({ notice: notice() });
    if (!r.ok) throw new Error("bad fixture");
    const start = Date.parse("2026-12-20T06:00:00.000Z");
    const end = Date.parse("2026-12-25T06:00:00.000Z");
    expect(noticeRunning(r.value.notice, start - 1)).toBe(false);
    expect(noticeRunning(r.value.notice, start)).toBe(true);
    expect(noticeRunning(r.value.notice, end - 1)).toBe(true);
    expect(noticeRunning(r.value.notice, end)).toBe(false);
    expect(noticeRunning(undefined, start)).toBe(false);
  });
});

describe("site media in a header or footer (T-088e2)", () => {
  it("is refused, as an image is", () => {
    expect(
      codes({
        header: {
          blocks: [
            {
              type: "media",
              mediaId: "3f1c2a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c",
              description: "A banner",
            },
          ],
        },
      }),
    ).toEqual(["header.blocks.0.type:not_here"]);
  });
});

describe("the item page's tab labels (S-213)", () => {
  const base = { header: { blocks: [] }, footer: { blocks: [] } };
  it("keeps plain labels, trimmed; leaves out an empty object", () => {
    const r = validateSiteHeaderFooter({
      ...base,
      itemTabs: { about: "  More on this {type} ", details: "Catalog data" },
    });
    expect(r.ok && r.value.itemTabs).toEqual({
      about: "More on this {type}",
      details: "Catalog data",
    });
    const none = validateSiteHeaderFooter({ ...base, itemTabs: {} });
    expect(none.ok && none.value.itemTabs).toBeUndefined();
  });
  it("refuses unknown keys, long, empty and non-text labels", () => {
    for (const itemTabs of [
      { other: "x" },
      { about: "x".repeat(MAX_ITEM_TAB_LABEL + 1) },
      { about: "" },
      { details: 5 },
      { about: "line\nbreak" },
      "About",
    ]) {
      expect(validateSiteHeaderFooter({ ...base, itemTabs }).ok, JSON.stringify(itemTabs)).toBe(
        false,
      );
    }
  });
});
