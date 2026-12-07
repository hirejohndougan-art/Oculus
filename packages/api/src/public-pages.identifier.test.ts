// The item page's Identifier is the item's own number, never the page's
// address (S-183, D-281); Dublin Core keeps both. Every value is invented.
import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";

const look = { ...DEFAULT_LOOK, siteName: "Invented Society", logo: undefined };
const recordId = "0b0e0c4a-1111-4222-8333-444455556666";
const id = `https://archive.example.org/records/${recordId}`;

const about = (body: string): string =>
  body.slice(
    body.indexOf('id="item-about"'),
    body.indexOf("</section>", body.indexOf('id="item-about"')),
  );

describe("the item page's Identifier (S-183)", () => {
  it("lists the item's number and not its address", () => {
    const body = itemPage(look, {
      id,
      recordId,
      dublinCore: { title: ["An invented photograph"], identifier: ["DS24C41N0116", id] },
      files: [],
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
    }).body;
    expect(about(body)).not.toContain(id);
    expect(about(body)).not.toContain(">Identifier<");
    expect(about(body)).toContain("A photo.");
  });
});
