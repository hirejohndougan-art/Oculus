// The item page's Identifier is the item's own number, never the page's
// address (S-183, D-281); Dublin Core keeps both. Every value is invented.
import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";

const look = { ...DEFAULT_LOOK, siteName: "Invented Society", logo: undefined };
const recordId = "0b0e0c4a-1111-4222-8333-444455556666";
const id = `https://archive.example.org/records/${recordId}`;

// Since S-204 the Identifier is listed in the Technical details tab's
// fields (its citation names the page's address, as a citation should).
const about = (body: string): string => {
  const tab = body.indexOf('id="item-tab-heading"');
  const start = body.indexOf('<dl class="fields">', tab);
  return start < 0 ? "" : body.slice(start, body.indexOf("</dl>", start));
};

describe("the item page's Identifier (S-183)", () => {
  it("lists the item's number and not its address", () => {
    const body = itemPage(look, {
      id,
      recordId,
      dublinCore: { title: ["An invented photograph"], identifier: ["DS24C41N0116", id] },
      files: [],
      tab: "details",
    }).body;
    expect(about(body)).toContain("DS24C41N0116");
    expect(about(body)).not.toContain(id);
    // The page still names its own address for sharing.
    expect(body).toContain(`<link rel="canonical" href="${id}" />`);
  });

  it("shows no Identifier when the item has no number", () => {
    const body = itemPage(look, {
      id,
      recordId,
      dublinCore: {
        title: ["An invented photograph"],
        identifier: [id],
        description: ["A photo."],
      },
      files: [],
      tab: "details",
    }).body;
    expect(about(body)).not.toContain(id);
    expect(about(body)).not.toContain(">Identifier<");
    // The description reads in the first block (S-204).
    expect(body).toContain("A photo.");
  });

  it("keeps a link's relationship label on its own value after the address is taken out (T-155b3b)", () => {
    const linked = "https://archive.example.org/records/0b0e0c4a-2222-4222-8333-444455556666";
    const body = itemPage(look, {
      id,
      recordId,
      dublinCore: { title: ["An invented photograph"], identifier: [id, "DS24", linked] },
      files: [],
      tab: "details",
      relations: [{ term: "identifier", index: 2, label: "Copy of" }],
    }).body;
    expect(about(body)).toMatch(/<dd>DS24<\/dd>/);
    expect(about(body)).toMatch(/<span class="relation">Copy of:<\/span>\s*<a href="[^"]+">/);
  });
});
