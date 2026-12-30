// How a site arranges the pages Oculus draws itself (T-205f): what may move,
// what always stays, and what a list from an older version still reads as.
import { describe, expect, it } from "vitest";
import { PAGE_PARTS, isArrangedPageKey, type ArrangedPageKey } from "./page-part-list.js";
import { leftOutParts, partPictures } from "./page-parts.js";
import { headerFooterLinks, validateSiteHeaderFooter } from "./site-header-footer.js";
import { STANDARD_PAGES } from "./site-page-parts.js";

const usual = (key: ArrangedPageKey) => PAGE_PARTS[key].map((p) => ({ part: p.key }));
const check = (pageParts: unknown) => validateSiteHeaderFooter({ pageParts });
const codes = (pageParts: unknown): string[] => {
  const read = check(pageParts);
  return read.ok ? [] : read.issues.map((i) => `${i.code} ${i.path.join("/")}`);
};
const partsRead = (pageParts: unknown) => {
  const read = validateSiteHeaderFooter(pageParts === undefined ? {} : { pageParts });
  if (!read.ok) throw new Error(JSON.stringify(read.issues));
  return read.value.pageParts;
};
const keysOf = (entries: readonly object[] = []) =>
  entries.map((e) => ("part" in e ? String(e.part) : "added"));

describe("the pages that can be arranged", () => {
  it("are standard pages, each part listed once, with what John locked", () => {
    for (const key of Object.keys(PAGE_PARTS)) {
      expect(STANDARD_PAGES.some((p) => p.key === key)).toBe(true);
      const keys = usual(key as ArrangedPageKey).map((p) => p.part);
      expect(new Set(keys).size).toBe(keys.length);
    }
    const locked = (key: ArrangedPageKey) =>
      PAGE_PARTS[key].filter((p) => p.locked === true).map((p) => p.key);
    expect(locked("item")).toEqual(
      expect.arrayContaining([
        ...["picture", "title", "description", "facts", "recordings"],
        ...["rights", "part_of", "citations", "labels"],
      ]),
    );
    expect(locked("collection")).toEqual(
      expect.arrayContaining(["title", "description", "facts", "contents", "rights", "labels"]),
    );
    expect(locked("entity")).toEqual(
      expect.arrayContaining(["title", "facts", "related", "labels"]),
    );
    expect(isArrangedPageKey("constructor")).toBe(false);
  });
});

describe("a stored arrangement", () => {
  it("keeps the order, the wording and what was added", () => {
    const added = { block: { type: "text", paragraphs: ["Ask us about this <item>."] } };
    const list = [...usual("item")].reverse();
    const words = { part: "rights", words: "  Using this picture  " };
    const read = partsRead({
      item: [added, ...list.map((p) => (p.part === "rights" ? words : p))],
    });
    expect(keysOf(read?.item)).toEqual(["added", ...list.map((p) => p.part)]);
    expect(read?.item).toContainEqual({ part: "rights", words: "Using this picture" });
    expect(read?.item?.[0]).toEqual(added);
  });

  it("puts back a part it doesn't have where it usually goes, so an update never makes it unreadable", () => {
    const without = usual("item").filter((p) => p.part !== "facts" && p.part !== "picture");
    expect(keysOf(partsRead({ item: without })?.item)).toEqual(usual("item").map((p) => p.part));
    expect(partsRead({ item: null })).toBeUndefined();
    expect(partsRead(undefined)).toBeUndefined();
    // Read again it is the same, so a stored one can carry the mark that it passed (D-761).
    const once = partsRead({ item: without });
    expect(partsRead(once)).toEqual(once);
  });

  it("from before the item page's Download, rights beside the picture and others of its collection shows them (S-1020)", () => {
    const later = ["download", "rights_beside", "more_from"];
    // As a site saved it then: turned round, the facts first of all.
    const old = usual("item").filter((p) => !later.includes(p.part) && p.part !== "facts");
    const read = keysOf(partsRead({ item: [{ part: "facts" }, ...old.reverse()] })?.item);
    expect(read.slice(0, 2)).toEqual(["facts", "rights_beside"]);
    expect(read.indexOf("download")).toBe(read.indexOf("part_of") + 1);
    expect(read.indexOf("more_from")).toBe(read.indexOf("reading") + 1);
    expect(new Set(read)).toEqual(new Set(usual("item").map((p) => p.part)));
    // The rights only move, on every kind of record; the other two can be left off.
    for (const key of ["item", "collection", "entity"]) {
      expect(codes({ [key]: [{ part: "rights_beside", off: true }] })).toEqual([
        `locked_element pageParts/${key}/0`,
      ]);
    }
    expect(
      codes({
        item: [
          { part: "download", off: true },
          { part: "more_from", off: true },
        ],
      }),
    ).toEqual([]);
    expect(codes({ item: [{ part: "more_from", words: "Next to it" }] })).toEqual([]);
  });

  it("refuses taking off a locked part, an unknown part or page, and a part twice", () => {
    expect(codes({ item: [{ part: "rights", off: true }] })).toEqual([
      "locked_element pageParts/item/0",
    ]);
    expect(codes({ item: [{ part: "donor" }] })).toEqual(["unknown_part pageParts/item/0/part"]);
    expect(codes({ about: [] })).toEqual(["unknown_page pageParts/about"]);
    expect(codes({ item: [{ part: "title" }, { part: "title" }] })).toEqual([
      "part_twice pageParts/item/1",
    ]);
    expect(codes({ item: [{ part: "subjects", off: true }] })).toEqual([]);
    expect(codes({ item: "all" })).toEqual(["invalid_parts pageParts/item"]);
    expect(codes([])).toEqual(["not_an_object pageParts"]);
  });

  it("takes plain words only, and only where a part has some", () => {
    expect(codes({ item: [{ part: "title", words: "A name" }] })).toEqual([
      "no_words pageParts/item/0/words",
    ]);
    expect(codes({ item: [{ part: "rights", words: "x".repeat(81) }] })).toEqual([
      "too_long pageParts/item/0/words",
    ]);
    expect(codes({ item: [{ part: "rights", words: "a\u202eb" }] })).toEqual([
      "bad_characters pageParts/item/0/words",
    ]);
    expect(codes({ item: [{ part: "rights", html: "<b>" }] })[0]).toContain("pageParts/item/0");
  });

  it("takes headings, text and links, nothing that reads records or runs", () => {
    expect(codes({ item: [{ block: { type: "heading", level: 2, text: "Visit us" } }] })).toEqual(
      [],
    );
    for (const type of ["recent", "form", "html", "global"]) {
      expect(codes({ item: [{ block: { type } }] })).toEqual([
        "not_here pageParts/item/0/block/type",
      ]);
    }
    const many = Array.from({ length: 21 }, () => ({
      block: { type: "heading", level: 2, text: "x" },
    }));
    expect(codes({ item: [...usual("item"), ...many] })).toEqual(["invalid_parts pageParts/item"]);
  });

  it("gives its links to the checks the header's links get", () => {
    const recordId = "0b0e0c4a-1111-4222-8333-444455556666";
    const read = check({
      item: [
        { block: { type: "links", items: [{ label: "See", link: { type: "record", recordId } }] } },
      ],
    });
    const at = usual("item").length;
    expect(read.ok && headerFooterLinks(read.value)).toEqual([
      {
        path: ["pageParts", "item", expect.any(Number), "block", "items", 0, "link"],
        link: { type: "record", recordId },
      },
    ]);
    expect(read.ok && read.value.pageParts?.item?.length).toBe(at + 1);
  });
});

describe("Home and the system pages (T-205g)", () => {
  it("lock what John locked", () => {
    const locked = (key: ArrangedPageKey) =>
      PAGE_PARTS[key].filter((p) => p.locked === true).map((p) => p.key);
    expect(locked("home")).toEqual(["title", "search", "types", "recent"]);
    expect(locked("not_found")).toEqual(["title", "message", "search", "home"]);
    expect(locked("password")).toEqual(["title", "message", "form"]);
    expect(locked("restricted")).toEqual(["title", "message"]);
  });

  it("keep the site's name on the pages people kept out see", () => {
    for (const key of ["password", "restricted"] as const) {
      expect(codes({ [key]: [{ part: "message", words: "Closed for now." }] })).toEqual([
        `site_name_missing pageParts/${key}/0/words`,
      ]);
      expect(codes({ [key]: [{ part: "message", words: "{site} is closed for now." }] })).toEqual(
        [],
      );
    }
  });

  it("take no link on those pages, and none to a record on page not found", () => {
    const recordId = "0b0e0c4a-1111-4222-8333-444455556666";
    const links = (link: object) => [{ block: { type: "links", items: [{ label: "x", link }] } }];
    for (const key of ["password", "restricted"]) {
      expect(codes({ [key]: links({ type: "home" }) })).toEqual([
        `not_here pageParts/${key}/0/block/type`,
      ]);
      expect(codes({ [key]: [{ block: { type: "text", paragraphs: ["Call us."] } }] })).toEqual([]);
    }
    expect(codes({ not_found: links({ type: "record", recordId }) })).toEqual([
      "not_here pageParts/not_found/0/block/items",
    ]);
    expect(codes({ not_found: links({ type: "search", query: "depot" }) })).toEqual([]);
  });
});

describe("a picture added to a page (S-1120)", () => {
  const mediaId = "0b0e0c4a-1111-4222-8333-444455556666";
  const picture = { type: "media", mediaId, description: "An invented quay" };

  it("is one of the site's own images, on a line of its own or beside what comes next", () => {
    const entries = [{ block: picture, beside: "left" }, { block: picture }, ...usual("item")];
    const read = check({ item: entries });
    expect(read.ok && read.value.pageParts?.item?.slice(0, 2)).toEqual(entries.slice(0, 2));
    expect(read.ok && partPictures(read.value)).toEqual([
      { path: ["pageParts", "item", 0, "block", "mediaId"], mediaId },
      { path: ["pageParts", "item", 1, "block", "mediaId"], mediaId },
    ]);
    expect(partPictures({})).toEqual([]);
  });

  it("needs a picture, what it shows, and a side there is; a record's or an address isn't one", () => {
    const one = (entry: object) => codes({ home: [entry] });
    expect(one({ block: { ...picture, mediaId: "" } })).toEqual([
      "invalid_media pageParts/home/0/block/mediaId",
    ]);
    expect(one({ block: { ...picture, description: "" } })[0]).toMatch(
      /pageParts\/home\/0\/block\/description$/,
    );
    expect(one({ block: picture, beside: "above" })).toEqual([
      "not_a_choice pageParts/home/0/beside",
    ]);
    expect(one({ block: { type: "heading", level: 2, text: "x" }, beside: "left" })).toHaveLength(
      1,
    );
    expect(one({ block: { type: "image", recordId: mediaId, description: "x" } })).toEqual([
      "not_here pageParts/home/0/block/type",
    ]);
    expect(
      one({ block: { type: "media", url: "https://x.test/a.png", description: "x" } }),
    ).toEqual(["invalid_media pageParts/home/0/block/mediaId"]);
  });

  it("is never on a page seen by people the site is closed to", () => {
    for (const key of ["password", "restricted"]) {
      expect(codes({ [key]: [{ block: picture }] })).toEqual([
        `not_here pageParts/${key}/0/block/type`,
      ]);
    }
  });
});

describe("a list being saved", () => {
  it("names every part it leaves out: a locked one stays, another is left out by saying so", () => {
    const list = usual("item").filter((p) => p.part !== "rights" && p.part !== "subjects");
    expect(leftOutParts({ item: list }, ["pageParts"]).map((i) => i.code)).toEqual([
      "part_left_out",
      "locked_element",
    ]);
    expect(
      leftOutParts({ item: [...list, { part: "rights" }, { part: "subjects", off: true }] }, []),
    ).toEqual([]);
    expect(leftOutParts(null, [])).toEqual([]);
    // One that draws nothing any more is on no screen, so nobody can name it (F44).
    const offered = PAGE_PARTS.exhibits.filter((p) => p.retired !== true);
    expect(offered.length).toBeLessThan(PAGE_PARTS.exhibits.length);
    expect(leftOutParts({ exhibits: offered.map((p) => ({ part: p.key })) }, [])).toEqual([]);
    expect(leftOutParts({ item: "x", constructor: [] }, [])).toEqual([]);
  });

  it("never asks for a part the arranging screen no longer offers (S-1921)", () => {
    const offered = PAGE_PARTS.exhibits.filter((p) => p.retired !== true);
    const list = offered.map((p) => ({ part: p.key }));
    expect(list.length).toBeLessThan(PAGE_PARTS.exhibits.length);
    expect(leftOutParts({ exhibits: list }, [])).toEqual([]);
    // Any other part left out of the same page is still named.
    expect(leftOutParts({ exhibits: list.slice(0, 1) }, []).length).toBe(list.length - 1);
  });
});
