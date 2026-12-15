// "Where to find it" on a book's public page (T-149e): the call numbers by
// scheme, the copy and the shelf the public output gives, every value
// escaped, in a fixed order; nothing when there are none. Every record is
// invented.
import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";
import type { PublicItemView } from "./public-api.js";

const RECORD = "0b0e0c4a-1111-4222-8333-4444555566aa";
const look = { ...DEFAULT_LOOK, siteName: "Invented Library", logo: undefined };

function view(bookPlace?: PublicItemView["bookPlace"]): PublicItemView {
  return {
    id: `https://library.example/records/${RECORD}`,
    recordId: RECORD,
    dublinCore: { title: ["An invented county history"] },
    files: [],
    ...(bookPlace === undefined ? {} : { bookPlace }),
  };
}

function section(body: string): string {
  return /<section class="panel book-place"[\s\S]*?<\/section>/.exec(body)?.[0] ?? "";
}

describe('a book\'s "Where to find it"', () => {
  it("lists the call numbers, copy and shelf in a fixed order, escaped", () => {
    const body = itemPage(
      look,
      view({
        shelf_location: "Research room <shelf 4>",
        copy_number: "c. 2",
        dewey_number: "976.4139",
        lc_call_number: "F392.G2 S65 1998",
      }),
    ).body;
    const found = section(body);
    expect(found).toContain("Where to find it");
    expect(found).toContain("Call number (Library of Congress)");
    expect(found).toContain("Research room &lt;shelf 4&gt;");
    expect(found).not.toContain("<shelf 4>");
    const order = ["F392.G2 S65 1998", "976.4139", "c. 2", "Research room"].map((v) =>
      found.indexOf(v),
    );
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("draws nothing for a record without them", () => {
    expect(itemPage(look, view()).body).not.toContain("book-place");
    expect(itemPage(look, view({})).body).not.toContain("book-place");
  });
});
